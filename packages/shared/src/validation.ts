import {
  SOCIAL_PLATFORMS,
  type BrandArticle,
  type BrandProfile,
  type ChecklistItem,
  type DayOfWeek,
  type FestivalEvent,
  type PluginPackPostInput,
  type SocialConnectionSummary,
  type SocialFormat,
  type SocialPlatform,
  type SocialPost,
} from './types';
import { evaluateBrandArticleFacts } from './articleFacts';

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
  googleBusinessText: 1500,
  threadsText: 500,
  blueskyText: 300,
  firstComment: 1000,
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
  if (platform === 'google_business') return format !== 'reel';
  if (platform === 'threads' || platform === 'bluesky') return format !== 'story';
  return true;
}

/** Checks copy against the brand's banned phrases list (case-insensitive). */
export function findBannedPhrases(text: string, bannedPhrases: readonly string[]): string[] {
  const lower = text.toLowerCase();
  return bannedPhrases.filter((phrase) => phrase.trim() && lower.includes(phrase.trim().toLowerCase()));
}

/** Removes any occurrences of brand-banned phrases (case-insensitive) and collapses extra spaces. */
export function sanitizeBannedText(text: string, bannedPhrases: readonly string[]): string {
  let out = String(text || '');
  for (const phrase of bannedPhrases) {
    const clean = phrase.trim();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '');
  }
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/** Counts `#hashtags` inside text. */
export function countHashtags(text: string): number {
  return (text.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;
}

/**
 * Normalizes a local or ISO timestamp into an ISO-8601 UTC string (`...Z`),
 * treating naive `YYYY-MM-DDTHH:mm` values as India Standard Time (`+05:30`).
 */
export function toIstIsoString(value?: string): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const withTz = hasTz
    ? raw
    : `${/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw) ? `${raw}:00` : raw}+05:30`;
  const ms = Date.parse(withTz);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

/** Returns IST day of week, HH:mm, and YYYY-MM-DD for a timestamp (naive values treated as +05:30). */
export function istDayAndTime(iso: string): { day: DayOfWeek; hhmm: string; dateKey: string } | null {
  const normalized = toIstIsoString(iso);
  if (!normalized) return null;
  const ms = Date.parse(normalized);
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

/** Formats an ISO/IST timestamp for a `<input type="datetime-local">` control in IST (+05:30). */
export function toIstDatetimeLocalValue(iso?: string): string {
  const parts = iso ? istDayAndTime(iso) : null;
  return parts ? `${parts.dateKey}T${parts.hhmm}` : '';
}

/** Collects manual checklist items applicable to a post's format and platforms. */
export function manualChecklistForPost(
  brand: BrandProfile,
  format: SocialFormat,
  platforms: readonly SocialPlatform[] = [],
): ChecklistItem[] {
  const rb = brand.creative.rulebook;
  const formatItems =
    format === 'reel'
      ? rb.reels.manualChecklist
      : format === 'story'
        ? rb.stories.manualChecklist
        : rb.posts.manualChecklist;
  const platformItems = platforms.flatMap((p) => rb.platforms?.[p]?.manualChecklist ?? []);
  return [...formatItems, ...platformItems];
}

export interface ValidationOutcome {
  hardErrors: string[];
  softWarnings: string[];
}

/**
 * Evaluates a post against:
 * 1) Automatic checks (limits, real photos, banned phrases, closed days, daily cap + festival extra slots,
 *    minGapHours spacing, exactTimes, disabled platforms)
 * 2) Manual checklist items (hard unchecked items block approval when checklist tracking is active).
 */
export function evaluateSocialPostRules(
  post: Partial<SocialPost>,
  brand?: BrandProfile,
  existingBrandPosts: readonly SocialPost[] = [],
  brandFestivals: readonly FestivalEvent[] = [],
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
  const th = (post.threadsText ?? '').trim();
  if (th.length > SOCIAL_LIMITS.threadsText) {
    hardErrors.push(`Threads copy exceeds ${SOCIAL_LIMITS.threadsText} characters (${th.length}).`);
  }
  const bsky = (post.blueskyText ?? '').trim();
  if (bsky.length > SOCIAL_LIMITS.blueskyText) {
    hardErrors.push(`Bluesky copy exceeds ${SOCIAL_LIMITS.blueskyText} graphemes (${bsky.length}).`);
  }
  const firstCmt = (post.firstComment ?? '').trim();
  if (firstCmt.length > SOCIAL_LIMITS.firstComment) {
    hardErrors.push(`First comment exceeds ${SOCIAL_LIMITS.firstComment} characters.`);
  }
  const collabs = (post.collaborators ?? []).map((c) => c.trim().replace(/^@+/, '')).filter(Boolean);
  if (collabs.length > 3) {
    hardErrors.push('Instagram allows at most 3 partner collaborator accounts per post.');
  }

  // Zero-cost SEO focus keyword placement checks (Instagram first line, alt text, Pinterest, Google Business)
  const kw = (post.searchKeyword ?? '').trim().toLowerCase();
  if (kw) {
    const altJoined = (post.imageAltTexts ?? []).join(' ').toLowerCase();
    const igFirstLine = (ig.split(/\r?\n/)[0] ?? '').toLowerCase();
    if ((post.platforms ?? []).includes('instagram') && ig && !igFirstLine.includes(kw)) {
      softWarnings.push(`Search keyword "${post.searchKeyword}" should appear in the first line of Instagram caption.`);
    }
    if ((post.mediaUrls?.length ?? 0) > 0 && !altJoined.includes(kw)) {
      softWarnings.push(`Search keyword "${post.searchKeyword}" is missing from picture description (alt text).`);
    }
    if ((post.platforms ?? []).includes('pinterest')) {
      const pinCopy = `${post.pinterestTitle ?? ''} ${post.pinterestText ?? ''}`.toLowerCase();
      if (!pinCopy.includes(kw)) {
        softWarnings.push(`Search keyword "${post.searchKeyword}" is missing from Pinterest text.`);
      }
    }
    if ((post.platforms ?? []).includes('google_business') && !(post.googleBusinessText ?? '').toLowerCase().includes(kw)) {
      softWarnings.push(`Search keyword "${post.searchKeyword}" is missing from Google Business text.`);
    }
  }

  // Festival timing guard: warn if a festival slot is scheduled more than 2 days before its festival date
  if (post.isFestivalSlot && post.scheduledAt && brandFestivals.length > 0) {
    const schedMs = Date.parse(post.scheduledAt);
    if (Number.isFinite(schedMs)) {
      const titleLower = String(post.title || '').toLowerCase();
      const matchingFest =
        brandFestivals.find((f) => titleLower.includes(f.name.toLowerCase())) ??
        brandFestivals
          .filter((f) => Date.parse(`${f.date}T00:00:00+05:30`) >= schedMs)
          .sort((a, b) => a.date.localeCompare(b.date))[0];
      if (matchingFest) {
        const festStartMs = Date.parse(`${matchingFest.date}T00:00:00+05:30`);
        if (Number.isFinite(festStartMs) && festStartMs - schedMs > 2 * 86_400_000) {
          softWarnings.push(
            `Festival slot is scheduled more than 2 days before "${matchingFest.name}" (${matchingFest.date}).`,
          );
        }
      }
    }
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
        const txt =
          p === 'instagram'
            ? ig
            : p === 'linkedin'
              ? li
              : p === 'facebook'
                ? fb
                : p === 'google_business'
                  ? (post.googleBusinessText ?? fb)
                  : p === 'threads'
                    ? (post.threadsText ?? ig)
                    : p === 'bluesky'
                      ? (post.blueskyText ?? ig)
                      : '';
        if (txt.length > pRule.maxCaptionChars) {
          hardErrors.push(`${p} copy exceeds brand limit (${pRule.maxCaptionChars} chars).`);
        }
      }
    }

    const allCopy = [
      post.title,
      ig,
      li,
      fb,
      post.pinterestTitle,
      post.pinterestText,
      post.youtubeTitle,
      post.googleBusinessText,
      post.threadsText,
      post.blueskyText,
      post.firstComment,
    ]
      .filter(Boolean)
      .join('\n');
    const hits = findBannedPhrases(allCopy, brand.creative.bannedPhrases);
    if (hits.length > 0) {
      hardErrors.push(`Banned brand phrase(s) found: ${hits.join(', ')}.`);
    }

    // Check first-line Instagram fold soft check
    const firstLineLen = ig.split('\n')[0]?.length ?? 0;
    const igFoldCheck = rb.platforms?.instagram?.autoChecks.find((c) => c.id === 'ig-fold' && c.enabled);
    if (igFoldCheck && firstLineLen > SOCIAL_LIMITS.instagramFold) {
      const msg = `Instagram first line is ${firstLineLen} chars (exceeds 125-char mobile fold).`;
      if (igFoldCheck.severity === 'hard') hardErrors.push(msg);
      else softWarnings.push(msg);
    }

    if (post.scheduledAt) {
      const normalizedIso = toIstIsoString(post.scheduledAt);
      const slot = normalizedIso ? istDayAndTime(normalizedIso) : null;
      const postMs = normalizedIso ? Date.parse(normalizedIso) : NaN;
      if (!slot || Number.isNaN(postMs)) {
        hardErrors.push('Scheduled date/time is invalid.');
      } else {
        if (rb.schedule.closedDays.includes(slot.day)) {
          hardErrors.push(`${slot.day} is a closed day in ${brand.name}'s rulebook.`);
        }

        const activeOthers = existingBrandPosts.filter(
          (other) => other.id !== post.id && other.status !== 'skipped' && Boolean(other.scheduledAt),
        );

        const sameDayCount = activeOthers.filter(
          (other) => istDayAndTime(other.scheduledAt!)?.dateKey === slot.dateKey,
        ).length;

        const dailyCap = rb.schedule.maxPostsPerDay + (post.isFestivalSlot ? rb.schedule.festivalExtraSlots : 0);
        if (sameDayCount >= dailyCap) {
          hardErrors.push(
            `Daily cap reached for ${slot.dateKey} (${sameDayCount}/${dailyCap} posts${post.isFestivalSlot ? ' incl. festival slots' : ''}).`,
          );
        }

        if (rb.schedule.minGapHours > 0) {
          for (const other of activeOthers) {
            const otherIso = toIstIsoString(other.scheduledAt);
            const otherMs = otherIso ? Date.parse(otherIso) : NaN;
            if (Number.isNaN(otherMs)) continue;
            const diffHours = Math.abs(postMs - otherMs) / 3_600_000;
            if (diffHours < rb.schedule.minGapHours) {
              hardErrors.push(
                `Minimum ${rb.schedule.minGapHours}h gap required (${diffHours.toFixed(1)}h from "${other.title}").`,
              );
              break;
            }
          }
        }

        if (rb.schedule.exactTimes.length > 0 && !rb.schedule.exactTimes.includes(slot.hhmm)) {
          softWarnings.push(
            `Time ${slot.hhmm} IST is outside exact rulebook slot(s): ${rb.schedule.exactTimes.join(', ')}.`,
          );
        }
      }
    }

    // Manual checklist evaluation when checkedChecklistIds is tracked on a post
    if (post.format && Array.isArray(post.checkedChecklistIds)) {
      const checklist = manualChecklistForPost(brand, post.format, post.platforms ?? []);
      for (const item of checklist) {
        if (!post.checkedChecklistIds.includes(item.id)) {
          if (item.severity === 'hard') {
            hardErrors.push(`Required checklist item incomplete: ${item.text}`);
          } else {
            softWarnings.push(`Optional checklist item unchecked: ${item.text}`);
          }
        }
      }
    }
  } else if (post.scheduledAt && Number.isNaN(Date.parse(post.scheduledAt))) {
    hardErrors.push('Scheduled date/time is invalid.');
  }

  return { hardErrors, softWarnings };
}

