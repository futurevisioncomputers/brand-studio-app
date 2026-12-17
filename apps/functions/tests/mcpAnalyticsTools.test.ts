import { describe, expect, it } from 'vitest';
import type {
  BrandArticle,
  BrandProfile,
  DesignRequest,
  Enquiry,
  HistoryPost,
  SocialPost,
  TrackedLink,
} from '@brand-studio/shared';
import {
  buildPostPerformanceSummary,
  buildPostQueueReport,
  computeEnquirySources,
  fetchGa4ArticleReports,
  formatArticleReadsOutput,
  queryPostPerformanceSummary,
  type ArticleReadsSummaryDoc,
} from '../src/mcpAnalyticsTools';
import { parseWhatsAppCloudWebhook } from '../src/whatsapp';

const BRAND = {
  id: 'futurevision',
  name: 'Future Vision',
} as BrandProfile;

describe('Tool 3: brand_post_queue', () => {
  it('maps statuses, detects waitingOn reasons, and masks secrets in errors', () => {
    const nowIso = '2026-12-17T12:00:00.000Z';
    const posts: SocialPost[] = [
      {
        id: 'p1',
        brandId: 'futurevision',
        title: 'Waiting Canva Post',
        format: 'reel',
        status: 'pending',
        platforms: ['instagram'],
        designRequestId: 'dr1',
        instagramCaption: 'Cap',
        facebookText: '',
        linkedinText: '',
        mediaUrls: [],
        results: {},
        createdBy: 'u1',
        createdAt: '2026-12-16T10:00:00.000Z',
        updatedAt: '2026-12-16T10:00:00.000Z',
      },
      {
        id: 'p2',
        brandId: 'futurevision',
        title: 'Failed Post',
        format: 'feed',
        status: 'failed',
        platforms: ['facebook'],
        instagramCaption: '',
        facebookText: 'FB',
        linkedinText: '',
        mediaUrls: ['https://example.com/1.png'],
        results: {
          facebook: {
            status: 'failed',
            error: 'Graph error access_token=EAAGsecret1234567890 failed',
            at: '2026-12-16T11:00:00.000Z',
          },
        },
        createdBy: 'u1',
        createdAt: '2026-12-16T10:00:00.000Z',
        updatedAt: '2026-12-16T11:00:00.000Z',
      },
    ];
    const articles: BrandArticle[] = [
      {
        id: 'a1',
        brandId: 'futurevision',
        title: 'Waiting Live Guide',
        slug: 'waiting-live-guide',
        kind: 'guide',
        targetKeyword: 'python',
        secondaryKeywords: [],
        researchSources: [],
        markdown: 'Body',
        status: 'waiting_live',
        syndicationLinks: {},
        createdBy: 'u1',
        createdAt: '2026-12-16T08:00:00.000Z',
        updatedAt: '2026-12-16T09:00:00.000Z',
      },
    ];
    const designRequests: DesignRequest[] = [
      {
        id: 'dr1',
        brandId: 'futurevision',
        topic: 'Agentic AI',
        format: 'reel',
        targetKeyword: 'ai',
        status: 'waiting_for_canva',
        source: 'daily_post',
        createdBy: 'u1',
        createdAt: '2026-12-16T08:00:00.000Z',
        updatedAt: '2026-12-16T08:00:00.000Z',
      },
    ];

    const report = buildPostQueueReport(BRAND, { posts, articles, designRequests }, { nowIso });
    expect(report.postCountsByStatus).toEqual({ drafted: 1, failed: 1 });
    expect(report.articleCountsByStatus).toEqual({ scheduled: 1 });
    const p1 = report.items.find((x) => x.id === 'p1')!;
    const p2 = report.items.find((x) => x.id === 'p2')!;
    const a1 = report.items.find((x) => x.id === 'a1')!;
    expect(p1.waitingOn).toBe('Canva sign-in on PC');
    expect(a1.waitingOn).toBe('website going live');
    expect(JSON.stringify(p2)).not.toContain('EAAGsecret1234567890');
    expect(JSON.stringify(p2)).toContain('***');
  });
});

