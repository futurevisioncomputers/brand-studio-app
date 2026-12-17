/**
 * Free-plan usage watch (owner ask, 2026-12-15). Reads this project's own usage from Google Cloud Monitoring
 * (free to read: first 1 million time series a month), compares it with the free amounts in
 * `@brand-studio/shared` freeTier, saves a report for the admin settings page, and decides which alerts to send.
 *
 * Runs inside the one scheduler job (no new onSchedule) at most every 6 hours, and when an admin presses
 * "Check now". Needs the functions' service account to have Monitoring Viewer (roles/monitoring.viewer).
 */
import {
  USAGE_HISTORY_BACKFILL_DAYS,
  addDays,
  istDayStart,
  monthsOf,
  pointsToDayTotals,
  rollupMonth,
  rollupYear,
  usageHistoryDaysToFetch,
  type UsageDayRecord,
  type UsagePoint,
  type UsageRollupRecord,
  evaluateUsage,
  pacificPeriodStart,
  storageBucketIsInFreeRegion,
  usageAlertsDue,
  type UsageAlertState,
  type UsageMetricId,
  type UsageMetricStatus,
  type UsagePeriod,
  type UsageReading,
} from '@brand-studio/shared';

type FetchLike = (url: string, init?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

interface MonitoringQuery {
  id: UsageMetricId;
  metricType: string;
  period: UsagePeriod;
  aligner: 'ALIGN_SUM' | 'ALIGN_MAX';
  /** Multiply the raw sum, e.g. none today; kept for unit fixes. */
  scale?: number;
  /** Gauges (stored bytes) look back 2 days for the newest sample instead of a period total. */
  gaugeLookbackHours?: number;
}

/**
 * Metric types from Google's Cloud Monitoring list. Cloud Run covers both the 2nd-gen functions and the
 * WhatsApp scanner, the same way the free tier counts them.
 */
export const USAGE_QUERIES: readonly MonitoringQuery[] = [
  { id: 'firestore_reads', metricType: 'firestore.googleapis.com/document/read_count', period: 'day', aligner: 'ALIGN_SUM' },
  { id: 'firestore_writes', metricType: 'firestore.googleapis.com/document/write_count', period: 'day', aligner: 'ALIGN_SUM' },
  { id: 'firestore_deletes', metricType: 'firestore.googleapis.com/document/delete_count', period: 'day', aligner: 'ALIGN_SUM' },
  { id: 'server_requests', metricType: 'run.googleapis.com/request_count', period: 'month', aligner: 'ALIGN_SUM' },
  { id: 'server_cpu_seconds', metricType: 'run.googleapis.com/container/cpu/allocation_time', period: 'month', aligner: 'ALIGN_SUM' },
  { id: 'server_memory_gib_seconds', metricType: 'run.googleapis.com/container/memory/allocation_time', period: 'month', aligner: 'ALIGN_SUM' },
  { id: 'hosting_bytes_sent', metricType: 'firebasehosting.googleapis.com/network/sent_bytes_count', period: 'day', aligner: 'ALIGN_SUM' },
  { id: 'storage_bytes', metricType: 'storage.googleapis.com/storage/total_bytes', period: 'month', aligner: 'ALIGN_MAX', gaugeLookbackHours: 48 },
];

const MONITORING_BASE = 'https://monitoring.googleapis.com/v3';

function sumPoints(body: unknown): number | undefined {
  const series = (body as { timeSeries?: Array<{ points?: Array<{ value?: Record<string, unknown> }> }> })?.timeSeries;
  if (!Array.isArray(series)) return 0; // no series at all = nothing used yet in this window
  let total = 0;
  let any = false;
  for (const s of series) {
    for (const p of s.points ?? []) {
      const v = p.value ?? {};
      const n = Number(v.int64Value ?? v.doubleValue ?? 0);
      if (Number.isFinite(n)) {
        total += n;
        any = true;
      }
    }
  }
  return any ? total : 0;
}

/** One Monitoring call per limit; a failed call gives "no data" for that limit only. */
export async function fetchUsageReadings(
  projectId: string,
  accessToken: string,
  now: Date,
  f: FetchLike = fetch as unknown as FetchLike,
): Promise<UsageReading[]> {
  const out: UsageReading[] = [];
  for (const q of USAGE_QUERIES) {
    const end = now;
    const start = q.gaugeLookbackHours
      ? new Date(now.getTime() - q.gaugeLookbackHours * 3600_000)
      : pacificPeriodStart(now, q.period);
    const windowSec = Math.max(60, Math.floor((end.getTime() - start.getTime()) / 1000));
    const params = new URLSearchParams({
      filter: `metric.type = "${q.metricType}"`,
      'interval.startTime': start.toISOString(),
      'interval.endTime': end.toISOString(),
      'aggregation.alignmentPeriod': `${windowSec}s`,
      'aggregation.perSeriesAligner': q.aligner,
      'aggregation.crossSeriesReducer': 'REDUCE_SUM',
      view: 'FULL',
    });
    try {
      const res = await f(`${MONITORING_BASE}/projects/${encodeURIComponent(projectId)}/timeSeries?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        const text = (await res.text().catch(() => '')).slice(0, 160);
        out.push({
          id: q.id,
          error:
            res.status === 403
              ? 'Google refused the usage read. Give the functions service account the Monitoring Viewer role.'
              : `Usage read failed (${res.status}) ${text}`.trim(),
        });
        continue;
      }
      const used = sumPoints(await res.json());
      out.push({ id: q.id, used: used === undefined ? undefined : used * (q.scale ?? 1) });
    } catch (err) {
      out.push({ id: q.id, error: err instanceof Error ? err.message : 'Usage read failed.' });
    }
  }
  return out;
}

export interface UsageReport {
  checkedAt: string;
  projectId: string;
  storageBucket?: string;
  storageLocation?: string;
  storageBucketFree?: boolean;
  statuses: UsageMetricStatus[];
  /** Highest level across limits, for a one-line banner. */
  worstLevel: UsageMetricStatus['level'];
}

export interface UsageCheckDeps {
  projectId: string;
  getAccessToken(): Promise<string>;
  /** Bucket name and location (e.g. ASIA-SOUTH1); either may be missing. */
  getBucketInfo(): Promise<{ name?: string; location?: string }>;
  loadAlertState(): Promise<UsageAlertState | undefined>;
  saveReport(report: UsageReport, nextAlertState: UsageAlertState, due: UsageMetricStatus[]): Promise<void>;
  /** Sends mail and the in-app notice; returns how many mails went out. */
  sendAlerts(due: UsageMetricStatus[], report: UsageReport): Promise<number>;
  fetch?: FetchLike;
  now?: Date;
}

const LEVEL_ORDER: UsageMetricStatus['level'][] = ['unknown', 'ok', 'watch', 'warn', 'over'];

export async function runUsageCheck(deps: UsageCheckDeps): Promise<{ report: UsageReport; alerted: UsageMetricStatus[]; mailsSent: number }> {
  const now = deps.now ?? new Date();
  const bucket = await deps.getBucketInfo().catch(() => ({} as { name?: string; location?: string }));
  const storageBucketFree = storageBucketIsInFreeRegion(bucket.location);
  const token = await deps.getAccessToken();
  const readings = await fetchUsageReadings(deps.projectId, token, now, deps.fetch);
  const statuses = evaluateUsage(readings, now, { storageBucketFree });
  const worstLevel = statuses.reduce<UsageMetricStatus['level']>(
    (acc, s) => (LEVEL_ORDER.indexOf(s.level) > LEVEL_ORDER.indexOf(acc) ? s.level : acc),
    'unknown',
  );
  const report: UsageReport = {
    checkedAt: now.toISOString(),
    projectId: deps.projectId,
    ...(bucket.name ? { storageBucket: bucket.name } : {}),
    ...(bucket.location ? { storageLocation: bucket.location } : {}),
    ...(storageBucketFree !== undefined ? { storageBucketFree } : {}),
    statuses,
    worstLevel,
  };
  const prev = await deps.loadAlertState();
  const { due, next } = usageAlertsDue(statuses, prev);
  // Save first, so a mail failure never makes the next check send the same alert twice in a row
  // without the report showing it.
  await deps.saveReport(report, next, due);
  let mailsSent = 0;
  if (due.length > 0) {
    mailsSent = await deps.sendAlerts(due, report);
  }
  return { report, alerted: due, mailsSent };
}

/** The scheduler runs the check at most every 6 hours (4 checks a day, about 32 Monitoring reads). */
export const USAGE_CHECK_EVERY_MS = 6 * 3600_000;

export function usageCheckDue(lastCheckedAt: string | undefined, now: Date): boolean {
  if (!lastCheckedAt) return true;
  const t = Date.parse(lastCheckedAt);
  return !Number.isFinite(t) || now.getTime() - t >= USAGE_CHECK_EVERY_MS;
}

// ---------- Daily history (owner ask, 2026-12-17) ----------


/**
 * One Monitoring read per metric for a run of whole India days, with Google adding up each day itself
 * (alignment of 24 hours from India midnight). Returns the day totals per metric; a failed read leaves
 * that metric out and lists it in `missing`.
 */
export async function fetchDailyUsage(
  projectId: string,
  accessToken: string,
  days: readonly string[],
  f: FetchLike = fetch as unknown as FetchLike,
): Promise<{ byDay: Record<string, UsageValuesLike>; missing: UsageMetricId[] }> {
  const byDay: Record<string, UsageValuesLike> = {};
  const missing: UsageMetricId[] = [];
  if (days.length === 0) return { byDay, missing };
  const start = istDayStart(days[0]);
  const end = istDayStart(addDays(days[days.length - 1], 1));
  for (const q of USAGE_QUERIES) {
    const params = new URLSearchParams({
      filter: `metric.type = "${q.metricType}"`,
      'interval.startTime': start.toISOString(),
      'interval.endTime': end.toISOString(),
      'aggregation.alignmentPeriod': '86400s',
      'aggregation.perSeriesAligner': q.aligner,
      'aggregation.crossSeriesReducer': 'REDUCE_SUM',
      view: 'FULL',
    });
    try {
      const res = await f(`${MONITORING_BASE}/projects/${encodeURIComponent(projectId)}/timeSeries?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        missing.push(q.id);
        continue;
      }
      const body = (await res.json()) as { timeSeries?: Array<{ points?: Array<{ interval?: { endTime?: string }; value?: Record<string, unknown> }> }> };
      const points: UsagePoint[] = [];
      for (const s of body.timeSeries ?? []) {
        for (const p of s.points ?? []) {
          const v = p.value ?? {};
          const n = Number(v.int64Value ?? v.doubleValue ?? NaN);
          if (p.interval?.endTime && Number.isFinite(n)) points.push({ endTime: p.interval.endTime, value: n * (q.scale ?? 1) });
        }
      }
      const totals = pointsToDayTotals(points, q.aligner === 'ALIGN_MAX');
      for (const day of days) {
        // No point for a day means nothing was used that day (for counters); a level stays unknown.
        const v = totals[day] ?? (q.aligner === 'ALIGN_MAX' ? undefined : 0);
        if (v === undefined) continue;
        (byDay[day] ??= {})[q.id] = v;
      }
    } catch {
      missing.push(q.id);
    }
  }
  return { byDay, missing };
}

type UsageValuesLike = Partial<Record<UsageMetricId, number>>;

export interface UsageHistoryDeps {
  projectId: string;
  getAccessToken(): Promise<string>;
  /** The last India day already saved, if any. */
  lastSavedDay(): Promise<string | undefined>;
  saveDays(days: UsageDayRecord[]): Promise<void>;
  loadDaysOfMonth(monthKey: string): Promise<UsageDayRecord[]>;
  loadMonthsOfYear(yearKey: string): Promise<UsageRollupRecord[]>;
  saveRollups(months: UsageRollupRecord[], years: UsageRollupRecord[]): Promise<void>;
  fetch?: FetchLike;
  now?: Date;
}

/** Saves finished India days (filling in up to 40 days the first time), then re-adds their months and years. */
export async function runUsageHistory(deps: UsageHistoryDeps): Promise<{ days: string[]; missing: UsageMetricId[] }> {
  const now = deps.now ?? new Date();
  const days = usageHistoryDaysToFetch(await deps.lastSavedDay(), now).slice(-USAGE_HISTORY_BACKFILL_DAYS);
  if (days.length === 0) return { days: [], missing: [] };
  const token = await deps.getAccessToken();
  const { byDay, missing } = await fetchDailyUsage(deps.projectId, token, days, deps.fetch);
  if (missing.length === USAGE_QUERIES.length) throw new Error('Google gave no usage numbers. Check that the functions service account has the Monitoring Viewer role.');
  const fetchedAt = now.toISOString();
  const records: UsageDayRecord[] = days.map((day) => ({ day, values: byDay[day] ?? {}, ...(missing.length ? { missing } : {}), fetchedAt }));
  await deps.saveDays(records);
  const months: UsageRollupRecord[] = [];
  for (const m of monthsOf(days)) months.push(rollupMonth(m, await deps.loadDaysOfMonth(m), now));
  const years: UsageRollupRecord[] = [];
  for (const y of [...new Set(months.map((m) => m.key.slice(0, 4)))]) {
    const saved = (await deps.loadMonthsOfYear(y)).filter((m) => !months.some((n) => n.key === m.key));
    years.push(rollupYear(y, [...saved, ...months.filter((m) => m.key.startsWith(`${y}-`))], now));
  }
  await deps.saveRollups(months, years);
  return { days, missing };
}
