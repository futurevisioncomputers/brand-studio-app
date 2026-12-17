import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BRIDGE_ROOT = resolve(HERE, '..');
export const PROVIDER_HEALTH_PATH = resolve(BRIDGE_ROOT, '.jobs', 'provider-health.json');

const LIMIT_RE =
  /\b(429|rate[_ ]?limit|usage[_ ]?limit|token[_ ]?limit|weekly limit|daily limit|hit your limit|limit reached|quota|credit[_ ]?balance|out of credits|insufficient_quota|resource_exhausted|too many requests|overloaded|capacity|no longer supported for Gemini Code Assist|not logged in|authentication required)\b/i;

const LIMIT_BASE_MS = 30 * 60 * 1000;
const LIMIT_MAX_MS = 2 * 60 * 60 * 1000;
const ERROR_BACKOFF_STEPS_MS = [2 * 60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000, 30 * 60 * 1000];

/** Computes exponential backoff in ms when a CLI provider hits quota/rate-limit or repeated failures. */
export function computeProviderBackoffMs(consecutiveFailures, isLimitError) {
  const n = Math.max(1, Math.trunc(Number(consecutiveFailures) || 1));
  if (isLimitError) {
    return Math.min(LIMIT_MAX_MS, LIMIT_BASE_MS * 2 ** Math.min(n - 1, 2));
  }
  if (n < 2) return 0;
  return ERROR_BACKOFF_STEPS_MS[Math.min(n - 2, ERROR_BACKOFF_STEPS_MS.length - 1)];
}

function cleanErrorSummary(errOrText) {
  const raw = errOrText instanceof Error ? errOrText.message : String(errOrText || '');
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 200);
}

/**
 * Tracks per-CLI-provider health (`gemini`, `codex`, `claude`) across jobs and restarts:
 * orders healthy providers by reliability/speed and cools down failing or rate-limited CLIs.
 */
export function createProviderHealth({
  filePath = '',
  now = () => Date.now(),
} = {}) {
  const state = new Map();

  const load = () => {
    if (!filePath || !existsSync(filePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object') return;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v === 'object') state.set(k, { ...v });
      }
    } catch {
      // ignore corrupted file
    }
  };

  const persist = () => {
    if (!filePath) return;
    try {
      mkdirSync(dirname(filePath), { recursive: true });
      const out = {};
      for (const [k, v] of state.entries()) out[k] = v;
      writeFileSync(filePath, JSON.stringify(out, null, 2));
    } catch {
      // never fail a job on health persistence
    }
  };

  load();

  const ensure = (provider) => {
    let cur = state.get(provider);
    if (!cur) {
      cur = {
        calls: 0,
        successes: 0,
        failures: 0,
        consecutiveFailures: 0,
        totalMs: 0,
        timedCalls: 0,
        cooldownUntil: 0,
        lastError: '',
        lastOkAt: '',
        lastFailAt: '',
      };
      state.set(provider, cur);
    }
    return cur;
  };

  const isCoolingDown = (provider) => {
    const cur = state.get(provider);
    if (!cur || !cur.cooldownUntil) return false;
    if (now() >= cur.cooldownUntil) {
      cur.cooldownUntil = 0;
      return false;
    }
    return true;
  };

  const recordSuccess = (provider, durationMs) => {
    if (!provider) return;
    const cur = ensure(provider);
    cur.calls += 1;
    cur.successes += 1;
    cur.consecutiveFailures = 0;
    cur.cooldownUntil = 0;
    cur.lastError = '';
    cur.lastOkAt = new Date(now()).toISOString();
    if (Number.isFinite(durationMs) && durationMs >= 0) {
      cur.totalMs += Math.round(durationMs);
      cur.timedCalls += 1;
    }
    persist();
  };

  const recordFailure = (provider, errOrText, durationMs) => {
    if (!provider) return;
    const cur = ensure(provider);
    const msg = cleanErrorSummary(errOrText);
    const isLimit = LIMIT_RE.test(msg);
    cur.calls += 1;
    cur.failures += 1;
    cur.consecutiveFailures += 1;
    cur.lastError = msg;
    cur.lastFailAt = new Date(now()).toISOString();
    if (Number.isFinite(durationMs) && durationMs >= 0) {
      cur.totalMs += Math.round(durationMs);
      cur.timedCalls += 1;
    }
    const backoffMs = computeProviderBackoffMs(cur.consecutiveFailures, isLimit);
    if (backoffMs > 0) cur.cooldownUntil = now() + backoffMs;
    persist();
  };

  const scoreForOrder = (provider, baseIndex) => {
    const cur = state.get(provider);
    if (!cur || cur.calls === 0) return { cooling: 0, failTier: 0, avgMs: 0, baseIndex };
    const cooling = isCoolingDown(provider) ? 1 : 0;
    // Only demote providers with recent failures; healthy providers keep their natural preference order unless one is repeatedly failing.
    const failTier = cur.consecutiveFailures > 0 ? 1 + cur.consecutiveFailures : 0;
    const avgMs = cur.timedCalls > 0 ? Math.round(cur.totalMs / cur.timedCalls) : 0;
    return { cooling, failTier, avgMs, baseIndex };
  };

  const orderProviders = (list) => {
    const unique = Array.from(new Set((list || []).filter(Boolean)));
    return unique
      .map((p, idx) => ({ p, s: scoreForOrder(p, idx) }))
      .sort(
        (a, b) =>
          a.s.cooling - b.s.cooling ||
          a.s.failTier - b.s.failTier ||
          a.s.baseIndex - b.s.baseIndex ||
          a.s.avgMs - b.s.avgMs,
      )
      .map((x) => x.p);
  };

  const snapshot = () => {
    const t = now();
    const out = {};
    for (const [provider, cur] of state.entries()) {
      const cooling = isCoolingDown(provider);
      const backoffRemainingSec = cooling ? Math.max(1, Math.ceil((cur.cooldownUntil - t) / 1000)) : 0;
      const successRatePct = cur.calls > 0 ? Math.round((cur.successes / cur.calls) * 100) : 100;
      const avgMs = cur.timedCalls > 0 ? Math.round(cur.totalMs / cur.timedCalls) : 0;
      out[provider] = {
        status: cooling ? 'cooldown' : 'healthy',
        calls: cur.calls,
        successes: cur.successes,
        failures: cur.failures,
        consecutiveFailures: cur.consecutiveFailures,
        backoffRemainingSec,
        successRatePct,
        ...(avgMs > 0 ? { avgMs } : {}),
        ...(cur.lastError ? { lastError: cur.lastError } : {}),
        ...(cur.lastOkAt ? { lastOkAt: cur.lastOkAt } : {}),
        ...(cur.lastFailAt ? { lastFailAt: cur.lastFailAt } : {}),
      };
    }
    return out;
  };

  return {
    isCoolingDown,
    recordSuccess,
    recordFailure,
    orderProviders,
    snapshot,
    reset() {
      state.clear();
      persist();
    },
  };
}
