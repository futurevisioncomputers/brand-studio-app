import { getFirestore } from 'firebase-admin/firestore';
import {
  AI_REFERRER_CHANNELS,
  computeAttributedReport,
  computePackageQuota,
  daysLeft,
  formatIstDateTime,
  istDayAndTime,
  type BrandArticle,
  type BrandProfile,
  type Enquiry,
  type PaidPerformanceSnapshot,
  type SocialConnectionSummary,
  type SocialPlatform,
  type SocialPost,
  type TrackedLink,
  type TrackingAuditResult,
} from '@brand-studio/shared';
import type { AudienceSnapshot } from './audienceData';

export type AnalyticsDigestPeriod = 7 | 30 | 90;
export type AnalyticsDigestSection =
  | 'overview'
  | 'audience_creative'
  | 'paid_tracking'
  | 'funnel_trends'
  | 'all';

export interface DailyLinkClickRow {
  code?: string;
  brandId?: string;
  postId?: string;
  platform?: SocialPlatform;
  date?: string;
  clicks?: number;
}

export interface MetricDelta {
  current: number;
  previous: number;
  deltaPct: number | null;
}

export interface McpDigestWindow {
  periodDays: AnalyticsDigestPeriod;
  scorecard: {
    postsPublished: MetricDelta;
    articlesPublished: MetricDelta;
    totalReach: MetricDelta;
    totalEngagement: MetricDelta;
    totalViews: MetricDelta;
    totalClicks: MetricDelta;
    aiReferrerClicks: number;
    totalEnquiries: MetricDelta;
    convertedEnquiries: MetricDelta;
    conversionRate: { current: number; previous: number; deltaPts: number };
    totalSpend: number | null;
    blendedCpa: number | null;
    blendedRoas: number | null;
  };
  referrerBreakdown: Record<string, number>;
  funnelBySource: ReturnType<typeof computeAttributedReport>['funnelBySource'];
  expiringTokens: { platform: SocialPlatform; daysLeft: number }[];
  expiredTokens: SocialPlatform[];
  alerts: string[];
}

export interface McpDigestDoc {
  brandId: string;
  generatedAt: string;
  monthKey: string;
  packageQuota: ReturnType<typeof computePackageQuota>;
  windows: Record<'7' | '30' | '90', McpDigestWindow>;
}

const DAY_MS = 86_400_000;
const DIGEST_CACHE_TTL_MS = 12 * 3_600_000;
const STALE_PAID_MS = 7 * DAY_MS;

const round1 = (n: number) => Math.round(n * 10) / 10;

function calcDelta(current: number, previous: number): MetricDelta {
  const deltaPct = previous > 0 ? round1(((current - previous) / previous) * 100) : null;
  return { current, previous, deltaPct };
}

function istDateKeyAt(ms: number): string {
  const ist = istDayAndTime(new Date(ms).toISOString());
  if (ist?.dateKey) return ist.dateKey;
  return new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

/** Returns recent IST month keys (`YYYY-MM`, newest first) for multi-month snapshot lookup. */
export function recentIstMonthKeys(monthsBack: number, nowIso: string = new Date().toISOString()): string[] {
  const count = Math.min(Math.max(Math.trunc(monthsBack) || 3, 1), 6);
  const baseMs = Date.parse(nowIso) || Date.now();
  const istKey = istDateKeyAt(baseMs);
  const [yearStr, monthStr] = istKey.split('-');
  let year = Number(yearStr);
  let month = Number(monthStr);
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(`${year}-${String(month).padStart(2, '0')}`);
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
  }
  return out;
}

