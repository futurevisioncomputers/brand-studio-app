import type { BrandProfile, DesignRequest } from '@brand-studio/shared';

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
  return {
    id: `dr-artcov-${Date.now().toString(36)}`,
    brandId: brand.id,
    topic: `16:9 Canva Blog Cover: ${article.title.trim()}`,
    format: 'feed',
    targetKeyword: article.targetKeyword || article.title,
    kind: 'article_cover',
    ...(article.id ? { articleId: article.id } : {}),
    status: 'waiting_for_pc',
    source: 'auto_generate',
    createdBy: uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
