import { toSlug } from './validation';
import type {
  AdCampaignPerformance,
  AdChannelMetrics,
  BrandArticle,
  BrandProfile,
  Enquiry,
  MediaMeta,
  PaidPerformanceSnapshot,
  PublicBioData,
  ReportSnapshot,
  ReportTopPost,
  ShopifyProductInput,
  SocialConnectionSummary,
  SocialFormat,
  SocialPlatform,
  SocialPost,
  TrackedLink,
  TrackingAuditCheck,
  TrackingAuditResult,
  WastedSpendSuggestion,
} from './types';

/** Builds a clean UTM-tagged URL for campaign/post attribution. */
export function buildUtmUrl(
  baseUrl: string,
  opts: { brandSlug: string; postId?: string; platform?: SocialPlatform; format?: SocialFormat },
): string {
  const cleanBase = baseUrl.trim();
  if (!cleanBase) return '';
  try {
    const url = new URL(cleanBase.startsWith('http') ? cleanBase : `https://${cleanBase}`);
    if (opts.platform) url.searchParams.set('utm_source', opts.platform);
    url.searchParams.set('utm_medium', 'social');
    url.searchParams.set('utm_campaign', opts.postId ? `${opts.brandSlug}-${opts.postId}` : opts.brandSlug);
    if (opts.format) url.searchParams.set('utm_content', opts.format);
    return url.toString();
  } catch {
    return cleanBase;
  }
}

/** Builds a WhatsApp wa.me click-to-chat URL with pre-filled tracking text. */
export function buildWhatsAppUrl(phone: string, prefillMessage: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(prefillMessage.trim());
  return `https://wa.me/${digits}${encoded ? `?text=${encoded}` : ''}`;
}

/** Matches high-intent lead keywords for Speed-to-Lead alerts. */
export function detectLeadKeywords(message: string, keywords: readonly string[]): string[] {
  const lower = message.toLowerCase();
  return keywords.filter((kw) => kw.trim() && lower.includes(kw.trim().toLowerCase()));
}

/** Pre-flight media aspect ratio, resolution, duration & audio validation against BrandRulebook. */
export function evaluateMediaPreflight(
  meta: MediaMeta,
  format: SocialFormat,
  brand: BrandProfile,
): { hardErrors: string[]; softWarnings: string[] } {
  const hardErrors: string[] = [];
  const softWarnings: string[] = [];
  const rb = brand.creative.rulebook;

  if (meta.width < 720 || meta.height < 720) {
    softWarnings.push(`Low resolution (${meta.width}x${meta.height}); recommend >= 1080px width.`);
  }

  const ratio = meta.width / Math.max(meta.height, 1);
  if (format === 'reel' || format === 'story') {
    if (meta.kind === 'video' && Math.abs(ratio - 9 / 16) > 0.08) {
      hardErrors.push(`Expected 9:16 vertical ratio for ${format}, got ${meta.width}x${meta.height}.`);
    }
    if (format === 'reel' && typeof meta.durationSec === 'number' && meta.durationSec > rb.reels.maxSeconds) {
      hardErrors.push(`Reel duration (${meta.durationSec}s) exceeds rulebook max (${rb.reels.maxSeconds}s).`);
    }
    if (format === 'reel' && meta.hasAudio === false && rb.reels.audioMode !== 'manual_instagram_music') {
      hardErrors.push('Reel has no audio track (rulebook forbids silent Reels).');
    }
  } else {
    const target = rb.posts.aspectRatio === '1:1' ? 1 : 0.8;
    if (Math.abs(ratio - target) > 0.08) {
      softWarnings.push(
        `Image ratio is ${ratio.toFixed(2)}; ${brand.name} prefers ${rb.posts.aspectRatio} (${target}).`,
      );
    }
  }

  return { hardErrors, softWarnings };
}

/** Calculates monthly retainer package quota usage (used vs target) for a brand. */
export function computePackageQuota(
  brand: BrandProfile,
  posts: readonly SocialPost[],
  articles: readonly BrandArticle[],
  monthPrefix: string, // YYYY-MM
) {
  const brandPosts = posts.filter(
    (p) =>
      p.brandId === brand.id &&
      p.status !== 'skipped' &&
      (p.scheduledAt || p.createdAt).startsWith(monthPrefix),
  );
  const reelsUsed = brandPosts.filter((p) => p.format === 'reel').length;
  const nonReelPostsUsed = brandPosts.filter((p) => p.format !== 'reel').length;
  const articlesUsed = articles.filter(
    (a) => a.brandId === brand.id && a.createdAt.startsWith(monthPrefix),
  ).length;

  return {
    posts: { used: nonReelPostsUsed, target: brand.monthlyPackage.postsTarget },
    reels: { used: reelsUsed, target: brand.monthlyPackage.reelsTarget },
    articles: { used: articlesUsed, target: brand.monthlyPackage.articlesTarget },
  };
}

/** Scores a published post for winner recycling (eligible after 60 days). */
export function scorePostForRecycling(
  post: SocialPost,
  clicks: number,
  enquiries: number,
  now: Date = new Date(),
): { score: number; ageDays: number; eligible: boolean } {
  const refMs = Date.parse(post.scheduledAt || post.createdAt);
  const ageDays = Number.isNaN(refMs) ? 0 : Math.floor((now.getTime() - refMs) / 86_400_000);
  const score = clicks * 3 + enquiries * 10;
  return {
    score,
    ageDays,
    eligible: post.status === 'posted' && ageDays >= 60 && score > 0,
  };
}

