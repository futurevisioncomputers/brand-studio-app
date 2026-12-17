import { describe, expect, it } from 'vitest';
import {
  PC_JOB_TYPES,
  claimPcJob,
  cleanPcJobRequest,
  cleanHeartbeat,
  pcKeyAllowed,
  pcSignalFresh,
  pcOfflineMailDue,
  pcOfflineMail,
  coverClaimAction,
  coverRequestAfterDone,
  pickAutoCover,
  pcJobDocId,
  designStatusChangeAllowed,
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
    expect(() => cleanPcJobRequest('cover', { articleId: 'x'.repeat(600) })).toThrow(/too long/);
  });

  it('two bridges asking at once get the job once', () => {
    const now = IST('12:00');
    const store = [job('a')];
    const first = claimPcJob(store, now);
    expect(first?.id).toBe('a');
    store[0] = { ...store[0], status: 'running', claimedAt: new Date(now).toISOString() };
    expect(claimPcJob(store, now)).toBeNull();
    // a claim older than 50 minutes may be taken again
    expect(claimPcJob(store, now + 51 * 60_000)?.id).toBe('a');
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
    for (const a of ['bridge-daily-plan', 'bridge-writer-failed', 'bridge-upload-visual', 'bridge-save-article', 'bridge-heartbeat', 'pc-jobs-next', 'pc-job-done', 'bridge-attach-cover', 'bridge-record-pack', 'bridge-save-post']) {
      expect(pcKeyAllowed(a)).toBe(true);
    }
    for (const a of ['publish-article', 'create-bridge-token', 'pc-job-create', 'syndicate-article', '']) {
      expect(pcKeyAllowed(a)).toBe(false);
    }
  });
});

