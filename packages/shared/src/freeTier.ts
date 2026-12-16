/**
 * Free-plan usage watch (owner ask, 2026-12-15): what Google gives Brand Studio for free each day or month,
 * how close today's use is, and what to do before a limit is passed.
 *
 * Limits are Google's published no-cost amounts (Firebase pricing page and Google Cloud Free Tier page, read
 * 2026-12-15). They are per project for Firestore and per billing account for Cloud Run (functions + scanner),
 * so other projects on the same billing account share the Cloud Run numbers.
 */

export type UsageMetricId =
  | 'firestore_reads'
  | 'firestore_writes'
  | 'firestore_deletes'
  | 'server_requests'
  | 'server_cpu_seconds'
  | 'server_memory_gib_seconds'
  | 'hosting_bytes_sent'
  | 'storage_bytes';

export type UsagePeriod = 'day' | 'month';

/** ok < 60 %, watch 60-79 %, warn 80-99 % (or on track to pass), over >= 100 %. */
export type UsageLevel = 'ok' | 'watch' | 'warn' | 'over' | 'unknown';

export interface FreeTierLimit {
  id: UsageMetricId;
  label: string;
  unit: 'count' | 'seconds' | 'gib_seconds' | 'bytes';
  period: UsagePeriod;
  /** The no-cost amount for one period. */
  limit: number;
  /** Where the number comes from, for the settings page. */
  source: string;
}

export const FREE_TIER_LIMITS: readonly FreeTierLimit[] = [
  {
    id: 'firestore_reads',
    label: 'Database reads',
    unit: 'count',
    period: 'day',
    limit: 50_000,
    source: 'Firestore: 50,000 reads a day per project',
  },
  {
    id: 'firestore_writes',
    label: 'Database writes',
    unit: 'count',
    period: 'day',
    limit: 20_000,
    source: 'Firestore: 20,000 writes a day per project',
  },
  {
    id: 'firestore_deletes',
    label: 'Database deletes',
    unit: 'count',
    period: 'day',
    limit: 20_000,
    source: 'Firestore: 20,000 deletes a day per project',
  },
  {
    id: 'server_requests',
    label: 'Server requests (functions + WhatsApp scanner)',
    unit: 'count',
    period: 'month',
    limit: 2_000_000,
    source: 'Cloud Run / Cloud Run functions: 2 million requests a month per billing account',
  },
  {
    id: 'server_cpu_seconds',
    label: 'Server CPU time',
    unit: 'seconds',
    period: 'month',
    limit: 180_000,
    source: 'Cloud Run: 180,000 vCPU-seconds a month per billing account (request-based billing)',
  },
  {
    id: 'server_memory_gib_seconds',
    label: 'Server memory time',
    unit: 'gib_seconds',
    period: 'month',
    limit: 360_000,
    source: 'Cloud Run: 360,000 GiB-seconds a month per billing account (request-based billing)',
  },
  {
    id: 'hosting_bytes_sent',
    label: 'Website data sent (Hosting)',
    unit: 'bytes',
    period: 'day',
    limit: 360 * 1_000_000,
    source: 'Firebase Hosting: 360 MB a day',
  },
  {
    id: 'storage_bytes',
    label: 'Stored files (Cloud Storage)',
    unit: 'bytes',
    period: 'month',
    limit: 5 * 1_000_000_000,
    source: 'Cloud Storage: 5 GB-months, only for buckets in us-central1, us-west1 or us-east1',
  },
];

/** Buckets in these regions get Cloud Storage's no-cost amounts; any other region pays from the first byte. */
export const FREE_STORAGE_REGIONS = ['US-CENTRAL1', 'US-WEST1', 'US-EAST1'] as const;

export function storageBucketIsInFreeRegion(location: string | undefined): boolean | undefined {
  if (!location) return undefined;
  return (FREE_STORAGE_REGIONS as readonly string[]).includes(location.trim().toUpperCase());
}

export const USAGE_LEVEL_RANK: Record<UsageLevel, number> = { unknown: -1, ok: 0, watch: 1, warn: 2, over: 3 };

export interface UsageReading {
  id: UsageMetricId;
  /** Used so far in the current period; undefined when Google gave no number. */
  used?: number;
  /** Optional reason when `used` is missing. */
  error?: string;
}

export interface UsageMetricStatus {
  id: UsageMetricId;
  label: string;
  period: UsagePeriod;
  periodKey: string;
  unit: FreeTierLimit['unit'];
  limit: number;
  used?: number;
  percent?: number;
  /** Expected use at the end of the period at today's pace. */
  projected?: number;
  projectedPercent?: number;
  level: UsageLevel;
  /** True when the level comes from the pace, not from what is already used. */
  byPace: boolean;
  suggestion: string;
  source: string;
  note?: string;
}

/**
 * Firestore's daily free amounts reset at midnight Pacific time (about 1:30 PM IST in winter, 12:30 PM in summer),
 * and Google bills months by Pacific time too, so periods are counted in that zone.
 */