/** Backwards-compatible wrapper returning hard errors only. */
export const NO_MEDIA_ERROR = 'This post has no picture or video. Add one first.';

/**
 * Owner 2026-12-14: every post format (feed, carousel, story, reel) is visual, so a post with no
 * picture or video is never approved, scheduled or posted. Drafts may still be saved without one.
 */
export function missingMediaError(post: Pick<SocialPost, 'mediaUrls'>): string | null {
  return (post.mediaUrls ?? []).some((u) => String(u ?? '').trim()) ? null : NO_MEDIA_ERROR;
}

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
  const factCheck = evaluateBrandArticleFacts(
    {
      title: article.title ?? '',
      markdown: article.markdown ?? '',
      researchSources: article.researchSources ?? [],
    },
    brand,
  );
  if (factCheck.state === 'held' && factCheck.reason) {
    softWarnings.push(`${factCheck.reason} — add to brand Approved Facts or research sources before publishing.`);
  }
  return { hardErrors, softWarnings };
}

/** Whether a post should route to the Poster's manual queue instead of auto-scheduling. */
export function shouldRouteToManualQueue(
  post: Pick<SocialPost, 'format' | 'requiresManualPost' | 'autoPostOverride'>,
  brand: BrandProfile,
): boolean {
  if (post.requiresManualPost) return true;
  // The post's own "Schedule automatically" beats the brand's manual-music rule.
  if (post.autoPostOverride) return false;
  return post.format === 'reel' && brand.creative.rulebook.reels.audioMode === 'manual_instagram_music';
}

