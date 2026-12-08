import { describe, expect, it } from 'vitest';
import {
  SEED_BRANDS,
  SEED_USERS,
  canAccessBrand,
  canPerformAction,
  canPostFormatToPlatform,
  evaluateSocialPostRules,
  filterByUserBrands,
  getRoleForBrand,
  shouldRouteToManualQueue,
  toSlug,
  validateArticleAgainstRulebook,
  validateSocialPost,
  type UserProfile,
} from '../src/index';

describe('Per-brand RBAC & poster empty-list security', () => {
  const admin = SEED_USERS.find((u) => u.globalRole === 'admin')!;
  const manager = SEED_USERS.find((u) => u.globalRole === 'manager')!;
  const mixed = SEED_USERS.find((u) => u.uid === 'u-mixed')!;

  it('denies ALL brands when a poster or brand_manager has an empty brandRoles map', () => {
    const emptyPoster: UserProfile = {
      uid: 'u-empty-poster',
      email: 'empty@brandstudio.local',
      displayName: 'Unassigned User',
      globalRole: null,
      brandRoles: {},
      status: 'active',
      createdAt: '2026-12-08T00:00:00Z',
    };

    expect(canAccessBrand(emptyPoster, 'nerdit')).toBe(false);
    expect(canAccessBrand(emptyPoster, 'akruti-sarees')).toBe(false);
    expect(filterByUserBrands(SEED_BRANDS, emptyPoster)).toEqual([]);
    expect(canPerformAction(emptyPoster, 'manual_post', 'akruti-sarees')).toBe(false);
    expect(canPerformAction(emptyPoster, 'manual_post')).toBe(false);
  });

  it('allows global manager and admin to access all brands', () => {
    expect(canAccessBrand(admin, 'nerdit')).toBe(true);
    expect(canAccessBrand(manager, 'shaurya-creation')).toBe(true);
    expect(filterByUserBrands(SEED_BRANDS, manager)).toHaveLength(SEED_BRANDS.length);
  });

  it('supports different roles per brand on the same person (brand_manager on A, poster on B)', () => {
    expect(getRoleForBrand(mixed, 'akruti-sarees')).toBe('brand_manager');
    expect(getRoleForBrand(mixed, 'shaurya-creation')).toBe('poster');
    expect(getRoleForBrand(mixed, 'nerdit')).toBeNull();

    // On Akruti Sarees (brand_manager): propose only, no approve, no manual_post
    expect(canPerformAction(mixed, 'propose_draft', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'approve_schedule', 'akruti-sarees')).toBe(false);
    expect(canPerformAction(mixed, 'publish_now', 'akruti-sarees')).toBe(false);
    expect(canPerformAction(mixed, 'manual_post', 'akruti-sarees')).toBe(false);

    // On Shaurya Creation (poster): manual_post only, no propose, no approve
    expect(canPerformAction(mixed, 'manual_post', 'shaurya-creation')).toBe(true);
    expect(canPerformAction(mixed, 'propose_draft', 'shaurya-creation')).toBe(false);
    expect(canPerformAction(mixed, 'approve_schedule', 'shaurya-creation')).toBe(false);

    // On NERDIT (unassigned): nothing
    expect(canPerformAction(mixed, 'propose_draft', 'nerdit')).toBe(false);
    expect(canPerformAction(mixed, 'view_reports', 'nerdit')).toBe(false);
  });
});

