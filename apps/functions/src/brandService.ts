import {
  daysLeft,
  resolvePlatformPostUrl,
  shouldRouteToManualQueue,
  missingMediaError,
  toIstIsoString,
  type BrandProfile,
  type PlatformResult,
  type SocialConnectionSummary,
  type SocialPlatform,
  type SocialPost,
  validateSocialPost,
} from '@brand-studio/shared';

export interface SecretPayload {
  accessToken: string;
  accountId: string;
  accountLabel?: string;
  expiresAt?: string;
  mode?: 'trial' | 'standard' | 'test' | 'live';
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  boardId?: string;
  uploadsPlaylist?: string;
  updatedAt: string;
}

/** Produces a browser-safe connection summary without ever leaking the raw token. */
export function maskSecretSummary(platform: SocialPlatform, secret?: Partial<SecretPayload>): SocialConnectionSummary {
  if (!secret?.accessToken) {
    return { platform, connected: false };
  }
  const token = secret.accessToken;
  const computedDaysLeft = daysLeft(secret.expiresAt);
  return {
    platform,
    connected: true,
    accountId: secret.accountId,
    accountLabel: secret.accountLabel || secret.accountId,
    lastFour: token.slice(-4),
    ...(secret.expiresAt ? { expiresAt: secret.expiresAt } : {}),
    ...(computedDaysLeft !== null ? { daysLeft: computedDaysLeft } : {}),
    ...(secret.mode ? { mode: secret.mode } : {}),
    ...(secret.boardId ? { boardId: secret.boardId } : {}),
    ...(secret.updatedAt ? { updatedAt: secret.updatedAt } : {}),
  };
}

/** Determines which platforms still need publishing (skips already-posted or started/timed-out platforms). */
export function platformsToPublish(post: Pick<SocialPost, 'platforms' | 'scheduledPlatforms' | 'results'>): SocialPlatform[] {
  const targets = post.scheduledPlatforms?.length ? post.scheduledPlatforms : post.platforms;
  return targets.filter((platform) => {
    const st = post.results?.[platform]?.status;
    return st !== 'posted' && st !== 'started';
  });
}

/** Computes aggregate post status from per-platform publish outcomes. */
export function computePostStatus(
  targets: readonly SocialPlatform[],
  results: Partial<Record<SocialPlatform, PlatformResult>>,
): SocialPost['status'] {
  const outcomes = targets.map((p) => results[p]?.status).filter(Boolean);
  if (outcomes.length === 0) return 'failed';
  const postedCount = outcomes.filter((s) => s === 'posted').length;
  if (postedCount === targets.length) return 'posted';
  if (postedCount > 0) return 'partial';
  return 'failed';
}

/**
 * Validates and approves a proposed post:
 * - Routes manual-music Reels or flagged manual posts to `manual_queue` (for Poster)
 * - Otherwise sets `scheduled` for the automated 15-minute scheduler.
 */
export function preparePostApproval(
  post: SocialPost,
  brand: BrandProfile,
  approvedBy: string,
  scheduledAt?: string,
  platforms?: SocialPlatform[],
  forceManualQueue?: boolean,
  nowIso: string = new Date().toISOString(),
): { ok: true; patch: Partial<SocialPost> } | { ok: false; errors: string[] } {
  const targetPlatforms = platforms?.length ? platforms : post.platforms;
  const requiresManual = forceManualQueue ?? shouldRouteToManualQueue(post, brand);
  const normalizedScheduledAt = toIstIsoString(scheduledAt ?? post.scheduledAt) ?? (scheduledAt ?? post.scheduledAt);
  const resolvedManualMusicCue =
    post.manualMusicCue?.trim() ||
    (requiresManual && post.format === 'reel'
      ? 'Trending Instagram Reels audio (attach before publishing)'
      : undefined);
  const candidate: SocialPost = {
    ...post,
    requiresManualPost: requiresManual,
    ...(resolvedManualMusicCue ? { manualMusicCue: resolvedManualMusicCue } : {}),
    scheduledAt: normalizedScheduledAt,
    scheduledPlatforms: targetPlatforms,
  };
  const errors = validateSocialPost(candidate, brand);
  const noMedia = missingMediaError(candidate);
  if (noMedia) errors.push(noMedia);
  if (targetPlatforms.length === 0) {
    errors.push('Select at least one target platform.');
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    patch: {
      status: requiresManual ? 'manual_queue' : 'scheduled',
      requiresManualPost: requiresManual,
      ...(resolvedManualMusicCue && resolvedManualMusicCue !== post.manualMusicCue
        ? { manualMusicCue: resolvedManualMusicCue }
        : {}),
      scheduledAt: candidate.scheduledAt || nowIso,
      scheduledPlatforms: targetPlatforms,
      approvedBy,
      updatedAt: nowIso,
    },
  };
}