/** Detects whether a media URL points to a video asset (handling Firebase Storage URL-encoded paths). */
export function isVideoMediaUrl(
  url?: string,
  format?: SocialFormat,
  mediaKind?: 'image' | 'video',
): boolean {
  if (!url) return false;
  if (mediaKind === 'video') return true;
  if (format === 'reel' && !/\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)) return true;
  const basePath = url.split('?')[0];
  let decoded = basePath;
  try {
    decoded = decodeURIComponent(basePath);
  } catch {
    decoded = basePath;
  }
  return /\.(mp4|mov|m4v|webm)$/i.test(decoded) || /^data:video\//i.test(url);
}

/** Resolves a best-effort clickable live post URL from a published platform post ID or explicit permalink. */
export function resolvePlatformPostUrl(
  platform: SocialPlatform,
  postId?: string,
  explicitUrl?: string,
  format?: SocialFormat,
): string | undefined {
  if (explicitUrl?.trim()) return explicitUrl.trim();
  const cleanId = postId?.trim();
  if (!cleanId || cleanId === 'verified-manual' || cleanId === 'posted') return undefined;
  switch (platform) {
    case 'youtube':
      return format === 'reel'
        ? `https://www.youtube.com/shorts/${encodeURIComponent(cleanId)}`
        : `https://www.youtube.com/watch?v=${encodeURIComponent(cleanId)}`;
    case 'facebook':
      return `https://www.facebook.com/${encodeURIComponent(cleanId)}`;
    case 'pinterest':
      return `https://www.pinterest.com/pin/${encodeURIComponent(cleanId)}/`;
    case 'linkedin':
      return `https://www.linkedin.com/feed/update/${encodeURIComponent(cleanId)}/`;
    case 'threads':
      return `https://www.threads.net/post/${encodeURIComponent(cleanId)}`;
    case 'bluesky': {
      const atMatch = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(cleanId);
      return atMatch ? `https://bsky.app/profile/${encodeURIComponent(atMatch[1])}/post/${encodeURIComponent(atMatch[2])}` : undefined;
    }
    case 'instagram':
    case 'google_business':
      return undefined;
  }
}

