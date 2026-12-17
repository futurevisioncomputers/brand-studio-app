import { getFirestore } from 'firebase-admin/firestore';
import {
  formatIstDateTime,
  type BrandArticle,
  type BrandProfile,
  type DesignRequest,
  type Enquiry,
  type HistoryPost,
  type PaidPerformanceSnapshot,
  type SocialPlatform,
  type SocialPost,
  type TrackedLink,
} from '@brand-studio/shared';
import type { FetchLike } from './livePublisher';
import { resolveGoogleWorkspaceAccessToken, type GoogleWorkspaceSecret } from './googleWorkspace';
import type { PaidAnalyticsSecret } from './paidAnalytics';

const db = () => getFirestore();
const DAY_MS = 86_400_000;
const CACHE_TTL_MS = 12 * 3_600_000;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

function maskErrorText(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return String(raw)
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{10,}/gi, '$1***')
    .replace(/((?:access_token|token|key|secret|password)=)[^&\s]+/gi, '$1***')
    .replace(/\b(?:EAAG|EAA|ya29\.|AIza|sk-|ghp_|bs_mcp_)[A-Za-z0-9._-]{8,}\b/g, '***')
    .trim()
    .slice(0, 180);
}

function firstLine(text: string | undefined, max = 120): string {
  return String(text || '').split('\n')[0].replace(/\s+/g, ' ').trim().slice(0, max);
}

function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return round1(sorted[mid]);
  return round1((sorted[mid - 1] + sorted[mid]) / 2);
}

function isOlderThan(iso: string | undefined, maxAgeMs: number, nowMs: number): boolean {
  if (!iso) return true;
  const ms = Date.parse(iso);
  return !Number.isFinite(ms) || nowMs - ms > maxAgeMs;
}

// ============================================================================
// Tool 3: brand_post_queue
// ============================================================================

export type QueueStatusFilter =
  | 'drafted'
  | 'scheduled'
  | 'manual_post'
  | 'posting'
  | 'posted'
  | 'partly_posted'
  | 'failed'
  | 'skipped'
  | 'all';

function normalizeQueueStatusFilter(raw?: string): QueueStatusFilter {
  const s = String(raw || 'all').trim().toLowerCase().replace(/\s+/g, '_');
  if (s === 'pending' || s === 'drafted') return 'drafted';
  if (s === 'scheduled') return 'scheduled';
  if (s === 'manual_queue' || s === 'manual_post') return 'manual_post';
  if (s === 'posting') return 'posting';
  if (s === 'posted') return 'posted';
  if (s === 'partial' || s === 'partly_posted') return 'partly_posted';
  if (s === 'failed') return 'failed';
  if (s === 'skipped') return 'skipped';
  return 'all';
}

function mapSocialPostStatusLabel(status: SocialPost['status']): Exclude<QueueStatusFilter, 'all'> {
  if (status === 'pending') return 'drafted';
  if (status === 'manual_queue') return 'manual_post';
  if (status === 'partial') return 'partly_posted';
  return status;
}

function mapArticleStatusLabel(status: BrandArticle['status']): Exclude<QueueStatusFilter, 'all'> {
  if (status === 'draft' || status === 'proposed') return 'drafted';
  if (status === 'approved' || status === 'waiting_live') return 'scheduled';
  return 'posted';
}

