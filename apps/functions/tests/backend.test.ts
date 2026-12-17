import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  SEED_ARTICLES,
  SEED_BRANDS,
  SEED_FESTIVALS,
  SEED_POSTS,
  SEED_USERS,
  aggregatePostInsights,
  buildMonthlyReportSnapshot,
  canPerformAction,
  evaluateSocialPostRules,
} from '@brand-studio/shared';
import { publishArticleViaConnector } from '../src/articleConnectors';
import {
  SYNDICATION_OAUTH_REDIRECT,
  buildSyndicationOAuthUrl,
  exchangeSyndicationOAuthCode,
  fetchArticleSyndicationStats,
  maskSyndicationSummary,
  pingIndexNow,
  syndicateArticleToTarget,
} from '../src/articleSyndication';
import { matchCommentDmRule, processInstagramCommentAutomationsForBrand, testInstagramCommentPermissions } from '../src/commentAutomation';
import {
  publishToBluesky,
  publishToInstagram,
  publishToLinkedIn,
  publishToThreads,
  truncateBlueskyText,
} from '../src/livePublisher';
import {
  computePostStatus,
  isPostStuckInPosting,
  markManualPostComplete,
  maskSecretSummary,
  platformsToPublish,
  preparePostApproval,
  resolveStartedPlatformResult,
  validatePublishNowCandidate,
} from '../src/brandService';
import { unwiredPublishAdapter } from '../src/index';
import { nextDailySlot } from '../src/localWriter';
import {
  buildBrandedNewsletterHtml,
  createPublicBioCache,
  deliverReportEmail,
  dispatchNewsletterToSubscribers,
  evaluatePeriodicSchedulerTasks,
  fetchFacebookPostInsights,
  renderApprovalReminderEmailHtml,
  renderArticleCrossPostReportEmailHtml,
  runIsolatedMonthlyReports,
  sendConfiguredEmail,
  syncInsightsForPosts,
} from '../src/insights';
import {
  PinVideoPendingError,
  buildPublishUtmUrl,
  createLivePublishAdapter,
  escapeLinkedInText,
  instagramApiBase,
  parseStorageObjectLocation,
  publishToPinterest,
  publishToYouTube,
} from '../src/livePublisher';
import { callNvidiaWithFallback, generateStructuredJsonWithCloudFallback } from '../src/llmProviders';
import {
  GOOGLE_ADS_API_VERSION,
  assertSafePublicWebsiteUrl,
  isPrivateOrReservedIp,
  normalizeGtmContainerPath,
  runLiveConversionTrackingAudit,
  syncBrandPaidAnalytics,
} from '../src/paidAnalytics';
import {
  backupPostsMediaToDrive,
  buildDailyScheduledPost,
  extractDriveFolderId,
  extractSpreadsheetId,
  fetchLiveIndustryNewsHeadline,
  generateAutomatedCampaignContent,
  isSafeDomainNewsHeadline,
  pickNextDailyArticleTopic,
  resolveGoogleWorkspaceAccessToken,
  syncAllBrandDataToSheets,
} from '../src/googleWorkspace';
import {
  assertNotAdminSelfLockout,
  buildFirstAdminProfile,
  buildUserProfileDoc,
  resolveAuthActionForExistingUser,
} from '../src/team';
import {
  ENQUIRY_LIMITS,
  dailyClickDocId,
  evaluateRateLimitBucket,
  isPreviewBot,
  normalizeShopifyProductPayload,
  prepareEnquiryDoc,
  prepareShopifyArrivalPost,
  resolveTrackedRedirect,
  verifyShopifyHmac,
} from '../src/phase2';
import { processDuePosts } from '../src/scheduler';

describe('Backend Role Enforcement & Approval Routing', () => {
  it('allows self-serve brand_manager on assigned brand while blocking admin/unassigned brands and blocking poster from approving', () => {
    const mixed = SEED_USERS.find((u) => u.uid === 'u-mixed')!;
    expect(canPerformAction(mixed, 'propose_draft', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'manage_connections', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'publish_article', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'approve_schedule', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'manage_users')).toBe(false);
    expect(canPerformAction(mixed, 'manual_post', 'shaurya-creation')).toBe(true);
    expect(canPerformAction(mixed, 'approve_schedule', 'shaurya-creation')).toBe(false);
  });

  it('masks raw access tokens in browser-safe summaries', () => {
    const summary = maskSecretSummary('instagram', {
      accessToken: 'IGQWRP1234567890ABCDEF',
      accountId: '178414009',
      accountLabel: '@nerdit.in',
      updatedAt: '2026-12-08T10:00:00Z',
    });
    expect(summary.connected).toBe(true);
    expect(summary.lastFour).toBe('CDEF');
    expect(JSON.stringify(summary)).not.toContain('IGQWRP');
  });

  it('routes Instagram-music Reels to manual_queue on manager approval and allows Poster completion', () => {
    const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
    const reel = { ...SEED_POSTS.find((p) => p.brandId === 'akruti-sarees')!, status: 'pending' as const, mediaUrls: ['https://cdn.example.com/reel.mp4'] };
    const approval = preparePostApproval(reel, akruti, 'u-manager', '2026-12-10T20:00:00+05:30', ['instagram']);
    expect(approval.ok).toBe(true);
    if (approval.ok) {
      expect(approval.patch.status).toBe('manual_queue');
      const queued = { ...reel, ...approval.patch };
      const done = markManualPostComplete(queued, 'u-poster', 'https://instagram.com/reel/abc', 'Attached trending song');
      expect(done.ok).toBe(true);
      if (done.ok) {
        expect(done.patch.status).toBe('posted');
        expect(done.patch.postedBy).toBe('u-poster');
      }
    }

    const reelWithoutCue = {
      ...reel,
      requiresManualPost: false,
      manualMusicCue: undefined,
    };
    const forcedApproval = preparePostApproval(
      reelWithoutCue,
      akruti,
      'u-manager',
      '2026-12-10T20:00:00+05:30',
      ['instagram'],
      true,
    );
    expect(forcedApproval.ok).toBe(true);
    if (forcedApproval.ok) {
      expect(forcedApproval.patch.status).toBe('manual_queue');
      expect(forcedApproval.patch.requiresManualPost).toBe(true);
      expect(forcedApproval.patch.manualMusicCue).toContain('Trending Instagram Reels audio');
    }
  });

  it('refuses to approve or Post now a post with no picture or video (owner 2026-12-14)', () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const empty = { ...SEED_POSTS[0], brandId: 'futurevision', status: 'pending' as const, mediaUrls: [] };
    const approval = preparePostApproval(empty, fv, 'u-manager', '2026-12-15T11:30:00+05:30', ['facebook']);
    expect(approval.ok).toBe(false);
    if (!approval.ok) expect(approval.errors).toContain('This post has no picture or video. Add one first.');

    const scheduled = { ...empty, status: 'scheduled' as const, approvedBy: 'u-manager', requiresManualPost: false };
    const now = validatePublishNowCandidate(scheduled, { ...fv, active: true, publishingPaused: false });
    expect(now.ok).toBe(false);
    if (!now.ok) expect(now.error).toContain('no picture or video');
  });

  it('rejects approval on closed days', () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const post = { ...SEED_POSTS[0], status: 'pending' as const };
    const approval = preparePostApproval(post, fv, 'u-manager', '2026-12-13T11:30:00+05:30', ['instagram']);
    expect(approval.ok).toBe(false);
  });

  it('skips already posted platforms when retrying partial failures', () => {
    const pending = platformsToPublish({
      platforms: ['instagram', 'facebook', 'pinterest'],
      results: {
        instagram: { status: 'posted', postId: 'ig-1', at: '2026-12-08T10:00:00Z' },
        facebook: { status: 'failed', error: 'timeout', at: '2026-12-08T10:00:00Z' },
      },
    });
    expect(pending).toEqual(['facebook', 'pinterest']);
    expect(computePostStatus(['instagram', 'facebook'], {
      instagram: { status: 'posted', postId: '1', at: '2026-12-08T10:00:00Z' },
      facebook: { status: 'failed', error: 'err', at: '2026-12-08T10:00:00Z' },
    })).toBe('partial');
  });
});

