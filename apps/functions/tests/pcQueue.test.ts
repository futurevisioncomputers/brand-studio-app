import { describe, expect, it } from 'vitest';
import {
  PC_JOB_TYPES,
  claimPcJob,
  cleanPcJobRequest,
  cleanHeartbeat,
  pcKeyAllowed,
  pcSignalFresh,
  type PcJob,
} from '../src/pcQueue';

const IST = (hhmm: string) => Date.parse(`2026-12-14T${hhmm}:00+05:30`);
const job = (id: string, patch: Partial<PcJob> = {}): PcJob => ({
  id,
  type: 'write_article',
  brandId: 'futurevision',
  input: {},
  requestedBy: 'u1',
  createdAt: '2026-12-14T05:00:00.000Z',
  status: 'queued',
  ...patch,
});

describe('PC-on signal (fix 53 part 6)', () => {
  it('the PC is online only while its signal is under 10 minutes old', () => {
    const now = IST('12:00');
    expect(pcSignalFresh(new Date(now - 9 * 60_000).toISOString(), now)).toBe(true);
    expect(pcSignalFresh(new Date(now - 11 * 60_000).toISOString(), now)).toBe(false);
    expect(pcSignalFresh(undefined, now)).toBe(false);
  });

  it('the heartbeat keeps only known fields, with the server time', () => {
    const doc = cleanHeartbeat({ bridgeVersion: '1.2.3', providers: ['claude', 'evil'], canvaConnected: true, extra: 'x' }, '2026-12-14T06:30:00.000Z');
    expect(doc).toEqual({ seenAt: '2026-12-14T06:30:00.000Z', bridgeVersion: '1.2.3', providers: ['claude'], canvaConnected: true });
  });
});

describe('PC job queue (fix 53 part 6)', () => {
  it('a job whose type is not on the list is refused; input is data only', () => {
    expect(PC_JOB_TYPES).toEqual(['write_article', 'write_post', 'article_visuals', 'cover', 'design_request']);
    expect(() => cleanPcJobRequest('run_shell', { cmd: 'rm -rf /' })).toThrow(/not a PC job type/);
    expect(cleanPcJobRequest('cover', { articleId: 'art-1', command: 'calc.exe' })).toEqual({ type: 'cover', input: { articleId: 'art-1' } });
    expect(() => cleanPcJobRequest('cover', { articleId: { $gt: '' } })).toThrow(/plain text/);
    expect(() => cleanPcJobRequest('write_article', { title: 'x'.repeat(600) })).toThrow(/too long/);
  });

  it('two bridges asking at once get the job once', () => {
    const now = IST('12:00');
    const store = [job('a')];
    const first = claimPcJob(store, now);
    expect(first?.id).toBe('a');
    store[0] = { ...store[0], status: 'running', claimedAt: new Date(now).toISOString() };
    expect(claimPcJob(store, now)).toBeNull();
    // a claim older than 30 minutes may be taken again
    expect(claimPcJob(store, now + 31 * 60_000)?.id).toBe('a');
  });

  it('oldest first; automatic jobs wait for PC hours, pressed jobs run whenever the PC is on', () => {
    const store = [
      job('auto', { auto: true, createdAt: '2026-12-14T01:00:00.000Z' }),
      job('pressed', { createdAt: '2026-12-14T02:00:00.000Z' }),
    ];
    expect(claimPcJob(store, IST('09:30'))?.id).toBe('pressed');
    expect(claimPcJob(store, IST('12:00'))?.id).toBe('auto');
    expect(claimPcJob([job('d', { status: 'done' })], IST('12:00'))).toBeNull();
  });

  it('the PC key is refused for any other action', () => {
    for (const a of ['bridge-daily-plan', 'bridge-writer-failed', 'bridge-upload-visual', 'bridge-save-article', 'bridge-heartbeat', 'pc-jobs-next', 'pc-job-done', 'bridge-attach-cover']) {
      expect(pcKeyAllowed(a)).toBe(true);
    }
    for (const a of ['publish-article', 'create-bridge-token', 'pc-job-create', 'syndicate-article', '']) {
      expect(pcKeyAllowed(a)).toBe(false);
    }
  });
});