export function buildPostQueueReport(
  brand: Pick<BrandProfile, 'id' | 'name'>,
  data: {
    posts: readonly SocialPost[];
    articles: readonly BrandArticle[];
    designRequests: readonly DesignRequest[];
  },
  opts: {
    status?: string;
    daysBack?: number;
    daysAhead?: number;
    includeArticles?: boolean;
    limit?: number;
    nowIso?: string;
  } = {},
) {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const daysBack = Math.min(Math.max(Math.trunc(Number(opts.daysBack ?? 7)), 0), 90);
  const daysAhead = Math.min(Math.max(Math.trunc(Number(opts.daysAhead ?? 7)), 0), 90);
  const minMs = nowMs - daysBack * DAY_MS;
  const maxMs = nowMs + daysAhead * DAY_MS;
  const statusFilter = normalizeQueueStatusFilter(opts.status);
  const includeArticles = opts.includeArticles !== false;
  const limit = Math.min(Math.max(Math.trunc(Number(opts.limit || 25)), 1), 50);

  const designById = new Map(
    data.designRequests.filter((d) => d.brandId === brand.id).map((d) => [d.id, d]),
  );

  const inWindow = (iso?: string) => {
    if (!iso) return true;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) && ms >= minMs && ms <= maxMs;
  };

  const postCountsByStatus: Record<string, number> = {};
  const articleCountsByStatus: Record<string, number> = {};
  const items: Array<Record<string, unknown> & { _sortMs: number }> = [];

  for (const p of data.posts) {
    if (p.brandId !== brand.id) continue;
    const refIso = p.scheduledAt || p.updatedAt || p.createdAt;
    if (!inWindow(refIso)) continue;
    const label = mapSocialPostStatusLabel(p.status);
    postCountsByStatus[label] = (postCountsByStatus[label] ?? 0) + 1;
    if (statusFilter !== 'all' && label !== statusFilter) continue;

    const linkedReq = p.designRequestId ? designById.get(p.designRequestId) : undefined;
    let waitingOn: string | null = null;
    if (label === 'drafted') {
      if (linkedReq?.status === 'waiting_for_canva') waitingOn = 'Canva sign-in on PC';
      else if (linkedReq && (linkedReq.status === 'waiting_for_pc' || linkedReq.status === 'in_progress')) {
        waitingOn = 'design request at PC';
      } else {
        waitingOn = 'approval';
      }
    } else if (label === 'manual_post') {
      waitingOn = p.manualMusicCue ? `manual post (music: ${p.manualMusicCue})` : 'manual post';
    } else if (label === 'scheduled') {
      waitingOn = `scheduled slot (${formatIstDateTime(p.scheduledAt)})`;
    } else if (label === 'posting') {
      waitingOn = 'publishing in progress';
    } else if (label === 'failed' || label === 'partly_posted') {
      waitingOn = 'fix or retry failed platform';
    }

    const platformResults: Record<string, unknown> = {};
    let latestPostedIso = '';
    for (const [pf, res] of Object.entries(p.results ?? {})) {
      if (!res) continue;
      if (res.status === 'posted' && res.at && res.at > latestPostedIso) latestPostedIso = res.at;
      platformResults[pf] = {
        status: res.status,
        ...(res.postUrl ? { postUrl: res.postUrl } : {}),
        ...(res.error ? { error: maskErrorText(res.error) } : {}),
        atIst: formatIstDateTime(res.at),
      };
    }

    items.push({
      _sortMs: Date.parse(refIso) || 0,
      kind: 'post',
      id: p.id,
      title: p.title,
      format: p.format,
      platforms: p.scheduledPlatforms?.length ? p.scheduledPlatforms : p.platforms,
      status: label,
      scheduledAtIst: p.scheduledAt ? formatIstDateTime(p.scheduledAt) : null,
      postedAtIst: latestPostedIso ? formatIstDateTime(latestPostedIso) : null,
      waitingOn,
      ...(p.errorAlert ? { error: maskErrorText(p.errorAlert) } : {}),
      platformResults,
    });
  }

  if (includeArticles) {
    for (const a of data.articles) {
      if (a.brandId !== brand.id) continue;
      const refIso = a.scheduledPublishAt || a.updatedAt || a.createdAt;
      if (!inWindow(refIso)) continue;
      const label = mapArticleStatusLabel(a.status);
      articleCountsByStatus[label] = (articleCountsByStatus[label] ?? 0) + 1;
      if (statusFilter !== 'all' && label !== statusFilter) continue;

      let waitingOn: string | null = null;
      if (a.status === 'draft' || a.status === 'proposed') {
        waitingOn = a.factCheckStatus === 'held' ? 'numeric fact verification' : 'approval';
      } else if (a.status === 'approved') {
        waitingOn = 'website publish';
      } else if (a.status === 'waiting_live') {
        waitingOn = 'website going live';
      }

      const syndicationResults: Record<string, unknown> = {};
      for (const [target, meta] of Object.entries(a.syndicationMeta ?? {})) {
        if (!meta) continue;
        syndicationResults[target] = {
          status: meta.status,
          ...(meta.url ? { url: meta.url } : {}),
          ...(meta.error ? { error: maskErrorText(meta.error) } : {}),
        };
      }

      items.push({
        _sortMs: Date.parse(refIso) || 0,
        kind: 'article',
        id: a.id,
        title: a.title,
        format: 'article',
        platforms: Object.keys(a.syndicationMeta ?? a.syndicationLinks ?? {}),
        status: label,
        rawStatus: a.status,
        scheduledAtIst: a.scheduledPublishAt ? formatIstDateTime(a.scheduledPublishAt) : null,
        postedAtIst: a.status === 'published_site' || a.status === 'syndicated' ? formatIstDateTime(a.updatedAt) : null,
        waitingOn,
        ...(a.canonicalUrl ? { liveUrl: a.canonicalUrl } : {}),
        platformResults: syndicationResults,
      });
    }
  }

  const waitingDesignRequests = data.designRequests
    .filter((d) => d.brandId === brand.id && d.status !== 'completed')
    .slice(0, 15)
    .map((d) => ({
      id: d.id,
      topic: d.topic,
      format: d.format,
      kind: d.kind || 'social',
      status: d.status,
      updatedAtIst: formatIstDateTime(d.updatedAt),
    }));

  items.sort((a, b) => b._sortMs - a._sortMs);
  const slimItems = items.slice(0, limit).map(({ _sortMs: _s, ...rest }) => rest);

  return {
    brandId: brand.id,
    brandName: brand.name,
    window: { daysBack, daysAhead, status: statusFilter, includeArticles },
    generatedAtIst: formatIstDateTime(nowIso),
    postCountsByStatus,
    ...(includeArticles ? { articleCountsByStatus } : {}),
    designRequestsWaitingCount: waitingDesignRequests.length,
    waitingDesignRequests,
    totalMatched: items.length,
    shown: slimItems.length,
    items: slimItems,
  };
}

export async function getBrandPostQueue(
  brand: BrandProfile,
  opts: {
    status?: string;
    daysBack?: number;
    daysAhead?: number;
    includeArticles?: boolean;
    limit?: number;
  } = {},
) {
  const [postsSnap, artsSnap, drSnap] = await Promise.all([
    db().collection('socialPosts').where('brandId', '==', brand.id).get(),
    opts.includeArticles === false
      ? Promise.resolve(null)
      : db().collection('articles').where('brandId', '==', brand.id).get(),
    db().collection('designRequests').where('brandId', '==', brand.id).get(),
  ]);

  return buildPostQueueReport(
    brand,
    {
      posts: postsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) })),
      articles: artsSnap ? artsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) })) : [],
      designRequests: drSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DesignRequest, 'id'>) })),
    },
    opts,
  );
}

// ============================================================================
// Tool 1: brand_post_performance
// ============================================================================

export type PerfPlatform = 'instagram' | 'facebook' | 'youtube';
export type PerfFormat = 'reel' | 'carousel' | 'feed';

