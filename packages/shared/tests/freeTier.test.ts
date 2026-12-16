import { describe, expect, it } from 'vitest';
import {
  cleanUsageAlertRecipients,
  defaultUsageAlertRecipients,
  evaluateUsage,
  pacificPeriodStart,
  storageBucketIsInFreeRegion,
  usageAlertLines,
  usageAlertsDue,
  usagePeriodKey,
} from '../src';

// 15 Dec 2026, 18:00 UTC = 10:00 Pacific (PST, UTC-8) = 23:30 IST.
const NOW = new Date('2026-12-15T18:00:00.000Z');

describe('Free-plan usage watch (owner 2026-12-15)', () => {
  it('counts days and months from midnight Pacific time, when Firestore resets', () => {
    expect(pacificPeriodStart(NOW, 'day').toISOString()).toBe('2026-12-15T08:00:00.000Z');
    expect(pacificPeriodStart(NOW, 'month').toISOString()).toBe('2026-12-01T08:00:00.000Z');
    expect(usagePeriodKey(NOW, 'day')).toBe('2026-12-15');
    expect(usagePeriodKey(NOW, 'month')).toBe('2026-12');
    // Summer time (PDT, UTC-7).
    expect(pacificPeriodStart(new Date('2026-07-10T20:00:00.000Z'), 'day').toISOString()).toBe('2026-07-10T07:00:00.000Z');
    // Just after midnight Pacific, the new day has started.
    expect(usagePeriodKey(new Date('2026-12-16T08:05:00.000Z'), 'day')).toBe('2026-12-16');
  });

  it('marks ok, watch, warn and over by share of the free amount', () => {
    const s = evaluateUsage(
      [
        { id: 'firestore_reads', used: 45_000 },
        { id: 'firestore_writes', used: 21_000 },
        { id: 'firestore_deletes', used: 100 },
        { id: 'storage_bytes', used: 3.2e9 },
      ],
      NOW,
      { storageBucketFree: true },
    );
    const by = Object.fromEntries(s.map((x) => [x.id, x]));
    expect(by.firestore_reads.level).toBe('warn');
    expect(by.firestore_reads.percent).toBe(90);
    expect(by.firestore_writes.level).toBe('over');
    expect(by.firestore_deletes.level).toBe('ok');
    expect(by.storage_bytes.level).toBe('watch');
    expect(by.server_requests.level).toBe('unknown');
  });

  it('warns early when today\'s pace passes the limit before the day ends', () => {
    // 10 hours into the Pacific day (41.7 %), 25,000 reads is 50 % used but heading for about 60,000.
    const [reads] = evaluateUsage([{ id: 'firestore_reads', used: 25_000 }], NOW);
    expect(reads.percent).toBe(50);
    expect(reads.level).toBe('warn');
    expect(reads.byPace).toBe(true);
    expect(reads.projected).toBe(60_000);
  });

  it('does not judge pace in the first hours of a day', () => {
    const early = new Date('2026-12-15T09:00:00.000Z'); // 1 hour into the Pacific day
    const [reads] = evaluateUsage([{ id: 'firestore_reads', used: 5_000 }], early);
    expect(reads.level).toBe('ok');
    expect(reads.projected).toBeUndefined();
  });

  it('treats every stored byte as paid when the bucket is outside the free US regions', () => {
    expect(storageBucketIsInFreeRegion('ASIA-SOUTH1')).toBe(false);
    expect(storageBucketIsInFreeRegion('us-central1')).toBe(true);
    expect(storageBucketIsInFreeRegion(undefined)).toBeUndefined();
    const s = evaluateUsage([{ id: 'storage_bytes', used: 1000 }], NOW, { storageBucketFree: false });
    const storage = s.find((x) => x.id === 'storage_bytes')!;
    expect(storage.limit).toBe(0);
    expect(storage.level).toBe('over');
    expect(storage.note).toMatch(/outside the free US regions/);
  });

  it('sends one alert per limit and level per period, and one more only if it gets worse', () => {
    const warn = evaluateUsage([{ id: 'firestore_reads', used: 42_000 }], NOW);
    const first = usageAlertsDue(warn, undefined);
    expect(first.due.map((d) => d.id)).toEqual(['firestore_reads']);
    const again = usageAlertsDue(warn, first.next);
    expect(again.due).toEqual([]);
    const over = evaluateUsage([{ id: 'firestore_reads', used: 51_000 }], NOW);
    expect(usageAlertsDue(over, first.next).due.map((d) => d.level)).toEqual(['over']);
    // A new day starts fresh.
    const tomorrow = evaluateUsage([{ id: 'firestore_reads', used: 42_000 }], new Date('2026-12-16T18:00:00.000Z'));
    expect(usageAlertsDue(tomorrow, first.next).due).toHaveLength(1);
  });

  it('writes plain alert lines with what to do', () => {
    const [reads] = evaluateUsage([{ id: 'firestore_reads', used: 42_000 }], NOW);
    const lines = usageAlertLines([reads], 'https://fv-brand-studio.web.app');
    expect(lines[0]).toBe('Database reads: 42,000 today, 84% of the free 50,000.');
    expect(lines[1]).toMatch(/^What to do: /);
    expect(lines.at(-1)).toMatch(/Server usage/);
  });

  it('keeps alert mailboxes clean and fills the owner\'s two defaults by brand name', () => {
    expect(
      cleanUsageAlertRecipients([
        { email: ' Report@FutureVisionComputers.com ', brandId: 'future-vision' },
        { email: 'report@futurevisioncomputers.com', brandId: 'future-vision' },
        { email: 'not-an-email', brandId: 'x' },
        { email: 'a@b.co', brandId: '' },
      ]),
    ).toEqual([{ email: 'report@futurevisioncomputers.com', brandId: 'future-vision' }]);
    expect(
      defaultUsageAlertRecipients([
        { id: 'future-vision', name: 'Future Vision' },
        { id: 'nerdit', name: 'NERDIT' },
        { id: 'akruti-sarees', name: 'Akruti Sarees' },
      ]),
    ).toEqual([
      { email: 'report@futurevisioncomputers.com', brandId: 'future-vision' },
      { email: 'admin@nerdit.in', brandId: 'nerdit' },
    ]);
  });
});
