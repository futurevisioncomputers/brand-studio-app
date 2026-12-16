import { madeOnLabel } from './madeBy';

/** Owner 2026-12-14: the PC helper's state from the server's PC signal, shown in the app header. */
export interface PcStatus {
  /** False until the first read comes back. */
  checked: boolean;
  online: boolean;
  seenAt: string | null;
  canvaConnected: boolean;
  /** Optimization #4: when true, unattended auto-pickups pause globally (manual Run still works). */
  autoQueuePaused?: boolean;
  /** Optimization #4: brand IDs whose unattended auto-pickups are paused. */
  pausedBrands?: string[];
}

export function pcStatusBadge(s: PcStatus): { tone: 'ok' | 'warn' | 'off' | 'unknown'; text: string; detail: string } {
  if (!s.checked) return { tone: 'unknown', text: 'PC: checking…', detail: 'Reading the PC helper signal.' };
  if (!s.online) {
    const last = s.seenAt ? `last seen ${madeOnLabel(s.seenAt)}` : 'last seen: never';
    return { tone: 'off', text: 'PC offline', detail: `PC helper ${last}. Jobs wait and run when it is back.` };
  }
  const when = `PC helper checked in ${madeOnLabel(s.seenAt ?? undefined)}.`;
  if (!s.canvaConnected) {
    return { tone: 'warn', text: 'PC online · Canva signed out', detail: `${when} Canva is not signed in: designs wait until it is.` };
  }
  return { tone: 'ok', text: 'PC online', detail: `${when} Canva is signed in.` };
}

/** The pop-up message when the PC goes offline or comes back; null for the first read or no change. */
export function pcStatusChangeToast(prev: PcStatus | null, next: PcStatus): string | null {
  if (!prev?.checked || !next.checked || prev.online === next.online) return null;
  return next.online ? 'The PC helper is back online.' : 'The PC helper is offline. Jobs wait and run when it is back.';
}
