import type {
  BrandArticle,
  BrandProfile,
  MediaMeta,
  ShopifyProductInput,
  SocialFormat,
  SocialPlatform,
  SocialPost,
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