function summarizePostWindow(
  posts: readonly SocialPost[],
  articles: readonly BrandArticle[],
  enquiries: readonly Enquiry[],
  dailyClicks: readonly DailyLinkClickRow[],
  startMs: number,
  endMs: number,
) {
  const inRange = (iso?: string): boolean => {
    if (!iso) return false;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) && ms >= startMs && ms < endMs;
  };

  let postsPublished = 0;
  let totalReach = 0;
  let totalEngagement = 0;
  let totalViews = 0;

  for (const p of posts) {
    if (p.status !== 'posted' && p.status !== 'partial') continue;
    if (!inRange(p.scheduledAt || p.updatedAt || p.createdAt)) continue;
    postsPublished += 1;
    for (const res of Object.values(p.results ?? {})) {
      const m = res?.insights;
      if (!m) continue;
      totalReach += m.reach ?? 0;
      totalViews += m.views ?? 0;
      totalEngagement += (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);
    }
  }

  let articlesPublished = 0;
  for (const a of articles) {
    if (a.status !== 'published_site' && a.status !== 'syndicated') continue;
    if (inRange(a.updatedAt || a.createdAt)) articlesPublished += 1;
  }

  let totalEnquiries = 0;
  let convertedEnquiries = 0;
  for (const e of enquiries) {
    if (!inRange(e.createdAt)) continue;
    totalEnquiries += 1;
    if (e.status === 'converted') convertedEnquiries += 1;
  }
  const conversionRate = totalEnquiries > 0 ? round1((convertedEnquiries / totalEnquiries) * 100) : 0;

  const startDateKey = istDateKeyAt(startMs);
  const endDateKey = istDateKeyAt(Math.max(startMs, endMs - 1));
  let dailyClicksTotal = 0;
  let hasDailyClicks = false;
  for (const row of dailyClicks) {
    if (!row.date) continue;
    if (row.date >= startDateKey && row.date <= endDateKey) {
      hasDailyClicks = true;
      dailyClicksTotal += Number(row.clicks) || 0;
    }
  }

  return {
    postsPublished,
    articlesPublished,
    totalReach,
    totalEngagement,
    totalViews,
    totalEnquiries,
    convertedEnquiries,
    conversionRate,
    dailyClicksTotal,
    hasDailyClicks,
  };
}

/** Pure builder for `brands/{brandId}/analyticsReports/mcpDigest` across 7, 30, and 90 day windows. */
export function buildMcpDigestDoc(
  brand: BrandProfile,
  data: {
    posts: readonly SocialPost[];
    articles: readonly BrandArticle[];
    trackedLinks: readonly TrackedLink[];
    enquiries: readonly Enquiry[];
    dailyLinkClicks?: readonly DailyLinkClickRow[];
    connections?: readonly SocialConnectionSummary[];
    paidSnapshot?: PaidPerformanceSnapshot | null;
  },
  nowIso: string = new Date().toISOString(),
): McpDigestDoc {
  const nowMs = Date.parse(nowIso) || Date.now();
  const monthKey = istDateKeyAt(nowMs).slice(0, 7);
  const nowDate = new Date(nowMs);

  const freshConnections: SocialConnectionSummary[] = (data.connections ?? []).map((c) => {
    const recomputed = c.expiresAt ? daysLeft(c.expiresAt, nowDate) : c.daysLeft;
    return {
      ...c,
      ...(typeof recomputed === 'number' ? { daysLeft: recomputed } : {}),
    };
  });

  const brandPosts = data.posts.filter((p) => p.brandId === brand.id);
  const brandArticles = data.articles.filter((a) => a.brandId === brand.id);
  const brandLinks = data.trackedLinks.filter((l) => l.brandId === brand.id);
  const brandEnquiries = data.enquiries.filter((e) => e.brandId === brand.id);
  const brandDailyClicks = (data.dailyLinkClicks ?? []).filter((d) => !d.brandId || d.brandId === brand.id);

  const packageQuota = computePackageQuota(brand, brandPosts, brandArticles, monthKey);

  const buildWindow = (periodDays: AnalyticsDigestPeriod): McpDigestWindow => {
    const currStart = nowMs - periodDays * DAY_MS;
    const prevStart = nowMs - periodDays * 2 * DAY_MS;

    const curr = summarizePostWindow(brandPosts, brandArticles, brandEnquiries, brandDailyClicks, currStart, nowMs + 1);
    const prev = summarizePostWindow(brandPosts, brandArticles, brandEnquiries, brandDailyClicks, prevStart, currStart);

    const attr = computeAttributedReport(
      brand,
      periodDays,
      brandPosts,
      brandArticles,
      brandLinks,
      brandEnquiries,
      freshConnections,
      nowIso,
    );

    const useDailyClicks = curr.hasDailyClicks || prev.hasDailyClicks;
    const currClicks = useDailyClicks ? curr.dailyClicksTotal : attr.totalClicks;
    const prevClicks = useDailyClicks ? prev.dailyClicksTotal : 0;

    const paid = data.paidSnapshot && data.paidSnapshot.periodDays === periodDays ? data.paidSnapshot : null;
    const totalSpend = paid ? paid.blended.totalSpend : null;
    const blendedCpa = paid ? paid.blended.blendedCpa : null;
    const blendedRoas = paid ? paid.blended.blendedRoas : null;

    const aiReferrerClicks = AI_REFERRER_CHANNELS.reduce(
      (sum, ch) => sum + (attr.referrerBreakdown[ch] ?? 0),
      0,
    );

    return {
      periodDays,
      scorecard: {
        postsPublished: calcDelta(curr.postsPublished, prev.postsPublished),
        articlesPublished: calcDelta(curr.articlesPublished, prev.articlesPublished),
        totalReach: calcDelta(curr.totalReach, prev.totalReach),
        totalEngagement: calcDelta(curr.totalEngagement, prev.totalEngagement),
        totalViews: calcDelta(curr.totalViews, prev.totalViews),
        totalClicks: calcDelta(currClicks, prevClicks),
        aiReferrerClicks,
        totalEnquiries: calcDelta(curr.totalEnquiries, prev.totalEnquiries),
        convertedEnquiries: calcDelta(curr.convertedEnquiries, prev.convertedEnquiries),
        conversionRate: {
          current: curr.conversionRate,
          previous: prev.conversionRate,
          deltaPts: round1(curr.conversionRate - prev.conversionRate),
        },
        totalSpend,
        blendedCpa,
        blendedRoas,
      },
      referrerBreakdown: attr.referrerBreakdown,
      funnelBySource: attr.funnelBySource,
      expiringTokens: attr.expiringTokens,
      expiredTokens: attr.expiredTokens,
      alerts: attr.alerts,
    };
  };

  return {
    brandId: brand.id,
    generatedAt: nowIso,
    monthKey,
    packageQuota,
    windows: {
      '7': buildWindow(7),
      '30': buildWindow(30),
      '90': buildWindow(90),
    },
  };
}