/** Converts a Shopify new arrival product into a brand-safe pending draft (and flags sold-out). */
export function shopifyProductToDraft(
  product: ShopifyProductInput,
  brand: BrandProfile,
  createdBy: string,
  nowIso: string = new Date().toISOString(),
): Omit<SocialPost, 'id'> {
  const baseStore = brand.website ? brand.website.replace(/\/$/, '') : '';
  const productUrl = baseStore ? `${baseStore}/products/${product.handle}` : undefined;
  const tagLine = product.fabricOrTag ? ` (${product.fabricOrTag})` : '';
  const caption = product.inStock
    ? `New Arrival: ${product.title}${tagLine} — ₹${product.priceInr}.\n\n${brand.cta}${productUrl ? `\n${productUrl}` : ''}`
    : `[SOLD OUT ALERT] ${product.title} is currently out of stock — hold publishing.`;

  return {
    brandId: brand.id,
    title: product.inStock ? `New Arrival: ${product.title}` : `[OUT OF STOCK] ${product.title}`,
    format: 'carousel',
    status: product.inStock ? 'pending' : 'skipped',
    platforms: ['instagram', 'facebook', 'pinterest'],
    externalProductId: product.id,
    rulebookVersion: brand.creative.rulebook.version,
    instagramCaption: caption,
    facebookText: caption,
    linkedinText: '',
    pinterestTitle: `${product.title} | ${brand.name}`.slice(0, 100),
    pinterestText: `${product.title}${tagLine} — ₹${product.priceInr}`,
    mediaUrls: product.imageUrl ? [product.imageUrl] : [],
    url: productUrl,
    isAiGeneratedImage: false,
    results: {},
    createdBy,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function formatHourBucket(iso: string | undefined, timezone: string): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: timezone || 'Asia/Kolkata',
    }).formatToParts(dt);
    const hour = parts.find((p) => p.type === 'hour')?.value;
    if (!hour) return null;
    const normalized = hour === '24' ? '00' : hour.padStart(2, '0');
    return `${normalized}:00`;
  } catch {
    const utcHour = String(dt.getUTCHours()).padStart(2, '0');
    return `${utcHour}:00`;
  }
}

export interface InsightsAggregationResult {
  totalReach: number;
  totalEngagement: number;
  totalViews: number;
  bestFormat: SocialFormat | null;
  bestTimeSlot: string | null;
  recommendationNote: string;
  topPosts: ReportTopPost[];
  topPostsByRewards: ReportTopPost[];
}

/**
 * Aggregates Meta (Instagram/Facebook) & YouTube post insights to rank top posts
 * and identify the best-performing format and posting hour slot for rulebook tuning.
 */
export function aggregatePostInsights(
  posts: readonly SocialPost[],
  timezone = 'Asia/Kolkata',
): InsightsAggregationResult {
  let totalReach = 0;
  let totalEngagement = 0;
  let totalViews = 0;

  const formatStats = new Map<SocialFormat, { totalScore: number; count: number }>();
  const slotStats = new Map<string, { totalScore: number; count: number }>();
  const scoredPosts: ReportTopPost[] = [];

  for (const post of posts) {
    let postReach = 0;
    let postEngagement = 0;
    let postViews = 0;
    let postSaves = 0;
    let postShares = 0;
    let hasMetrics = false;

    for (const res of Object.values(post.results ?? {})) {
      const m = res?.insights;
      if (!m) continue;
      hasMetrics = true;
      postReach += m.reach ?? 0;
      postSaves += m.saves ?? 0;
      postShares += m.shares ?? 0;
      postEngagement += (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0);
      postViews += m.views ?? 0;
    }

    if (!hasMetrics) continue;

    totalReach += postReach;
    totalEngagement += postEngagement;
    totalViews += postViews;

    const savesPer100Reach = postReach > 0 ? Math.round((postSaves / postReach) * 1000) / 10 : 0;
    const sendsPer100Reach = postReach > 0 ? Math.round((postShares / postReach) * 1000) / 10 : 0;
    const rewardScore =
      postReach > 0
        ? Math.round(((postSaves * 3 + postShares * 4) / postReach) * 1000) / 10
        : postSaves * 3 + postShares * 4;
    const hookLine = (post.instagramCaption || post.linkedinText || post.facebookText || post.title)
      .split(/\r?\n/)[0]
      ?.trim()
      .slice(0, 125);

    const score = Math.round(postReach + postEngagement * 5 + postViews * 0.5);
    scoredPosts.push({
      postId: post.id,
      title: post.title,
      format: post.format,
      score,
      reach: postReach,
      engagement: postEngagement,
      saves: postSaves,
      shares: postShares,
      savesPer100Reach,
      sendsPer100Reach,
      rewardScore,
      ...(hookLine ? { hookLine } : {}),
    });

    if (score > 0) {
      const prevFmt = formatStats.get(post.format) ?? { totalScore: 0, count: 0 };
      formatStats.set(post.format, { totalScore: prevFmt.totalScore + score, count: prevFmt.count + 1 });

      const slot = formatHourBucket(post.scheduledAt || post.createdAt, timezone);
      if (slot) {
        const prevSlot = slotStats.get(slot) ?? { totalScore: 0, count: 0 };
        slotStats.set(slot, { totalScore: prevSlot.totalScore + score, count: prevSlot.count + 1 });
      }
    }
  }

  let bestFormat: SocialFormat | null = null;
  let bestFormatAvg = -1;
  let bestFormatTotal = -1;
  for (const [fmt, stat] of formatStats.entries()) {
    const avg = stat.totalScore / stat.count;
    if (avg > bestFormatAvg || (avg === bestFormatAvg && stat.totalScore > bestFormatTotal)) {
      bestFormat = fmt;
      bestFormatAvg = avg;
      bestFormatTotal = stat.totalScore;
    }
  }

  let bestTimeSlot: string | null = null;
  let bestSlotAvg = -1;
  let bestSlotTotal = -1;
  for (const [slot, stat] of slotStats.entries()) {
    const avg = stat.totalScore / stat.count;
    if (avg > bestSlotAvg || (avg === bestSlotAvg && stat.totalScore > bestSlotTotal)) {
      bestTimeSlot = slot;
      bestSlotAvg = avg;
      bestSlotTotal = stat.totalScore;
    }
  }

  const topPostsByRewards = [...scoredPosts]
    .filter((p) => p.reach > 0)
    .sort((a, b) => (b.rewardScore ?? 0) - (a.rewardScore ?? 0))
    .slice(0, 5);
  scoredPosts.sort((a, b) => b.score - a.score);
  const topPosts = scoredPosts.slice(0, 5);

  const recommendationNote =
    bestFormat && bestTimeSlot
      ? `${bestFormat.toUpperCase()} posts at ${bestTimeSlot} (${timezone}) delivered the strongest performance score. Recommend featuring ${bestFormat} at ${bestTimeSlot} in your rulebook schedule.`
      : 'Sync Meta & YouTube insights on published posts to generate best-format and best-time rulebook recommendations.';

  return {
    totalReach,
    totalEngagement,
    totalViews,
    bestFormat,
    bestTimeSlot,
    recommendationNote,
    topPosts,
    topPostsByRewards,
  };
}