export interface NormalizedPostMetricRow {
  dedupeKey: string;
  platform: PerfPlatform;
  format: PerfFormat;
  postedAt: string;
  captionFirstLine: string;
  publicLink: string | null;
  views: number;
  reach: number;
  saves: number;
  shares: number;
  comments: number;
  likes: number;
  avgWatchSec: number | null;
  savesAndSharesPer100Reach: number;
  outlierScore: number | null;
  outlierLabel: 'outlier' | 'low' | 'normal' | null;
  outlierNote?: string;
}

export interface PostPerformanceSummaryDoc {
  brandId: string;
  generatedAt: string;
  rows: NormalizedPostMetricRow[];
}

function normalizeHistoryFormat(t: HistoryPost['type']): PerfFormat {
  if (t === 'reel') return 'reel';
  if (t === 'carousel') return 'carousel';
  return 'feed';
}

function normalizeSocialFormat(f: SocialPost['format']): PerfFormat | null {
  if (f === 'reel') return 'reel';
  if (f === 'carousel') return 'carousel';
  if (f === 'feed') return 'feed';
  return null;
}

/** Combines `socialPosts` + `postHistory`, deduplicates by platform post ID, and computes 60d prior-median outlier scores. */
export function buildPostPerformanceSummary(
  brandId: string,
  socialPosts: readonly SocialPost[],
  historyPosts: readonly HistoryPost[],
  nowIso: string = new Date().toISOString(),
): PostPerformanceSummaryDoc {
  const byKey = new Map<string, Omit<NormalizedPostMetricRow, 'outlierScore' | 'outlierLabel' | 'outlierNote'>>();

  // 1. Seed from imported past posts (carry avgWatchSec for IG reels + full history).
  for (const h of historyPosts) {
    if (h.brandId !== brandId) continue;
    if (h.platform !== 'instagram' && h.platform !== 'facebook' && h.platform !== 'youtube') continue;
    const postedMs = Date.parse(h.postedAt);
    if (!Number.isFinite(postedMs)) continue;
    const dedupeKey = `${h.platform}:${h.mediaId}`;
    const reach = Number(h.reach) || 0;
    const views = Number(h.views) || 0;
    const saves = Number(h.saves) || 0;
    const shares = Number(h.shares) || 0;
    byKey.set(dedupeKey, {
      dedupeKey,
      platform: h.platform,
      format: normalizeHistoryFormat(h.type),
      postedAt: new Date(postedMs).toISOString(),
      captionFirstLine: firstLine(h.captionHead, 120),
      publicLink: h.permalink || null,
      views,
      reach,
      saves,
      shares,
      comments: Number(h.comments) || 0,
      likes: Number(h.likes) || 0,
      avgWatchSec: typeof h.avgWatchSec === 'number' ? round1(h.avgWatchSec) : null,
      savesAndSharesPer100Reach: reach > 0 ? round1(((saves + shares) / reach) * 100) : 0,
    });
  }

  // 2. Merge Brand Studio posts (dedupe by platform postId; prefer richer/newer metrics without dropping avgWatchSec).
  for (const p of socialPosts) {
    if (p.brandId !== brandId) continue;
    if (p.status !== 'posted' && p.status !== 'partial') continue;
    const format = normalizeSocialFormat(p.format);
    if (!format) continue;

    for (const [pfRaw, res] of Object.entries(p.results ?? {})) {
      if (pfRaw !== 'instagram' && pfRaw !== 'facebook' && pfRaw !== 'youtube') continue;
      if (!res || res.status !== 'posted') continue;
      const ins = res.insights;
      if (!ins) continue;
      const mediaId = String(res.postId || p.id).trim();
      const dedupeKey = `${pfRaw}:${mediaId}`;
      const postedIso = res.at || p.scheduledAt || p.updatedAt || p.createdAt;
      const postedMs = Date.parse(postedIso);
      if (!Number.isFinite(postedMs)) continue;

      const prev = byKey.get(dedupeKey);
      const views = Math.max(Number(ins.views) || 0, prev?.views ?? 0);
      const reach = Math.max(Number(ins.reach) || 0, prev?.reach ?? 0);
      const saves = Math.max(Number(ins.saves) || 0, prev?.saves ?? 0);
      const shares = Math.max(Number(ins.shares) || 0, prev?.shares ?? 0);
      const comments = Math.max(Number(ins.comments) || 0, prev?.comments ?? 0);
      const likes = Math.max(Number(ins.likes) || 0, prev?.likes ?? 0);
      const caption =
        pfRaw === 'facebook'
          ? p.facebookText || p.instagramCaption || p.title
          : pfRaw === 'youtube'
            ? p.youtubeTitle || p.youtubeText || p.title
            : p.instagramCaption || p.title;

      byKey.set(dedupeKey, {
        dedupeKey,
        platform: pfRaw,
        format,
        postedAt: prev?.postedAt || new Date(postedMs).toISOString(),
        captionFirstLine: firstLine(caption, 120) || prev?.captionFirstLine || p.title.slice(0, 120),
        publicLink: res.postUrl || prev?.publicLink || null,
        views,
        reach,
        saves,
        shares,
        comments,
        likes,
        avgWatchSec: prev?.avgWatchSec ?? null,
        savesAndSharesPer100Reach: reach > 0 ? round1(((saves + shares) / reach) * 100) : 0,
      });
    }
  }

  // Keep up to last 180 days of rows so 90-day queries still have 60 days of prior baseline history.
  const nowMs = Date.parse(nowIso) || Date.now();
  const keepCutoffMs = nowMs - 180 * DAY_MS;
  const allRows = [...byKey.values()]
    .filter((r) => Date.parse(r.postedAt) >= keepCutoffMs)
    .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));

  // Compute outlier score per post against same-format posts in the 60 days BEFORE that post.
  const rows: NormalizedPostMetricRow[] = allRows.map((row) => {
    const rowMs = Date.parse(row.postedAt);
    const priorStart = rowMs - 60 * DAY_MS;
    const priorViews = allRows
      .filter(
        (cand) =>
          cand.dedupeKey !== row.dedupeKey &&
          cand.format === row.format &&
          Date.parse(cand.postedAt) >= priorStart &&
          Date.parse(cand.postedAt) < rowMs &&
          cand.views > 0,
      )
      .map((cand) => cand.views);

    if (priorViews.length < 10) {
      return {
        ...row,
        outlierScore: null,
        outlierLabel: null,
        outlierNote: `Fewer than 10 earlier ${row.format} posts with views in the prior 60 days (${priorViews.length}/10).`,
      };
    }

    const med = medianOf(priorViews) || 0;
    if (med <= 0 || row.views <= 0) {
      return {
        ...row,
        outlierScore: null,
        outlierLabel: null,
        outlierNote: row.views <= 0 ? 'Post has 0 recorded views yet.' : 'Prior median views is 0.',
      };
    }

    const score = round2(row.views / med);
    const outlierLabel: 'outlier' | 'low' | 'normal' =
      score >= 3 ? 'outlier' : score <= 0.3 ? 'low' : 'normal';
    return {
      ...row,
      outlierScore: score,
      outlierLabel,
    };
  });

  return {
    brandId,
    generatedAt: nowIso,
    rows,
  };
}

