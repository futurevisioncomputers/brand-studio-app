import { insidePcHoursIst, madeOnLabel } from '@brand-studio/shared';

/**
 * Fix 53 part 6: the PC-on signal and the PC job queue.
 * The bridge never opens a port: it calls out with the PC key, every 5 minutes (heartbeat) and every minute (jobs).
 */

export const PC_SIGNAL_FRESH_MS = 10 * 60 * 1000;
/** Above the cover routine's 45-minute limit, so a healthy long job is never claimed a second time. */
export const PC_CLAIM_STALE_MS = 50 * 60 * 1000;
/** A waiting cover the PC already tried is not tried again for an hour. */
export const AUTO_COVER_RETRY_MS = 60 * 60 * 1000;
const FAILURE_BACKOFF_STEPS_MS = [5 * 60 * 1000, 15 * 60 * 1000, 45 * 60 * 1000, 120 * 60 * 1000];

/** Exponential failure backoff so repeatedly failing jobs do not hammer PC/Cloud resources. */
export function nextFailureBackoffMs(consecutiveFails: number, isQuotaOrAuth = false): number {
  if (isQuotaOrAuth) return AUTO_COVER_RETRY_MS;
  const n = Math.max(1, Math.trunc(Number(consecutiveFails) || 1));
  return FAILURE_BACKOFF_STEPS_MS[Math.min(n - 1, FAILURE_BACKOFF_STEPS_MS.length - 1)];
}

/** True when a waiting request's backoff window has elapsed (uses `retryAfter` when present, else `AUTO_COVER_RETRY_MS`). */
export function retryWindowElapsed(r: { lastPcTryAt?: string; retryAfter?: string }, nowMs: number): boolean {
  const retryAt = Date.parse(String(r.retryAfter || ''));
  if (Number.isFinite(retryAt)) return nowMs >= retryAt;
  const t = Date.parse(String(r.lastPcTryAt || ''));
  return !Number.isFinite(t) || nowMs - t >= AUTO_COVER_RETRY_MS;
}

/** The only actions the PC key may call; every other action is refused for it. */
export const PC_KEY_ACTIONS = [
  'bridge-daily-plan',
  'bridge-writer-failed',
  'bridge-upload-visual',
  'bridge-save-article',
  'bridge-attach-cover',
  'bridge-record-pack',
  'bridge-save-post',
  'bridge-heartbeat',
  'pc-jobs-next',
  'pc-job-done',
  // Activity log (2026-12-17): Canva and AI tool calls, returns and failures.
  'bridge-activity',
] as const;

export function pcKeyAllowed(action: string): boolean {
  return (PC_KEY_ACTIONS as readonly string[]).includes(action);
}

/** The PC counts as online while its last signal is under 10 minutes old. */
export function pcSignalFresh(seenAt: string | undefined, nowMs: number = Date.now()): boolean {
  const t = Date.parse(String(seenAt || ''));
  return Number.isFinite(t) && nowMs - t < PC_SIGNAL_FRESH_MS;
}

const KNOWN_PROVIDERS = ['claude', 'codex', 'gemini', 'agy'];

export interface ProviderHealthEntry {
  status: 'healthy' | 'cooldown';
  calls: number;
  successes: number;
  failures: number;
  consecutiveFailures: number;
  backoffRemainingSec: number;
  successRatePct: number;
  avgMs?: number;
  lastError?: string;
}

export interface PcBridgeSignal {
  seenAt: string;
  bridgeVersion: string;
  providers: string[];
  canvaConnected: boolean;
  providerHealth?: Record<string, ProviderHealthEntry>;
}

