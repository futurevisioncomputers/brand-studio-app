import { getFirestore } from 'firebase-admin/firestore';
import {
  AUDIT_CATEGORY_LABELS,
  auditActorText,
  formatIst,
  type AuditCategory,
  type AuditEntry,
  type AuditResult,
  type UsageDayRecord,
  type UsageRollupRecord,
} from '@brand-studio/shared';

const db = () => getFirestore();
const DAY_MS = 86_400_000;
const MAX_AUDIT_SCAN = 250;

export type ActivityReportSection = 'summary' | 'errors' | 'recent' | 'all';

export interface ActivityErrorGroup {
  event: string;
  label: string;
  category: AuditCategory;
  result: AuditResult;
  error: string;
  count: number;
  lastAt: string;
  lastAtIst: string;
  sampleTargetId?: string;
  avgMs?: number;
}

export interface ToolHealthRow {
  tool: string;
  calls: number;
  ok: number;
  failed: number;
  successRatePct: number;
  avgMs?: number;
}

export interface BrandActivityReportOptions {
  isAdmin?: boolean;
  days?: number;
  category?: string;
  result?: string;
  errorsOnly?: boolean;
  section?: string;
  limit?: number;
}

function normalizeErrorGroupKey(raw: string | undefined): string {
  return String(raw || '')
    .replace(/\b[0-9a-f]{8,}\b/gi, '<id>')
    .replace(/\b\d{4,}\b/g, '<num>')
    .trim()
    .slice(0, 140);
}

function durationMsOf(e: AuditEntry): number | undefined {
  const ms = Number(e.details?.ms);
  if (Number.isFinite(ms) && ms >= 0) return ms;
  const sec = Number(e.details?.durationSec);
  if (Number.isFinite(sec) && sec >= 0) return sec * 1000;
  return undefined;
}

function inferToolName(e: AuditEntry): string | null {
  const dTool = typeof e.details?.tool === 'string' ? e.details.tool.trim() : '';
  if (dTool) return dTool;
  if (e.event.startsWith('mcp.')) return 'mcp';
  if (e.event === 'tool.ai_writer_failed') return 'ai_writer';
  if (e.category === 'tools') return e.event;
  return null;
}

function sanitizeMcpEntry(id: string, e: AuditEntry, includeActorDetails: boolean) {
  return {
    id,
    at: e.at,
    atIst: formatIst(e.at),
    category: e.category,
    categoryLabel: AUDIT_CATEGORY_LABELS[e.category] ?? e.category,
    event: e.event,
    label: e.label,
    result: e.result,
    ...(e.brandId ? { brandId: e.brandId } : {}),
    ...(e.targetType ? { targetType: e.targetType } : {}),
    ...(e.targetId ? { targetId: e.targetId } : {}),
    ...(e.details && Object.keys(e.details).length > 0 ? { details: e.details } : {}),
    ...(e.error ? { error: e.error } : {}),
    source: e.source,
    ...(includeActorDetails
      ? {
          actor: auditActorText(e),
          ...(e.ip ? { ip: e.ip } : {}),
          ...(e.deviceId ? { deviceId: e.deviceId } : {}),
        }
      : {
          actorKind: e.actorKind,
        }),
  };
}

/**
 * Pure aggregation over loaded `auditLogs` docs so both MCP and unit tests can summarize
 * error patterns, tool health, and compact recent entries without leaking per-brand PII.
 */