export function queryPostPerformanceSummary(
  doc: PostPerformanceSummaryDoc,
  opts: {
    daysBack?: number;
    platform?: string;
    format?: string;
    limit?: number;
    nowIso?: string;
  } = {},
) {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const daysBack = Math.min(Math.max(Math.trunc(Number(opts.daysBack ?? 28)), 7), 90);
  const cutoffMs = nowMs - daysBack * DAY_MS;
  const pfFilter = String(opts.platform || 'all').trim().toLowerCase();
  const fmtFilter = String(opts.format || 'all').trim().toLowerCase();
  const limit = Math.min(Math.max(Math.trunc(Number(opts.limit || 25)), 1), 50);

  const inWindow = doc.rows.filter((r) => {
    const ms = Date.parse(r.postedAt);
    if (!Number.isFinite(ms) || ms < cutoffMs) return false;
    if (pfFilter !== 'all' && r.platform !== pfFilter) return false;
    if (fmtFilter !== 'all' && r.format !== fmtFilter) return false;
    return true;
  });

  const baselineByFormat: Record<
    string,
    {
      posts: number;
      medianViews: number | null;
      medianReach: number | null;
      medianSavesAndSharesPer100Reach: number | null;
    }
  > = {};

  for (const fmt of ['reel', 'carousel', 'feed'] as const) {
    const subset = inWindow.filter((r) => r.format === fmt);
    if (subset.length === 0) continue;
    baselineByFormat[fmt] = {
      posts: subset.length,
      medianViews: medianOf(subset.filter((x) => x.views > 0).map((x) => x.views)),
      medianReach: medianOf(subset.filter((x) => x.reach > 0).map((x) => x.reach)),
      medianSavesAndSharesPer100Reach: medianOf(
        subset.filter((x) => x.reach > 0).map((x) => x.savesAndSharesPer100Reach),
      ),
    };
  }

  const ranked = [...inWindow]
    .sort((a, b) => (b.outlierScore ?? 0) - (a.outlierScore ?? 0) || b.views - a.views || b.reach - a.reach)
    .slice(0, limit)
    .map((r) => ({
      captionFirstLine: r.captionFirstLine,
      format: r.format,
      platform: r.platform,
      postedAtIst: formatIstDateTime(r.postedAt),
      publicLink: r.publicLink,
      views: r.views,
      reach: r.reach,
      saves: r.saves,
      shares: r.shares,
      comments: r.comments,
      likes: r.likes,
      ...(r.format === 'reel' ? { avgWatchSec: r.avgWatchSec } : {}),
      savesAndSharesPer100Reach: r.savesAndSharesPer100Reach,
      ...(r.outlierScore !== null ? { outlierScore: r.outlierScore, outlierLabel: r.outlierLabel } : {}),
      ...(r.outlierNote ? { outlierNote: r.outlierNote } : {}),
    }));

  return {
    brandId: doc.brandId,
    daysBack,
    platform: pfFilter,
    format: fmtFilter,
    generatedAtIst: formatIstDateTime(doc.generatedAt),
    totalMatchedPosts: inWindow.length,
    outliersCount: inWindow.filter((r) => r.outlierLabel === 'outlier').length,
    lowCount: inWindow.filter((r) => r.outlierLabel === 'low').length,
    baselineByFormat,
    posts: ranked,
  };
}

export async function rebuildAndSavePostPerformanceSummary(
  brandId: string,
  nowIso: string = new Date().toISOString(),
): Promise<PostPerformanceSummaryDoc> {
  const cutoffIso = new Date((Date.parse(nowIso) || Date.now()) - 180 * DAY_MS).toISOString();
  const [postsSnap, histSnap] = await Promise.all([
    db().collection('socialPosts').where('brandId', '==', brandId).get(),
    db()
      .collection('postHistory')
      .where('brandId', '==', brandId)
      .where('postedAt', '>=', cutoffIso)
      .orderBy('postedAt', 'desc')
      .limit(1500)
      .get(),
  ]);

  const doc = buildPostPerformanceSummary(
    brandId,
    postsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) })),
    histSnap.docs.map((d) => d.data() as HistoryPost),
    nowIso,
  );
  await db().doc(`brands/${brandId}/analyticsReports/mcpPostPerformance`).set(doc);
  return doc;
}

