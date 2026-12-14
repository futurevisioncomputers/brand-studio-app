/**
 * Fix 55: the owner's PC is on from about 10:00 to 20:00 IST. Automatic PC work runs only from 11:00 to 20:00 IST;
 * outside that window it stays queued. A job the owner starts by hand runs at any time.
 */
const IST_OFFSET_MS = 330 * 60_000;
export const PC_HOURS_START_IST = 11;
export const PC_HOURS_END_IST = 20;
export const PC_HOURS_NOTE = 'Outside PC hours (11:00-20:00 IST)';

function istMinutes(now) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

/** True from 11:00 up to (not including) 20:00 IST. */
export function insidePcHours(now = new Date()) {
  const m = istMinutes(now);
  return m >= PC_HOURS_START_IST * 60 && m < PC_HOURS_END_IST * 60;
}

/** When a queued automatic job may start: now inside the window, else the next 11:00 IST. */
export function nextPcWindowStart(now = new Date()) {
  if (insidePcHours(now)) return new Date(now.getTime());
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const nextDay = istMinutes(now) >= PC_HOURS_END_IST * 60 ? 1 : 0;
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + nextDay, PC_HOURS_START_IST, 0) - IST_OFFSET_MS);
}
