import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  SEED_BRANDS,
  SEED_POSTS,
  SEED_USERS,
  canPerformAction,
} from '@brand-studio/shared';
import {
  computePostStatus,
  markManualPostComplete,
  maskSecretSummary,
  platformsToPublish,
  preparePostApproval,
} from '../src/brandService';
import { unwiredPublishAdapter } from '../src/index';
import { createLivePublishAdapter, escapeLinkedInText, instagramApiBase } from '../src/livePublisher';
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
  it('blocks brand_manager from approving or marking manual posted, and blocks poster from approving', () => {
    const mixed = SEED_USERS.find((u) => u.uid === 'u-mixed')!;
    expect(canPerformAction(mixed, 'propose_draft', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'approve_schedule', 'akruti-sarees')).toBe(false);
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
    const reel = { ...SEED_POSTS.find((p) => p.brandId === 'akruti-sarees')!, status: 'pending' as const };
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

    expect(summary).toEqual({ processed: 1, posted: 0, partial: 0, failed: 1, skippedPaused: 0 });
    expect((saved[fvPost.id] as { status: string }).status).toBe('failed');
  });

  it('skips brands with publishingPaused=true without invoking live publisher', async () => {
    const publishSpy = vi.fn();
    const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit')!;
    const nerditPost = { ...SEED_POSTS[0], brandId: 'nerdit', status: 'scheduled' as const, scheduledPlatforms: ['linkedin'] as ('linkedin')[] };
    const summary = await processDuePosts(
      [nerditPost],
      async () => nerdit,
      async () => ({ accessToken: 'LI_TEST_TOKEN_123456', accountId: 'urn:li:organization:123', updatedAt: '2026-12-08T10:00:00Z' }),
      async () => {},
      { publish: publishSpy },
    );
    expect(nerdit.publishingPaused).toBe(true);
    expect(summary).toEqual({ processed: 1, posted: 0, partial: 0, failed: 0, skippedPaused: 1 });
    expect(publishSpy).not.toHaveBeenCalled();
  });

  it('routes livePublishAdapter across Meta Instagram/Facebook, LinkedIn (426 fallback), Pinterest & YouTube', async () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method || 'GET'} ${url}`);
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
      if (url.startsWith('https://api.pinterest.com/v5/boards')) {
        return new Response(JSON.stringify({ items: [{ id: 'board-1', name: fv.name }] }), { status: 200 });
      }
      if (url === 'https://api.pinterest.com/v5/pins') {
        return new Response(JSON.stringify({ id: 'pin-88' }), { status: 200 });
      }
      if (url.includes('youtube/v3/videos')) {
        return new Response('', { status: 200, headers: { location: 'https://upload.youtube.test/session' } });
      }
      if (url === 'https://upload.youtube.test/session') {
        return new Response(JSON.stringify({ id: 'yt-short-42' }), { status: 200 });
      }
      if (url.startsWith('https://cdn.test/')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    const adapter = createLivePublishAdapter({ fetch: mockFetch, sleep: async () => {} });
    expect(instagramApiBase('IG123')).toContain('graph.instagram.com');
    expect(instagramApiBase('EAA123')).toContain('graph.facebook.com');
    expect(escapeLinkedInText('Learn #Python (2026)')).toBe('Learn {hashtag|\\#|Python} \\(2026\\)');

    const imgPost = { ...SEED_POSTS[0], format: 'feed' as const, mediaUrls: ['https://cdn.test/card.jpg'] };
    const vidPost = { ...SEED_POSTS[0], format: 'reel' as const, mediaUrls: ['https://cdn.test/reel.mp4'] };

    expect(await adapter.publish(fv, imgPost, 'instagram', { accessToken: 'IGQ_TEST_1234', accountId: '1784', updatedAt: '' })).toEqual({ postId: 'ig-pub-99' });
    expect(await adapter.publish(fv, imgPost, 'facebook', { accessToken: 'EAA_TEST_1234', accountId: '9988', updatedAt: '' })).toEqual({ postId: 'fb-post-77' });
    expect(await adapter.publish(fv, imgPost, 'linkedin', { accessToken: 'LI_TEST_1234', accountId: '12345', updatedAt: '' })).toEqual({ postId: 'urn:li:share:555' });
    expect(await adapter.publish(fv, imgPost, 'pinterest', { accessToken: 'PINA_TEST_1234', accountId: 'pin-user', mode: 'standard', updatedAt: '' })).toEqual({ postId: 'pin-88' });
    expect(await adapter.publish(fv, vidPost, 'youtube', { accessToken: 'YT_TEST_1234', accountId: 'UC123', updatedAt: '' })).toEqual({ postId: 'yt-short-42' });
    expect(calls.some((c) => c.includes('api.pinterest.com/v5/pins'))).toBe(true);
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
});