/** The `system/pcBridge` doc from a heartbeat: known fields only, stamped with the server's time. */
export function cleanHeartbeat(body: Record<string, unknown>, nowIso: string): PcBridgeSignal {
  const providers = Array.isArray(body.providers) ? body.providers.map((p) => String(p)) : [];
  const rawHealth = body.providerHealth && typeof body.providerHealth === 'object' ? (body.providerHealth as Record<string, unknown>) : null;
  const providerHealth: Record<string, ProviderHealthEntry> = {};
  if (rawHealth) {
    for (const key of KNOWN_PROVIDERS) {
      const item = rawHealth[key];
      if (!item || typeof item !== 'object') continue;
      const src = item as Record<string, unknown>;
      providerHealth[key] = {
        status: src.status === 'cooldown' ? 'cooldown' : 'healthy',
        calls: Math.max(0, Math.trunc(Number(src.calls) || 0)),
        successes: Math.max(0, Math.trunc(Number(src.successes) || 0)),
        failures: Math.max(0, Math.trunc(Number(src.failures) || 0)),
        consecutiveFailures: Math.max(0, Math.trunc(Number(src.consecutiveFailures) || 0)),
        backoffRemainingSec: Math.max(0, Math.trunc(Number(src.backoffRemainingSec) || 0)),
        successRatePct: Math.min(100, Math.max(0, Math.trunc(Number(src.successRatePct) || 0))),
        ...(Number.isFinite(Number(src.avgMs)) && Number(src.avgMs) > 0 ? { avgMs: Math.trunc(Number(src.avgMs)) } : {}),
        ...(typeof src.lastError === 'string' && src.lastError.trim() ? { lastError: src.lastError.trim().slice(0, 200) } : {}),
      };
    }
  }
  return {
    seenAt: nowIso,
    bridgeVersion: String(body.bridgeVersion || '').replace(/[^0-9A-Za-z._-]/g, '').slice(0, 40),
    providers: KNOWN_PROVIDERS.filter((p) => providers.includes(p)),
    canvaConnected: body.canvaConnected === true,
    ...(Object.keys(providerHealth).length > 0 ? { providerHealth } : {}),
  };
}

/** The fixed job types, each mapped to one of the bridge's own routines. */
export const PC_JOB_TYPES = ['write_article', 'write_post', 'article_visuals', 'cover', 'design_request'] as const;
export type PcJobType = (typeof PC_JOB_TYPES)[number];

/** Per type, the only input fields kept. Input is data, never a command, path or prompt. */
const INPUT_FIELDS: Record<PcJobType, string[]> = {
  // The routine writes today's planned article; no typed text reaches it.
  write_article: [],
  write_post: ['topic', 'format'],
  article_visuals: ['articleId'],
  // The title is read from the article itself by pc-jobs-next: no free text from the button reaches the PC.
  cover: ['articleId', 'maker'],
  design_request: ['requestId'],
};
const MAX_FIELD = 500;

export function cleanPcJobRequest(type: string, input: unknown): { type: PcJobType; input: Record<string, string> } {
  if (!(PC_JOB_TYPES as readonly string[]).includes(type)) throw new Error(`"${type}" is not a PC job type.`);
  const t = type as PcJobType;
  const src = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const key of INPUT_FIELDS[t]) {
    const v = src[key];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`${key} must be plain text.`);
    const s = String(v).trim();
    if (s.length > MAX_FIELD) throw new Error(`${key} is too long.`);
    out[key] = s;
  }
  return { type: t, input: out };
}

export interface PcJob {
  id: string;
  type: PcJobType;
  brandId: string;
  input: Record<string, string>;
  requestedBy: string;
  /** Automatic jobs (the scheduler's) run only inside PC hours; a job someone pressed runs whenever the PC is on. */
  auto?: boolean;
  createdAt: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  claimedAt?: string;
  finishedAt?: string;
  result?: Record<string, string>;
  error?: string;
}