function isOlderThan(iso: string | undefined, maxAgeMs: number, nowMs: number): boolean {
  if (!iso) return true;
  const ms = Date.parse(iso);
  return !Number.isFinite(ms) || nowMs - ms > maxAgeMs;
}

/** Pure section-scoped formatter for the `brand_analytics_digest` MCP tool output (strictly PII-free). */
export function formatAnalyticsDigestOutput(params: {
  brand: Pick<BrandProfile, 'id' | 'name'>;
  periodDays: AnalyticsDigestPeriod;
  section: AnalyticsDigestSection;
  digest: McpDigestDoc;
  learnReport?: Record<string, unknown> | null;
  askSignals?: { signals?: unknown[]; commentCount?: number; updatedAt?: string } | null;
  audience?: AudienceSnapshot | null;
  paidSnapshot?: PaidPerformanceSnapshot | null;
  trackingAudit?: TrackingAuditResult | null;
  monthlySnapshots?: Record<string, unknown>[];
  nowIso?: string;
}): Record<string, unknown> {
  const { brand, periodDays, section, digest } = params;
  const nowMs = Date.parse(params.nowIso ?? new Date().toISOString()) || Date.now();
  const win = digest.windows[String(periodDays) as '7' | '30' | '90'] ?? digest.windows['30'];
  const include = (target: Exclude<AnalyticsDigestSection, 'all' | 'overview'>) =>
    section === 'all' || section === target;

  const out: Record<string, unknown> = {
    brandId: brand.id,
    brandName: brand.name,
    periodDays,
    section,
    digestGeneratedAtIst: formatIstDateTime(digest.generatedAt),
    monthKey: digest.monthKey,
  };

  if (section === 'overview' || section === 'all') {
    out.overview = {
      scorecard: {
        ...win.scorecard,
        ...(params.paidSnapshot && win.scorecard.totalSpend === null
          ? {
              paidSnapshotFallback: {
                periodDays: params.paidSnapshot.periodDays,
                currency: params.paidSnapshot.currency,
                totalSpend: params.paidSnapshot.blended.totalSpend,
                blendedCpa: params.paidSnapshot.blended.blendedCpa,
                blendedRoas: params.paidSnapshot.blended.blendedRoas,
              },
            }
          : {}),
      },
      packageQuota: digest.packageQuota,
      trackingGrade: params.trackingAudit
        ? {
            grade: params.trackingAudit.grade,
            score: params.trackingAudit.score,
            auditedAtIst: formatIstDateTime(params.trackingAudit.auditedAt),
          }
        : null,
      expiringTokens: win.expiringTokens,
      expiredTokens: win.expiredTokens,
      alerts: win.alerts,
    };
  }

  if (include('audience_creative')) {
    out.audienceCreative = {
      learnReport: params.learnReport
        ? {
            ...params.learnReport,
            updatedAtIst: formatIstDateTime(String(params.learnReport.updatedAt || '')),
          }
        : null,
      askSignals: params.askSignals
        ? {
            commentCount: params.askSignals.commentCount ?? 0,
            signals: Array.isArray(params.askSignals.signals) ? params.askSignals.signals.slice(0, 12) : [],
            updatedAtIst: formatIstDateTime(params.askSignals.updatedAt),
          }
        : null,
      audience: params.audience
        ? {
            ...params.audience,
            fetchedAtIst: formatIstDateTime(params.audience.fetchedAt),
          }
        : null,
    };
  }

  if (include('paid_tracking')) {
    const paid = params.paidSnapshot ?? null;
    const audit = params.trackingAudit ?? null;
    out.paidAndTracking = {
      paidSnapshot: paid
        ? {
            periodDays: paid.periodDays,
            currency: paid.currency,
            generatedAtIst: formatIstDateTime(paid.generatedAt),
            stale: isOlderThan(paid.generatedAt, STALE_PAID_MS, nowMs),
            blended: paid.blended,
            channels: paid.channels,
            wasteSuggestions: paid.wasteSuggestions.slice(0, 10),
            estimatedMonthlyWaste: paid.estimatedMonthlyWaste,
            warnings: paid.warnings,
          }
        : null,
      trackingAudit: audit
        ? {
            websiteUrl: audit.websiteUrl,
            grade: audit.grade,
            score: audit.score,
            auditedAtIst: formatIstDateTime(audit.auditedAt),
            stale: isOlderThan(audit.auditedAt, STALE_PAID_MS, nowMs),
            detected: audit.detected,
            failingChecks: audit.checks.filter((c) => !c.passed),
            recommendations: audit.recommendations,
          }
        : null,
    };
  }

  if (include('funnel_trends')) {
    out.funnelAndTrends = {
      aiReferrerClicks: win.scorecard.aiReferrerClicks,
      referrerBreakdown: win.referrerBreakdown,
      funnelBySource: win.funnelBySource,
      monthlySnapshots: (params.monthlySnapshots ?? []).map((snap) => ({
        month: snap.month,
        generatedAtIst: formatIstDateTime(String(snap.generatedAt || '')),
        totalPosts: snap.totalPosts,
        totalReels: snap.totalReels,
        totalArticles: snap.totalArticles,
        totalTrackedClicks: snap.totalTrackedClicks,
        totalEnquiries: snap.totalEnquiries,
        convertedEnquiries: snap.convertedEnquiries,
        totalReach: snap.totalReach,
        totalEngagement: snap.totalEngagement,
        totalViews: snap.totalViews,
        bestFormat: snap.bestFormat,
        bestTimeSlot: snap.bestTimeSlot,
        recommendationNote: snap.recommendationNote,
      })),
    };
  }

  return out;
}