describe('Brand facts, complete rulebooks & schedule limits', () => {
  const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
  const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
  const shaurya = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;

  it('has real CMS types, real Akruti URL, and no guessed handles on Akruti/Shaurya', () => {
    expect(fv.websiteCms.type).toBe('github_pages');
    expect(akruti.website).toBe('https://akrutiwholesale.com');
    expect(akruti.websiteCms.type).toBe('shopify_blog');
    expect(akruti.handle).toBe('');
    expect(shaurya.website).toBe('');
    expect(shaurya.handle).toBe('');
    expect(shaurya.websiteCms.type).toBe('none');
  });

  it('enforces closed days, daily cap + festival extra slots, disabled platforms, and exact time soft warnings', () => {
    // 2026-12-13 is a Sunday (closed day for Future Vision)
    const closedDayRes = evaluateSocialPostRules(
      {
        brandId: 'futurevision',
        title: 'Sunday Batch',
        platforms: ['instagram'],
        scheduledAt: '2026-12-13T11:30:00+05:30',
      },
      fv,
    );
    expect(closedDayRes.hardErrors.some((e) => e.includes('Sun is a closed day'))).toBe(true);

    // Disabled platform (LinkedIn disabled for Akruti)
    const disabledPlatform = evaluateSocialPostRules(
      {
        brandId: 'akruti-sarees',
        title: 'Saree Drop',
        platforms: ['linkedin'],
        scheduledAt: '2026-12-10T12:30:00+05:30',
      },
      akruti,
    );
    expect(disabledPlatform.hardErrors.some((e) => e.includes('linkedin is disabled'))).toBe(true);

    // Exact time mismatch produces soft warning, not hard error
    const offTimeRes = evaluateSocialPostRules(
      {
        brandId: 'akruti-sarees',
        title: 'Saree Drop',
        platforms: ['instagram'],
        scheduledAt: '2026-12-10T15:15:00+05:30',
      },
      akruti,
    );
    expect(offTimeRes.hardErrors).toEqual([]);
    expect(offTimeRes.softWarnings.some((w) => w.includes('12:30, 20:00'))).toBe(true);

    // Daily max cap + festival extra slot
    const existing = [
      {
        id: 'p1',
        brandId: 'shaurya-creation',
        title: 'Post 1',
        format: 'feed' as const,
        status: 'scheduled' as const,
        platforms: ['instagram'] as ('instagram')[],
        instagramCaption: 'ok',
        facebookText: '',
        linkedinText: '',
        mediaUrls: [],
        results: {},
        scheduledAt: '2026-12-09T13:00:00+05:30',
        createdBy: 'u1',
        createdAt: '2026-12-08T00:00:00Z',
        updatedAt: '2026-12-08T00:00:00Z',
      },
    ];
    // Regular slot blocked (maxPostsPerDay = 1)
    const normalSlot = evaluateSocialPostRules(
      {
        brandId: 'shaurya-creation',
        title: 'Post 2',
        platforms: ['instagram'],
        scheduledAt: '2026-12-09T20:30:00+05:30',
      },
      shaurya,
      existing,
    );
    expect(normalSlot.hardErrors.some((e) => e.includes('Daily cap reached'))).toBe(true);

    // Festival extra slot allowed (1 + 2 festivalExtraSlots = 3)
    const festivalSlot = evaluateSocialPostRules(
      {
        brandId: 'shaurya-creation',
        title: 'Diwali Drop 2',
        platforms: ['instagram'],
        isFestivalSlot: true,
        scheduledAt: '2026-12-09T20:30:00+05:30',
      },
      shaurya,
      existing,
    );
    expect(festivalSlot.hardErrors).toEqual([]);
  });

  it('validates article rules, hashtag limits, real photos, and manual poster routing', () => {
    const tooManyTags = Array.from({ length: 16 }, (_, i) => `#tag${i}`).join(' ');
    const problems = validateSocialPost(
      { brandId: 'akruti-sarees', title: 'Saree', instagramCaption: tooManyTags, isAiGeneratedImage: true },
      akruti,
    );
    expect(problems.some((p) => p.includes('real product photos only'))).toBe(true);
    expect(problems.some((p) => p.includes('hard limit'))).toBe(true);

    const artEval = validateArticleAgainstRulebook({ title: 'Python Guide', markdown: 'Short draft' }, fv);
    expect(artEval.softWarnings.some((w) => w.includes('minimum is 600'))).toBe(true);
    expect(artEval.softWarnings.some((w) => w.includes('verified source'))).toBe(true);

    expect(shouldRouteToManualQueue({ format: 'reel', requiresManualPost: false }, akruti)).toBe(true);
    expect(canPostFormatToPlatform('reel', 'linkedin')).toBe(false);
    expect(toSlug('  Shaurya Creation ')).toBe('shaurya-creation');
  });
});
