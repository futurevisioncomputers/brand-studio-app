import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { extname, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_BRAND_API, WRITER_TOKEN_PATH, readWriterToken, runAllEnabledFromCli } from './nightly-articles.mjs';
import { loadSeriesKit, reelsFirstError, seriesPromptBlock } from './seriesKit.mjs';
import { makeActivityReporter, makeCoverRoutine, makeDesignRoutine, makePcCall, startPcLink } from './pcLink.mjs';
import { PC_HOURS_NOTE, insidePcHours, nextPcWindowStart } from './pcHours.mjs';
import { createCanvaChecker, resolveCanvaProvider, runCanvaMcpCheck } from './canvaCheck.mjs';
import { createProviderHealth, PROVIDER_HEALTH_PATH } from './providerHealth.mjs';
import { getScannerStatus, readScannerConfig, saveScannerConfig, scanReadOnlyChats } from './whatsappScanner.mjs';
import {
  APP_ROOT,
  CANVA_CATALOG_PATH,
  CANVA_USED_TEMPLATES_PATH,
  PATH_A_DEFAULT_TIMEOUT_MS,
  WORKSPACE_ROOT,
  buildArticleDraftPrompt,
  buildArticleIllustratePrompt,
  buildAutoCampaignPrompt,
  buildPluginPackJobPrompt,
  buildPostDraftPrompt,
  createProviderLimiter,
  detectAvailableProviders,
  ensurePackReelAudio,
  executeLocalCliPrompt,
  executeWorkspaceCliJob,
  isProviderLimitError,
  parseCliJsonResponse,
  recordUsedCanvaTemplates,
  makeArticleVisuals,
  renderArticleMotions,
  resolvePathAProvider,
  resolveProvider,
  runCliWithLimitFallback,
  runNerditCraftAudit,
  validateCanvaPackManifest,
} from './runner.mjs';

const DEFAULT_PORT = Number(process.env.PORT || 4319);
const BRIDGE_VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || '0.0.0');
  } catch {
    return '0.0.0';
  }
})();
const DEFAULT_HOST = process.env.HOST || '127.0.0.1';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://fv-brand-studio.web.app',
  'https://fv-brand-studio.firebaseapp.com',
];

export function isAllowedBridgeOrigin(origin, extraOrigins = process.env.ALLOWED_ORIGINS) {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  const allowed = new Set(DEFAULT_ALLOWED_ORIGINS);
  if (extraOrigins) {
    for (const item of String(extraOrigins).split(',')) {
      const clean = item.trim();
      if (clean) allowed.add(clean);
    }
  }
  return allowed.has(origin);
}

/** Applies CORS + Chrome Private Network Access headers (needed when HTTPS Hosting calls localhost). */
export function applyBridgeCors(req, res) {
  const origin = String(req.headers.origin || '');
  if (origin && isAllowedBridgeOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

const MEDIA_MIME_BY_EXT = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.m4v': 'video/mp4',
};

/** Resolves a file inside `packDir` while strictly preventing directory traversal outside the pack root. */
export function resolveSafePackPath(packDir, relativeFile) {
  const rootRaw = String(packDir || '').trim();
  const relRaw = String(relativeFile || '').trim();
  if (!rootRaw || !relRaw) {
    throw new Error('packDir and relative file path are required.');
  }
  const root = resolve(rootRaw);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Error('Pack directory does not exist.');
  }
  const target = resolve(root, relRaw);
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new Error(`Blocked path outside pack directory: "${relRaw}"`);
  }
  return { root, target };
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body exceeds 64 KB limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload.'));
      }
    });
    req.on('error', reject);
  });
}

