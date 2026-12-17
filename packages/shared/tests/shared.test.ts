import { describe, expect, it } from 'vitest';
import {
  ARTICLE_SYNDICATION_META,
  ARTICLE_SYNDICATION_TARGETS,
  SEED_ARTICLES,
  SEED_BRANDS,
  SEED_ENQUIRIES,
  SEED_POSTS,
  SEED_TRACKED_LINKS,
  SEED_USERS,
  SOCIAL_PLATFORMS,
  aggregatePostInsights,
  analyzeWebsiteTrackingHtml,
  buildArticleSyndicationKit,
  buildMonthlyReportSnapshot,
  cleanApprovedFactLines,
  computeAttributedReport,
  computeBlendedPaidSummary,
  detectReferrerChannel,
  evaluateBrandArticleFacts,
  filterSupportedArticleTargets,
  formatSafeCsv,
  injectRelatedCoursesMarkdown,
  markdownToSafeHtml,
  parseArticleMarkdownBlocks,
  pickRelatedCoursesForArticle,
  buildRecycledPostDraft,
  buildUtmUrl,
  projectPublicBioData,
  buildWhatsAppUrl,
  canAccessBrand,
  canPerformAction,
  canPostFormatToPlatform,
  computePackageQuota,
  detectLeadKeywords,
  evaluateMediaPreflight,
  istDayAndTime,
  isVideoMediaUrl,
  parsePluginSocialPack,
  resolvePlatformPostUrl,
  evaluateSocialPostRules,
  filterByUserBrands,
  getRoleForBrand,
  scorePostForRecycling,
  shopifyProductToDraft,
  shouldRouteToManualQueue,
  missingMediaError,
  toIstDatetimeLocalValue,
  toIstIsoString,
  toSlug,
  validateArticleAgainstRulebook,
  validateSocialPost,
  canvaWaitingMail,
  coverJobNeeded,
  nextCanvaWaitingJob,
  normalizeFacebookGroupUrl,
  buildFbGroupShareText,
  countDailyFbGroupShares,
  type DesignRequest,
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
    expect(canPerformAction(mixed, 'manage_connections', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'publish_article', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'approve_schedule', 'akruti-sarees')).toBe(true);
    expect(canPerformAction(mixed, 'manage_users')).toBe(false);
    expect(canPerformAction(mixed, 'create_brand')).toBe(false);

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

  it('enables all 8 social platforms across all 4 seed brands', () => {
    for (const brand of SEED_BRANDS) {
      for (const platform of SOCIAL_PLATFORMS) {
        expect(brand.creative.rulebook.platforms[platform]?.enabled).toBe(true);
      }
    }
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
    // Owner 2026-12-14: the post's own "Schedule automatically" beats the brand's manual-music rule.
    expect(shouldRouteToManualQueue({ format: 'reel', requiresManualPost: false, autoPostOverride: true }, akruti)).toBe(false);
    expect(shouldRouteToManualQueue({ format: 'reel', requiresManualPost: true, autoPostOverride: true }, akruti)).toBe(true);
    // Owner 2026-12-14: no picture or video = no approve and no post (every format is visual).
    expect(missingMediaError({ mediaUrls: [] })).toBe('This post has no picture or video. Add one first.');
    expect(missingMediaError({ mediaUrls: ['  '] })).toBe('This post has no picture or video. Add one first.');
    expect(missingMediaError({ mediaUrls: undefined as unknown as string[] })).not.toBeNull();
    expect(missingMediaError({ mediaUrls: ['https://cdn.example.com/a.png'] })).toBeNull();
    expect(canPostFormatToPlatform('reel', 'linkedin')).toBe(false);
    expect(validateSocialPost({ brandId: 'akruti-sarees', title: 'AI Saree', isAiGeneratedImage: true }, akruti).length).toBeGreaterThan(0);
    expect(toSlug('  Shaurya Creation ')).toBe('shaurya-creation');
  });
});


