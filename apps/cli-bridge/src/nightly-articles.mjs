/**
 * Stage 2 Nightly Article Writer (`brand-studio-app/apps/cli-bridge/src/nightly-articles.mjs`).
 *
 * Runs locally on your PC via Task Scheduler / cron (`npm run nightly-articles`) or manually:
 * 1) Drafts long-form SEO Markdown articles using Codex/Claude/Gemini CLI (`zero API keys`)
 * 2) Audits output against NERDIT social-craft slop checks (`nerdit_craft_bridge.py`)
 * 3) Saves output under `brand-studio-app/packs/nightly-articles/` ready for Articles review & publishing.
 *
 * `--all-enabled` (fix 53, the daily task): asks Brand Studio which brands need today's article, writes each, and
 * saves it to Brand Studio for approval with the PC writer token (Settings → "Connect PC daily writer").
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PC_HOURS_NOTE, insidePcHours } from './pcHours.mjs';
import { createProviderHealth, PROVIDER_HEALTH_PATH } from './providerHealth.mjs';
import {
  buildArticleDraftPrompt,
  createProviderLimiter,
  detectAvailableProviders,
  executeLocalCliPrompt,
  parseCliJsonResponse,
  resolveProvider,
  runCliWithLimitFallback,
  runNerditCraftAudit,
  makeArticleVisuals,
  placeArticleVisualMd,
} from './runner.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..', '..', '..');

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      args[key.slice(2)] = next;
      i += 1;
    } else {
      args[key.slice(2)] = true;
    }
  }
  return args;
}

/** Terminal noise the AI tools print before the real error (Gemini CLI's 256-colour warning, colour codes). */
const TERMINAL_NOISE_RE = [
  /warning:\s*256-colou?r support not detected\.?/gi,
  /using a terminal with at least 256-colou?r support is recommended for a better visual experience\.?/gi,
  /warning:\s*true ?colou?r support not detected\.?/gi,
];

/**
 * A failure as Brand Studio's mail should quote it: noise removed, one line, cut at a word (the Dec 17 mail quoted the
 * colour warning and ended mid-word).
 */
export function cleanWriterErrorText(raw, max = 600) {
  let text = String(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');
  for (const re of TERMINAL_NOISE_RE) text = text.replace(re, ' ');
  text = text.replace(/\s+/g, ' ').trim() || 'no error text';
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const space = head.lastIndexOf(' ');
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s.,:;-]+$/, '')}…`;
}

export const DEFAULT_BRAND_API = 'https://asia-south1-fv-brand-studio.cloudfunctions.net/brandApi';
/** The PC writer token, saved by the CLI Bridge's /writer-token (git-ignored). */
export const WRITER_TOKEN_PATH = resolve(HERE, '..', '.writer-token');

export function readWriterToken() {
  const fromEnv = String(process.env.BRAND_STUDIO_BRIDGE_TOKEN || '').trim();
  if (fromEnv) return fromEnv;
  return existsSync(WRITER_TOKEN_PATH) ? readFileSync(WRITER_TOKEN_PATH, 'utf8').trim() : '';
}

/**
 * The daily run for every brand with the daily article on (fix 53): plan, write, keep a local copy, save to Brand
 * Studio. A brand that fails (short text, already saved) is reported and the others go on.
 */
/**
 * Fix 53: uploads each animated visual (GIF) and its still (PNG) through brandApi, places the GIF in the text and
 * returns the article's motionVisuals. A visual that fails to upload is left out (the picture gate counts the rest).
 */
async function uploadAndPlaceVisuals(call, brandId, day, written) {
  let markdown = String(written.markdown || '');
  const motionVisuals = [];
  const files = Array.isArray(written.visualFiles) ? written.visualFiles : [];
  const root = written.packDir ? resolve(written.packDir) : '';
  const upload = async (rel, contentType) => {
    const full = resolve(root, rel);
    if (!full.startsWith(root + sep)) throw new Error(`Visual path outside the pack: ${rel}`);
    const name = `${brandId}-${day}-${basename(full)}`;
    const r = await call({ action: 'bridge-upload-visual', brandId, name, contentType, dataBase64: readFileSync(full).toString('base64') });
    if (!r.res.ok || !r.json.url) throw new Error(`Visual upload failed (HTTP ${r.res.status}): ${r.json.error || 'no link'}`);
    return String(r.json.url);
  };
  for (let i = 0; i < files.length; i += 1) {
    const vf = files[i] || {};
    if (!root || !vf.relPath || !vf.still || !vf.style) continue;
    try {
      const gif = await upload(vf.relPath, 'image/gif');
      const png = await upload(vf.still, 'image/png');
      const caption = String(vf.caption || vf.alt || 'Teaching visual');
      markdown = placeArticleVisualMd(markdown, { url: gif, caption, anchorHeading: vf.anchorHeading, position: vf.position }, i);
      motionVisuals.push({ gif, png, style: vf.style, caption, ...(vf.alt ? { alt: String(vf.alt) } : {}) });
    } catch (err) {
      console.warn(`${brandId}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return { markdown, motionVisuals };
}