/**
 * Builds a complete monthly ROI & performance snapshot (`reportSnapshots/{brandId}_{month}`)
 * combining retainer quota, Meta/YouTube insights, tracked clicks, enquiries, and SEO backlinks.
 */
export function buildMonthlyReportSnapshot(
  brand: BrandProfile,
  monthKey: string,
  posts: readonly SocialPost[],
  articles: readonly BrandArticle[],
  trackedLinks: readonly TrackedLink[],
  enquiries: readonly Enquiry[],
  nowIso: string = new Date().toISOString(),
): ReportSnapshot {
  const quota = computePackageQuota(brand, posts, articles, monthKey);
  const monthPosts = posts.filter(
    (p) =>
      p.brandId === brand.id &&
      p.status !== 'skipped' &&
      (p.scheduledAt || p.createdAt).startsWith(monthKey),
  );
  const monthPostIds = new Set(monthPosts.map((p) => p.id));
  const monthArticles = articles.filter((a) => a.brandId === brand.id && a.createdAt.startsWith(monthKey));
  const totalBacklinks = monthArticles.reduce(
    (sum, a) => sum + Object.keys(a.syndicationLinks ?? {}).length,
    0,
  );
  const totalTrackedClicks = trackedLinks
    .filter((l) => l.brandId === brand.id && (l.createdAt.startsWith(monthKey) || (l.postId ? monthPostIds.has(l.postId) : false)))
    .reduce((sum, l) => sum + l.clicks, 0);
  const monthEnquiries = enquiries.filter(
    (e) => e.brandId === brand.id && e.createdAt.startsWith(monthKey),
  );
  const timezone = brand.creative.rulebook.schedule.timezone || 'Asia/Kolkata';
  const insights = aggregatePostInsights(monthPosts, timezone);

  return {
    id: `${brand.id}_${monthKey}`,
    brandId: brand.id,
    month: monthKey,
    generatedAt: nowIso,
    totalPosts: quota.posts.used,
    totalReels: quota.reels.used,
    totalArticles: quota.articles.used,
    totalBacklinks,
    totalTrackedClicks,
    totalEnquiries: monthEnquiries.length,
    convertedEnquiries: monthEnquiries.filter((e) => e.status === 'converted').length,
    totalReach: insights.totalReach,
    totalEngagement: insights.totalEngagement,
    totalViews: insights.totalViews,
    bestFormat: insights.bestFormat,
    bestTimeSlot: insights.bestTimeSlot,
    recommendationNote: insights.recommendationNote,
    topPosts: insights.topPosts,
  };
}

