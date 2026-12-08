import { describe, expect, it } from 'vitest';
import {
  SEED_BRANDS,
  SEED_USERS,
  canAccessBrand,
  canPerformAction,
  canPostFormatToPlatform,
  filterByUserBrands,
  shouldRouteToManualQueue,
  toSlug,
  validateSocialPost,
} from '../src/index';

describe('RBAC permissions (admin, manager, brand_manager, poster)', () => {
  const admin = SEED_USERS.find((u) => u.role === 'admin')!;
  const manager = SEED_USERS.find((u) => u.role === 'manager')!;
  const brandMgr = SEED_USERS.find((u) => u.role === 'brand_manager')!;
  const poster = SEED_USERS.find((u) => u.role === 'poster')!;

  it('scopes brand_manager to assigned brands and blocks approval/publishing', () => {
    expect(canAccessBrand(admin, 'nerdit')).toBe(true);
    expect(canAccessBrand(manager, 'shaurya-creation')).toBe(true);
    expect(canAccessBrand(brandMgr, 'akruti-sarees')).toBe(true);
    expect(canAccessBrand(brandMgr, 'nerdit')).toBe(false);

    // Brand Manager ONLY proposes: cannot approve, schedule, or publish
    expect(canPerformAction(brandMgr, 'propose_draft', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(brandMgr, 'approve_schedule', 'akruti-sarees')).toBe(false);
    expect(canPerformAction(brandMgr, 'publish_now', 'akruti-sarees')).toBe(false);
    expect(canPerformAction(brandMgr, 'publish_article', 'akruti-sarees')).toBe(false);

    // Manager approves & schedules; Admin manages users
    expect(canPerformAction(manager, 'approve_schedule', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(manager, 'manage_users')).toBe(false);
    expect(canPerformAction(admin, 'manage_users')).toBe(true);

    // Poster executes manual queue only
    expect(canPerformAction(poster, 'manual_post', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(poster, 'propose_draft', 'akruti-sarees')).toBe(false);
    expect(canPerformAction(poster, 'approve_schedule', 'akruti-sarees')).toBe(false);
  });

  it('filters brands by assigned scope', () => {
    const visible = filterByUserBrands(SEED_BRANDS, brandMgr);
    expect(visible.map((b) => b.id)).toEqual(['akruti-sarees', 'shaurya-creation']);
  });
});

describe('Brand facts, rulebooks & manual poster routing', () => {
  const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
  const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
  const shaurya = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;

  it('matches real CMS/website configuration per brand', () => {
    expect(fv.websiteCms.type).toBe('github_pages');
    expect(akruti.websiteCms.type).toBe('shopify_blog');
    expect(shaurya.website).toBe('');
    expect(shaurya.websiteCms.type).toBe('none');
  });

  it('enforces rulebook hashtag limits, banned phrases, and real-photo rules', () => {
    const tooManyTags = Array.from({ length: 16 }, (_, i) => `#tag${i}`).join(' ');
    const problems = validateSocialPost(
      { brandId: 'akruti-sarees', title: 'Saree', instagramCaption: tooManyTags, isAiGeneratedImage: true },
      akruti,
    );
    expect(problems.some((p) => p.includes('real product photos only'))).toBe(true);
    expect(problems.some((p) => p.includes('rulebook limit'))).toBe(true);
  });

  it('routes Instagram-music Reels to Poster manual queue', () => {
    expect(shouldRouteToManualQueue({ format: 'reel', requiresManualPost: false }, akruti)).toBe(true);
    expect(shouldRouteToManualQueue({ format: 'carousel', requiresManualPost: false }, fv)).toBe(false);
  });

  it('enforces platform format rules and slugification', () => {
    expect(canPostFormatToPlatform('reel', 'linkedin')).toBe(false);
    expect(canPostFormatToPlatform('reel', 'youtube')).toBe(true);
    expect(toSlug('  Shaurya Creation ')).toBe('shaurya-creation');
  });
});