describe('Phase 2 ROI & Growth Engine Helpers', () => {
  const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
  const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit')!;

  it('builds UTM and WhatsApp click-to-chat links and detects high-intent keywords', () => {
    const utm = buildUtmUrl('https://akrutiwholesale.com', { brandSlug: 'akruti-sarees', postId: 'p1', platform: 'instagram', format: 'reel' });
    expect(utm).toContain('utm_source=instagram');
    expect(utm).toContain('utm_campaign=akruti-sarees-p1');

    const wa = buildWhatsAppUrl('+91 98765 43210', 'Hi, I saw the Banarasi Reel');
    expect(wa).toBe('https://wa.me/919876543210?text=Hi%2C%20I%20saw%20the%20Banarasi%20Reel');

    const hits = detectLeadKeywords('Can you share wholesale price for bridal silk?', akruti.leadKeywords);
    expect(hits).toEqual(['price', 'wholesale', 'bridal', 'silk']);
  });

  it('validates media pre-flight dimensions, duration, and silent Reels', () => {
    const badReel = evaluateMediaPreflight(
      { kind: 'video', width: 1080, height: 1920, durationSec: 75, hasAudio: false, filename: 'demo.mp4' },
      'reel',
      nerdit,
    );
    expect(badReel.hardErrors.some((e) => e.includes('exceeds rulebook max'))).toBe(true);
    expect(badReel.hardErrors.some((e) => e.includes('silent Reels'))).toBe(true);

    const goodReel = evaluateMediaPreflight(
      { kind: 'video', width: 1080, height: 1920, durationSec: 25, hasAudio: true, filename: 'saree.mp4' },
      'reel',
      akruti,
    );
    expect(goodReel.hardErrors).toEqual([]);
  });

  it('computes monthly package quota, winner recycling eligibility, and Shopify arrival drafts', () => {
    const quota = computePackageQuota(akruti, SEED_POSTS, [], '2026-12');
    expect(quota.reels.used).toBe(1);
    expect(quota.reels.target).toBe(8);

    const oldWinner = {
      ...SEED_POSTS[1],
      status: 'posted' as const,
      scheduledAt: '2026-09-01T19:00:00Z',
    };
    const score = scorePostForRecycling(oldWinner, 40, 3, new Date('2026-12-08T00:00:00Z'));
    expect(score.eligible).toBe(true);
    expect(score.score).toBe(150);

    const inStock = shopifyProductToDraft(
      { id: 'sh-1', title: 'Ivory Organza Saree', handle: 'ivory-organza', priceInr: '4,200', fabricOrTag: 'Pure Organza', inStock: true },
      akruti,
      'system',
    );
    expect(inStock.status).toBe('pending');
    expect(inStock.isAiGeneratedImage).toBe(false);

    const soldOut = shopifyProductToDraft(
      { id: 'sh-2', title: 'Crimson Silk', handle: 'crimson-silk', priceInr: '8,500', inStock: false },
      akruti,
      'system',
    );
    expect(soldOut.status).toBe('skipped');
  });

  it('aggregates Meta & YouTube insights, recommends best format/time, and builds monthly report snapshots', () => {
    const p1 = {
      ...SEED_POSTS[1],
      id: 'p-insight-1',
      brandId: akruti.id,
      format: 'reel' as const,
      status: 'posted' as const,
      scheduledAt: '2026-12-05T13:30:00Z', // 19:00 IST
      results: {
        instagram: {
          status: 'posted' as const,
          postId: 'ig-1',
          at: '2026-12-05T13:30:00Z',
          insights: { reach: 2400, impressions: 2800, likes: 180, comments: 22, shares: 35, saves: 90 },
        },
        youtube: {
          status: 'posted' as const,
          postId: 'yt-1',
          at: '2026-12-05T13:30:00Z',
          insights: { views: 640, likes: 45, comments: 6 },
        },
      },
    };
    const p2 = {
      ...SEED_POSTS[1],
      id: 'p-insight-2',
      brandId: akruti.id,
      format: 'feed' as const,
      status: 'posted' as const,
      scheduledAt: '2026-12-06T03:30:00Z', // 09:00 IST
      results: {
        facebook: {
          status: 'posted' as const,
          postId: 'fb-2',
          at: '2026-12-06T03:30:00Z',
          insights: { reach: 420, impressions: 500, likes: 18, comments: 2, shares: 1 },
        },
      },
    };

    const agg = aggregatePostInsights([p1, p2], 'Asia/Kolkata');
    expect(agg.totalReach).toBe(2820);
    expect(agg.totalEngagement).toBe(180 + 22 + 35 + 90 + 45 + 6 + 18 + 2 + 1);
    expect(agg.totalViews).toBe(640);
    expect(agg.bestFormat).toBe('reel');
    expect(agg.bestTimeSlot).toBe('19:00');
    expect(agg.topPosts[0].postId).toBe('p-insight-1');

    const testLinks = SEED_TRACKED_LINKS.map((l) =>
      l.brandId === akruti.id ? { ...l, clicks: 42 } : l,
    );
    const snapshot = buildMonthlyReportSnapshot(
      akruti,
      '2026-12',
      [p1, p2],
      SEED_ARTICLES,
      testLinks,
      SEED_ENQUIRIES,
      '2026-12-09T10:00:00Z',
    );
    expect(snapshot.id).toBe('akruti-sarees_2026-12');
    expect(snapshot.totalPosts).toBe(1);
    expect(snapshot.totalReels).toBe(1);
    expect(snapshot.totalReach).toBe(2820);
    expect(snapshot.bestFormat).toBe('reel');
    expect(snapshot.bestTimeSlot).toBe('19:00');
    expect(snapshot.totalTrackedClicks).toBe(42);
    expect(snapshot.totalEnquiries).toBeGreaterThan(0);

    const shaurya = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;
    const nerditBioBrand = SEED_BRANDS.find((b) => b.id === 'nerdit')!;
    const bioLinks = [
      ...testLinks,
      {
        code: 'sc-bio-1',
        brandId: shaurya.id,
        label: 'Featured Catalogue',
        targetType: 'whatsapp' as const,
        destinationUrl: '',
        utmCampaign: 'sc-bio',
        showInBio: true,
        clicks: 5,
        createdAt: '2026-12-08T10:00:00Z',
      },
      {
        code: 'sc-single-post',
        brandId: shaurya.id,
        label: 'Single Post Link',
        targetType: 'whatsapp' as const,
        destinationUrl: '',
        utmCampaign: 'sc-single',
        showInBio: false,
        clicks: 3,
        createdAt: '2026-12-08T10:00:00Z',
      },
    ];
    const bio = projectPublicBioData(shaurya, bioLinks);
    expect(bio.slug).toBe('shaurya-creation');
    expect(bio.published).toBe(true);
    expect(bio.trackedLinks.map((l) => l.code)).toEqual(['sc-bio-1']);
    expect(bio.linkInBio.items.length).toBeGreaterThan(0);
    expect((bio as unknown as Record<string, unknown>).shopifyIntegration).toBeUndefined();
    expect((bio as unknown as Record<string, unknown>).reportRecipients).toBeUndefined();

    expect(projectPublicBioData(nerditBioBrand, bioLinks).published).toBe(false);

    const akrutiOrigLink = bioLinks.find((l) => l.code === 'sc-bio-1')!;
    const winnerPost = {
      ...SEED_POSTS[1],
      id: 'post-win-1',
      status: 'posted' as const,
      scheduledPlatforms: ['instagram', 'facebook'] as ('instagram' | 'facebook')[],
      insightsSyncedAt: '2026-12-09T09:00:00Z',
      trackedLinkCode: 'ak-old1',
      instagramCaption: 'Check /l/ak-old1 for details',
      results: { instagram: { status: 'posted' as const, postId: '123', at: '2026-12-08T10:00:00Z' } },
    };
    const { post: recycled, newLink } = buildRecycledPostDraft(
      winnerPost,
      'u-admin',
      akruti,
      { ...akrutiOrigLink, code: 'ak-old1', brandId: akruti.id },
      '2026-12-09T12:00:00Z',
      'xyz99',
    );
    expect(recycled.status).toBe('pending');
    expect(recycled.scheduledPlatforms).toBeUndefined();
    expect(recycled.insightsSyncedAt).toBeUndefined();
    expect(recycled.results).toEqual({});
    expect(recycled.trackedLinkCode).not.toBe('ak-old1');
    expect(newLink?.code).toBe(recycled.trackedLinkCode);
    expect(newLink?.postId).toBe(recycled.id);
    expect(recycled.instagramCaption).toContain(`/l/${newLink!.code}`);
  });

  it('detects Firebase URL-encoded videos and resolves live platform post URLs', () => {
    expect(
      isVideoMediaUrl(
        'https://firebasestorage.googleapis.com/v0/b/fv.app/o/brands%2Ffuturevision%2Fmedia%2F123-reel.mp4?alt=media&token=abc',
        'feed',
      ),
    ).toBe(true);
    expect(
      isVideoMediaUrl(
        'https://firebasestorage.googleapis.com/v0/b/fv.app/o/brands%2Ffuturevision%2Fmedia%2F123-pic.png?alt=media&token=abc',
        'feed',
      ),
    ).toBe(false);
    expect(resolvePlatformPostUrl('youtube', 'vid123', undefined, 'reel')).toBe('https://www.youtube.com/shorts/vid123');
    expect(resolvePlatformPostUrl('youtube', 'vid123', undefined, 'feed')).toBe('https://www.youtube.com/watch?v=vid123');
    expect(resolvePlatformPostUrl('facebook', 'fb_999')).toBe('https://www.facebook.com/fb_999');
    expect(resolvePlatformPostUrl('pinterest', 'pin_77')).toBe('https://www.pinterest.com/pin/pin_77/');
    expect(resolvePlatformPostUrl('instagram', '178001', 'https://www.instagram.com/p/C123/')).toBe(
      'https://www.instagram.com/p/C123/',
    );
    expect(resolvePlatformPostUrl('instagram', '178001')).toBeUndefined();
  });

  it('normalizes naive Composer datetime-local strings as India (+05:30) timestamps', () => {
    expect(toIstIsoString('2026-12-10T11:30')).toBe('2026-12-10T06:00:00.000Z');
    expect(toIstIsoString('2026-12-10T19:00:00+05:30')).toBe('2026-12-10T13:30:00.000Z');
    expect(toIstIsoString('')).toBeUndefined();
    expect(toIstDatetimeLocalValue('2026-12-10T06:00:00.000Z')).toBe('2026-12-10T11:30');
    expect(toIstDatetimeLocalValue(undefined)).toBe('');
    expect(istDayAndTime('2026-12-10T11:30')).toEqual({
      day: 'Thu',
      hhmm: '11:30',
      dateKey: '2026-12-10',
    });
  });

  it('auto-populates manual music cue defaults for manual_instagram_music Reel packs', () => {
    const shauryaBrand = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;
    const parsed = parsePluginSocialPack(
      {
        brandId: 'shaurya-creation',
        posts: [
          {
            title: 'Shaurya Reel Pack Item',
            format: 'reel',
            platforms: ['instagram', 'facebook'],
            instagramCaption: 'Festive Kurti showcase — DM or WhatsApp to Order! #ShauryaCreation',
            mediaFiles: ['./media/reel.mp4'],
            scheduledAt: '2026-12-11T13:00',
            checkedChecklistIds: ['sc-real-photo', 'sc-cta', 'sc-reel-route'],
          },
        ],
      },
      'shaurya-creation',
      shauryaBrand,
    );
    expect(parsed.entries[0].draft.requiresManualPost).toBe(true);
    expect(parsed.entries[0].draft.manualMusicCue).toContain('Trending Instagram Reels audio');
    expect(parsed.entries[0].hardErrors).toEqual([]);
  });

  it('parses Studio plugin social-pack.json into pending rule-checked proposals and blocks path traversal', () => {
    const fvBrand = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const parsed = parsePluginSocialPack(
      {
        brandId: 'futurevision',
        packId: 'fv-dec-pack',
        templateSource: 'canva:DAHdNyhGnuk',
        posts: [
          {
            title: 'Agentic AI Cohort Post',
            format: 'feed',
            platforms: ['instagram', 'facebook'],
            instagramCaption: 'Build AI agents in 11 months across Surat.\n#AgenticAI',
            mediaFiles: ['./media/pilot-01.png'],
            scheduledAt: '2026-12-11T11:30',
            checkedChecklistIds: ['fv-post-canva', 'fv-post-logo', 'fv-post-font', 'fb-url'],
          },
        ],
      },
      'nerdit',
      fvBrand,
    );

    expect(parsed.brandId).toBe('futurevision');
    expect(parsed.packId).toBe('fv-dec-pack');
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0].mediaFiles).toEqual(['media/pilot-01.png']);
    expect(parsed.entries[0].draft.status).toBe('pending');
    expect(parsed.entries[0].draft.scheduledAt).toBe('2026-12-11T06:00:00.000Z');
    expect(parsed.entries[0].hardErrors).toEqual([]);

    expect(() =>
      parsePluginSocialPack(
        {
          posts: [
            {
              title: 'Traversal test',
              format: 'feed',
              platforms: ['instagram'],
              instagramCaption: 'ok',
              mediaFiles: ['../../secrets.txt'],
            },
          ],
        },
        'futurevision',
        fvBrand,
      ),
    ).toThrow(/Invalid media file path/i);
  });

  it('builds canonical and UTM-tracked article syndication kits across platforms and renders images', () => {
    const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit')!;
    const art = {
      ...SEED_ARTICLES.find((a) => a.brandId === 'nerdit')!,
      coverImageUrl: 'https://cdn.nerdit.in/covers/python-roadmap.png',
      markdown: '## Roadmap\n\nStart with basics.\n\n![Agent Loop Diagram](https://cdn.nerdit.in/diagrams/agent-loop.png)\n\n- Build 3 projects',
    };
    const mediumKit = buildArticleSyndicationKit(art, nerdit, 'medium');
    expect(mediumKit.canonicalUrl).toContain('nerdit.in/blog/');
    expect(mediumKit.trackedUrl).toContain('utm_source=medium');
    expect(mediumKit.composeUrl).toBe(ARTICLE_SYNDICATION_META.medium.composeUrl);
    expect(mediumKit.excerptHtml).toContain('python-roadmap.png');
    expect(mediumKit.excerptHtml).toContain('agent-loop.png');
    expect(mediumKit.excerptMarkdown).toContain('Read the full guide on NERDIT');

    const blocks = parseArticleMarkdownBlocks(art.markdown);
    expect(blocks.some((b) => b.type === 'image' && b.alt === 'Agent Loop Diagram')).toBe(true);
    expect(markdownToSafeHtml(art.markdown)).toContain('<figcaption>Agent Loop Diagram</figcaption>');
  });

  it('validates SEO search keyword placement, collaborators, Threads/Bluesky URLs & ranks posts by sends/saves per reach', () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    const evalSeo = evaluateSocialPostRules(
      {
        brandId: 'futurevision',
        title: 'AI Batch',
        platforms: ['instagram', 'pinterest'],
        instagramCaption: 'Learn Agentic AI hands-on.',
        mediaUrls: ['https://cdn.test/post.png'],
        searchKeyword: 'computer classes in Surat',
        imageAltTexts: ['Banner without keyword'],
        collaborators: ['nerdit.in', 'partner2', 'partner3', 'partner4'],
        blueskyText: 'x'.repeat(305),
      },
      fv,
    );
    expect(evalSeo.hardErrors.some((e) => e.includes('at most 3 partner collaborator'))).toBe(true);
    expect(evalSeo.hardErrors.some((e) => e.includes('Bluesky copy exceeds'))).toBe(true);
    expect(evalSeo.softWarnings.some((w) => w.includes('Instagram caption'))).toBe(true);
    expect(evalSeo.softWarnings.some((w) => w.includes('alt text'))).toBe(true);
    expect(evalSeo.softWarnings.some((w) => w.includes('Pinterest text'))).toBe(true);

    expect(resolvePlatformPostUrl('bluesky', 'at://did:plc:xyz123/app.bsky.feed.post/3kabc')).toBe(
      'https://bsky.app/profile/did%3Aplc%3Axyz123/post/3kabc',
    );
    expect(resolvePlatformPostUrl('threads', '180012345')).toBe('https://www.threads.net/post/180012345');

    const metricsAgg = aggregatePostInsights([
      {
        ...SEED_POSTS[0],
        id: 'p-likes',
        title: 'High Reach Low Saves',
        instagramCaption: 'Generic headline',
        results: { instagram: { status: 'posted', at: '2026-12-09T10:00:00Z', insights: { reach: 5000, likes: 300, saves: 5, shares: 2 } } },
      },
      {
        ...SEED_POSTS[0],
        id: 'p-rewards',
        title: 'High Sends & Saves Post',
        instagramCaption: 'Save this Python roadmap before 2027\nMore tips below.',
        results: { instagram: { status: 'posted', at: '2026-12-09T10:00:00Z', insights: { reach: 1000, likes: 40, saves: 60, shares: 40 } } },
      },
    ]);
    expect(metricsAgg.topPostsByRewards[0].postId).toBe('p-rewards');
    expect(metricsAgg.topPostsByRewards[0].savesPer100Reach).toBe(6);
    expect(metricsAgg.topPostsByRewards[0].sendsPer100Reach).toBe(4);
    expect(metricsAgg.topPostsByRewards[0].hookLine).toBe('Save this Python roadmap before 2027');
  });

  it('enforces numeric fact-check allowlist, filters retired no-API targets, detects AI referrers, and builds safe CSV & attribution funnel', () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    expect(ARTICLE_SYNDICATION_TARGETS).not.toContain('substack');
    expect(ARTICLE_SYNDICATION_TARGETS).not.toContain('dailydev');
    expect(ARTICLE_SYNDICATION_TARGETS).not.toContain('quora');
    expect(ARTICLE_SYNDICATION_TARGETS).toContain('telegraph');
    expect(ARTICLE_SYNDICATION_TARGETS).toContain('gist');
    expect(filterSupportedArticleTargets(['hashnode', 'substack', 'telegraph', 'quora'])).toEqual(['hashnode', 'telegraph']);

    const cleanedFacts = cleanApprovedFactLines('  95% placement assistance  \n\n  3 Surat centres \n  95% placement assistance ');
    expect(cleanedFacts).toEqual(['95% placement assistance', '3 Surat centres']);

    const badFacts = evaluateBrandArticleFacts(
      {
        title: 'Python Course in Surat',
        markdown: 'Guaranteed ₹18 LPA starting salary and 99% placement.',
        researchSources: [],
      },
      { approvedFacts: cleanedFacts },
    );
    expect(badFacts.state).toBe('held');
    expect(badFacts.problems.length).toBeGreaterThanOrEqual(2);

    const okFacts = evaluateBrandArticleFacts(
      {
        title: 'Python Course in Surat',
        markdown: 'Training across our 3 Surat centres includes 95% placement assistance.',
        researchSources: [],
      },
      { approvedFacts: cleanedFacts },
    );
    expect(okFacts.state).toBe('ready');

    expect(detectReferrerChannel('https://chatgpt.com/')).toBe('chatgpt');
    expect(detectReferrerChannel('https://www.perplexity.ai/search?q=surat')).toBe('perplexity');
    expect(detectReferrerChannel('https://claude.ai/chat/123')).toBe('claude');
    expect(detectReferrerChannel('https://gemini.google.com/')).toBe('gemini');
    expect(detectReferrerChannel('https://copilot.microsoft.com/')).toBe('copilot');

    const attr = computeAttributedReport(
      fv,
      30,
      SEED_POSTS,
      SEED_ARTICLES,
      [
        {
          ...SEED_TRACKED_LINKS[0],
          brandId: fv.id,
          platform: 'linkedin',
          clicks: 25,
          referrerCounts: { chatgpt: 6, perplexity: 4, direct: 15 },
          createdAt: '2026-12-09T10:00:00Z',
        },
      ],
      [{ ...SEED_ENQUIRIES[0], brandId: fv.id, platform: 'linkedin', status: 'converted', createdAt: '2026-12-10T10:00:00Z' }],
      [{ platform: 'instagram', connected: true, daysLeft: 4 }],
      '2026-12-11T10:00:00Z',
    );
    expect(attr.aiReferrerClicks).toBe(10);
    expect(attr.expiringTokens).toEqual([{ platform: 'instagram', daysLeft: 4 }]);
    expect(attr.funnelBySource[0].converted).toBe(1);

    const csv = formatSafeCsv(['Formula', 'Plain'], [['=SUM(A1:A2)', 'Hello, "World"']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain('"Hello, ""World"""');
  });

  it('audits live conversion tracking HTML (Pixel, GA4, GTM, AW) and flags non-converting wasted ad spend', () => {
    const html = `<!doctype html><html><head>
      <link rel="canonical" href="https://futurevisioncomputers.com/" />
      <script async src="https://www.googletagmanager.com/gtag/js?id=G-FV1234567"></script>
      <script>fbq('init', '123456789012345');</script>
      <script>gtag('config', 'AW-987654321');</script>
    </head><body><a href="https://wa.me/919825771678">Chat</a><form><input name="phone"/></form></body></html>`;

    const fullAudit = analyzeWebsiteTrackingHtml('futurevision', 'https://futurevisioncomputers.com', html, {
      ga4ApiKeyEvents: 2,
      gtmTagCount: 4,
    });
    expect(fullAudit.grade).toBe('A');
    expect(fullAudit.score).toBe(100);
    expect(fullAudit.detected.ga4Ids).toEqual(['G-FV1234567']);
    expect(fullAudit.detected.metaPixelIds).toEqual(['123456789012345']);
    expect(fullAudit.detected.googleAdsIds).toEqual(['AW-987654321']);

    const poorAudit = analyzeWebsiteTrackingHtml('shaurya-creation', 'https://example.com', '<html><body><h1>Hi</h1></body></html>');
    expect(poorAudit.grade).toBe('D');
    expect(poorAudit.recommendations.length).toBeGreaterThanOrEqual(3);
    expect(poorAudit.checks.every((c) => !('detectedValue' in c) || c.detectedValue !== undefined)).toBe(true);

    const paidSnap = computeBlendedPaidSummary(
      {
        id: 'futurevision',
        paidAnalytics: { currency: 'INR', targetCpa: 400, wasteMinSpend: 500 },
      },
      30,
      [
        {
          channel: 'meta_ads',
          label: 'Meta Ads',
          spend: 10000,
          impressions: 50000,
          clicks: 900,
          conversions: 20,
          conversionValue: 45000,
          cpa: 500,
          roas: 4.5,
        },
      ],
      [
        {
          id: 'c-good',
          channel: 'meta_ads',
          name: 'Python Leads Surat',
          type: 'campaign',
          spend: 6000,
          impressions: 20000,
          clicks: 500,
          conversions: 19,
          conversionValue: 43000,
          cpa: 315.79,
        },
        {
          id: 'c-waste',
          channel: 'meta_ads',
          name: 'Broad Generic Reach',
          type: 'campaign',
          spend: 2400,
          impressions: 18000,
          clicks: 250,
          conversions: 0,
          conversionValue: 0,
          cpa: null,
        },
        {
          id: 'c-highcpa',
          channel: 'google_ads',
          name: 'Expensive Broad KW',
          type: 'search_term',
          spend: 1600,
          impressions: 12000,
          clicks: 150,
          conversions: 1,
          conversionValue: 2000,
          cpa: 1600,
        },
      ],
      [{ ...SEED_ENQUIRIES[0], brandId: 'futurevision', status: 'converted', createdAt: '2026-12-08T10:00:00Z' }],
      { nowIso: '2026-12-11T10:00:00Z' },
    );

    expect(paidSnap.blended.totalSpend).toBe(10000);
    expect(paidSnap.blended.blendedCpa).toBe(500);
    expect(paidSnap.blended.blendedRoas).toBe(4.5);
    expect(paidSnap.wasteSuggestions.map((w) => w.campaignId)).toEqual(['c-waste', 'c-highcpa']);
    expect(paidSnap.wasteSuggestions[0].action).toBe('pause');
    expect(paidSnap.wasteSuggestions[1].action).toBe('tighten_targeting');
    expect(paidSnap.estimatedMonthlyWaste).toBe(3600);

    const nerditPicks = pickRelatedCoursesForArticle('nerdit', 'New AI Tools and Python Machine Learning', 5);
    expect(nerditPicks).toHaveLength(5);
    expect(nerditPicks[0].url).toContain('https://nerdit.in/course/');

    const fvPicks = pickRelatedCoursesForArticle('futurevision', 'Python Agentic AI and Power BI', 5);
    expect(fvPicks).toHaveLength(5);
    expect(fvPicks[0].url).toContain('https://futurevisioncomputers.com/');

    const sampleMd = '# Guide\n\nIntro\n\n| Track | Outcome |\n| --- | --- |\n| Python | Agents |\n\n## FAQ\n\nQuestion?';
    const enrichedMd = injectRelatedCoursesMarkdown(sampleMd, 'futurevision', 'Python Agentic AI', 5);
    expect(enrichedMd).toContain('## Related Courses at Future Vision Computers');
    expect(enrichedMd.indexOf('## Related Courses')).toBeLessThan(enrichedMd.indexOf('## FAQ'));
    const safeHtml = markdownToSafeHtml(enrichedMd);
    expect(safeHtml).toContain('<table><thead><tr><th>Track</th>');

    const codeAndLinksMd = [
      '## FastAPI Schema Example',
      '',
      '```python',
      'from fastapi import FastAPI',
      'class CourseInput(BaseModel):',
      '',
      'title: str',
      '',
      'level: str',
      '```',
      '',
      '- **[Python Flask REST API Development](https://nerdit.in/course/flask-123/preview)** — Real backend projects.',
    ].join('\n');
    const blocks = parseArticleMarkdownBlocks(codeAndLinksMd);
    const codeBlock = blocks.find((b) => b.type === 'code');
    expect(codeBlock?.type).toBe('code');
    if (codeBlock?.type === 'code') {
      expect(codeBlock.lang).toBe('python');
      expect(codeBlock.code).toContain('class CourseInput(BaseModel):\n    title: str\n    level: str');
    }
    const htmlWithCodeAndLink = markdownToSafeHtml(codeAndLinksMd);
    expect(htmlWithCodeAndLink).toContain('<pre');
    expect(htmlWithCodeAndLink).toContain('<strong><a href="https://nerdit.in/course/flask-123/preview"');
  });
});