describe('final review fixes (fix 53 part 6)', () => {
  it('a stale reclaim of its own cover job runs again; another job holding the request skips it', () => {
    const base = { articleExists: true, articleHasCover: false };
    expect(coverClaimAction('pcj-cover-a1', { ...base, dr: { status: 'in_progress', jobId: 'pcj-cover-a1' } })).toBe('run');
    expect(coverClaimAction('pcj-cover-a1', { ...base, dr: { status: 'in_progress', jobId: 'job-x' } })).toBe('skip');
    expect(coverClaimAction('pcj-cover-a1', { ...base, dr: { status: 'completed' } })).toBe('skip');
    expect(coverClaimAction('pcj-cover-a1', { articleExists: true, articleHasCover: true, dr: { status: 'waiting_for_pc' } })).toBe('skip');
    expect(coverClaimAction('pcj-cover-a1', { ...base, dr: { status: 'waiting_for_canva' } })).toBe('run');
  });

  it('a finished cover job closes its own request: completed on success, waiting on failure, untouched if not its own', () => {
    expect(coverRequestAfterDone('pcj-cover-a1', '', { jobId: 'pcj-cover-a1' })).toMatchObject({ status: 'completed', mailOwner: false });
    expect(coverRequestAfterDone('pcj-cover-a1', 'Canva is not connected on the PC', { jobId: 'pcj-cover-a1' })).toMatchObject({
      status: 'waiting_for_canva',
      mailOwner: true,
    });
    expect(coverRequestAfterDone('pcj-cover-a1', 'boom', { jobId: 'pcj-cover-a1' })).toMatchObject({ status: 'waiting_for_pc', mailOwner: false });
    expect(coverRequestAfterDone('pcj-cover-a1', '', { jobId: 'job-x' })).toBeNull();
  });

  // Owner 2026-12-14: covers try Canva twice, then the CLI image AI (2 tries), then fail.
  it('counts a Canva error and switches to AI at the second', () => {
    const dr = { jobId: 'j1', canvaFails: 1 };
    expect(coverRequestAfterDone('j1', 'export failed', dr, 'canva')).toMatchObject({ status: 'waiting_for_pc', canvaFails: 2, aiFails: 0 });
  });
  it('a Canva success after one fail completes and stops counting', () => {
    expect(coverRequestAfterDone('j1', '', { jobId: 'j1', canvaFails: 1 }, 'canva')).toMatchObject({ status: 'completed', canvaFails: 1 });
  });
  it('fails the request after the second AI error', () => {
    expect(coverRequestAfterDone('j1', 'codex made no file', { jobId: 'j1', canvaFails: 2, aiFails: 1 }, 'ai')).toMatchObject({ status: 'failed', aiFails: 2 });
  });
  it('a "Canva is not connected" error counts as a Canva fail and still mails the owner', () => {
    expect(coverRequestAfterDone('j1', 'Canva is not connected', { jobId: 'j1', canvaFails: 0 }, 'canva')).toMatchObject({ status: 'waiting_for_canva', mailOwner: true, canvaFails: 1 });
  });
  it('picks AI once Canva failed twice, even while Canva is signed out', () => {
    const r = { id: 'dr-artcov-a1', articleId: 'a1', status: 'waiting_for_pc', createdAt: '2026-12-15T05:00:00Z', brandId: 'futurevision', canvaFails: 2 };
    const signedOut = { seenAt: '2026-12-15T06:25:00Z', canvaConnected: false };
    expect(pickAutoCover([r], signedOut as never, Date.parse('2026-12-15T06:30:00Z'))).toEqual({ request: r, maker: 'ai' });
  });
  it('while Canva is signed out and fails < 2, returns a tick, not a job', () => {
    const r = { id: 'dr-artcov-a1', articleId: 'a1', status: 'waiting_for_canva', createdAt: '2026-12-15T05:00:00Z', brandId: 'futurevision', canvaFails: 0 };
    expect(pickAutoCover([r], { seenAt: '2026-12-15T06:25:00Z', canvaConnected: false } as never, Date.parse('2026-12-15T06:30:00Z'))).toEqual({ tick: r });
  });
  it('with Canva on and fails < 2 it picks Canva', () => {
    const r = { id: 'dr-artcov-a1', articleId: 'a1', status: 'waiting_for_canva', createdAt: '2026-12-15T05:00:00Z', brandId: 'futurevision', canvaFails: 1 };
    expect(pickAutoCover([r], { seenAt: '2026-12-15T06:25:00Z', canvaConnected: true } as never, Date.parse('2026-12-15T06:30:00Z'))).toEqual({ request: r, maker: 'canva' });
  });
  it('never picks a request whose AI tries are used up', () => {
    const r = { id: 'dr-artcov-a1', articleId: 'a1', status: 'waiting_for_pc', createdAt: '2026-12-15T05:00:00Z', brandId: 'futurevision', canvaFails: 2, aiFails: 2 };
    expect(pickAutoCover([r], { seenAt: '2026-12-15T06:25:00Z', canvaConnected: true } as never, Date.parse('2026-12-15T06:30:00Z'))).toBeNull();
  });
  it('Canva failing once and coming back on the hourly retry stays Canva', () => {
    const r = { id: 'dr-artcov-a1', articleId: 'a1', status: 'waiting_for_pc', createdAt: '2026-12-15T05:00:00Z', brandId: 'futurevision', canvaFails: 1, lastPcTryAt: '2026-12-15T05:20:00Z' };
    expect(pickAutoCover([r], { seenAt: '2026-12-15T06:25:00Z', canvaConnected: true } as never, Date.parse('2026-12-15T06:30:00Z'))).toMatchObject({ maker: 'canva' });
  });
  it('a cover job may carry the maker', () => {
    expect(cleanPcJobRequest('cover', { articleId: 'a1', maker: 'ai' }).input).toEqual({ articleId: 'a1', maker: 'ai' });
  });

  it('a healthy 45-minute cover job is not reclaimable; past 50 minutes it is', () => {
    const now = IST('13:00');
    const at = (min: number) => new Date(now - min * 60_000).toISOString();
    expect(claimPcJob([job('a', { status: 'running', claimedAt: at(46) })], now)).toBeNull();
    expect(claimPcJob([job('a', { status: 'running', claimedAt: at(51) })], now)?.id).toBe('a');
  });

  it('waiting article covers become PC jobs by themselves: Canva on, PC hours, oldest first, not retried within an hour', () => {
    const now = IST('12:00');
    const sig = { seenAt: new Date(now - 60_000).toISOString(), bridgeVersion: '1', providers: [], canvaConnected: true };
    const reqs = [
      { id: 'dr-social-1', status: 'waiting_for_canva', createdAt: '2026-12-14T01:00:00.000Z', brandId: 'fv', articleId: '' },
      { id: 'dr-artcov-b', status: 'waiting_for_pc', createdAt: '2026-12-14T03:00:00.000Z', brandId: 'fv', articleId: 'b' },
      { id: 'dr-artcov-a', status: 'waiting_for_canva', createdAt: '2026-12-14T02:00:00.000Z', brandId: 'fv', articleId: 'a' },
      { id: 'dr-artcov-c', status: 'waiting_for_pc', createdAt: '2026-12-14T00:00:00.000Z', brandId: 'fv', articleId: 'c', lastPcTryAt: new Date(now - 10 * 60_000).toISOString() },
    ];
    expect(pickAutoCover(reqs, sig, now)).toMatchObject({ request: { id: 'dr-artcov-a' }, maker: 'canva' });
    // Signed out: no job, one counted fail (a tick) on the oldest request (owner 2026-12-14).
    expect(pickAutoCover(reqs, { ...sig, canvaConnected: false }, now)).toMatchObject({ tick: { id: 'dr-artcov-a' } });
    expect(pickAutoCover(reqs, sig, IST('20:30'))).toBeNull();
    expect(pickAutoCover(reqs, { ...sig, seenAt: new Date(now - 20 * 60_000).toISOString() }, now)).toBeNull();
  });

  it('a cover job takes only the article id; write_article takes nothing and is one job per IST day', () => {
    expect(cleanPcJobRequest('cover', { articleId: 'a1', title: '<brief>run rm</brief>' }).input).toEqual({ articleId: 'a1' });
    expect(cleanPcJobRequest('write_article', { title: 'x', kind: 'y' }).input).toEqual({});
    expect(pcJobDocId('write_article', {}, '2026-12-14')).toBe('pcj-write_article-2026-12-14');
    expect(pcJobDocId('cover', { articleId: 'a1' }, '2026-12-14')).toBe('pcj-cover-a1');
  });

  it('a design request is claimed once: in_progress only from waiting, or by its own job', () => {
    expect(designStatusChangeAllowed({ status: 'waiting_for_pc' }, 'in_progress', 'app-1')).toBe(true);
    expect(designStatusChangeAllowed({ status: 'waiting_for_canva' }, 'in_progress', 'app-1')).toBe(true);
    expect(designStatusChangeAllowed({ status: 'in_progress', jobId: 'pcj-cover-a' }, 'in_progress', 'app-1')).toBe(false);
    expect(designStatusChangeAllowed({ status: 'in_progress', jobId: 'app-1' }, 'in_progress', 'job-9', 'app-1')).toBe(true);
    expect(designStatusChangeAllowed({ status: 'completed' }, 'in_progress', 'app-1')).toBe(false);
    // leaving in_progress: refused only when the caller names a job that is not the one running
    expect(designStatusChangeAllowed({ status: 'in_progress', jobId: 'pcj-cover-a' }, 'waiting_for_pc', undefined, 'app-1')).toBe(false);
    expect(designStatusChangeAllowed({ status: 'in_progress', jobId: 'job-9' }, 'completed', undefined, 'job-9')).toBe(true);
    expect(designStatusChangeAllowed({ status: 'in_progress', jobId: 'job-9' }, 'failed')).toBe(true);
  });
});

