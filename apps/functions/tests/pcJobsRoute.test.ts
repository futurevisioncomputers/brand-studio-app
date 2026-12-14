import { describe, expect, it } from 'vitest';
import { autoCoverStep, coverDonePatch, coverMakerOf } from '../src/pcQueue';

const req = { id: 'dr-artcov-a1', articleId: 'a1', status: 'waiting_for_canva', createdAt: '2026-12-15T05:00:00Z', brandId: 'futurevision', canvaFails: 0 };
const NOW = '2026-12-15T06:30:00.000Z';

describe('autoCoverStep (pc-jobs-next, nothing queued)', () => {
  it('a tick adds one Canva fail and the try time, and makes no job', () => {
    expect(autoCoverStep({ tick: req }, { jobStatus: '', articleExists: true, articleHasCover: false }, NOW)).toEqual({
      kind: 'tick',
      drPatch: { canvaFails: 1, lastPcTryAt: NOW, status: 'waiting_for_canva', updatedAt: NOW },
    });
  });

  it('an AI pick queues a cover job with maker ai', () => {
    const out = autoCoverStep({ request: { ...req, canvaFails: 2 }, maker: 'ai' }, { jobStatus: '', articleExists: true, articleHasCover: false }, NOW);
    expect(out).toMatchObject({ kind: 'job', input: { articleId: 'a1', maker: 'ai' }, drPatch: { status: 'in_progress', maker: 'ai', lastPcTryAt: NOW } });
  });

  it('an article that already has a cover completes the request and makes no job (Review Focus 2)', () => {
    expect(autoCoverStep({ request: req, maker: 'canva' }, { jobStatus: '', articleExists: true, articleHasCover: true }, NOW)).toEqual({
      kind: 'complete',
    });
  });

  it('a job already queued or running is left alone', () => {
    expect(autoCoverStep({ request: req, maker: 'canva' }, { jobStatus: 'running', articleExists: true, articleHasCover: false }, NOW)).toEqual({ kind: 'none' });
    expect(autoCoverStep(null, { jobStatus: '', articleExists: true, articleHasCover: false }, NOW)).toEqual({ kind: 'none' });
  });
});

describe('pc-job-done for covers', () => {
  it('reads the maker from the job input (Canva when missing)', () => {
    expect(coverMakerOf({ articleId: 'a1', maker: 'ai' })).toBe('ai');
    expect(coverMakerOf({ articleId: 'a1' })).toBe('canva');
    expect(coverMakerOf({ articleId: 'a1', maker: 'x' })).toBe('canva');
  });

  it('an AI job error that uses up the tries fails the request and saves the counts', () => {
    const patch = coverDonePatch('j1', 'codex made no file', { jobId: 'j1', canvaFails: 2, aiFails: 1 }, 'ai', NOW);
    expect(patch?.drPatch).toMatchObject({ status: 'failed', aiFails: 2, canvaFails: 2, maker: 'ai', updatedAt: NOW });
    expect(patch?.mailOwner).toBe(true);
  });

  it('a request held by another job is untouched', () => {
    expect(coverDonePatch('j1', '', { jobId: 'other' }, 'canva', NOW)).toBeNull();
  });
});

describe('design_request jobs (daily posts)', () => {
  const dreq = { id: 'dr-a', brandId: 'futurevision', status: 'waiting_for_pc', createdAt: '2026-12-15T05:00:00Z', source: 'daily_post' as const };

  it('a request already in_progress with another job makes no job', async () => {
    const { designClaimStep } = await import('../src/pcQueue');
    expect(designClaimStep(dreq, { status: 'in_progress', jobId: 'pcj-other' }, '', NOW)).toEqual({ kind: 'none' });
    expect(designClaimStep(dreq, { status: 'completed' }, '', NOW)).toEqual({ kind: 'none' });
    expect(designClaimStep(dreq, { status: 'waiting_for_pc' }, 'running', NOW)).toEqual({ kind: 'none' });
  });

  it('a waiting request becomes an in_progress design_request job', async () => {
    const { designClaimStep } = await import('../src/pcQueue');
    expect(designClaimStep(dreq, { status: 'waiting_for_pc' }, '', NOW)).toEqual({
      kind: 'job',
      input: { requestId: 'dr-a' },
      drPatch: { status: 'in_progress', lastPcTryAt: NOW, updatedAt: NOW },
    });
  });

  it('pc-job-done with no error completes the request; a Canva sign-out sends it back to wait for Canva', async () => {
    const { designDonePatch } = await import('../src/pcQueue');
    expect(designDonePatch('j1', '', { jobId: 'j1', status: 'in_progress' }, NOW)).toMatchObject({ drPatch: { status: 'completed' }, mailOwner: false });
    expect(designDonePatch('j1', 'Canva is not connected', { jobId: 'j1' }, NOW)).toMatchObject({ drPatch: { status: 'waiting_for_canva' }, mailOwner: true });
    expect(designDonePatch('j1', 'export failed', { jobId: 'j1' }, NOW)).toMatchObject({ drPatch: { status: 'waiting_for_pc' } });
    expect(designDonePatch('j1', '', { jobId: 'other' }, NOW)).toBeNull();
  });
});
