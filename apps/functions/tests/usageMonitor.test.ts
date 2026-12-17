import { describe, expect, it } from 'vitest';
import { fetchUsageReadings, runUsageCheck, usageCheckDue, USAGE_QUERIES } from '../src/usageMonitor';

const NOW = new Date('2026-12-15T18:00:00.000Z');

function fakeMonitoring(values: Record<string, number | 'forbidden'>) {
  const calls: string[] = [];
  const f = async (url: string) => {
    calls.push(url);
    const filter = new URL(url).searchParams.get('filter') || '';
    const type = /metric\.type = "([^"]+)"/.exec(filter)?.[1] || '';
    const v = values[type];
    if (v === 'forbidden') {
      return { ok: false, status: 403, json: async () => ({}), text: async () => 'PERMISSION_DENIED' };
    }
    const body = v === undefined ? {} : { timeSeries: [{ points: [{ value: { int64Value: String(v) } }] }] };
    return { ok: true, status: 200, json: async () => body, text: async () => '' };
  };
  return { f, calls };
}

describe('Free-plan usage check (owner 2026-12-15)', () => {
  it('reads each limit from Cloud Monitoring for this project and today\'s Pacific day', async () => {
    const { f, calls } = fakeMonitoring({
      'firestore.googleapis.com/document/read_count': 1234,
      'firebasehosting.googleapis.com/network/sent_bytes_count': 2048,
    });
    const readings = await fetchUsageReadings('fv-brand-studio', 'tok', NOW, f);
    expect(calls).toHaveLength(USAGE_QUERIES.length);
    expect(calls[0]).toContain('/projects/fv-brand-studio/timeSeries?');
    expect(new URL(calls[0]).searchParams.get('interval.startTime')).toBe('2026-12-15T08:00:00.000Z');
    expect(readings.find((r) => r.id === 'firestore_reads')?.used).toBe(1234);
    expect(readings.find((r) => r.id === 'hosting_bytes_sent')?.used).toBe(2048);
    // No series yet means nothing used, not "no data".
    expect(readings.find((r) => r.id === 'firestore_writes')?.used).toBe(0);
  });

  it('explains a missing Monitoring Viewer role instead of failing the whole check', async () => {
    const { f } = fakeMonitoring({ 'firestore.googleapis.com/document/read_count': 'forbidden' });
    const readings = await fetchUsageReadings('p', 'tok', NOW, f);
    const reads = readings.find((r) => r.id === 'firestore_reads')!;
    expect(reads.used).toBeUndefined();
    expect(reads.error).toMatch(/Monitoring Viewer/);
  });

  it('saves the report, then alerts once for a limit that is close', async () => {
    const { f } = fakeMonitoring({ 'firestore.googleapis.com/document/read_count': 45_000 });
    const saved: unknown[] = [];
    const mailed: string[][] = [];
    let state: Record<string, unknown> | undefined;
    const deps = {
      projectId: 'fv-brand-studio',
      getAccessToken: async () => 'tok',
      getBucketInfo: async () => ({ name: 'fv-brand-studio.firebasestorage.app', location: 'ASIA-SOUTH1' }),
      loadAlertState: async () => state as never,
      saveReport: async (report: unknown, next: Record<string, unknown>) => {
        saved.push(report);
        state = next;
      },
      sendAlerts: async (due: Array<{ id: string }>) => {
        mailed.push(due.map((d) => d.id));
        return 2;
      },
      fetch: f,
      now: NOW,
    };
    const first = await runUsageCheck(deps);
    expect(first.report.storageBucketFree).toBe(false);
    expect(first.report.worstLevel).toBe('warn');
    expect(first.alerted.map((s) => s.id)).toEqual(['firestore_reads']);
    expect(first.mailsSent).toBe(2);
    const second = await runUsageCheck(deps);
    expect(second.alerted).toEqual([]);
    expect(mailed).toEqual([['firestore_reads']]);
    expect(saved).toHaveLength(2);
  });

  it('runs from the scheduler at most every 6 hours', () => {
    expect(usageCheckDue(undefined, NOW)).toBe(true);
    expect(usageCheckDue('2026-12-15T13:00:00.000Z', NOW)).toBe(false);
    expect(usageCheckDue('2026-12-15T11:59:00.000Z', NOW)).toBe(true);
  });
});
