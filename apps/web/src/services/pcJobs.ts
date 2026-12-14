import { articleCoverRequest as sharedArticleCoverRequest, type BrandProfile, type DesignRequest } from '@brand-studio/shared';

/** Fix 40: a Path A Canva job may run this long (the bridge's PATH_A_DEFAULT_TIMEOUT_MS). */
export const PC_JOB_MAX_WAIT_MS = 45 * 60 * 1000;

export interface PcJobState {
  status: string;
  step?: string;
  packDir?: string;
  error?: string;
}

/**
 * Waits for a CLI Bridge job until it completes or fails, or 45 minutes pass since it started (fix 40). After a
 * page reload, `startedAt` is the stored start, so the same job is resumed and the 45 minutes are not restarted.
 */
export async function waitForPcJob(opts: {
  fetchJob: () => Promise<PcJobState | null>;
  startedAt: number;
  onStep?: (step: string) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  intervalMs?: number;
  maxWaitMs?: number;
}): Promise<PcJobState> {
  const now = opts.now ?? (() => Date.now());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxWait = opts.maxWaitMs ?? PC_JOB_MAX_WAIT_MS;
  for (;;) {
    if (now() - opts.startedAt >= maxWait) {
      throw new Error('The Canva PC job is still running after 45 minutes. Nothing was loaded: check the PC, then press the button again.');
    }
    const job = await opts.fetchJob();
    if (!job) throw new Error('The CLI Bridge no longer knows this job (it restarted). Press "Design in Canva (PC)" again.');
    if (job.step) opts.onStep?.(job.step);
    if (job.status === 'failed') throw new Error(job.error || 'The Canva PC job failed.');
    if (job.status === 'completed') return job;
    await sleep(opts.intervalMs ?? 3000);
  }
}

/** Fix 42: the design request for an article's 16:9 cover, tied to the article by id (no captions, no post). */
export function articleCoverRequest(
  brand: Pick<BrandProfile, 'id' | 'name' | 'website'>,
  article: { id?: string; title: string; targetKeyword?: string },
  uid: string,
  nowIso: string,
): DesignRequest {
  return sharedArticleCoverRequest(brand.id, article, uid, nowIso);
}

/** Fix 53 part 5: Canva was not connected on the PC; the design waits (`waiting_for_canva`) and nothing was made. */
export class CanvaWaitError extends Error {
  constructor(message = 'Canva is not connected on the PC. The design waits and is made once Canva is signed in.') {
    super(message);
    this.name = 'CanvaWaitError';
  }
}

/** The error for a /generate-plugin-pack start answer, or null when the job started. */
export function pluginPackStartError(
  httpStatus: number,
  data: { ok?: boolean; jobId?: string; error?: string; waitingForCanva?: boolean },
): Error | null {
  if (data.waitingForCanva) return new CanvaWaitError(data.error || undefined);
  if (httpStatus >= 400 || !data.ok || !data.jobId) return new Error(data.error || 'Failed to launch plugin pack job.');
  return null;
}

/**
 * Fix 53 part 6: how a "make it on the PC" button works here. In a browser on the PC: call the bridge directly.
 * Elsewhere, with the PC's own signal fresh: queue a job for it (no offline mail). Only a stale signal is "offline".
 */
export function pcRoute(localBridgeReachable: boolean, pcSignalFresh: boolean): { route: 'local' | 'queue' | 'offline'; mailOwner: boolean } {
  if (localBridgeReachable) return { route: 'local', mailOwner: false };
  if (pcSignalFresh) return { route: 'queue', mailOwner: false };
  return { route: 'offline', mailOwner: true };
}

/** The PC daily writer's status line in Settings, from the PC's own signal (system/pcBridge). */
export function pcWriterStatus(
  s: { online: boolean; seenAt: string | null; canvaConnected: boolean },
  nowMs: number = Date.now(),
): { tone: 'ok' | 'warn' | 'off'; text: string } {
  const seen = Date.parse(String(s.seenAt || ''));
  if (!Number.isFinite(seen)) return { tone: 'off', text: 'Not connected yet' };
  const min = Math.max(0, Math.round((nowMs - seen) / 60_000));
  const ago = min === 0 ? 'just now' : `${min} min ago`;
  if (!s.online) return { tone: 'warn', text: `Connected · PC off or helper stopped (last seen ${ago})` };
  return {
    tone: 'ok',
    text: `Connected · PC on (seen ${ago}) · ${s.canvaConnected ? 'Canva signed in' : 'Canva NOT signed in: designs wait'}`,
  };
}