describe('fix 52: each brand links only its own courses', () => {
  const md = '# Python for data jobs\n\nLearn Python, data analytics and AI tools step by step for your first job.';
  const linksOf = (out: string) => [...out.matchAll(/\]\((https?:\/\/[^)]+)\)/g)].map((m) => new URL(m[1]).host);

  it('a Future Vision article links only futurevisioncomputers.com courses', () => {
    const hosts = linksOf(injectRelatedCoursesMarkdown(md, 'futurevision', 'Python data analytics'));
    expect(hosts.length).toBeGreaterThan(0);
    expect(new Set(hosts)).toEqual(new Set(['futurevisioncomputers.com']));
  });

  it('a NerdIT article links only nerdit.in courses', () => {
    const hosts = linksOf(injectRelatedCoursesMarkdown(md, 'nerdit', 'Python data analytics'));
    expect(hosts.length).toBeGreaterThan(0);
    expect(new Set(hosts)).toEqual(new Set(['nerdit.in']));
  });

  it('a brand with no course list gets no course block (never another brand\'s courses)', () => {
    expect(injectRelatedCoursesMarkdown(md, 'akruti-sarees', 'Python data analytics')).toBe(md);
  });
});

describe('article sites per brand (fix 26) and teasers (fix 46)', () => {
  it('Telegraph and Medium are never offered; Dev.to, Hashnode and Gist only to tech brands', async () => {
    const { articleSitesFor, articleTeaserPlatforms, unusedTopicByTitle } = await import('../src/syndication');
    const nerdit = articleSitesFor({ id: 'nerdit' });
    const fv = articleSitesFor({ id: 'futurevision' });
    const akruti = articleSitesFor({ id: 'akruti-sarees' });
    for (const list of [nerdit, fv, akruti]) {
      expect(list).not.toContain('telegraph');
      expect(list).not.toContain('medium');
    }
    expect(nerdit).toEqual(expect.arrayContaining(['devto', 'hashnode', 'gist']));
    expect(fv).toEqual(expect.arrayContaining(['devto', 'hashnode', 'gist']));
    for (const t of ['devto', 'hashnode', 'gist']) expect(akruti).not.toContain(t);
    expect(akruti).toEqual(expect.arrayContaining(['wordpress', 'blogger', 'tumblr']));

    // Fix 46: no Instagram teaser without a cover (it would be a post with no media).
    expect(articleTeaserPlatforms(false, true)).not.toContain('instagram');
    expect(articleTeaserPlatforms(true, true)).toEqual(expect.arrayContaining(['instagram', 'pinterest']));

    // Fix 46: the CLI daily topic compares titles, so a "-YYYYMMDD" slug never hides a used topic.
    expect(unusedTopicByTitle(['Topic A', 'Topic B'], [{ title: 'Topic A', slug: 'topic-a-20261210' }])).toBe('Topic B');
  });
});