describe('Tool 1: brand_post_performance', () => {
  it('deduplicates by platform postId, omits outlier below 10 prior posts, and flags >=3x outliers once >=10 exist', () => {
    const nowIso = '2026-12-17T12:00:00.000Z';
    const history: HistoryPost[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `futurevision_instagram_ig-${idx}`,
      brandId: 'futurevision',
      platform: 'instagram',
      mediaId: `ig-${idx}`,
      type: 'reel',
      postedAt: new Date(Date.parse('2026-11-01T10:00:00Z') + idx * 86_400_000).toISOString(),
      captionHead: `Earlier reel #${idx}\nSecond line`,
      permalink: `https://instagram.com/reel/ig-${idx}`,
      likes: 20,
      comments: 2,
      shares: 4,
      saves: 6,
      reach: 500,
      views: 1000,
      avgWatchSec: 9.5,
      syncedAt: nowIso,
    }));

    // Same post ig-9 in socialPosts + a new 4x outlier reel
    const socialPosts: SocialPost[] = [
      {
        id: 'sp-dup',
        brandId: 'futurevision',
        title: 'Dup Reel',
        format: 'reel',
        status: 'posted',
        platforms: ['instagram'],
        instagramCaption: 'Earlier reel #9',
        facebookText: '',
        linkedinText: '',
        mediaUrls: ['https://example.com/v.mp4'],
        results: {
          instagram: {
            status: 'posted',
            postId: 'ig-9',
            postUrl: 'https://instagram.com/reel/ig-9',
            at: history[9].postedAt,
            insights: { reach: 500, views: 1000, likes: 20, comments: 2, shares: 4, saves: 6 },
          },
        },
        createdBy: 'u1',
        createdAt: history[9].postedAt,
        updatedAt: history[9].postedAt,
      },
      {
        id: 'sp-outlier',
        brandId: 'futurevision',
        title: 'Big Outlier',
        format: 'reel',
        status: 'posted',
        platforms: ['instagram'],
        instagramCaption: 'Viral Python Trick\nBody',
        facebookText: '',
        linkedinText: '',
        mediaUrls: ['https://example.com/v2.mp4'],
        results: {
          instagram: {
            status: 'posted',
            postId: 'ig-outlier',
            postUrl: 'https://instagram.com/reel/ig-outlier',
            at: '2026-12-15T10:00:00.000Z',
            insights: { reach: 2000, views: 4000, likes: 200, comments: 20, shares: 60, saves: 100 },
          },
        },
        createdBy: 'u1',
        createdAt: '2026-12-15T09:00:00.000Z',
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    ];

    const summary = buildPostPerformanceSummary('futurevision', socialPosts, history, nowIso);
    // 10 history + 1 outlier (ig-9 deduplicated, not 12!)
    expect(summary.rows).toHaveLength(11);

    const out = queryPostPerformanceSummary(summary, { daysBack: 60, platform: 'instagram', format: 'reel', nowIso });
    expect(out.outliersCount).toBe(1);
    const top = out.posts[0];
    expect(top.captionFirstLine).toBe('Viral Python Trick');
    expect(top.outlierScore).toBe(4);
    expect(top.outlierLabel).toBe('outlier');

    const early = out.posts.find((p) => p.captionFirstLine === 'Earlier reel #0')!;
    expect(early.outlierScore).toBeUndefined();
    expect(early.outlierNote).toMatch(/Fewer than 10/);
    expect(out.baselineByFormat.reel.medianViews).toBe(1000);
  });
});