export async function runAllEnabledBrands({ apiUrl, token, fetch: f = fetch, writeArticle, saveFiles, now = new Date(), manual = false }) {
  // Fix 55: the automatic run works only inside PC hours; a run started by hand (--manual) works at any time.
  if (!manual && !insidePcHours(now)) {
    return { skipped: `${PC_HOURS_NOTE}: the daily writer runs from 11:00 IST.`, saved: [], failed: [] };
  }
  if (!token) {
    throw new Error('No PC writer token. In Brand Studio open Settings → Local LLM CLI Bridge → "Connect PC daily writer".');
  }
  const call = async (body) => {
    const res = await f(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Brand-Bridge-Token': token },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { res, json };
  };
  const plan = await call({ action: 'bridge-daily-plan' });
  if (!plan.res.ok || plan.json.ok === false) {
    throw new Error(`Brand Studio plan failed (HTTP ${plan.res.status}): ${plan.json.error || 'no reason given'}`);
  }
  const saved = [];
  const failed = [];
  // Activity log (owner ask, 2026-12-17): when the AI writer is called and how it ended. Best effort, no text sent.
  const activity = (brandId, item) =>
    call({ action: 'bridge-activity', brandId, items: [{ tool: 'ai_writer', purpose: 'article', at: new Date().toISOString(), ...item }] }).catch(
      () => undefined,
    );
  for (const brief of plan.json.briefs ?? []) {
    try {
      const t0 = Date.now();
      await activity(brief.brandId, { step: 'call' });
      let written;
      try {
        written = await writeArticle(brief);
      } catch (err) {
        await activity(brief.brandId, { step: 'fail', ms: Date.now() - t0, error: cleanWriterErrorText(err instanceof Error ? err.message : err, 300) });
        if (err && typeof err === 'object' && !err.stage) {
          try {
            err.stage = 'write';
          } catch {
            // keep the message only
          }
        }
        throw err;
      }
      await activity(brief.brandId, { step: 'return', ms: Date.now() - t0 });
      saveFiles(brief, written);
      const placed = await uploadAndPlaceVisuals(call, brief.brandId, plan.json.istDate || 'daily', written);
      const r = await call({
        action: 'bridge-save-article',
        brandId: brief.brandId,
        title: brief.title,
        kind: brief.kind,
        targetKeyword: brief.targetKeyword,
        secondaryKeywords: written.secondaryKeywords ?? [],
        markdown: placed.markdown,
        // Owner 2026-12-14: the card shows which tool wrote it.
        ...(written.provider ? { generatedBy: String(written.provider) } : {}),
        ...(placed.motionVisuals.length ? { motionVisuals: placed.motionVisuals } : {}),
      });
      if (r.res.ok && r.json.ok !== false) saved.push(brief.brandId);
      else failed.push({ brandId: brief.brandId, error: String(r.json.error || `HTTP ${r.res.status}`), stage: 'save', tool: written.provider });
    } catch (err) {
      failed.push({
        brandId: brief.brandId,
        error: err instanceof Error ? err.message : String(err),
        ...(err?.stage ? { stage: err.stage } : {}),
        ...(err?.provider ? { tool: String(err.provider) } : {}),
      });
    }
  }
  // Fix 53: each failure is reported, so the owner's 13:00 IST mail counts it.
  for (const item of failed) {
    await call({
      action: 'bridge-writer-failed',
      brandId: item.brandId,
      error: cleanWriterErrorText(item.error),
      ...(item.stage ? { stage: item.stage } : {}),
      ...(item.tool ? { tool: item.tool } : {}),
    }).catch(() => undefined);
  }
  return { istDate: plan.json.istDate, saved, failed };
}

const NERDIT_ROTATING_TOPICS = [
  'Python Backend Architecture with FastAPI & Pydantic',
  'SQL Query Tuning & Indexing for Real-World Apps',
  'Agentic AI Tool Calling & Multi-Agent Workflows',
  'Building Production RAG Systems with Hybrid Search',
  'Automated Pytest & CI/CD Pipelines for Python APIs',
  'Dockerizing Python & React Full-Stack Projects',
];

export async function runNightlyArticlesJob(options = {}) {
  const available = detectAvailableProviders();
  const provider = resolveProvider(options.provider || process.env.CLI_PROVIDER, available);
  if (!provider) {
    throw new Error('No local AI CLI found on PATH (install/sign in to codex, claude, or gemini).');
  }

  const requestedBrand = String(options.brand || 'nerdit').toLowerCase();
  const isNerdit = requestedBrand === 'nerdit';
  const defaultTopic = isNerdit
    ? NERDIT_ROTATING_TOPICS[new Date().getUTCDate() % NERDIT_ROTATING_TOPICS.length]
    : 'Complete Python & Agentic AI Roadmap for Students in Surat';

  const briefsPath = options.briefs ? resolve(APP_ROOT, options.briefs) : null;
  const briefs =
    briefsPath && existsSync(briefsPath)
      ? JSON.parse(readFileSync(briefsPath, 'utf8'))
      : [
          {
            brandId: requestedBrand,
            brandName: options.brandName || (isNerdit ? 'NERDIT' : 'Future Vision Computers Institute'),
            industry: options.industry || (isNerdit ? 'Online Tech Learning Platform' : 'IT & AI Career Training'),
            website: options.website || (isNerdit ? 'https://nerdit.in' : 'https://futurevisioncomputers.com'),
            title: options.topic || defaultTopic,
            kind: options.kind || 'career roadmap',
            targetKeyword: options.keyword || (isNerdit ? defaultTopic : 'python agentic ai course surat'),
            minWords: Number(options.minWords) || 650,
            maxWords: Number(options.maxWords) || 1400,
          },
        ];

  const outDir = resolve(APP_ROOT, options.out || 'packs/nightly-articles');
  mkdirSync(outDir, { recursive: true });
  const dateStamp = new Date().toISOString().slice(0, 10);
  const writtenFiles = [];

  const limiter = createProviderLimiter();
  const health = createProviderHealth({ filePath: PROVIDER_HEALTH_PATH });
  const allowFallback = !options.provider && (!process.env.CLI_PROVIDER || process.env.CLI_PROVIDER === 'auto');
  for (let i = 0; i < briefs.length; i += 1) {
    const brief = briefs[i];
    const prompt = buildArticleDraftPrompt(brief);
    const ran = await runCliWithLimitFallback({
      provider,
      availableProviders: available,
      prompt,
      timeoutMs: 180_000,
      runCli: executeLocalCliPrompt,
      limiter,
      health,
      allowFallback,
    });
    const parsed = parseCliJsonResponse(ran.output);
    const markdown = String(parsed.markdown || '');
    const craft = await runNerditCraftAudit({ articleMarkdown: markdown });

    const slug = String(brief.brandId || 'brand')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-');
    const outFile = resolve(outDir, `${dateStamp}-${slug}-${i + 1}.json`);
    const mdFile = resolve(outDir, `${dateStamp}-${slug}-${i + 1}.md`);

    const record = {
      generatedAt: new Date().toISOString(),
      provider: ran.provider,
      brandId: brief.brandId,
      title: brief.title,
      kind: brief.kind || 'buying guide',
      targetKeyword: brief.targetKeyword || brief.title,
      secondaryKeywords: Array.isArray(parsed.secondaryKeywords) ? parsed.secondaryKeywords : [],
      markdown,
      status: 'proposed',
      scheduledPublishAt: `${dateStamp}T10:00:00+05:30`,
      craftAudit: craft,
    };

    writeFileSync(outFile, JSON.stringify(record, null, 2), 'utf8');
    writeFileSync(mdFile, markdown, 'utf8');
    writtenFiles.push({ outFile, mdFile, title: brief.title, issuesCount: craft?.summary?.totalIssues ?? 0 });
  }

  return { provider, outDir, writtenFiles };
}

export async function runAllEnabledFromCli(args) {
  const available = detectAvailableProviders();
  const provider = resolveProvider(args.provider || process.env.CLI_PROVIDER, available);
  if (!provider) throw new Error('No local AI CLI found on PATH (install/sign in to codex, claude, or gemini).');
  const outDir = resolve(APP_ROOT, args.out || 'packs/nightly-articles');
  mkdirSync(outDir, { recursive: true });
  const dateStamp = new Date().toISOString().slice(0, 10);
  const limiter = createProviderLimiter();
  const health = createProviderHealth({ filePath: PROVIDER_HEALTH_PATH });
  const allowFallback = !args.provider && (!process.env.CLI_PROVIDER || process.env.CLI_PROVIDER === 'auto');
  return runAllEnabledBrands({
    apiUrl: String(args['api-url'] || process.env.BRAND_STUDIO_API_URL || DEFAULT_BRAND_API),
    token: readWriterToken(),
    manual: Boolean(args.manual),
    writeArticle: async (brief) => {
      const ran = await runCliWithLimitFallback({
        provider,
        availableProviders: available,
        prompt: buildArticleDraftPrompt(brief),
        timeoutMs: 180_000,
        runCli: executeLocalCliPrompt,
        limiter,
        health,
        allowFallback,
      });
      const activeProvider = ran.provider;
      const parsed = parseCliJsonResponse(ran.output);
      const markdown = String(parsed.markdown || '');
      const craft = await runNerditCraftAudit({ articleMarkdown: markdown });
      // Fix 53: the animated visuals, recorded on this PC (one retry through the illustrate prompt).
      const packDir = resolve(outDir, `${dateStamp}-${String(brief.brandId).replace(/[^a-z0-9-]+/gi, '-')}-visuals`);
      const visuals = await makeArticleVisuals({
        provider: activeProvider,
        body: brief,
        markdown,
        motions: parsed.motions,
        packDir,
        runCli: (p, pr, t) =>
          runCliWithLimitFallback({
            provider: p,
            availableProviders: available,
            prompt: pr,
            timeoutMs: t,
            runCli: executeLocalCliPrompt,
            limiter,
            health,
            allowFallback,
          }).then((r) => r.output),
      });
      if (visuals.visualFiles.length < 2) {
        console.warn(`${brief.brandId}: ${visuals.visualFiles.length} animated visuals passed; "Make pictures" in the app adds them.`);
      }
      return {
        provider: activeProvider,
        markdown,
        secondaryKeywords: Array.isArray(parsed.secondaryKeywords) ? parsed.secondaryKeywords : [],
        craft,
        packDir,
        visualFiles: visuals.visualFiles,
      };
    },
    saveFiles: (brief, written) => {
      const base = resolve(outDir, `${dateStamp}-${String(brief.brandId).replace(/[^a-z0-9-]+/gi, '-')}`);
      writeFileSync(`${base}.json`, JSON.stringify({ ...brief, ...written, generatedAt: new Date().toISOString() }, null, 2), 'utf8');
      writeFileSync(`${base}.md`, written.markdown, 'utf8');
    },
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseCliArgs(process.argv.slice(2));
  (args['all-enabled'] ? runAllEnabledFromCli(args) : runNightlyArticlesJob(args))
    .then((summary) => {
      console.log(JSON.stringify({ ok: true, ...summary }, null, 2));
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
