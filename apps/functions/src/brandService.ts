import {
  daysLeft,
  shouldRouteToManualQueue,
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
  return {
    platform,
    connected: true,
    accountId: secret.accountId,
    accountLabel: secret.accountLabel || secret.accountId,
    lastFour: token.slice(-4),
    expiresAt: secret.expiresAt,
    daysLeft: daysLeft(secret.expiresAt),
    mode: secret.mode,
    updatedAt: secret.updatedAt,
  };
}

/** Determines which platforms still need publishing (skips already-succeeded platforms on retry). */
export function platformsToPublish(post: Pick<SocialPost, 'platforms' | 'scheduledPlatforms' | 'results'>): SocialPlatform[] {
  const targets = post.scheduledPlatforms?.length ? post.scheduledPlatforms : post.platforms;
  return targets.filter((platform) => post.results?.[platform]?.status !== 'posted');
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
  const candidate: SocialPost = {
    ...post,
    requiresManualPost: requiresManual,
    scheduledAt: scheduledAt ?? post.scheduledAt,
    scheduledPlatforms: targetPlatforms,
  };
  const errors = validateSocialPost(candidate, brand);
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
      scheduledAt: candidate.scheduledAt || nowIso,
      scheduledPlatforms: targetPlatforms,
      approvedBy,
      updatedAt: nowIso,
    },
  };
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