describe('Multi-Brand Scheduler (Fail-Closed)', () => {
  it('fails closed when live publisher adapter is not wired (never fakes posted status)', async () => {
    const saved: Record<string, unknown> = {};
    const fvPost = { ...SEED_POSTS[0], status: 'scheduled' as const, scheduledPlatforms: ['instagram'] as ('instagram')[] };

    const summary = await processDuePosts(
      [fvPost],
      async (brandId) => SEED_BRANDS.find((b) => b.id === brandId),
      async () => ({ accessToken: 'EAA_TEST_TOKEN_1234', accountId: '178414001', updatedAt: '2026-12-08T10:00:00Z' }),
      async (postId, patch) => {
        saved[postId] = patch;
      },
      unwiredPublishAdapter,
      '2026-12-09T19:00:00+05:30',
    );

    expect(summary).toEqual({
      processed: 1,
      posted: 0,
      partial: 0,
      failed: 1,
      skippedPaused: 0,
      skippedClaimed: 0,
      stoppedForBudget: false,
    });
    expect((saved[fvPost.id] as { status: string }).status).toBe('failed');
  });

  it('never posts a due post that has no picture or video: fails it with the reason (owner 2026-12-14)', async () => {
    const publishSpy = vi.fn();
    const saved: Record<string, { status: string; errorAlert?: string }> = {};
    const fv = { ...SEED_BRANDS.find((b) => b.id === 'futurevision')!, active: true, publishingPaused: false };
    const empty = { ...SEED_POSTS[0], brandId: 'futurevision', status: 'scheduled' as const, mediaUrls: [], scheduledPlatforms: ['facebook'] as ('facebook')[] };
    const summary = await processDuePosts(
      [empty],
      async () => fv,
      async () => ({ accessToken: 'EAA_TEST_TOKEN_1234', accountId: '1', updatedAt: '2026-12-08T10:00:00Z' }),
      async (postId, patch) => {
        saved[postId] = patch as { status: string; errorAlert?: string };
      },
      { publish: publishSpy },
      '2026-12-15T19:00:00+05:30',
    );
    expect(publishSpy).not.toHaveBeenCalled();
    expect(summary.failed).toBe(1);
    expect(saved[empty.id].status).toBe('failed');
    expect(saved[empty.id].errorAlert).toBe('This post has no picture or video. Add one first.');
  });

  it('skips brands with publishingPaused=true without invoking live publisher', async () => {
    const publishSpy = vi.fn();
    const nerdit = { ...SEED_BRANDS.find((b) => b.id === 'nerdit')!, publishingPaused: true };
    const nerditPost = { ...SEED_POSTS[0], brandId: 'nerdit', status: 'scheduled' as const, scheduledPlatforms: ['linkedin'] as ('linkedin')[] };
    const summary = await processDuePosts(
      [nerditPost],
      async () => nerdit,
      async () => ({ accessToken: 'LI_TEST_TOKEN_123456', accountId: 'urn:li:person:123', updatedAt: '2026-12-08T10:00:00Z' }),
      async () => {},
      { publish: publishSpy },
    );
    expect(nerdit.publishingPaused).toBe(true);
    expect(summary).toEqual({
      processed: 1,
      posted: 0,
      partial: 0,
      failed: 0,
      skippedPaused: 1,
      skippedClaimed: 0,
      stoppedForBudget: false,
    });
    expect(publishSpy).not.toHaveBeenCalled();
  });

  it('prevents duplicate posting via atomic claimPost, persists per-platform immediately, recovers >15m stuck & stops at budget', async () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const saves: Array<Record<string, unknown>> = [];
    const post1 = {
      ...SEED_POSTS[0],
      mediaUrls: ['https://cdn.example.com/post1.png'],
      id: 'post-multi',
      status: 'scheduled' as const,
      platforms: ['instagram', 'facebook'] as ('instagram' | 'facebook')[],
      scheduledPlatforms: ['instagram', 'facebook'] as ('instagram' | 'facebook')[],
    };
    const post2 = { ...SEED_POSTS[0], id: 'post-budget', status: 'scheduled' as const, mediaUrls: ['https://cdn.example.com/post2.png'] };
    let tick = 1_700_000_000_000;

    // First post already claimed? Verify skippedClaimed skips it; second test checks immediate save + budget cap.
    const claimedSet = new Set<string>(['post-multi']);
    const skipRes = await processDuePosts(
      [post1],
      async () => fv,
      async () => ({ accessToken: 'TOK_123456789012', accountId: '1', updatedAt: '' }),
      async () => {},
      { publish: async () => ({ postId: 'never' }) },
      '2026-12-09T10:00:00Z',
      { claimPost: async (id) => !claimedSet.has(id) },
    );
    expect(skipRes.skippedClaimed).toBe(1);
    expect(skipRes.processed).toBe(0);

    const runRes = await processDuePosts(
      [post1, post2],
      async () => fv,
      async () => ({ accessToken: 'TOK_123456789012', accountId: '1', updatedAt: '' }),
      async (_id, patch) => {
        saves.push(patch as Record<string, unknown>);
      },
      {
        publish: async (_b, _p, plat) => {
          if (plat === 'facebook') {
            tick += 8 * 60_000; // exceed 7-min soft budget before post2 starts
            throw new Error('FB error');
          }
          return { postId: 'ig-ok' };
        },
      },
      '2026-12-09T10:00:00Z',
      {
        claimPost: async () => true,
        deadlineMs: tick + 7 * 60_000,
        nowMs: () => tick,
      },
    );
    expect(runRes.stoppedForBudget).toBe(true);
    expect(runRes.partial).toBe(1);
    // Save 0 persists the 'started' marker BEFORE Instagram upload begins; Save 1 persists 'posted' before Facebook runs
    expect((saves[0].results as Record<string, { status: string }>).instagram.status).toBe('started');
    expect((saves[0].results as Record<string, unknown>).facebook).toBeUndefined();
    expect((saves[1].results as Record<string, { status: string }>).instagram.status).toBe('posted');
    expect((saves[1].results as Record<string, unknown>).facebook).toBeUndefined();

    // Retrying a timed-out post with an existing 'started' platform skips that platform cleanly
    const timedOutPost = {
      ...post1,
      status: 'failed' as const,
      approvedBy: 'u-manager',
      results: {
        instagram: { status: 'started' as const, at: '2026-12-09T10:00:00Z' },
        facebook: { status: 'failed' as const, error: 'Temporary error', at: '2026-12-09T10:01:00Z' },
      },
    };
    expect(platformsToPublish(timedOutPost)).toEqual(['facebook']);
    expect(validatePublishNowCandidate(timedOutPost, fv).ok).toBe(true);

    const allStartedPost = {
      ...post1,
      status: 'failed' as const,
      approvedBy: 'u-manager',
      results: {
        instagram: { status: 'started' as const, at: '2026-12-09T10:00:00Z' },
        facebook: { status: 'started' as const, at: '2026-12-09T10:01:00Z' },
      },
    };
    expect(platformsToPublish(allStartedPost)).toEqual([]);
    expect(validatePublishNowCandidate(allStartedPost, fv).ok).toBe(false);

    // Stuck posting >15 min detection
    expect(
      isPostStuckInPosting({ status: 'posting', postingStartedAt: '2026-12-09T10:00:00Z', updatedAt: '' }, Date.parse('2026-12-09T10:16:00Z')),
    ).toBe(true);
    expect(
      isPostStuckInPosting({ status: 'posting', postingStartedAt: '2026-12-09T10:05:00Z', updatedAt: '' }, Date.parse('2026-12-09T10:16:00Z')),
    ).toBe(false);

    // Publish Now blocks unapproved drafts & banned words
    const pendingDraft = { ...SEED_POSTS[0], status: 'pending' as const, approvedBy: undefined };
    expect(validatePublishNowCandidate(pendingDraft, fv).ok).toBe(false);
    const badWordsScheduled = {
      ...SEED_POSTS[0],
      status: 'scheduled' as const,
      approvedBy: 'u-manager',
      instagramCaption: 'Get FREE certificate today!',
    };
    expect(validatePublishNowCandidate(badWordsScheduled, fv).ok).toBe(false);
  });

  it('routes livePublishAdapter across IG, FB Reels (/video_reels), LinkedIn person URN, strict Pinterest board, YouTube refresh & signed URLs', async () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const calls: Array<{ method: string; url: string; body?: string }> = [];
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ method: init?.method || 'GET', url, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.includes('graph.instagram.com') && url.endsWith('/media')) {
        return new Response(JSON.stringify({ id: 'ig-cont-1' }), { status: 200 });
      }
      if (url.includes('status_code')) {
        return new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 });
      }
      if (url.endsWith('/media_publish')) {
        return new Response(JSON.stringify({ id: 'ig-pub-99' }), { status: 200 });
      }
      if (url.includes('graph.facebook.com') && url.endsWith('/photos')) {
        return new Response(JSON.stringify({ post_id: 'fb-post-77' }), { status: 200 });
      }
      if (url.includes('graph.facebook.com') && url.endsWith('/video_reels')) {
        const bodyText = String(init?.body || '');
        if (bodyText.includes('upload_phase=start')) {
          return new Response(JSON.stringify({ video_id: 'fb-reel-vid-1', upload_url: 'https://rupload.facebook.test/reel' }), { status: 200 });
        }
        return new Response(JSON.stringify({ success: true, post_id: 'fb-reel-99' }), { status: 200 });
      }
      if (url === 'https://rupload.facebook.test/reel') {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      if (url.includes('/rest/images?action=initializeUpload')) {
        const ver = (init?.headers as Record<string, string>)['LinkedIn-Version'];
        if (ver === '202610') return new Response(JSON.stringify({ message: 'old version' }), { status: 426 });
        return new Response(JSON.stringify({ value: { uploadUrl: 'https://upload.linkedin.test/put', image: 'urn:li:image:1' } }), { status: 200 });
      }
      if (url.startsWith('https://upload.linkedin.test/')) {
        return new Response('', { status: 201 });
      }
      if (url === 'https://api.linkedin.com/rest/posts') {
        return new Response('', { status: 201, headers: { 'x-restli-id': 'urn:li:share:555' } });
      }
      if (url === 'https://api.pinterest.com/v5/pins') {
        return new Response(JSON.stringify({ id: 'pin-88' }), { status: 200 });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'YT_FRESH_TOKEN', expires_in: 3600 }), { status: 200 });
      }
      if (url.includes('youtube/v3/videos')) {
        return new Response('', { status: 200, headers: { location: 'https://upload.youtube.test/session' } });
      }
      if (url === 'https://upload.youtube.test/session') {
        return new Response(JSON.stringify({ id: 'yt-short-42' }), { status: 200 });
      }
      if (url.startsWith('https://signed.test/')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    expect(parseStorageObjectLocation('gs://fv-brand-studio.firebasestorage.app/brands/fv/reel.mp4')).toEqual({
      bucket: 'fv-brand-studio.firebasestorage.app',
      path: 'brands/fv/reel.mp4',
    });
    expect(
      parseStorageObjectLocation('https://firebasestorage.googleapis.com/v0/b/fv-brand-studio.firebasestorage.app/o/brands%2Ffv%2Fcard.jpg?alt=media'),
    ).toEqual({
      bucket: 'fv-brand-studio.firebasestorage.app',
      path: 'brands/fv/card.jpg',
    });

    const refreshedSpy = vi.fn();
    const adapter = createLivePublishAdapter({
      fetch: mockFetch,
      sleep: async () => {},
      signMediaUrl: async (u) => u.replace('gs://bucket/', 'https://signed.test/'),
    });
    expect(instagramApiBase('IG123')).toContain('graph.instagram.com');
    expect(instagramApiBase('EAA123')).toContain('graph.facebook.com');
    expect(escapeLinkedInText('Learn #Python (2026)')).toBe('Learn {hashtag|\\#|Python} \\(2026\\)');

    const imgPost = { ...SEED_POSTS[0], format: 'feed' as const, mediaUrls: ['gs://bucket/card.jpg'] };
    const vidPost = { ...SEED_POSTS[0], format: 'reel' as const, mediaUrls: ['gs://bucket/reel.mp4'] };

    expect(await adapter.publish(fv, imgPost, 'instagram', { accessToken: 'IGQ_TEST_1234', accountId: '1784', updatedAt: '' })).toEqual({ postId: 'ig-pub-99' });
    expect(await adapter.publish(fv, imgPost, 'facebook', { accessToken: 'EAA_TEST_1234', accountId: '9988', updatedAt: '' })).toEqual({
      postId: 'fb-post-77',
      postUrl: 'https://www.facebook.com/fb-post-77',
    });
    expect(await adapter.publish(fv, vidPost, 'facebook', { accessToken: 'EAA_TEST_1234', accountId: '9988', updatedAt: '' })).toEqual({
      postId: 'fb-reel-99',
      postUrl: 'https://www.facebook.com/fb-reel-99',
    });

    // LinkedIn defaults bare IDs to urn:li:person:
    expect(await adapter.publish(fv, imgPost, 'linkedin', { accessToken: 'LI_TEST_1234', accountId: '12345', updatedAt: '' })).toEqual({
      postId: 'urn:li:share:555',
      postUrl: 'https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A555/',
    });
    const liInit = calls.find((c) => c.url.includes('initializeUpload') && c.body?.includes('urn:li:person:12345'));
    expect(liInit).toBeDefined();

    // Pinterest requires explicit boardId (never guesses client's first board)
    await expect(
      adapter.publish(fv, imgPost, 'pinterest', { accessToken: 'PINA_TEST_1234', accountId: 'pin-user', mode: 'standard', updatedAt: '' }),
    ).rejects.toThrow(/Board ID is required/i);
    expect(await adapter.publish(fv, imgPost, 'pinterest', { accessToken: 'PINA_TEST_1234', accountId: 'pin-user', boardId: 'board-1', mode: 'standard', updatedAt: '' })).toEqual({
      postId: 'pin-88',
      postUrl: 'https://www.pinterest.com/pin/pin-88/',
    });

    // YouTube refreshes even when expiresAt is absent
    expect(
      await adapter.publish(
        fv,
        vidPost,
        'youtube',
        { accessToken: 'YT_OLD', refreshToken: 'REF_123', clientId: 'cid', clientSecret: 'csec', accountId: 'UC123', updatedAt: '' },
        refreshedSpy,
      ),
    ).toEqual({
      postId: 'yt-short-42',
      postUrl: 'https://www.youtube.com/shorts/yt-short-42',
    });
    expect(refreshedSpy).toHaveBeenCalledTimes(1);
    expect(calls.some((c) => c.url === 'https://api.pinterest.com/v5/pins')).toBe(true);
    expect(calls.some((c) => c.url.endsWith('/video_reels'))).toBe(true);
  });
});