const VALID_FORMATS: readonly SocialFormat[] = ['feed', 'carousel', 'story', 'reel'];

/** Normalizes a pack-relative media path (e.g. `./media/post.png`) and rejects parent traversal. */
export function normalizePackMediaPath(rawPath: string): string {
  const clean = String(rawPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '');
  if (!clean || clean.split('/').some((seg) => seg === '..')) {
    throw new Error(`Invalid media file path in plugin pack: "${rawPath}"`);
  }
  return clean;
}

export interface ParsedPluginPackEntry {
  index: number;
  title: string;
  format: SocialFormat;
  platforms: SocialPlatform[];
  mediaFiles: string[];
  coverFile?: string;
  templateId?: string;
  draft: Omit<SocialPost, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'results'>;
  hardErrors: string[];
  softWarnings: string[];
}

export interface ParsedPluginPack {
  packId: string;
  brandId: string;
  templateSource?: string;
  entries: ParsedPluginPackEntry[];
}

/**
 * Validates and normalizes a Studio plugin `social-pack.json` payload into
 * pending proposal drafts checked against the target brand's rulebook.
 */
export function parsePluginSocialPack(
  raw: unknown,
  fallbackBrandId: string,
  brand?: BrandProfile,
  existingBrandPosts: readonly SocialPost[] = [],
): ParsedPluginPack {
  const obj = Array.isArray(raw) ? { posts: raw } : (raw as Record<string, unknown> | null);
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.posts) || obj.posts.length === 0) {
    throw new Error('Plugin pack JSON must contain a non-empty "posts" array.');
  }
  if (obj.posts.length > 25) {
    throw new Error('Plugin pack import is capped at 25 posts per batch.');
  }

  const brandId = (typeof obj.brandId === 'string' && obj.brandId.trim()) || brand?.id || fallbackBrandId;
  const packId =
    (typeof obj.packId === 'string' && obj.packId.trim()) ||
    `pack-${Date.now().toString(36)}`;
  const templateSource = typeof obj.templateSource === 'string' && obj.templateSource.trim()
    ? obj.templateSource.trim()
    : undefined;

  const entries: ParsedPluginPackEntry[] = obj.posts.map((rawItem, idx) => {
    const item = (rawItem ?? {}) as Partial<PluginPackPostInput>;
    const format: SocialFormat = VALID_FORMATS.includes(item.format as SocialFormat)
      ? (item.format as SocialFormat)
      : 'feed';
    const platforms = Array.isArray(item.platforms)
      ? item.platforms.filter((p): p is SocialPlatform => SOCIAL_PLATFORMS.includes(p))
      : [];
    const mediaFiles = Array.isArray(item.mediaFiles)
      ? item.mediaFiles.map((m) => normalizePackMediaPath(String(m)))
      : [];
    const coverFile = item.coverFile ? normalizePackMediaPath(String(item.coverFile)) : undefined;
    const title = String(item.title || '').trim();
    const instagramCaption = String(item.instagramCaption || '').trim();
    const facebookText = String(item.facebookText || instagramCaption).trim();
    const linkedinText = String(item.linkedinText || instagramCaption).trim();
    const scheduledAt = toIstIsoString(typeof item.scheduledAt === 'string' ? item.scheduledAt : undefined);
    const defaultManualReel =
      typeof item.requiresManualPost !== 'boolean' &&
      format === 'reel' &&
      brand?.creative.rulebook.reels.audioMode === 'manual_instagram_music';
    const resolvedRequiresManualPost =
      typeof item.requiresManualPost === 'boolean' ? item.requiresManualPost : defaultManualReel ? true : undefined;
    const resolvedManualMusicCue =
      typeof item.manualMusicCue === 'string' && item.manualMusicCue.trim()
        ? item.manualMusicCue.trim()
        : item.manualMusicCue === undefined && resolvedRequiresManualPost && format === 'reel'
          ? 'Trending Instagram Reels audio (attach before publishing)'
          : undefined;

    const draft: Omit<SocialPost, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'results'> = {
      brandId,
      title,
      format,
      status: 'pending',
      platforms,
      mediaUrls: [],
      instagramCaption,
      facebookText,
      linkedinText,
      ...(item.pinterestTitle ? { pinterestTitle: String(item.pinterestTitle).trim() } : {}),
      ...(item.pinterestText ? { pinterestText: String(item.pinterestText).trim() } : {}),
      ...(item.youtubeTitle ? { youtubeTitle: String(item.youtubeTitle).trim() } : {}),
      ...(item.youtubeText ? { youtubeText: String(item.youtubeText).trim() } : {}),
      ...(item.googleBusinessText ? { googleBusinessText: String(item.googleBusinessText).trim() } : {}),
      ...(item.trackedLinkCode ? { trackedLinkCode: String(item.trackedLinkCode).trim() } : {}),
      ...(typeof resolvedRequiresManualPost === 'boolean' ? { requiresManualPost: resolvedRequiresManualPost } : {}),
      ...(resolvedManualMusicCue ? { manualMusicCue: resolvedManualMusicCue } : {}),
      ...(typeof item.isFestivalSlot === 'boolean' ? { isFestivalSlot: item.isFestivalSlot } : {}),
      ...(typeof item.isAiGeneratedImage === 'boolean' ? { isAiGeneratedImage: item.isAiGeneratedImage } : {}),
      ...(Array.isArray(item.checkedChecklistIds)
        ? { checkedChecklistIds: item.checkedChecklistIds.map((c) => String(c)) }
        : {}),
      ...(scheduledAt ? { scheduledAt } : {}),
      packId: String(item.packId || packId),
      ...(brand ? { rulebookVersion: brand.creative.rulebook.version } : {}),
    };

    const evalOutcome = evaluateSocialPostRules(draft, brand, existingBrandPosts);
    const hardErrors = [...evalOutcome.hardErrors];
    if (platforms.length === 0) {
      hardErrors.push('At least one valid target social platform is required.');
    }

    return {
      index: idx,
      title: title || `Untitled Pack Post #${idx + 1}`,
      format,
      platforms,
      mediaFiles,
      coverFile,
      templateId: typeof item.templateId === 'string' ? item.templateId.trim() : undefined,
      draft,
      hardErrors,
      softWarnings: evalOutcome.softWarnings,
    };
  });

  return { packId, brandId, templateSource, entries };
}