export const STUCK_POSTING_MS = 15 * 60_000;
export const SCHEDULER_BUDGET_MS = 7 * 60_000;

/** Validates that a post is approved, passes all brand rulebook checks, and is eligible for Publish Now. */
export function validatePublishNowCandidate(
  post: SocialPost,
  brand: BrandProfile,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!brand.active) {
    return { ok: false, status: 400, error: `Brand ${brand.name} is inactive.` };
  }
  if (brand.publishingPaused) {
    return { ok: false, status: 409, error: `Auto-publishing is paused for ${brand.name}. Unpause it in Social Accounts first.` };
  }
  if (post.requiresManualPost || post.status === 'manual_queue') {
    return { ok: false, status: 400, error: 'Manual-audio Reels and Stories must be published through Poster Manual Queue.' };
  }
  if (post.status === 'posting') {
    return { ok: false, status: 409, error: 'Post is already currently publishing.' };
  }
  if (post.status === 'posted') {
    return { ok: false, status: 409, error: 'Post has already been published.' };
  }
  if (post.status !== 'scheduled' && post.status !== 'partial' && post.status !== 'failed') {
    return { ok: false, status: 400, error: 'Only approved (scheduled) posts can be published immediately.' };
  }
  if (platformsToPublish(post).length === 0) {
    return {
      ok: false,
      status: 409,
      error: 'All target platforms have already started uploading or completed. Verify live social profiles before retrying.',
    };
  }
  if (!post.approvedBy) {
    return { ok: false, status: 400, error: 'Post must be approved by a Manager before publishing.' };
  }
  const noMedia = missingMediaError(post);
  if (noMedia) return { ok: false, status: 400, error: noMedia };
  const ruleErrors = validateSocialPost(post, brand);
  if (ruleErrors.length > 0) {
    return { ok: false, status: 400, error: ruleErrors.join(' ') };
  }
  return { ok: true };
}

/** Returns true when a post has been stuck in `posting` state for more than 15 minutes. */
export function isPostStuckInPosting(
  post: Pick<SocialPost, 'status' | 'postingStartedAt' | 'updatedAt'>,
  nowMs: number = Date.now(),
): boolean {
  if (post.status !== 'posting') return false;
  const startedMs = Date.parse(post.postingStartedAt || post.updatedAt || '');
  if (!Number.isFinite(startedMs)) return true;
  return nowMs - startedMs >= STUCK_POSTING_MS;
}

/** Marks a Poster manual-queue item as posted with optional live URL and note. */
export function markManualPostComplete(
  post: SocialPost,
  postedBy: string,
  liveUrl?: string,
  note?: string,
  nowIso: string = new Date().toISOString(),
): { ok: true; patch: Partial<SocialPost> } | { ok: false; error: string } {
  if (post.status !== 'manual_queue') {
    return { ok: false, error: 'Only posts in manual_queue can be marked posted by Poster.' };
  }
  return {
    ok: true,
    patch: {
      status: 'posted',
      postedBy,
      manualLiveUrl: liveUrl?.trim() || undefined,
      posterNote: note?.trim() || undefined,
      updatedAt: nowIso,
    },
  };
}

/**
 * Lets a Manager resolve an in-flight `'started'` platform after checking the live social account:
 * - `'not_posted'` resets that platform to `'failed'` so the post can be retried cleanly.
 * - `'mark_posted'` marks that platform `'posted'` with the verified post ID and recomputes post status.
 */
export function resolveStartedPlatformResult(
  post: SocialPost,
  platform: SocialPlatform,
  resolution: 'not_posted' | 'mark_posted',
  livePostId?: string,
  nowIso: string = new Date().toISOString(),
): { ok: true; patch: Partial<SocialPost> } | { ok: false; error: string } {
  if (post.results?.[platform]?.status !== 'started') {
    return { ok: false, error: `${platform} does not have an unconfirmed "started" upload mark.` };
  }

  const nextResults: Partial<Record<SocialPlatform, PlatformResult>> = { ...post.results };
  if (resolution === 'not_posted') {
    nextResults[platform] = {
      status: 'failed',
      error: 'Verified not posted by manager — ready to retry.',
      at: nowIso,
    };
  } else {
    const cleanId = livePostId?.trim() || 'verified-manual';
    const postUrl = resolvePlatformPostUrl(platform, cleanId, undefined, post.format);
    nextResults[platform] = {
      status: 'posted',
      postId: cleanId,
      ...(postUrl ? { postUrl } : {}),
      at: nowIso,
    };
  }

  const allTargets = post.scheduledPlatforms?.length ? post.scheduledPlatforms : post.platforms;
  const nextStatus = computePostStatus(allTargets, nextResults);

  return {
    ok: true,
    patch: {
      status: nextStatus,
      results: nextResults,
      postingStartedAt: '',
      errorAlert: '',
      updatedAt: nowIso,
    },
  };
}