describe('Tool 4: brand_enquiry_sources & WhatsApp referral parsing', () => {
  it('extracts Click-to-WhatsApp referral metadata from Cloud webhook without losing text', () => {
    const parsed = parseWhatsAppCloudWebhook({
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: 'pn-123' },
                contacts: [{ wa_id: '919876543210', profile: { name: 'Rohan' } }],
                messages: [
                  {
                    id: 'wamid-1',
                    from: '919876543210',
                    timestamp: '1797500000',
                    type: 'text',
                    text: { body: 'Send Python fees' },
                    referral: {
                      source_type: 'ad',
                      source_id: 'ad-999',
                      source_url: 'https://fb.me/ad-999',
                      headline: 'Python Surat Batch Ad',
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0].referral).toEqual({
      sourceType: 'ad',
      sourceId: 'ad-999',
      sourceUrl: 'https://fb.me/ad-999',
      headline: 'Python Surat Batch Ad',
    });
  });

  it('aggregates enquiries by post, ad, and channel with zero PII', () => {
    const nowIso = '2026-12-17T12:00:00.000Z';
    const posts: SocialPost[] = [
      {
        id: 'p-1',
        brandId: 'futurevision',
        title: 'Python Reel',
        format: 'reel',
        status: 'posted',
        platforms: ['instagram'],
        instagramCaption: 'Python in 4 Months',
        facebookText: '',
        linkedinText: '',
        mediaUrls: [],
        results: { instagram: { status: 'posted', postUrl: 'https://instagram.com/reel/p1', at: nowIso } },
        createdBy: 'u1',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    const links: TrackedLink[] = [
      {
        code: 'py1',
        brandId: 'futurevision',
        label: 'Python',
        postId: 'p-1',
        platform: 'instagram',
        targetType: 'whatsapp',
        destinationUrl: 'https://futurevisioncomputers.com/python',
        utmCampaign: 'py',
        clicks: 40,
        createdAt: nowIso,
      },
    ];
    const enquiries: Enquiry[] = [
      {
        id: 'e1',
        brandId: 'futurevision',
        source: 'link_in_bio',
        sourcePostId: 'p-1',
        platform: 'instagram',
        customerName: 'DO_NOT_LEAK_NAME',
        contact: '+919999911111',
        message: 'DO_NOT_LEAK_MSG',
        matchedKeywords: ['python'],
        status: 'converted',
        createdAt: '2026-12-15T10:00:00.000Z',
        updatedAt: '2026-12-15T12:00:00.000Z',
      },
      {
        id: 'e2',
        brandId: 'futurevision',
        source: 'whatsapp_cloud',
        sourceAdId: 'ad-999',
        sourceAdName: 'Python Ad',
        customerName: 'OTHER_NAME',
        contact: 'other@example.com',
        message: 'OTHER_MSG',
        matchedKeywords: [],
        status: 'contacted',
        createdAt: '2026-12-16T10:00:00.000Z',
        updatedAt: '2026-12-16T11:00:00.000Z',
      },
      {
        id: 'e3',
        brandId: 'futurevision',
        source: 'whatsapp_scanner',
        customerName: 'THIRD_NAME',
        contact: '+918888822222',
        message: 'THIRD_MSG',
        matchedKeywords: [],
        status: 'new',
        createdAt: '2026-12-16T11:00:00.000Z',
        updatedAt: '2026-12-16T11:00:00.000Z',
      },
    ];

    const res = computeEnquirySources(BRAND, { enquiries, posts, trackedLinks: links }, { daysBack: 30, groupBy: 'post', nowIso });
    expect(res.totals).toEqual({ enquiries: 3, contacted: 2, converted: 1, conversionRate: 33.3 });
    expect(res.topPosts[0]).toMatchObject({ postId: 'p-1', enquiries: 1, converted: 1, clicks: 40, clicksPerEnquiry: 40 });
    expect(res.topAds[0]).toMatchObject({ adId: 'ad-999', adOrCampaignName: 'Python Ad', enquiries: 1, contacted: 1 });
    expect(res.unknownSource.count).toBe(1);

    const raw = JSON.stringify(res);
    expect(raw).not.toContain('DO_NOT_LEAK');
    expect(raw).not.toContain('+919999911111');
    expect(raw).not.toContain('other@example.com');
  });
});

describe('Tool 2: brand_article_reads', () => {
  it('parses GA4 page & source/medium reports and combines with live articles + cross-post stats', async () => {
    const fakeFetch = async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as { dimensions?: Array<{ name: string }> };
      const isSourceReport = (body.dimensions ?? []).some((d) => d.name === 'sessionSourceMedium');
      return new Response(
        JSON.stringify(
          isSourceReport
            ? {
                rows: [
                  { dimensionValues: [{ value: '/blog/python-guide' }, { value: 'google / organic' }], metricValues: [{ value: '120' }] },
                  { dimensionValues: [{ value: '/blog/python-guide' }, { value: 'chatgpt / referral' }], metricValues: [{ value: '30' }] },
                ],
              }
            : {
                rows: [
                  {
                    dimensionValues: [{ value: '/blog/python-guide' }],
                    metricValues: [{ value: '150' }, { value: '110' }, { value: '13200' }, { value: '0.72' }],
                  },
                ],
              },
        ),
        { status: 200 },
      );
    };

    const ga = await fetchGa4ArticleReports('434312460', 'tok', 28, ['/blog/python-guide'], fakeFetch as never);
    expect(ga.searchViewsTotal).toBe(120);
    expect(ga.allGa4ArticleViews).toBe(150);
    expect(ga.pagesByPath['/blog/python-guide'].avgEngagementSec).toBe(120);

    const summary: ArticleReadsSummaryDoc = {
      brandId: 'futurevision',
      generatedAt: '2026-12-17T12:00:00.000Z',
      ga4PropertyId: '434312460',
      ga4Status: 'connected',
      daysWindow: 28,
      ...ga,
    };
    const articles: BrandArticle[] = [
      {
        id: 'art-1',
        brandId: 'futurevision',
        title: 'Python Guide 2027',
        slug: 'python-guide',
        canonicalUrl: 'https://futurevisioncomputers.com/blog/python-guide/',
        kind: 'guide',
        targetKeyword: 'python surat',
        secondaryKeywords: [],
        researchSources: [],
        markdown: 'Body',
        status: 'syndicated',
        syndicationLinks: { devto: 'https://dev.to/fv/python' },
        syndicationMeta: { devto: { status: 'posted', stats: { views: 85, likes: 4, comments: 1 } } },
        createdBy: 'u1',
        createdAt: '2026-12-10T08:00:00.000Z',
        updatedAt: '2026-12-10T09:00:00.000Z',
      },
    ];
    const trackedLinks: TrackedLink[] = [
      {
        code: 'art1',
        brandId: 'futurevision',
        label: 'Python Guide',
        targetType: 'url',
        destinationUrl: 'https://futurevisioncomputers.com/blog/python-guide/',
        utmCampaign: 'art1',
        clicks: 18,
        createdAt: '2026-12-10T09:00:00.000Z',
      },
    ];

    const out = formatArticleReadsOutput(BRAND, articles, trackedLinks, summary);
    expect(out.totals.totalArticlePageViews).toBe(150);
    expect(out.totals.searchSharePct).toBe(80);
    expect(out.articles[0]).toMatchObject({
      title: 'Python Guide 2027',
      pageViews: 150,
      visitors: 110,
      avgEngagementSec: 120,
      engagementRatePct: 72,
      trackedLinkClicks: 18,
    });
    expect(out.articles[0].topSources[0]).toEqual({ sourceMedium: 'google / organic', views: 120 });
    expect(out.articles[0].crossPostStats.devto).toEqual({ views: 85, likes: 4, comments: 1 });
  });
});
