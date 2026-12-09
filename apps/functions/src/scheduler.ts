import type { BrandProfile, PlatformResult, SocialPlatform, SocialPost } from '@brand-studio/shared';
import { computePostStatus, platformsToPublish, type SecretPayload } from './brandService';

export interface PublishAdapter {
  publish(
    brand: BrandProfile,
    post: SocialPost,
    platform: SocialPlatform,
    secret: SecretPayload,
  ): Promise<{ postId: string }>;
}

/**
 * Pure multi-brand scheduler runner: processes due scheduled posts across all brands,
 * skips platforms that already succeeded, and updates per-platform results cleanly.
 */
export async function processDuePosts(
  duePosts: readonly SocialPost[],
  loadBrand: (brandId: string) => Promise<BrandProfile | undefined>,
  loadSecret: (brandId: string, platform: SocialPlatform) => Promise<SecretPayload | undefined>,
  savePostResult: (postId: string, patch: Partial<SocialPost>) => Promise<void>,
  adapter: PublishAdapter,
  nowIso: string = new Date().toISOString(),
): Promise<{ processed: number; posted: number; partial: number; failed: number; skippedPaused: number }> {
  let posted = 0;
  let partial = 0;
  let failed = 0;
  let skippedPaused = 0;

  for (const post of duePosts) {
    const brand = await loadBrand(post.brandId);
    if (!brand || !brand.active) {
      await savePostResult(post.id, { status: 'failed', updatedAt: nowIso });
      failed += 1;
      continue;
    }

    if (brand.publishingPaused) {
      skippedPaused += 1;
      continue;
    }

    const targets = platformsToPublish(post);
    const nextResults: Partial<Record<SocialPlatform, PlatformResult>> = { ...post.results };

    for (const platform of targets) {
      const secret = await loadSecret(post.brandId, platform);
      if (!secret?.accessToken) {
        nextResults[platform] = {
          status: 'failed',
          error: `${platform} is not connected for ${brand.name}.`,
          at: nowIso,
        };
        continue;
      }

      try {
        const res = await adapter.publish(brand, post, platform, secret);
        nextResults[platform] = { status: 'posted', postId: res.postId, at: nowIso };
      } catch (err) {
        nextResults[platform] = {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
          at: nowIso,
        };
      }
    }

    const allTargets = post.scheduledPlatforms?.length ? post.scheduledPlatforms : post.platforms;
    const finalStatus = computePostStatus(allTargets, nextResults);
    if (finalStatus === 'posted') posted += 1;
    else if (finalStatus === 'partial') partial += 1;
    else failed += 1;

    await savePostResult(post.id, {
      status: finalStatus,
      results: nextResults,
      updatedAt: nowIso,
    });
  }

  return { processed: duePosts.length, posted, partial, failed, skippedPaused };
}
