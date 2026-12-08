import { describe, expect, it } from 'vitest';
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
import { processDuePosts } from '../src/scheduler';

describe('Backend Role Enforcement & Approval Routing', () => {
  it('blocks brand_manager from approving or marking manual posted, and blocks poster from approving', () => {
    const mixed = SEED_USERS.find((u) => u.uid === 'u-mixed')!; // brand_manager on akruti, poster on shaurya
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
    // 2026-12-13 is Sunday (closed for FV)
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

    expect(summary).toEqual({ processed: 1, posted: 0, partial: 0, failed: 1 });
    expect((saved[fvPost.id] as { status: string }).status).toBe('failed');
  });
});


describe('Phase 2 Backend Handlers (Tracked Links, Enquiries, Shopify)', () => {
  it('resolves WhatsApp click-to-chat redirects and logs keyword-matched enquiries', async () => {
    const { prepareEnquiryDoc, prepareShopifyArrivalPost, resolveTrackedRedirect } = await import('../src/phase2');
    const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;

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

    const enq = prepareEnquiryDoc(akruti, {
      source: 'link_in_bio',
      customerName: 'Meera',
      contact: '+91 99999 11111',
      message: 'Need wholesale price for bridal silk',
    });
    expect(enq.ok).toBe(true);
    if (enq.ok) {
      expect(enq.highIntentAlert).toBe(true);
      expect(enq.enquiry.matchedKeywords).toContain('wholesale');
    }

    const arrival = prepareShopifyArrivalPost(
      { id: 'sp-1', title: 'Gold Zari Saree', handle: 'gold-zari', priceInr: '5,500', inStock: true },
      akruti,
    );
    expect(arrival.status).toBe('pending');
  });
});