export function pacificPeriodStart(now: Date, period: UsagePeriod): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const y = get('year');
  const m = get('month');
  const d = get('day');
  // Offset between Pacific wall time and UTC right now (handles PST/PDT).
  const wallAsUtc = Date.UTC(y, m - 1, d, get('hour'), get('minute'), get('second'));
  const offsetMs = wallAsUtc - Math.floor(now.getTime() / 1000) * 1000;
  const startWall = period === 'day' ? Date.UTC(y, m - 1, d) : Date.UTC(y, m - 1, 1);
  return new Date(startWall - offsetMs);
}

export function usagePeriodKey(now: Date, period: UsagePeriod): string {
  const start = pacificPeriodStart(now, period);
  // The start instant is Pacific midnight; shift back to read the Pacific calendar date.
  const shifted = new Date(start.getTime() + 12 * 3600_000);
  const key = shifted.toISOString().slice(0, 10);
  return period === 'day' ? key : key.slice(0, 7);
}

function periodLengthMs(now: Date, period: UsagePeriod): number {
  const start = pacificPeriodStart(now, period);
  if (period === 'day') return 24 * 3600_000;
  const nextMonthProbe = new Date(start.getTime() + 32 * 24 * 3600_000);
  return pacificPeriodStart(nextMonthProbe, 'month').getTime() - start.getTime();
}

/** Share of the current period already gone, 0-1. */
export function periodElapsedFraction(now: Date, period: UsagePeriod): number {
  const start = pacificPeriodStart(now, period).getTime();
  const frac = (now.getTime() - start) / periodLengthMs(now, period);
  return Math.min(1, Math.max(0, frac));
}

export function levelForPercent(percent: number): UsageLevel {
  if (percent >= 100) return 'over';
  if (percent >= 80) return 'warn';
  if (percent >= 60) return 'watch';
  return 'ok';
}

const SUGGESTIONS: Record<UsageMetricId, string> = {
  firestore_reads:
    'Close Brand Studio tabs you are not using (each open tab re-reads posts, articles and requests), open the WhatsApp page less often, and load long lists page by page. If it keeps rising, limit the Posts, Articles and Design request lists to the last 60 days.',
  firestore_writes:
    'Pause the WhatsApp scanner\'s full history sync and keep only enquiry chats. Large imports and post-history backfills also write a lot; run them on a quiet day.',
  firestore_deletes: 'Spread big clean-ups (old chats, old media records) over several days.',
  server_requests:
    'Look for something calling the server in a loop: a stuck page left open, a webhook retrying, or a bot hitting the link-in-bio page.',
  server_cpu_seconds:
    'The always-on WhatsApp scanner uses most of this if it runs on Cloud Run with CPU always allocated. Move it to Google\'s free e2-micro VM (us-central1) or the office PC, or give it less CPU. The 30-minute scheduler can also run with less memory.',
  server_memory_gib_seconds:
    'Lower the WhatsApp scanner\'s memory (512 MiB is usually enough) or move it to the free e2-micro VM, and lower the scheduler\'s memory from 512 MiB to 256 MiB if its runs are short.',
  hosting_bytes_sent:
    'Compress images and videos before upload and keep big media on Storage links instead of in the web app bundle.',
  storage_bytes:
    'Delete WhatsApp media older than 30 days and compress uploads. If the bucket is outside us-central1/us-west1/us-east1, every gigabyte is paid; new uploads can go to a US bucket.',
};

export function suggestionFor(id: UsageMetricId): string {
  return SUGGESTIONS[id];
}

/**
 * Turns readings into a status per limit. Daily pace counts only after 6 hours of the day, so a busy morning
 * does not raise a false alarm; monthly pace only after the 3rd day.
 */
export function evaluateUsage(
  readings: readonly UsageReading[],
  now: Date,
  opts: { storageBucketFree?: boolean } = {},
): UsageMetricStatus[] {
  const byId = new Map(readings.map((r) => [r.id, r]));
  return FREE_TIER_LIMITS.map((def) => {
    const r = byId.get(def.id);
    const periodKey = usagePeriodKey(now, def.period);
    let limit = def.limit;
    let note: string | undefined;
    if (def.id === 'storage_bytes' && opts.storageBucketFree === false) {
      limit = 0;
      note = 'Your storage bucket is outside the free US regions, so stored files are paid from the first byte.';
    }
    const base = {
      id: def.id,
      label: def.label,
      period: def.period,
      periodKey,
      unit: def.unit,
      limit,
      suggestion: suggestionFor(def.id),
      source: def.source,
      ...(note ? { note } : {}),
    };
    if (!r || r.used === undefined || !Number.isFinite(r.used)) {
      return { ...base, level: 'unknown' as const, byPace: false, ...(r?.error ? { note: r.error } : {}) };
    }
    const used = Math.max(0, r.used);
    if (limit === 0) {
      return { ...base, used, level: used > 0 ? ('over' as const) : ('ok' as const), byPace: false };
    }
    const percent = (used / limit) * 100;
    let level = levelForPercent(percent);
    let byPace = false;
    let projected: number | undefined;
    let projectedPercent: number | undefined;
    // Stored bytes are a level, not a running total, so they have no pace.
    if (def.id !== 'storage_bytes') {
      const frac = periodElapsedFraction(now, def.period);
      const minFrac = def.period === 'day' ? 0.25 : 3 / 31;
      if (frac >= minFrac && frac < 1) {
        projected = used / frac;
        projectedPercent = (projected / limit) * 100;
        if (projectedPercent >= 100 && USAGE_LEVEL_RANK[level] < USAGE_LEVEL_RANK.warn) {
          level = 'warn';
          byPace = true;
        }
      }
    }
    return {
      ...base,
      used,
      percent: Math.round(percent * 10) / 10,
      ...(projected !== undefined ? { projected: Math.round(projected) } : {}),
      ...(projectedPercent !== undefined ? { projectedPercent: Math.round(projectedPercent * 10) / 10 } : {}),
      level,
      byPace,
    };
  });
}

