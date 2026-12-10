import type {
  BrandProfile,
  PostInsightsMetrics,
  ReportSnapshot,
  SocialPlatform,
  SocialPost,
} from '@brand-studio/shared';
import type { SecretPayload } from './brandService';
import { FACEBOOK_GRAPH, instagramApiBase, type FetchLike } from './livePublisher';

export interface ReportEmailSecret {
  mode: 'resend' | 'webhook';
  endpointUrl?: string;
  apiKey?: string;
  fromEmail?: string;
  updatedAt: string;
}

export interface InsightsSyncDeps {
  fetch?: FetchLike;
  nowIso?: string;
  onSecretRefresh?: (brandId: string, platform: SocialPlatform, patch: Partial<SecretPayload>) => Promise<void>;
}

export interface InsightsSyncSummary {
  scannedPosts: number;
  updatedPosts: number;
  metricsSynced: number;
  skippedMockOrUnposted: number;
  errors: { postId: string; platform: SocialPlatform; error: string }[];
}

function maskSecretValues(text: string, secret?: Partial<SecretPayload> | Partial<ReportEmailSecret>): string {
  let out = text;
  if (!secret) return out;
  const s = secret as Partial<SecretPayload> & Partial<ReportEmailSecret>;
  for (const val of [s.accessToken, s.refreshToken, s.clientSecret, s.apiKey]) {
    if (val) out = out.split(val).join('***');
  }
  return out;
}

async function readJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const raw = await res.text();
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return { message: raw.slice(0, 240) };
  }
}

export function isRealPlatformPostId(postId?: string): boolean {
  const id = String(postId || '').trim();
  if (!id) return false;
  const lower = id.toLowerCase();
  if (lower.startsWith('mock-') || lower.startsWith('manual-') || lower.includes('mock')) return false;
  return true;
}

