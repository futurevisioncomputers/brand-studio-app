/**
 * Server use history (owner ask, 2026-12-17): one record per India day of how much Brand Studio used the
 * database, the servers, the website and file storage, with month and year totals built from those days.
 *
 * Days are India days (IST, midnight to midnight) because that is how the owner reads the app. The free
 * limits on the Server usage page stay on Google's own clock (Pacific time); this history is only a record.
 *
 * Google keeps these numbers for about six weeks, so the first run fills in the last 40 days and later
 * runs save each finished day. Counters (reads, requests, bytes sent) add up across days; stored files
 * are a level, so a month or year shows the highest day.
 */
import { FREE_TIER_LIMITS, type UsageMetricId } from './freeTier';

export const IST_OFFSET_MS = 330 * 60_000;
export const DAY_MS = 24 * 3600_000;
/** How far back Google still has the numbers (it keeps them six weeks); used for the first fill-in. */
export const USAGE_HISTORY_BACKFILL_DAYS = 40;
/** Each run fetches the last few finished days again, so numbers Google adds late are picked up. */
export const USAGE_HISTORY_REFRESH_DAYS = 3;
/** The day's record is taken after 1 AM IST, when Google has the whole of the day before. */
export const USAGE_HISTORY_START_HOUR_IST = 1;

export type UsageValues = Partial<Record<UsageMetricId, number>>;

/** Metrics that are a level at a moment (stored bytes), not a count that adds up. */
export const USAGE_LEVEL_METRICS: readonly UsageMetricId[] = ['storage_bytes'];

export interface UsageDayRecord {
  /** India date, YYYY-MM-DD. */
  day: string;
  values: UsageValues;
  /** Metrics Google gave no number for on this run. */
  missing?: UsageMetricId[];
  fetchedAt: string;
}

export interface UsageRollupRecord {
  /** YYYY-MM for a month, YYYY for a year. */
  key: string;
  values: UsageValues;
  /** How many days with records went into it (a month started part way through shows fewer). */
  daysCounted: number;
  firstDay?: string;
  lastDay?: string;
  updatedAt: string;
}

function isDayKey(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`));
}

/** India date (YYYY-MM-DD) of an instant. */
export function istDayKey(at: Date | number): string {
  const t = typeof at === 'number' ? at : at.getTime();
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The instant an India day starts (00:00 IST), as a UTC Date. */
export function istDayStart(dayKey: string): Date {
  if (!isDayKey(dayKey)) throw new Error(`Not a date: ${dayKey}`);
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - IST_OFFSET_MS);
}

export function addDays(dayKey: string, n: number): string {
  return istDayKey(istDayStart(dayKey).getTime() + n * DAY_MS);
}

/** India hour of an instant, 0-23. */
export function istHour(at: Date): number {
  return new Date(at.getTime() + IST_OFFSET_MS).getUTCHours();
}

/**
 * Whether the daily record should be taken now: once per India day, after 1 AM IST.
 * `lastRunDay` is the India date of the last run.
 */
export function usageHistoryDue(lastRunDay: string | undefined, now: Date): boolean {
  if (istHour(now) < USAGE_HISTORY_START_HOUR_IST) return false;
  return lastRunDay !== istDayKey(now);
}

/**
 * Which finished India days to fetch: from the day after the last saved one (less a few days, to pick up
 * late numbers) up to yesterday, never more than the backfill window. Returns [] when nothing is finished.
 */
export function usageHistoryDaysToFetch(lastSavedDay: string | undefined, now: Date): string[] {
  const yesterday = addDays(istDayKey(now), -1);
  const earliest = addDays(yesterday, -(USAGE_HISTORY_BACKFILL_DAYS - 1));
  let start = lastSavedDay && isDayKey(lastSavedDay) ? addDays(lastSavedDay, -(USAGE_HISTORY_REFRESH_DAYS - 1)) : earliest;
  if (start < earliest) start = earliest;
  const days: string[] = [];
  for (let d = start; d <= yesterday; d = addDays(d, 1)) days.push(d);
  return days;
}

export interface UsagePoint {
  /** End of the point's window (ISO), as Google gives it. */
  endTime: string;
  value: number;
}

/**
 * Turns Google's daily points into India-day totals. Each point covers the 24 hours before its end time,
 * and the windows start at India midnight, so a point ending at 00:00 IST belongs to the day before.
 */
export function pointsToDayTotals(points: readonly UsagePoint[], level = false): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of points) {
    const end = Date.parse(p.endTime);
    if (!Number.isFinite(end) || !Number.isFinite(p.value)) continue;
    const day = istDayKey(end - 1);
    out[day] = level ? Math.max(out[day] ?? 0, p.value) : (out[day] ?? 0) + p.value;
  }
  return out;
}

export function isLevelMetric(id: UsageMetricId): boolean {
  return USAGE_LEVEL_METRICS.includes(id);
}

/** Adds counters and keeps the highest level across records. */
export function combineUsage(records: ReadonlyArray<{ values: UsageValues }>): UsageValues {
  const out: UsageValues = {};
  for (const r of records) {
    for (const [k, v] of Object.entries(r.values ?? {})) {
      const id = k as UsageMetricId;
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      out[id] = isLevelMetric(id) ? Math.max(out[id] ?? 0, v) : (out[id] ?? 0) + v;
    }
  }
  return out;
}

/** Month totals from that month's day records. */
export function rollupMonth(monthKey: string, days: readonly UsageDayRecord[], now: Date): UsageRollupRecord {
  const inMonth = days.filter((d) => d.day.startsWith(`${monthKey}-`)).sort((a, b) => a.day.localeCompare(b.day));
  return {
    key: monthKey,
    values: combineUsage(inMonth),
    daysCounted: inMonth.length,
    ...(inMonth[0] ? { firstDay: inMonth[0].day, lastDay: inMonth[inMonth.length - 1].day } : {}),
    updatedAt: now.toISOString(),
  };
}

/** Year totals from that year's month records. */
export function rollupYear(yearKey: string, months: readonly UsageRollupRecord[], now: Date): UsageRollupRecord {
  const inYear = months.filter((m) => m.key.startsWith(`${yearKey}-`)).sort((a, b) => a.key.localeCompare(b.key));
  const firsts = inYear.map((m) => m.firstDay).filter((d): d is string => !!d).sort();
  const lasts = inYear.map((m) => m.lastDay).filter((d): d is string => !!d).sort();
  return {
    key: yearKey,
    values: combineUsage(inYear),
    daysCounted: inYear.reduce((n, m) => n + (m.daysCounted || 0), 0),
    ...(firsts[0] ? { firstDay: firsts[0], lastDay: lasts[lasts.length - 1] } : {}),
    updatedAt: now.toISOString(),
  };
}

/** Months (YYYY-MM) touched by a set of days, so only those are re-added. */
export function monthsOf(days: readonly string[]): string[] {
  return [...new Set(days.map((d) => d.slice(0, 7)))].sort();
}

/** The free amount for one day or one month, when Google has one for that span (else undefined). */
export function freeAmountFor(id: UsageMetricId, span: 'day' | 'month'): number | undefined {
  const l = FREE_TIER_LIMITS.find((x) => x.id === id);
  if (!l || l.period !== span || l.limit <= 0) return undefined;
  return l.limit;
}

/** Columns the history page shows, in order. */
export const USAGE_HISTORY_COLUMNS: readonly UsageMetricId[] = [
  'firestore_reads',
  'firestore_writes',
  'firestore_deletes',
  'server_requests',
  'server_cpu_seconds',
  'server_memory_gib_seconds',
  'hosting_bytes_sent',
  'storage_bytes',
];
