import { describe, expect, it } from 'vitest';
import { pcStatusBadge, pcStatusChangeToast, type PcStatus } from '../src';

const s = (over: Partial<PcStatus>): PcStatus => ({ checked: true, online: true, seenAt: '2026-12-14T09:31:07.000Z', canvaConnected: true, ...over });

describe('PC helper status in the header (owner 2026-12-14)', () => {
  it('shows online, online without Canva, offline, and checking', () => {
    expect(pcStatusBadge(s({}))).toEqual({ tone: 'ok', text: 'PC online', detail: 'PC helper checked in 14 Dec 2026, 3:01 pm IST. Canva is signed in.' });
    expect(pcStatusBadge(s({ canvaConnected: false }))).toMatchObject({ tone: 'warn', text: 'PC online · Canva signed out' });
    expect(pcStatusBadge(s({ online: false }))).toEqual({
      tone: 'off',
      text: 'PC offline',
      detail: 'PC helper last seen 14 Dec 2026, 3:01 pm IST. Jobs wait and run when it is back.',
    });
    expect(pcStatusBadge(s({ online: false, seenAt: null })).detail).toBe('PC helper last seen: never. Jobs wait and run when it is back.');
    expect(pcStatusBadge(s({ checked: false }))).toMatchObject({ tone: 'unknown', text: 'PC: checking…' });
  });

  it('pops a message only when the PC goes offline or comes back', () => {
    expect(pcStatusChangeToast(s({}), s({ online: false }))).toBe('The PC helper is offline. Jobs wait and run when it is back.');
    expect(pcStatusChangeToast(s({ online: false }), s({}))).toBe('The PC helper is back online.');
    expect(pcStatusChangeToast(s({}), s({}))).toBeNull();
    expect(pcStatusChangeToast(null, s({ online: false }))).toBeNull();
    expect(pcStatusChangeToast(s({ checked: false, online: false }), s({}))).toBeNull();
  });
});
