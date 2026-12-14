import { readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { makeAiCover as realMakeAiCover } from './aiCover.mjs';
import { APP_ROOT } from './runner.mjs';

/** Brands the AI cover layout knows (logo, colours, footer). */
const AI_COVER_BRANDS = new Set(['futurevision', 'nerdit']);

/**
 * Fix 53 part 6: the PC calls out to Brand Studio; it never opens a port to the network.
 * - every 5 minutes: `bridge-heartbeat` (the PC-on signal, with the Canva state);
 * - every minute: `pc-jobs-next` claims one queued job, its own routine runs it, `pc-job-done` reports it.
 * Job input is data only: each type maps to one fixed routine here, never to a command or prompt given by the job.
 */

export const HEARTBEAT_MS = 5 * 60 * 1000;
export const JOB_POLL_MS = 60 * 1000;

/** A POST to brandApi with the PC key. */
// token: a string, or a function read on every call, so a key saved from Settings after the bridge started is used at once.
export function makePcCall({ apiUrl, token, fetch: f = fetch }) {
  return async (body) => {
    const key = typeof token === 'function' ? String(token() || '') : token;
    const res = await f(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Brand-Bridge-Token': key },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { res, json };
  };
}

/** A refused call (bad PC key, server error) throws, so the caller logs it instead of failing silently. */
function refused(r, what) {
  if (r?.res?.ok) return;
  const status = r?.res?.status ?? '?';
  throw new Error(`${what} refused (${status}): ${r?.json?.error || 'no reason given'}`);
}

export async function sendHeartbeat({ call, providers, canvaConnected, version }) {
  const r = await call({
    action: 'bridge-heartbeat',
    bridgeVersion: version,
    providers: providers(),
    canvaConnected: Boolean(await canvaConnected()),
  });
  refused(r, 'PC heartbeat');
  return r;
}

/** Claims one job and runs it. Returns the job id it ran, or null when there was none. */
export async function runPcJobOnce({ call, routines }) {
  const next = await call({ action: 'pc-jobs-next' });
  refused(next, 'PC job poll');
  const job = next.json?.job;
  if (!job || !job.id) return null;
  const routine = Object.prototype.hasOwnProperty.call(routines, job.type) ? routines[job.type] : undefined;
  if (typeof routine !== 'function') {
    await call({
      action: 'pc-job-done',
      jobId: job.id,
      error: `This PC cannot run "${job.type}" jobs from the queue yet: open Brand Studio on the PC and press the button there.`,
    });
    return job.id;
  }
  try {
    const result = (await routine({ brandId: job.brandId, input: job.input ?? {}, jobId: job.id })) ?? {};
    await call({ action: 'pc-job-done', jobId: job.id, result });
  } catch (err) {
    await call({ action: 'pc-job-done', jobId: job.id, error: err instanceof Error ? err.message : String(err) });
  }
  return job.id;
}

/** Starts both loops. One job at a time: a poll that finds a job still running is skipped. */
export function startPcLink({ call, routines, providers, canvaConnected, version, log = console }) {
  let busy = false;
  const beat = () =>
    sendHeartbeat({ call, providers, canvaConnected, version }).catch((err) => log.warn(`PC heartbeat failed: ${err?.message || err}`));
  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      await runPcJobOnce({ call, routines });
    } catch (err) {
      log.warn(`PC job poll failed: ${err?.message || err}`);
    } finally {
      busy = false;
    }
  };
  void beat();
  const t1 = setInterval(beat, HEARTBEAT_MS);
  const t2 = setInterval(() => void poll(), JOB_POLL_MS);
  return () => {
    clearInterval(t1);
    clearInterval(t2);
  };
}

/**
 * The cover routine: the same Path A cover job as the app's "Make cover" (Canva check first, fresh gallery template),
 * through this bridge's own local endpoint, then the PNG is uploaded and attached to its article.
 * Owner 2026-12-14: a job queued with maker 'ai' (Canva failed twice) skips Canva: the CLI image AI draws the
 * picture and the PC lays out the exact title, logo and footer (makeAiCover). Posts never come here.
 */
export function makeCoverRoutine({
  call,
  localBase,
  fetch: f = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  maxWaitMs = 45 * 60 * 1000,
  makeAiCover = realMakeAiCover,
  packsRoot = resolve(APP_ROOT, 'packs'),
}) {
  return async ({ brandId, input }) => {
    const articleId = String(input.articleId || '');
    const title = String(input.title || '').trim();
    if (!articleId || !title) throw new Error('A cover job needs the article id and title.');
    const maker = input.maker === 'ai' ? 'ai' : 'canva';
    if (maker === 'ai') {
      if (!AI_COVER_BRANDS.has(brandId)) throw new Error(`The AI cover backup has no layout for brand "${brandId}" yet.`);
      const packDir = resolve(packsRoot, 'ai-covers', `${brandId}-${articleId}-${Date.now().toString(36)}`.replace(/[^A-Za-z0-9_-]/g, '-'));
      await makeAiCover({ title, brandId, packDir });
      return uploadAndAttach({ call, brandId, articleId, packDir, maker });
    }
    const start = await f(`${localBase}/generate-plugin-pack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brandId, topicPrompt: title, postCount: 1, coverOnly: true, articleTitle: title }),
    });
    const started = await start.json().catch(() => ({}));
    if (!start.ok || !started.ok || !started.jobId) throw new Error(started.error || 'The cover job did not start.');
    const t0 = Date.now();
    let job;
    for (;;) {
      if (Date.now() - t0 > maxWaitMs) throw new Error('The cover job ran past 45 minutes.');
      await sleep(5000);
      const jr = await f(`${localBase}/jobs/${encodeURIComponent(started.jobId)}`);
      job = (await jr.json().catch(() => ({}))).job;
      if (!job) throw new Error('The bridge lost the cover job.');
      if (job.status === 'failed') throw new Error(job.error || 'The cover job failed.');
      if (job.status === 'completed') break;
    }
    const packDir = String(job.packDir || started.packDir || '');
    return uploadAndAttach({ call, brandId, articleId, packDir, maker });
  };
}

/** Uploads the pack's cover PNG and puts it on its article, saying who made it. */
async function uploadAndAttach({ call, brandId, articleId, packDir, maker }) {
  const manifest = JSON.parse(readFileSync(resolve(packDir, 'social-pack.json'), 'utf8'));
  const coverPath = resolve(packDir, String(manifest?.cover?.file || './media/article-cover.png'));
  if (!coverPath.startsWith(resolve(packDir) + sep)) throw new Error('The cover file is outside its pack.');
  if (statSync(coverPath).size > 3.5 * 1024 * 1024) throw new Error('The cover PNG is over 3.5 MB.');
  const name = `cover-${articleId}.png`.replace(/[^a-z0-9._-]/gi, '-').toLowerCase();
  const up = await call({
    action: 'bridge-upload-visual',
    brandId,
    name,
    contentType: 'image/png',
    dataBase64: readFileSync(coverPath).toString('base64'),
  });
  if (!up.res.ok || !up.json.url) throw new Error(up.json.error || 'The cover upload failed.');
  const at = await call({
    action: 'bridge-attach-cover',
    articleId,
    url: up.json.url,
    maker,
  });
  if (!at.res.ok) throw new Error(at.json.error || 'The cover could not be attached.');
  return maker === 'ai' ? { coverUrl: up.json.url, maker } : { coverUrl: up.json.url };
}