/** Projects only public-safe brand fields and explicitly opted-in bio links for `/b/:slug`. */
export function projectPublicBioData(
  brand: BrandProfile,
  trackedLinks: readonly TrackedLink[] = [],
): PublicBioData {
  return {
    id: brand.id,
    name: brand.name,
    slug: brand.slug,
    published: Boolean(brand.linkInBio.published),
    industryLabel: brand.industryLabel,
    website: brand.website,
    handle: brand.handle,
    cta: brand.cta,
    ...(brand.whatsappNumber ? { whatsappNumber: brand.whatsappNumber } : {}),
    ...(brand.locations?.length ? { locations: brand.locations } : {}),
    ...(brand.logoLightUrl ? { logoLightUrl: brand.logoLightUrl } : {}),
    ...(brand.logoDarkUrl ? { logoDarkUrl: brand.logoDarkUrl } : {}),
    linkInBio: {
      published: Boolean(brand.linkInBio.published),
      headline: brand.linkInBio.headline,
      bio: brand.linkInBio.bio,
      whatsappCtaLabel: brand.linkInBio.whatsappCtaLabel,
      items: brand.linkInBio.items.map((item) => ({ ...item })),
    },
    creative: {
      primaryColor: brand.creative.primaryColor,
      accentColor: brand.creative.accentColor,
      backgroundColor: brand.creative.backgroundColor,
      headingFont: brand.creative.headingFont,
      bodyFont: brand.creative.bodyFont,
    },
    trackedLinks: trackedLinks
      .filter((l) => l.brandId === brand.id && l.showInBio === true)
      .slice(0, 12)
      .map((l) => ({
        code: l.code,
        label: l.label,
        targetType: l.targetType,
      })),
  };
}

/**
 * Clones a winning published post into a clean `pending` draft:
 * - Clears `scheduledPlatforms`, `insightsSyncedAt`, `scheduledAt`, `approvedBy`, `postedBy`, `manualLiveUrl`, `postingStartedAt`, `errorAlert`, `checkedChecklistIds`, and `results`
 * - Assigns a fresh `TrackedLink` code when the original post had a tracked link or destination URL so recycled clicks never credit the old post.
 */
