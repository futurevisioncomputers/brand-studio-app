import { missingMediaError, type BrandProfile, type PlatformResult, type SocialPlatform, type SocialPost } from '@brand-studio/shared';
import { SCHEDULER_BUDGET_MS, computePostStatus, platformsToPublish, type SecretPayload } from './brandService';

export interface PublishAdapter {
  publish(
    brand: BrandProfile,
    post: SocialPost,
    platform: SocialPlatform,
    secret: SecretPayload,
    onSecretRefresh?: (patch: Partial<SecretPayload>) => Promise<void>,
  ): Promise<{ postId: string; postUrl?: string; firstCommentId?: string; firstCommentWarning?: string }>;
}

export interface ProcessDueOptions {
  claimPost?: (postId: string, nowIso: string) => Promise<boolean>;
  saveRefreshedSecret?: (brandId: string, platform: SocialPlatform, patch: Partial<SecretPayload>) => Promise<void>;
  deadlineMs?: number;
  nowMs?: () => number;
}

/**
 * Pure multi-brand scheduler runner:
 * - Enforces a ~7-minute soft budget so new posts never start right before the 540s hard limit
 * - Atomically claims each post (`status: 'posting'`) via `claimPost` before touching external APIs
 * - Persists each platform's result immediately after it completes so retries skip succeeded platforms.
 */
export async function processDuePosts(
  duePosts: readonly SocialPost[],
  loadBrand: (brandId: string) => Promise<BrandProfile | undefined>,
  loadSecret: (brandId: string, platform: SocialPlatform) => Promise<SecretPayload | undefined>,
  savePostResult: (postId: string, patch: Partial<SocialPost>) => Promise<void>,
  adapter: PublishAdapter,
  nowIso: string = new Date().toISOString(),
  options: ProcessDueOptions = {},
): Promise<{
  processed: number;
  posted: number;
  partial: number;
  failed: number;
  skippedPaused: number;
  skippedClaimed: number;
  stoppedForBudget: boolean;
}> {
  let processed = 0;
  let posted = 0;
  let partial = 0;
  let failed = 0;
  let skippedPaused = 0;
  let skippedClaimed = 0;
  let stoppedForBudget = false;
  const clock = options.nowMs ?? (() => Date.now());
  const deadlineMs = options.deadlineMs ?? clock() + SCHEDULER_BUDGET_MS;

  for (const post of duePosts) {
    if (clock() >= deadlineMs) {
      stoppedForBudget = true;
      break;
    }

    const brand = await loadBrand(post.brandId);
    if (!brand || !brand.active) {
      processed += 1;
      await savePostResult(post.id, { status: 'failed', updatedAt: nowIso });
      failed += 1;
      continue;
    }

    if (brand.publishingPaused) {
      processed += 1;
      skippedPaused += 1;
      continue;
    }

    // Owner 2026-12-14: a post with no picture or video is never posted; it fails with the reason.
    const noMedia = missingMediaError(post);
    if (noMedia) {
      processed += 1;
      await savePostResult(post.id, { status: 'failed', errorAlert: noMedia, updatedAt: nowIso });
      failed += 1;
      continue;
    }

    if (options.claimPost) {
      const claimed = await options.claimPost(post.id, nowIso);
      if (!claimed) {
        skippedClaimed += 1;
        continue;
      }
    }

    processed += 1;
    const targets = platformsToPublish(post);
    const nextResults: Partial<Record<SocialPlatform, PlatformResult>> = { ...post.results };

    for (const platform of targets) {
      if (clock() >= deadlineMs) {
        stoppedForBudget = true;
        break;
      }
      const secret = await loadSecret(post.brandId, platform);
      const stepIso = new Date().toISOString();
      if (!secret?.accessToken) {
        nextResults[platform] = {
          status: 'failed',
          error: `${platform} is not connected for ${brand.name}.`,
          at: stepIso,
        };
      } else {
        // Save a 'started' marker BEFORE calling external upload APIs so a timed-out/crashed run
        // cannot re-upload or double-post to this platform on retry.
        nextResults[platform] = { status: 'started', at: stepIso };
        await savePostResult(post.id, {
          results: { ...nextResults },
          updatedAt: stepIso,
        });

        try {
          const res = await adapter.publish(
            brand,
            post,
            platform,
            secret,
            options.saveRefreshedSecret
              ? (patch) => options.saveRefreshedSecret!(post.brandId, platform, patch)
              : undefined,
          );
          nextResults[platform] = {
            status: 'posted',
            postId: res.postId,
            ...(res.postUrl ? { postUrl: res.postUrl } : {}),
            ...(res.firstCommentId ? { firstCommentId: res.firstCommentId } : {}),
            ...(res.firstCommentWarning ? { firstCommentWarning: res.firstCommentWarning } : {}),
            at: new Date().toISOString(),
          };
        } catch (err) {
          nextResults[platform] = {
            status: 'failed',
            error: err instanceof Error ? err.message : String(err),
            at: new Date().toISOString(),
          };
        }
      }

      // Persist per-platform final result right away so retries skip completed platforms.
      await savePostResult(post.id, {
        results: { ...nextResults },
        updatedAt: new Date().toISOString(),
      });
    }

    const allTargets = post.scheduledPlatforms?.length ? post.scheduledPlatforms : post.platforms;
    const finalStatus = computePostStatus(allTargets, nextResults);
    if (finalStatus === 'posted') posted += 1;
    else if (finalStatus === 'partial') partial += 1;
    else failed += 1;

    await savePostResult(post.id, {
      status: finalStatus,
      results: nextResults,
      postingStartedAt: '',
      updatedAt: new Date().toISOString(),
    });
  }

  return { processed, posted, partial, failed, skippedPaused, skippedClaimed, stoppedForBudget };
}