export async function getBrandPostPerformance(
  brand: BrandProfile,
  opts: {
    daysBack?: number;
    platform?: string;
    format?: string;
    limit?: number;
    refresh?: boolean;
  } = {},
) {
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const ref = db().doc(`brands/${brand.id}/analyticsReports/mcpPostPerformance`);
  const snap = opts.refresh ? null : await ref.get();
  let doc = snap?.exists ? (snap.data() as PostPerformanceSummaryDoc) : null;
  if (opts.refresh || !doc?.rows || isOlderThan(doc.generatedAt, CACHE_TTL_MS, nowMs)) {
    doc = await rebuildAndSavePostPerformanceSummary(brand.id, nowIso);
  }
  return queryPostPerformanceSummary(doc, { ...opts, nowIso });
}

// ============================================================================
// Tool 4: brand_enquiry_sources
// ============================================================================

export function computeEnquirySources(
  brand: Pick<BrandProfile, 'id' | 'name'>,
  data: {
    enquiries: readonly Enquiry[];
    posts: readonly SocialPost[];
    trackedLinks: readonly TrackedLink[];
    paidSnapshot?: PaidPerformanceSnapshot | null;
  },
  opts: {
    daysBack?: number;
    groupBy?: string;
    status?: string;
    nowIso?: string;
  } = {},
) {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const daysBack = Math.min(Math.max(Math.trunc(Number(opts.daysBack ?? 30)), 7), 90);
  const cutoffMs = nowMs - daysBack * DAY_MS;
  const groupBy =
    opts.groupBy === 'post' || opts.groupBy === 'ad' ? opts.groupBy : 'channel';
  const statusFilter =
    opts.status === 'new' ||
    opts.status === 'contacted' ||
    opts.status === 'converted' ||
    opts.status === 'lost'
      ? opts.status
      : 'all';

  const postById = new Map(data.posts.filter((p) => p.brandId === brand.id).map((p) => [p.id, p]));
  const clicksByPost = new Map<string, number>();
  const clicksByChannel = new Map<string, number>();

  for (const link of data.trackedLinks) {
    if (link.brandId !== brand.id) continue;
    const c = Number(link.clicks) || 0;
    if (link.postId) clicksByPost.set(link.postId, (clicksByPost.get(link.postId) ?? 0) + c);
    const chKey = link.platform || link.targetType || 'link';
    clicksByChannel.set(chKey, (clicksByChannel.get(chKey) ?? 0) + c);
  }

  const windowEnquiries = data.enquiries.filter((e) => {
    if (e.brandId !== brand.id) return false;
    const ms = Date.parse(e.createdAt);
    if (!Number.isFinite(ms) || ms < cutoffMs) return false;
    if (statusFilter !== 'all' && e.status !== statusFilter) return false;
    return true;
  });

  let contactedTotal = 0;
  let convertedTotal = 0;
  let unknownSourceCount = 0;

  type GroupStat = { key: string; label: string; enquiries: number; contacted: number; converted: number; clicks?: number };
  const channelMap = new Map<string, GroupStat>();
  const postMap = new Map<string, GroupStat>();
  const adMap = new Map<string, GroupStat>();

  const bump = (m: Map<string, GroupStat>, key: string, label: string, e: Enquiry) => {
    const cur = m.get(key) ?? { key, label, enquiries: 0, contacted: 0, converted: 0 };
    cur.enquiries += 1;
    if (e.status === 'contacted' || e.status === 'converted') cur.contacted += 1;
    if (e.status === 'converted') cur.converted += 1;
    m.set(key, cur);
  };

  for (const e of windowEnquiries) {
    if (e.status === 'contacted' || e.status === 'converted') contactedTotal += 1;
    if (e.status === 'converted') convertedTotal += 1;
    if (!e.sourcePostId && !e.sourceAdId && !e.sourceAdName) unknownSourceCount += 1;

    const chKey = e.platform ? `${e.source} (${e.platform})` : e.source;
    bump(channelMap, chKey, chKey, e);

    if (e.sourcePostId) {
      const p = postById.get(e.sourcePostId);
      const label = p ? firstLine(p.instagramCaption || p.facebookText || p.title, 120) : e.sourcePostId;
      bump(postMap, e.sourcePostId, label, e);
    }

    if (e.sourceAdId || e.sourceAdName) {
      const adKey = e.sourceAdId || e.sourceAdName!;
      const adLabel = e.sourceAdName || e.sourceAdId!;
      bump(adMap, adKey, adLabel, e);
    }
  }

  const finalizeGroups = (m: Map<string, GroupStat>, withPostClicks = false) =>
    [...m.values()]
      .map((g) => {
        const clicks = withPostClicks ? (clicksByPost.get(g.key) ?? 0) : undefined;
        return {
          key: g.key,
          label: g.label,
          enquiries: g.enquiries,
          contacted: g.contacted,
          converted: g.converted,
          conversionRate: g.enquiries > 0 ? round1((g.converted / g.enquiries) * 100) : 0,
          ...(clicks !== undefined
            ? {
                clicks,
                clicksPerEnquiry: g.enquiries > 0 && clicks > 0 ? round1(clicks / g.enquiries) : null,
              }
            : {}),
        };
      })
      .sort((a, b) => b.enquiries - a.enquiries || b.converted - a.converted);

  const topPosts = finalizeGroups(postMap, true)
    .slice(0, 10)
    .map((g) => {
      const p = postById.get(g.key);
      const publicLink = p
        ? Object.values(p.results ?? {}).find((r) => r?.postUrl)?.postUrl ?? null
        : null;
      return {
        postId: g.key,
        captionFirstLine: g.label,
        format: p?.format ?? null,
        publicLink,
        enquiries: g.enquiries,
        contacted: g.contacted,
        converted: g.converted,
        conversionRate: g.conversionRate,
        clicks: g.clicks ?? 0,
        clicksPerEnquiry: g.clicksPerEnquiry,
      };
    });

  const metaChannel = data.paidSnapshot?.channels.find((c) => c.channel === 'meta_ads');
  const topAds = finalizeGroups(adMap, false)
    .slice(0, 10)
    .map((g) => ({
      adId: g.key,
      adOrCampaignName: g.label,
      enquiries: g.enquiries,
      contacted: g.contacted,
      converted: g.converted,
      conversionRate: g.conversionRate,
      ...(metaChannel
        ? {
            metaAccountSpend: metaChannel.spend,
            currency: data.paidSnapshot?.currency || 'INR',
          }
        : {}),
    }));

  const groups =
    groupBy === 'post'
      ? finalizeGroups(postMap, true).slice(0, 25)
      : groupBy === 'ad'
        ? finalizeGroups(adMap, false).slice(0, 25)
        : finalizeGroups(channelMap, false);

  const totalEnquiries = windowEnquiries.length;
  return {
    brandId: brand.id,
    brandName: brand.name,
    daysBack,
    groupBy,
    status: statusFilter,
    generatedAtIst: formatIstDateTime(nowIso),
    totals: {
      enquiries: totalEnquiries,
      contacted: contactedTotal,
      converted: convertedTotal,
      conversionRate: totalEnquiries > 0 ? round1((convertedTotal / totalEnquiries) * 100) : 0,
    },
    groups,
    topPosts,
    topAds,
    unknownSource: {
      count: unknownSourceCount,
      sharePct: totalEnquiries > 0 ? round1((unknownSourceCount / totalEnquiries) * 100) : 0,
      note: 'Includes QR-scanner WhatsApp chats and enquiries recorded before Click-to-WhatsApp referral tracking.',
    },
  };
}