export function buildRecycledPostDraft(
  orig: SocialPost,
  actorUid: string,
  brand?: BrandProfile,
  origLink?: TrackedLink,
  nowIso: string = new Date().toISOString(),
  uniqueSuffix?: string,
): { post: SocialPost; newLink?: TrackedLink } {
  const stamp = uniqueSuffix || Date.now().toString(36);
  const newPostId = `post-recycle-${stamp}`;
  const cleanTitle = orig.title.startsWith('[Recycled] ') ? orig.title : `[Recycled] ${orig.title}`;

  let newLink: TrackedLink | undefined;
  let newCode: string | undefined;

  if (orig.trackedLinkCode || origLink || orig.url) {
    const slugPrefix = toSlug(brand?.slug || orig.brandId).slice(0, 4) || 'bs';
    newCode = `${slugPrefix}-r${stamp.slice(-5)}`;
    const utmCampaign = `${brand?.slug || orig.brandId}-${newPostId}`;
    const destBase = origLink?.destinationUrl || orig.url || brand?.website || '';
    const destinationUrl =
      origLink?.targetType === 'whatsapp'
        ? destBase
        : buildUtmUrl(destBase, {
            brandSlug: brand?.slug || orig.brandId,
            postId: newPostId,
            platform: origLink?.platform || orig.platforms[0],
            format: orig.format,
          });
    newLink = {
      code: newCode,
      brandId: orig.brandId,
      label: `[Recycled] ${origLink?.label || orig.title}`.slice(0, 80),
      postId: newPostId,
      ...(origLink?.platform ? { platform: origLink.platform } : orig.platforms[0] ? { platform: orig.platforms[0] } : {}),
      targetType: origLink?.targetType ?? (brand?.whatsappNumber && !destBase ? 'whatsapp' : 'url'),
      destinationUrl,
      ...(origLink?.whatsappPhone || brand?.whatsappNumber
        ? { whatsappPhone: origLink?.whatsappPhone || brand?.whatsappNumber }
        : {}),
      ...(origLink?.prefillMessage ? { prefillMessage: origLink.prefillMessage } : {}),
      utmCampaign,
      showInBio: false,
      clicks: 0,
      createdAt: nowIso,
    };
  }

  const swapCode = (text: string | undefined): string | undefined => {
    if (!text || !orig.trackedLinkCode || !newCode) return text;
    return text.split(`/l/${orig.trackedLinkCode}`).join(`/l/${newCode}`);
  };

  const post: SocialPost = {
    brandId: orig.brandId,
    id: newPostId,
    title: cleanTitle,
    format: orig.format,
    status: 'pending',
    platforms: [...orig.platforms],
    ...(orig.requiresManualPost !== undefined ? { requiresManualPost: orig.requiresManualPost } : {}),
    ...(orig.manualMusicCue ? { manualMusicCue: orig.manualMusicCue } : {}),
    ...(orig.externalProductId ? { externalProductId: orig.externalProductId } : {}),
    ...(orig.mediaMeta ? { mediaMeta: orig.mediaMeta } : {}),
    ...(brand?.creative.rulebook.version ? { rulebookVersion: brand.creative.rulebook.version } : {}),
    recycledFromPostId: orig.id,
    ...(newCode ? { trackedLinkCode: newCode } : {}),
    instagramCaption: swapCode(orig.instagramCaption) ?? orig.instagramCaption,
    facebookText: swapCode(orig.facebookText) ?? orig.facebookText,
    linkedinText: swapCode(orig.linkedinText) ?? orig.linkedinText,
    ...(orig.pinterestTitle ? { pinterestTitle: orig.pinterestTitle } : {}),
    ...(orig.pinterestText ? { pinterestText: swapCode(orig.pinterestText) } : {}),
    ...(orig.youtubeTitle ? { youtubeTitle: orig.youtubeTitle } : {}),
    ...(orig.youtubeText ? { youtubeText: swapCode(orig.youtubeText) } : {}),
    ...(orig.googleBusinessText ? { googleBusinessText: swapCode(orig.googleBusinessText) } : {}),
    ...(orig.threadsText ? { threadsText: swapCode(orig.threadsText) } : {}),
    ...(orig.blueskyText ? { blueskyText: swapCode(orig.blueskyText) } : {}),
    ...(orig.firstComment ? { firstComment: swapCode(orig.firstComment) } : {}),
    ...(orig.searchKeyword ? { searchKeyword: orig.searchKeyword } : {}),
    ...(orig.imageAltTexts?.length ? { imageAltTexts: [...orig.imageAltTexts] } : {}),
    ...(orig.collaborators?.length ? { collaborators: [...orig.collaborators] } : {}),
    ...(orig.documentUrl ? { documentUrl: orig.documentUrl } : {}),
    ...(orig.documentTitle ? { documentTitle: orig.documentTitle } : {}),
    mediaUrls: [...orig.mediaUrls],
    ...(orig.coverUrl ? { coverUrl: orig.coverUrl } : {}),
    ...(orig.url ? { url: swapCode(orig.url) } : {}),
    ...(orig.isAiGeneratedImage !== undefined ? { isAiGeneratedImage: orig.isAiGeneratedImage } : {}),
    results: {},
    createdBy: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { post, newLink };
}

/** Classifies HTTP Referer URLs into AI answer engines, search engines, social platforms, or direct. */
export function detectReferrerChannel(referrer?: string): string {
  const raw = String(referrer || '').trim().toLowerCase();
  if (!raw) return 'direct';
  if (/chatgpt\.com|chat\.openai\.com/.test(raw)) return 'chatgpt';
  if (/perplexity\.ai/.test(raw)) return 'perplexity';
  if (/claude\.ai/.test(raw)) return 'claude';
  if (/gemini\.google\.com|bard\.google\.com/.test(raw)) return 'gemini';
  if (/copilot\.microsoft\.com|bing\.com\/chat/.test(raw)) return 'copilot';
  if (/google\./.test(raw)) return 'google';
  if (/bing\.com/.test(raw)) return 'bing';
  if (/instagram\.com|l\.instagram\.com/.test(raw)) return 'instagram';
  if (/facebook\.com|lm\.facebook\.com|l\.facebook\.com/.test(raw)) return 'facebook';
  if (/linkedin\.com|lnkd\.in/.test(raw)) return 'linkedin';
  if (/pinterest\./.test(raw)) return 'pinterest';
  if (/youtube\.com|youtu\.be/.test(raw)) return 'youtube';
  return 'referral';
}

export const AI_REFERRER_CHANNELS = ['chatgpt', 'perplexity', 'claude', 'gemini', 'copilot'] as const;

/** Escapes CSV values with UTF-8 BOM + spreadsheet formula-injection neutralization (NERDIT operational export parity). */
export function formatSafeCsv(
  headers: readonly string[],
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
): string {
  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    let text = val === null || val === undefined ? '' : String(val);
    if (/^[=+\-@\t\r]/.test(text)) {
      text = `'${text}`;
    }
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
  return `\uFEFF${lines.join('\r\n')}`;
}

export interface AttributedFunnelRow {
  source: string;
  clicks: number;
  enquiries: number;
  converted: number;
  conversionRate: number;
}

export interface AttributedReportMetrics {
  periodDays: 7 | 30 | 90;
  postsPublished: number;
  articlesPublished: number;
  totalClicks: number;
  totalEnquiries: number;
  convertedEnquiries: number;
  aiReferrerClicks: number;
  referrerBreakdown: Record<string, number>;
  funnelBySource: AttributedFunnelRow[];
  expiringTokens: { platform: SocialPlatform; daysLeft: number }[];
  expiredTokens: SocialPlatform[];
  alerts: string[];
}

/**
 * Computes NERDIT-style rolling 7/30/90-day attribution funnel, AI referrer visibility,
 * token expiry warnings (<= 7d), and scheduling coverage checks for a brand.
 */
export function computeAttributedReport(
  brand: BrandProfile,
  periodDays: 7 | 30 | 90,
  posts: readonly SocialPost[],
  articles: readonly BrandArticle[],
  trackedLinks: readonly TrackedLink[],
  enquiries: readonly Enquiry[],
  connections: readonly SocialConnectionSummary[] = [],
  nowIso: string = new Date().toISOString(),
): AttributedReportMetrics {
  const nowMs = Date.parse(nowIso) || Date.now();
  const cutoffMs = nowMs - periodDays * 86_400_000;
  const inWindow = (iso?: string): boolean => {
    if (!iso) return false;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) && ms >= cutoffMs;
  };

  const brandPosts = posts.filter((p) => p.brandId === brand.id);
  const postsPublished = brandPosts.filter(
    (p) => (p.status === 'posted' || p.status === 'partial') && inWindow(p.scheduledAt || p.updatedAt || p.createdAt),
  ).length;
  const articlesPublished = articles.filter(
    (a) => a.brandId === brand.id && (a.status === 'published_site' || a.status === 'syndicated') && inWindow(a.updatedAt || a.createdAt),
  ).length;

  const brandLinks = trackedLinks.filter((l) => l.brandId === brand.id);
  const windowLinks = brandLinks.filter((l) => inWindow(l.createdAt));
  const linksToScan = windowLinks.length > 0 ? windowLinks : brandLinks;
  const totalClicks = linksToScan.reduce((sum, l) => sum + (l.clicks || 0), 0);

  const referrerBreakdown: Record<string, number> = {};
  for (const link of linksToScan) {
    for (const [channel, count] of Object.entries(link.referrerCounts ?? {})) {
      referrerBreakdown[channel] = (referrerBreakdown[channel] ?? 0) + (count || 0);
    }
  }
  const aiReferrerClicks = AI_REFERRER_CHANNELS.reduce((sum, ch) => sum + (referrerBreakdown[ch] ?? 0), 0);

  const brandEnquiries = enquiries.filter((e) => e.brandId === brand.id && inWindow(e.createdAt));
  const convertedEnquiries = brandEnquiries.filter((e) => e.status === 'converted').length;

  const funnelMap = new Map<string, { clicks: number; enquiries: number; converted: number }>();
  const touchFunnel = (key: string) => {
    const existing = funnelMap.get(key);
    if (existing) return existing;
    const fresh = { clicks: 0, enquiries: 0, converted: 0 };
    funnelMap.set(key, fresh);
    return fresh;
  };

  for (const link of linksToScan) {
    const key = link.platform || link.targetType || 'link';
    touchFunnel(key).clicks += link.clicks || 0;
  }
  for (const enq of brandEnquiries) {
    const key = enq.platform || enq.source || 'direct';
    const row = touchFunnel(key);
    row.enquiries += 1;
    if (enq.status === 'converted') row.converted += 1;
  }

  const funnelBySource: AttributedFunnelRow[] = Array.from(funnelMap.entries())
    .map(([source, stat]) => ({
      source,
      clicks: stat.clicks,
      enquiries: stat.enquiries,
      converted: stat.converted,
      conversionRate:
        stat.clicks > 0
          ? Math.round((stat.enquiries / stat.clicks) * 1000) / 10
          : stat.enquiries > 0
            ? Math.round((stat.converted / stat.enquiries) * 1000) / 10
            : 0,
    }))
    .sort((a, b) => b.enquiries - a.enquiries || b.clicks - a.clicks);

  const expiringTokens: { platform: SocialPlatform; daysLeft: number }[] = [];
  const expiredTokens: SocialPlatform[] = [];
  for (const conn of connections) {
    if (!conn.connected || typeof conn.daysLeft !== 'number') continue;
    if (conn.daysLeft <= 0) expiredTokens.push(conn.platform);
    else if (conn.daysLeft <= 7) expiringTokens.push({ platform: conn.platform, daysLeft: conn.daysLeft });
  }

  const upcomingScheduled = brandPosts.filter(
    (p) => p.status === 'scheduled' && p.scheduledAt && Date.parse(p.scheduledAt) > nowMs,
  );
  const heldFactArticles = articles.filter((a) => a.brandId === brand.id && a.factCheckStatus === 'held').length;

  const alerts: string[] = [];
  if (expiredTokens.length > 0) alerts.push(`Expired token(s): ${expiredTokens.join(', ')}. Reconnect immediately.`);
  for (const exp of expiringTokens) alerts.push(`${exp.platform} token expires in ${exp.daysLeft} day(s).`);
  if (upcomingScheduled.length < 2) alerts.push('Fewer than 2 scheduled social posts ahead in queue — generate or approve drafts.');
  if (heldFactArticles > 0) alerts.push(`${heldFactArticles} article(s) held by numeric fact guard pending source verification.`);

  return {
    periodDays,
    postsPublished,
    articlesPublished,
    totalClicks,
    totalEnquiries: brandEnquiries.length,
    convertedEnquiries,
    aiReferrerClicks,
    referrerBreakdown,
    funnelBySource,
    expiringTokens,
    expiredTokens,
    alerts,
  };
}

