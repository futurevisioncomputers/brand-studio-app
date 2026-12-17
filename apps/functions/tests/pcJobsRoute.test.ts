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

describe('PC saves posts (bridge-record-pack, bridge-save-post)', () => {
  const BUCKET = 'fv-brand-studio.firebasestorage.app';
  const brand = { id: 'futurevision', dailyPostTimeIst: '10:30', creative: { rulebook: { schedule: { exactTimes: ['09:30'] }, platforms: {} } } };
  const held = { id: 'dr-a', brandId: 'futurevision', status: 'in_progress', jobId: 'pcj-1', source: 'daily_post', format: 'reel', topic: 'Python tips', targetKeyword: 'python', scheduledAt: '2026-12-16T05:00:00.000Z' };
  const captions = { instagramCaption: 'IG', facebookText: 'FB', linkedinText: 'LI' };
  const url = async (name: string) => {
    const { postMediaPrefix } = await import('../src/pcPosts');
    return `${postMediaPrefix(BUCKET, 'futurevision')}2026-12-15%2F${name}?alt=media&token=t`;
  };

  it('record-pack stores the pack folder and files only while the job holds the request', async () => {
    const { checkRecordPack } = await import('../src/pcPosts');
    expect(checkRecordPack({ jobId: 'pcj-1', packDir: 'D:/packs/fv-1', files: ['media/a.png'] }, held)).toEqual({ packDir: 'D:/packs/fv-1', packFiles: ['media/a.png'] });
    expect(() => checkRecordPack({ jobId: 'pcj-2', packDir: 'x', files: [] }, held)).toThrow(expect.objectContaining({ status: 409 }));
  });

  it('a media link from anywhere else is refused with 400', async () => {
    const { planSavePost } = await import('../src/pcPosts');
    const body = { jobId: 'pcj-1', mediaUrls: ['https://evil.example/x.png'], captions, provider: 'claude' };
    expect(() => planSavePost(body, held, { bucket: BUCKET, brand, nowIso: NOW, takenIsos: [] })).toThrow(expect.objectContaining({ status: 400 }));
  });

  it('a wrong jobId is refused with 409', async () => {
    const { planSavePost } = await import('../src/pcPosts');
    const body = { jobId: 'pcj-x', mediaUrls: [await url('r.mp4')], captions, provider: 'claude' };
    expect(() => planSavePost(body, held, { bucket: BUCKET, brand, nowIso: NOW, takenIsos: [] })).toThrow(expect.objectContaining({ status: 409 }));
  });

  it('daily_post makes a new pending post with the request format, schedule and maker', async () => {
    const { planSavePost } = await import('../src/pcPosts');
    const media = await url('r.mp4');
    const plan = planSavePost({ jobId: 'pcj-1', mediaUrls: [media], captions, provider: 'claude' }, held, { bucket: BUCKET, brand, nowIso: NOW, takenIsos: [] });
    expect(plan.kind).toBe('create');
    if (plan.kind !== 'create') return;
    expect(plan.post).toMatchObject({
      brandId: 'futurevision',
      status: 'pending',
      format: 'reel',
      designRequestId: 'dr-a',
      generatedBy: 'claude',
      scheduledAt: '2026-12-16T05:00:00.000Z',
      mediaUrls: [media],
      instagramCaption: 'IG',
      facebookText: 'FB',
      linkedinText: 'LI',
    });
  });

  it('post_picture keeps the post id and its captions, sets the media and the next free daily slot', async () => {
    const { planSavePost } = await import('../src/pcPosts');
    const media = await url('p.png');
    const dr = { ...held, source: 'post_picture', postId: 'post-7' };
    // NOW = 2026-12-15 12:00 IST: today's 10:30 slot has passed, tomorrow's 10:30 is taken, so the 17th.
    const plan = planSavePost({ jobId: 'pcj-1', mediaUrls: [media], captions: { instagramCaption: 'NEW', facebookText: 'NEW', linkedinText: 'NEW' }, provider: 'claude' }, dr, {
      bucket: BUCKET,
      brand,
      nowIso: NOW,
      takenIsos: ['2026-12-16T05:00:00.000Z'],
    });
    expect(plan).toEqual({ kind: 'update', postId: 'post-7', patch: { mediaUrls: [media], status: 'pending', scheduledAt: '2026-12-17T05:00:00.000Z', updatedAt: NOW } });
  });

  it('queues a companion Google Business feed post when a daily Reel has a cover and GBP is connected', async () => {
    const { planSavePost } = await import('../src/pcPosts');
    const video = await url('r.mp4');
    const cover = await url('cover.png');
    const plan = planSavePost(
      { jobId: 'pcj-1', mediaUrls: [video], coverUrl: cover, captions: { ...captions, googleBusinessText: 'GBP copy' }, provider: 'claude' },
      held,
      { bucket: BUCKET, brand: { ...brand, website: 'https://futurevisioncomputers.com' }, nowIso: NOW, takenIsos: [], connectedPlatforms: ['google_business'] },
    );
    expect(plan.kind).toBe('create');
    if (plan.kind !== 'create') return;
    expect(plan.post.platforms).toEqual(['instagram', 'facebook']);
    expect(plan.post.coverUrl).toBe(cover);
    expect(plan.companionPosts).toHaveLength(1);
    expect(plan.companionPosts?.[0]).toMatchObject({
      brandId: 'futurevision',
      format: 'feed',
      status: 'pending',
      platforms: ['google_business'],
      googleBusinessText: 'GBP copy',
      url: 'https://futurevisioncomputers.com',
      mediaUrls: [cover],
      scheduledAt: '2026-12-16T05:00:00.000Z',
    });
  });

  it('includes google_business in non-reel daily posts when connected', async () => {
    const { planSavePost } = await import('../src/pcPosts');
    const media = await url('slide.png');
    const plan = planSavePost(
      { jobId: 'pcj-1', mediaUrls: [media], captions, provider: 'claude' },
      { ...held, format: 'feed' },
      { bucket: BUCKET, brand, nowIso: NOW, takenIsos: [], connectedPlatforms: ['google_business'] },
    );
    expect(plan.kind).toBe('create');
    if (plan.kind !== 'create') return;
    expect(plan.post.platforms).toContain('google_business');
    expect(plan.post.googleBusinessText).toBe('FB');
    expect(plan.companionPosts).toBeUndefined();
  });
});

describe('designJobFields', () => {
  it('passes only the request fields the PC needs', async () => {
    const { designJobFields } = await import('../src/pcQueue');
    expect(designJobFields({ topic: 'T', format: 'reel', source: 'daily_post', packDir: 'D:/p', packFiles: ['a.png'], createdBy: 'x', status: 'waiting_for_pc' })).toEqual({
      topic: 'T',
      format: 'reel',
      source: 'daily_post',
      packDir: 'D:/p',
      packFiles: ['a.png'],
    });
    expect(designJobFields(undefined)).toEqual({});
  });
});