export async function getBrandEnquirySources(
  brand: BrandProfile,
  opts: { daysBack?: number; groupBy?: string; status?: string } = {},
) {
  const [enqSnap, postsSnap, linksSnap, paidSnap] = await Promise.all([
    db().collection('enquiries').where('brandId', '==', brand.id).get(),
    db().collection('socialPosts').where('brandId', '==', brand.id).get(),
    db().collection('trackedLinks').where('brandId', '==', brand.id).get(),
    db().doc(`brands/${brand.id}/analyticsReports/paidSnapshot`).get(),
  ]);

  return computeEnquirySources(
    brand,
    {
      enquiries: enqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enquiry, 'id'>) })),
      posts: postsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) })),
      trackedLinks: linksSnap.docs.map((d) => ({ code: d.id, ...(d.data() as Omit<TrackedLink, 'code'>) })),
      paidSnapshot: paidSnap.exists
        ? (paidSnap.data() as PaidPerformanceSnapshot)
        : (brand.latestPaidSnapshot ?? null),
    },
    opts,
  );
}

// ============================================================================
// Tool 2: brand_article_reads
// ============================================================================

export interface Ga4PageMetrics {
  pagePath: string;
  pageViews: number;
  visitors: number;
  avgEngagementSec: number;
  engagementRate: number;
  topSources: Array<{ sourceMedium: string; views: number }>;
}

export interface ArticleReadsSummaryDoc {
  brandId: string;
  generatedAt: string;
  ga4PropertyId: string | null;
  ga4Status: 'connected' | 'not_configured' | 'missing_google_auth' | 'error';
  ga4Note?: string;
  daysWindow: number;
  pagesByPath: Record<string, Ga4PageMetrics>;
  searchViewsTotal: number;
  allGa4ArticleViews: number;
}

