import { insidePcHoursIst } from '@brand-studio/shared';

/**
 * Fix 53 part 6: the PC-on signal and the PC job queue.
 * The bridge never opens a port: it calls out with the PC key, every 5 minutes (heartbeat) and every minute (jobs).
 */

export const PC_SIGNAL_FRESH_MS = 10 * 60 * 1000;
export const PC_CLAIM_STALE_MS = 30 * 60 * 1000;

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
  write_article: ['title', 'kind', 'targetKeyword'],
  write_post: ['topic', 'format'],
  article_visuals: ['articleId'],
  cover: ['articleId', 'title'],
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