describe('Phase 2 Security & Cost Guards (HMAC, Spam/Rate Limit, Preview Bots)', () => {
  const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;

  it('verifies Shopify X-Shopify-Hmac-Sha256 signature and rejects tampered/missing signatures', () => {
    const secret = 'shpss_test_secret_123';
    const raw = Buffer.from(JSON.stringify({ id: 99, title: 'Silk Saree' }));
    const validSig = createHmac('sha256', secret).update(raw).digest('base64');

    expect(verifyShopifyHmac(raw, validSig, secret)).toBe(true);
    expect(verifyShopifyHmac(raw, 'invalid-base64', secret)).toBe(false);
    expect(verifyShopifyHmac(Buffer.from('tampered'), validSig, secret)).toBe(false);
    expect(verifyShopifyHmac(raw, validSig, '')).toBe(false);
  });

  it('filters link-preview crawlers & prefetches and formats daily counter doc IDs', () => {
    expect(isPreviewBot('WhatsApp/2.23.20 A')).toBe(true);
    expect(isPreviewBot('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)')).toBe(true);
    expect(isPreviewBot('Instagram 302.0.0.0 Android')).toBe(true);
    expect(isPreviewBot('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', { 'sec-purpose': 'prefetch' })).toBe(true);
    expect(isPreviewBot('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36')).toBe(false);

    expect(dailyClickDocId('ak-wa', '2026-12-08T19:00:00Z')).toBe('ak-wa_2026-12-09');
  });

  it('enforces enquiry honeypot, length caps, and 15-minute IP rate limits', () => {
    const spam = prepareEnquiryDoc(akruti, {
      source: 'link_in_bio',
      customerName: 'Bot',
      contact: 'bot@spam',
      message: 'hi',
      honeypot: 'http://spam.example',
    });
    expect(spam.ok).toBe(false);

    const tooLong = prepareEnquiryDoc(akruti, {
      source: 'link_in_bio',
      customerName: 'Meera',
      contact: '9999999999',
      message: 'x'.repeat(ENQUIRY_LIMITS.maxMessage + 1),
    });
    expect(tooLong.ok).toBe(false);

    const now = 1_700_000_000_000;
    const blocked = evaluateRateLimitBucket({ windowStartMs: now - 60_000, count: ENQUIRY_LIMITS.maxPerWindow }, now);
    expect(blocked.allowed).toBe(false);

    const reset = evaluateRateLimitBucket({ windowStartMs: now - ENQUIRY_LIMITS.rateWindowMs - 1, count: 5 }, now);
    expect(reset.allowed).toBe(true);
    expect(reset.next.count).toBe(1);
  });

  it('resolves WhatsApp click-to-chat redirects and converts Shopify arrivals', () => {
    const redirect = resolveTrackedRedirect(
      {
        code: 'ak-1',
        brandId: 'akruti-sarees',
        label: 'Bridal',
        targetType: 'whatsapp',
        destinationUrl: 'https://akrutiwholesale.com',
        whatsappPhone: '+91 98765 00000',
        prefillMessage: 'Hi, saw Katan Reel',
        utmCampaign: 'akruti-reel',
        clicks: 0,
        createdAt: '2026-12-08T10:00:00Z',
      },
      akruti,
    );
    expect(redirect.redirectUrl).toBe('https://wa.me/919876500000?text=Hi%2C%20saw%20Katan%20Reel');

    const arrival = prepareShopifyArrivalPost(
      { id: 'sp-1', title: 'Gold Zari Saree', handle: 'gold-zari', priceInr: '5,500', inStock: true },
      akruti,
    );
    expect(arrival.status).toBe('pending');

    const normalizedActive = normalizeShopifyProductPayload({
      id: 987654321,
      title: 'Banarasi Georgette Saree',
      handle: 'banarasi-georgette-saree',
      tags: 'Banarasi Georgette, Wedding',
      status: 'active',
      variants: [{ price: '6499.00', inventory_quantity: 4 }],
      images: [{ src: 'https://cdn.shopify.com/s/files/banarasi.jpg' }],
    });
    expect(normalizedActive).toEqual({
      id: '987654321',
      title: 'Banarasi Georgette Saree',
      handle: 'banarasi-georgette-saree',
      priceInr: '6499.00',
      fabricOrTag: 'Banarasi Georgette',
      imageUrl: 'https://cdn.shopify.com/s/files/banarasi.jpg',
      inStock: true,
    });

    const normalizedSoldOut = normalizeShopifyProductPayload({
      id: 987654322,
      title: 'Sold Out Velvet Lehenga',
      variants: [{ price: '12500.00', inventory_quantity: 0 }],
    });
    expect(normalizedSoldOut?.inStock).toBe(false);
    expect(prepareShopifyArrivalPost(normalizedSoldOut!, akruti).status).toBe('skipped');
  });

  it('builds validated team profiles, bootstraps first admin, and blocks admin self-lockout', () => {
    const firstAdmin = buildFirstAdminProfile('uid-1', 'Founder@FutureVisionComputers.com', 'Siddharth');
    expect(firstAdmin.globalRole).toBe('admin');
    expect(firstAdmin.email).toBe('founder@futurevisioncomputers.com');
    expect(firstAdmin.status).toBe('active');

    const badRole = buildUserProfileDoc({
      uid: 'uid-2',
      email: 'ops@nerdit.in',
      globalRole: null,
      brandRoles: { nerdit: 'superadmin' as 'manager' },
    });
    expect(badRole.ok).toBe(false);

    const mixed = buildUserProfileDoc({
      uid: 'uid-2',
      email: 'Ops@Nerdit.in',
      globalRole: null,
      brandRoles: { 'akruti-sarees': 'brand_manager', 'shaurya-creation': 'poster' },
    });
    expect(mixed.ok).toBe(true);
    if (mixed.ok) {
      expect(mixed.user.email).toBe('ops@nerdit.in');
      expect(assertNotAdminSelfLockout('uid-1', mixed.user).ok).toBe(true);
      expect(assertNotAdminSelfLockout('uid-2', { ...mixed.user, globalRole: null }).ok).toBe(false);
    }

    expect(resolveAuthActionForExistingUser(false, false)).toBe('replace_unverified');
    expect(resolveAuthActionForExistingUser(true, false)).toBe('keep_existing');
    expect(resolveAuthActionForExistingUser(false, true)).toBe('keep_existing');
  });

  it('syncs real Meta IG/FB + YouTube insights while skipping mock IDs and delivers monthly client reports', async () => {
    const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
    const webhookCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const refreshedPatches: Array<{ brandId: string; platform: string; expiresAt?: string }> = [];

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('graph.instagram.com') && url.includes('/insights')) {
        expect(url).toContain('views');
        return new Response(
          JSON.stringify({
            data: [
              { name: 'reach', values: [{ value: 1850 }] },
              { name: 'saved', values: [{ value: 74 }] },
              { name: 'shares', values: [{ value: 29 }] },
              { name: 'views', values: [{ value: 1240 }] },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('graph.instagram.com')) {
        return new Response(JSON.stringify({ like_count: 142, comments_count: 18 }), { status: 200 });
      }
      if (url.includes('graph.facebook.com') && url.includes('/insights')) {
        return new Response(
          JSON.stringify({
            data: [
              { name: 'post_impressions_unique', values: [{ value: 620 }] },
              { name: 'post_impressions', values: [{ value: 790 }] },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('graph.facebook.com')) {
        return new Response(
          JSON.stringify({
            reactions: { summary: { total_count: 34 } },
            comments: { summary: { total_count: 5 } },
            shares: { count: 7 },
          }),
          { status: 200 },
        );
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'YT_REFRESHED', expires_in: 3600 }), { status: 200 });
      }
      if (url.includes('youtube/v3/videos')) {
        return new Response(
          JSON.stringify({ items: [{ statistics: { viewCount: '910', likeCount: '62', commentCount: '9' } }] }),
          { status: 200 },
        );
      }
      if (url === 'https://hooks.brandstudio.test/monthly-report') {
        webhookCalls.push({ url, body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown> });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    const livePost = {
      ...SEED_POSTS[1],
      id: 'post-live-sync',
      brandId: akruti.id,
      status: 'posted' as const,
      scheduledAt: '2026-12-04T13:30:00Z',
      results: {
        instagram: { status: 'posted' as const, postId: '17999000111', at: '2026-12-04T13:30:00Z' },
        facebook: { status: 'posted' as const, postId: 'fb_999000111', at: '2026-12-04T13:30:00Z' },
        youtube: { status: 'posted' as const, postId: 'ytAbCdEf12', at: '2026-12-04T13:30:00Z' },
      },
    };
    const mockPost = {
      ...SEED_POSTS[1],
      id: 'post-mock-skip',
      brandId: akruti.id,
      status: 'posted' as const,
      results: {
        instagram: { status: 'posted' as const, postId: 'mock-ig-123', at: '2026-12-04T10:00:00Z' },
      },
    };

    const livePost2 = {
      ...SEED_POSTS[1],
      id: 'post-live-sync-2',
      brandId: akruti.id,
      status: 'posted' as const,
      scheduledAt: '2026-12-05T13:30:00Z',
      results: {
        instagram: { status: 'posted' as const, postId: '17999000222', at: '2026-12-05T13:30:00Z' },
      },
    };
    const loadSecretCalls: string[] = [];
    const savedInsightUpdates: Array<{ postId: string; platformInsights: Record<string, unknown>; insightsSyncedAt: string }> = [];
    const syncRes = await syncInsightsForPosts(
      [livePost, livePost2, mockPost],
      async (bId, platform) => {
        loadSecretCalls.push(`${bId}:${platform}`);
        return {
          accessToken: platform === 'instagram' ? 'IGAA_LIVE_TOKEN' : 'EAAG_OR_YT_TOKEN',
          accountId: 'acc-1',
          refreshToken: platform === 'youtube' ? 'YT_REFRESH_TOK' : undefined,
          clientId: platform === 'youtube' ? 'yt-client-id' : undefined,
          clientSecret: platform === 'youtube' ? 'yt-client-secret' : undefined,
          updatedAt: '2026-12-01T00:00:00Z',
        };
      },
      async (postId, platformInsights, insightsSyncedAt) => {
        savedInsightUpdates.push({ postId, platformInsights: platformInsights as Record<string, unknown>, insightsSyncedAt });
      },
      {
        fetch: mockFetch,
        nowIso: '2026-12-09T11:00:00Z',
        onSecretRefresh: async (brandId, platform, patch) => {
          refreshedPatches.push({ brandId, platform, expiresAt: patch.expiresAt });
        },
      },
    );

    expect(syncRes.scannedPosts).toBe(3);
    expect(syncRes.updatedPosts).toBe(2);
    expect(syncRes.metricsSynced).toBe(4);
    expect(syncRes.skippedMockOrUnposted).toBe(1);
    expect(syncRes.errors).toEqual([]);
    // Each brand/platform token is loaded only ONCE per run even across multiple posts.
    expect(loadSecretCalls).toEqual(['akruti-sarees:instagram', 'akruti-sarees:facebook', 'akruti-sarees:youtube']);
    expect(refreshedPatches).toHaveLength(1);
    expect(savedInsightUpdates[0].insightsSyncedAt).toBe('2026-12-09T11:00:00Z');
    expect(savedInsightUpdates[0].platformInsights.instagram).toMatchObject({ reach: 1850, likes: 142, saves: 74, shares: 29, views: 1240 });
    expect(savedInsightUpdates[0].platformInsights.facebook).toMatchObject({ reach: 620, impressions: 790, likes: 34 });
    expect(savedInsightUpdates[0].platformInsights.youtube).toMatchObject({ views: 910, likes: 62, comments: 9 });

    const syncedLivePost = {
      ...livePost,
      results: {
        instagram: { ...livePost.results.instagram!, insights: savedInsightUpdates[0].platformInsights.instagram as never },
        facebook: { ...livePost.results.facebook!, insights: savedInsightUpdates[0].platformInsights.facebook as never },
        youtube: { ...livePost.results.youtube!, insights: savedInsightUpdates[0].platformInsights.youtube as never },
      },
    };
    const snapshot = buildMonthlyReportSnapshot(akruti, '2026-12', [syncedLivePost], [], [], []);
    expect(snapshot.totalReach).toBe(2470);
    expect(snapshot.totalViews).toBe(2150);
    expect(snapshot.bestTimeSlot).toBe('19:00');

    // One-job periodic scheduler gate (daily insights & 1st-of-month >= 09:00 IST report)
    const janFirstMorning = new Date('2027-01-01T09:15:00+05:30');
    const janFirstEarly = new Date('2027-01-01T08:45:00+05:30');
    expect(evaluatePeriodicSchedulerTasks(undefined, janFirstEarly)).toMatchObject({
      istDateKey: '2027-01-01',
      prevMonthKey: '2026-12',
      runDailyInsights: true,
      runMonthlyReports: false,
      runWeeklyDigest: false,
    });
    expect(evaluatePeriodicSchedulerTasks(undefined, janFirstMorning)).toMatchObject({
      istDateKey: '2027-01-01',
      prevMonthKey: '2026-12',
      runDailyInsights: true,
      runMonthlyReports: true,
      runWeeklyDigest: false,
    });
    expect(
      evaluatePeriodicSchedulerTasks(
        { lastDailyInsightsDate: '2027-01-01', lastMonthlyReportMonth: '2026-12' },
        janFirstMorning,
      ),
    ).toMatchObject({ runDailyInsights: false, runMonthlyReports: false });

    // Per-brand monthly report isolation + 3-tries-per-day cap + admin alert
    const fvBrand = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const markedBrands: string[] = [];
    const alertedBrands: string[] = [];
    let pausedDay: string | null = null;
    let markedAllMonth: string | null = null;

    const isolatedRes = await runIsolatedMonthlyReports(
      [fvBrand, akruti],
      '2026-12',
      '2027-01-01',
      {
        monthlyReportsDone: {},
        monthlyReportsAttempts: { [fvBrand.id]: { day: '2027-01-01', count: 2 } },
      },
      {
        processBrand: async (brand) => {
          if (brand.id === 'futurevision') throw new Error('Simulated missing index');
        },
        markBrandDone: async (brandId) => {
          markedBrands.push(brandId);
        },
        markBrandFailure: async () => {},
        onAlert: async (brand) => {
          alertedBrands.push(brand.id);
        },
        markAllDone: async (m) => {
          markedAllMonth = m;
        },
        markPausedToday: async (d) => {
          pausedDay = d;
        },
      },
    );
    expect(isolatedRes.failed).toEqual([
      { brandId: 'futurevision', count: 3, stopped: true, error: 'Simulated missing index' },
    ]);
    expect(isolatedRes.succeeded).toEqual(['akruti-sarees']);
    expect(markedBrands).toEqual(['akruti-sarees']);
    expect(alertedBrands).toEqual(['futurevision']);
    expect(markedAllMonth).toBeNull();
    expect(pausedDay).toBe('2027-01-01');

    // Manager resolves 'started' platform marks ("Not posted, allow retry" vs "Mark as posted")
    const startedPost = {
      ...livePost,
      status: 'failed' as const,
      results: {
        instagram: { status: 'started' as const, at: '2026-12-09T10:00:00Z' },
        facebook: { status: 'posted' as const, postId: 'fb_ok', at: '2026-12-09T10:00:00Z' },
      },
    };
    const resetRes = resolveStartedPlatformResult(startedPost, 'instagram', 'not_posted');
    expect(resetRes.ok).toBe(true);
    if (resetRes.ok) {
      expect(resetRes.patch.results?.instagram?.status).toBe('failed');
      expect(resetRes.patch.status).toBe('partial');
      expect(platformsToPublish({ ...startedPost, ...resetRes.patch })).toContain('instagram');
    }

    const markRes = resolveStartedPlatformResult(startedPost, 'instagram', 'mark_posted', 'ig_live_999');
    expect(markRes.ok).toBe(true);
    if (markRes.ok) {
      expect(markRes.patch.results?.instagram).toMatchObject({ status: 'posted', postId: 'ig_live_999' });
      expect(markRes.patch.status).toBe('posted');
    }

    // PublicBioCache caches both 200 and 404 for 10 min regardless of query string
    const bioCache = createPublicBioCache(600_000, 10);
    bioCache.set('shaurya-creation', 200, { ok: true }, 1000);
    bioCache.set('unknown-brand', 404, { ok: false }, 1000);
    expect(bioCache.get('shaurya-creation', 300_000)?.status).toBe(200);
    expect(bioCache.get('unknown-brand', 300_000)?.status).toBe(404);
    expect(bioCache.get('shaurya-creation', 602_000)).toBeNull();

    // Facebook fallback when legacy/retired metrics reject first candidate, plus empty/warning capture
    const fbFallbackFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('post_media_view%2Cpost_impressions_unique')) {
        return new Response(JSON.stringify({ error: { message: 'Unsupported metric' } }), { status: 400 });
      }
      if (url.includes('metric=post_media_view')) {
        return new Response(
          JSON.stringify({ data: [{ name: 'post_media_view', values: [{ value: 540 }] }] }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          reactions: { summary: { total_count: 19 } },
          comments: { summary: { total_count: 3 } },
          shares: { count: 2 },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const fbMetrics = await fetchFacebookPostInsights(
      'fb_999',
      { accessToken: 'EAAG_TOK', accountId: 'pg1', updatedAt: '2026-12-09T00:00:00Z' },
      fbFallbackFetch,
    );
    expect(fbMetrics).toMatchObject({ views: 540, reach: 540, impressions: 540, likes: 19, comments: 3, shares: 2 });

    const delivery = await deliverReportEmail(
      akruti,
      snapshot,
      ['client@akrutiwholesale.com', 'invalid-email'],
      {
        mode: 'webhook',
        endpointUrl: 'https://hooks.brandstudio.test/monthly-report',
        updatedAt: '2026-12-09T11:00:00Z',
      },
      null,
      mockFetch,
    );
    expect(delivery.status).toBe('sent');
    expect(delivery.sentTo).toEqual(['client@akrutiwholesale.com']);
    expect(webhookCalls[0].body.recipients).toEqual(['client@akrutiwholesale.com']);
    expect(String(webhookCalls[0].body.html)).toContain('2470 reach');
  });

  it('publishes articles via NERDIT drafts-only key, GitHub Pages Contents API, and Shopify Blog Admin API', async () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
    const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit')!;
    const shaurya = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;
    const sampleArt = SEED_ARTICLES[0];

    const requests: Array<{ url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const cmsFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const headers = (init?.headers || {}) as Record<string, string>;
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      requests.push({ url, method, headers, body });

      if (url.includes('nerdit.test/articleAction')) {
        return new Response(JSON.stringify({ ok: true, article: { status: 'draft' } }), { status: 200 });
      }
      if (url.includes('api.github.com') && method === 'GET') {
        return new Response(JSON.stringify({ sha: 'existing-blob-sha' }), { status: 200 });
      }
      if (url.includes('api.github.com') && method === 'PUT') {
        return new Response(JSON.stringify({ commit: { html_url: 'https://github.com/fv/site/commit/abc' } }), { status: 200 });
      }
      if (url.endsWith('/blogs.json')) {
        return new Response(JSON.stringify({ blogs: [{ id: 888, handle: 'journal' }] }), { status: 200 });
      }
      if (url.includes('/blogs/888/articles/')) {
        const sentHandle = String(((body.article as Record<string, unknown>)?.handle) || sampleArt.slug);
        return new Response(JSON.stringify({ article: { id: 999, handle: sentHandle } }), { status: 200 });
      }
      if (url.includes('/blogs/888/articles.json')) {
        const sentHandle = String(((body.article as Record<string, unknown>)?.handle) || sampleArt.slug);
        return new Response(JSON.stringify({ article: { id: 999, handle: sentHandle } }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    const nerditRes = await publishArticleViaConnector(
      nerdit,
      { ...sampleArt, scheduledPublishAt: '2026-12-18T11:30:00.000Z' },
      {
        type: 'nerdit_firestore',
        endpointUrl: 'https://nerdit.test/articleAction',
        apiKey: 'nerdit_draft_key_123456',
        updatedAt: '2026-12-09T00:00:00Z',
      },
      cmsFetch,
    );
    expect(nerditRes.viaDraftImport).toBe(true);
    expect(requests[0].headers['X-Nerdit-Writer-Key']).toBe('nerdit_draft_key_123456');
    expect(requests[0].body.action).toBe('import-pack');
    expect(requests[0].body.publishNow).toBe(false);
    // Fix 47: NERDIT learns the article is Brand Studio's, so its Publish posts no copies and Brand Studio posts them.
    const nerditSched = (requests[0].body.article as Record<string, unknown>).schedule as Record<string, unknown>;
    expect(nerditSched.source).toBe('brand_studio');
    expect(nerditSched.preferredAt).toBe('2026-12-18T11:30:00.000Z');

    const fvRes = await publishArticleViaConnector(
      fv,
      { ...sampleArt, brandId: fv.id, title: 'Python Career Roadmap Surat', slug: 'python-roadmap-surat' },
      {
        type: 'github_pages',
        repo: 'futurevision/website',
        branch: 'main',
        postsDir: '_posts',
        apiKey: 'github_pat_1234567890',
        updatedAt: '2026-12-09T00:00:00Z',
      },
      cmsFetch,
      '2026-12-09T12:00:00Z',
    );
    expect(fvRes.canonicalUrl).toBe('https://futurevisioncomputers.com/blog/python-roadmap-surat');
    const ghPut = requests.find((r) => r.url.includes('api.github.com') && r.method === 'PUT')!;
    expect(ghPut.body.sha).toBe('existing-blob-sha');

    // HomeFutureVision static feed mode (`blog-src/posts`): commits PNG cover + HTML post for tools/build-blog.py
    const fvFeedFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();
      if (url === 'https://cdn.test/excel-cover.png') {
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
      requests.push({
        method,
        url,
        headers: (init?.headers as Record<string, string>) ?? {},
        body: parsedBody,
      });
      if (url.includes('api.github.com') && method === 'GET') {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      if (url.includes('api.github.com') && method === 'PUT') {
        return new Response(JSON.stringify({ commit: { html_url: 'https://github.com/commit/hfv1' } }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    const fvFeedRes = await publishArticleViaConnector(
      fv,
      {
        ...sampleArt,
        brandId: fv.id,
        title: 'Excel vs Power BI in Surat',
        slug: 'excel-vs-power-bi-surat',
        targetKeyword: 'Power BI vs Excel Surat',
        coverImageUrl: 'https://cdn.test/excel-cover.png',
      },
      {
        type: 'github_pages',
        repo: 'futurevisioncomputersinstitute-oss/homefuturevision',
        branch: 'main',
        postsDir: 'blog-src/posts',
        siteUrl: 'https://futurevisioncomputers.com',
        apiKey: 'github_pat_1234567890',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      fvFeedFetch as unknown as typeof fetch,
      '2026-12-10T10:00:00Z',
    );
    expect(fvFeedRes.canonicalUrl).toBe('https://futurevisioncomputers.com/blog/excel-vs-power-bi-surat/');
    const coverPut = requests.find((r) => r.method === 'PUT' && r.url.includes('assets/blog/excel-vs-power-bi-surat-cover.png'));
    const postPut = requests.find((r) => r.method === 'PUT' && r.url.includes('blog-src/posts/excel-vs-power-bi-surat.html'));
    expect(coverPut).toBeDefined();
    expect(postPut).toBeDefined();
    const decodedHtml = Buffer.from(String(postPut?.body.content || ''), 'base64').toString('utf8');
    expect(decodedHtml).toContain('category: data-analytics');
    expect(decodedHtml).toContain('courses: excel-powerbi, data-analytics, business-analytics');
    expect(decodedHtml).toContain('image: /assets/blog/excel-vs-power-bi-surat-cover.png');
    expect(decodedHtml).toContain('<div class="fv-answer" id="answer">');

    const shopifyRes = await publishArticleViaConnector(
      akruti,
      { ...sampleArt, brandId: akruti.id, title: 'Banarasi Silk Guide', slug: 'banarasi-silk-guide' },
      {
        type: 'shopify_blog',
        shopDomain: 'akrutiwholesale.com',
        apiKey: 'shpat_live_123456',
        updatedAt: '2026-12-09T00:00:00Z',
      },
      cmsFetch,
    );
    expect(shopifyRes.canonicalUrl).toBe('https://akrutiwholesale.com/blogs/journal/banarasi-silk-guide');
    expect(shopifyRes.externalId).toBe('999');

    // Re-publishing updates the saved shopifyArticleId via PUT instead of creating a duplicate handle-1
    const shopifyUpdateRes = await publishArticleViaConnector(
      akruti,
      { ...sampleArt, brandId: akruti.id, title: 'Banarasi Silk Guide', slug: 'banarasi-silk-guide', shopifyArticleId: '999' },
      {
        type: 'shopify_blog',
        shopDomain: 'akrutiwholesale.com',
        apiKey: 'shpat_live_123456',
        updatedAt: '2026-12-09T00:00:00Z',
      },
      cmsFetch,
    );
    expect(shopifyUpdateRes.externalId).toBe('999');
    expect(requests.some((r) => r.method === 'PUT' && r.url.includes('/blogs/888/articles/999.json'))).toBe(true);

    await expect(publishArticleViaConnector(shaurya, sampleArt, null, cmsFetch)).rejects.toThrow(/no website CMS/i);
  });

  it('omits undefined fields in maskSecretSummary and publishes to Google Business Profile locations with OAuth refresh', async () => {
    const fbSummary = maskSecretSummary('facebook', {
      accessToken: 'EAA_NEVER_EXPIRES_TOKEN_1234',
      accountId: '204147652941501',
      accountLabel: 'Futurevisioncomputers.com',
      updatedAt: '2026-12-09T08:00:00Z',
    });
    expect(fbSummary.connected).toBe(true);
    expect('expiresAt' in fbSummary).toBe(false);
    expect('daysLeft' in fbSummary).toBe(false);
    expect('mode' in fbSummary).toBe(false);
    expect('boardId' in fbSummary).toBe(false);

    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const gbpRequests: Array<{ url: string; method: string; auth?: string; body?: Record<string, unknown> }> = [];
    const refreshedPatches: Array<Record<string, unknown>> = [];

    const gbpFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      const body = typeof init?.body === 'string' && init.body.startsWith('{')
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : undefined;
      gbpRequests.push({ url, method, auth, body });

      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'GBP_FRESH_TOKEN', expires_in: 3600 }), { status: 200 });
      }
      if (url.includes('mybusinessbusinessinformation.googleapis.com/v1/accounts/999/locations')) {
        return new Response(
          JSON.stringify({
            locations: [
              { name: 'locations/111', title: 'Future Vision Vesu' },
              { name: 'locations/222', title: 'Future Vision Citylight' },
            ],
          }),
          { status: 200 },
        );
      }
      if (url === 'https://mybusiness.googleapis.com/v4/accounts/999/locations/111/localPosts') {
        return new Response(JSON.stringify({ name: 'accounts/999/locations/111/localPosts/lp-1' }), { status: 200 });
      }
      if (url === 'https://mybusiness.googleapis.com/v4/accounts/999/locations/222/localPosts') {
        return new Response(JSON.stringify({ name: 'accounts/999/locations/222/localPosts/lp-2' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    const adapter = createLivePublishAdapter({
      fetch: gbpFetch,
      signMediaUrl: async (u) => u,
    });
    const out = await adapter.publish(
      fv,
      {
        ...SEED_POSTS[0],
        id: 'post-gbp-1',
        brandId: fv.id,
        format: 'feed',
        platforms: ['google_business'],
        mediaUrls: ['https://cdn.test/fv-pilot.png'],
      },
      'google_business',
      {
        accessToken: 'GBP_EXPIRED_TOKEN',
        accountId: 'accounts/999',
        refreshToken: 'GBP_REFRESH_TOKEN',
        clientId: 'client-id',
        clientSecret: 'client-secret',
        expiresAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-09T00:00:00Z',
      },
      async (patch) => {
        refreshedPatches.push(patch);
      },
    );

    expect(out.postId).toBe('accounts/999/locations/111/localPosts/lp-1,accounts/999/locations/222/localPosts/lp-2');
    expect(refreshedPatches).toHaveLength(1);
    expect(refreshedPatches[0].accessToken).toBe('GBP_FRESH_TOKEN');
    const postCalls = gbpRequests.filter((r) => r.url.endsWith('/localPosts'));
    expect(postCalls).toHaveLength(2);
    expect(postCalls[0].auth).toBe('Bearer GBP_FRESH_TOKEN');
    expect(postCalls[0].body?.media).toEqual([{ mediaFormat: 'PHOTO', sourceUrl: 'https://cdn.test/fv-pilot.png' }]);

    // 404 fallback resolves a Location ID pasted as accounts/{locId} via mybusinessaccountmanagement/v1/accounts
    const fallbackFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('v1/accounts/555/locations')) {
        return new Response(JSON.stringify({ error: { message: 'Requested entity was not found.' } }), { status: 404 });
      }
      if (url.includes('mybusinessaccountmanagement.googleapis.com/v1/accounts')) {
        return new Response(JSON.stringify({ accounts: [{ name: 'accounts/999', accountName: 'Future Vision' }] }), { status: 200 });
      }
      if (url.includes('v1/accounts/999/locations')) {
        return new Response(JSON.stringify({ locations: [{ name: 'locations/555', title: 'Vesu' }] }), { status: 200 });
      }
      if (url === 'https://mybusiness.googleapis.com/v4/accounts/999/locations/555/localPosts') {
        return new Response(JSON.stringify({ name: 'accounts/999/locations/555/localPosts/lp-555' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;
    const fallbackAdapter = createLivePublishAdapter({ fetch: fallbackFetch, signMediaUrl: async (u) => u });
    const resolvedOut = await fallbackAdapter.publish(
      fv,
      { ...SEED_POSTS[0], id: 'post-gbp-2', brandId: fv.id, format: 'feed', platforms: ['google_business'], mediaUrls: [] },
      'google_business',
      { accessToken: 'GBP_VALID_TOKEN', accountId: 'accounts/555', updatedAt: '2026-12-17T00:00:00Z' },
    );
    expect(resolvedOut.postId).toBe('accounts/999/locations/555/localPosts/lp-555');
  });

  it('captures Instagram permalink best-effort and persists postUrl through processDuePosts', async () => {
    const adapter = createLivePublishAdapter({
      signMediaUrl: async (u) => u,
      sleep: async () => {},
      fetch: (async (url: string) => {
        if (url.includes('/media?')) {
          return new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 });
        }
        if (url.endsWith('/media')) {
          return new Response(JSON.stringify({ id: 'cont-1' }), { status: 200 });
        }
        if (url.endsWith('/media_publish')) {
          return new Response(JSON.stringify({ id: 'ig-live-42' }), { status: 200 });
        }
        if (url.includes('fields=permalink')) {
          return new Response(JSON.stringify({ permalink: 'https://www.instagram.com/p/C_pilot/' }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: { message: 'unexpected' } }), { status: 400 });
      }) as typeof fetch,
    });

    const fv = { ...SEED_BRANDS.find((b) => b.id === 'futurevision')!, publishingPaused: false };
    const saved: Record<string, unknown> = {};
    const post = {
      ...SEED_POSTS[0],
      id: 'post-ig-permalink',
      brandId: 'futurevision',
      format: 'feed' as const,
      status: 'scheduled' as const,
      platforms: ['instagram'] as ('instagram')[],
      mediaUrls: ['https://cdn.test/pilot.png'],
      scheduledAt: '2026-12-09T11:30:00+05:30',
      results: {},
    };
    const out = await processDuePosts(
      [post],
      async () => fv,
      async () => ({ accessToken: 'EAA_TEST_IG_TOKEN', accountId: '17841407050569077', updatedAt: '' }),
      async (_id, patch) => Object.assign(saved, patch),
      adapter,
      '2026-12-09T11:30:00Z',
    );
    expect(out.posted).toBe(1);
    expect((saved.results as Record<string, { postUrl?: string }>).instagram.postUrl).toBe(
      'https://www.instagram.com/p/C_pilot/',
    );
  });

  it('normalizes bare Facebook Reel IDs, handles non-fatal reactions #10, and supports /video_insights fallback', async () => {
    const reelMetrics = await fetchFacebookPostInsights(
      '1787333226733799',
      { accessToken: 'EAA_TEST', accountId: '204147652941501', updatedAt: '' },
      (async (url: string) => {
        if (url.includes('204147652941501_1787333226733799/insights') && url.includes('metric=post_media_view&')) {
          return new Response(
            JSON.stringify({ data: [{ name: 'post_media_view', values: [{ value: 14 }] }] }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({ error: { message: '(#10) requires pages_read_user_content' } }),
          { status: 400 },
        );
      }) as typeof fetch,
      '2026-12-09T13:00:00Z',
    );
    expect(reelMetrics).toMatchObject({ views: 14, impressions: 14, reach: 14, likes: 0 });

    const videoInsightsMetrics = await fetchFacebookPostInsights(
      '99887766',
      { accessToken: 'EAA_TEST', accountId: '204147652941501', updatedAt: '' },
      (async (url: string) => {
        if (url.includes('99887766/video_insights')) {
          return new Response(
            JSON.stringify({
              data: [
                { name: 'total_video_views', values: [{ value: 42 }] },
                { name: 'total_video_impressions', values: [{ value: 55 }] },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 400 });
      }) as typeof fetch,
      '2026-12-09T13:00:00Z',
    );
    expect(videoInsightsMetrics).toMatchObject({ views: 42, impressions: 42, reach: 42 });
  });

  it('syncs Reports/Posts/Articles to Google Sheets, backs up images/Reels to Drive subfolders, and auto-generates posts & articles', async () => {
    expect(extractSpreadsheetId('https://docs.google.com/spreadsheets/d/1AbC_xYz987/edit#gid=0')).toBe('1AbC_xYz987');
    expect(extractDriveFolderId('https://drive.google.com/drive/folders/0B1FolderId_XYZ?usp=sharing')).toBe(
      '0B1FolderId_XYZ',
    );

    const shaurya = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;
    const snapshot = buildMonthlyReportSnapshot(shaurya, '2026-12', SEED_POSTS, SEED_ARTICLES, [], []);
    const putRanges: string[] = [];

    const sheetSummary = await syncAllBrandDataToSheets(
      shaurya,
      '1AbC_xYz987',
      {
        snapshots: [snapshot],
        posts: SEED_POSTS.filter((p) => p.brandId === 'shaurya-creation'),
        articles: SEED_ARTICLES.filter((a) => a.brandId === 'shaurya-creation'),
      },
      { accessToken: 'ya29.test-token', updatedAt: '2026-12-10T00:00:00Z' },
      {
        fetch: (async (url: string, init?: RequestInit) => {
          if (url.includes('fields=sheets.properties.title')) {
            return new Response(JSON.stringify({ sheets: [{ properties: { title: 'Reports' } }] }), { status: 200 });
          }
          if (url.includes(':batchUpdate')) {
            return new Response(JSON.stringify({ replies: [] }), { status: 200 });
          }
          if (url.includes(':clear')) {
            return new Response(JSON.stringify({}), { status: 200 });
          }
          if (init?.method === 'PUT') {
            putRanges.push(decodeURIComponent(url));
            return new Response(JSON.stringify({ updatedRows: 2 }), { status: 200 });
          }
          return new Response('{}', { status: 200 });
        }) as typeof fetch,
      },
    );
    expect(sheetSummary.syncedTabs).toEqual(['Reports', 'Posts & Reels', 'Articles']);
    expect(putRanges.some((u) => u.includes("'Reports'!A1"))).toBe(true);
    expect(putRanges.some((u) => u.includes("'Posts & Reels'!A1"))).toBe(true);
    expect(putRanges.some((u) => u.includes("'Articles'!A1"))).toBe(true);

    const createdFolders: string[] = [];
    const uploadedNames: string[] = [];
    const driveSummary = await backupPostsMediaToDrive(
      shaurya,
      [
        {
          ...SEED_POSTS[0],
          id: 'p-img-1',
          brandId: 'shaurya-creation',
          format: 'carousel',
          title: 'Silk Kurti Drop',
          mediaUrls: ['https://cdn.test/kurti.png'],
          driveFileId: undefined,
        },
        {
          ...SEED_POSTS[0],
          id: 'p-reel-1',
          brandId: 'shaurya-creation',
          format: 'reel',
          title: 'Sangeet Reel',
          mediaUrls: ['https://cdn.test/sangeet.mp4'],
          driveFileId: undefined,
        },
      ],
      '0B1FolderId_XYZ',
      { accessToken: 'ya29.test-token', updatedAt: '2026-12-10T00:00:00Z' },
      {
        fetch: (async (url: string, init?: RequestInit) => {
          if (url.includes('application%2Fvnd.google-apps.folder') && !init?.method) {
            return new Response(JSON.stringify({ files: [] }), { status: 200 });
          }
          if (url.startsWith('https://www.googleapis.com/drive/v3/files') && init?.method === 'POST') {
            const body = JSON.parse(String(init.body || '{}')) as { name?: string };
            createdFolders.push(body.name || '');
            return new Response(JSON.stringify({ id: `folder-${createdFolders.length}` }), { status: 200 });
          }
          if (url.startsWith('https://cdn.test/')) {
            return new Response(new Uint8Array([1, 2, 3, 4]), {
              status: 200,
              headers: { 'Content-Type': url.endsWith('.mp4') ? 'video/mp4' : 'image/png' },
            });
          }
          if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files') && init?.method === 'POST') {
            const meta = JSON.parse(String(init.body || '{}')) as { name?: string };
            uploadedNames.push(meta.name || '');
            return new Response('', {
              status: 200,
              headers: { Location: `https://upload.drive.test/session/${uploadedNames.length}` },
            });
          }
          if (url.startsWith('https://upload.drive.test/session/')) {
            const idx = url.split('/').pop();
            const id = `drive-file-${idx}`;
            return new Response(
              JSON.stringify({ id, webViewLink: `https://drive.google.com/file/d/${id}/view` }),
              { status: 200 },
            );
          }
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(driveSummary.uploadedCount).toBe(2);
    expect(createdFolders).toEqual(['Images', 'Clips & Reels']);
    expect(driveSummary.patches[0].driveWebViewLink).toContain('drive-file-1');

    // Fix 1 & Fix 5: briefs without publishable HTTPS URL create DesignRequest (waiting_for_pc), never media-less posts.
    // Fix 53: without AI text no article is saved (no template body), so the article is asked for separately below.
    const autoRes = await generateAutomatedCampaignContent({
      brand: shaurya,
      existingPosts: [],
      topicPrompt: 'Winter Chanderi Kurta Edit',
      postCount: 2,
      includeArticle: false,
      createdBy: 'u-admin',
      driveFiles: [
        {
          id: 'df-1',
          name: 'pastel-kurti-clip.mp4',
          mimeType: 'video/mp4',
          webViewLink: 'https://drive.google.com/file/d/df-1/view',
        },
      ],
    });
    expect(autoRes.engine).toBe('rulebook_briefs');
    expect(autoRes.posts).toHaveLength(0);
    expect(autoRes.designRequests).toHaveLength(2);
    expect(autoRes.designRequests[0].status).toBe('waiting_for_pc');
    expect(autoRes.designRequests[0].format).toBe('reel');
    expect(autoRes.designRequests[0].driveFileId).toBe('df-1');
    expect(autoRes.articles).toHaveLength(0);
    expect(autoRes.designRequests[0].captions?.instagramCaption || '').not.toMatch(/#BrandStudio|curated by/i);
    await expect(
      generateAutomatedCampaignContent({
        brand: shaurya,
        existingPosts: [],
        topicPrompt: 'Winter Chanderi Kurta Edit',
        postCount: 0,
        includeArticle: true,
        createdBy: 'u-admin',
      }),
    ).rejects.toThrow(/No AI article text/);
  });

  it('cross-posts articles to Hashnode, Dev.to, WordPress, Blogger, Tumblr, Legacy Medium & pings IndexNow', async () => {
    const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit')!;
    const article = {
      ...SEED_ARTICLES.find((a) => a.brandId === 'nerdit')!,
      canonicalUrl: 'https://nerdit.in/blog/python-roadmap-2026',
    };

    const calls: string[] = [];
    const mockFetch = (async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url === 'https://gql.hashnode.com') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { variables?: { input?: { originalArticleURL?: string } } };
        expect(parsed.variables?.input?.originalArticleURL).toBe('https://nerdit.in/blog/python-roadmap-2026');
        return new Response(
          JSON.stringify({ data: { publishPost: { post: { url: 'https://nerdit.hashnode.dev/python-roadmap-2026' } } } }),
          { status: 200 },
        );
      }
      if (url === 'https://dev.to/api/articles') {
        const parsed = JSON.parse(String(init?.body || '{}')) as { article?: { canonical_url?: string } };
        expect(parsed.article?.canonical_url).toBe('https://nerdit.in/blog/python-roadmap-2026');
        return new Response(JSON.stringify({ url: 'https://dev.to/nerdit/python-roadmap-2026' }), { status: 201 });
      }
      if (url.includes('public-api.wordpress.com/rest/v1.1/sites/')) {
        return new Response(JSON.stringify({ URL: 'https://futurevisioncomputers.wordpress.com/2026/12/10/python/' }), { status: 200 });
      }
      if (url.includes('googleapis.com/blogger/v3/blogs/')) {
        return new Response(JSON.stringify({ url: 'https://surateducation.blogspot.com/2026/12/python.html' }), { status: 200 });
      }
      if (url.includes('api.tumblr.com/v2/blog/')) {
        return new Response(JSON.stringify({ response: { id_string: '99887766' } }), { status: 201 });
      }
      if (url === 'https://api.medium.com/v1/me') {
        return new Response(JSON.stringify({ data: { id: 'm-user-1' } }), { status: 200 });
      }
      if (url === 'https://api.medium.com/v1/users/m-user-1/posts') {
        return new Response(JSON.stringify({ data: { url: 'https://medium.com/@nerdit/python-roadmap-abc' } }), { status: 201 });
      }
      if (url === 'https://api.indexnow.org/indexnow') {
        return new Response('', { status: 202 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const hn = await syndicateArticleToTarget(
      nerdit,
      article,
      'hashnode',
      { target: 'hashnode', enabled: true, apiKey: 'hn_secret_999', publicationId: 'pub-1', updatedAt: '2026-12-10T00:00:00Z' },
      { fetchImpl: mockFetch },
    );
    expect(hn.url).toBe('https://nerdit.hashnode.dev/python-roadmap-2026');

    const devto = await syndicateArticleToTarget(
      nerdit,
      article,
      'devto',
      { target: 'devto', enabled: true, apiKey: 'dev_key_1234', updatedAt: '2026-12-10T00:00:00Z' },
      { fetchImpl: mockFetch },
    );
    expect(devto.url).toBe('https://dev.to/nerdit/python-roadmap-2026');

    const wp = await syndicateArticleToTarget(
      nerdit,
      article,
      'wordpress',
      { target: 'wordpress', enabled: true, siteUrl: 'futurevisioncomputers.wordpress.com', accessToken: 'wp_tok_12', updatedAt: '2026-12-10T00:00:00Z' },
      { fetchImpl: mockFetch },
    );
    expect(wp.url).toContain('futurevisioncomputers.wordpress.com');

    const blogger = await syndicateArticleToTarget(
      nerdit,
      article,
      'blogger',
      { target: 'blogger', enabled: true, blogId: '12345678', updatedAt: '2026-12-10T00:00:00Z' },
      { googleWorkspaceSecret: { accessToken: 'ya29.workspace-token', updatedAt: '2026-12-10T00:00:00Z' }, fetchImpl: mockFetch },
    );
    expect(blogger.url).toContain('surateducation.blogspot.com');

    const tumblr = await syndicateArticleToTarget(
      nerdit,
      article,
      'tumblr',
      { target: 'tumblr', enabled: true, blogId: 'futurevisioncomputers-blog', accessToken: 'tb_tok_12', updatedAt: '2026-12-10T00:00:00Z' },
      { fetchImpl: mockFetch },
    );
    expect(tumblr.url).toBe('https://www.tumblr.com/futurevisioncomputers-blog/99887766');

    const medium = await syndicateArticleToTarget(
      nerdit,
      article,
      'medium',
      { target: 'medium', enabled: true, apiKey: 'med_legacy_99', updatedAt: '2026-12-10T00:00:00Z' },
      { fetchImpl: mockFetch },
    );
    expect(medium.url).toBe('https://medium.com/@nerdit/python-roadmap-abc');

    const masked = maskSyndicationSummary('hashnode', {
      target: 'hashnode',
      enabled: true,
      autoPostOnPublish: true,
      apiKey: 'hn_secret_999',
      publicationId: 'pub-1',
      updatedAt: '2026-12-10T00:00:00Z',
    });
    expect(masked.configured).toBe(true);
    expect(masked.lastFour).toBe('_999');
    expect(JSON.stringify(masked)).not.toContain('hn_secret');

    const ping = await pingIndexNow('https://nerdit.in/blog/python-roadmap-2026', 'abcd1234abcd1234', mockFetch);
    expect(ping.ok).toBe(true);
    expect(calls).toContain('https://api.indexnow.org/indexnow');

    // Option A: Blogger & Tumblr refresh_token + rotated refresh persistence + numeric WordPress site ID + OAuth URL/code exchange
    const oauthUrl = buildSyndicationOAuthUrl('tumblr', 'tb-client-1', 'state123');
    expect(oauthUrl).toContain('scope=basic+write+offline_access');
    expect(oauthUrl).toContain(encodeURIComponent(SYNDICATION_OAUTH_REDIRECT));

    const rotatedPatches: Record<string, unknown>[] = [];
    const oauthFetch = (async (url: string, init?: RequestInit) => {
      const bodyStr = String(init?.body || '');
      if (url === 'https://api.tumblr.com/v2/oauth2/token') {
        if (bodyStr.includes('grant_type=authorization_code')) {
          return new Response(JSON.stringify({ access_token: 'tb-acc-1', refresh_token: 'tb-ref-1' }), { status: 200 });
        }
        return new Response(JSON.stringify({ access_token: 'tb-acc-2', refresh_token: 'tb-ref-2-rotated' }), { status: 200 });
      }
      if (url === 'https://api.tumblr.com/v2/user/info') {
        return new Response(
          JSON.stringify({ response: { user: { blogs: [{ name: 'futurevisioncomputers-blog', primary: true }] } } }),
          { status: 200 },
        );
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'bg-fresh-acc' }), { status: 200 });
      }
      if (url.includes('googleapis.com/blogger/v3/blogs/5188680697034897135/posts/')) {
        return new Response(JSON.stringify({ url: 'https://surateducation.blogspot.com/2026/12/ai.html' }), { status: 200 });
      }
      if (url === 'https://public-api.wordpress.com/rest/v1.1/sites/28460504/posts/new') {
        return new Response(JSON.stringify({ URL: 'https://futurevisioncomputers.wordpress.com/2026/12/ai/' }), { status: 200 });
      }
      if (url.includes('api.tumblr.com/v2/blog/futurevisioncomputers-blog/posts')) {
        return new Response(JSON.stringify({ response: { id_string: '77665544' } }), { status: 201 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const exchanged = await exchangeSyndicationOAuthCode(
      'tumblr',
      { clientId: 'tb-client-1', clientSecret: 'tb-sec-1' },
      'auth-code-99',
      SYNDICATION_OAUTH_REDIRECT,
      oauthFetch,
    );
    expect(exchanged.blogId).toBe('futurevisioncomputers-blog');
    expect(exchanged.refreshToken).toBe('tb-ref-1');

    const tbRotated = await syndicateArticleToTarget(
      nerdit,
      article,
      'tumblr',
      {
        target: 'tumblr',
        enabled: true,
        clientId: 'tb-client-1',
        clientSecret: 'tb-sec-1',
        refreshToken: 'tb-ref-1',
        blogId: 'futurevisioncomputers-blog',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      {
        fetchImpl: oauthFetch,
        onTargetRefresh: async (patch) => {
          rotatedPatches.push(patch);
        },
      },
    );
    expect(tbRotated.url).toBe('https://www.tumblr.com/futurevisioncomputers-blog/77665544');
    expect(rotatedPatches[0]?.refreshToken).toBe('tb-ref-2-rotated');

    const bgRefresh = await syndicateArticleToTarget(
      nerdit,
      article,
      'blogger',
      {
        target: 'blogger',
        enabled: true,
        clientId: 'bg-cid',
        clientSecret: 'bg-sec',
        refreshToken: 'bg-ref-1',
        blogId: '5188680697034897135',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      { fetchImpl: oauthFetch },
    );
    expect(bgRefresh.url).toContain('surateducation.blogspot.com');

    const wpNumeric = await syndicateArticleToTarget(
      nerdit,
      article,
      'wordpress',
      {
        target: 'wordpress',
        enabled: true,
        accessToken: 'wp-tok-1',
        blogId: '28460504',
        siteUrl: 'http://futurevisioncomputers.wordpress.com',
        updatedAt: '2026-12-10T00:00:00Z',
      },
      { fetchImpl: oauthFetch },
    );
    expect(wpNumeric.url).toContain('futurevisioncomputers.wordpress.com');
  });

  it('matches Comment-to-DM rules, sends 1 private IG reply within 7d, logs Enquiry, and publishes Collabs/Trial/PDF/Bluesky', async () => {
    const fv = {
      ...SEED_BRANDS.find((b) => b.id === 'futurevision')!,
      commentAutomationRules: [
        {
          id: 'dm-1',
          keyword: 'PYTHON',
          replyDmText: 'Here is our full Python syllabus & batch timings: {{link}}',
          trackedLinkCode: 'fv-py-ig',
          active: true,
        },
      ],
    };
    const matched = matchCommentDmRule('Please send me PYTHON syllabus!', fv.commentAutomationRules);
    expect(matched?.id).toBe('dm-1');

    const sentPayloads: Array<{ recipient?: { comment_id?: string }; message?: { text?: string } }> = [];
    const loggedEnquiries: string[] = [];
    const failedLogs: string[] = [];
    const nowMs = Date.parse('2026-12-10T12:00:00Z');
    const dmOutcome = await processInstagramCommentAutomationsForBrand(
      fv,
      { accessToken: 'IGQWRP_TEST_TOKEN_123456', accountId: '17841400', accountLabel: '@futurevisioncomputers', updatedAt: '2026-12-10T00:00:00Z' },
      {
        getCommentState: async (id) =>
          id === 'c-dup'
            ? { status: 'sent', attempts: 1 }
            : id === 'c-exhausted'
              ? { status: 'failed', attempts: 3 }
              : null,
        recordProcessedAndEnquiry: async (_comment, _rule, _dmText, enquiry) => {
          loggedEnquiries.push(enquiry.id);
        },
        recordDmFailure: async (c) => {
          failedLogs.push(c.id);
        },
        nowMs,
        fetchImpl: (async (url: string, init?: RequestInit) => {
          if (url.includes('fields=username')) {
            return new Response(JSON.stringify({ username: 'futurevisioncomputers' }), { status: 200 });
          }
          if (url.includes('/media?')) {
            return new Response(
              JSON.stringify({
                data: [
                  {
                    id: 'm-1',
                    // Fix 22: post itself is >7 days old, but recent comments (<7d) must still receive DMs
                    timestamp: '2026-11-01T08:00:00Z',
                    comments: {
                      data: [
                        { id: 'c-self', text: 'Comment PYTHON for full syllabus', username: 'futurevisioncomputers', timestamp: '2026-12-10T09:00:00Z' },
                        { id: 'c-new', text: 'PYTHON details please', username: 'rahul_surat', timestamp: '2026-12-10T10:00:00Z' },
                        { id: 'c-dup', text: 'PYTHON', username: 'dup_user', timestamp: '2026-12-10T10:05:00Z' },
                        { id: 'c-exhausted', text: 'PYTHON', username: 'fail_user', timestamp: '2026-12-10T10:06:00Z' },
                        { id: 'c-old', text: 'PYTHON', username: 'old_user', timestamp: '2026-11-20T10:00:00Z' },
                      ],
                      paging: { cursors: { after: 'cur-2' } },
                    },
                  },
                ],
              }),
              { status: 200 },
            );
          }
          if (url.includes('/m-1/comments') && url.includes('after=cur-2')) {
            return new Response(
              JSON.stringify({
                data: [
                  { id: 'c-page2', text: 'PYTHON fee', username: 'page2_user', timestamp: '2026-12-10T10:15:00Z' },
                ],
              }),
              { status: 200 },
            );
          }
          if (url.includes('/messages')) {
            const parsed = JSON.parse(String(init?.body || '{}')) as { recipient?: { comment_id?: string }; message?: { text?: string } };
            if (parsed.recipient?.comment_id === 'c-page2') {
              return new Response(JSON.stringify({ error: { message: 'Missing permission' } }), { status: 403 });
            }
            sentPayloads.push(parsed);
            return new Response(JSON.stringify({ message_id: 'mid-1' }), { status: 200 });
          }
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(dmOutcome.sentDms).toBe(1);
    expect(dmOutcome.skippedSelf).toBe(1);
    expect(dmOutcome.skippedDuplicate).toBe(2); // c-dup + c-exhausted
    expect(dmOutcome.skippedExpired).toBe(1);
    expect(dmOutcome.errors).toHaveLength(1);
    expect(failedLogs).toEqual(['c-page2']);
    expect(sentPayloads[0]?.recipient?.comment_id).toBe('c-new');
    expect(sentPayloads[0]?.message?.text).toContain('https://fv-brand-studio.web.app/l/fv-py-ig');
    expect(loggedEnquiries).toEqual(['enq-igc-c-new']);

    // Verify Instagram Reels NEVER receive alt_text
    const igCalls: Array<{ url: string; body: string }> = [];
    const igMock = (async (url: string, init?: RequestInit) => {
      igCalls.push({ url, body: String(init?.body || '') });
      if (url.endsWith('/media')) return new Response(JSON.stringify({ id: 'cont-1' }), { status: 200 });
      if (url.includes('fields=status_code')) return new Response(JSON.stringify({ status_code: 'FINISHED' }), { status: 200 });
      if (url.endsWith('/media_publish')) return new Response(JSON.stringify({ id: 'ig-live-99' }), { status: 200 });
      if (url.includes('fields=permalink')) return new Response(JSON.stringify({ permalink: 'https://instagram.com/p/abc/' }), { status: 200 });
      if (url.endsWith('/comments')) return new Response(JSON.stringify({ id: 'cmt-1' }), { status: 200 });
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const igRes = await publishToInstagram(
      {
        ...SEED_POSTS[0],
        format: 'reel',
        mediaUrls: ['https://cdn.test/reel.mp4'],
        imageAltTexts: ['Should never be sent on Reels'],
        collaborators: ['@nerdit.in'],
        isTrialReel: true,
        firstComment: 'Full syllabus here: https://fv-brand-studio.web.app/l/fv-py-ig',
      },
      { accessToken: 'IGQWRP_TEST_TOKEN', accountId: '17841400', updatedAt: '2026-12-10T00:00:00Z' },
      { fetch: igMock, sleep: async () => {} },
    );
    expect(igRes.postId).toBe('ig-live-99');
    expect(igRes.firstCommentId).toBe('cmt-1');
    expect(igCalls[0].body).toContain('collaborators=');
    expect(igCalls[0].body).toContain('trial_params=');
    expect(igCalls[0].body).not.toContain('alt_text=');

    // Verify LinkedIn PDF Carousel + First Comment
    const liRes = await publishToLinkedIn(
      {
        ...SEED_POSTS[0],
        documentUrl: 'https://cdn.test/carousel.pdf',
        documentTitle: 'AI Career Deck',
        firstComment: 'Download deck & course details here.',
      },
      { accessToken: 'li-tok', accountId: 'urn:li:person:abc', updatedAt: '2026-12-10T00:00:00Z' },
      {
        fetch: (async (url: string) => {
          if (url === 'https://cdn.test/carousel.pdf') return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
          if (url.includes('/rest/documents?action=initializeUpload')) {
            return new Response(JSON.stringify({ value: { uploadUrl: 'https://li.upload/doc', document: 'urn:li:document:77' } }), { status: 200 });
          }
          if (url === 'https://li.upload/doc') return new Response('', { status: 201 });
          if (url === 'https://api.linkedin.com/rest/posts') {
            return new Response('', { status: 201, headers: { 'x-restli-id': 'urn:li:share:555' } });
          }
          if (url.includes('/comments')) return new Response(JSON.stringify({ id: 'li-cmt-1' }), { status: 201 });
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(liRes.postId).toBe('urn:li:share:555');

    // Verify Bluesky AT Protocol post with link facet
    const bskyRecords: Array<{ record?: { facets?: unknown[] } }> = [];
    const bskyRes = await publishToBluesky(
      {
        ...SEED_POSTS[0],
        mediaUrls: [],
        blueskyText: 'Read our new AI guide: https://nerdit.in/blog/ai',
      },
      { accessToken: 'app-pass-1234', accountId: 'nerdit.bsky.social', updatedAt: '2026-12-10T00:00:00Z' },
      {
        fetch: (async (url: string, init?: RequestInit) => {
          if (url.endsWith('createSession')) return new Response(JSON.stringify({ accessJwt: 'jwt-1', did: 'did:plc:abc' }), { status: 200 });
          if (url.endsWith('createRecord')) {
            bskyRecords.push(JSON.parse(String(init?.body || '{}')));
            return new Response(JSON.stringify({ uri: 'at://did:plc:abc/app.bsky.feed.post/3kpost1' }), { status: 200 });
          }
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(bskyRes.postUrl).toBe('https://bsky.app/profile/did%3Aplc%3Aabc/post/3kpost1');
    expect(bskyRecords[0]?.record?.facets?.length).toBe(1);
  });

  it('picks next unused daily article topic and builds a scheduled proposal in IST (+05:30) for nerdit', async () => {
    const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit')!;
    const topics = nerdit.dailyArticleTopics ?? [];
    expect(topics.length).toBeGreaterThanOrEqual(3);

    const existing = SEED_ARTICLES.filter((a) => a.brandId === 'nerdit');
    const topic = pickNextDailyArticleTopic(nerdit, existing);
    expect(topics).toContain(topic);

    // Fix 53: the cloud no longer writes the daily article; the PC writer's article gets the brand's next slot.
    expect(nextDailySlot(nerdit, '2026-12-10T04:00:00Z')).toBe('2026-12-10T04:30:00.000Z');

    // Daily scheduled Path A designRequest + SocialPost with media + Service Account zero-token IAMCredentials fallback
    const postOrReq = await buildDailyScheduledPost(nerdit, SEED_POSTS.filter((p) => p.brandId === 'nerdit'), {
      nowIso: '2026-12-10T03:00:00Z',
    });
    expect(postOrReq.designRequest?.brandId).toBe('nerdit');
    expect(postOrReq.designRequest?.status).toBe('waiting_for_pc');
    expect(postOrReq.designRequest?.scheduledAt).toBe('2026-12-10T04:00:00.000Z'); // 09:30 IST = 04:00 UTC

    const directPost = await buildDailyScheduledPost(nerdit, SEED_POSTS.filter((p) => p.brandId === 'nerdit'), {
      nowIso: '2026-12-10T03:00:00Z',
      mediaUrl: 'https://cdn.test/daily-card.png',
    });
    expect(directPost.post?.status).toBe('pending');
    expect(directPost.post?.mediaUrls).toEqual(['https://cdn.test/daily-card.png']);

    // Fix 17: Threads IMAGE waits ~30s and polls container status before threads_publish
    const thSleeps: number[] = [];
    let thPolls = 0;
    const thRes = await publishToThreads(
      { ...SEED_POSTS[0], mediaUrls: ['https://cdn.test/th.png'], threadsText: 'Threads test' },
      { accessToken: 'th-tok', accountId: '12345', updatedAt: '2026-12-10T00:00:00Z' },
      {
        sleep: async (ms) => {
          thSleeps.push(ms);
        },
        fetch: (async (url: string) => {
          if (url.endsWith('/threads')) return new Response(JSON.stringify({ id: 'th-c1' }), { status: 200 });
          if (url.includes('th-c1?fields=status')) {
            thPolls += 1;
            return new Response(JSON.stringify({ status: thPolls === 1 ? 'IN_PROGRESS' : 'FINISHED' }), { status: 200 });
          }
          if (url.endsWith('/threads_publish')) return new Response(JSON.stringify({ id: 'th-pub-1' }), { status: 200 });
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(thRes.postId).toBe('th-pub-1');
    expect(thSleeps[0]).toBe(30_000);
    expect(thPolls).toBe(2);

    // Fix 18 & 19: Top by rewards excludes reach=0, SEO keyword checked on line 1, festival guard warns >2d early, Bluesky truncates safely
    const insSnap = aggregatePostInsights([
      { ...SEED_POSTS[0], id: 'p-noreach', brandId: 'nerdit', status: 'posted', results: { instagram: { status: 'posted', postId: 'p0', at: '2026-12-01', insights: { reach: 0, saves: 99, shares: 99 } } } },
      { ...SEED_POSTS[0], id: 'p-reach', brandId: 'nerdit', status: 'posted', results: { instagram: { status: 'posted', postId: 'p1', at: '2026-12-02', insights: { reach: 1000, saves: 10, shares: 5 } } } },
    ], 'Asia/Kolkata');
    expect(insSnap.topPostsByRewards.map((p) => p.postId)).toEqual(['p-reach']);

    const seoAndFestEval = evaluateSocialPostRules(
      {
        brandId: 'nerdit',
        title: 'Happy New Year 2027',
        format: 'reel',
        platforms: ['instagram'],
        isFestivalSlot: true,
        scheduledAt: '2026-12-12T06:42:00Z',
        searchKeyword: 'python surat',
        instagramCaption: 'Join our coding batch!\nLearn python surat here.',
      },
      nerdit,
      [],
      [{ id: 'ny', brandId: 'nerdit', name: 'New Year 2027', date: '2027-01-01', category: 'festival', extraSlots: 1 }],
    );
    expect(seoAndFestEval.softWarnings.some((w) => w.includes('first line'))).toBe(true);
    expect(seoAndFestEval.softWarnings.some((w) => w.includes('more than 2 days'))).toBe(true);
    expect(truncateBlueskyText('Check this out https://nerdit.in/very-long-path-that-should-not-split-in-half', 25)).toBe('Check this out');

    const permTest = await testInstagramCommentPermissions(
      { accessToken: 'ig-tok', accountId: '123', updatedAt: '2026-12-10T00:00:00Z' },
      (async (url: string) => {
        if (url.includes('fields=id,username')) return new Response(JSON.stringify({ id: '123', username: 'nerdit.in' }), { status: 200 });
        if (url.includes('/conversations')) return new Response(JSON.stringify({ data: [] }), { status: 403 });
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }) as typeof fetch,
    );
    expect(permTest.ok).toBe(false);
    expect(permTest.message).toContain('instagram_manage_messages');

    const saToken = await resolveGoogleWorkspaceAccessToken(
      { authMode: 'service_account', updatedAt: '2026-12-10T00:00:00Z' },
      {
        allowServiceAccountFallback: true,
        fetch: (async (url: string) => {
          if (url.includes('/service-accounts/default/token')) return new Response(JSON.stringify({ access_token: 'meta-tok' }), { status: 200 });
          if (url.includes('/service-accounts/default/email')) return new Response('bot@fv-brand-studio.iam.gserviceaccount.com', { status: 200 });
          if (url.includes('iamcredentials.googleapis.com')) return new Response(JSON.stringify({ accessToken: 'sheets-sa-tok' }), { status: 200 });
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(saToken).toBe('sheets-sa-tok');
  });

  it('falls back across NVIDIA NIM models, publishes/updates Telegraph & GitHub Gist, resumes Pinterest video, and dispatches domain newsletters', async () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit')!;

    // 1. NVIDIA NIM multi-model fallback + <think> stripping
    let nvAttempts = 0;
    const nvRes = await callNvidiaWithFallback(
      'nvapi-test-key',
      [{ role: 'user', content: 'Draft JSON' }],
      {
        fetch: (async () => {
          nvAttempts += 1;
          if (nvAttempts === 1) return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), { status: 429 });
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '<think>reasoning trace</think>\n```json\n{"title":"OK"}\n```' } }],
            }),
            { status: 200 },
          );
        }) as typeof fetch,
      },
    );
    expect(nvRes.ok).toBe(true);
    expect(nvAttempts).toBe(2);

    const jsonFallback = await generateStructuredJsonWithCloudFallback<{ title: string }>('Give JSON', {
      nvidiaApiKey: 'nvapi-test-key',
      fetch: (async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: '<think>plan</think>{"title":"NVIDIA Fallback Title"}' } }] }),
          { status: 200 },
        )) as typeof fetch,
    });
    expect(jsonFallback?.engine).toBe('nvidia_cloud');
    expect(jsonFallback?.data.title).toBe('NVIDIA Fallback Title');

    // 2. Telegraph createAccount + createPage + editPage update
    const tphCalls: string[] = [];
    const tphFetch = (async (url: string, init?: RequestInit) => {
      tphCalls.push(`${url}:${String(init?.body || '')}`);
      if (url.endsWith('/createAccount')) {
        return new Response(JSON.stringify({ ok: true, result: { access_token: 'tph-auto-tok' } }), { status: 200 });
      }
      if (url.endsWith('/createPage')) {
        return new Response(
          JSON.stringify({ ok: true, result: { path: 'Python-Roadmap-12', url: 'https://telegra.ph/Python-Roadmap-12' } }),
          { status: 200 },
        );
      }
      if (url.endsWith('/editPage')) {
        return new Response(
          JSON.stringify({ ok: true, result: { path: 'Python-Roadmap-12', url: 'https://telegra.ph/Python-Roadmap-12' } }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const art = { ...SEED_ARTICLES[0], coverImageUrl: 'https://cdn.nerdit.in/c.png' };
    const tphCreate = await syndicateArticleToTarget(nerdit, art, 'telegraph', undefined, { fetchImpl: tphFetch });
    expect(tphCreate.ok).toBe(true);
    expect(tphCreate.url).toBe('https://telegra.ph/Python-Roadmap-12');
    expect(tphCreate.externalId).toBe('Python-Roadmap-12');
    expect(tphCreate.secretPatch?.accessToken).toBe('tph-auto-tok');

    const tphUpdate = await syndicateArticleToTarget(
      nerdit,
      { ...art, syndicationMeta: { telegraph: { externalId: 'Python-Roadmap-12' } } },
      'telegraph',
      { target: 'telegraph', enabled: true, accessToken: 'tph-auto-tok', updatedAt: '2026-12-11T00:00:00Z' },
      { fetchImpl: tphFetch },
    );
    expect(tphUpdate.message).toContain('Updated copy');
    expect(tphCalls.some((c) => c.includes('/editPage'))).toBe(true);

    // 3. GitHub Gist create + PATCH update
    const gistRes = await syndicateArticleToTarget(
      nerdit,
      { ...art, syndicationMeta: { gist: { externalId: 'gist-abc' } } },
      'gist',
      undefined,
      {
        githubToken: 'ghp_test',
        fetchImpl: (async (url: string, init?: RequestInit) => {
          expect(url).toBe('https://api.github.com/gists/gist-abc');
          expect(init?.method).toBe('PATCH');
          return new Response(JSON.stringify({ id: 'gist-abc', html_url: 'https://gist.github.com/gist-abc' }), { status: 200 });
        }) as typeof fetch,
      },
    );
    expect(gistRes.ok).toBe(true);
    expect(gistRes.url).toBe('https://gist.github.com/gist-abc');

    // 4. Publish-time UTM tagging, Pinterest video pending resume & YouTube syntheticMedia
    expect(buildPublishUtmUrl('https://futurevisioncomputers.com/python', fv, SEED_POSTS[0], 'pinterest')).toContain(
      'utm_source=pinterest',
    );
    expect(buildPublishUtmUrl('https://fv-brand-studio.web.app/l/fv-py', fv, SEED_POSTS[0], 'pinterest')).toBe(
      'https://fv-brand-studio.web.app/l/fv-py',
    );

    await expect(
      publishToPinterest(
        fv,
        { ...SEED_POSTS[0], format: 'reel', mediaUrls: ['https://cdn.test/r.mp4'] },
        { accessToken: 'pin-tok', boardId: 'board-1', mode: 'standard', updatedAt: '2026-12-11' },
        {
          sleep: async () => {},
          fetch: (async (url: string, init?: RequestInit) => {
            if (url === 'https://cdn.test/r.mp4') return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
            if (url.endsWith('/media') && init?.method === 'POST') {
              return new Response(JSON.stringify({ media_id: 'm-99', upload_url: 'https://up.pin.test' }), { status: 200 });
            }
            if (url === 'https://up.pin.test') return new Response(null, { status: 204 });
            if (url.includes('/media/m-99')) return new Response(JSON.stringify({ status: 'processing' }), { status: 200 });
            return new Response('{}', { status: 404 });
          }) as typeof fetch,
        },
      ),
    ).rejects.toBeInstanceOf(PinVideoPendingError);

    let uploadedOnResume = false;
    const resumedPin = await publishToPinterest(
      fv,
      {
        ...SEED_POSTS[0],
        format: 'reel',
        mediaUrls: ['https://cdn.test/r.mp4'],
        results: { pinterest: { status: 'failed', at: '2026-12-11', error: 'Pinterest video (m-99) is still processing.' } },
      },
      { accessToken: 'pin-tok', boardId: 'board-1', mode: 'standard', updatedAt: '2026-12-11' },
      {
        sleep: async () => {},
        fetch: (async (url: string, init?: RequestInit) => {
          if (url === 'https://up.pin.test') uploadedOnResume = true;
          if (url.includes('/media/m-99')) return new Response(JSON.stringify({ status: 'succeeded' }), { status: 200 });
          if (url.endsWith('/pins') && init?.method === 'POST') {
            return new Response(JSON.stringify({ id: 'pin-555' }), { status: 200 });
          }
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(uploadedOnResume).toBe(false);
    expect(resumedPin.postId).toBe('pin-555');

    let ytMeta: Record<string, unknown> = {};
    const ytRes = await publishToYouTube(
      { ...SEED_POSTS[0], format: 'reel', youtubeSyntheticMedia: true, youtubeSpokenLanguage: 'hi', mediaUrls: ['https://cdn.test/y.mp4'] },
      { accessToken: 'yt-tok', updatedAt: '2026-12-11' },
      {
        fetch: (async (url: string, init?: RequestInit) => {
          if (url === 'https://cdn.test/y.mp4') return new Response(new Uint8Array([1, 2]), { status: 200 });
          if (url.includes('uploadType=resumable')) {
            ytMeta = JSON.parse(String(init?.body || '{}'));
            return new Response('', { status: 200, headers: { location: 'https://yt.up.test/session' } });
          }
          if (url === 'https://yt.up.test/session') return new Response(JSON.stringify({ id: 'yt-vid-9' }), { status: 200 });
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(ytRes.postId).toBe('yt-vid-9');
    expect((ytMeta.status as { containsSyntheticMedia?: boolean }).containsSyntheticMedia).toBe(true);
    expect((ytMeta.snippet as { defaultAudioLanguage?: string }).defaultAudioLanguage).toBe('hi');

    // 5. Newsletter dispatch (active-only, List-Unsubscribe + footer) & Monday weekly scheduler check
    const sentPayloads: { to: string[]; subject: string; html: string; headers?: Record<string, string> }[] = [];
    const nlOut = await dispatchNewsletterToSubscribers(
      fv,
      {
        id: 'camp-1',
        brandId: fv.id,
        subject: 'New Batch Open',
        htmlBody: '<p>Join now!</p>',
        status: 'sending',
        recipientCount: 2,
        sentCount: 0,
        failedCount: 0,
        createdBy: 'u-admin',
        createdAt: '2026-12-11T00:00:00Z',
      },
      [
        {
          id: 's1',
          brandId: fv.id,
          email: 'a@example.com',
          tags: ['students'],
          source: 'manual',
          status: 'subscribed',
          unsubscribeToken: 'tok1',
          subscribedAt: '2026-12-01T00:00:00Z',
        },
        {
          id: 's2',
          brandId: fv.id,
          email: 'b@example.com',
          tags: ['students'],
          source: 'manual',
          status: 'unsubscribed',
          unsubscribeToken: 'tok2',
          subscribedAt: '2026-12-01T00:00:00Z',
        },
      ],
      { mode: 'resend', apiKey: 're_test', fromEmail: 'info@futurevisioncomputers.com', updatedAt: '2026-12-11T00:00:00Z' },
      'https://asia-south1-fv-brand-studio.cloudfunctions.net/unsubscribeMail',
      (async (_url: string, init?: RequestInit) => {
        sentPayloads.push(JSON.parse(String(init?.body || '{}')));
        return new Response(JSON.stringify({ id: 'em-1' }), { status: 200 });
      }) as typeof fetch,
      { quota: null },
    );
    expect(nlOut.sentCount).toBe(1);
    expect(sentPayloads[0].to).toEqual(['a@example.com']);
    expect(sentPayloads[0].headers?.['List-Unsubscribe']).toContain('token=tok1');
    expect(sentPayloads[0].html).toContain('Unsubscribe in 1 click');

    // Monday 2026-12-14 09:15 IST === 03:45 UTC
    const mondayPlan = evaluatePeriodicSchedulerTasks(undefined, new Date('2026-12-14T03:45:00Z'));
    expect(mondayPlan.runWeeklyDigest).toBe(true);
    const webhookRes = await sendConfiguredEmail(
      { to: ['owner@futurevisioncomputers.com'], subject: 'Test', html: '<p>OK</p>' },
      { mode: 'webhook', endpointUrl: 'https://hook.test/mail', updatedAt: '2026-12-11T00:00:00Z' },
      (async () => new Response('ok', { status: 200 })) as typeof fetch,
      { quota: null },
    );
    expect(webhookRes.status).toBe('sent');
  });

  it('scans live site conversion tags (Pixel/GTM/GA4) safely and syncs Meta Ads + Google Ads + GA4 ROAS with waste cuts', async () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    expect(() => assertSafePublicWebsiteUrl('http://127.0.0.1:8080')).toThrow(/Private or internal/i);
    expect(() => assertSafePublicWebsiteUrl('http://169.254.169.254/latest/meta-data')).toThrow(/Private or internal/i);
    expect(isPrivateOrReservedIp('10.20.1.5')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
    expect(GOOGLE_ADS_API_VERSION).toBe('v26');
    expect(normalizeGtmContainerPath('/accounts/123/containers/456')).toBe('accounts/123/containers/456');
    expect(() => normalizeGtmContainerPath('accounts/1/containers/2?next=evil')).toThrow(/Invalid GTM Container API Path/i);
    expect(() => normalizeGtmContainerPath('accounts/1/containers/2/../other')).toThrow(/Invalid GTM Container API Path/i);

    const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
    await expect(
      runLiveConversionTrackingAudit(
        { id: fv.id, website: 'https://internal.rebind.example', paidAnalytics: undefined },
        {
          lookup: async () => [{ address: '10.0.0.12', family: 4 }],
          fetch: (async () => new Response('<html></html>', { status: 200 })) as typeof fetch,
        },
      ),
    ).rejects.toThrow(/private\/internal IP/i);

    await expect(
      runLiveConversionTrackingAudit(
        { id: fv.id, website: 'https://redirect.example', paidAnalytics: undefined },
        {
          lookup: publicLookup,
          fetch: (async () =>
            new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } })) as typeof fetch,
        },
      ),
    ).rejects.toThrow(/Private or internal/i);

    const audit = await runLiveConversionTrackingAudit(
      {
        id: fv.id,
        website: 'https://futurevisioncomputers.com',
        paidAnalytics: { ga4PropertyId: '412345678', gtmContainerPath: 'accounts/1/containers/2' },
      },
      {
        lookup: publicLookup,
        secret: {
          ga4PropertyId: '412345678',
          gtmContainerPath: 'accounts/1/containers/2',
          googleAccessToken: 'g-tok',
          updatedAt: '2026-12-11',
        },
        fetch: (async (url: string) => {
          if (url.startsWith('https://futurevisioncomputers.com')) {
            return new Response(
              `<html><head><link rel="canonical" href="https://futurevisioncomputers.com"/><script>GTM-FV9988</script><script>fbq('init','778899001122')</script></head><body><a href="https://wa.me/919825771678">WA</a></body></html>`,
              { status: 200 },
            );
          }
          if (url.includes('/keyEvents')) return new Response(JSON.stringify({ keyEvents: [{ name: 'lead' }] }), { status: 200 });
          if (url.includes('/versions:live')) return new Response(JSON.stringify({ tag: [{ name: 'Pixel' }, { name: 'GA4' }] }), { status: 200 });
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(audit.grade).toBe('A');
    expect(audit.detected.gtmIds).toEqual(['GTM-FV9988']);
    expect(audit.detected.metaPixelIds).toEqual(['778899001122']);

    const deniedAudit = await runLiveConversionTrackingAudit(
      {
        id: fv.id,
        website: 'https://futurevisioncomputers.com',
        paidAnalytics: { ga4PropertyId: '412345678', gtmContainerPath: 'accounts/1/containers/2' },
      },
      {
        lookup: publicLookup,
        secret: { ga4PropertyId: '412345678', gtmContainerPath: 'accounts/1/containers/2', googleAccessToken: 'g-tok', updatedAt: '2026-12-11' },
        fetch: (async (url: string) => {
          if (url.startsWith('https://futurevisioncomputers.com')) {
            return new Response(`<html><body><h1>Hi</h1></body></html>`, { status: 200 });
          }
          if (url.includes('/keyEvents') || url.includes('/versions:live')) {
            return new Response(JSON.stringify({ error: { message: 'Forbidden' } }), { status: 403 });
          }
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(deniedAudit.checks.find((c) => c.id === 'ga4_key_events')?.detectedValue).toBe('permission_missing');
    expect(deniedAudit.checks.find((c) => c.id === 'gtm_live_tags')?.detectedValue).toBe('permission_missing');

    let calledGoogleAdsUrl = '';
    const snap = await syncBrandPaidAnalytics(
      { id: fv.id, paidAnalytics: { currency: 'INR', wasteMinSpend: 500 } },
      {
        metaAdAccountId: 'act_999',
        metaAccessToken: 'meta-ads-tok',
        googleAdsCustomerId: '123-456-7890',
        googleAdsDeveloperToken: 'dev-tok',
        ga4PropertyId: '412345678',
        googleAccessToken: 'g-tok',
        updatedAt: '2026-12-11',
      },
      [],
      {
        periodDays: 30,
        fetch: (async (url: string) => {
          if (url.includes('/act_999/insights')) {
            return new Response(
              JSON.stringify({
                data: [
                  {
                    campaign_id: 'mc-1',
                    campaign_name: 'FV Python Cohort',
                    spend: '4000',
                    impressions: '20000',
                    clicks: '400',
                    actions: [{ action_type: 'lead', value: '10' }],
                    action_values: [{ action_type: 'lead', value: '15000' }],
                  },
                  {
                    campaign_id: 'mc-zero',
                    campaign_name: 'Meta Cold Video Zero Conv',
                    spend: '1200',
                    impressions: '12000',
                    clicks: '90',
                  },
                ],
              }),
              { status: 200 },
            );
          }
          if (url.includes('googleAds:search')) {
            calledGoogleAdsUrl = url;
            return new Response(
              JSON.stringify({
                results: [
                  {
                    campaign: { id: 'gc-1', name: 'Search Python Surat' },
                    metrics: { costMicros: '2500000000', impressions: 8000, clicks: 200, conversions: 5, conversionsValue: 10000 },
                  },
                ],
              }),
              { status: 200 },
            );
          }
          if (url.includes('analyticsdata.googleapis.com')) {
            return new Response(JSON.stringify({ rows: [{ metricValues: [{ value: '3200' }, { value: '48' }] }] }), { status: 200 });
          }
          return new Response('{}', { status: 404 });
        }) as typeof fetch,
      },
    );
    expect(calledGoogleAdsUrl).toContain('/v26/customers/');
    expect(snap.channels.length).toBe(2);
    expect(snap.blended.totalSpend).toBe(7700);
    expect(snap.blended.totalConversions).toBe(15);
    expect(snap.blended.blendedRoas).toBe(3.25);
    expect(snap.blended.totalSessions).toBe(3200);
    expect(snap.wasteSuggestions[0].name).toBe('Meta Cold Video Zero Conv');

    const newsletterHtml = buildBrandedNewsletterHtml(
      fv,
      { subject: 'Promo', preheader: 'Preview', htmlBody: '<p>Enroll today</p>' },
      'https://fv-brand-studio.web.app/unsub?t=1',
      '<p>Signature<script>alert(1)</script></p>',
    );
    expect(newsletterHtml).toContain('<p>Signature</p>');
    expect(newsletterHtml).not.toContain('<script>');

    const posterUser = SEED_USERS.find((u) => u.globalRole === null && Object.values(u.brandRoles).includes('poster'));
    if (posterUser) {
      const posterBrandId = Object.keys(posterUser.brandRoles).find((k) => posterUser.brandRoles[k] === 'poster')!;
      expect(canPerformAction(posterUser, posterBrandId, 'view_paid_analytics')).toBe(false);
    }

    const reminderHtml = renderApprovalReminderEmailHtml(fv, {
      unapprovedArticles: [{ title: 'Python Career Roadmap', scheduledPublishAt: '2026-12-11T10:00:00+05:30', hasCover: false }],
      unapprovedPosts: [{ title: 'Agentic AI Reel', format: 'reel', scheduledAt: '2026-12-11T11:30:00+05:30' }],
    });
    expect(reminderHtml).toContain('Approval Needed');
    expect(reminderHtml).toContain('Python Career Roadmap');
    expect(reminderHtml).toContain('16:9 cover pending');

    const siteReportHtml = renderArticleCrossPostReportEmailHtml(
      fv,
      { title: 'FastAPI Guide', canonicalUrl: 'https://nerdit.in/blog/fastapi', targetKeyword: 'FastAPI' },
      [
        { target: 'website', label: 'NERDIT Website', status: 'website', url: 'https://nerdit.in/blog/fastapi' },
        { target: 'devto', label: 'Dev.to', status: 'posted', url: 'https://dev.to/nerdit/fastapi', views: 210, likes: 18, comments: 4 },
        { target: 'medium', label: 'Medium', status: 'pending_local_chrome', message: 'Pending Local Poster' },
      ],
    );
    expect(siteReportHtml).toContain('210 views');
    expect(siteReportHtml).toContain('18 likes');

    const devtoStats = await fetchArticleSyndicationStats(
      { syndicationLinks: { devto: 'https://dev.to/nerdit/fastapi' }, syndicationMeta: { devto: { externalId: '991' } } },
      'devto',
      { devto: { target: 'devto', enabled: true, apiKey: 'dev_key', updatedAt: '2026-12-11T00:00:00Z' } },
      (async () =>
        new Response(JSON.stringify({ page_views_count: 340, public_reactions_count: 25, comments_count: 6 }), {
          status: 200,
        })) as typeof fetch,
    );
    expect(devtoStats).toMatchObject({ views: 340, likes: 25, comments: 6 });

    const nerditBrand = SEED_BRANDS.find((b) => b.id === 'nerdit')!;
    const newsItem = await fetchLiveIndustryNewsHeadline(
      nerditBrand,
      [],
      (async () =>
        new Response(
          '<rss><channel>' +
            '<item><title>New Bollywood Movie Trailer Breaks Box Office - CinemaHub</title><link>https://example.com/movie</link></item>' +
            '<item><title>Election Rally Minister Announces Parliament Vote - NewsWire</title><link>https://example.com/politics</link></item>' +
            '<item><title>FraudArrest Betting Casino Scam Exposed - CrimeAlert</title><link>https://example.com/crime</link></item>' +
            '<item><title>Anthropic Launches New Claude Model for Python AI API Developers - TechDaily</title><link>https://example.com/news/claude-python</link></item>' +
            '</channel></rss>',
          { status: 200 },
        )) as typeof fetch,
    );
    expect(isSafeDomainNewsHeadline(nerditBrand, 'New Bollywood Movie Box Office Hit')).toBe(false);
    expect(isSafeDomainNewsHeadline(nerditBrand, 'Election Minister Announces Parliament Vote')).toBe(false);
    expect(isSafeDomainNewsHeadline(nerditBrand, 'OpenAI Launches GPT Coding Model v2 for Python')).toBe(true);
    expect(newsItem?.title).toContain('Anthropic Launches New Claude Model');
    expect(newsItem?.link).toBe('https://example.com/news/claude-python');
    expect(newsItem?.matchedCourse?.url).toContain('https://nerdit.in/course/');
  });
});
