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

  it('keeps global manager rights across all brands without accidental downgrade', () => {
    const managerWithExtra: UserProfile = {
      ...manager,
      brandRoles: { 'akruti-sarees': 'poster' },
    };
    expect(getRoleForBrand(managerWithExtra, 'akruti-sarees')).toBe('manager');
    expect(canAccessBrand(admin, 'nerdit')).toBe(true);
    expect(filterByUserBrands(SEED_BRANDS, manager)).toHaveLength(SEED_BRANDS.length);
  });

  it('supports different roles per brand when globalRole is null', () => {
    expect(getRoleForBrand(mixed, 'akruti-sarees')).toBe('brand_manager');
    expect(getRoleForBrand(mixed, 'shaurya-creation')).toBe('poster');
    expect(getRoleForBrand(mixed, 'nerdit')).toBeNull();

    expect(canPerformAction(mixed, 'propose_draft', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'approve_schedule', 'akruti-sarees')).toBe(false);
    expect(canPerformAction(mixed, 'manual_post', 'akruti-sarees')).toBe(false);

    expect(canPerformAction(mixed, 'manual_post', 'shaurya-creation')).toBe(true);
    expect(canPerformAction(mixed, 'propose_draft', 'shaurya-creation')).toBe(false);
    expect(canPerformAction(mixed, 'approve_schedule', 'shaurya-creation')).toBe(false);

    expect(canPerformAction(mixed, 'propose_draft', 'nerdit')).toBe(false);
  });
});

describe('Brand facts, complete rulebooks, minGapHours, versioning & checklist split', () => {
  const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
  const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
  const shaurya = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;

  it('has real CMS types, real Akruti URL, versioned rulebooks, and no guessed handles', () => {
    expect(fv.websiteCms.type).toBe('github_pages');
    expect(fv.creative.rulebook.version).toBe(1);
    expect(akruti.website).toBe('https://akrutiwholesale.com');
    expect(akruti.websiteCms.type).toBe('shopify_blog');
    expect(akruti.handle).toBe('');
    expect(shaurya.website).toBe('');
    expect(shaurya.handle).toBe('');
    expect(shaurya.websiteCms.type).toBe('none');
  });

  it('enforces minGapHours, closed days, daily cap + festival extra slots, and exact time warnings', () => {
    const existing = [
      {
        id: 'p1',
        brandId: 'akruti-sarees',
        title: 'Morning Saree',
        format: 'feed' as const,
        status: 'scheduled' as const,
        platforms: ['instagram'] as ('instagram')[],
        instagramCaption: 'ok',
        facebookText: '',
        linkedinText: '',
        mediaUrls: [],
        results: {},
        scheduledAt: '2026-12-10T12:30:00+05:30',
        createdBy: 'u1',
        createdAt: '2026-12-08T00:00:00Z',
        updatedAt: '2026-12-08T00:00:00Z',
      },
    ];

    // Within Akruti's 6h minGapHours -> hard error
    const tooClose = evaluateSocialPostRules(
      {
        brandId: 'akruti-sarees',
        title: 'Afternoon Saree',
        platforms: ['instagram'],
        scheduledAt: '2026-12-10T15:00:00+05:30',
      },
      akruti,
      existing,
    );
    expect(tooClose.hardErrors.some((e) => e.includes('Minimum 6h gap'))).toBe(true);

    // 7.5h later at exact time 20:00 -> allowed
    const spaced = evaluateSocialPostRules(
      {
        brandId: 'akruti-sarees',
        title: 'Evening Saree',
        platforms: ['instagram'],
        scheduledAt: '2026-12-10T20:00:00+05:30',
      },
      akruti,
      existing,
    );
    expect(spaced.hardErrors).toEqual([]);

    // Closed day on FV (Sunday)
    const closedDay = evaluateSocialPostRules(
      {
        brandId: 'futurevision',
        title: 'Sunday Batch',
        platforms: ['instagram'],
        scheduledAt: '2026-12-13T11:30:00+05:30',
      },
      fv,
    );
    expect(closedDay.hardErrors.some((e) => e.includes('Sun is a closed day'))).toBe(true);

    // Shaurya daily cap (1) vs festivalExtraSlots (+2)
    const shauryaExisting = [{ ...existing[0], brandId: 'shaurya-creation', scheduledAt: '2026-12-09T08:00:00+05:30' }];
    const normalCap = evaluateSocialPostRules(
      { brandId: 'shaurya-creation', title: 'P2', platforms: ['instagram'], scheduledAt: '2026-12-09T20:30:00+05:30' },
      shaurya,
      shauryaExisting,
    );
    expect(normalCap.hardErrors.some((e) => e.includes('Daily cap reached'))).toBe(true);

    const festSlot = evaluateSocialPostRules(
      { brandId: 'shaurya-creation', title: 'Diwali P2', platforms: ['instagram'], isFestivalSlot: true, scheduledAt: '2026-12-09T20:30:00+05:30' },
      shaurya,
      shauryaExisting,
    );
    expect(festSlot.hardErrors).toEqual([]);
  });

  it('validates manual checklist hard items vs soft items and article rules', () => {
    const missingHardChecklist = evaluateSocialPostRules(
      {
        brandId: 'futurevision',
        title: 'Python Post',
        format: 'carousel',
        platforms: ['instagram'],
        checkedChecklistIds: [],
      },
      fv,
    );
    expect(missingHardChecklist.hardErrors.some((e) => e.includes('Required checklist item incomplete'))).toBe(true);
    expect(missingHardChecklist.softWarnings.some((w) => w.includes('Optional checklist item unchecked'))).toBe(true);

    const artEval = validateArticleAgainstRulebook({ title: 'Python Guide', markdown: 'Short draft' }, fv);
    expect(artEval.softWarnings.some((w) => w.includes('minimum is 600'))).toBe(true);
    expect(shouldRouteToManualQueue({ format: 'reel', requiresManualPost: false }, akruti)).toBe(true);
    expect(canPostFormatToPlatform('reel', 'linkedin')).toBe(false);
    expect(validateSocialPost({ brandId: 'akruti-sarees', title: 'AI Saree', isAiGeneratedImage: true }, akruti).length).toBeGreaterThan(0);
    expect(toSlug('  Shaurya Creation ')).toBe('shaurya-creation');
  });
});