/** Rebuilds and saves `brands/{brandId}/analyticsReports/mcpDigest` from Firestore collections (zero external API calls). */
export async function rebuildAndSaveMcpDigest(
  brand: BrandProfile,
  opts: { paidSnapshot?: PaidPerformanceSnapshot | null; nowIso?: string } = {},
): Promise<McpDigestDoc> {
  const db = getFirestore();
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const cutoffDateKey = istDateKeyAt(Date.now() - 185 * DAY_MS);

  const [postsSnap, artsSnap, linksSnap, enqSnap, dailyClicksSnap, connSnap, paidSnap] = await Promise.all([
    db.collection('socialPosts').where('brandId', '==', brand.id).get(),
    db.collection('articles').where('brandId', '==', brand.id).get(),
    db.collection('trackedLinks').where('brandId', '==', brand.id).get(),
    db.collection('enquiries').where('brandId', '==', brand.id).get(),
    db.collection('dailyLinkClicks').where('brandId', '==', brand.id).where('date', '>=', cutoffDateKey).get(),
    db.collection(`brands/${brand.id}/socialConnectionStatus`).get(),
    opts.paidSnapshot !== undefined
      ? Promise.resolve(null)
      : db.doc(`brands/${brand.id}/analyticsReports/paidSnapshot`).get(),
  ]);

  const paidSnapshot =
    opts.paidSnapshot !== undefined
      ? opts.paidSnapshot
      : paidSnap?.exists
        ? (paidSnap.data() as PaidPerformanceSnapshot)
        : (brand.latestPaidSnapshot ?? null);

  const doc = buildMcpDigestDoc(
    brand,
    {
      posts: postsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) })),
      articles: artsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) })),
      trackedLinks: linksSnap.docs.map((d) => ({ code: d.id, ...(d.data() as Omit<TrackedLink, 'code'>) })),
      enquiries: enqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enquiry, 'id'>) })),
      dailyLinkClicks: dailyClicksSnap.docs.map((d) => d.data() as DailyLinkClickRow),
      connections: connSnap.docs.map((d) => d.data() as SocialConnectionSummary),
      paidSnapshot,
    },
    nowIso,
  );

  await db.doc(`brands/${brand.id}/analyticsReports/mcpDigest`).set(doc);
  return doc;
}

