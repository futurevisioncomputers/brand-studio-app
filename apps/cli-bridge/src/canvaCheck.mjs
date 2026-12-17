import { spawn } from 'node:child_process';

/**
 * Fix 53 part 5: before any Canva design work, check that the Canva connector is signed in.
 * `claude mcp list` costs no model call: it only lists the connectors and their state.
 */

/** True when a Canva connector is enabled & authenticated (`gemini mcp list`, `claude mcp list`, or `codex mcp list --json`). */
export function parseCanvaMcpStatus(output) {
  const raw = String(output || '').trim();
  if (raw.startsWith('[')) {
    try {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        return list.some(
          (item) =>
            item &&
            /canva/i.test(String(item.name || '')) &&
            item.enabled !== false &&
            !item.disabled_reason &&
            /o_auth|bearer/i.test(String(item.auth_status || '')),
        );
      }
    } catch {
      // fall through to line parser
    }
  }
  return raw
    .split(/\r?\n/)
    .some(
      (line) =>
        /canva/i.test(line) &&
        (/\s-\s+(?:\S+\s+)?Connected\s*$/i.test(line) || /\benabled\s+(?:OAuth|Bearer)\b/i.test(line)) &&
        !/needs authentication|failed|disconnected|disabled|not logged in|unsupported/i.test(line),
    );
}

/** Runs `<provider> mcp list` (`codex`, `gemini`, or `claude`, 20 s max) and reads the Canva state. Any error counts as not connected. */
export function runCanvaMcpCheck(timeoutMs = 20_000, provider = 'gemini') {
  const cmd = provider === 'claude' ? 'claude' : provider === 'codex' ? 'codex' : 'gemini';
  const args = cmd === 'codex' ? ['mcp', 'list', '--json'] : ['mcp', 'list'];
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    let child;
    try {
      child = spawn(cmd, args, { shell: process.platform === 'win32', windowsHide: true });
    } catch {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      finish(false);
    }, timeoutMs);
    child.stdout?.on('data', (d) => {
      out += String(d);
    });
    child.on('error', () => finish(false));
    child.on('close', () => finish(parseCanvaMcpStatus(out)));
  });
}

const CANVA_PROVIDER_FALLBACK_ORDER = ['gemini', 'claude', 'codex'];

/** Keeps the last answer per provider for `maxAgeMs` so polling stays cheap; `force` re-checks now. */
export function createCanvaChecker(check = runCanvaMcpCheck, maxAgeMs = 4 * 60 * 1000, now = () => Date.now()) {
  const lastByProvider = new Map();
  const pendingByProvider = new Map();
  const checkOne = async (key, force) => {
    const last = lastByProvider.get(key);
    if (!force && last && now() - last.at < maxAgeMs) return last.connected;
    if (!pendingByProvider.has(key)) {
      const p = Promise.resolve(check(20_000, key))
        .then((connected) => {
          lastByProvider.set(key, { connected: Boolean(connected), at: now() });
          return Boolean(connected);
        })
        .catch(() => {
          lastByProvider.set(key, { connected: false, at: now() });
          return false;
        })
        .finally(() => {
          pendingByProvider.delete(key);
        });
      pendingByProvider.set(key, p);
    }
    return pendingByProvider.get(key);
  };
  return async function canvaConnected({ force = false, provider, available = CANVA_PROVIDER_FALLBACK_ORDER } = {}) {
    if (provider && provider !== 'any' && provider !== 'auto') {
      const norm = provider === 'claude' ? 'claude' : provider === 'codex' ? 'codex' : 'gemini';
      return checkOne(norm, force);
    }
    const candidates = Array.from(
      new Set(CANVA_PROVIDER_FALLBACK_ORDER.filter((p) => !Array.isArray(available) || available.length === 0 || available.includes(p))),
    );
    for (const key of candidates) {
      if (await checkOne(key, force)) return true;
    }
    return false;
  };
}

/** Resolves the Path A provider (`gemini` preferred, falling back to `claude` then `codex` in auto mode) that has Canva signed in. */
export async function resolveCanvaProvider({
  canvaConnected,
  available = CANVA_PROVIDER_FALLBACK_ORDER,
  preferred,
  pickPathAProvider,
  force = false,
  isLimited,
  orderCandidates,
}) {
  const explicit = typeof preferred === 'string' && preferred.trim() && preferred.trim() !== 'auto' ? preferred.trim() : '';
  if (explicit) {
    const chosen = pickPathAProvider(available, explicit);
    if (!chosen) return { provider: null, canvaConnected: false };
    return { provider: chosen, canvaConnected: await canvaConnected({ force, provider: chosen }) };
  }
  const primary = pickPathAProvider(available, preferred);
  const rawCandidates = Array.from(
    new Set([primary, ...CANVA_PROVIDER_FALLBACK_ORDER.filter((p) => available.includes(p))].filter(Boolean)),
  );
  const ordered = typeof orderCandidates === 'function' ? orderCandidates(rawCandidates) : rawCandidates;
  const candidates =
    typeof isLimited === 'function'
      ? [
          ...ordered.filter((p) => !isLimited(p)),
          ...ordered.filter((p) => isLimited(p)),
        ]
      : ordered;
  for (const candidate of candidates) {
    if (await canvaConnected({ force, provider: candidate })) {
      return { provider: candidate, canvaConnected: true };
    }
  }
  return { provider: primary || candidates[0] || null, canvaConnected: false };
}