function extractGraphMetric(entries: unknown, name: string): number | undefined {
  if (!Array.isArray(entries)) return undefined;
  const found = entries.find((item) => (item as { name?: string })?.name === name) as
    | { values?: { value?: unknown }[] }
    | undefined;
  const val = found?.values?.[0]?.value;
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

/** Fetches likes, comments, reach, saves & shares for an Instagram media object. */
export async function fetchInstagramPostInsights(
  mediaId: string,
  secret: SecretPayload,
  f: FetchLike = fetch,
  nowIso: string = new Date().toISOString(),
): Promise<PostInsightsMetrics> {
  const api = instagramApiBase(secret.accessToken);
  const encToken = encodeURIComponent(secret.accessToken);
  const encId = encodeURIComponent(mediaId);

  const mediaRes = await f(`${api}/${encId}?fields=like_count,comments_count&access_token=${encToken}`);
  const mediaBody = await readJsonSafe(mediaRes);
  if (!mediaRes.ok) {
    const errMsg = (mediaBody.error as { message?: string } | undefined)?.message || mediaBody.message || mediaRes.statusText;
    throw new Error(`Instagram ${mediaRes.status}: ${maskSecretValues(String(errMsg || 'metrics failed'), secret)}`);
  }

  let reach: number | undefined;
  let saves: number | undefined;
  let shares: number | undefined;
  let views: number | undefined;

  let insRes = await f(`${api}/${encId}/insights?metric=reach,saved,shares,views&access_token=${encToken}`);
  if (!insRes.ok) {
    // Fallback if an older photo/story media object rejects `views`.
    insRes = await f(`${api}/${encId}/insights?metric=reach,saved,shares&access_token=${encToken}`);
  }
  if (insRes.ok) {
    const insBody = await readJsonSafe(insRes);
    reach = extractGraphMetric(insBody.data, 'reach');
    saves = extractGraphMetric(insBody.data, 'saved');
    shares = extractGraphMetric(insBody.data, 'shares');
    views = extractGraphMetric(insBody.data, 'views') ?? extractGraphMetric(insBody.data, 'plays');
  }

  return {
    reach: reach ?? 0,
    likes: typeof mediaBody.like_count === 'number' ? mediaBody.like_count : 0,
    comments: typeof mediaBody.comments_count === 'number' ? mediaBody.comments_count : 0,
    shares: shares ?? 0,
    saves: saves ?? 0,
    ...(typeof views === 'number' ? { views } : {}),
    syncedAt: nowIso,
  };
}

/** Fetches reactions, comments, shares, reach & views/impressions for a Facebook Page post or Reel. */
export async function fetchFacebookPostInsights(
  fbPostId: string,
  secret: SecretPayload,
  f: FetchLike = fetch,
  nowIso: string = new Date().toISOString(),
): Promise<PostInsightsMetrics> {
  const encToken = encodeURIComponent(secret.accessToken);
  // /video_reels returns bare post_id without "{pageId}_"; prefixing avoids Graph v2.4+ error #12.
  const targetPostId =
    !fbPostId.includes('_') && secret.accountId ? `${secret.accountId}_${fbPostId}` : fbPostId;
  const encPostId = encodeURIComponent(targetPostId);

  const postRes = await f(
    `${FACEBOOK_GRAPH}/${encPostId}?fields=reactions.summary(total_count),comments.summary(total_count),shares&access_token=${encToken}`,
  );
  const postBody = await readJsonSafe(postRes);

  let reach = 0;
  let impressions = 0;
  let views: number | undefined;
  let warning: string | undefined;

  const metricCandidates = [
    'post_media_view,post_impressions_unique',
    'post_media_view',
    'post_impressions_unique',
  ];

  let insData: unknown = null;
  for (const metrics of metricCandidates) {
    const insRes = await f(
      `${FACEBOOK_GRAPH}/${encPostId}/insights?metric=${encodeURIComponent(metrics)}&access_token=${encToken}`,
    );
    if (insRes.ok) {
      const insBody = await readJsonSafe(insRes);
      insData = insBody.data;
      break;
    }
  }

  // Fallback for raw Facebook video IDs via /video_insights
  if (!insData && !fbPostId.includes('_')) {
    const rawVidId = encodeURIComponent(fbPostId);
    for (const metrics of ['total_video_views,total_video_impressions', 'total_video_views']) {
      const vidRes = await f(
        `${FACEBOOK_GRAPH}/${rawVidId}/video_insights?metric=${encodeURIComponent(metrics)}&access_token=${encToken}`,
      );
      if (vidRes.ok) {
        const vidBody = await readJsonSafe(vidRes);
        if (Array.isArray(vidBody.data) && vidBody.data.length > 0) {
          insData = vidBody.data;
          break;
        }
      }
    }
  }

  if (!postRes.ok && !insData) {
    const errMsg = (postBody.error as { message?: string } | undefined)?.message || postBody.message || postRes.statusText;
    throw new Error(`Facebook ${postRes.status}: ${maskSecretValues(String(errMsg || 'metrics failed'), secret)}`);
  }

  if (insData) {
    const uniqueReach = extractGraphMetric(insData, 'post_impressions_unique');
    const mediaViews = extractGraphMetric(insData, 'post_media_view') ?? extractGraphMetric(insData, 'total_video_views');
    const legacyImpressions =
      extractGraphMetric(insData, 'post_impressions') ?? extractGraphMetric(insData, 'total_video_impressions');
    views = mediaViews;
    impressions = mediaViews ?? legacyImpressions ?? 0;
    reach = uniqueReach ?? mediaViews ?? 0;
  } else {
    warning = 'Meta Graph /insights metrics unavailable (retired impressions metric or missing permission); reactions/comments/shares saved.';
  }

  const reactionsSummary = postRes.ok
    ? (postBody.reactions as { summary?: { total_count?: number } } | undefined)?.summary
    : undefined;
  const commentsSummary = postRes.ok
    ? (postBody.comments as { summary?: { total_count?: number } } | undefined)?.summary
    : undefined;
  const sharesCount = postRes.ok ? (postBody.shares as { count?: number } | undefined)?.count : undefined;

  return {
    reach,
    impressions,
    ...(typeof views === 'number' ? { views } : {}),
    likes: typeof reactionsSummary?.total_count === 'number' ? reactionsSummary.total_count : 0,
    comments: typeof commentsSummary?.total_count === 'number' ? commentsSummary.total_count : 0,
    shares: typeof sharesCount === 'number' ? sharesCount : 0,
    ...(warning ? { warning } : {}),
    syncedAt: nowIso,
  };
}

/** Refreshes YouTube token if needed and fetches view/like/comment statistics for a video ID. */
export async function fetchYouTubeVideoInsights(
  videoId: string,
  secret: SecretPayload,
  deps: { fetch?: FetchLike; nowIso?: string; onSecretRefresh?: (patch: Partial<SecretPayload>) => Promise<void> } = {},
): Promise<PostInsightsMetrics> {
  const f = deps.fetch ?? fetch;
  const nowIso = deps.nowIso ?? new Date().toISOString();
  let accessToken = secret.accessToken;

  if (secret.refreshToken && secret.clientId && secret.clientSecret) {
    const parsedExpiry = secret.expiresAt ? Date.parse(secret.expiresAt) : NaN;
    const needsRefresh = !Number.isFinite(parsedExpiry) || parsedExpiry - Date.now() < 5 * 60_000;
    if (needsRefresh) {
      const tokRes = await f('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: secret.clientId,
          client_secret: secret.clientSecret,
          refresh_token: secret.refreshToken,
          grant_type: 'refresh_token',
        }).toString(),
      });
      const tokBody = await readJsonSafe(tokRes);
      if (!tokRes.ok || !tokBody.access_token) {
        const errMsg = (tokBody.error as { message?: string } | undefined)?.message || tokBody.error_description || tokRes.statusText;
        throw new Error(`YouTube OAuth ${tokRes.status}: ${maskSecretValues(String(errMsg || 'refresh failed'), secret)}`);
      }
      accessToken = String(tokBody.access_token);
      const ttlSec = typeof tokBody.expires_in === 'number' ? tokBody.expires_in : 3500;
      const newExpiresAt = new Date(Date.now() + ttlSec * 1000).toISOString();
      await deps.onSecretRefresh?.({ accessToken, expiresAt: newExpiresAt });
    }
  }

  const res = await f(
    `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(videoId)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const body = await readJsonSafe(res);
  if (!res.ok) {
    const errMsg = (body.error as { message?: string } | undefined)?.message || body.message || res.statusText;
    throw new Error(`YouTube ${res.status}: ${maskSecretValues(String(errMsg || 'statistics failed'), secret)}`);
  }

  const items = Array.isArray(body.items) ? (body.items as { statistics?: Record<string, string> }[]) : [];
  const stats = items[0]?.statistics ?? {};
  const num = (v: unknown) => {
    const parsed = Number(v);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  return {
    views: num(stats.viewCount),
    likes: num(stats.likeCount),
    comments: num(stats.commentCount),
    syncedAt: nowIso,
  };
}

/**
 * Pulls live Meta (Instagram/Facebook) and YouTube insights for published posts
 * and persists ONLY `results.{platform}.insights` + `insightsSyncedAt` so fresh
 * posting results are never overwritten and `updatedAt` stays untouched.
 */
export async function syncInsightsForPosts(
  posts: readonly SocialPost[],
  loadSecret: (brandId: string, platform: SocialPlatform) => Promise<SecretPayload | null>,
  savePlatformInsights: (
    postId: string,
    platformInsights: Partial<Record<SocialPlatform, PostInsightsMetrics>>,
    insightsSyncedAt: string,
  ) => Promise<void>,
  deps: InsightsSyncDeps = {},
): Promise<InsightsSyncSummary> {
  const f = deps.fetch ?? fetch;
  const nowIso = deps.nowIso ?? new Date().toISOString();
  const secretCache = new Map<string, SecretPayload | null>();

  const getCachedSecret = async (brandId: string, platform: SocialPlatform): Promise<SecretPayload | null> => {
    const key = `${brandId}:${platform}`;
    if (secretCache.has(key)) return secretCache.get(key) ?? null;
    const loaded = await loadSecret(brandId, platform);
    secretCache.set(key, loaded);
    return loaded;
  };

  const summary: InsightsSyncSummary = {
    scannedPosts: 0,
    updatedPosts: 0,
    metricsSynced: 0,
    skippedMockOrUnposted: 0,
    errors: [],
  };

  const targetPlatforms: SocialPlatform[] = ['instagram', 'facebook', 'youtube'];

  for (const post of posts) {
    if (post.status !== 'posted' && post.status !== 'partial') continue;
    summary.scannedPosts += 1;

    let changed = false;
    const platformInsights: Partial<Record<SocialPlatform, PostInsightsMetrics>> = {};

    for (const platform of targetPlatforms) {
      const result = post.results?.[platform];
      if (!result || result.status !== 'posted' || !isRealPlatformPostId(result.postId)) {
        if (result?.status === 'posted') summary.skippedMockOrUnposted += 1;
        continue;
      }

      const secret = await getCachedSecret(post.brandId, platform);
      if (!secret?.accessToken) continue;

      try {
        let insights: PostInsightsMetrics;
        if (platform === 'instagram') {
          insights = await fetchInstagramPostInsights(result.postId!, secret, f, nowIso);
        } else if (platform === 'facebook') {
          insights = await fetchFacebookPostInsights(result.postId!, secret, f, nowIso);
        } else {
          insights = await fetchYouTubeVideoInsights(result.postId!, secret, {
            fetch: f,
            nowIso,
            onSecretRefresh: async (patch) => {
              const updated = { ...secret, ...patch };
              secretCache.set(`${post.brandId}:youtube`, updated);
              await deps.onSecretRefresh?.(post.brandId, 'youtube', patch);
            },
          });
        }
        platformInsights[platform] = insights;
        changed = true;
        summary.metricsSynced += 1;
      } catch (err) {
        summary.errors.push({
          postId: post.id,
          platform,
          error: err instanceof Error ? err.message : 'Insights fetch failed',
        });
      }
    }

    if (changed) {
      await savePlatformInsights(post.id, platformInsights, nowIso);
      summary.updatedPosts += 1;
    }
  }

  return summary;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Renders a clean HTML monthly ROI summary email for client delivery. */
export function renderMonthlyReportEmailHtml(brand: BrandProfile, snapshot: ReportSnapshot): string {
  const primary = escapeHtml(brand.creative.primaryColor || '#0f172a');
  const topRows = snapshot.topPosts.length
    ? snapshot.topPosts
        .map(
          (tp) =>
            `<tr><td style="padding:8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(tp.title)}</td><td style="padding:8px;border-bottom:1px solid #e2e8f0;text-transform:uppercase;">${escapeHtml(tp.format)}</td><td style="padding:8px;border-bottom:1px solid #e2e8f0;">${tp.reach}</td><td style="padding:8px;border-bottom:1px solid #e2e8f0;">${tp.engagement}</td></tr>`,
        )
        .join('')
    : `<tr><td colspan="4" style="padding:8px;color:#64748b;">No synced post metrics recorded for ${escapeHtml(snapshot.month)} yet.</td></tr>`;

  return [
    `<div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;color:#0f172a;background:#f8fafc;padding:24px;">`,
    `<div style="background:${primary};color:#ffffff;padding:20px;border-radius:12px;">`,
    `<h1 style="margin:0;font-size:20px;">${escapeHtml(brand.name)} — Monthly ROI Report (${escapeHtml(snapshot.month)})</h1>`,
    `<p style="margin:6px 0 0;font-size:13px;opacity:0.9;">Generated automatically by Brand Studio</p>`,
    `</div>`,
    `<table style="width:100%;border-collapse:collapse;margin-top:16px;background:#ffffff;border-radius:12px;overflow:hidden;">`,
    `<tr><td style="padding:12px;border-bottom:1px solid #e2e8f0;"><strong>Posts & Reels</strong><br/>${snapshot.totalPosts} posts · ${snapshot.totalReels} reels</td><td style="padding:12px;border-bottom:1px solid #e2e8f0;"><strong>SEO Articles & Backlinks</strong><br/>${snapshot.totalArticles} articles · ${snapshot.totalBacklinks} backlinks</td></tr>`,
    `<tr><td style="padding:12px;border-bottom:1px solid #e2e8f0;"><strong>Meta & YouTube Reach / Views</strong><br/>${snapshot.totalReach} reach · ${snapshot.totalViews} views</td><td style="padding:12px;border-bottom:1px solid #e2e8f0;"><strong>Tracked Clicks & Enquiries</strong><br/>${snapshot.totalTrackedClicks} clicks · ${snapshot.totalEnquiries} leads (${snapshot.convertedEnquiries} converted)</td></tr>`,
    `</table>`,
    `<div style="margin-top:16px;background:#ffffff;padding:16px;border-radius:12px;">`,
    `<h2 style="margin:0 0 8px;font-size:15px;">Rulebook Optimization Insight</h2>`,
    `<p style="margin:0;font-size:13px;color:#334155;">${escapeHtml(snapshot.recommendationNote)}</p>`,
    `</div>`,
    `<div style="margin-top:16px;background:#ffffff;padding:16px;border-radius:12px;">`,
    `<h2 style="margin:0 0 8px;font-size:15px;">Top Performing Content</h2>`,
    `<table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr style="text-align:left;background:#f1f5f9;"><th style="padding:8px;">Post</th><th style="padding:8px;">Format</th><th style="padding:8px;">Reach</th><th style="padding:8px;">Eng.</th></tr></thead><tbody>${topRows}</tbody></table>`,
    `</div>`,
    `</div>`,
  ].join('');
}

