import { describe, expect, it } from 'vitest';
import { articleCoverIssue, cleanMadeByTool, coverJobForNewArticle, madeByLabel, madeOnLabel, type DesignRequest } from '../src';

const cover = (over: Partial<DesignRequest>): DesignRequest => ({
  id: 'dr-artcov-a1',
  brandId: 'b1',
  topic: '16:9 Canva Blog Cover: Title',
  format: 'feed',
  targetKeyword: 'k',
  status: 'waiting_for_pc',
  kind: 'article_cover',
  articleId: 'a1',
  source: 'daily_post',
  createdBy: 'x',
  createdAt: '2026-12-14T08:00:00.000Z',
  updatedAt: '2026-12-14T08:00:00.000Z',
  ...over,
});

describe('made by: which tool made a post or article (owner 2026-12-14)', () => {
  it('names the recorded tool', () => {
    expect(madeByLabel({ generatedBy: 'claude', createdBy: 'u1' })).toBe('Claude');
    expect(madeByLabel({ generatedBy: 'codex', createdBy: 'u1' })).toBe('Codex');
    expect(madeByLabel({ generatedBy: 'gemini', createdBy: 'u1' })).toBe('Gemini');
    expect(madeByLabel({ generatedBy: 'plugin_pack', createdBy: 'u1' })).toBe('Plugin pack');
    expect(madeByLabel({ generatedBy: 'manual', createdBy: 'u1' })).toBe('Written by hand');
  });

  it('works out old items without a recorded tool', () => {
    expect(madeByLabel({ createdBy: 'scheduler-daily-article' })).toBe('Old cloud writer');
    expect(madeByLabel({ createdBy: 'scheduler-daily-post' })).toBe('Old cloud writer');
    expect(madeByLabel({ createdBy: 'local-daily-writer' })).toBe('PC writer (tool not recorded)');
    expect(madeByLabel({ createdBy: 'u1', packId: 'pack-1' })).toBe('Plugin pack');
    expect(madeByLabel({ createdBy: 'u1' })).toBe('Not recorded');
  });

  it('keeps only known tool names from the PC', () => {
    expect(cleanMadeByTool('claude')).toBe('claude');
    expect(cleanMadeByTool('Codex')).toBe('codex');
    expect(cleanMadeByTool('nvidia')).toBeUndefined();
    expect(cleanMadeByTool(undefined)).toBeUndefined();
  });

  it('shows the made date in India time', () => {
    expect(madeOnLabel('2026-12-14T08:44:20.000Z')).toBe('14 Dec 2026, 2:14 pm IST');
    expect(madeOnLabel('')).toBe('date not recorded');
    expect(madeOnLabel('not a date')).toBe('date not recorded');
  });
});

describe('article cover problems shown on the article card', () => {
  const article = { id: 'a1', brandId: 'b1', title: 'Title' };

  it('says nothing when the article has its cover', () => {
    expect(articleCoverIssue({ ...article, coverImageUrl: 'https://x/c.png' }, [cover({})])).toBeNull();
  });

  it('names the state of the cover job', () => {
    expect(articleCoverIssue(article, [cover({ status: 'waiting_for_pc' })])).toBe('Cover waiting for the PC');
    expect(articleCoverIssue(article, [cover({ status: 'waiting_for_canva' })])).toBe('Cover waiting: Canva is not signed in on the PC');
    expect(articleCoverIssue(article, [cover({ status: 'in_progress' })])).toBe('Cover being made in Canva');
    expect(articleCoverIssue(article, [cover({ status: 'failed' })])).toBe('Cover design failed or was skipped');
  });

  it('finds an old job by its dr-artcov id, and says when there is no job at all', () => {
    expect(articleCoverIssue(article, [cover({ articleId: undefined })])).toBe('Cover waiting for the PC');
    expect(articleCoverIssue(article, [cover({ articleId: 'other', id: 'dr-artcov-other' })])).toBe('No cover and no cover job');
    expect(articleCoverIssue(article, [])).toBe('No cover and no cover job');
  });
});

describe('one cover job per new article (owner 2026-12-14: two jobs for one article)', () => {
  const article = { id: 'a1', brandId: 'b1', title: 'Title' };
  const byTitle = cover({ id: 'dr-artcov-x', articleId: undefined });

  it('links the cover job queued while drafting (by title) instead of making a second one', () => {
    expect(coverJobForNewArticle(article, [byTitle])).toEqual({ action: 'link', requestId: 'dr-artcov-x' });
  });

  it('makes nothing when the article has a cover or its own job, and one job otherwise', () => {
    expect(coverJobForNewArticle({ ...article, coverImageUrl: 'https://x/c.png' }, [])).toEqual({ action: 'none' });
    expect(coverJobForNewArticle(article, [cover({})])).toEqual({ action: 'none' });
    expect(coverJobForNewArticle(article, [cover({ status: 'failed', articleId: undefined })])).toEqual({ action: 'queue' });
    expect(coverJobForNewArticle(article, [])).toEqual({ action: 'queue' });
  });
});

describe('coverMakerNote (owner 2026-12-14)', () => {
  it('says when the image AI made the cover, and nothing otherwise', async () => {
    const { coverMakerNote } = await import('../src');
    expect(coverMakerNote({ coverImageUrl: 'https://x/c.png', coverMaker: 'ai' })).toBe('Cover: AI picture (Canva failed twice)');
    expect(coverMakerNote({ coverImageUrl: 'https://x/c.png', coverMaker: 'canva' })).toBeNull();
    expect(coverMakerNote({ coverImageUrl: 'https://x/c.png' })).toBeNull();
    expect(coverMakerNote({ coverMaker: 'ai' })).toBeNull();
  });
});
