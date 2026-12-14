import type { DesignRequest } from './types';

/**
 * Fix 53 part 5: when Canva is not connected on the PC, a design job waits (`waiting_for_canva`) and does no work.
 * It is never made with another tool. When Canva connects, each waiting job runs once, oldest first.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const PC_HOURS_START_IST = 11;
export const PC_HOURS_END_IST = 20;

/** True from 11:00 up to (not including) 20:00 IST: automatic PC work runs only then (fix 55). */
export function insidePcHoursIst(now: Date = new Date()): boolean {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const m = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return m >= PC_HOURS_START_IST * 60 && m < PC_HOURS_END_IST * 60;
}

/**
 * The next design to run automatically now that Canva is connected: the oldest `waiting_for_canva` request.
 * None outside PC hours, and none while another design already runs on the PC (one at a time).
 */
export function nextCanvaWaitingJob(requests: readonly DesignRequest[], now: Date = new Date()): DesignRequest | null {
  if (!insidePcHoursIst(now)) return null;
  if (requests.some((r) => r.status === 'in_progress')) return null;
  const waiting = requests
    .filter((r) => r.status === 'waiting_for_canva')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return waiting[0] ?? null;
}

/** The one mail a day the owner gets while designs wait for Canva. */
export function canvaWaitingMail(waitingCount: number): { subject: string; lines: string[] } {
  const n = Math.max(0, Math.floor(waitingCount));
  const designs = n === 1 ? '1 design is waiting.' : `${n} designs are waiting.`;
  return {
    subject: `Canva is not connected on the PC: ${n} design${n === 1 ? '' : 's'} waiting`,
    lines: [
      `Canva is not connected on the PC. ${designs} Sign in to Canva and they will be made.`,
      'Nothing is made with another tool while Canva is not connected, and no design is made twice.',
    ],
  };
}