export interface EmailDeliveryResult {
  status: 'not_configured' | 'sent' | 'failed';
  sentTo: string[];
  error?: string;
}

/** Sends monthly report snapshot email via configured Resend API or custom HTTPS webhook. */
export async function deliverReportEmail(
  brand: BrandProfile,
  snapshot: ReportSnapshot,
  recipients: readonly string[],
  config: ReportEmailSecret | null,
  f: FetchLike = fetch,
): Promise<EmailDeliveryResult> {
  const validRecipients = recipients
    .map((e) => e.trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

  if (!validRecipients.length || !config) {
    return { status: 'not_configured', sentTo: [] };
  }

  const subject = `${brand.name} — Monthly Social & ROI Report (${snapshot.month})`;
  const html = renderMonthlyReportEmailHtml(brand, snapshot);

  if (config.mode === 'resend') {
    if (!config.apiKey) {
      return { status: 'not_configured', sentTo: [] };
    }
    const res = await f('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.fromEmail || 'Brand Studio Reports <reports@brandstudio.local>',
        to: validRecipients,
        subject,
        html,
      }),
    });
    if (!res.ok) {
      const body = await readJsonSafe(res);
      return {
        status: 'failed',
        sentTo: [],
        error: maskSecretValues(`Resend ${res.status}: ${String(body.message || res.statusText)}`, config),
      };
    }
    return { status: 'sent', sentTo: validRecipients };
  }

  if (config.mode === 'webhook') {
    if (!config.endpointUrl) {
      return { status: 'not_configured', sentTo: [] };
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    const res = await f(config.endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        brandId: brand.id,
        brandName: brand.name,
        month: snapshot.month,
        recipients: validRecipients,
        subject,
        html,
        snapshot,
      }),
    });
    if (!res.ok) {
      const body = await readJsonSafe(res);
      return {
        status: 'failed',
        sentTo: [],
        error: maskSecretValues(`Email webhook ${res.status}: ${String(body.message || res.statusText)}`, config),
      };
    }
    return { status: 'sent', sentTo: validRecipients };
  }

  return { status: 'not_configured', sentTo: [] };
}