describe('article pictures (fix 53)', () => {
  const NOW = '2026-12-12T10:00:00.000Z';
  const md = '# T\n\nIntro.\n\n## First\n\nA.\n\n## Second\n\nB.';
  it('places a visual under its heading, and a story just above the first section', async () => {
    const { placeArticleVisual } = await import('../src/articlePictures');
    const a = placeArticleVisual(md, { url: 'https://x/m1.gif', caption: 'Flow.', anchorHeading: '## Second' }, 0);
    expect(a).toContain('## Second\n\n![Flow.](https://x/m1.gif)\n');
    const b = placeArticleVisual(md, { url: 'https://x/s.gif', caption: 'Why.', anchorHeading: '## First', position: 'before' }, 0);
    expect(b.indexOf('![Why.](https://x/s.gif)')).toBeLessThan(b.indexOf('## First'));
    expect(b.indexOf('![Why.](https://x/s.gif)')).toBeGreaterThan(b.indexOf('Intro.'));
  });

  it('counts only recorded visuals still in the text, and needs the cover and 2 of them', async () => {
    const { articleMotionCount, articlePicturesReady, ARTICLE_PICTURES_REFUSAL } = await import('../src/articlePictures');
    const visuals = [
      { gif: 'https://x/1.gif', png: 'https://x/1.png', style: 'journey' as const, caption: 'a' },
      { gif: 'https://x/2.gif', png: 'https://x/2.png', style: 'chart' as const, caption: 'b' },
    ];
    const withOne = { markdown: `${md}\n\n![a](https://x/1.gif)`, motionVisuals: visuals, coverImageUrl: 'https://x/c.png' };
    expect(articleMotionCount(withOne)).toBe(1);
    expect(articlePicturesReady(withOne)).toBe(false);
    const withTwo = { ...withOne, markdown: `${withOne.markdown}\n![b](https://x/2.gif)` };
    expect(articlePicturesReady(withTwo)).toBe(true);
    expect(articlePicturesReady({ ...withTwo, coverImageUrl: undefined })).toBe(false);
    expect(ARTICLE_PICTURES_REFUSAL).toBe('Add the cover and at least 2 pictures first');
  });

  it('a new article gets one cover-only job tied to it by id, never a second one', async () => {
    const { articleCoverRequest, coverJobNeeded } = await import('../src/articlePictures');
    const req = articleCoverRequest('futurevision', { id: 'art-1', title: ' Power BI Roadmap ', targetKeyword: 'power bi' }, 'uid-1', NOW);
    expect(req).toMatchObject({
      id: 'dr-artcov-art-1',
      kind: 'article_cover',
      articleId: 'art-1',
      brandId: 'futurevision',
      topic: '16:9 Canva Blog Cover: Power BI Roadmap',
      status: 'waiting_for_pc',
    });
    expect(req.captions).toBeUndefined();
    const art = { id: 'art-1', brandId: 'futurevision', title: 'Power BI Roadmap' };
    expect(coverJobNeeded(art, [])).toBe(true);
    expect(coverJobNeeded({ ...art, coverImageUrl: 'https://x/c.png' }, [])).toBe(false);
    expect(coverJobNeeded(art, [req])).toBe(false);
    // A cover queued while drafting (before the article had an id) counts too.
    const drafted = { ...articleCoverRequest('futurevision', { title: 'Power BI Roadmap' }, 'uid-1', NOW), id: 'dr-artcov-x' };
    expect(drafted.articleId).toBeUndefined();
    expect(coverJobNeeded(art, [drafted])).toBe(false);
    // A finished or failed job does not block a new one; another brand's job does not count.
    expect(coverJobNeeded(art, [{ ...req, status: 'failed' }])).toBe(true);
    expect(coverJobNeeded(art, [{ ...req, brandId: 'nerdit' }])).toBe(true);
  });

  it('Make cover finds a cover already waiting for Canva, so it never overwrites it (final review)', async () => {
    const { articleCoverRequest, existingCoverRequest } = await import('../src/articlePictures');
    const req = articleCoverRequest('futurevision', { id: 'art-1', title: 'Power BI Roadmap' }, 'uid-1', NOW);
    const art = { id: 'art-1', brandId: 'futurevision', title: 'Power BI Roadmap' };
    expect(existingCoverRequest(art, [{ ...req, status: 'waiting_for_canva' }])?.id).toBe('dr-artcov-art-1');
    expect(existingCoverRequest(art, [{ ...req, status: 'in_progress' }])?.id).toBe('dr-artcov-art-1');
    expect(existingCoverRequest(art, [{ ...req, status: 'completed' }])).toBeUndefined();
    // pressed while drafting (no id yet): matched by title
    expect(existingCoverRequest({ id: '', brandId: 'futurevision', title: 'power bi roadmap' }, [req])?.id).toBe('dr-artcov-art-1');
  });

  it('deleting an article finds its open cover jobs to delete with it (owner 2026-12-14)', async () => {
    const { articleCoverRequest, coverJobsForDeletedArticle } = await import('../src/articlePictures');
    const req = { ...articleCoverRequest('nerdit', { id: 'art-1', title: 'Agentic AI' }, 'uid-1', NOW), status: 'waiting_for_pc' as const };
    // an old job saved without articleId: matched by its dr-artcov-<articleId> id
    const old = { ...req, id: 'dr-artcov-art-1', articleId: undefined };
    const other = { ...req, id: 'dr-artcov-art-2', articleId: 'art-2' };
    const running = { ...req, id: 'dr-artcov-art-1b', status: 'in_progress' as const };
    const done = { ...req, id: 'dr-artcov-art-1c', status: 'completed' as const };
    const ids = coverJobsForDeletedArticle({ id: 'art-1', brandId: 'nerdit' }, [req, old, other, running, done]).map((r) => r.id);
    expect(ids).toContain(req.id);
    expect(ids).toContain('dr-artcov-art-1');
    expect(ids).not.toContain('dr-artcov-art-2');
    // a job the PC is running now is left alone (the PC skips it: its article is gone); finished ones too
    expect(ids).not.toContain('dr-artcov-art-1b');
    expect(ids).not.toContain('dr-artcov-art-1c');
    expect(coverJobsForDeletedArticle({ id: 'art-1', brandId: 'futurevision' }, [req])).toEqual([]);
  });

  it('a completed cover job sets coverImageUrl on its article', async () => {
    const { articleCoverRequest, coverTargetArticleId } = await import('../src/articlePictures');
    const req = articleCoverRequest('futurevision', { id: 'art-9', title: 'Old title' }, 'uid-1', NOW);
    // By id, even when the article was renamed or is not in the list the browser has loaded.
    expect(coverTargetArticleId(req, [{ id: 'art-1', brandId: 'futurevision', title: 'Old title' }])).toBe('art-9');
    // A request made before the id existed falls back to the title, inside its brand.
    const legacy = { ...req, articleId: undefined };
    const list = [
      { id: 'art-2', brandId: 'nerdit', title: 'Old title' },
      { id: 'art-3', brandId: 'futurevision', title: 'old title ' },
    ];
    expect(coverTargetArticleId(legacy, list)).toBe('art-3');
    expect(coverTargetArticleId(legacy, [])).toBeUndefined();
  });
});