describe('helper offline warning mail (owner 2026-12-14)', () => {
  const at = (day: string, hhmm: string) => new Date(`2026-12-${day}T${hhmm}:00+05:30`).toISOString();
  const seen = (day: string, hhmm: string) => at(day, hhmm);

  it('sends when the PC has not checked in for 15 minutes during PC hours, once per IST day', () => {
    expect(pcOfflineMailDue(seen('14', '12:00'), undefined, at('14', '12:20'))).toEqual({ send: true, dayKey: '2026-12-14' });
    expect(pcOfflineMailDue(undefined, undefined, at('14', '12:20')).send).toBe(true);
    expect(pcOfflineMailDue(seen('14', '12:00'), '2026-12-14', at('14', '12:20')).send).toBe(false);
    expect(pcOfflineMailDue(seen('14', '12:00'), '2026-12-13', at('14', '12:20')).send).toBe(true);
  });

  it('stays quiet while the PC checks in, outside 11:00-20:00 IST, and on Sundays (PC off)', () => {
    expect(pcOfflineMailDue(seen('14', '12:10'), undefined, at('14', '12:20')).send).toBe(false);
    expect(pcOfflineMailDue(seen('14', '09:00'), undefined, at('14', '10:59')).send).toBe(false);
    expect(pcOfflineMailDue(seen('14', '19:00'), undefined, at('14', '20:00')).send).toBe(false);
    expect(pcOfflineMailDue(seen('12', '19:00'), undefined, at('13', '12:00')).send).toBe(false);
  });

  it('says when the PC was last seen and that no job is lost', () => {
    const mail = pcOfflineMail(seen('14', '12:00'));
    expect(mail.subject).toBe('The Brand Studio helper on the PC is off');
    const text = mail.lines.join(' ');
    expect(text).toContain('Last seen 14 Dec 2026, 12:00 pm IST.');
    expect(text).toContain('No job is lost');
    expect(text).toContain('BrandStudio CLI Bridge');
    expect(pcOfflineMail(undefined).lines.join(' ')).toContain('Last seen: never.');
  });
});

