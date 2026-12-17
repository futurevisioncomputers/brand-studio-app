import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditEntry } from '@brand-studio/shared';

const store = new Map<string, Record<string, unknown>>();

function makeDocRef(path: string) {
  return {
    id: path.split('/').pop() || '',
    path,
    collection(sub: string) {
      return makeQuery(`${path}/${sub}`);
    },
    async get() {
      const data = store.get(path);
      return { exists: !!data, id: path.split('/').pop() || '', data: () => data };
    },
    async set(data: Record<string, unknown>) {
      store.set(path, { ...data });
    },
  };
}

function makeQuery(prefix: string, filters: Array<{ field: string; op: string; val: unknown }> = [], orderDesc = false, max = 500) {
  const q = {
    where(field: string, op: string, val: unknown) {
      return makeQuery(prefix, [...filters, { field, op, val }], orderDesc, max);
    },
    orderBy(_field: string, dir?: string) {
      return makeQuery(prefix, filters, dir === 'desc', max);
    },
    limit(n: number) {
      return makeQuery(prefix, filters, orderDesc, n);
    },
    doc(id: string) {
      return makeDocRef(`${prefix}/${id}`);
    },
    collection(sub: string) {
      return makeQuery(`${prefix}/${sub}`);
    },
    async get() {
      let docs = [...store.entries()]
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
      if (orderDesc) {
        docs = docs.sort((a, b) => Number(b.data().atMs ?? 0) - Number(a.data().atMs ?? 0));
      }
      docs = docs.slice(0, max);
      return { docs, empty: docs.length === 0 };
    },
  };
  return q;
}

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    doc: (p: string) => makeDocRef(p),
    collection: (c: string) => makeQuery(c),
  }),
}));

const { summarizeActivityEntries, buildSystemRecommendations } = await import('../src/mcpLogReport');
const { handleBrandMcpRequest } = await import('../src/mcp');

beforeEach(() => {
  store.clear();
});