export interface UsageAlertMark {
  periodKey: string;
  level: UsageLevel;
}

export type UsageAlertState = Partial<Record<UsageMetricId, UsageAlertMark>>;

/**
 * Which limits need a new alert: only warn or over, and only when the level went up in this period, so one
 * problem sends one mail (and one more if it gets worse), not one every check.
 */
export function usageAlertsDue(
  statuses: readonly UsageMetricStatus[],
  prev: UsageAlertState | undefined,
): { due: UsageMetricStatus[]; next: UsageAlertState } {
  const next: UsageAlertState = { ...(prev ?? {}) };
  const due: UsageMetricStatus[] = [];
  for (const s of statuses) {
    if (s.level !== 'warn' && s.level !== 'over') continue;
    const mark = prev?.[s.id];
    const samePeriod = mark?.periodKey === s.periodKey;
    if (samePeriod && USAGE_LEVEL_RANK[mark!.level] >= USAGE_LEVEL_RANK[s.level]) continue;
    due.push(s);
    next[s.id] = { periodKey: s.periodKey, level: s.level };
  }
  return { due, next };
}

export function formatUsageAmount(value: number | undefined, unit: FreeTierLimit['unit']): string {
  if (value === undefined || !Number.isFinite(value)) return 'no data';
  if (unit === 'bytes') {
    if (value >= 1e9) return `${(value / 1e9).toFixed(2)} GB`;
    if (value >= 1e6) return `${(value / 1e6).toFixed(1)} MB`;
    if (value >= 1e3) return `${(value / 1e3).toFixed(0)} KB`;
    return `${Math.round(value)} B`;
  }
  const n = Math.round(value).toLocaleString('en-IN');
  if (unit === 'seconds') return `${n} s`;
  if (unit === 'gib_seconds') return `${n} GiB-s`;
  return n;
}

/** Plain lines for the alert mail and the in-app notice. */
export function usageAlertLines(due: readonly UsageMetricStatus[], appUrl: string): string[] {
  const lines: string[] = [];
  for (const s of due) {
    const used = formatUsageAmount(s.used, s.unit);
    const limit = formatUsageAmount(s.limit, s.unit);
    const per = s.period === 'day' ? 'today' : 'this month';
    const head =
      s.level === 'over'
        ? `${s.label}: ${used} ${per}, past the free ${limit}.`
        : s.byPace
          ? `${s.label}: ${used} ${per}; at this pace it reaches about ${formatUsageAmount(s.projected, s.unit)}, past the free ${limit}.`
          : `${s.label}: ${used} ${per}, ${Math.round(s.percent ?? 0)}% of the free ${limit}.`;
    lines.push(head);
    if (s.note) lines.push(s.note);
    lines.push(`What to do: ${s.suggestion}`);
  }
  lines.push(`Full usage report: ${appUrl} (Settings, Team & Integrations, Server usage).`);
  return lines;
}

export interface UsageAlertRecipient {
  email: string;
  /** The brand whose mail setup sends this alert (its domain mailbox). */
  brandId: string;
}

export function cleanUsageAlertRecipients(raw: unknown): UsageAlertRecipient[] {
  if (!Array.isArray(raw)) return [];
  const out: UsageAlertRecipient[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 10)) {
    const email = String((item as { email?: unknown })?.email || '').trim().toLowerCase();
    const brandId = String((item as { brandId?: unknown })?.brandId || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !brandId || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, brandId });
  }
  return out;
}

/** Owner's alert mailboxes (confirmed 2026-12-15), matched to brands by name when nothing is saved yet. */
export const DEFAULT_USAGE_ALERT_MAILBOXES: ReadonlyArray<{ email: string; brandName: RegExp }> = [
  { email: 'report@futurevisioncomputers.com', brandName: /future\s*vision/i },
  { email: 'admin@nerdit.in', brandName: /nerd\s*it/i },
];

export function defaultUsageAlertRecipients(
  brands: ReadonlyArray<{ id: string; name: string }>,
): UsageAlertRecipient[] {
  const out: UsageAlertRecipient[] = [];
  for (const mb of DEFAULT_USAGE_ALERT_MAILBOXES) {
    const brand = brands.find((b) => mb.brandName.test(b.name));
    if (brand) out.push({ email: mb.email, brandId: brand.id });
  }
  return out;
}
