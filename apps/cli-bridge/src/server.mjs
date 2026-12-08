import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import {
  buildArticleDraftPrompt,
  buildPostDraftPrompt,
  detectAvailableProviders,
  executeLocalCliPrompt,
  parseCliJsonResponse,
  resolveProvider,
} from './runner.mjs';

const DEFAULT_PORT = Number(process.env.PORT || 4319);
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
  const runCli = deps.executeLocalCliPrompt ?? executeLocalCliPrompt;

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

    if (req.method === 'GET' && url.pathname === '/health') {
      const availableProviders = getProviders();
      const provider = pickProvider(process.env.CLI_PROVIDER, availableProviders);
      sendJson(res, provider ? 200 : 503, {
        ok: Boolean(provider),
        provider,
        availableProviders,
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
        const raw = await runCli(provider, prompt);
        const parsed = parseCliJsonResponse(raw);

        if (url.pathname === '/draft-post') {
          sendJson(res, 200, {
            ok: true,
            provider,
            instagramCaption: String(parsed.instagramCaption || ''),
            facebookText: String(parsed.facebookText || ''),
            linkedinText: String(parsed.linkedinText || ''),
          });
          return;
        }

        sendJson(res, 200, {
          ok: true,
          provider,
          markdown: String(parsed.markdown || ''),
          secondaryKeywords: Array.isArray(parsed.secondaryKeywords)
            ? parsed.secondaryKeywords.map((x) => String(x)).filter(Boolean)
            : [],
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

    sendJson(res, 404, { ok: false, error: 'Not found.' });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const available = detectAvailableProviders();
  const provider = resolveProvider(process.env.CLI_PROVIDER, available);
  const server = createCliBridgeServer();
  server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
    console.log(
      `Brand Studio Local CLI Bridge listening on http://${DEFAULT_HOST}:${DEFAULT_PORT} ` +
        `(provider: ${provider ?? 'NONE'}, available: [${available.join(', ')}], zero API keys)`,
    );
  });
}
