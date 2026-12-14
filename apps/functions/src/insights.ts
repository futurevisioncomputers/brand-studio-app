import nodemailer from 'nodemailer';
import type {
  BrandArticle,
  BrandProfile,
  MailCampaign,
  MailSubscriber,
  PostInsightsMetrics,
  ReportSnapshot,
  SocialPlatform,
  SocialPost,
} from '@brand-studio/shared';
import type { SecretPayload } from './brandService';
import { FACEBOOK_GRAPH, instagramApiBase, type FetchLike } from './livePublisher';
import { HttpError } from './auth';

/** Fix 28: one SMTP connection reused for a whole newsletter chunk. */
export interface MailTransportLike {
  sendMail(options: Record<string, unknown>): Promise<unknown>;
  close?: () => void;
}

export interface ReportEmailSecret {
  mode: 'godaddy_smtp' | 'resend' | 'webhook';
  endpointUrl?: string;
  apiKey?: string;
  fromEmail?: string;
  fromName?: string;
  replyTo?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  signatureHtml?: string;
  weeklyReportEnabled?: boolean;
  dailyDigestEnabled?: boolean;
  monthlyReportEnabled?: boolean;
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

export function maskSecretValues(text: string, secret?: Partial<SecretPayload> | Partial<ReportEmailSecret>): string {
  let out = text;
  if (!secret) return out;
  const s = secret as Partial<SecretPayload> & Partial<ReportEmailSecret>;
  for (const val of [s.accessToken, s.refreshToken, s.clientSecret, s.apiKey, s.smtpPass]) {
    if (val) out = out.split(val).join('***');
  }
  return out;
}

export async function readJsonSafe(res: Response): Promise<Record<string, unknown>> {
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
/** Returns a working YouTube access token, refreshing it first when it is about to expire. */
export async function youTubeAccessToken(
  secret: SecretPayload,
  deps: { fetch?: FetchLike; onSecretRefresh?: (patch: Partial<SecretPayload>) => Promise<void> } = {},
): Promise<string> {
  const f = deps.fetch ?? fetch;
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

  return accessToken;
}

export async function fetchYouTubeVideoInsights(
  videoId: string,
  secret: SecretPayload,
  deps: { fetch?: FetchLike; nowIso?: string; onSecretRefresh?: (patch: Partial<SecretPayload>) => Promise<void> } = {},
): Promise<PostInsightsMetrics> {
  const f = deps.fetch ?? fetch;
  const nowIso = deps.nowIso ?? new Date().toISOString();
  const accessToken = await youTubeAccessToken(secret, deps);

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

export function sanitizeEmailSignatureHtml(raw?: string): string {
  return String(raw || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .trim();
}

/** Renders a clean HTML monthly ROI summary email for client delivery. */
export function renderMonthlyReportEmailHtml(brand: BrandProfile, snapshot: ReportSnapshot): string {
  const sig = sanitizeEmailSignatureHtml(brand.mailConfig?.signatureHtml);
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
    sig ? `<div style="margin-top:16px;background:#ffffff;padding:16px;border-radius:12px;">${sig}</div>` : '',
    `</div>`,
  ].join('');
}

export interface GenericEmailMessage {
  to: readonly string[];
  subject: string;
  html: string;
  text?: string;
  headers?: Record<string, string>;
  brandId?: string;
  brandName?: string;
  metadata?: Record<string, unknown>;
}

export interface EmailDeliveryResult {
  /** capped (fix 31): the brand's daily mail limit was reached, so nothing was sent. */
  status: 'not_configured' | 'sent' | 'failed' | 'capped';
  sentTo: string[];
  error?: string;
}

/**
 * Fix 31: reports, alerts and newsletters share one mailbox (GoDaddy blocks a mailbox that sends too much in a day),
 * so each brand has a daily total across all its mail. `mailConfig.dailyCap` overrides the default.
 */
export const DEFAULT_DAILY_MAIL_CAP = 200;

/**
 * Takes up to `n` mails from the brand's count for today and returns how many it may send:
 * all `n` or none when `allOrNothing`, otherwise whatever is left (0 when the cap is reached).
 */
export type MailQuota = (n: number, allOrNothing: boolean) => Promise<number>;

/** One step of the daily count: a new IST day starts at 0. The Firestore transaction stores `next`. */
export function mailUsageStep(
  prev: { day: string; count: number } | undefined,
  day: string,
  n: number,
  cap: number,
  allOrNothing: boolean,
): { granted: number; next: { day: string; count: number } } {
  const used = prev && prev.day === day ? Math.max(0, Number(prev.count) || 0) : 0;
  const left = Math.max(0, cap - used);
  const want = Math.max(0, Math.floor(n));
  const granted = allOrNothing ? (want <= left ? want : 0) : Math.min(want, left);
  return { granted, next: { day, count: used + granted } };
}

/** The "Most mails a day" setting: a whole number 1-5000; anything else keeps the saved value. */
export function parseDailyMailCap(raw: unknown, prev: number | undefined): number | undefined {
  if (raw === undefined || raw === null || raw === '') return prev;
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return prev;
  if (n < 1) return undefined;
  return Math.min(n, 5000);
}

export function dailyMailCapFor(brand: Pick<BrandProfile, 'mailConfig'>): number {
  const cap = Number(brand.mailConfig?.dailyCap);
  return Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : DEFAULT_DAILY_MAIL_CAP;
}

/** Sends an email via GoDaddy Domain SMTP (`smtpout.secureserver.net:465`), Resend API, or HTTPS Webhook. */
export async function sendConfiguredEmail(
  msg: GenericEmailMessage,
  config: ReportEmailSecret | null,
  f: FetchLike = fetch,
  /**
   * `quota` is required (fix 31), so every sender decides: the brand's daily count, or null where the
   * count was already taken (a newsletter chunk) or no brand mailbox is involved.
   */
  opts: { transport?: MailTransportLike; quota: MailQuota | null },
): Promise<EmailDeliveryResult> {
  const validRecipients = msg.to
    .map((e) => e.trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

  if (!validRecipients.length || !config) {
    return { status: 'not_configured', sentTo: [] };
  }

  if (opts.quota) {
    const granted = await opts.quota(validRecipients.length, true);
    if (granted < validRecipients.length) {
      return {
        status: 'capped',
        sentTo: [],
        error: `Daily mail limit reached for ${msg.brandName || msg.brandId || 'this brand'}; this mail was not sent.`,
      };
    }
  }

  const fromEmail = (config.fromEmail || config.smtpUser || 'info@futurevisioncomputers.com').trim();
  const fromHeader = config.fromName ? `"${config.fromName.replace(/"/g, '')}" <${fromEmail}>` : fromEmail;

  if (config.mode === 'godaddy_smtp') {
    const user = (config.smtpUser || config.fromEmail || '').trim();
    const pass = (config.smtpPass || config.apiKey || '').trim();
    const host = (config.smtpHost || 'smtpout.secureserver.net').trim();
    const port = Number(config.smtpPort) || 465;
    if (!user || !pass) {
      return { status: 'not_configured', sentTo: [] };
    }
    try {
      const transporter: MailTransportLike =
        opts.transport ??
        nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          auth: { user, pass },
        });
      await transporter.sendMail({
        from: fromHeader,
        to: validRecipients.join(', '),
        ...(config.replyTo ? { replyTo: config.replyTo } : {}),
        subject: msg.subject,
        html: msg.html,
        ...(msg.text ? { text: msg.text } : {}),
        ...(msg.headers ? { headers: msg.headers } : {}),
      });
      return { status: 'sent', sentTo: validRecipients };
    } catch (err) {
      return {
        status: 'failed',
        sentTo: [],
        error: maskSecretValues(err instanceof Error ? err.message : 'SMTP delivery failed', config),
      };
    }
  }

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
        from: fromHeader,
        to: validRecipients,
        ...(config.replyTo ? { reply_to: config.replyTo } : {}),
        subject: msg.subject,
        html: msg.html,
        ...(msg.text ? { text: msg.text } : {}),
        ...(msg.headers ? { headers: msg.headers } : {}),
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
        brandId: msg.brandId,
        brandName: msg.brandName,
        recipients: validRecipients,
        fromEmail,
        ...(config.replyTo ? { replyTo: config.replyTo } : {}),
        subject: msg.subject,
        html: msg.html,
        ...(msg.text ? { text: msg.text } : {}),
        ...(msg.metadata ?? {}),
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

/** Sends monthly report snapshot email via configured GoDaddy SMTP, Resend API, or HTTPS webhook. */
export async function deliverReportEmail(
  brand: BrandProfile,
  snapshot: ReportSnapshot,
  recipients: readonly string[],
  config: ReportEmailSecret | null,
  /** Fix 31: the brand's daily mail count (null: not counted). */
  quota: MailQuota | null,
  f: FetchLike = fetch,
): Promise<EmailDeliveryResult> {
  return sendConfiguredEmail(
    {
      brandId: brand.id,
      brandName: brand.name,
      to: recipients,
      subject: `${brand.name} — Monthly Social & ROI Report (${snapshot.month})`,
      html: renderMonthlyReportEmailHtml(brand, snapshot),
      metadata: { month: snapshot.month, snapshot },
    },
    config,
    f,
    { quota },
  );
}

export interface ArticleCrossPostSiteRow {
  target: string;
  label: string;
  status: 'posted' | 'posting' | 'failed' | 'pending_local_chrome' | 'manual_only' | 'skipped' | 'website';
  url?: string;
  views?: number;
  likes?: number;
  comments?: number;
  clicks?: number;
  message?: string;
}

/** Renders an Approval Reminder email when scheduled daily articles or posts were not approved before their slot. */
export function renderApprovalReminderEmailHtml(
  brand: BrandProfile,
  opts: {
    unapprovedArticles: ReadonlyArray<{ title: string; scheduledPublishAt?: string; hasCover: boolean }>;
    unapprovedPosts: ReadonlyArray<{ title: string; format: string; scheduledAt?: string }>;
    appUrl?: string;
  },
): string {
  const primary = escapeHtml(brand.creative.primaryColor || '#0f172a');
  const sig = sanitizeEmailSignatureHtml(brand.mailConfig?.signatureHtml);
  const appUrl = escapeSyndicationHtmlSafe(opts.appUrl || 'https://fv-brand-studio.web.app');
  const artRows = opts.unapprovedArticles
    .map(
      (a) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">Article</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;"><strong>${escapeHtml(a.title)}</strong>${a.hasCover ? '' : ' <span style="color:#b45309;">(16:9 cover pending)</span>'}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(a.scheduledPublishAt || 'Daily slot')}</td></tr>`,
    )
    .join('');
  const postRows = opts.unapprovedPosts
    .map(
      (p) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(p.format.toUpperCase())}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;"><strong>${escapeHtml(p.title)}</strong></td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(p.scheduledAt || 'Daily slot')}</td></tr>`,
    )
    .join('');

  return [
    `<div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;color:#0f172a;background:#f8fafc;padding:24px;">`,
    `<div style="background:${primary};color:#ffffff;padding:20px;border-radius:12px;">`,
    `<h1 style="margin:0;font-size:19px;">Approval Needed — ${escapeHtml(brand.name)}</h1>`,
    `<p style="margin:6px 0 0;font-size:13px;opacity:0.9;">Generated content is waiting for Manager approval before it can publish &amp; cross-post.</p>`,
    `</div>`,
    `<table style="width:100%;border-collapse:collapse;margin-top:16px;background:#ffffff;border-radius:12px;overflow:hidden;font-size:13px;">`,
    `<tr style="background:#f1f5f9;text-align:left;"><th style="padding:10px 12px;">Type</th><th style="padding:10px 12px;">Title</th><th style="padding:10px 12px;">Scheduled Slot</th></tr>`,
    artRows,
    postRows,
    `</table>`,
    `<p style="margin:16px 0;"><a href="${appUrl}" style="display:inline-block;background:${primary};color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700;font-size:13px;">Review &amp; Approve in Brand Studio</a></p>`,
    sig ? `<div style="margin-top:16px;background:#ffffff;padding:16px;border-radius:12px;">${sig}</div>` : '',
    `</div>`,
  ].join('');
}

/** Sends unapproved article/post reminder email to configured brand recipients. */
/** A short plain alert to the brand's owner mail (fix 53: offline CLI Bridge). */
export async function deliverOwnerAlertEmail(
  brand: BrandProfile,
  recipients: readonly string[],
  config: ReportEmailSecret | null,
  alert: { subject: string; lines: readonly string[] },
  /** Fix 31: the brand's daily mail count (null: not counted). */
  quota: MailQuota | null,
  f: FetchLike = fetch,
): Promise<EmailDeliveryResult> {
  const body = alert.lines.map((l) => `<p style="margin:0 0 10px;">${escapeHtml(l)}</p>`).join('');
  return sendConfiguredEmail(
    {
      brandId: brand.id,
      brandName: brand.name,
      to: recipients,
      subject: alert.subject,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;padding:20px;">${body}</div>`,
      text: alert.lines.join('\n'),
    },
    config,
    f,
    { quota },
  );
}

export async function deliverApprovalReminderEmail(
  brand: BrandProfile,
  recipients: readonly string[],
  config: ReportEmailSecret | null,
  opts: {
    unapprovedArticles: ReadonlyArray<{ title: string; scheduledPublishAt?: string; hasCover: boolean }>;
    unapprovedPosts: ReadonlyArray<{ title: string; format: string; scheduledAt?: string }>;
    appUrl?: string;
  },
  /** Fix 31: the brand's daily mail count (null: not counted). */
  quota: MailQuota | null,
  f: FetchLike = fetch,
): Promise<EmailDeliveryResult> {
  const count = opts.unapprovedArticles.length + opts.unapprovedPosts.length;
  return sendConfiguredEmail(
    {
      brandId: brand.id,
      brandName: brand.name,
      to: recipients,
      subject: `${brand.name} — ${count} item(s) waiting for approval before publishing`,
      html: renderApprovalReminderEmailHtml(brand, opts),
    },
    config,
    f,
    { quota },
  );
}

/** Renders a Per-Site Article Cross-Post Status & Engagement Stats report email. */
export function renderArticleCrossPostReportEmailHtml(
  brand: BrandProfile,
  article: Pick<BrandArticle, 'title' | 'canonicalUrl' | 'targetKeyword'>,
  rows: readonly ArticleCrossPostSiteRow[],
): string {
  const primary = escapeHtml(brand.creative.primaryColor || '#0f172a');
  const sig = sanitizeEmailSignatureHtml(brand.mailConfig?.signatureHtml);
  const bodyRows = rows
    .map((r) => {
      const badgeColor =
        r.status === 'posted' || r.status === 'website'
          ? '#047857'
          : r.status === 'failed'
            ? '#b91c1c'
            : '#b45309';
      const statsText = [
        typeof r.views === 'number' ? `${r.views} views` : '',
        typeof r.likes === 'number' ? `${r.likes} likes` : '',
        typeof r.comments === 'number' ? `${r.comments} comments` : '',
        typeof r.clicks === 'number' ? `${r.clicks} clicks` : '',
      ]
        .filter(Boolean)
        .join(' · ') || '—';
      const linkHtml = r.url
        ? `<a href="${escapeSyndicationHtmlSafe(r.url)}" style="color:#0f766e;">Open link</a>`
        : escapeHtml(r.message || 'Pending');
      return `<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:700;">${escapeHtml(r.label)}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:${badgeColor};font-weight:700;">${escapeHtml(r.status.replace(/_/g, ' ').toUpperCase())}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${linkHtml}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;">${escapeHtml(statsText)}</td></tr>`;
    })
    .join('');

  return [
    `<div style="font-family:Arial,sans-serif;max-width:700px;margin:0 auto;color:#0f172a;background:#f8fafc;padding:24px;">`,
    `<div style="background:${primary};color:#ffffff;padding:20px;border-radius:12px;">`,
    `<h1 style="margin:0;font-size:19px;">${escapeHtml(brand.name)} — Article Cross-Post &amp; Site Stats Report</h1>`,
    `<p style="margin:6px 0 0;font-size:13px;opacity:0.9;">${escapeHtml(article.title)} (Keyword: ${escapeHtml(article.targetKeyword)})</p>`,
    `</div>`,
    `<table style="width:100%;border-collapse:collapse;margin-top:16px;background:#ffffff;border-radius:12px;overflow:hidden;font-size:13px;">`,
    `<tr style="background:#f1f5f9;text-align:left;"><th style="padding:10px 12px;">Site</th><th style="padding:10px 12px;">Status</th><th style="padding:10px 12px;">Link / Notes</th><th style="padding:10px 12px;">Stats</th></tr>`,
    bodyRows,
    `</table>`,
    sig ? `<div style="margin-top:16px;background:#ffffff;padding:16px;border-radius:12px;">${sig}</div>` : '',
    `</div>`,
  ].join('');
}

/** Sends a Per-Site Article Cross-Post & Stats Report email via configured SMTP / Resend / Webhook. */
export async function deliverArticleCrossPostReportEmail(
  brand: BrandProfile,
  article: Pick<BrandArticle, 'title' | 'canonicalUrl' | 'targetKeyword'>,
  rows: readonly ArticleCrossPostSiteRow[],
  recipients: readonly string[],
  config: ReportEmailSecret | null,
  /** Fix 31: the brand's daily mail count (null: not counted). */
  quota: MailQuota | null,
  f: FetchLike = fetch,
): Promise<EmailDeliveryResult> {
  return sendConfiguredEmail(
    {
      brandId: brand.id,
      brandName: brand.name,
      to: recipients,
      subject: `${brand.name} — Cross-Post & Site Stats: ${article.title}`,
      html: renderArticleCrossPostReportEmailHtml(brand, article, rows),
    },
    config,
    f,
    { quota },
  );
}

/** Renders NERDIT-style Weekly Operational + Marketing Digest email HTML (published, funnel, token health & alerts). */
export function renderWeeklyDigestEmailHtml(
  brand: BrandProfile,
  opts: {
    weekLabel: string;
    postsPublished: number;
    articlesPublished: number;
    totalClicks: number;
    totalEnquiries: number;
    aiReferrerClicks: number;
    alerts: readonly string[];
  },
): string {
  const primary = escapeHtml(brand.creative.primaryColor || '#0f172a');
  const sig = sanitizeEmailSignatureHtml(brand.mailConfig?.signatureHtml);
  const alertRows = opts.alerts.length
    ? opts.alerts.map((a) => `<li style="margin:4px 0;color:#b45309;">${escapeHtml(a)}</li>`).join('')
    : `<li style="color:#047857;">All tokens healthy and publishing queue looks active.</li>`;

  return [
    `<div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;color:#0f172a;background:#f8fafc;padding:24px;">`,
    `<div style="background:${primary};color:#ffffff;padding:20px;border-radius:12px;">`,
    `<h1 style="margin:0;font-size:19px;">${escapeHtml(brand.name)} — Weekly Digest (${escapeHtml(opts.weekLabel)})</h1>`,
    `<p style="margin:6px 0 0;font-size:13px;opacity:0.9;">Brand Studio Monday Operations &amp; Traffic Summary</p>`,
    `</div>`,
    `<table style="width:100%;border-collapse:collapse;margin-top:16px;background:#ffffff;border-radius:12px;overflow:hidden;">`,
    `<tr><td style="padding:12px;border-bottom:1px solid #e2e8f0;"><strong>Posts &amp; Reels</strong><br/>${opts.postsPublished} published (7d)</td><td style="padding:12px;border-bottom:1px solid #e2e8f0;"><strong>Articles &amp; Backlinks</strong><br/>${opts.articlesPublished} published (7d)</td></tr>`,
    `<tr><td style="padding:12px;"><strong>Tracked Clicks</strong><br/>${opts.totalClicks} total (${opts.aiReferrerClicks} from AI engines)</td><td style="padding:12px;"><strong>New Leads / Enquiries</strong><br/>${opts.totalEnquiries} captured (7d)</td></tr>`,
    `</table>`,
    `<div style="margin-top:16px;background:#ffffff;padding:16px;border-radius:12px;">`,
    `<h2 style="margin:0 0 8px;font-size:15px;">Token Health &amp; Attention Required</h2>`,
    `<ul style="margin:0;padding-left:18px;font-size:13px;">${alertRows}</ul>`,
    `</div>`,
    sig ? `<div style="margin-top:16px;background:#ffffff;padding:16px;border-radius:12px;">${sig}</div>` : '',
    `</div>`,
  ].join('');
}

export const MAIL_CAMPAIGN_SEND_CAP = 200;

/** Wraps newsletter HTML with brand header & RFC-compliant one-click unsubscribe footer. */
export function buildBrandedNewsletterHtml(
  brand: Pick<BrandProfile, 'name' | 'website' | 'branches' | 'creative' | 'mailConfig'>,
  campaign: Pick<MailCampaign, 'subject' | 'preheader' | 'htmlBody'>,
  unsubscribeUrl: string,
  signatureHtml?: string,
): string {
  const primary = escapeHtml(brand.creative.primaryColor || '#0f172a');
  const sig = sanitizeEmailSignatureHtml(signatureHtml ?? brand.mailConfig?.signatureHtml);
  return [
    `<div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;background:#f8fafc;padding:20px;color:#0f172a;">`,
    campaign.preheader
      ? `<span style="display:none!important;opacity:0;color:transparent;height:0;width:0;">${escapeHtml(campaign.preheader)}</span>`
      : '',
    `<div style="background:${primary};color:#ffffff;padding:18px 22px;border-radius:12px 12px 0 0;">`,
    `<strong style="font-size:16px;">${escapeHtml(brand.name)}</strong>`,
    brand.website ? `<div style="font-size:12px;opacity:0.85;margin-top:2px;">${escapeHtml(brand.website)}</div>` : '',
    `</div>`,
    `<div style="background:#ffffff;padding:22px;border-radius:0 0 12px 12px;border:1px solid #e2e8f0;line-height:1.6;font-size:14px;">`,
    campaign.htmlBody,
    sig ? `<div style="margin-top:18px;padding-top:14px;border-top:1px solid #e2e8f0;">${sig}</div>` : '',
    `<hr style="border:none;border-top:1px solid #e2e8f0;margin:22px 0 14px;" />`,
    `<p style="font-size:12px;color:#64748b;margin:0;">${escapeHtml(brand.branches || brand.name)}</p>`,
    `<p style="font-size:12px;color:#64748b;margin:6px 0 0;">No longer want updates? <a href="${escapeSyndicationHtmlSafe(unsubscribeUrl)}" style="color:#0f766e;">Unsubscribe in 1 click</a>.</p>`,
    `</div>`,
    `</div>`,
  ].join('');
}

function escapeSyndicationHtmlSafe(url: string): string {
  return String(url || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** Fix 28: newsletter mails sent per run (request or scheduler), well inside the function time limit. */
export const NEWSLETTER_CHUNK = 50;

/** Fix 28: one pooled SMTP connection for a chunk (GoDaddy SMTP only; other modes send by HTTP). */
export function createPooledSmtpTransport(config: ReportEmailSecret | null): MailTransportLike | null {
  if (!config || config.mode !== 'godaddy_smtp') return null;
  const user = (config.smtpUser || config.fromEmail || '').trim();
  const pass = (config.smtpPass || config.apiKey || '').trim();
  if (!user || !pass) return null;
  const port = Number(config.smtpPort) || 465;
  return nodemailer.createTransport({
    host: (config.smtpHost || 'smtpout.secureserver.net').trim(),
    port,
    secure: port === 465,
    auth: { user, pass },
    pool: true,
    maxConnections: 1,
    maxMessages: NEWSLETTER_CHUNK,
  });
}

/** Fix 30: an import is saved only with the owner's tick that these people agreed to get the brand's email. */
export function subscriberConsentFields(
  body: { consent?: unknown } | undefined,
  uid: string,
  nowIso: string,
): { consentSource: 'import_confirmed'; consentAt: string; consentBy: string } {
  if (body?.consent !== true) {
    throw new HttpError(400, 'Tick "These people agreed to get email from this brand" before adding them.');
  }
  return { consentSource: 'import_confirmed', consentAt: nowIso, consentBy: uid };
}

/**
 * Sends one chunk of a newsletter (fix 28): only subscribers not yet sent, each recorded as soon as it is sent
 * (or failed), through one pooled connection. The scheduler sends the next chunk, so a stop never double-sends.
 */
export async function dispatchNewsletterToSubscribers(
  brand: BrandProfile,
  campaign: MailCampaign,
  subscribers: readonly MailSubscriber[],
  config: ReportEmailSecret | null,
  unsubscribeBaseUrl: string,
  f: FetchLike = fetch,
  opts: {
    alreadySent?: ReadonlySet<string>;
    recordSent?: (subId: string, status: 'sent' | 'failed') => Promise<void>;
    chunkSize?: number;
    transport?: MailTransportLike;
    /** Fix 31: the brand's daily count; the chunk takes what is left today and the rest wait for tomorrow. */
    quota: MailQuota | null;
  },
): Promise<{ sentCount: number; failedCount: number; errors: string[]; remaining: number; capped: boolean }> {
  const pending = subscribers.filter((s) => s.status === 'subscribed' && !opts.alreadySent?.has(s.id));
  const chunk = pending.slice(0, Math.min(opts.chunkSize ?? NEWSLETTER_CHUNK, MAIL_CAMPAIGN_SEND_CAP));
  const granted = opts.quota && chunk.length > 0 ? await opts.quota(chunk.length, false) : chunk.length;
  const activeSubs = chunk.slice(0, granted);
  const capped = activeSubs.length < chunk.length;
  if (activeSubs.length === 0) return { sentCount: 0, failedCount: 0, errors: [], remaining: pending.length, capped };
  const transport = opts.transport ?? createPooledSmtpTransport(config) ?? undefined;

  let sentCount = 0;
  let failedCount = 0;
  const errors: string[] = [];

  try {
  for (const sub of activeSubs) {
    const unsubUrl = `${unsubscribeBaseUrl}?brandId=${encodeURIComponent(brand.id)}&subId=${encodeURIComponent(sub.id)}&token=${encodeURIComponent(sub.unsubscribeToken)}`;
    const html = buildBrandedNewsletterHtml(brand, campaign, unsubUrl, config?.signatureHtml);
    const res = await sendConfiguredEmail(
      {
        brandId: brand.id,
        brandName: brand.name,
        to: [sub.email],
        subject: campaign.subject,
        html,
        text: campaign.textBody || `${campaign.subject}\n\nUnsubscribe: ${unsubUrl}`,
        headers: {
          'List-Unsubscribe': `<${unsubUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      },
      config,
      f,
      // The chunk's count was taken above, so each mail does not take it again.
      { ...(transport ? { transport } : {}), quota: null },
    );
    if (res.status === 'sent') {
      sentCount += 1;
      await opts.recordSent?.(sub.id, 'sent');
    } else {
      failedCount += 1;
      await opts.recordSent?.(sub.id, 'failed');
      if (res.error && errors.length < 5) errors.push(`${sub.email}: ${res.error}`);
    }
  }
  } finally {
    if (!opts.transport) transport?.close?.();
  }

  return { sentCount, failedCount, errors, remaining: pending.length - activeSubs.length, capped };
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
  lastWeeklyReportWeek?: string;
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

/** Returns ISO week key (`YYYY-Www`) in IST for weekly Monday digests. */
function istIsoWeekKey(istDate: Date): string {
  const tmp = new Date(Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Evaluates once-a-day insights sync, Monday weekly digest & once-a-month (1st >= 09:00 IST) report markers
 * so all run cleanly inside the single `runScheduledSocialPosts` job.
 */
export function evaluatePeriodicSchedulerTasks(
  state: PeriodicSchedulerState | undefined,
  now: Date = new Date(),
): {
  istDateKey: string;
  istWeekKey: string;
  prevMonthKey: string;
  runDailyInsights: boolean;
  runWeeklyDigest: boolean;
  runMonthlyReports: boolean;
} {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const day = ist.getUTCDate();
  const hour = ist.getUTCHours();
  const dow = ist.getUTCDay(); // 1 === Monday

  const istDateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const istWeekKey = istIsoWeekKey(ist);
  const prev = new Date(Date.UTC(year, month - 2, 1));
  const prevMonthKey = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;

  return {
    istDateKey,
    istWeekKey,
    prevMonthKey,
    runDailyInsights: state?.lastDailyInsightsDate !== istDateKey,
    runWeeklyDigest: dow === 1 && hour >= 9 && state?.lastWeeklyReportWeek !== istWeekKey,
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
