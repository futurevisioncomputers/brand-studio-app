import { describe, expect, it } from 'vitest';
import type {
  BrandArticle,
  BrandProfile,
  Enquiry,
  PaidPerformanceSnapshot,
  SocialConnectionSummary,
  SocialPost,
  TrackedLink,
  TrackingAuditResult,
} from '@brand-studio/shared';
import {
  buildMcpDigestDoc,
  formatAnalyticsDigestOutput,
  recentIstMonthKeys,
} from '../src/analyticsDigest';

const BASE_BRAND = {
  id: 'futurevision',
  name: 'Future Vision',
  slug: 'futurevision',
  monthlyPackage: { postsTarget: 20, reelsTarget: 8, articlesTarget: 4 },
} as unknown as BrandProfile;

describe('recentIstMonthKeys', () => {
  it('rolls back cleanly across year boundary in IST', () => {
    expect(recentIstMonthKeys(4, '2027-01-15T10:00:00.000Z')).toEqual([
      '2027-01',
      '2026-12',
      '2026-11',
      '2026-10',
    ]);
  });
});

describe('buildMcpDigestDoc & formatAnalyticsDigestOutput', () => {
  const nowIso = '2026-12-17T12:00:00.000Z';

  const posts: SocialPost[] = [
    {
      id: 'p-curr',
      brandId: 'futurevision',
      title: 'Curr Reel',
      format: 'reel',
      status: 'posted',
      platforms: ['instagram'],
      instagramCaption: 'Hook 1',
      facebookText: '',
      linkedinText: '',
      mediaUrls: ['https://example.com/1.mp4'],
      scheduledAt: '2026-12-10T10:00:00.000Z',
      results: {
        instagram: {
          status: 'posted',
          at: '2026-12-10T10:01:00.000Z',
          insights: { reach: 2000, views: 3000, likes: 100, comments: 10, shares: 20, saves: 30 },
        },
      },
      createdBy: 'u1',
      createdAt: '2026-12-09T10:00:00.000Z',
      updatedAt: '2026-12-10T10:01:00.000Z',
    },
    {
      id: 'p-prev',
      brandId: 'futurevision',
      title: 'Prev Carousel',
      format: 'carousel',
      status: 'posted',
      platforms: ['instagram'],
      instagramCaption: 'Hook 0',
      facebookText: '',
      linkedinText: '',
      mediaUrls: ['https://example.com/0.png'],
      scheduledAt: '2026-11-05T10:00:00.000Z',
      results: {
        instagram: {
          status: 'posted',
          at: '2026-11-05T10:01:00.000Z',
          insights: { reach: 1000, views: 1200, likes: 50, comments: 5, shares: 5, saves: 10 },
        },
      },
      createdBy: 'u1',
      createdAt: '2026-11-04T10:00:00.000Z',
      updatedAt: '2026-11-05T10:01:00.000Z',
    },
  ];

  const articles: BrandArticle[] = [
    {
      id: 'a-held',
      brandId: 'futurevision',
      title: 'Held Article',
      slug: 'held-article',
      kind: 'guide',
      targetKeyword: 'python surat',
      secondaryKeywords: [],
      researchSources: [],
      markdown: 'Body',
      status: 'proposed',
      factCheckStatus: 'held',
      syndicationLinks: {},
      createdBy: 'u1',
      createdAt: '2026-12-11T08:00:00.000Z',
      updatedAt: '2026-12-11T08:00:00.000Z',
    },
    {
      id: 'a-live',
      brandId: 'futurevision',
      title: 'Live Article',
      slug: 'live-article',
      kind: 'guide',
      targetKeyword: 'tally surat',
      secondaryKeywords: [],
      researchSources: [],
      markdown: 'Body',
      status: 'published_site',
      syndicationLinks: {},
      createdBy: 'u1',
      createdAt: '2026-12-08T08:00:00.000Z',
      updatedAt: '2026-12-09T08:00:00.000Z',
    },
  ];

  const trackedLinks: TrackedLink[] = [
    {
      code: 'fv1',
      brandId: 'futurevision',
      label: 'Python Course',
      platform: 'instagram',
      targetType: 'whatsapp',
      destinationUrl: 'https://futurevisioncomputers.com',
      utmCampaign: 'fv-1',
      clicks: 45,
      referrerCounts: { chatgpt: 12, perplexity: 3, google: 20, direct: 10 },
      createdAt: '2026-12-01T08:00:00.000Z',
    },
  ];

  const enquiries: Enquiry[] = [
    {
      id: 'e1',
      brandId: 'futurevision',
      source: 'whatsapp_cloud',
      platform: 'instagram',
      customerName: 'Secret Student Name',
      contact: '+919999999999',
      message: 'Private fee enquiry message',
      matchedKeywords: ['fees'],
      status: 'converted',
      createdAt: '2026-12-12T08:00:00.000Z',
      updatedAt: '2026-12-12T09:00:00.000Z',
    },
    {
      id: 'e2',
      brandId: 'futurevision',
      source: 'web_form',
      customerName: 'Another Name',
      contact: 'secret@example.com',
      message: 'Another private message',
      matchedKeywords: [],
      status: 'new',
      createdAt: '2026-12-13T08:00:00.000Z',
      updatedAt: '2026-12-13T08:00:00.000Z',
    },
    {
      id: 'e-prev',
      brandId: 'futurevision',
      source: 'web_form',
      customerName: 'Old Name',
      contact: '+918888888888',
      message: 'Old private message',
      matchedKeywords: [],
      status: 'lost',
      createdAt: '2026-11-01T08:00:00.000Z',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
  ];

  const dailyLinkClicks = [
    { brandId: 'futurevision', code: 'fv1', date: '2026-12-10', clicks: 30 },
    { brandId: 'futurevision', code: 'fv1', date: '2026-11-02', clicks: 15 },
  ];

  const connections: SocialConnectionSummary[] = [
    { platform: 'instagram', connected: true, expiresAt: '2026-12-20T00:00:00.000Z' },
  ];

  const paidSnapshot: PaidPerformanceSnapshot = {
    brandId: 'futurevision',
    periodDays: 30,
    currency: 'INR',
    generatedAt: '2026-12-01T00:00:00.000Z', // > 7d old -> stale
    blended: {
      totalSpend: 5000,
      totalConversions: 10,
      totalConversionValue: 25000,
      offlineConvertedEnquiries: 1,
      blendedCpa: 500,
      blendedRoas: 5,
      totalSessions: 800,
      ga4KeyEvents: 15,
    },
    channels: [],
    wasteSuggestions: [
      {
        campaignId: 'c1',
        channel: 'meta_ads',
        name: 'Broad Awareness',
        type: 'campaign',
        spend: 1200,
        clicks: 40,
        conversions: 0,
        action: 'pause',
        reason: 'Spent INR 1200 with 0 conversions.',
        estimatedSavings: 1200,
      },
    ],
    estimatedMonthlyWaste: 1200,
    warnings: [],
  };

  const trackingAudit: TrackingAuditResult = {
    brandId: 'futurevision',
    websiteUrl: 'https://futurevisioncomputers.com',
    auditedAt: '2026-12-16T00:00:00.000Z',
    score: 85,
    grade: 'A',
    detected: {
      metaPixelIds: ['1234567890'],
      ga4Ids: ['G-TEST1234'],
      gtmIds: ['GTM-TEST'],
      googleAdsIds: [],
      hasCanonical: true,
      hasWhatsappCta: true,
      hasLeadForm: true,
    },
    checks: [],
    recommendations: [],
  };

  it('computes period-over-period deltas, package quota, AI referrers, and token alerts', () => {
    const doc = buildMcpDigestDoc(
      BASE_BRAND,
      { posts, articles, trackedLinks, enquiries, dailyLinkClicks, connections, paidSnapshot },
      nowIso,
    );
    const w30 = doc.windows['30'];
    expect(doc.monthKey).toBe('2026-12');
    expect(doc.packageQuota.reels).toEqual({ used: 1, target: 8 });
    expect(doc.packageQuota.articles).toEqual({ used: 2, target: 4 });
    expect(w30.scorecard.totalReach).toEqual({ current: 2000, previous: 1000, deltaPct: 100 });
    expect(w30.scorecard.totalClicks).toEqual({ current: 30, previous: 15, deltaPct: 100 });
    expect(w30.scorecard.aiReferrerClicks).toBe(15);
    expect(w30.scorecard.totalEnquiries).toEqual({ current: 2, previous: 1, deltaPct: 100 });
    expect(w30.scorecard.conversionRate).toEqual({ current: 50, previous: 0, deltaPts: 50 });
    expect(w30.scorecard.totalSpend).toBe(5000);
    expect(w30.expiringTokens).toEqual([{ platform: 'instagram', daysLeft: 3 }]);
    expect(w30.alerts.some((a) => a.includes('held by numeric fact guard'))).toBe(true);
  });

  it('slices sections cleanly, marks stale paid snapshots, and leaks zero PII', () => {
    const digest = buildMcpDigestDoc(
      BASE_BRAND,
      { posts, articles, trackedLinks, enquiries, dailyLinkClicks, connections, paidSnapshot },
      nowIso,
    );

    const overviewOnly = formatAnalyticsDigestOutput({
      brand: BASE_BRAND,
      periodDays: 30,
      section: 'overview',
      digest,
      paidSnapshot,
      trackingAudit,
      nowIso,
    });
    expect(overviewOnly.overview).toBeDefined();
    expect(overviewOnly.audienceCreative).toBeUndefined();
    expect(overviewOnly.paidAndTracking).toBeUndefined();
    expect(overviewOnly.funnelAndTrends).toBeUndefined();

    const allOut = formatAnalyticsDigestOutput({
      brand: BASE_BRAND,
      periodDays: 30,
      section: 'all',
      digest,
      learnReport: { enough: true, posts: 12, avgScore: 8.4, updatedAt: nowIso },
      askSignals: { commentCount: 4, signals: [{ kind: 'fees', count: 3, examples: ['fees kitni hai?'] }], updatedAt: nowIso },
      audience: { cities: [{ name: 'Surat', value: 120 }], onlineHours: [19, 20, 11], fetchedAt: nowIso },
      paidSnapshot,
      trackingAudit,
      monthlySnapshots: [{ month: '2026-12', totalReach: 2000, totalEnquiries: 2 }],
      nowIso,
    });

    const serialized = JSON.stringify(allOut);
    expect(serialized).not.toContain('Secret Student Name');
    expect(serialized).not.toContain('+919999999999');
    expect(serialized).not.toContain('secret@example.com');
    expect(serialized).not.toContain('Private fee enquiry message');
    expect((allOut.paidAndTracking as { paidSnapshot: { stale: boolean } }).paidSnapshot.stale).toBe(true);
    expect((allOut.paidAndTracking as { trackingAudit: { stale: boolean } }).trackingAudit.stale).toBe(false);
  });
});