/**
 * Pure Website Conversion-Tracking Auditor: scans HTML for Meta Pixel, GTM, GA4,
 * Google Ads tags, canonical tags, WhatsApp/lead forms, and grades tracking readiness (A-D).
 */
export function analyzeWebsiteTrackingHtml(
  brandId: string,
  websiteUrl: string,
  html: string,
  opts: {
    ga4ApiKeyEvents?: number;
    gtmTagCount?: number;
    ga4PermissionError?: string;
    gtmPermissionError?: string;
    nowIso?: string;
  } = {},
): TrackingAuditResult {
  const source = String(html || '');
  const nowIso = opts.nowIso ?? new Date().toISOString();

  const matchAllUnique = (re: RegExp): string[] => {
    const out: string[] = [];
    for (const m of source.matchAll(re)) {
      const val = String(m[1] || m[0] || '').trim();
      if (val && !out.includes(val)) out.push(val);
    }
    return out;
  };

  const metaPixelIds = matchAllUnique(/fbq\(\s*['"]init['"]\s*,\s*['"](\d{8,20})['"]/gi);
  if (metaPixelIds.length === 0) {
    const noscriptMatches = matchAllUnique(/facebook\.com\/tr\?id=(\d{8,20})/gi);
    for (const id of noscriptMatches) metaPixelIds.push(id);
  }
  const ga4Ids = matchAllUnique(/\b(G-[A-Z0-9]{6,14})\b/g);
  const gtmIds = matchAllUnique(/\b(GTM-[A-Z0-9]{4,12})\b/g);
  const googleAdsIds = matchAllUnique(/\b(AW-\d{6,14})\b/g);
  const hasFbeventsScript = /connect\.facebook\.net\/[^"'\s]*fbevents\.js/i.test(source);
  const hasGtagScript = /googletagmanager\.com\/gtag\/js/i.test(source);
  const hasCanonical = /<link[^>]+rel=['"]canonical['"]/i.test(source);
  const hasWhatsappCta = /wa\.me\/|api\.whatsapp\.com\/send/i.test(source);
  const hasLeadForm = /<form[\s>]/i.test(source) || /\/api\/submitEnquiry/i.test(source);

  const gtmGa4Detected = [...gtmIds, ...ga4Ids].join(', ');
  const metaDetected = metaPixelIds.join(', ') || (hasFbeventsScript ? 'fbevents.js' : '');
  const gadsDetected = googleAdsIds.join(', ');

  const checks: TrackingAuditCheck[] = [
    {
      id: 'gtm_or_ga4',
      label: 'GA4 / Google Tag Manager Installed',
      passed: gtmIds.length > 0 || ga4Ids.length > 0 || hasGtagScript,
      ...(gtmGa4Detected ? { detectedValue: gtmGa4Detected } : {}),
      severity: 'critical',
      detail:
        gtmIds.length > 0 || ga4Ids.length > 0
          ? `Found ${gtmGa4Detected} in live HTML.`
          : 'No GTM container (GTM-...) or GA4 measurement ID (G-...) found in HTML.',
    },
    {
      id: 'meta_pixel',
      label: 'Meta Pixel (`fbq` init)',
      passed: metaPixelIds.length > 0 || hasFbeventsScript,
      ...(metaDetected ? { detectedValue: metaDetected } : {}),
      severity: 'recommended',
      detail:
        metaPixelIds.length > 0
          ? `Detected Meta Pixel ID(s): ${metaPixelIds.join(', ')}.`
          : 'Meta Pixel not detected directly in HTML (add via GTM or site header before running Meta conversion ads).',
    },
    {
      id: 'google_ads_tag',
      label: 'Google Ads Conversion Tag (`AW-...`)',
      passed: googleAdsIds.length > 0 || (typeof gtmIds.length === 'number' && gtmIds.length > 0),
      ...(gadsDetected ? { detectedValue: gadsDetected } : {}),
      severity: 'recommended',
      detail:
        googleAdsIds.length > 0
          ? `Found Google Ads tag(s): ${googleAdsIds.join(', ')}.`
          : gtmIds.length > 0
            ? 'Verify AW-... Google Ads tag is published inside your GTM container.'
            : 'No Google Ads conversion tag (`AW-...`) or GTM container found.',
    },
    {
      id: 'lead_capture_path',
      label: 'Trackable Lead Capture (Form or WhatsApp CTA)',
      passed: hasWhatsappCta || hasLeadForm,
      severity: 'critical',
      detail:
        hasWhatsappCta || hasLeadForm
          ? 'Found interactive lead form or WhatsApp click-to-chat path on landing page.'
          : 'No <form> or WhatsApp CTA found on the landing page — conversions may silently drop.',
    },
    {
      id: 'seo_canonical',
      label: 'Canonical URL Tag Present',
      passed: hasCanonical,
      severity: 'recommended',
      detail: hasCanonical ? 'Canonical link tag found.' : 'Missing <link rel="canonical"> tag.',
    },
  ];

  if (opts.ga4PermissionError) {
    checks.push({
      id: 'ga4_key_events',
      label: 'GA4 Key Events Configured (API)',
      passed: false,
      detectedValue: 'permission_missing',
      severity: 'critical',
      detail: opts.ga4PermissionError,
    });
  } else if (typeof opts.ga4ApiKeyEvents === 'number') {
    checks.push({
      id: 'ga4_key_events',
      label: 'GA4 Key Events Configured (API)',
      passed: opts.ga4ApiKeyEvents > 0,
      detectedValue: `${opts.ga4ApiKeyEvents} key event(s)`,
      severity: 'critical',
      detail:
        opts.ga4ApiKeyEvents > 0
          ? `GA4 API reports ${opts.ga4ApiKeyEvents} active conversion key event(s).`
          : 'GA4 property has 0 Key Events marked — mark `generate_lead`, `whatsapp_click`, or `purchase` in GA4 Admin.',
    });
  }

  if (opts.gtmPermissionError) {
    checks.push({
      id: 'gtm_live_tags',
      label: 'GTM Published Container Tags (API)',
      passed: false,
      detectedValue: 'permission_missing',
      severity: 'recommended',
      detail: opts.gtmPermissionError,
    });
  } else if (typeof opts.gtmTagCount === 'number') {
    checks.push({
      id: 'gtm_live_tags',
      label: 'GTM Published Container Tags (API)',
      passed: opts.gtmTagCount > 0,
      detectedValue: `${opts.gtmTagCount} tag(s)`,
      severity: 'recommended',
      detail:
        opts.gtmTagCount > 0
          ? `GTM live workspace has ${opts.gtmTagCount} active tag(s).`
          : 'GTM container has 0 tags in workspace/version — publish Meta Pixel & GA4 tags inside GTM.',
    });
  }

  const passedWeight = checks.reduce((sum, c) => sum + (c.passed ? (c.severity === 'critical' ? 25 : 15) : 0), 0);
  const totalWeight = checks.reduce((sum, c) => sum + (c.severity === 'critical' ? 25 : 15), 0);
  const score = totalWeight > 0 ? Math.round((passedWeight / totalWeight) * 100) : 0;
  const grade: TrackingAuditResult['grade'] = score >= 85 ? 'A' : score >= 65 ? 'B' : score >= 45 ? 'C' : 'D';
  const recommendations = checks.filter((c) => !c.passed).map((c) => `${c.label}: ${c.detail}`);

  return {
    brandId,
    websiteUrl,
    auditedAt: nowIso,
    score,
    grade,
    detected: {
      metaPixelIds,
      ga4Ids,
      gtmIds,
      googleAdsIds,
      hasCanonical,
      hasWhatsappCta,
      hasLeadForm,
    },
    checks,
    recommendations,
  };
}

/**
 * Computes Blended Channel Spend / CPA / ROAS and flags non-converting wasted spend to cut.
 * Cross-checks offline Brand Studio `converted` enquiries so offline admissions/orders aren't miscounted as zero ROI.
 */
export function computeBlendedPaidSummary(
  brand: Pick<BrandProfile, 'id' | 'paidAnalytics'>,
  periodDays: 7 | 30 | 90,
  channels: readonly AdChannelMetrics[],
  campaigns: readonly AdCampaignPerformance[],
  enquiries: readonly Enquiry[],
  opts: { totalSessions?: number; ga4KeyEvents?: number; warnings?: string[]; nowIso?: string } = {},
): PaidPerformanceSnapshot {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const cutoffMs = nowMs - periodDays * 86_400_000;
  const currency = brand.paidAnalytics?.currency || 'INR';
  const targetCpa = brand.paidAnalytics?.targetCpa && brand.paidAnalytics.targetCpa > 0 ? brand.paidAnalytics.targetCpa : 0;
  const wasteMinSpend =
    brand.paidAnalytics?.wasteMinSpend && brand.paidAnalytics.wasteMinSpend > 0 ? brand.paidAnalytics.wasteMinSpend : 500;

  const totalSpend = Math.round(channels.reduce((s, c) => s + (c.spend || 0), 0) * 100) / 100;
  const totalConversions = Math.round(channels.reduce((s, c) => s + (c.conversions || 0), 0) * 100) / 100;
  const totalConversionValue = Math.round(channels.reduce((s, c) => s + (c.conversionValue || 0), 0) * 100) / 100;

  const offlineConvertedEnquiries = enquiries.filter((e) => {
    if (e.brandId !== brand.id || e.status !== 'converted') return false;
    const ms = Date.parse(e.createdAt);
    return Number.isFinite(ms) && ms >= cutoffMs;
  }).length;

  const effectiveConversions = totalConversions > 0 ? totalConversions : offlineConvertedEnquiries;
  const blendedCpa = effectiveConversions > 0 && totalSpend > 0 ? Math.round((totalSpend / effectiveConversions) * 100) / 100 : null;
  const blendedRoas = totalSpend > 0 && totalConversionValue > 0 ? Math.round((totalConversionValue / totalSpend) * 100) / 100 : null;

  const wasteSuggestions: WastedSpendSuggestion[] = [];
  for (const camp of campaigns) {
    if (camp.spend < wasteMinSpend) continue;
    if (camp.conversions === 0) {
      wasteSuggestions.push({
        campaignId: camp.id,
        channel: camp.channel,
        name: camp.name,
        type: camp.type,
        spend: camp.spend,
        clicks: camp.clicks,
        conversions: 0,
        action: camp.type === 'search_term' ? 'add_negative_keyword' : 'pause',
        reason: `Spent ${currency} ${camp.spend.toFixed(0)} across ${camp.clicks} clicks with 0 recorded conversions.`,
        estimatedSavings: Math.round(camp.spend * 100) / 100,
      });
    } else if (targetCpa > 0 && camp.cpa !== null && camp.cpa > targetCpa * 1.6) {
      wasteSuggestions.push({
        campaignId: camp.id,
        channel: camp.channel,
        name: camp.name,
        type: camp.type,
        spend: camp.spend,
        clicks: camp.clicks,
        conversions: camp.conversions,
        action: 'tighten_targeting',
        reason: `CPA (${currency} ${camp.cpa.toFixed(0)}) is >1.6x target CPA (${currency} ${targetCpa}).`,
        estimatedSavings: Math.round((camp.spend - camp.conversions * targetCpa) * 100) / 100,
      });
    }
  }

  wasteSuggestions.sort((a, b) => b.estimatedSavings - a.estimatedSavings);
  const scaleToMonth = periodDays === 30 ? 1 : Math.round((30 / periodDays) * 100) / 100;
  const estimatedMonthlyWaste =
    Math.round(wasteSuggestions.reduce((s, w) => s + Math.max(0, w.estimatedSavings), 0) * scaleToMonth * 100) / 100;

  return {
    brandId: brand.id,
    periodDays,
    currency,
    generatedAt: nowIso,
    blended: {
      totalSpend,
      totalConversions,
      totalConversionValue,
      offlineConvertedEnquiries,
      blendedCpa,
      blendedRoas,
      ...(typeof opts.totalSessions === 'number' ? { totalSessions: opts.totalSessions } : {}),
      ...(typeof opts.ga4KeyEvents === 'number' ? { ga4KeyEvents: opts.ga4KeyEvents } : {}),
    },
    channels: [...channels],
    wasteSuggestions,
    estimatedMonthlyWaste,
    warnings: opts.warnings ?? [],
  };
}