/** The job a bridge may claim now: oldest first; queued, or running with a claim older than 30 minutes. */
export function claimPcJob(jobs: readonly PcJob[], nowMs: number = Date.now()): PcJob | null {
  const inHours = insidePcHoursIst(new Date(nowMs));
  const open = jobs
    .filter((j) => {
      if (j.auto && !inHours) return false;
      if (j.status === 'queued') return true;
      if (j.status !== 'running') return false;
      const c = Date.parse(String(j.claimedAt || ''));
      return !Number.isFinite(c) || nowMs - c >= PC_CLAIM_STALE_MS;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return open[0] ?? null;
}

/** One job doc per article or design request, and one write_article per IST day: pressing twice never makes two. */
export function pcJobDocId(type: PcJobType, input: Record<string, string>, istDay: string): string | null {
  const key = type === 'write_article' ? istDay : input.articleId || input.requestId;
  return key ? `pcj-${type}-${key}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 120) : null;
}

export interface DesignRequestState {
  status?: string;
  jobId?: string;
  /** Owner 2026-12-14: article covers try Canva twice, then the CLI image AI. */
  canvaFails?: number;
  aiFails?: number;
  maker?: 'canva' | 'ai';
}

/** A cover tries Canva this many times (a signed-out hourly check counts as one) before the CLI image AI makes it. */
export const CANVA_FAILS_BEFORE_AI = 2;
/** The image AI gets this many tries in total; then the request is failed. */
export const AI_TRIES_MAX = 2;

/** Never twice: a cover job runs unless the article has a cover, it is done, or ANOTHER job holds the request. */
export function coverClaimAction(
  jobId: string,
  s: { articleExists: boolean; articleHasCover: boolean; dr?: DesignRequestState | null },
): 'run' | 'skip' {
  if (!s.articleExists || s.articleHasCover) return 'skip';
  const st = String(s.dr?.status || '');
  if (st === 'completed') return 'skip';
  if (st === 'in_progress' && s.dr?.jobId !== jobId) return 'skip';
  return 'run';
}

/** What a finished cover job does to its own design request (null = not its own: leave it alone). */
export function coverRequestAfterDone(
  jobId: string,
  error: string,
  dr: DesignRequestState | null | undefined,
  maker: 'canva' | 'ai' = 'canva',
): {
  status: 'completed' | 'waiting_for_canva' | 'waiting_for_pc' | 'failed';
  mailOwner: boolean;
  canvaFails: number;
  aiFails: number;
} | null {
  if (!dr || dr.jobId !== jobId) return null;
  let canvaFails = Number(dr.canvaFails) || 0;
  let aiFails = Number(dr.aiFails) || 0;
  if (!error) return { status: 'completed', mailOwner: false, canvaFails, aiFails };
  if (maker === 'ai') {
    aiFails += 1;
    return { status: aiFails >= AI_TRIES_MAX ? 'failed' : 'waiting_for_pc', mailOwner: aiFails >= AI_TRIES_MAX, canvaFails, aiFails };
  }
  canvaFails += 1;
  const signedOut = /canva is not connected/i.test(error);
  return { status: signedOut ? 'waiting_for_canva' : 'waiting_for_pc', mailOwner: signedOut, canvaFails, aiFails };
}

export interface WaitingCover {
  id: string;
  status: string;
  createdAt: string;
  brandId: string;
  articleId?: string;
  lastPcTryAt?: string;
  retryAfter?: string;
  canvaFails?: number;
  aiFails?: number;
}

/**
 * Each new article gets its cover without anyone pressing: the oldest waiting article cover is chosen,
 * only while the PC is on, inside PC hours, and not one the PC tried in the last hour.
 * - Canva failed twice (a signed-out check counts as one): the CLI image AI makes it (`maker: 'ai'`).
 * - Canva signed in: Canva makes it (`maker: 'canva'`).
 * - Canva signed out with fewer than 2 fails: `tick`, meaning "count one fail, queue nothing".
 * A request whose AI tries are used up is never picked.
 */
export function pickAutoCover(
  requests: readonly WaitingCover[],
  signal: PcBridgeSignal | undefined,
  nowMs: number = Date.now(),
): { request: WaitingCover; maker: 'canva' | 'ai' } | { tick: WaitingCover } | null {
  if (!pcSignalFresh(signal?.seenAt, nowMs) || !insidePcHoursIst(new Date(nowMs))) return null;
  const open = requests
    .filter((r) => r.id.startsWith('dr-artcov-') && Boolean(r.articleId))
    .filter((r) => r.status === 'waiting_for_pc' || r.status === 'waiting_for_canva')
    .filter((r) => (Number(r.aiFails) || 0) < AI_TRIES_MAX)
    .filter((r) => retryWindowElapsed(r, nowMs))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const first = open[0];
  if (!first) return null;
  if ((Number(first.canvaFails) || 0) >= CANVA_FAILS_BEFORE_AI) return { request: first, maker: 'ai' };
  if (signal?.canvaConnected) return { request: first, maker: 'canva' };
  return { tick: first };
}

/** The maker a cover job was queued with (old jobs without one were Canva jobs). */
export function coverMakerOf(input: Record<string, unknown> | null | undefined): 'canva' | 'ai' {
  return input?.maker === 'ai' ? 'ai' : 'canva';
}

export type AutoCoverStep =
  | { kind: 'none' }
  | { kind: 'complete' }
  | { kind: 'tick'; drPatch: Record<string, unknown> }
  | { kind: 'job'; request: WaitingCover; input: Record<string, string>; drPatch: Record<string, unknown> };

/**
 * pc-jobs-next with nothing queued: what to do with pickAutoCover's choice.
 * A signed-out tick counts one Canva fail and makes no job; an article that already has a cover
 * completes its request (never a second cover); a job already queued or running is left alone.
 */
export function autoCoverStep(
  pick: ReturnType<typeof pickAutoCover>,
  s: { jobStatus: string; articleExists: boolean; articleHasCover: boolean },
  nowIso: string,
): AutoCoverStep {
  if (!pick) return { kind: 'none' };
  if ('tick' in pick) {
    return {
      kind: 'tick',
      drPatch: { canvaFails: (Number(pick.tick.canvaFails) || 0) + 1, lastPcTryAt: nowIso, status: 'waiting_for_canva', updatedAt: nowIso },
    };
  }
  if (s.jobStatus === 'queued' || s.jobStatus === 'running') return { kind: 'none' };
  if (!s.articleExists) return { kind: 'none' };
  if (s.articleHasCover) return { kind: 'complete' };
  const input: Record<string, string> = { articleId: String(pick.request.articleId) };
  if (pick.maker === 'ai') input.maker = 'ai';
  return {
    kind: 'job',
    request: pick.request,
    input,
    drPatch: { status: 'in_progress', maker: pick.maker, lastPcTryAt: nowIso, updatedAt: nowIso },
  };
}

/** pc-job-done for a cover: the design-request fields to write (null = not this job's request). */
export function coverDonePatch(
  jobId: string,
  error: string,
  dr: DesignRequestState | null | undefined,
  maker: 'canva' | 'ai',
  nowIso: string,
): { drPatch: Record<string, unknown>; mailOwner: boolean; status: string } | null {
  const after = coverRequestAfterDone(jobId, error, dr, maker);
  if (!after) return null;
  const nowMs = Date.parse(nowIso) || Date.now();
  const fails = maker === 'ai' ? after.aiFails : after.canvaFails;
  const retryAfter =
    error && after.status !== 'completed' && after.status !== 'failed'
      ? new Date(nowMs + nextFailureBackoffMs(fails, /canva is not connected|quota|limit|429/i.test(error))).toISOString()
      : undefined;
  return {
    status: after.status,
    mailOwner: after.mailOwner,
    drPatch: {
      status: after.status,
      canvaFails: after.canvaFails,
      aiFails: after.aiFails,
      maker,
      ...(retryAfter ? { retryAfter } : {}),
      updatedAt: nowIso,
    },
  };
}

export interface WaitingDesign {
  id: string;
  brandId: string;
  status: string;
  createdAt: string;
  source: string;
  kind?: string;
  lastPcTryAt?: string;
  retryAfter?: string;
  packDir?: string;
}

/** Sources the PC designs by itself (daily post pictures). Sheet briefs and covers are not picked here. */
const AUTO_DESIGN_SOURCES = new Set(['daily_post', 'post_picture']);

/**
 * Daily post designs are Canva-only: picked only with Canva signed in, a fresh PC signal and inside PC hours,
 * oldest first, never one the PC tried in the last hour. Canva signed out = nothing (the job waits).
 */
export function pickAutoDesign(
  requests: readonly WaitingDesign[],
  signal: PcBridgeSignal | undefined,
  nowMs: number = Date.now(),
): WaitingDesign | null {
  if (!signal?.canvaConnected || !pcSignalFresh(signal.seenAt, nowMs) || !insidePcHoursIst(new Date(nowMs))) return null;
  const open = requests
    .filter((r) => !r.id.startsWith('dr-artcov-') && r.kind !== 'article_cover' && AUTO_DESIGN_SOURCES.has(String(r.source)))
    .filter((r) => r.status === 'waiting_for_pc' || r.status === 'waiting_for_canva')
    .filter((r) => retryWindowElapsed(r, nowMs))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return open[0] ?? null;
}

/** pc-jobs-next: a picked design request becomes a job only through the compare-and-set (never twice). */
export function designClaimStep(
  pick: WaitingDesign,
  current: DesignRequestState,
  jobStatus: string,
  nowIso: string,
): { kind: 'none' } | { kind: 'job'; input: { requestId: string }; drPatch: Record<string, unknown> } {
  if (jobStatus === 'queued' || jobStatus === 'running') return { kind: 'none' };
  if (!designStatusChangeAllowed(current, 'in_progress')) return { kind: 'none' };
  return { kind: 'job', input: { requestId: pick.id }, drPatch: { status: 'in_progress', lastPcTryAt: nowIso, updatedAt: nowIso } };
}

/** What a design_request job tells the PC, taken from the request doc only (never from the button that queued it). */
export function designJobFields(dr: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!dr) return {};
  const str = (k: string, max = 500) => (typeof dr[k] === 'string' && dr[k] ? { [k]: String(dr[k]).slice(0, max) } : {});
  const files = Array.isArray(dr.packFiles) ? { packFiles: (dr.packFiles as unknown[]).map(String).slice(0, 40) } : {};
  const baseTopic = typeof dr.topic === 'string' ? dr.topic.trim() : '';
  const brief = typeof dr.promptBrief === 'string' ? dr.promptBrief.trim() : '';
  const combinedTopic = baseTopic && brief ? `${baseTopic} | ${brief}` : baseTopic || brief;
  return {
    ...(combinedTopic ? { topic: combinedTopic.slice(0, 1000) } : {}),
    ...str('format', 20),
    ...str('source', 40),
    ...str('postId', 120),
    ...str('packDir', 400),
    ...files,
  };
}

/** pc-job-done for a design_request: the same rules as covers, always Canva (posts never use the image AI). */
export function designDonePatch(
  jobId: string,
  error: string,
  dr: DesignRequestState | null | undefined,
  nowIso: string,
): { drPatch: Record<string, unknown>; mailOwner: boolean } | null {
  const after = coverRequestAfterDone(jobId, error, dr, 'canva');
  if (!after) return null;
  const exhausted = Boolean(error) && after.status === 'waiting_for_pc' && after.canvaFails >= 3;
  const nowMs = Date.parse(nowIso) || Date.now();
  const retryAfter =
    error && !exhausted && after.status !== 'completed'
      ? new Date(nowMs + nextFailureBackoffMs(after.canvaFails, /canva is not connected|quota|limit|429/i.test(error))).toISOString()
      : undefined;
  return {
    mailOwner: after.mailOwner || exhausted,
    drPatch: {
      status: exhausted ? 'failed' : after.status,
      canvaFails: after.canvaFails,
      ...(retryAfter ? { retryAfter } : {}),
      updatedAt: nowIso,
    },
  };
}

/**
 * The server's compare-and-set for a design request. in_progress only from a waiting state, or by the job that
 * holds it (fromJobId). Leaving in_progress is refused when the caller names a job that is not the one running.
 */
export function designStatusChangeAllowed(
  cur: DesignRequestState,
  next: string,
  _jobId?: string,
  fromJobId?: string,
): boolean {
  const st = String(cur.status || '');
  if (next === 'in_progress') {
    if (st === 'waiting_for_pc' || st === 'waiting_for_canva') return true;
    return st === 'in_progress' && Boolean(fromJobId) && cur.jobId === fromJobId;
  }
  if (st === 'in_progress' && fromJobId && cur.jobId !== fromJobId) return false;
  return true;
}

/** Owner 2026-12-14: the PC counts as off for the warning mail after 15 minutes without a check-in. */
export const PC_OFFLINE_MAIL_AFTER_MS = 15 * 60 * 1000;

/**
 * Owner 2026-12-14: ONE mail per IST day when the PC helper has not checked in for 15 minutes during PC hours
 * (11:00-20:00 IST). Never on Sunday: the PC is off then.
 */
export function pcOfflineMailDue(
  seenAt: string | undefined,
  lastDayKey: string | undefined,
  nowIso: string,
): { send: boolean; dayKey: string } {
  const nowMs = Date.parse(nowIso);
  const ist = new Date(nowMs + 5.5 * 60 * 60 * 1000);
  const dayKey = ist.toISOString().slice(0, 10);
  const seenMs = Date.parse(String(seenAt || ''));
  const quiet = !Number.isFinite(seenMs) || nowMs - seenMs >= PC_OFFLINE_MAIL_AFTER_MS;
  const send = quiet && insidePcHoursIst(new Date(nowMs)) && ist.getUTCDay() !== 0 && lastDayKey !== dayKey;
  return { send, dayKey };
}

export interface PcQueueConfig {
  autoQueuePaused?: boolean;
  pausedBrands?: string[];
  updatedAt?: string;
  updatedBy?: string;
}

/** Normalize raw Firestore `system/pcQueueConfig` fields into deterministic boolean + deduplicated brand IDs. */
export function normalizePcQueueConfig(raw: unknown): { autoQueuePaused: boolean; pausedBrands: string[] } {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pausedBrands = Array.isArray(rec.pausedBrands)
    ? Array.from(new Set(rec.pausedBrands.map((b) => String(b || '').trim()).filter(Boolean)))
    : [];
  return {
    autoQueuePaused: rec.autoQueuePaused === true,
    pausedBrands,
  };
}

/** Exclude waiting auto-queue items when global pause or per-brand pause is enabled. */
export function filterWaitingAutoRequests<T extends { brandId: string }>(
  requests: readonly T[],
  cfg?: PcQueueConfig | null,
): T[] {
  const norm = normalizePcQueueConfig(cfg);
  if (norm.autoQueuePaused) return [];
  if (norm.pausedBrands.length === 0) return [...requests];
  const paused = new Set(norm.pausedBrands);
  return requests.filter((r) => !paused.has(String(r.brandId || '')));
}

export function pcOfflineMail(seenAt: string | undefined): { subject: string; lines: string[] } {
  const last = Number.isFinite(Date.parse(String(seenAt || ''))) ? `Last seen ${madeOnLabel(seenAt)}.` : 'Last seen: never.';
  return {
    subject: 'The Brand Studio helper on the PC is off',
    lines: [
      `The PC helper (BrandStudio CLI Bridge) has not checked in for 15 minutes. ${last}`,
      'No job is lost: designs, covers and articles wait and run when the helper is back. A job that was running starts again within 50 minutes.',
      'Check that the PC is on and logged in. Windows starts the helper again within 5 minutes; if it does not, run the "BrandStudio CLI Bridge" task in Task Scheduler.',
    ],
  };
}
