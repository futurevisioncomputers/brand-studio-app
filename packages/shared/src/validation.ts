import type {
  BrandArticle,
  BrandProfile,
  DayOfWeek,
  SocialConnectionSummary,
  SocialFormat,
  SocialPlatform,
  SocialPost,
} from './types';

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

/** Returns IST day of week and HH:mm for a timestamp. */
export function istDayAndTime(iso: string): { day: DayOfWeek; hhmm: string; dateKey: string } | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const ist = new Date(ms + 5.5 * 3_600_000);
  const days: DayOfWeek[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    day: days[ist.getUTCDay()],
    hhmm: `${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`,
    dateKey: `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}`,
  };
}

export interface ValidationOutcome {
  hardErrors: string[];
  softWarnings: string[];
}

/**
 * Validates a post against hard brand/platform rules and soft rulebook advisories,
 * including closed days, max posts/day (+ festival extra slots), and exact posting times.
 */
export function evaluateSocialPostRules(
  post: Partial<SocialPost>,
  brand?: BrandProfile,
  existingBrandPosts: readonly SocialPost[] = [],
): ValidationOutcome {
  const hardErrors: string[] = [];
  const softWarnings: string[] = [];

  if (!post.brandId?.trim()) hardErrors.push('Brand is required.');
  if (!post.title?.trim()) hardErrors.push('Post title is required.');

  const ig = post.instagramCaption ?? '';
  const li = post.linkedinText ?? '';
  const fb = post.facebookText ?? '';

  if (ig.length > SOCIAL_LIMITS.instagramCaption) {
    hardErrors.push(`Instagram caption exceeds ${SOCIAL_LIMITS.instagramCaption} characters.`);
  }
  if (li.length > SOCIAL_LIMITS.linkedinText) {
    hardErrors.push(`LinkedIn text exceeds ${SOCIAL_LIMITS.linkedinText} characters.`);
  }
  if ((post.pinterestTitle ?? '').length > SOCIAL_LIMITS.pinterestTitle) {
    hardErrors.push(`Pinterest title exceeds ${SOCIAL_LIMITS.pinterestTitle} characters.`);
  }
  if ((post.youtubeTitle ?? '').length > SOCIAL_LIMITS.youtubeTitle) {
    hardErrors.push(`YouTube title exceeds ${SOCIAL_LIMITS.youtubeTitle} characters.`);
  }

  if (brand) {
    const rb = brand.creative.rulebook;
    if (!brand.creative.allowAiProductImages && post.isAiGeneratedImage) {
      hardErrors.push(`${brand.name} hard rule: real product photos only (AI product images blocked).`);
    }
    const maxTags = rb.posts.maxHashtags;
    if (countHashtags(ig) > maxTags) {
      hardErrors.push(`Instagram hashtags exceed ${brand.name}'s hard limit (${maxTags}).`);
    }
    if (post.format === 'reel' && post.requiresManualPost && !post.manualMusicCue?.trim()) {
      hardErrors.push('Manual Reel for Poster requires a music/audio cue.');
    }

    for (const p of post.platforms ?? []) {
      const pRule = rb.platforms?.[p];
      if (pRule && pRule.enabled === false) {
        hardErrors.push(`${p} is disabled in ${brand.name}'s platform rulebook.`);
      }
      if (pRule?.maxCaptionChars) {
        const txt = p === 'instagram' ? ig : p === 'linkedin' ? li : p === 'facebook' ? fb : '';
        if (txt.length > pRule.maxCaptionChars) {
          hardErrors.push(`${p} copy exceeds brand limit (${pRule.maxCaptionChars} chars).`);
        }
      }
    }

    const allCopy = [post.title, ig, li, fb, post.pinterestTitle, post.pinterestText, post.youtubeTitle]
      .filter(Boolean)
      .join('\n');
    const hits = findBannedPhrases(allCopy, brand.creative.bannedPhrases);
    if (hits.length > 0) {
      hardErrors.push(`Banned brand phrase(s) found: ${hits.join(', ')}.`);
    }

    if (post.scheduledAt) {
      const slot = istDayAndTime(post.scheduledAt);
      if (!slot) {
        hardErrors.push('Scheduled date/time is invalid.');
      } else {
        if (rb.schedule.closedDays.includes(slot.day)) {
          hardErrors.push(`${slot.day} is a closed day in ${brand.name}'s rulebook.`);
        }

        const sameDayCount = existingBrandPosts.filter((other) => {
          if (other.id === post.id || other.status === 'skipped' || !other.scheduledAt) return false;
          return istDayAndTime(other.scheduledAt)?.dateKey === slot.dateKey;
        }).length;

        const dailyCap = rb.schedule.maxPostsPerDay + (post.isFestivalSlot ? rb.schedule.festivalExtraSlots : 0);
        if (sameDayCount >= dailyCap) {
          hardErrors.push(
            `Daily cap reached for ${slot.dateKey} (${sameDayCount}/${dailyCap} posts${post.isFestivalSlot ? ' incl. festival slots' : ''}).`,
          );
        }

        if (rb.schedule.exactTimes.length > 0 && !rb.schedule.exactTimes.includes(slot.hhmm)) {
          softWarnings.push(
            `Time ${slot.hhmm} IST is outside exact rulebook slot(s): ${rb.schedule.exactTimes.join(', ')}.`,
          );
        }
      }
    }
  } else if (post.scheduledAt && Number.isNaN(Date.parse(post.scheduledAt))) {
    hardErrors.push('Scheduled date/time is invalid.');
  }

  return { hardErrors, softWarnings };
}

/** Backwards-compatible wrapper returning hard errors only. */
export function validateSocialPost(
  post: Partial<SocialPost>,
  brand?: BrandProfile,
  existingBrandPosts: readonly SocialPost[] = [],
): string[] {
  return evaluateSocialPostRules(post, brand, existingBrandPosts).hardErrors;
}

/** Validates an article against the brand's article rulebook. */
export function validateArticleAgainstRulebook(article: Partial<BrandArticle>, brand: BrandProfile): ValidationOutcome {
  const hardErrors: string[] = [];
  const softWarnings: string[] = [];
  const artRules = brand.creative.rulebook.articles;

  if (!article.title?.trim()) hardErrors.push('Article title is required.');
  const words = (article.markdown ?? '').trim().split(/\s+/).filter(Boolean).length;
  if (words < artRules.minWords) {
    softWarnings.push(`Article has ${words} word(s); brand guideline minimum is ${artRules.minWords}.`);
  }
  if (artRules.maxWords > 0 && words > artRules.maxWords) {
    hardErrors.push(`Article exceeds max length (${words}/${artRules.maxWords} words).`);
  }
  if (artRules.requireSources && (article.researchSources?.length ?? 0) === 0) {
    softWarnings.push('Brand article rulebook recommends citing at least 1 verified source.');
  }
  return { hardErrors, softWarnings };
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
