import { spawn } from 'node:child_process';

/**
 * Fix 53 part 5: before any Canva design work, check that the Canva connector is signed in.
 * `claude mcp list` costs no model call: it only lists the connectors and their state.
 */

/** True when a Canva connector line says "Connected" (not "Needs authentication"). */
export function parseCanvaMcpStatus(output) {
  return String(output || '')
    .split(/\r?\n/)
    // The check mark differs by console (✔ in a terminal, √ in the background helper, or mangled bytes), so the
    // state is read from the word after " - <mark> ": exactly "Connected" at the end of the line.
    .some((line) => /canva/i.test(line) && /\s-\s+\S+\s+Connected\s*$/i.test(line) && !/needs authentication|failed/i.test(line));
}

/** Runs `claude mcp list` (20 s max) and reads the Canva state. Any error counts as not connected. */
export function runCanvaMcpCheck(timeoutMs = 20_000) {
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
      child = spawn('claude', ['mcp', 'list'], { shell: process.platform === 'win32', windowsHide: true });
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

/** Keeps the last answer for `maxAgeMs` so the app's polling stays cheap; `force` checks again now. */
export function createCanvaChecker(check = runCanvaMcpCheck, maxAgeMs = 4 * 60 * 1000, now = () => Date.now()) {
  let last = null;
  let pending = null;
  return async function canvaConnected({ force = false } = {}) {
    if (!force && last && now() - last.at < maxAgeMs) return last.connected;
    if (!pending) {
      pending = Promise.resolve(check())
        .then((connected) => {
          last = { connected: Boolean(connected), at: now() };
          return last.connected;
        })
        .catch(() => {
          last = { connected: false, at: now() };
          return false;
        })
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  };
}