function normalizePath(urlOrPath: string | undefined): string {
  const raw = String(urlOrPath || '').trim();
  if (!raw) return '';
  try {
    const u = raw.startsWith('http') ? new URL(raw) : new URL(raw, 'https://example.com');
    const p = u.pathname.replace(/\/+$/, '') || '/';
    return p.toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

export async function fetchGa4ArticleReports(
  propertyId: string,
  accessToken: string,
  daysWindow = 28,
  articlePaths: readonly string[] = [],
  f: FetchLike = fetch,
): Promise<{
  pagesByPath: Record<string, Ga4PageMetrics>;
  searchViewsTotal: number;
  allGa4ArticleViews: number;
}> {
  const cleanProp = propertyId.replace(/^properties\//, '').trim();
  const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(cleanProp)}:runReport`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const dateRanges = [{ startDate: `${daysWindow}daysAgo`, endDate: 'today' }];
  const pathFilter =
    articlePaths.length > 0
      ? {
          dimensionFilter: {
            filter: {
              fieldName: 'pagePath',
              inListFilter: { values: articlePaths.slice(0, 100), caseSensitive: false },
            },
          },
        }
      : {};

  const [pageRes, srcRes] = await Promise.all([
    f(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        dateRanges,
        dimensions: [{ name: 'pagePath' }],
        metrics: [
          { name: 'screenPageViews' },
          { name: 'totalUsers' },
          { name: 'userEngagementDuration' },
          { name: 'engagementRate' },
        ],
        limit: 500,
        ...pathFilter,
      }),
    }),
    f(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        dateRanges,
        dimensions: [{ name: 'pagePath' }, { name: 'sessionSourceMedium' }],
        metrics: [{ name: 'screenPageViews' }],
        limit: 1000,
        ...pathFilter,
      }),
    }),
  ]);

  if (!pageRes.ok) {
    throw new Error(`GA4 page report failed (${pageRes.status})`);
  }
  const pageBody = (await pageRes.json()) as {
    rows?: Array<{
      dimensionValues?: Array<{ value?: string }>;
      metricValues?: Array<{ value?: string }>;
    }>;
  };
  const srcBody = srcRes.ok
    ? ((await srcRes.json()) as {
        rows?: Array<{
          dimensionValues?: Array<{ value?: string }>;
          metricValues?: Array<{ value?: string }>;
        }>;
      })
    : { rows: [] };

  const sourcesByPath = new Map<string, Map<string, number>>();
  let searchViewsTotal = 0;

  for (const r of srcBody.rows ?? []) {
    const p = normalizePath(r.dimensionValues?.[0]?.value);
    const sm = String(r.dimensionValues?.[1]?.value || '(direct) / (none)').trim();
    const v = Number(r.metricValues?.[0]?.value) || 0;
    if (!p || v <= 0) continue;
    if (/\/ organic\b/i.test(sm)) searchViewsTotal += v;
    const m = sourcesByPath.get(p) ?? new Map<string, number>();
    m.set(sm, (m.get(sm) ?? 0) + v);
    sourcesByPath.set(p, m);
  }

  const pagesByPath: Record<string, Ga4PageMetrics> = {};
  let allGa4ArticleViews = 0;

  for (const r of pageBody.rows ?? []) {
    const p = normalizePath(r.dimensionValues?.[0]?.value);
    if (!p) continue;
    const views = Math.round(Number(r.metricValues?.[0]?.value) || 0);
    const visitors = Math.round(Number(r.metricValues?.[1]?.value) || 0);
    const totalEngSec = Number(r.metricValues?.[2]?.value) || 0;
    const engRateRaw = Number(r.metricValues?.[3]?.value) || 0;
    allGa4ArticleViews += views;
    const srcMap = sourcesByPath.get(p);
    const topSources = srcMap
      ? [...srcMap.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([sourceMedium, sv]) => ({ sourceMedium, views: Math.round(sv) }))
      : [];

    pagesByPath[p] = {
      pagePath: p,
      pageViews: views,
      visitors,
      avgEngagementSec: visitors > 0 ? round1(totalEngSec / visitors) : 0,
      engagementRate: round1(engRateRaw * 100),
      topSources,
    };
  }

  return { pagesByPath, searchViewsTotal: Math.round(searchViewsTotal), allGa4ArticleViews };
}

export function formatArticleReadsOutput(
  brand: Pick<BrandProfile, 'id' | 'name'>,
  articles: readonly BrandArticle[],
  trackedLinks: readonly TrackedLink[],
  summary: ArticleReadsSummaryDoc,
  opts: { article?: string; daysBack?: number; limit?: number } = {},
) {
  const daysBack = Math.min(Math.max(Math.trunc(Number(opts.daysBack ?? 28)), 7), 90);
  const limit = Math.min(Math.max(Math.trunc(Number(opts.limit || 20)), 1), 30);
  const filterTerm = String(opts.article || '').trim().toLowerCase();

  const liveArticles = articles.filter((a) => {
    if (a.brandId !== brand.id) return false;
    if (a.status !== 'published_site' && a.status !== 'syndicated') return false;
    if (filterTerm) {
      return (
        a.id.toLowerCase() === filterTerm ||
        a.slug.toLowerCase() === filterTerm ||
        a.title.toLowerCase().includes(filterTerm)
      );
    }
    return true;
  });

  const rows = liveArticles.map((a) => {
    const pathKey = normalizePath(a.canonicalUrl);
    const ga = pathKey ? summary.pagesByPath[pathKey] : undefined;
    const gaAlt = !ga && a.slug ? summary.pagesByPath[`/blog/${a.slug.toLowerCase()}`] : undefined;
    const metrics = ga ?? gaAlt;

    const matchingLinkClicks = trackedLinks
      .filter((l) => {
        if (l.brandId !== brand.id) return false;
        if (a.canonicalUrl && normalizePath(l.destinationUrl) === pathKey) return true;
        return Boolean(a.slug && l.destinationUrl.toLowerCase().includes(a.slug.toLowerCase()));
      })
      .reduce((sum, l) => sum + (Number(l.clicks) || 0), 0);

    const crossPostStats: Record<string, { views: number; likes: number; comments: number }> = {};
    for (const [target, meta] of Object.entries(a.syndicationMeta ?? {})) {
      if (!meta?.stats) continue;
      crossPostStats[target] = {
        views: meta.stats.views ?? 0,
        likes: meta.stats.likes ?? 0,
        comments: meta.stats.comments ?? 0,
      };
    }

    return {
      id: a.id,
      title: a.title,
      liveLink: a.canonicalUrl || null,
      liveAtIst: formatIstDateTime(a.updatedAt || a.createdAt),
      pageViews: metrics?.pageViews ?? null,
      visitors: metrics?.visitors ?? null,
      avgEngagementSec: metrics?.avgEngagementSec ?? null,
      engagementRatePct: metrics?.engagementRate ?? null,
      topSources: metrics?.topSources ?? [],
      trackedLinkClicks: matchingLinkClicks,
      crossPostStats,
    };
  });

  rows.sort((a, b) => (b.pageViews ?? -1) - (a.pageViews ?? -1) || b.trackedLinkClicks - a.trackedLinkClicks);

  const top3ByEngagementTime = [...rows]
    .filter((r) => typeof r.avgEngagementSec === 'number' && r.avgEngagementSec > 0)
    .sort((a, b) => (b.avgEngagementSec ?? 0) - (a.avgEngagementSec ?? 0))
    .slice(0, 3)
    .map((r) => ({ title: r.title, avgEngagementSec: r.avgEngagementSec, pageViews: r.pageViews }));

  const totalArticlePageViews = rows.reduce((sum, r) => sum + (r.pageViews ?? 0), 0);
  const searchSharePct =
    summary.allGa4ArticleViews > 0
      ? round1((summary.searchViewsTotal / summary.allGa4ArticleViews) * 100)
      : null;

  return {
    brandId: brand.id,
    brandName: brand.name,
    daysBack,
    ga4PropertyId: summary.ga4PropertyId,
    ga4Status: summary.ga4Status,
    ...(summary.ga4Note ? { ga4Note: summary.ga4Note } : {}),
    generatedAtIst: formatIstDateTime(summary.generatedAt),
    totals: {
      liveArticles: rows.length,
      totalArticlePageViews,
      searchSharePct,
      top3ByEngagementTime,
    },
    articles: rows.slice(0, limit),
  };
}

export async function rebuildAndSaveArticleReadsSummary(
  brand: BrandProfile,
  opts: { daysWindow?: number; fetch?: FetchLike; nowIso?: string } = {},
): Promise<ArticleReadsSummaryDoc> {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const daysWindow = Math.min(Math.max(Math.trunc(Number(opts.daysWindow ?? 28)), 7), 90);
  const [artsSnap, paidSecSnap, wsSecSnap] = await Promise.all([
    db().collection('articles').where('brandId', '==', brand.id).get(),
    db().doc(`brands/${brand.id}/integrationSecrets/paidAnalytics`).get(),
    db().doc(`brands/${brand.id}/integrationSecrets/googleWorkspace`).get(),
  ]);

  const paidSec = paidSecSnap.exists ? (paidSecSnap.data() as PaidAnalyticsSecret) : null;
  const wsSec = wsSecSnap.exists ? (wsSecSnap.data() as GoogleWorkspaceSecret) : null;
  const ga4Prop = (paidSec?.ga4PropertyId || brand.paidAnalytics?.ga4PropertyId || '').replace(/^properties\//, '').trim() || null;

  const liveArts = artsSnap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) }))
    .filter((a) => a.status === 'published_site' || a.status === 'syndicated');
  const articlePaths = [
    ...new Set(
      liveArts
        .flatMap((a) => [normalizePath(a.canonicalUrl), a.slug ? `/blog/${a.slug.toLowerCase()}` : ''])
        .filter((p) => p && p !== '/'),
    ),
  ];

  let summary: ArticleReadsSummaryDoc = {
    brandId: brand.id,
    generatedAt: nowIso,
    ga4PropertyId: ga4Prop,
    ga4Status: ga4Prop ? 'missing_google_auth' : 'not_configured',
    ga4Note: ga4Prop
      ? 'Google Analytics OAuth token missing — reconnect Google with analytics.readonly scope in Settings.'
      : 'No GA4 property ID configured for this brand.',
    daysWindow,
    pagesByPath: {},
    searchViewsTotal: 0,
    allGa4ArticleViews: 0,
  };

  if (ga4Prop) {
    const f = opts.fetch ?? fetch;
    let googleToken: string | null = null;
    try {
      if (paidSec?.googleRefreshToken || paidSec?.googleAccessToken) {
        googleToken = await resolveGoogleWorkspaceAccessToken(
          {
            accessToken: paidSec.googleAccessToken,
            refreshToken: paidSec.googleRefreshToken,
            clientId: paidSec.googleClientId || wsSec?.clientId,
            clientSecret: paidSec.googleClientSecret || wsSec?.clientSecret,
            expiresAt: paidSec.googleExpiresAt,
            updatedAt: paidSec.updatedAt,
          },
          { fetch: f },
        );
      } else if (wsSec && (wsSec.accessToken || wsSec.refreshToken)) {
        googleToken = await resolveGoogleWorkspaceAccessToken(wsSec, { fetch: f });
      }
    } catch (err) {
      summary.ga4Status = 'error';
      summary.ga4Note = maskErrorText(err instanceof Error ? err.message : 'Google token refresh failed.');
    }

    if (googleToken) {
      try {
        const ga = await fetchGa4ArticleReports(ga4Prop, googleToken, daysWindow, articlePaths, f);
        summary = {
          brandId: brand.id,
          generatedAt: nowIso,
          ga4PropertyId: ga4Prop,
          ga4Status: 'connected',
          daysWindow,
          ...ga,
        };
      } catch (err) {
        summary.ga4Status = 'error';
        summary.ga4Note = maskErrorText(err instanceof Error ? err.message : 'GA4 Data API query failed.');
      }
    }
  }

  await db().doc(`brands/${brand.id}/analyticsReports/mcpArticleReads`).set(summary);
  return summary;
}

export async function getBrandArticleReads(
  brand: BrandProfile,
  opts: { daysBack?: number; article?: string; limit?: number; refresh?: boolean } = {},
) {
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const daysBack = Math.min(Math.max(Math.trunc(Number(opts.daysBack ?? 28)), 7), 90);
  const summaryRef = db().doc(`brands/${brand.id}/analyticsReports/mcpArticleReads`);

  const [summarySnap, artsSnap, linksSnap] = await Promise.all([
    opts.refresh ? Promise.resolve(null) : summaryRef.get(),
    db().collection('articles').where('brandId', '==', brand.id).get(),
    db().collection('trackedLinks').where('brandId', '==', brand.id).get(),
  ]);

  let summary = summarySnap?.exists ? (summarySnap.data() as ArticleReadsSummaryDoc) : null;
  if (
    opts.refresh ||
    !summary ||
    isOlderThan(summary.generatedAt, CACHE_TTL_MS, nowMs)
  ) {
    summary = await rebuildAndSaveArticleReadsSummary(brand, { daysWindow: daysBack, nowIso });
  }

  return formatArticleReadsOutput(
    brand,
    artsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) })),
    linksSnap.docs.map((d) => ({ code: d.id, ...(d.data() as Omit<TrackedLink, 'code'>) })),
    summary,
    opts,
  );
}