export function summarizeActivityEntries(
  rows: ReadonlyArray<{ id: string; entry: AuditEntry }>,
  opts: {
    brandId: string;
    days: number;
    section: ActivityReportSection;
    limit: number;
    includeActorDetails: boolean;
  },
) {
  const byCategory: Record<string, number> = {};
  let okCount = 0;
  let failedCount = 0;
  let deniedCount = 0;

  const errorMap = new Map<
    string,
    {
      event: string;
      label: string;
      category: AuditCategory;
      result: AuditResult;
      error: string;
      count: number;
      lastAt: string;
      sampleTargetId?: string;
      msSum: number;
      msCount: number;
    }
  >();

  const toolMap = new Map<string, { calls: number; ok: number; failed: number; msSum: number; msCount: number }>();

  for (const { entry: e } of rows) {
    byCategory[e.category] = (byCategory[e.category] ?? 0) + 1;
    if (e.result === 'ok') okCount += 1;
    else if (e.result === 'failed') failedCount += 1;
    else if (e.result === 'denied') deniedCount += 1;

    const tool = inferToolName(e);
    if (tool) {
      const cur = toolMap.get(tool) ?? { calls: 0, ok: 0, failed: 0, msSum: 0, msCount: 0 };
      const step = typeof e.details?.step === 'string' ? e.details.step : '';
      // Avoid double-counting `call` + `return`/`fail` pairs when bridge-activity logs both steps.
      if (step !== 'call') {
        cur.calls += 1;
        if (e.result === 'ok') cur.ok += 1;
        else cur.failed += 1;
        const ms = durationMsOf(e);
        if (ms !== undefined) {
          cur.msSum += ms;
          cur.msCount += 1;
        }
      }
      toolMap.set(tool, cur);
    }

    if (e.result === 'failed' || e.result === 'denied') {
      const normErr = normalizeErrorGroupKey(e.error) || e.label;
      const key = `${e.event}|${e.result}|${normErr}`;
      const cur = errorMap.get(key);
      const ms = durationMsOf(e);
      if (!cur) {
        errorMap.set(key, {
          event: e.event,
          label: e.label,
          category: e.category,
          result: e.result,
          error: e.error || e.label,
          count: 1,
          lastAt: e.at,
          sampleTargetId: e.targetId,
          msSum: ms ?? 0,
          msCount: ms !== undefined ? 1 : 0,
        });
      } else {
        cur.count += 1;
        if (e.at > cur.lastAt) {
          cur.lastAt = e.at;
          if (e.targetId) cur.sampleTargetId = e.targetId;
        }
        if (ms !== undefined) {
          cur.msSum += ms;
          cur.msCount += 1;
        }
      }
    }
  }

  const topErrors: ActivityErrorGroup[] = [...errorMap.values()]
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt))
    .slice(0, 15)
    .map((g) => ({
      event: g.event,
      label: g.label,
      category: g.category,
      result: g.result,
      error: g.error,
      count: g.count,
      lastAt: g.lastAt,
      lastAtIst: formatIst(g.lastAt),
      ...(g.sampleTargetId ? { sampleTargetId: g.sampleTargetId } : {}),
      ...(g.msCount > 0 ? { avgMs: Math.round(g.msSum / g.msCount) } : {}),
    }));

  const toolHealth: ToolHealthRow[] = [...toolMap.entries()]
    .filter(([, s]) => s.calls > 0)
    .map(([tool, s]) => ({
      tool,
      calls: s.calls,
      ok: s.ok,
      failed: s.failed,
      successRatePct: Math.round((s.ok / s.calls) * 100),
      ...(s.msCount > 0 ? { avgMs: Math.round(s.msSum / s.msCount) } : {}),
    }))
    .sort((a, b) => b.failed - a.failed || b.calls - a.calls);

  const summary = {
    totalEvents: rows.length,
    okCount,
    failedCount,
    deniedCount,
    byCategory,
    topErrors,
    toolHealth,
  };

  const base = {
    brandId: opts.brandId,
    days: opts.days,
    section: opts.section,
    generatedAt: new Date().toISOString(),
    summary,
  };

  if (opts.section === 'summary') return base;

  const filteredEntries =
    opts.section === 'errors' ? rows.filter((r) => r.entry.result !== 'ok') : rows;
  return {
    ...base,
    entries: filteredEntries
      .slice(0, opts.limit)
      .map((r) => sanitizeMcpEntry(r.id, r.entry, opts.includeActorDetails)),
  };
}

/** Reads `auditLogs` scoped strictly to `brandId` (or `'all'` for Admin tokens). */
export async function getBrandActivityReport(brandId: string, opts: BrandActivityReportOptions = {}) {
  const isAdmin = opts.isAdmin === true;
  const scopedBrand = brandId === 'all' && isAdmin ? 'all' : brandId;
  const days = Math.min(Math.max(Math.trunc(Number(opts.days) || 7), 1), 30);
  const limit = Math.min(Math.max(Math.trunc(Number(opts.limit) || 20), 1), 50);
  const section: ActivityReportSection =
    opts.section === 'errors' || opts.section === 'recent' || opts.section === 'all' ? opts.section : 'summary';
  const cutoffMs = Date.now() - days * DAY_MS;

  const baseQuery =
    scopedBrand === 'all'
      ? db().collection('auditLogs')
      : db().collection('auditLogs').where('brandId', '==', scopedBrand);
  const snap = await baseQuery.orderBy('atMs', 'desc').limit(MAX_AUDIT_SCAN).get();

  const categoryFilter = typeof opts.category === 'string' && opts.category !== 'all' ? opts.category.trim() : '';
  const resultFilter = typeof opts.result === 'string' && opts.result !== 'all' ? opts.result.trim() : '';
  const errorsOnly = opts.errorsOnly === true;

  const rows = snap.docs
    .map((d) => ({ id: d.id, entry: d.data() as AuditEntry }))
    .filter(({ entry: e }) => {
      if (Number(e.atMs || 0) < cutoffMs) return false;
      if (categoryFilter && e.category !== categoryFilter) return false;
      if (resultFilter && e.result !== resultFilter) return false;
      if (errorsOnly && e.result === 'ok') return false;
      return true;
    });

  return summarizeActivityEntries(rows, {
    brandId: scopedBrand,
    days,
    section,
    limit,
    includeActorDetails: isAdmin,
  });
}

