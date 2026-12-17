import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrandProfile } from '@brand-studio/shared';

const store = new Map<string, Record<string, unknown>>();

function makeDocRef(path: string) {
  return {
    id: path.split('/').pop() || '',
    path,
    async get() {
      const data = store.get(path);
      return { exists: !!data, id: path.split('/').pop() || '', data: () => data };
    },
    async set(data: Record<string, unknown>) {
      store.set(path, { ...data });
    },
  };
}

function makeQuery(prefix: string, filters: Array<{ field: string; op: string; val: unknown }> = []) {
  return {
    where(field: string, op: string, val: unknown) {
      return makeQuery(prefix, [...filters, { field, op, val }]);
    },
    async get() {
      const docs = [...store.entries()]
        .filter(([k]) => k.startsWith(`${prefix}/`) && k.slice(prefix.length + 1).indexOf('/') === -1)
        .filter(([, data]) =>
          filters.every((f) => {
            const v = data[f.field];
            if (f.op === '==') return v === f.val;
            if (f.op === '>=') return String(v || '') >= String(f.val || '');
            return true;
          }),
        )
        .map(([k, data]) => ({
          id: k.split('/').pop() || '',
          data: () => data,
        }));
      return { docs, empty: docs.length === 0 };
    },
  };
}

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    doc: (p: string) => makeDocRef(p),
    collection: (c: string) => makeQuery(c),
  }),
}));

const { BRAND_STUDIO_MCP_TOOLS, executeBrandMcpTool, handleBrandMcpRequest } = await import('../src/mcp');

beforeEach(() => {
  store.clear();
});

