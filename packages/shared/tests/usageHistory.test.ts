import { describe, expect, it } from 'vitest';
import {
  addDays,
  combineUsage,
  freeAmountFor,
  istDayKey,
  istDayStart,
  monthsOf,
  pointsToDayTotals,
  rollupMonth,
  rollupYear,
  usageHistoryDaysToFetch,
  usageHistoryDue,
  type UsageDayRecord,
} from '../src';

describe('India days', () => {
  it('turns instants into India dates and back', () => {
    expect(istDayKey(new Date('2026-12-16T18:29:59Z'))).toBe('2026-12-16');
    expect(istDayKey(new Date('2026-12-16T18:30:00Z'))).toBe('2026-12-17');
    expect(istDayStart('2026-12-17').toISOString()).toBe('2026-12-16T18:30:00.000Z');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('runs once a day after 1 AM India time', () => {
    expect(usageHistoryDue(undefined, new Date('2026-12-16T19:00:00Z'))).toBe(false); // 00:30 IST
    expect(usageHistoryDue(undefined, new Date('2026-12-16T19:31:00Z'))).toBe(true); // 01:01 IST
    expect(usageHistoryDue('2026-12-17', new Date('2026-12-17T05:00:00Z'))).toBe(false);
    expect(usageHistoryDue('2026-12-16', new Date('2026-12-17T05:00:00Z'))).toBe(true);
  });

  it('fills in 40 days the first time, then the last few days again', () => {
    const now = new Date('2026-12-17T05:00:00Z'); // 17 Dec IST
    const first = usageHistoryDaysToFetch(undefined, now);
    expect(first).toHaveLength(40);
    expect(first[first.length - 1]).toBe('2026-12-16');
    expect(usageHistoryDaysToFetch('2026-12-15', now)).toEqual(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']);
    expect(usageHistoryDaysToFetch('2025-01-01', now)).toHaveLength(40);
  });
});

describe('daily totals', () => {
  it('puts each daily point on the India day it covers', () => {
    const totals = pointsToDayTotals([
      { endTime: '2026-12-15T18:30:00Z', value: 100 }, // covers 15 Dec IST
      { endTime: '2026-12-16T18:30:00Z', value: 250 }, // covers 16 Dec IST
      { endTime: 'bad', value: 5 },
    ]);
    expect(totals).toEqual({ '2026-12-15': 100, '2026-12-16': 250 });
    expect(pointsToDayTotals([{ endTime: '2026-12-16T18:30:00Z', value: 5 }, { endTime: '2026-12-16T18:30:00Z', value: 9 }], true)).toEqual({ '2026-12-16': 9 });
  });

  it('adds counters and keeps the highest stored size', () => {
    expect(combineUsage([{ values: { firestore_reads: 10, storage_bytes: 5 } }, { values: { firestore_reads: 5, storage_bytes: 7 } }])).toEqual({
      firestore_reads: 15,
      storage_bytes: 7,
    });
  });

  it('builds month and year totals', () => {
    const now = new Date('2026-12-17T00:00:00Z');
    const days: UsageDayRecord[] = [
      { day: '2026-11-30', values: { firestore_reads: 1 }, fetchedAt: '' },
      { day: '2026-12-01', values: { firestore_reads: 10, server_requests: 2 }, fetchedAt: '' },
      { day: '2026-12-02', values: { firestore_reads: 20 }, fetchedAt: '' },
    ];
    const dec = rollupMonth('2026-12', days, now);
    expect(dec).toMatchObject({ key: '2026-12', daysCounted: 2, firstDay: '2026-12-01', lastDay: '2026-12-02', values: { firestore_reads: 30, server_requests: 2 } });
    const nov = rollupMonth('2026-11', days, now);
    const year = rollupYear('2026', [nov, dec], now);
    expect(year).toMatchObject({ daysCounted: 3, firstDay: '2026-11-30', values: { firestore_reads: 31 } });
    expect(monthsOf(['2026-12-02', '2026-11-30', '2026-12-01'])).toEqual(['2026-11', '2026-12']);
  });

  it('gives free amounts only for the matching span', () => {
    expect(freeAmountFor('firestore_reads', 'day')).toBe(50_000);
    expect(freeAmountFor('firestore_reads', 'month')).toBeUndefined();
    expect(freeAmountFor('server_requests', 'month')).toBe(2_000_000);
  });
});
