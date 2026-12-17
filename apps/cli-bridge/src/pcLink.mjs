import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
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

export async function sendHeartbeat({ call, providers, canvaConnected, version, providerHealth }) {
  const healthSnap = typeof providerHealth === 'function' ? await providerHealth() : providerHealth;
  const r = await call({
    action: 'bridge-heartbeat',
    bridgeVersion: version,
    providers: providers(),
    canvaConnected: Boolean(await canvaConnected()),
    ...(healthSnap && typeof healthSnap === 'object' ? { providerHealth: healthSnap } : {}),
  });
  refused(r, 'PC heartbeat');
  return r;
}

/**
 * Activity log (owner ask, 2026-12-17): the PC tells Brand Studio when it calls Canva or an AI tool, when the
 * tool returns, and when it fails. Only the tool, the step, ids, how long it took and a cleaned error go out;
 * never a prompt, a picture, a key or a file path. Sending is best effort: a log problem never stops a job.
 */
export function makeActivityReporter({ call, log = console, now = () => Date.now() }) {
  return (brandId, item) => {
    const entry = { ...item, at: new Date(now()).toISOString() };
    if (entry.step === 'fail' && entry.error !== undefined) entry.error = String(entry.error).slice(0, 300);
    Promise.resolve()
      .then(() => call({ action: 'bridge-activity', brandId, items: [entry] }))
      .then((r) => {
        if (r && r.res && !r.res.ok) log.warn(`Activity log refused (${r.res.status}).`);
      })
      .catch((err) => log.warn(`Activity log failed: ${err?.message || err}`));
  };
}

