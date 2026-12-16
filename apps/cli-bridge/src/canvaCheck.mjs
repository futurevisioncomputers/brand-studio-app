import { spawn } from 'node:child_process';

/**
 * Fix 53 part 5: before any Canva design work, check that the Canva connector is signed in.
 * `claude mcp list` costs no model call: it only lists the connectors and their state.
 */

/** True when a Canva connector line says "Connected" (supports both `gemini mcp list` and `claude mcp list`). */
export function parseCanvaMcpStatus(output) {
  return String(output || '')
    .split(/\r?\n/)
    .some(
      (line) =>
        /canva/i.test(line) &&
        /\s-\s+(?:\S+\s+)?Connected\s*$/i.test(line) &&
        !/needs authentication|failed|disconnected/i.test(line),
    );
}

/** Runs `<provider> mcp list` (default `gemini`, 20 s max) and reads the Canva state. Any error counts as not connected. */
export function runCanvaMcpCheck(timeoutMs = 20_000, provider = 'gemini') {
  const cmd = provider === 'claude' ? 'claude' : 'gemini';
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
      child = spawn(cmd, ['mcp', 'list'], { shell: process.platform === 'win32', windowsHide: true });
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
  return async function canvaConnected({ force = false, provider, available = ['gemini', 'claude'] } = {}) {
    if (provider && provider !== 'any' && provider !== 'auto') {
      return checkOne(provider === 'claude' ? 'claude' : 'gemini', force);
    }
    const candidates = Array.from(
      new Set(['gemini', 'claude'].filter((p) => !Array.isArray(available) || available.length === 0 || available.includes(p))),
    );
    for (const key of candidates) {
      if (await checkOne(key, force)) return true;
    }
    return false;
  };
}

/** Resolves the Path A provider (`gemini` preferred, falling back to `claude` in auto mode) that has Canva signed in. */
export async function resolveCanvaProvider({
  canvaConnected,
  available = ['gemini', 'claude'],
  preferred,
  pickPathAProvider,
  force = false,
}) {
  const explicit = typeof preferred === 'string' && preferred.trim() && preferred.trim() !== 'auto' ? preferred.trim() : '';
  if (explicit) {
    const chosen = pickPathAProvider(available, explicit);
    if (!chosen) return { provider: null, canvaConnected: false };
    return { provider: chosen, canvaConnected: await canvaConnected({ force, provider: chosen }) };
  }
  const primary = pickPathAProvider(available, preferred);
  const candidates = Array.from(
    new Set([primary, ...['gemini', 'claude'].filter((p) => available.includes(p))].filter(Boolean)),
  );
  for (const candidate of candidates) {
    if (await canvaConnected({ force, provider: candidate })) {
      return { provider: candidate, canvaConnected: true };
    }
  }
  return { provider: primary || candidates[0] || null, canvaConnected: false };
}