export const MAX_MONTHLY_REPORT_ATTEMPTS_PER_DAY = 3;

export interface MonthlyBrandAttemptState {
  day: string;
  count: number;
  stopped?: boolean;
  lastError?: string;
}

export interface PeriodicSchedulerState {
  lastDailyInsightsDate?: string;
  lastMonthlyReportMonth?: string;
  monthlyReportsDone?: Record<string, string>;
  monthlyReportsAttempts?: Record<string, MonthlyBrandAttemptState>;
  monthlyReportsPausedDate?: string;
}

/**
 * Runs monthly reports per brand with strict error isolation, per-brand completion markers,
 * and a hard 3-tries-per-day cap per failing brand (with admin alert) so a broken brand
 * never retries every 15 minutes all month or blocks other brands.
 */
export async function runIsolatedMonthlyReports(
  brands: readonly BrandProfile[],
  prevMonthKey: string,
  istDateKey: string,
  state: PeriodicSchedulerState | undefined,
  callbacks: {
    processBrand: (brand: BrandProfile) => Promise<void>;
    markBrandDone: (brandId: string, monthKey: string) => Promise<void>;
    markBrandFailure: (brandId: string, istDateKey: string, count: number, stopped: boolean, error: string) => Promise<void>;
    onAlert: (brand: BrandProfile, monthKey: string, error: string) => Promise<void>;
    markAllDone: (monthKey: string) => Promise<void>;
    markPausedToday: (istDateKey: string) => Promise<void>;
  },
): Promise<{
  succeeded: string[];
  skippedAlreadyDone: string[];
  skippedMaxAttempts: string[];
  failed: { brandId: string; count: number; stopped: boolean; error: string }[];
}> {
  const succeeded: string[] = [];
  const skippedAlreadyDone: string[] = [];
  const skippedMaxAttempts: string[] = [];
  const failed: { brandId: string; count: number; stopped: boolean; error: string }[] = [];

  let anyRemainingRetryable = false;

  for (const brand of brands) {
    if (state?.monthlyReportsDone?.[brand.id] === prevMonthKey) {
      skippedAlreadyDone.push(brand.id);
      continue;
    }

    const prevAttempt = state?.monthlyReportsAttempts?.[brand.id];
    const sameDayAttempts = prevAttempt?.day === istDateKey ? prevAttempt.count : 0;
    if (sameDayAttempts >= MAX_MONTHLY_REPORT_ATTEMPTS_PER_DAY || (prevAttempt?.day === istDateKey && prevAttempt.stopped)) {
      skippedMaxAttempts.push(brand.id);
      continue;
    }

    try {
      await callbacks.processBrand(brand);
      await callbacks.markBrandDone(brand.id, prevMonthKey);
      succeeded.push(brand.id);
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Monthly report generation failed';
      const nextCount = sameDayAttempts + 1;
      const stopped = nextCount >= MAX_MONTHLY_REPORT_ATTEMPTS_PER_DAY;
      await callbacks.markBrandFailure(brand.id, istDateKey, nextCount, stopped, error);
      if (stopped) {
        await callbacks.onAlert(brand, prevMonthKey, error);
      } else {
        anyRemainingRetryable = true;
      }
      failed.push({ brandId: brand.id, count: nextCount, stopped, error });
    }
  }

  const allBrandsCompleted = skippedAlreadyDone.length + succeeded.length === brands.length;
  if (allBrandsCompleted && failed.length === 0 && skippedMaxAttempts.length === 0) {
    await callbacks.markAllDone(prevMonthKey);
  } else if (!anyRemainingRetryable && (failed.length > 0 || skippedMaxAttempts.length > 0)) {
    await callbacks.markPausedToday(istDateKey);
  }

  return { succeeded, skippedAlreadyDone, skippedMaxAttempts, failed };
}