describe('Brand Studio Cloud MCP server', () => {
  it('exposes discovery metadata and all WhatsApp, Enquiry, and Analytics Digest tools on GET', async () => {
    const res = await handleBrandMcpRequest({ method: 'GET' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      server: 'brand-studio-cloud-mcp',
      transport: 'streamable-http',
      isolation: 'strict-per-brand (brands/{brandId}/waChats)',
    });
    const names = BRAND_STUDIO_MCP_TOOLS.map((t) => t.name);
    expect(names).toContain('whatsapp_ask_report');
    expect(names).toContain('whatsapp_search_messages');
    expect(names).toContain('whatsapp_get_followup_report');
    expect(names).toContain('whatsapp_update_followup');
    expect(names).toContain('brand_analytics_digest');
    expect(names).toContain('brand_post_queue');
    expect(names).toContain('brand_post_performance');
    expect(names).toContain('brand_enquiry_sources');
    expect(names).toContain('brand_article_reads');
  });

  it('rejects POST requests missing a valid Bearer token and returns 404 on well-known OAuth probes', async () => {
    const res = await handleBrandMcpRequest({
      method: 'POST',
      headers: {},
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(res.status).toBe(401);

    const wk = await handleBrandMcpRequest({
      method: 'GET',
      path: '/.well-known/oauth-protected-resource',
    });
    expect(wk.status).toBe(404);

    const sseProbe = await handleBrandMcpRequest({
      method: 'GET',
      path: '/api/mcp/bs_mcp_some_token_1234',
      headers: { accept: 'text/event-stream' },
    });
    expect(sseProbe.status).toBe(405);
    expect(sseProbe.headers?.Allow).toBe('POST');

    const notif = await handleBrandMcpRequest({
      method: 'POST',
      path: '/api/mcp',
      headers: {},
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    expect(notif.status).toBe(401);
  });

  it('blocks cross-brand tool calls strictly', async () => {
    const fvBrand = { id: 'futurevision', name: 'Future Vision' } as BrandProfile;
    await expect(
      executeBrandMcpTool(fvBrand, 'whatsapp_list_chats', { brandId: 'nerdit' }),
    ).rejects.toThrow(/isolated strictly to brand "futurevision"/i);
    await expect(
      executeBrandMcpTool(fvBrand, 'brand_analytics_digest', { brandId: 'nerdit' }),
    ).rejects.toThrow(/isolated strictly to brand "futurevision"/i);
    await expect(
      executeBrandMcpTool(fvBrand, 'brand_post_queue', { brandId: 'nerdit' }),
    ).rejects.toThrow(/isolated strictly to brand "futurevision"/i);
    await expect(
      executeBrandMcpTool(fvBrand, 'brand_post_performance', { brandId: 'nerdit' }),
    ).rejects.toThrow(/isolated strictly to brand "futurevision"/i);
    await expect(
      executeBrandMcpTool(fvBrand, 'brand_enquiry_sources', { brandId: 'nerdit' }),
    ).rejects.toThrow(/isolated strictly to brand "futurevision"/i);
    await expect(
      executeBrandMcpTool(fvBrand, 'brand_article_reads', { brandId: 'nerdit' }),
    ).rejects.toThrow(/isolated strictly to brand "futurevision"/i);
  });

  it('serves brand_analytics_digest via tools/call and resources/read using cached Firestore docs', async () => {
    const nowIso = new Date().toISOString();
    const token = 'bs_mcp_futurevision_test_token_12345';
    store.set('brands/futurevision', {
      name: 'Future Vision',
      slug: 'futurevision',
      monthlyPackage: { postsTarget: 20, reelsTarget: 8, articlesTarget: 4 },
    });
    store.set('brands/futurevision/integrationSecrets/mcp', { mcpToken: token });
    store.set('brands/futurevision/meta/learnReport', {
      enough: true,
      posts: 24,
      avgScore: 9.2,
      byPattern: [{ key: 'mistake', posts: 5, avgScore: 14.1 }],
      updatedAt: nowIso,
    });
    store.set('brands/futurevision/meta/askSignals', {
      commentCount: 6,
      signals: [{ kind: 'fees', count: 4, examples: ['Course fees?'] }],
      updatedAt: nowIso,
    });
    store.set('brands/futurevision/meta/audience', {
      cities: [{ name: 'Surat', value: 240 }],
      onlineHours: [19, 20, 11],
      fetchedAt: nowIso,
    });
    store.set('brands/futurevision/analyticsReports/trackingAudit', {
      brandId: 'futurevision',
      websiteUrl: 'https://futurevisioncomputers.com',
      auditedAt: nowIso,
      score: 90,
      grade: 'A',
      detected: {
        metaPixelIds: ['11111111'],
        ga4Ids: ['G-FV1234'],
        gtmIds: [],
        googleAdsIds: [],
        hasCanonical: true,
        hasWhatsappCta: true,
        hasLeadForm: true,
      },
      checks: [],
      recommendations: [],
    });

    const listRes = await handleBrandMcpRequest({
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: { jsonrpc: '2.0', id: 1, method: 'resources/list' },
    });
    expect(listRes.status).toBe(200);
    const resources = (listRes.body as { result: { resources: { uri: string }[] } }).result.resources;
    expect(resources.map((r) => r.uri)).toContain('brand://futurevision/analytics/digest');

    const callRes = await handleBrandMcpRequest({
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'brand_analytics_digest',
          arguments: { period_days: 30, section: 'audience_creative' },
        },
      },
    });
    expect(callRes.status).toBe(200);
    expect(callRes.audit).toMatchObject({ kind: 'tool_call', brandId: 'futurevision', tool: 'brand_analytics_digest', ok: true });
    const contentText = (callRes.body as { result: { content: { text: string }[] } }).result.content[0].text;
    const parsed = JSON.parse(contentText) as Record<string, unknown>;
    expect(parsed.brandId).toBe('futurevision');
    expect(parsed.section).toBe('audience_creative');
    expect((parsed.audienceCreative as { learnReport: { avgScore: number } }).learnReport.avgScore).toBe(9.2);
    expect((parsed.audienceCreative as { audience: { cities: { name: string }[] } }).audience.cities[0].name).toBe('Surat');
    expect(parsed.overview).toBeUndefined();

    const readRes = await handleBrandMcpRequest({
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'resources/read',
        params: { uri: 'brand://futurevision/analytics/digest' },
      },
    });
    expect(readRes.status).toBe(200);
    const resText = (readRes.body as { result: { contents: { text: string }[] } }).result.contents[0].text;
    const resParsed = JSON.parse(resText) as Record<string, unknown>;
    expect(resParsed.section).toBe('all');
    expect(resParsed.overview).toBeDefined();
    expect(resParsed.paidAndTracking).toBeDefined();
    expect(resParsed.funnelAndTrends).toBeDefined();
  });
});
