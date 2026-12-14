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

/** The only actions the PC key may call; every other action is refused for it. */
export const PC_KEY_ACTIONS = [
  'bridge-daily-plan',
  'bridge-writer-failed',
  'bridge-upload-visual',
  'bridge-save-article',
  'bridge-attach-cover',
  'bridge-heartbeat',
  'pc-jobs-next',
  'pc-job-done',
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

export interface PcBridgeSignal {
  seenAt: string;
  bridgeVersion: string;
  providers: string[];
  canvaConnected: boolean;
}

/** The `system/pcBridge` doc from a heartbeat: known fields only, stamped with the server's time. */
export function cleanHeartbeat(body: Record<string, unknown>, nowIso: string): PcBridgeSignal {
  const providers = Array.isArray(body.providers) ? body.providers.map((p) => String(p)) : [];
  return {
    seenAt: nowIso,
    bridgeVersion: String(body.bridgeVersion || '').replace(/[^0-9A-Za-z._-]/g, '').slice(0, 40),
    providers: KNOWN_PROVIDERS.filter((p) => providers.includes(p)),
    canvaConnected: body.canvaConnected === true,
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
  cover: ['articleId'],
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
}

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
): { status: 'completed' | 'waiting_for_canva' | 'waiting_for_pc'; mailOwner: boolean } | null {
  if (!dr || dr.jobId !== jobId) return null;
  if (!error) return { status: 'completed', mailOwner: false };
  const canva = /canva is not connected/i.test(error);
  return { status: canva ? 'waiting_for_canva' : 'waiting_for_pc', mailOwner: canva };
}

export interface WaitingCover {
  id: string;
  status: string;
  createdAt: string;
  brandId: string;
  articleId?: string;
  lastPcTryAt?: string;
}

/**
 * Each new article gets its cover without anyone pressing: the oldest waiting article cover becomes a PC job,
 * only while the PC is on with Canva signed in, inside PC hours, and not one the PC tried in the last hour.
 */
export function pickAutoCover(
  requests: readonly WaitingCover[],
  signal: PcBridgeSignal | undefined,
  nowMs: number = Date.now(),
): WaitingCover | null {
  if (!signal?.canvaConnected || !pcSignalFresh(signal.seenAt, nowMs) || !insidePcHoursIst(new Date(nowMs))) return null;
  const open = requests
    .filter((r) => r.id.startsWith('dr-artcov-') && Boolean(r.articleId))
    .filter((r) => r.status === 'waiting_for_pc' || r.status === 'waiting_for_canva')
    .filter((r) => {
      const t = Date.parse(String(r.lastPcTryAt || ''));
      return !Number.isFinite(t) || nowMs - t >= AUTO_COVER_RETRY_MS;
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return open[0] ?? null;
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