describe('MCP log, error & usage report helpers', () => {
  it('groups recurring errors, computes tool health, and omits PII for brand tokens', () => {
    const base: Omit<AuditEntry, 'at' | 'atMs' | 'event' | 'label' | 'result'> = {
      category: 'tools',
      actorKind: 'user',
      actorEmail: 'secret@example.com',
      ip: '1.2.3.4',
      deviceId: 'abc123',
      brandId: 'nerdit',
      source: 'pc',
    };
    const rows: Array<{ id: string; entry: AuditEntry }> = [
      {
        id: '1',
        entry: {
          ...base,
          at: '2026-12-17T10:00:00.000Z',
          atMs: 1000,
          event: 'tool.failed',
          label: 'Canva failed',
          result: 'failed',
          error: 'Quota exceeded on request 99999',
          details: { tool: 'canva', ms: 1200 },
        },
      },
      {
        id: '2',
        entry: {
          ...base,
          at: '2026-12-17T11:00:00.000Z',
          atMs: 2000,
          event: 'tool.failed',
          label: 'Canva failed',
          result: 'failed',
          error: 'Quota exceeded on request 88888',
          details: { tool: 'canva', ms: 1800 },
        },
      },
      {
        id: '3',
        entry: {
          ...base,
          at: '2026-12-17T12:00:00.000Z',
          atMs: 3000,
          event: 'tool.called',
          label: 'Canva returned',
          result: 'ok',
          details: { tool: 'canva', ms: 900 },
        },
      },
    ];

    const brandView = summarizeActivityEntries(rows, {
      brandId: 'nerdit',
      days: 7,
      section: 'errors',
      limit: 20,
      includeActorDetails: false,
    });

    expect(brandView.summary.totalEvents).toBe(3);
    expect(brandView.summary.failedCount).toBe(2);
    expect(brandView.summary.topErrors).toHaveLength(1);
    expect(brandView.summary.topErrors[0].count).toBe(2);
    expect(brandView.summary.topErrors[0].avgMs).toBe(1500);
    expect(brandView.summary.toolHealth[0]).toMatchObject({ tool: 'canva', calls: 3, ok: 1, failed: 2, successRatePct: 33 });
    expect(JSON.stringify(brandView)).not.toContain('secret@example.com');
    expect(JSON.stringify(brandView)).not.toContain('1.2.3.4');

    const adminView = summarizeActivityEntries(rows, {
      brandId: 'nerdit',
      days: 7,
      section: 'errors',
      limit: 20,
      includeActorDetails: true,
    });
    expect((adminView as { entries: Array<{ actor?: string; ip?: string }> }).entries[0]).toMatchObject({
      actor: 'secret@example.com',
      ip: '1.2.3.4',
    });
  });

  it('builds recommendations from usage limits, provider cooldowns, and recurring errors', () => {
    const recs = buildSystemRecommendations({
      usageStatuses: [{ id: 'firestore_reads', label: 'Database reads', level: 'warn', pct: 84 }],
      providerHealth: { gemini: { status: 'cooldown', consecutiveFailures: 3, lastError: '429 rate limit' } },
      topErrors: [
        {
          event: 'tool.failed',
          label: 'Canva failed',
          category: 'tools',
          result: 'failed',
          error: 'Not signed in',
          count: 4,
          lastAt: '2026-12-17T12:00:00Z',
          lastAtIst: '17 Dec 2026, 5:30 PM',
        },
      ],
    });
    expect(recs).toHaveLength(3);
    expect(recs[0]).toContain('84%');
    expect(recs[1]).toContain('gemini');
    expect(recs[2]).toContain('4x');
  });

  it('isolates per-brand MCP tokens from admin_usage_and_error_report while allowing Admin MCP tokens', async () => {
    const brandToken = 'bs_mcp_nerdit_token_1234567890';
    const adminToken = 'bs_admin_mcp_token_1234567890';
    const nowMs = Date.now();

    store.set('brands/nerdit', { name: 'NERDIT', slug: 'nerdit' });
    store.set('brands/nerdit/integrationSecrets/mcp', { mcpToken: brandToken });
    store.set('brands/futurevision', { name: 'Future Vision', slug: 'futurevision' });
    store.set('brands/futurevision/integrationSecrets/mcp', { mcpToken: 'bs_mcp_fv_other_1234567890' });
    store.set('systemSecrets/adminMcp', { mcpToken: adminToken });
    store.set('platformUsage/latest', {
      worstLevel: 'ok',
      checkedAt: new Date(nowMs).toISOString(),
      statuses: [{ id: 'firestore_reads', label: 'Database reads', level: 'ok', pct: 12 }],
    });
    store.set('auditLogs/a1', {
      at: new Date(nowMs).toISOString(),
      atMs: nowMs,
      category: 'tools',
      event: 'tool.failed',
      label: 'Canva failed',
      result: 'failed',
      actorKind: 'user',
      actorEmail: 'owner@example.com',
      brandId: 'nerdit',
      error: 'Timeout',
      source: 'pc',
    });
    store.set('auditLogs/a2', {
      at: new Date(nowMs).toISOString(),
      atMs: nowMs - 1000,
      category: 'auth',
      event: 'auth.sign_in_failed',
      label: 'Sign-in failed',
      result: 'failed',
      actorKind: 'anonymous',
      brandId: 'futurevision',
      source: 'web',
    });

    // Brand token tools/list omits admin_usage_and_error_report
    const brandList = await handleBrandMcpRequest({
      method: 'POST',
      headers: { authorization: `Bearer ${brandToken}` },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    const brandTools = ((brandList.body as { result: { tools: Array<{ name: string }> } }).result.tools).map((t) => t.name);
    expect(brandTools).toContain('brand_activity_report');
    expect(brandTools).not.toContain('admin_usage_and_error_report');

    // Brand token cannot access another brand or admin tool
    const deniedAdmin = await handleBrandMcpRequest({
      method: 'POST',
      headers: { authorization: `Bearer ${brandToken}` },
      body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'admin_usage_and_error_report', arguments: {} } },
    });
    expect((deniedAdmin.body as { error: { message: string } }).error.message).toMatch(/Admin MCP token/i);

    const brandLogRes = await handleBrandMcpRequest({
      method: 'POST',
      headers: { authorization: `Bearer ${brandToken}` },
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'brand_activity_report', arguments: { section: 'errors' } },
      },
    });
    const brandLog = JSON.parse((brandLogRes.body as { result: { content: Array<{ text: string }> } }).result.content[0].text);
    expect(brandLog.brandId).toBe('nerdit');
    expect(brandLog.summary.totalEvents).toBe(1);
    expect(JSON.stringify(brandLog)).not.toContain('owner@example.com');

    // Admin token sees admin_usage_and_error_report and all-brand errors
    const adminList = await handleBrandMcpRequest({
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
      body: { jsonrpc: '2.0', id: 4, method: 'tools/list' },
    });
    const adminTools = ((adminList.body as { result: { tools: Array<{ name: string }> } }).result.tools).map((t) => t.name);
    expect(adminTools).toContain('admin_usage_and_error_report');

    const adminRes = await handleBrandMcpRequest({
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
      body: { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'admin_usage_and_error_report', arguments: {} } },
    });
    const adminPayload = JSON.parse((adminRes.body as { result: { content: Array<{ text: string }> } }).result.content[0].text);
    expect(adminPayload.currentFreeTier.worstLevel).toBe('ok');
    expect(adminPayload.systemActivity.summary.totalEvents).toBe(2);
    expect(adminRes.audit).toMatchObject({ kind: 'tool_call', isAdmin: true, tool: 'admin_usage_and_error_report', ok: true });
  });
});