export function createCliBridgeServer(deps = {}) {
  const getProviders = deps.detectAvailableProviders ?? detectAvailableProviders;
  const pickProvider = deps.resolveProvider ?? resolveProvider;
  const pickPathAProvider = deps.resolvePathAProvider ?? resolvePathAProvider;
  const runCli = deps.executeLocalCliPrompt ?? executeLocalCliPrompt;
  const runWorkspaceJob = deps.executeWorkspaceCliJob ?? executeWorkspaceCliJob;
  const auditCraft = deps.runNerditCraftAudit ?? runNerditCraftAudit;
  const renderMotions = deps.renderArticleMotions ?? renderArticleMotions;
  // Fix 53 part 5: a Canva design job runs only when the Canva connector is signed in.
  const canvaConnected = createCanvaChecker(deps.checkCanvaConnected ?? runCanvaMcpCheck);
  const limiter = deps.providerLimiter ?? createProviderLimiter();
  const jobsDir = deps.jobsDir ?? resolve(APP_ROOT, 'apps', 'cli-bridge', '.jobs');
  const health =
    deps.providerHealth ??
    createProviderHealth({
      filePath: deps.providerHealthPath ?? (deps.jobsDir ? resolve(deps.jobsDir, 'provider-health.json') : PROVIDER_HEALTH_PATH),
    });

  function runCliAuto(provider, availableProviders, prompt, timeoutMs, allowFallback = true) {
    return runCliWithLimitFallback({
      provider,
      availableProviders,
      prompt,
      timeoutMs,
      runCli,
      limiter,
      health,
      allowFallback,
    });
  }

  /** Fix 53: the article's animated visuals, with one retry (runner.mjs makeArticleVisuals). */
  function makeVisuals(provider, body, markdown, motions, packDir, availableProviders = getProviders()) {
    return makeArticleVisuals({
      provider,
      body,
      markdown,
      motions,
      packDir,
      runCli: (p, pr, t) => runCliAuto(p, availableProviders, pr, t).then((r) => r.output),
      renderMotions,
    });
  }
  const usedTemplatesPath = deps.usedTemplatesPath ?? CANVA_USED_TEMPLATES_PATH;
  // Fix 53: where the PC daily writer's token is kept (git-ignored), handed over by the app's Settings.
  const writerTokenPath = deps.writerTokenPath ?? WRITER_TOKEN_PATH;
  // Fix 55: the clock for PC hours (tests set it).
  const now = typeof deps.now === 'function' ? deps.now : () => new Date();
  const checkCanvaPack =
    deps.validateCanvaPackManifest ??
    ((pack, currentDir = '') =>
      validateCanvaPackManifest(pack, deps.canvaCatalogPath ?? CANVA_CATALOG_PATH, usedTemplatesPath, currentDir));
  const packsRoot = deps.packsRoot ?? resolve(APP_ROOT, 'packs');
  const jobs = new Map();

  function saveJobRecord(record) {
    jobs.set(record.id, record);
    try {
      mkdirSync(jobsDir, { recursive: true });
      writeFileSync(resolve(jobsDir, `${record.id}.json`), JSON.stringify(record, null, 2));
    } catch {
      // ignore disk write issues in constrained test environments
    }
  }

  function loadJobRecord(jobId) {
    if (jobs.has(jobId)) return jobs.get(jobId);
    if (!/^[a-z0-9-]+$/i.test(jobId)) return null;
    const diskPath = resolve(jobsDir, `${jobId}.json`);
    if (!existsSync(diskPath)) return null;
    try {
      const parsed = JSON.parse(readFileSync(diskPath, 'utf8'));
      jobs.set(jobId, parsed);
      return parsed;
    } catch {
      return null;
    }
  }

  return createServer(async (req, res) => {
    applyBridgeCors(req, res);

    const origin = String(req.headers.origin || '');
    if (origin && !isAllowedBridgeOrigin(origin)) {
      sendJson(res, 403, { ok: false, error: `Origin "${origin}" is not allowed.` });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'POST' && url.pathname === '/writer-token') {
      const body = await readJsonBody(req);
      const token = String(body.token || '').trim();
      if (!/^bsw_[0-9a-f]{64}$/.test(token)) {
        sendJson(res, 400, { ok: false, error: 'Not a PC writer token.' });
        return;
      }
      writeFileSync(writerTokenPath, `${token}\n`, 'utf8');
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/canva-status') {
      const requested = url.searchParams.get('provider') || process.env.CLI_PROVIDER;
      const resolved = await resolveCanvaProvider({
        canvaConnected,
        available: getProviders(),
        preferred: requested,
        pickPathAProvider,
        isLimited: (p) => limiter.isLimited(p) || health.isCoolingDown(p),
        orderCandidates: health.orderProviders,
      });
      sendJson(res, 200, { ok: true, canvaConnected: resolved.canvaConnected, provider: resolved.provider || 'gemini' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/whatsapp/status') {
      const cfg = readScannerConfig();
      const status = await getScannerStatus(cfg);
      sendJson(res, 200, { ok: true, mcpUrl: cfg.mcpUrl, ...status });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/whatsapp/config') {
      const body = await readJsonBody(req);
      const next = saveScannerConfig({
        ...(typeof body.mcpUrl === 'string' && body.mcpUrl.trim() ? { mcpUrl: body.mcpUrl.trim() } : {}),
        ...(typeof body.mcpToken === 'string' ? { mcpToken: body.mcpToken.trim() } : {}),
      });
      const status = await getScannerStatus(next);
      sendJson(res, 200, { ok: true, mcpUrl: next.mcpUrl, tokenConfigured: Boolean(next.mcpToken), ...status });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/whatsapp/scan-chats') {
      const body = await readJsonBody(req);
      const cfg = readScannerConfig();
      const scanned = await scanReadOnlyChats(cfg, {
        since: typeof body.since === 'string' ? body.since : '30d',
        personalFilter: body.personalFilter !== false,
        enquiryMarkers: Array.isArray(body.enquiryMarkers) ? body.enquiryMarkers : undefined,
        studentMarkers: Array.isArray(body.studentMarkers) ? body.studentMarkers : undefined,
        blockedPhones: Array.isArray(body.blockedPhones) ? body.blockedPhones : undefined,
        limit: Number(body.limit) || 30,
      });
      sendJson(res, scanned.ok ? 200 : 400, scanned);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      const availableProviders = getProviders();
      const provider = pickProvider(process.env.CLI_PROVIDER, availableProviders);
      sendJson(res, provider ? 200 : 503, {
        ok: Boolean(provider),
        provider,
        availableProviders,
        providerHealth: health.snapshot(),
        localOnly: true,
        zeroApiKeys: true,
        error: provider ? undefined : 'No local AI CLI found on PATH (install/login codex, claude, or gemini).',
      });
      return;
    }

    if (req.method === 'POST' && (url.pathname === '/draft-post' || url.pathname === '/draft-article')) {
      try {
        const body = await readJsonBody(req);
        const availableProviders = getProviders();
        const requested = typeof body.provider === 'string' ? body.provider : process.env.CLI_PROVIDER;
        const provider = pickProvider(requested, availableProviders);
        if (!provider) {
          sendJson(res, 503, {
            ok: false,
            error: 'No matching local AI CLI is installed on PATH (codex, claude, or gemini).',
          });
          return;
        }

        const prompt =
          url.pathname === '/draft-post' ? buildPostDraftPrompt(body) : buildArticleDraftPrompt(body);
        const allowFallback = !requested || requested === 'auto';
        const ran = await runCliAuto(provider, availableProviders, prompt, 120_000, allowFallback);
        const usedProvider = ran.provider;
        const parsed = parseCliJsonResponse(ran.output);

        if (url.pathname === '/draft-post') {
          const instagramCaption = String(parsed.instagramCaption || '');
          const facebookText = String(parsed.facebookText || '');
          const linkedinText = String(parsed.linkedinText || '');
          const craftAudit = await auditCraft({
            posts: [{ title: body.title, format: body.format, instagramCaption, facebookText, linkedinText }],
          });
          sendJson(res, 200, {
            ok: true,
            provider: usedProvider,
            instagramCaption,
            facebookText,
            linkedinText,
            craftAudit,
          });
          return;
        }

        const markdown = String(parsed.markdown || '');
        const brandSlug = String(body.brandId || body.brandName || 'brand')
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-') || 'brand';
        const articlePackDir = resolve(packsRoot, 'cli-articles', `${brandSlug}-${Date.now().toString(36)}`);
        const rendered = await makeVisuals(usedProvider, body, markdown, parsed.motions, articlePackDir, availableProviders);
        const craftAudit = await auditCraft({ articleMarkdown: markdown });
        sendJson(res, 200, {
          ok: true,
          provider: usedProvider,
          packDir: articlePackDir,
          markdown,
          secondaryKeywords: Array.isArray(parsed.secondaryKeywords)
            ? parsed.secondaryKeywords.map((x) => String(x)).filter(Boolean)
            : [],
          visualFiles: rendered.visualFiles,
          visualsRefused: rendered.refused,
          ...(rendered.visualFiles.length < 2 ? { visualsError: rendered.error || 'Fewer than 2 animated visuals passed.' } : {}),
          craftAudit,
        });
        return;
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to generate draft via local CLI.',
        });
        return;
      }
    }

    if (req.method === 'POST' && url.pathname === '/illustrate-article') {
      try {
        const body = await readJsonBody(req, 256 * 1024);
        const markdown = String(body.markdown || '').trim();
        if (!markdown) {
          sendJson(res, 400, { ok: false, error: 'markdown is required to illustrate an article.' });
          return;
        }
        const availableProviders = getProviders();
        const requested = typeof body.provider === 'string' ? body.provider : process.env.CLI_PROVIDER;
        const provider = pickProvider(requested, availableProviders);
        if (!provider) {
          sendJson(res, 503, { ok: false, error: 'No matching local AI CLI is installed on PATH (codex, claude, or gemini).' });
          return;
        }
        let motions = [];
        let activeProvider = provider;
        const allowFallback = !requested || requested === 'auto';
        try {
          const ran = await runCliAuto(provider, availableProviders, buildArticleIllustratePrompt(body), 120_000, allowFallback);
          activeProvider = ran.provider;
          const parsed = parseCliJsonResponse(ran.output);
          if (Array.isArray(parsed.motions)) motions = parsed.motions;
        } catch (err) {
          console.warn(`Make pictures: the CLI answer could not be read (${provider}): ${err instanceof Error ? err.message : err}`);
        }
        const brandSlug = String(body.brandId || body.brandName || 'brand')
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-') || 'brand';
        const articlePackDir = resolve(packsRoot, 'cli-articles', `${brandSlug}-illus-${Date.now().toString(36)}`);
        const rendered = await makeVisuals(activeProvider, body, markdown, motions, articlePackDir, availableProviders);
        if (rendered.visualFiles.length < 2) {
          sendJson(res, 422, {
            ok: false,
            provider: activeProvider,
            visualFiles: rendered.visualFiles,
            refused: rendered.refused,
            error: `${rendered.visualFiles.length} animated visuals passed; an article needs at least 2. ${rendered.refused
              .slice(0, 3)
              .map((r) => r.reason)
              .join(' ')}`.trim(),
          });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          provider: activeProvider,
          packDir: articlePackDir,
          visualFiles: rendered.visualFiles,
          refused: rendered.refused,
        });
        return;
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to make the animated visuals.',
        });
        return;
      }
    }

    if (req.method === 'POST' && url.pathname === '/auto-generate') {
      try {
        const body = await readJsonBody(req);
        const availableProviders = getProviders();
        const requested = typeof body.provider === 'string' ? body.provider : process.env.CLI_PROVIDER;
        const provider = pickProvider(requested, availableProviders);
        if (!provider) {
          sendJson(res, 503, {
            ok: false,
            error: 'No matching local AI CLI is installed on PATH (codex, claude, or gemini).',
          });
          return;
        }
        const prompt = buildAutoCampaignPrompt(body);
        const allowFallback = !requested || requested === 'auto';
        const ran = await runCliAuto(provider, availableProviders, prompt, 180_000, allowFallback);
        const activeProvider = ran.provider;
        const parsed = parseCliJsonResponse(ran.output);
        const posts = Array.isArray(parsed.posts) ? parsed.posts : [];
        const article = parsed.article && typeof parsed.article === 'object' ? parsed.article : null;
        let articlePackDir = '';
        let visualFiles = [];
        if (article?.markdown) {
          const brandSlug = String(body.brandId || body.brandName || 'brand')
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-') || 'brand';
          articlePackDir = resolve(packsRoot, 'cli-articles', `${brandSlug}-${Date.now().toString(36)}`);
          const rendered = await makeVisuals(
            activeProvider,
            { ...body, title: article.title || body.topicPrompt },
            article.markdown,
            article.motions,
            articlePackDir,
            availableProviders,
          );
          visualFiles = rendered.visualFiles;
        }
        const craftAudit = await auditCraft({
          posts,
          articleMarkdown: article?.markdown || '',
        });
        sendJson(res, 200, {
          ok: true,
          provider: activeProvider,
          posts,
          article,
          packDir: articlePackDir || undefined,
          visualFiles,
          craftAudit,
        });
        return;
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to auto-generate campaign via local CLI.',
        });
        return;
      }
    }

    if (req.method === 'POST' && url.pathname === '/check-craft') {
      try {
        const body = await readJsonBody(req);
        const audit = await auditCraft(body);
        sendJson(res, 200, audit);
        return;
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : 'Craft check failed.' });
        return;
      }
    }

    if (req.method === 'POST' && url.pathname === '/generate-plugin-pack') {
      try {
        const body = await readJsonBody(req);
        const availableProviders = getProviders();
        const requestedProvider = typeof body.provider === 'string' && body.provider.trim() ? body.provider.trim() : process.env.CLI_PROVIDER;
        if (!pickPathAProvider(availableProviders, requestedProvider)) {
          sendJson(res, 503, {
            ok: false,
            error: 'Path A Canva jobs require Gemini, Codex, or Claude CLI with Canva MCP connected.',
          });
          return;
        }
        // Owner 2026-12-15: an unknown series, or one with no approved template, is refused before any job starts.
        if (body.seriesId && !body.coverOnly) seriesPromptBlock(loadSeriesKit(body.brandId), body.seriesId);
        // Fix 53 part 5: check Canva first (fresh, no cache). In auto mode, fall back from Gemini to Claude if Claude holds Canva auth.
        const canvaPick = await resolveCanvaProvider({
          canvaConnected,
          available: availableProviders,
          preferred: requestedProvider,
          pickPathAProvider,
          force: true,
          isLimited: (p) => limiter.isLimited(p) || health.isCoolingDown(p),
          orderCandidates: health.orderProviders,
        });
        const provider = canvaPick.provider || pickPathAProvider(availableProviders, requestedProvider);
        if (!canvaPick.canvaConnected) {
          sendJson(res, 409, {
            ok: false,
            waitingForCanva: true,
            provider,
            error: `Canva is not connected on the PC (${provider === 'gemini' ? 'Gemini CLI' : provider === 'codex' ? 'Codex CLI' : 'Claude CLI'}). The design waits and is made once Canva is signed in.`,
          });
          return;
        }
        const brandSlug = String(body.brandId || 'brand')
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, '-');
        const jobId = `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const packDir = resolve(packsRoot, `${brandSlug}-${jobId}`);
        mkdirSync(packDir, { recursive: true });

        let jobRecord = {
          id: jobId,
          status: 'running',
          provider,
          brandId: brandSlug,
          packDir,
          step: `Starting Path A Canva + NERDIT Social Craft job via ${provider === 'gemini' ? 'Gemini' : provider === 'codex' ? 'Codex' : 'Claude'}...`,
          createdAt: new Date().toISOString(),
        };
        saveJobRecord(jobRecord);

        const allowAutoFallback = !requestedProvider || requestedProvider === 'auto';
        const fallbackPool = health.orderProviders(['gemini', 'codex', 'claude'].filter((p) => availableProviders.includes(p)));
        const tried = new Set();

        const runWithFallback = async (activeProvider) => {
          tried.add(activeProvider);
          const prompt = buildPluginPackJobPrompt({ ...body, packDir, provider: activeProvider, seriesKit: undefined });
          const isSeriesOrStaged = Boolean(body.seriesId && !body.coverOnly) || prompt.includes('Pre-staged unused fresh design ready:');
          const allowBrowserUse = activeProvider === 'codex' || !isSeriesOrStaged;
          const t0 = Date.now();
          try {
            const output = await runWorkspaceJob(
              activeProvider,
              prompt,
              PATH_A_DEFAULT_TIMEOUT_MS,
              (progressStep) => {
                jobRecord = { ...jobRecord, step: progressStep, updatedAt: new Date().toISOString() };
                saveJobRecord(jobRecord);
              },
              { allowBrowserUse },
            );
            const manifestPath = resolve(packDir, 'social-pack.json');
            if (!existsSync(manifestPath) && isProviderLimitError(output)) {
              throw new Error(String(output).replace(/\s+/g, ' ').trim().slice(-240));
            }
            if (existsSync(manifestPath)) {
              health.recordSuccess(activeProvider, Date.now() - t0);
            } else {
              health.recordFailure(activeProvider, 'Manifest social-pack.json was not created', Date.now() - t0);
            }
            return { output, manifestPath };
          } catch (err) {
            health.recordFailure(activeProvider, err, Date.now() - t0);
            if (isProviderLimitError(err)) limiter.markLimited(activeProvider);
            if (allowAutoFallback && isProviderLimitError(err)) {
              for (const nextProvider of fallbackPool) {
                if (tried.has(nextProvider) || limiter.isLimited(nextProvider) || health.isCoolingDown(nextProvider)) continue;
                if (await canvaConnected({ force: true, provider: nextProvider })) {
                  jobRecord = {
                    ...jobRecord,
                    provider: nextProvider,
                    step: `${activeProvider} token/usage limit reached — switching to ${nextProvider}...`,
                    updatedAt: new Date().toISOString(),
                  };
                  saveJobRecord(jobRecord);
                  return runWithFallback(nextProvider);
                }
              }
            }
            throw err;
          }
        };

        void runWithFallback(provider)
          .then(async ({ output, manifestPath }) => {
            if (!existsSync(manifestPath)) {
              const tail = String(output || '').replace(/\s+/g, ' ').trim().slice(-240);
              saveJobRecord({
                ...jobRecord,
                status: 'failed',
                error: tail
                  ? `Plugin job finished without creating social-pack.json inside packDir (${tail}).`
                  : 'Plugin job finished without creating social-pack.json inside packDir.',
                finishedAt: new Date().toISOString(),
              });
              return;
            }
            const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
            const tooStill = reelsFirstError(manifest, loadSeriesKit(brandSlug));
            const canvaCheck = tooStill ? { ok: false, error: tooStill } : checkCanvaPack(manifest, packDir);
            if (!canvaCheck.ok) {
              saveJobRecord({
                ...jobRecord,
                status: 'failed',
                error: canvaCheck.error,
                finishedAt: new Date().toISOString(),
              });
              return;
            }
            if (Array.isArray(canvaCheck.templateIds) && !deps.validateCanvaPackManifest) {
              recordUsedCanvaTemplates(canvaCheck.templateIds, packDir, usedTemplatesPath);
            }
            await ensurePackReelAudio(manifest, packDir, brandSlug, {
              ...(deps.muxReelAudio ? { mux: deps.muxReelAudio } : {}),
            });
            const craftAudit = await auditCraft({ posts: Array.isArray(manifest.posts) ? manifest.posts : [] });
            saveJobRecord({
              ...jobRecord,
              status: 'completed',
              step: 'Canva pack verified — importing creatives for Manager approval',
              craftAudit,
              finishedAt: new Date().toISOString(),
            });
          })
          .catch((err) => {
            saveJobRecord({
              ...jobRecord,
              status: 'failed',
              error: err instanceof Error ? err.message : 'Plugin pack job failed.',
              finishedAt: new Date().toISOString(),
            });
          });

        sendJson(res, 202, { ok: true, jobId, packDir, provider, status: 'running' });
        return;
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to start plugin pack job.',
        });
        return;
      }
    }

    if (req.method === 'GET' && url.pathname.startsWith('/jobs/')) {
      const jobId = decodeURIComponent(url.pathname.slice('/jobs/'.length)).trim();
      const job = loadJobRecord(jobId);
      if (!job) {
        sendJson(res, 404, { ok: false, error: 'Job not found.' });
        return;
      }
      sendJson(res, 200, { ok: true, job });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/load-pack') {
      try {
        const body = await readJsonBody(req);
        const manifestName = typeof body.manifestFile === 'string' && body.manifestFile.trim() ? body.manifestFile.trim() : 'social-pack.json';
        const { root, target } = resolveSafePackPath(body.packDir, manifestName);
        if (!target.toLowerCase().endsWith('.json') || !existsSync(target) || !statSync(target).isFile()) {
          sendJson(res, 404, { ok: false, error: `Manifest "${manifestName}" was not found inside "${root}".` });
          return;
        }
        const stat = statSync(target);
        if (stat.size > 1024 * 1024) {
          sendJson(res, 413, { ok: false, error: 'Pack manifest JSON exceeds 1 MB limit.' });
          return;
        }
        const pack = JSON.parse(readFileSync(target, 'utf8'));
        const canvaCheck = checkCanvaPack(pack, root);
        if (!canvaCheck.ok) {
          sendJson(res, 400, { ok: false, error: canvaCheck.error });
          return;
        }
        if (Array.isArray(canvaCheck.templateIds) && !deps.validateCanvaPackManifest) {
          recordUsedCanvaTemplates(canvaCheck.templateIds, root, usedTemplatesPath);
        }
        const posts = Array.isArray(pack) ? pack : Array.isArray(pack?.posts) ? pack.posts : [];
        const fileRefs = new Set();
        for (const p of posts) {
          for (const rel of Array.isArray(p?.mediaFiles) ? p.mediaFiles : []) {
            if (typeof rel === 'string' && rel.trim()) fileRefs.add(rel.trim());
          }
          if (typeof p?.coverFile === 'string' && p.coverFile.trim()) {
            fileRefs.add(p.coverFile.trim());
          }
        }
        if (typeof pack?.article?.coverFile === 'string' && pack.article.coverFile.trim()) {
          fileRefs.add(pack.article.coverFile.trim());
        }
        for (const vf of Array.isArray(pack?.article?.visualFiles) ? pack.article.visualFiles : []) {
          const rel = typeof vf === 'string' ? vf : vf?.relPath || (vf?.file ? `./diagrams/${vf.file}` : '');
          if (rel && rel.trim()) fileRefs.add(rel.trim());
        }
        const files = [];
        for (const rel of fileRefs) {
          const { target: mediaTarget } = resolveSafePackPath(root, rel);
          const ext = extname(mediaTarget).toLowerCase();
          const contentType = MEDIA_MIME_BY_EXT[ext];
          if (contentType && existsSync(mediaTarget) && statSync(mediaTarget).isFile()) {
            files.push({
              key: rel.replace(/\\/g, '/').replace(/^(\.\/)+/, ''),
              relPath: rel,
              size: statSync(mediaTarget).size,
              contentType,
            });
          }
        }
        sendJson(res, 200, { ok: true, packDir: root, pack, files });
        return;
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to load local plugin pack.',
        });
        return;
      }
    }

    if (req.method === 'POST' && url.pathname === '/crosspost-article') {
      try {
        const body = await readJsonBody(req);
        const mode = String(body.mode || 'local_poster').trim();
        if (mode === 'github_actions') {
          const repo = String(body.repo || 'futurevisioncomputers/nerdit-cloud-poster').trim();
          const workflow = String(body.workflow || 'hashnode-post.yml').trim();
          if (!/^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.test(repo) || !/^[A-Za-z0-9._-]+\.ya?ml$/.test(workflow)) {
            sendJson(res, 400, { ok: false, error: 'Invalid repo or workflow filename.' });
            return;
          }
          const child = spawn('gh', ['workflow', 'run', workflow, '-R', repo], {
            stdio: 'ignore',
            detached: true,
            windowsHide: true,
          });
          child.unref();
          sendJson(res, 200, {
            ok: true,
            mode,
            message: `Dispatched GitHub Action ${repo}/${workflow} via local gh CLI.`,
          });
          return;
        }

        // Fix 47: the Local Poster is NERDIT's article poster. It posts NerdIT articles only, so other brands are refused.
        if (String(body.websiteCmsType || '').trim() !== 'nerdit_firestore') {
          sendJson(res, 409, { ok: false, error: 'The Local Poster posts NerdIT articles only (website type NERDIT).' });
          return;
        }
        // Fix 55: an automatic start outside PC hours stays queued; the poster's own 11:00 run posts pending articles.
        if (String(body.trigger || '') === 'auto' && !insidePcHours(now())) {
          sendJson(res, 409, {
            ok: false,
            queued: true,
            startsAt: nextPcWindowStart(now()).toISOString(),
            error: `${PC_HOURS_NOTE}: the Local Poster's 11:00 IST run posts it.`,
          });
          return;
        }
        const posterScript = resolve(
          WORKSPACE_ROOT,
          'nerdit-plugin-json-generator/skills/nerdit-article-poster/scripts/scheduled_run.ps1',
        );
        const slug = String(body.slug || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        const cleanTitle = String(body.title || '').replace(/[\r\n"`$]+/g, ' ').trim().slice(0, 120);
        const rawUrl = String(body.canonicalUrl || '').trim();
        const safeUrl = /^https?:\/\/\S+$/i.test(rawUrl) ? rawUrl : '';
        const contextParts = [cleanTitle, safeUrl].filter(Boolean).join(' · ');
        const customPrompt = slug
          ? `Use the nerdit-article-poster skill: post article ${slug}${contextParts ? ` (${contextParts})` : ''}.`
          : 'Use the nerdit-article-poster skill: scheduled run.';
        const posterArgs = [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          posterScript,
          '-Prompt',
          customPrompt,
        ];
        if (typeof deps.runLocalPoster === 'function') {
          deps.runLocalPoster({ script: posterScript, args: posterArgs, prompt: customPrompt, slug, canonicalUrl: safeUrl });
        } else {
          if (!existsSync(posterScript)) {
            sendJson(res, 404, {
              ok: false,
              error: 'nerdit-article-poster script not found in workspace.',
            });
            return;
          }
          const child = spawn('powershell.exe', posterArgs, {
            stdio: 'ignore',
            detached: true,
            windowsHide: true,
          });
          child.unref();
        }
        sendJson(res, 200, {
          ok: true,
          mode: 'local_poster',
          slug: slug || undefined,
          message: slug
            ? `Started local NERDIT Chrome cross-poster for "${slug}" (WordPress, Blogger, Tumblr, Medium, Pinterest).`
            : 'Started local NERDIT scheduled Chrome cross-poster.',
        });
        return;
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to start local cross-poster.',
        });
        return;
      }
    }

    if (req.method === 'POST' && url.pathname === '/load-pack-file') {
      try {
        const body = await readJsonBody(req);
        const { target } = resolveSafePackPath(body.packDir, body.file);
        const ext = extname(target).toLowerCase();
        const contentType = MEDIA_MIME_BY_EXT[ext];
        if (!contentType) {
          sendJson(res, 400, { ok: false, error: 'Only image and video pack assets can be streamed.' });
          return;
        }
        if (!existsSync(target) || !statSync(target).isFile()) {
          sendJson(res, 404, { ok: false, error: 'Pack media file not found.' });
          return;
        }
        const stat = statSync(target);
        if (stat.size >= 100 * 1024 * 1024) {
          sendJson(res, 413, { ok: false, error: 'Pack media file must be under 100 MB.' });
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Length', String(stat.size));
        createReadStream(target).pipe(res);
        return;
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to read pack media asset.',
        });
        return;
      }
    }

    sendJson(res, 404, { ok: false, error: 'Not found.' });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const available = detectAvailableProviders();
  const provider = resolveProvider(process.env.CLI_PROVIDER, available);
  const sharedHealth = createProviderHealth({ filePath: PROVIDER_HEALTH_PATH });
  const server = createCliBridgeServer({ providerHealth: sharedHealth });
  server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
    console.log(
      `Brand Studio Local CLI Bridge listening on http://${DEFAULT_HOST}:${DEFAULT_PORT} ` +
        `(provider: ${provider ?? 'NONE'}, available: [${available.join(', ')}], zero API keys)`,
    );
    // Fix 53 part 6: with the PC key saved, the PC reports it is on (every 5 min) and runs queued jobs (every minute).
    const token = readWriterToken();
    if (!token) {
      console.log('No PC key yet: the PC-on signal and the job queue start after "Connect PC daily writer" in Settings.');
      return;
    }
    // The key file is read on every call: a new key saved from Settings works without a restart.
    const call = makePcCall({ apiUrl: String(process.env.BRAND_STUDIO_API_URL || DEFAULT_BRAND_API), token: () => readWriterToken() || token });
    const localBase = `http://127.0.0.1:${DEFAULT_PORT}`;
    const checker = createCanvaChecker();
    // Activity log: Canva and AI tool calls, returns and failures go to Brand Studio's log.
    const report = makeActivityReporter({ call });
    startPcLink({
      call,
      version: BRIDGE_VERSION,
      providers: () => detectAvailableProviders(),
      canvaConnected: () => checker({ available: detectAvailableProviders() }),
      providerHealth: () => sharedHealth.snapshot(),
      routines: {
        write_article: async () => {
          const r = await runAllEnabledFromCli({ manual: true });
          return { saved: (r.saved ?? []).join(',') || 'none', failed: (r.failed ?? []).length, note: r.skipped || '' };
        },
        cover: makeCoverRoutine({ call, localBase, report }),
        design_request: makeDesignRoutine({ call, localBase, defaultProvider: resolvePathAProvider(available) || 'gemini', report }),
      },
    });
  });
}