describe('wait for Canva (fix 53 part 5)', () => {
  const req = (id: string, status: DesignRequest['status'], createdAt: string, extra: Partial<DesignRequest> = {}): DesignRequest => ({
    id,
    brandId: 'futurevision',
    topic: `Topic ${id}`,
    format: 'feed',
    status,
    source: 'auto_generate',
    createdBy: 'test',
    createdAt,
    updatedAt: createdAt,
    ...extra,
  }) as DesignRequest;
  const istAt = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00+05:30`);

  it('the oldest waiting design runs first, one at a time, only inside PC hours', () => {
    const list = [
      req('b', 'waiting_for_canva', '2026-12-13T10:00:00Z'),
      req('a', 'waiting_for_canva', '2026-12-12T10:00:00Z'),
      req('c', 'waiting_for_pc', '2026-12-11T10:00:00Z'),
    ];
    expect(nextCanvaWaitingJob(list, istAt('12:00'))?.id).toBe('a');
    expect(nextCanvaWaitingJob(list, istAt('10:30'))).toBeNull();
    expect(nextCanvaWaitingJob(list, istAt('20:00'))).toBeNull();
    // never a second job while one already runs on the PC
    expect(nextCanvaWaitingJob([...list, req('d', 'in_progress', '2026-12-14T05:00:00Z', { jobId: 'job-1' })], istAt('12:00'))).toBeNull();
    expect(nextCanvaWaitingJob([req('x', 'completed', '2026-12-10T10:00:00Z')], istAt('12:00'))).toBeNull();
  });

  it('a cover waiting for Canva counts as queued: no second cover job', () => {
    const waiting = req('dr-artcov-art-1', 'waiting_for_canva', '2026-12-13T10:00:00Z', { kind: 'article_cover', articleId: 'art-1' });
    expect(coverJobNeeded({ id: 'art-1', brandId: 'futurevision', title: 'T' }, [waiting])).toBe(false);
  });

  it('the owner mail names how many designs wait', () => {
    const mail = canvaWaitingMail(3);
    expect(mail.lines.join(' ')).toContain('Canva is not connected on the PC. 3 designs are waiting. Sign in to Canva and they will be made.');
    expect(canvaWaitingMail(1).lines.join(' ')).toContain('1 design is waiting.');
  });
});

describe('Facebook Groups Safe Share Queue helpers', () => {
  it('validates and normalizes Facebook Group URLs strictly', () => {
    expect(normalizeFacebookGroupUrl('https://m.facebook.com/groups/suratjobs?ref=share')).toBe(
      'https://www.facebook.com/groups/suratjobs/',
    );
    expect(normalizeFacebookGroupUrl('facebook.com/groups/123456789/')).toBe(
      'https://www.facebook.com/groups/123456789/',
    );
    expect(normalizeFacebookGroupUrl('https://www.facebook.com/futurevisioncomputer/')).toBeNull();
    expect(normalizeFacebookGroupUrl('https://evil.com/groups/test')).toBeNull();
  });

  it('builds a clean share text with the published Facebook post URL and counts IST daily shares', () => {
    const text = buildFbGroupShareText({
      title: 'Python Reel',
      facebookText: 'Line 1 hook\nLine 2 value\nLine 3 extra',
      instagramCaption: 'IG',
      results: { facebook: { status: 'posted', at: '2026-12-17T10:00:00Z', postUrl: 'https://www.facebook.com/123' } },
    });
    expect(text).toBe('Line 1 hook\nLine 2 value\n\nhttps://www.facebook.com/123');

    const count = countDailyFbGroupShares(
      [
        {
          brandId: 'futurevision',
          fbGroupShares: [
            { groupId: 'g1', groupName: 'G1', sharedAt: '2026-12-17T06:00:00Z', sharedBy: 'u1' },
            { groupId: 'g2', groupName: 'G2', sharedAt: '2026-12-16T06:00:00Z', sharedBy: 'u1' },
          ],
        },
        {
          brandId: 'nerdit',
          fbGroupShares: [{ groupId: 'g3', groupName: 'G3', sharedAt: '2026-12-17T06:00:00Z', sharedBy: 'u1' }],
        },
      ],
      'futurevision',
      '2026-12-17T12:00:00Z',
    );
    expect(count).toBe(1);
  });
});
