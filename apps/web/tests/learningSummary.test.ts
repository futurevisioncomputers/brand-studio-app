import { describe, expect, it } from 'vitest';
import { learningSummaryLines, askLabel } from '../src/utils/learningSummary';

const base = {
  enough: true, posts: 120, flaggedPosts: 40, avgScore: 3.2, top: [], bottom: [],
  byType: [{ key: 'reel', posts: 30, avgScore: 6.1 }, { key: 'carousel', posts: 50, avgScore: 2.4 }],
  byPattern: [{ key: 'question', posts: 12, avgScore: 5 }],
  byWeekday: [{ key: 'Sat', posts: 15, avgScore: 4.4 }],
  byHour: [{ key: '19:00', posts: 10, avgScore: 5.2 }],
  byCaptionLength: [{ key: 'short', posts: 40, avgScore: 4 }],
  questionLift: 1.8, ctaLift: 0.9, topWords: ['excel', 'shortcut'],
};

describe('learningSummaryLines', () => {
  it('says in plain words what works best', () => {
    const lines = learningSummaryLines(base);
    expect(lines).toContain('Reels score 2.5× more than carousels.');
    expect(lines).toContain('Best hook style: question.');
    expect(lines).toContain('Best day: Sat. Best hour: 19:00 IST.');
    expect(lines).toContain('Posts that ask a question score 1.8× more.');
    expect(lines).toContain('A call to action did not help yet (0.9×).');
    expect(lines).toContain('Words in top posts only: excel, shortcut.');
  });

  it('with too few posts it says so and nothing else', () => {
    expect(learningSummaryLines({ ...base, enough: false, posts: 6 })).toEqual([
      'Only 6 past posts so far. The app needs 10 or more to learn from.',
    ]);
  });

  it('notes how many scores are estimates', () => {
    expect(learningSummaryLines(base).at(-1)).toBe('40 of 120 scores are estimates (the platform gave no reach).');
  });
});

describe('askLabel', () => {
  it('names each question kind in plain words', () => {
    expect(askLabel('price')).toBe('Price');
    expect(askLabel('other_question')).toBe('Other questions');
  });
});
