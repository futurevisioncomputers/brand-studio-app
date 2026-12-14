import { describe, expect, it } from 'vitest';
import { CanvaWaitError, PC_JOB_MAX_WAIT_MS, pcRoute, articleCoverRequest, pluginPackStartError, waitForPcJob } from '../src/services/pcJobs';

const MIN = 60_000;

function fakeClock(start = 0) {
  let t = start;
  return { now: () => t, sleep: async (ms: number) => { t += ms; } };
}

describe('Canva PC job wait (fix 40)', () => {
  it('keeps waiting past 7.5 minutes and returns the finished job', async () => {
    const clock = fakeClock();
    const out = await waitForPcJob({
      startedAt: 0,
      ...clock,
      intervalMs: MIN,
      fetchJob: async () => (clock.now() >= 20 * MIN ? { status: 'completed', packDir: 'C:/p' } : { status: 'running', step: 'Design 1 of 1' }),
    });
    expect(out).toMatchObject({ status: 'completed', packDir: 'C:/p' });
  });

  it('stops at 45 minutes without returning an unfinished pack', async () => {
    const clock = fakeClock();
    await expect(
      waitForPcJob({ startedAt: 0, ...clock, intervalMs: MIN, fetchJob: async () => ({ status: 'running' }) }),
    ).rejects.toThrow(/45 minutes/);
    expect(clock.now()).toBeGreaterThanOrEqual(PC_JOB_MAX_WAIT_MS);
    expect(clock.now()).toBeLessThan(PC_JOB_MAX_WAIT_MS + 2 * MIN);
  });

  it('after a page reload it resumes the same job and counts from when it started', async () => {
    const clock = fakeClock(44 * MIN);
    let polls = 0;
    await expect(
      waitForPcJob({ startedAt: 0, ...clock, intervalMs: MIN, fetchJob: async () => { polls += 1; return { status: 'running' }; } }),
    ).rejects.toThrow(/45 minutes/);
    expect(polls).toBeLessThanOrEqual(2);
  });

  it('a job the bridge no longer knows says so instead of loading anything', async () => {
    const clock = fakeClock();
    await expect(waitForPcJob({ startedAt: 0, ...clock, fetchJob: async () => null })).rejects.toThrow(/no longer knows this job/);
  });
});

describe('article cover requests (fix 42)', () => {
  it('a cover request names its article by id, so a title edit keeps the cover', () => {
    const req = articleCoverRequest(
      { id: 'futurevision', name: 'FV', website: 'https://futurevisioncomputers.com' },
      { id: 'art-1', title: 'Power BI Roadmap', targetKeyword: 'power bi' },
      'uid-1',
      '2026-12-12T10:00:00.000Z',
    );
    expect(req).toMatchObject({ kind: 'article_cover', articleId: 'art-1', brandId: 'futurevision', status: 'waiting_for_pc' });
    expect(req.captions).toBeUndefined();
  });
});

describe('wait for Canva (fix 53 part 5)', () => {
  it('a 409 waitingForCanva start becomes a CanvaWaitError; other failures stay plain errors', () => {
    const wait = pluginPackStartError(409, { ok: false, waitingForCanva: true, error: 'Canva is not connected on the PC.' });
    expect(wait).toBeInstanceOf(CanvaWaitError);
    expect(wait?.message).toMatch(/Canva is not connected/);
    const other = pluginPackStartError(503, { ok: false, error: 'No Claude CLI' });
    expect(other).not.toBeInstanceOf(CanvaWaitError);
    expect(other?.message).toBe('No Claude CLI');
    expect(pluginPackStartError(202, { ok: true, jobId: 'job-1' })).toBeNull();
  });
});

describe('PC-on signal in the app (fix 53 part 6)', () => {
  it('on the PC: direct; a phone with a fresh PC signal: queue, no offline mail; stale signal: offline + one mail', () => {
    expect(pcRoute(true, false)).toEqual({ route: 'local', mailOwner: false });
    expect(pcRoute(false, true)).toEqual({ route: 'queue', mailOwner: false });
    expect(pcRoute(false, false)).toEqual({ route: 'offline', mailOwner: true });
  });
});

describe('PC daily writer status line (owner 2026-12-14)', () => {
  it('says whether the PC is connected, on, and signed in to Canva', async () => {
    const { pcWriterStatus } = await import('../src/services/pcJobs');
    const now = Date.parse('2026-12-14T07:30:00.000Z');
    const ago = (m: number) => new Date(now - m * 60_000).toISOString();
    expect(pcWriterStatus({ online: true, seenAt: ago(2), canvaConnected: true }, now)).toEqual({
      tone: 'ok',
      text: 'Connected · PC on (seen 2 min ago) · Canva signed in',
    });
    expect(pcWriterStatus({ online: true, seenAt: ago(0), canvaConnected: false }, now).text).toBe(
      'Connected · PC on (seen just now) · Canva NOT signed in: designs wait',
    );
    expect(pcWriterStatus({ online: false, seenAt: ago(90), canvaConnected: true }, now)).toEqual({
      tone: 'warn',
      text: 'Connected · PC off or helper stopped (last seen 90 min ago)',
    });
    expect(pcWriterStatus({ online: false, seenAt: null, canvaConnected: false }, now)).toEqual({
      tone: 'off',
      text: 'Not connected yet',
    });
  });
});