/** Builds deterministic, actionable recommendations from server usage + system errors + PC provider health. */
export function buildSystemRecommendations(input: {
  usageStatuses?: Array<{ id?: string; label?: string; level?: string; pct?: number }>;
  historyLastError?: string | null;
  topErrors?: readonly ActivityErrorGroup[];
  providerHealth?: Record<string, { status?: string; consecutiveFailures?: number; lastError?: string }>;
}): string[] {
  const out: string[] = [];
  for (const s of input.usageStatuses ?? []) {
    if (s.level === 'over' || s.level === 'warn') {
      out.push(`${s.label || s.id} is ${s.level === 'over' ? 'over' : 'near'} the free limit (${Math.round(Number(s.pct || 0))}%).`);
    }
  }
  if (input.historyLastError) {
    out.push(`Server usage history reported an error: ${input.historyLastError}`);
  }
  for (const [prov, st] of Object.entries(input.providerHealth ?? {})) {
    if (st?.status === 'cooldown' || (st?.consecutiveFailures ?? 0) >= 2) {
      out.push(`PC CLI provider "${prov}" is in backoff (${st.consecutiveFailures ?? 0} consecutive failures${st.lastError ? `: ${st.lastError}` : ''}).`);
    }
  }
  for (const err of (input.topErrors ?? []).slice(0, 3)) {
    if (err.count >= 2) {
      out.push(`Recurring ${err.result} (${err.count}x): ${err.label} — ${err.error}`);
    }
  }
  return out;
}

/** Admin-only MCP report combining `platformUsage/latest`, `platformUsage/history`, `system/pcBridge`, and system-wide `auditLogs`. */
export async function getAdminUsageAndErrorReport(opts: { days?: number; historyDays?: number } = {}) {
  const days = Math.min(Math.max(Math.trunc(Number(opts.days) || 7), 1), 30);
  const historyDays = Math.min(Math.max(Math.trunc(Number(opts.historyDays) || 14), 1), 30);
  const historyBase = db().collection('platformUsage').doc('history');

  const [latestSnap, historyMetaSnap, daysSnap, monthsSnap, yearsSnap, bridgeSnap, activityReport] = await Promise.all([
    db().doc('platformUsage/latest').get(),
    historyBase.get(),
    historyBase.collection('days').orderBy('day', 'desc').limit(historyDays).get(),
    historyBase.collection('months').orderBy('key', 'desc').limit(6).get(),
    historyBase.collection('years').get(),
    db().doc('system/pcBridge').get(),
    getBrandActivityReport('all', { isAdmin: true, days, section: 'errors', limit: 25 }),
  ]);

  const latest = latestSnap.exists ? (latestSnap.data() as Record<string, unknown>) : null;
  const historyMeta = historyMetaSnap.exists ? (historyMetaSnap.data() as Record<string, unknown>) : null;
  const bridge = bridgeSnap.exists ? (bridgeSnap.data() as Record<string, unknown>) : null;
  const statuses = Array.isArray(latest?.statuses)
    ? (latest.statuses as Array<{ id?: string; label?: string; level?: string; pct?: number }>)
    : [];
  const providerHealth =
    bridge?.providerHealth && typeof bridge.providerHealth === 'object'
      ? (bridge.providerHealth as Record<string, { status?: string; consecutiveFailures?: number; lastError?: string }>)
      : undefined;

  const byDayAsc = daysSnap.docs.map((d) => d.data() as UsageDayRecord).sort((a, b) => a.day.localeCompare(b.day));
  const byMonthAsc = monthsSnap.docs.map((d) => d.data() as UsageRollupRecord).sort((a, b) => a.key.localeCompare(b.key));
  const byYearAsc = yearsSnap.docs.map((d) => d.data() as UsageRollupRecord).sort((a, b) => a.key.localeCompare(b.key));

  return {
    generatedAt: new Date().toISOString(),
    currentFreeTier: latest
      ? {
          worstLevel: latest.worstLevel ?? 'ok',
          checkedAt: latest.checkedAt ?? null,
          checkedAtIst: typeof latest.checkedAt === 'string' ? formatIst(latest.checkedAt) : null,
          statuses,
        }
      : null,
    usageHistory: {
      lastRunAt: historyMeta?.lastRunAt ?? null,
      lastError: (historyMeta?.lastError as string | undefined) ?? null,
      days: byDayAsc,
      months: byMonthAsc,
      years: byYearAsc,
    },
    pcBridge: bridge
      ? {
          seenAt: bridge.seenAt ?? null,
          seenAtIst: typeof bridge.seenAt === 'string' ? formatIst(bridge.seenAt) : null,
          bridgeVersion: bridge.bridgeVersion ?? null,
          canvaConnected: bridge.canvaConnected === true,
          providers: Array.isArray(bridge.providers) ? bridge.providers : [],
          ...(providerHealth ? { providerHealth } : {}),
        }
      : null,
    systemActivity: activityReport,
    recommendations: buildSystemRecommendations({
      usageStatuses: statuses,
      historyLastError: (historyMeta?.lastError as string | undefined) ?? null,
      topErrors: activityReport.summary.topErrors,
      providerHealth,
    }),
  };
}