/**
 * Evaluates once-a-day insights sync & once-a-month (1st >= 09:00 IST) report markers
 * so both run cleanly inside the single `runScheduledSocialPosts` job.
 */
export function evaluatePeriodicSchedulerTasks(
  state: PeriodicSchedulerState | undefined,
  now: Date = new Date(),
): {
  istDateKey: string;
  prevMonthKey: string;
  runDailyInsights: boolean;
  runMonthlyReports: boolean;
} {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  const hour = ist.getUTCHours();

  const istDateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const prev = new Date(Date.UTC(year, month - 2, 1));
  const prevMonthKey = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;

  return {
    istDateKey,
    prevMonthKey,
    runDailyInsights: state?.lastDailyInsightsDate !== istDateKey,
    runMonthlyReports:
      (day > 1 || hour >= 9) &&
      state?.lastMonthlyReportMonth !== prevMonthKey &&
      state?.monthlyReportsPausedDate !== istDateKey,
  };
}

export interface CachedBioResponse {
  status: 200 | 404;
  body: Record<string, unknown>;
  expiresAtMs: number;
}

/** In-memory 10-minute TTL cache keyed ONLY by slug so query-string noise (`?x=123`) never bypasses cache. */
export function createPublicBioCache(ttlMs = 10 * 60_000, maxEntries = 500) {
  const store = new Map<string, CachedBioResponse>();
  return {
    get(slug: string, nowMs = Date.now()): CachedBioResponse | null {
      const hit = store.get(slug);
      if (!hit) return null;
      if (nowMs >= hit.expiresAtMs) {
        store.delete(slug);
        return null;
      }
      return hit;
    },
    set(slug: string, status: 200 | 404, body: Record<string, unknown>, nowMs = Date.now()) {
      if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey) store.delete(oldestKey);
      }
      store.set(slug, { status, body, expiresAtMs: nowMs + ttlMs });
    },
    invalidate(slug: string) {
      store.delete(slug);
    },
    clear() {
      store.clear();
    },
  };
}