/** Reads the cached MCP analytics digest + meta/paid/snapshot docs using ~7-12 Firestore reads total. */
export async function getBrandAnalyticsDigest(
  brand: BrandProfile,
  opts: {
    periodDays?: number;
    monthsBack?: number;
    section?: string;
    refresh?: boolean;
  } = {},
): Promise<Record<string, unknown>> {
  const db = getFirestore();
  const periodDays: AnalyticsDigestPeriod =
    opts.periodDays === 7 ? 7 : opts.periodDays === 90 ? 90 : 30;
  const monthsBack = Math.min(Math.max(Math.trunc(Number(opts.monthsBack) || 3), 1), 6);
  const allowedSections = new Set<AnalyticsDigestSection>([
    'overview',
    'audience_creative',
    'paid_tracking',
    'funnel_trends',
    'all',
  ]);
  const section: AnalyticsDigestSection = allowedSections.has(opts.section as AnalyticsDigestSection)
    ? (opts.section as AnalyticsDigestSection)
    : 'overview';

  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const monthKeys = recentIstMonthKeys(monthsBack, nowIso);
  const needSnapshots = section === 'funnel_trends' || section === 'all';
  const needAudienceCreative = section === 'audience_creative' || section === 'all';
  const needPaid = section === 'paid_tracking' || section === 'all' || section === 'overview';

  const [digestSnap, learnSnap, askSnap, audSnap, paidSnap, auditSnap, ...snapshotSnaps] = await Promise.all([
    opts.refresh ? Promise.resolve(null) : db.doc(`brands/${brand.id}/analyticsReports/mcpDigest`).get(),
    needAudienceCreative ? db.doc(`brands/${brand.id}/meta/learnReport`).get() : Promise.resolve(null),
    needAudienceCreative ? db.doc(`brands/${brand.id}/meta/askSignals`).get() : Promise.resolve(null),
    needAudienceCreative ? db.doc(`brands/${brand.id}/meta/audience`).get() : Promise.resolve(null),
    needPaid ? db.doc(`brands/${brand.id}/analyticsReports/paidSnapshot`).get() : Promise.resolve(null),
    needPaid ? db.doc(`brands/${brand.id}/analyticsReports/trackingAudit`).get() : Promise.resolve(null),
    ...(needSnapshots
      ? monthKeys.map((m) => db.doc(`reportSnapshots/${brand.id}_${m}`).get())
      : []),
  ]);

  const paidSnapshot = paidSnap?.exists
    ? (paidSnap.data() as PaidPerformanceSnapshot)
    : (brand.latestPaidSnapshot ?? null);
  const trackingAudit = auditSnap?.exists
    ? (auditSnap.data() as TrackingAuditResult)
    : (brand.latestTrackingAudit ?? null);

  let digest: McpDigestDoc | null =
    digestSnap && digestSnap.exists ? (digestSnap.data() as McpDigestDoc) : null;
  if (
    opts.refresh ||
    !digest?.windows ||
    isOlderThan(digest.generatedAt, DIGEST_CACHE_TTL_MS, nowMs)
  ) {
    digest = await rebuildAndSaveMcpDigest(brand, { paidSnapshot, nowIso });
  }

  return formatAnalyticsDigestOutput({
    brand,
    periodDays,
    section,
    digest,
    learnReport: learnSnap?.exists ? (learnSnap.data() as Record<string, unknown>) : null,
    askSignals: askSnap?.exists
      ? (askSnap.data() as { signals?: unknown[]; commentCount?: number; updatedAt?: string })
      : null,
    audience: audSnap?.exists ? (audSnap.data() as AudienceSnapshot) : null,
    paidSnapshot,
    trackingAudit,
    monthlySnapshots: snapshotSnaps
      .filter((s): s is FirebaseFirestore.DocumentSnapshot => Boolean(s && s.exists))
      .map((s) => s.data() as Record<string, unknown>),
    nowIso,
  });
}
