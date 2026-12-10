import { toSlug } from './validation';
import type {
  BrandArticle,
  BrandProfile,
  Enquiry,
  MediaMeta,
  PublicBioData,
  ReportSnapshot,
  ReportTopPost,
  ShopifyProductInput,
  SocialFormat,
  SocialPlatform,
  SocialPost,
  TrackedLink,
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
    if (format === 'reel' && meta.hasAudio === false && rb.reels.audioMode === 'royalty_free_mux') {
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