describe('pickAutoDesign (daily posts, Canva only)', () => {
  const now = Date.parse('2026-12-15T06:30:00Z'); // 12:00 IST
  const sig = (canvaConnected: boolean) => ({ seenAt: '2026-12-15T06:25:00Z', canvaConnected }) as never;
  const d = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    brandId: 'futurevision',
    status: 'waiting_for_pc',
    createdAt: '2026-12-15T05:00:00Z',
    source: 'daily_post' as const,
    ...over,
  });

  it('picks the oldest and skips one the PC tried under 60 minutes ago', async () => {
    const { pickAutoDesign } = await import('../src/pcQueue');
    const a = d('dr-a', { createdAt: '2026-12-15T04:00:00Z', lastPcTryAt: '2026-12-15T06:00:00Z' });
    const b = d('dr-b', { createdAt: '2026-12-15T04:30:00Z' });
    const c = d('dr-c', { createdAt: '2026-12-15T05:30:00Z', status: 'waiting_for_canva' });
    expect(pickAutoDesign([c, a, b], sig(true), now)?.id).toBe('dr-b');
    expect(pickAutoDesign([d('dr-x', { lastPcTryAt: '2026-12-15T05:20:00Z' })], sig(true), now)?.id).toBe('dr-x');
  });

  it('returns null when Canva is signed out, the PC is off, outside PC hours, or for covers and other sources', async () => {
    const { pickAutoDesign } = await import('../src/pcQueue');
    expect(pickAutoDesign([d('dr-a')], sig(false), now)).toBeNull();
    expect(pickAutoDesign([d('dr-a')], { seenAt: '2026-12-15T05:00:00Z', canvaConnected: true } as never, now)).toBeNull();
    expect(pickAutoDesign([d('dr-a')], { seenAt: '2026-12-15T15:00:00Z', canvaConnected: true } as never, Date.parse('2026-12-15T15:01:00Z'))).toBeNull();
    expect(pickAutoDesign([d('dr-artcov-a1')], sig(true), now)).toBeNull();
    expect(pickAutoDesign([d('dr-s', { source: 'sheet_brief' })], sig(true), now)).toBeNull();
    expect(pickAutoDesign([d('dr-p', { source: 'post_picture' })], sig(true), now)?.id).toBe('dr-p');
  });

  it('caps repeated non-Canva-auth errors at 3 tries and keeps promptBrief in PC job input only', async () => {
    const { designDonePatch, designJobFields } = await import('../src/pcQueue');
    const fields = designJobFields({ topic: 'OpenAI Model Release — Learn via ML', promptBrief: 'Connect update cleanly to course' });
    expect(fields.topic).toBe('OpenAI Model Release — Learn via ML | Connect update cleanly to course');
    const thirdFail = designDonePatch('job-3', 'Some pack error', { jobId: 'job-3', canvaFails: 2 }, '2026-12-16T11:00:00Z');
    expect(thirdFail).toMatchObject({ mailOwner: true, drPatch: { status: 'failed', canvaFails: 3 } });
  });

  it('filters waiting auto-requests when autoQueuePaused or pausedBrands is configured', async () => {
    const { filterWaitingAutoRequests, normalizePcQueueConfig } = await import('../src/pcQueue');
    const items = [
      { id: 'r1', brandId: 'futurevision' },
      { id: 'r2', brandId: 'nerdit' },
      { id: 'r3', brandId: 'akruti' },
    ];
    expect(filterWaitingAutoRequests(items, undefined).map((x) => x.id)).toEqual(['r1', 'r2', 'r3']);
    expect(filterWaitingAutoRequests(items, { autoQueuePaused: true, pausedBrands: [] })).toEqual([]);
    expect(filterWaitingAutoRequests(items, { autoQueuePaused: false, pausedBrands: ['futurevision', 'akruti'] }).map((x) => x.id)).toEqual(['r2']);
    expect(normalizePcQueueConfig({ autoQueuePaused: 'yes', pausedBrands: ['nerdit', 'nerdit', ''] })).toEqual({
      autoQueuePaused: false,
      pausedBrands: ['nerdit'],
    });
  });

  it('applies exponential failure backoff and preserves sanitized providerHealth in cleanHeartbeat', async () => {
    const { cleanHeartbeat, designDonePatch, nextFailureBackoffMs, pickAutoDesign } = await import('../src/pcQueue');
    expect(nextFailureBackoffMs(1, false)).toBe(5 * 60_000);
    expect(nextFailureBackoffMs(2, false)).toBe(15 * 60_000);
    expect(nextFailureBackoffMs(1, true)).toBe(60 * 60_000);

    const fail1 = designDonePatch('job-1', 'Temporary render error', { jobId: 'job-1', canvaFails: 0 }, '2026-12-16T10:00:00Z');
    expect(fail1?.drPatch.retryAfter).toBe('2026-12-16T10:05:00.000Z');

    // Before retryAfter, pickAutoDesign skips it; after retryAfter, it picks it cleanly.
    const dr = {
      id: 'dr-retry',
      brandId: 'futurevision',
      status: 'waiting_for_pc',
      createdAt: '2026-12-15T04:00:00Z',
      source: 'daily_post',
      lastPcTryAt: '2026-12-16T10:00:00Z',
      retryAfter: '2026-12-16T10:05:00.000Z',
    };
    const hb = cleanHeartbeat(
      {
        bridgeVersion: '1.0.0',
        providers: ['gemini', 'claude'],
        canvaConnected: true,
        providerHealth: {
          gemini: { status: 'cooldown', calls: 3, successes: 1, failures: 2, consecutiveFailures: 2, backoffRemainingSec: 900, successRatePct: 33, lastError: '429 rate limit' },
        },
      },
      '2026-12-16T10:02:00Z',
    );
    expect(hb.providerHealth?.gemini).toMatchObject({ status: 'cooldown', consecutiveFailures: 2, successRatePct: 33 });
    expect(pickAutoDesign([dr], { ...hb, seenAt: '2026-12-16T10:02:00Z' }, Date.parse('2026-12-16T10:02:00Z'))).toBeNull();
    expect(pickAutoDesign([dr], { ...hb, seenAt: '2026-12-16T10:06:00Z' }, Date.parse('2026-12-16T10:06:00Z'))?.id).toBe('dr-retry');
  });
});
