import { describe, expect, it } from 'vitest';
import type { HistoryPost, SocialPost } from '../src/types';
import { engagementScore, historyScore } from '../src/engagement';
import { hookPatternOf } from '../src/hookPattern';
import { learnFromHistory } from '../src/learnFromHistory';

function h(i: number, over: Partial<HistoryPost> = {}): HistoryPost {
  return {
    id: `fv_instagram_${i}`, brandId: 'futurevision', platform: 'instagram', mediaId: String(i), type: 'carousel',
    postedAt: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T06:00:00.000Z`, captionHead: `Post ${i}`,
    permalink: `p${i}`, likes: 2, comments: 0, reach: 100, syncedAt: '2026-12-14T00:00:00.000Z', ...over,
  };
}

describe('hookPatternOf', () => {
  it('labels hook lines by fixed rules, first match wins', () => {
    expect(hookPatternOf('POV: you learnt Excel in 7 days')).toBe('pov');
    expect(hookPatternOf('5 AI tools every student needs')).toBe('number_list');
    expect(hookPatternOf('Stop doing VLOOKUP')).toBe('mistake');
    expect(hookPatternOf('Why does nobody teach this?')).toBe('secret');
    expect(hookPatternOf('Kya aap jaante ho?')).toBe('question');
    expect(hookPatternOf('New batch at Vesu')).toBe('statement');
  });
});

describe('engagementScore / historyScore', () => {
  it('scores a Brand Studio post over its platforms', () => {
    const post = { results: { instagram: { status: 'posted', at: '', insights: { reach: 100, likes: 5, comments: 2, shares: 1, saves: 0 } } } } as unknown as SocialPost;
    expect(engagementScore(post)).toBe(12);
  });
  it('reach 0 does not divide by zero; no insights is null', () => {
    const post = { results: { facebook: { status: 'posted', at: '', insights: { reach: 0, likes: 1 } } } } as unknown as SocialPost;
    expect(engagementScore(post)).toBe(100);
    expect(engagementScore({ results: {} } as unknown as SocialPost)).toBeNull();
  });
  it('a history post with no reach falls back to views, then likes + comments, and is flagged', () => {
    expect(historyScore(h(1, { reach: undefined, views: 50, likes: 5 }))).toEqual({ score: 10, flagged: true });
    expect(historyScore(h(2, { reach: undefined, likes: 3, comments: 1 })).flagged).toBe(true);
    expect(historyScore(h(3)).flagged).toBe(false);
  });
});

describe('learnFromHistory', () => {
  const posts: HistoryPost[] = [
    ...Array.from({ length: 12 }, (_, i) => h(i, { type: 'reel', likes: 8, captionHead: `Excel shortcut trick ${i}?\nComment EXCEL` })),
    ...Array.from({ length: 16 }, (_, i) => h(100 + i, { type: 'carousel', likes: 4, captionHead: `Future Vision news update ${i}` })),
    h(200, { type: 'image', likes: 1 }),
    h(201, { type: 'image', likes: 1 }),
  ];

  it('ranks types by score and leaves out groups smaller than 3', () => {
    const out = learnFromHistory(posts, { minPosts: 10, brandWords: ['future', 'vision'] });
    expect(out.enough).toBe(true);
    expect(out.byType[0].key).toBe('reel');
    expect(out.byType.find((g) => g.key === 'image')).toBeUndefined();
  });

  it('fewer than 10 posts is not enough', () => {
    expect(learnFromHistory(posts.slice(0, 5), { minPosts: 10 }).enough).toBe(false);
  });

  it('finds words of top posts that never appear in bottom posts, without brand words', () => {
    const out = learnFromHistory(posts, { minPosts: 10, brandWords: ['future', 'vision'] });
    expect(out.topWords).toContain('excel');
    expect(out.topWords).not.toContain('future');
    expect(out.topWords).not.toContain('vision');
  });

  it('measures the lift of asking a question and of a call to action', () => {
    const out = learnFromHistory(posts, { minPosts: 10 });
    expect(out.questionLift).toBeGreaterThan(1);
    expect(out.ctaLift).toBeGreaterThan(1);
  });

  it('counts posts whose reach was missing', () => {
    const out = learnFromHistory([...posts, h(300, { reach: undefined, views: 40 })], { minPosts: 10 });
    expect(out.flaggedPosts).toBe(1);
  });
});