/** Slugifies a brand or article name safely. */
export function toSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const FB_GROUP_DAILY_SAFE_CAP = 3;

/** Validates and normalizes a Facebook Group URL to `https://www.facebook.com/groups/...`, returning null if invalid. */
export function normalizeFacebookGroupUrl(rawUrl: string): string | null {
  const raw = String(rawUrl || '').trim();
  if (!raw) return null;
  const candidate = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (!['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com'].includes(host)) {
      return null;
    }
    const m = /^\/groups\/([^/?#]+)/i.exec(parsed.pathname);
    if (!m || !m[1]) return null;
    return `https://www.facebook.com/groups/${m[1]}/`;
  } catch {
    return null;
  }
}

/** Builds a concise, non-spammy Facebook Group share caption paired with the published Page post link. */
export function buildFbGroupShareText(
  post: Pick<SocialPost, 'title' | 'facebookText' | 'instagramCaption' | 'results'>,
): string {
  const body = (post.facebookText || post.instagramCaption || post.title || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join('\n')
    .slice(0, 240);
  const url = post.results?.facebook?.postUrl?.trim();
  return url ? `${body}\n\n${url}` : body;
}

/** Counts manual Facebook Group shares logged today in IST for a brand (safety cap check). */
export function countDailyFbGroupShares(
  posts: readonly Pick<SocialPost, 'brandId' | 'fbGroupShares'>[],
  brandId: string,
  nowIso: string = new Date().toISOString(),
): number {
  const todayKey = istDayAndTime(nowIso)?.dateKey;
  if (!todayKey) return 0;
  let total = 0;
  for (const post of posts) {
    if (post.brandId !== brandId || !Array.isArray(post.fbGroupShares)) continue;
    for (const entry of post.fbGroupShares) {
      if (entry?.sharedAt && istDayAndTime(entry.sharedAt)?.dateKey === todayKey) {
        total += 1;
      }
    }
  }
  return total;
}
