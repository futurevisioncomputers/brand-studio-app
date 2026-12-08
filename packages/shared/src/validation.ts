import type { BrandProfile, SocialConnectionSummary, SocialFormat, SocialPlatform, SocialPost } from './types';

export const SOCIAL_LIMITS = {
  instagramCaption: 2200,
  instagramFold: 125,
  linkedinText: 3000,
  linkedinFold: 140,
  facebookText: 63206,
  pinterestTitle: 100,
  pinterestText: 800,
  youtubeTitle: 100,
  youtubeTextBytes: 5000,
} as const;

export function daysLeft(iso?: string, now: Date = new Date()): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return Math.ceil((ms - now.getTime()) / 86_400_000);
}

/** Whether a post format can be published via API to a given platform. */
export function canPostFormatToPlatform(
  format: SocialFormat,
  platform: SocialPlatform,
  conn?: SocialConnectionSummary,
): boolean {
  if (platform === 'linkedin') return format !== 'story' && format !== 'reel';
  if (platform === 'pinterest') {
    if (format === 'reel' && conn?.mode !== 'standard') return false;
    return true;
  }
  if (platform === 'youtube') return format === 'reel';
  return true;
}

/** Checks copy against the brand's banned phrases list (case-insensitive). */
export function findBannedPhrases(text: string, bannedPhrases: readonly string[]): string[] {
  const lower = text.toLowerCase();
  return bannedPhrases.filter((phrase) => phrase.trim() && lower.includes(phrase.trim().toLowerCase()));
}

/** Counts `#hashtags` inside text. */
export function countHashtags(text: string): number {
  return (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
}

/** Validates a post against brand creative guardrails, rulebook, and platform limits. */
export function validateSocialPost(post: Partial<SocialPost>, brand?: BrandProfile): string[] {
  const problems: string[] = [];
  if (!post.brandId?.trim()) problems.push('Brand is required.');
  if (!post.title?.trim()) problems.push('Post title is required.');

  const ig = post.instagramCaption ?? '';
  const li = post.linkedinText ?? '';
  const fb = post.facebookText ?? '';

  if (ig.length > SOCIAL_LIMITS.instagramCaption) {
    problems.push(`Instagram caption exceeds ${SOCIAL_LIMITS.instagramCaption} characters.`);
  }
  if (li.length > SOCIAL_LIMITS.linkedinText) {
    problems.push(`LinkedIn text exceeds ${SOCIAL_LIMITS.linkedinText} characters.`);
  }
  if ((post.pinterestTitle ?? '').length > SOCIAL_LIMITS.pinterestTitle) {
    problems.push(`Pinterest title exceeds ${SOCIAL_LIMITS.pinterestTitle} characters.`);
  }
  if ((post.youtubeTitle ?? '').length > SOCIAL_LIMITS.youtubeTitle) {
    problems.push(`YouTube title exceeds ${SOCIAL_LIMITS.youtubeTitle} characters.`);
  }

  if (brand) {
    if (!brand.creative.allowAiProductImages && post.isAiGeneratedImage) {
      problems.push(`${brand.name} requires real product photos only (AI product images are disabled).`);
    }
    const maxTags = brand.creative.rulebook.posts.maxHashtags;
    if (countHashtags(ig) > maxTags) {
      problems.push(`Instagram hashtags exceed ${brand.name}'s rulebook limit (${maxTags}).`);
    }
    if (post.format === 'reel' && post.requiresManualPost && !post.manualMusicCue?.trim()) {
      problems.push('Manual Reel queued for Poster should include a music/audio cue.');
    }

    const allCopy = [post.title, ig, li, fb, post.pinterestTitle, post.pinterestText, post.youtubeTitle]
      .filter(Boolean)
      .join('\n');
    const hits = findBannedPhrases(allCopy, brand.creative.bannedPhrases);
    if (hits.length > 0) {
      problems.push(`Banned brand phrase(s) found: ${hits.join(', ')}.`);
    }
  }

  if (post.scheduledAt) {
    const ms = Date.parse(post.scheduledAt);
    if (Number.isNaN(ms)) problems.push('Scheduled date/time is invalid.');
  }

  return problems;
}

/** Whether a post should route to the Poster's manual queue instead of auto-scheduling. */
export function shouldRouteToManualQueue(post: Pick<SocialPost, 'format' | 'requiresManualPost'>, brand: BrandProfile): boolean {
  if (post.requiresManualPost) return true;
  return post.format === 'reel' && brand.creative.rulebook.reels.audioMode === 'manual_instagram_music';
}

/** Slugifies a brand or article name safely. */
export function toSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