/** Runs one tool step and reports call, return or fail around it. */
async function reported(report, brandId, base, run, now = () => Date.now()) {
  const t0 = now();
  report(brandId, { ...base, step: 'call' });
  try {
    const out = await run();
    report(brandId, { ...base, step: 'return', ms: now() - t0 });
    return out;
  } catch (err) {
    report(brandId, { ...base, step: 'fail', ms: now() - t0, error: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}

const noReport = () => {};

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
export function startPcLink({ call, routines, providers, canvaConnected, version, providerHealth, log = console }) {
  let busy = false;
  const beat = () =>
    sendHeartbeat({ call, providers, canvaConnected, version, providerHealth }).catch((err) => log.warn(`PC heartbeat failed: ${err?.message || err}`));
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
  report = noReport,
}) {
  return async ({ brandId, input, jobId }) => {
    const articleId = String(input.articleId || '');
    const title = String(input.title || '').trim();
    if (!articleId || !title) throw new Error('A cover job needs the article id and title.');
    const maker = input.maker === 'ai' ? 'ai' : 'canva';
    if (maker === 'ai') {
      if (!AI_COVER_BRANDS.has(brandId)) throw new Error(`The AI cover backup has no layout for brand "${brandId}" yet.`);
      const packDir = resolve(packsRoot, 'ai-covers', `${brandId}-${articleId}-${Date.now().toString(36)}`.replace(/[^A-Za-z0-9_-]/g, '-'));
      const base = { tool: 'ai_image', purpose: 'cover', jobId, articleId };
      await reported(report, brandId, base, () => makeAiCover({ title, brandId, packDir }));
      return uploadAndAttach({ call, brandId, articleId, packDir, maker });
    }
    const packDir = await reported(report, brandId, { tool: 'canva', purpose: 'cover', jobId, articleId }, () =>
      runCanvaPackJob({
        f,
        localBase,
        sleep,
        maxWaitMs,
        what: 'cover',
        body: { brandId, topicPrompt: title, postCount: 1, coverOnly: true, articleTitle: title },
      }),
    );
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

/** Starts one Path A Canva pack job on this bridge and waits for it. Returns its pack folder. */
async function runCanvaPackJob({ f, localBase, sleep, maxWaitMs, what, body }) {
  const start = await f(`${localBase}/generate-plugin-pack`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const started = await start.json().catch(() => ({}));
  if (!start.ok || !started.ok || !started.jobId) throw new Error(started.error || `The ${what} job did not start.`);
  const t0 = Date.now();
  let job;
  for (;;) {
    if (Date.now() - t0 > maxWaitMs) throw new Error(`The ${what} job ran past ${Math.round(maxWaitMs / 60000)} minutes.`);
    await sleep(5000);
    const jr = await f(`${localBase}/jobs/${encodeURIComponent(started.jobId)}`);
    job = (await jr.json().catch(() => ({}))).job;
    if (!job) throw new Error(`The bridge lost the ${what} job.`);
    if (job.status === 'failed') throw new Error(job.error || `The ${what} job failed.`);
    if (job.status === 'completed') break;
  }
  return String(job.packDir || started.packDir || '');
}

const POST_MEDIA_TYPES = { '.png': 'image/png', '.gif': 'image/gif', '.mp4': 'video/mp4' };

/** A file named by the pack, only inside the pack folder. */
function packFile(packDir, rel) {
  const root = resolve(packDir);
  const target = resolve(root, String(rel || ''));
  if (!target.startsWith(root + sep)) throw new Error(`Blocked path outside pack directory: "${rel}"`);
  return target;
}

/**
 * Owner 2026-12-14: a daily post's picture or Reel, made in Canva by the PC on its own (design_request jobs).
 * The pack folder is recorded on the request first, so a rerun (the post upload or save failed) only uploads
 * and saves again: the design is never made twice. A recorded pack that is gone fails the job; it is not re-made.
 * Canva signed out: /generate-plugin-pack refuses with "Canva is not connected" and the request waits for Canva.
 */
export function makeDesignRoutine({
  call,
  localBase,
  fetch: f = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  maxWaitMs = 45 * 60 * 1000,
  defaultProvider = 'gemini',
  report = noReport,
}) {
  return async ({ brandId, input, jobId }) => {
    const requestId = String(input.requestId || '');
    const topic = String(input.topic || '').trim();
    if (!requestId || !jobId) throw new Error('A design job needs its request id.');
    let packDir = String(input.packDir || '').trim();
    if (packDir) {
      if (!existsSync(resolve(packDir, 'social-pack.json'))) throw new Error('The recorded pack is gone; it is not made again.');
    } else {
      if (!topic) throw new Error('A design job needs its topic.');
      const format = String(input.format || 'carousel');
      packDir = await reported(report, brandId, { tool: 'canva', purpose: 'design', jobId }, () =>
        runCanvaPackJob({ f, localBase, sleep, maxWaitMs, what: 'post design', body: { brandId, topicPrompt: topic, postCount: 1, format } }),
      );
    }
    const manifest = JSON.parse(readFileSync(resolve(packDir, 'social-pack.json'), 'utf8'));
    const post = (Array.isArray(manifest) ? manifest : manifest?.posts || [])[0];
    if (!post) throw new Error('The pack has no post.');
    const files = (Array.isArray(post.mediaFiles) ? post.mediaFiles : []).map((x) => String(x || '').trim()).filter(Boolean);
    if (files.length === 0) throw new Error('The pack post has no media files.');
    if (!input.packDir) {
      const rec = await call({ action: 'bridge-record-pack', requestId, jobId, packDir, files });
      refused(rec, 'Recording the pack');
    }
    const mediaUrls = [];
    for (const [i, rel] of files.entries()) {
      const target = packFile(packDir, rel);
      const ext = extname(target).toLowerCase();
      const contentType = POST_MEDIA_TYPES[ext];
      if (!contentType) throw new Error(`The pack file "${rel}" is not a PNG, GIF or MP4.`);
      const up = await call({
        action: 'bridge-upload-visual',
        purpose: 'post',
        brandId,
        name: `post-${requestId}-${i + 1}${ext}`.replace(/[^a-z0-9._-]/gi, '-').toLowerCase(),
        contentType,
        dataBase64: readFileSync(target).toString('base64'),
      });
      if (!up.res.ok || !up.json.url) throw new Error(up.json.error || 'A post media upload failed.');
      mediaUrls.push(up.json.url);
    }
    let coverUrl = '';
    const coverRel = typeof post.coverFile === 'string' ? post.coverFile.trim() : '';
    if (coverRel && !files.includes(coverRel)) {
      const coverTarget = packFile(packDir, coverRel);
      const coverExt = extname(coverTarget).toLowerCase();
      const coverType = POST_MEDIA_TYPES[coverExt];
      if (coverType && coverType.startsWith('image/')) {
        const upCover = await call({
          action: 'bridge-upload-visual',
          purpose: 'post',
          brandId,
          name: `post-${requestId}-cover${coverExt}`.replace(/[^a-z0-9._-]/gi, '-').toLowerCase(),
          contentType: coverType,
          dataBase64: readFileSync(coverTarget).toString('base64'),
        });
        if (upCover.res.ok && upCover.json.url) coverUrl = upCover.json.url;
      }
    }
    const saved = await call({
      action: 'bridge-save-post',
      requestId,
      jobId,
      mediaUrls,
      ...(coverUrl ? { coverUrl } : {}),
      captions: {
        instagramCaption: String(post.instagramCaption || ''),
        facebookText: String(post.facebookText || ''),
        linkedinText: String(post.linkedinText || ''),
        ...(post.googleBusinessText ? { googleBusinessText: String(post.googleBusinessText) } : {}),
      },
      provider: defaultProvider || 'gemini',
    });
    if (!saved.res.ok || !saved.json.postId) throw new Error(saved.json.error || 'The post could not be saved.');
    return { postId: saved.json.postId };
  };
}
