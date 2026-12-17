import { describe, expect, it } from 'vitest';
import type { UsageDayRecord, UsageRollupRecord } from '@brand-studio/shared';
import { fetchDailyUsage, runUsageHistory, USAGE_QUERIES } from '../src/usageMonitor';
import { handleBrandMcpRequest } from '../src/mcp';

// 17 Dec 2026, 10:30 AM IST
const NOW = new Date('2026-12-17T05:00:00.000Z');

function fakeDaily(perDay: Record<string, Record<string, number>>, forbidden = false) {
  const calls: string[] = [];
  const f = async (url: string) => {
    calls.push(url);
    if (forbidden) return { ok: false, status: 403, json: async () => ({}), text: async () => 'PERMISSION_DENIED' };
    const filter = new URL(url).searchParams.get('filter') || '';
    const type = /metric\.type = "([^"]+)"/.exec(filter)?.[1] || '';
    const points = Object.entries(perDay[type] ?? {}).map(([endTime, v]) => ({ interval: { endTime }, value: { int64Value: String(v) } }));
    return { ok: true, status: 200, json: async () => ({ timeSeries: points.length ? [{ points }] : [] }), text: async () => '' };
  };
  return { f, calls };
}

describe('daily server use (owner 2026-12-17)', () => {
  it('asks Google for whole India days and puts each total on its day', async () => {
    const { f, calls } = fakeDaily({
      'firestore.googleapis.com/document/read_count': { '2026-12-15T18:30:00Z': 4200, '2026-12-16T18:30:00Z': 5100 },
    });
    const out = await fetchDailyUsage('fv-brand-studio', 'tok', ['2026-12-15', '2026-12-16'], f);
    expect(calls).toHaveLength(USAGE_QUERIES.length);
    const u = new URL(calls[0]);
    expect(u.searchParams.get('interval.startTime')).toBe('2026-12-14T18:30:00.000Z');
    expect(u.searchParams.get('interval.endTime')).toBe('2026-12-16T18:30:00.000Z');
    expect(u.searchParams.get('aggregation.alignmentPeriod')).toBe('86400s');
    expect(out.byDay['2026-12-15'].firestore_reads).toBe(4200);
    expect(out.byDay['2026-12-16'].firestore_reads).toBe(5100);
    // No points means nothing used that day for counters; stored size stays unknown.
    expect(out.byDay['2026-12-16'].server_requests).toBe(0);
    expect(out.byDay['2026-12-16'].storage_bytes).toBeUndefined();
  });

  it('saves the days, then month and year totals; the first run fills in 40 days', async () => {
    const days = new Map<string, UsageDayRecord>();
    const months = new Map<string, UsageRollupRecord>();
    const years = new Map<string, UsageRollupRecord>();
    const { f } = fakeDaily({ 'firestore.googleapis.com/document/write_count': { '2026-12-16T18:30:00Z': 900, '2026-11-30T18:30:00Z': 100 } });
    const out = await runUsageHistory({
      projectId: 'p',
      getAccessToken: async () => 't',
      lastSavedDay: async () => undefined,
      saveDays: async (ds) => ds.forEach((d) => days.set(d.day, d)),
      loadDaysOfMonth: async (m) => [...days.values()].filter((d) => d.day.startsWith(m)),
      loadMonthsOfYear: async (y) => [...months.values()].filter((m) => m.key.startsWith(y)),
      saveRollups: async (ms, ys) => {
        ms.forEach((m) => months.set(m.key, m));
        ys.forEach((y) => years.set(y.key, y));
      },
      fetch: f,
      now: NOW,
    });
    expect(out.days).toHaveLength(40);
    expect(days.get('2026-12-16')?.values.firestore_writes).toBe(900);
    expect(months.get('2026-12')).toMatchObject({ daysCounted: 16, values: { firestore_writes: 900 } });
    expect(months.get('2026-11')?.values.firestore_writes).toBe(100);
    expect(years.get('2026')).toMatchObject({ daysCounted: 40, values: { firestore_writes: 1000 } });
  });

  it('stops with a clear message when Google refuses every read', async () => {
    const { f } = fakeDaily({}, true);
    await expect(
      runUsageHistory({
        projectId: 'p',
        getAccessToken: async () => 't',
        lastSavedDay: async () => '2026-12-15',
        saveDays: async () => undefined,
        loadDaysOfMonth: async () => [],
        loadMonthsOfYear: async () => [],
        saveRollups: async () => undefined,
        fetch: f,
        now: NOW,
      }),
    ).rejects.toThrow(/Monitoring Viewer/);
  });
});

describe('WhatsApp tool server log info', () => {
  it('reports a missing key for the activity log without the key itself', async () => {
    const res = await handleBrandMcpRequest({ method: 'POST', headers: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    expect(res.status).toBe(401);
    expect(res.audit).toEqual({ kind: 'key_rejected', hadKey: false });
  });
});
