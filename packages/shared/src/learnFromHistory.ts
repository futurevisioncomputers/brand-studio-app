/** Part G, Task 19: what our audience likes, learned from every past post (pure, no AI). */
import { historyScore } from './engagement';
import { hookPatternOf } from './hookPattern';
import type { HistoryPost } from './types';

export interface LearnGroup {
  key: string;
  posts: number;
  avgScore: number;
}

export interface LearnReport {
  enough: boolean;
  posts: number;
  flaggedPosts: number;
  avgScore: number;
  top: (HistoryPost & { score: number })[];
  bottom: (HistoryPost & { score: number })[];
  byType: LearnGroup[];
  byPattern: LearnGroup[];
  byWeekday: LearnGroup[];
  byHour: LearnGroup[];
  byCaptionLength: LearnGroup[];
  /** Average score of posts that ask a question ÷ those that don't (null when either side has under 3 posts). */
  questionLift: number | null;
  ctaLift: number | null;
  topWords: string[];
}

const MIN_GROUP = 3;
const TOP_N = 20;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CTA = /\b(comment|dm|link in bio|call|whatsapp|enrol|enroll|book|order|shop|visit|register)\b/i;
const STOP = new Set(
  'this that with from your have will what when which their there about into more just they them then than also only very here some been were each make made over such most like know need want learn post course courses saree sarees'.split(' '),
);

const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function group(rows: { score: number }[], keyOf: (i: number) => string): LearnGroup[] {
  const m = new Map<string, number[]>();
  rows.forEach((r, i) => {
    const k = keyOf(i);
    m.set(k, [...(m.get(k) || []), r.score]);
  });
  return [...m.entries()]
    .filter(([, s]) => s.length >= MIN_GROUP)
    .map(([key, s]) => ({ key, posts: s.length, avgScore: round1(avg(s)) }))
    .sort((a, b) => b.avgScore - a.avgScore);
}

function lift(rows: { score: number; captionHead: string }[], test: (c: string) => boolean): number | null {
  const yes = rows.filter((r) => test(r.captionHead)).map((r) => r.score);
  const no = rows.filter((r) => !test(r.captionHead)).map((r) => r.score);
  if (yes.length < MIN_GROUP || no.length < MIN_GROUP || avg(no) === 0) return null;
  return round1(avg(yes) / avg(no));
}

const words = (text: string) => new Set((text.toLowerCase().match(/[a-z\u0900-\u097f]{4,}/g) || []).filter((w) => !STOP.has(w)));

export function learnFromHistory(posts: readonly HistoryPost[], opts: { minPosts?: number; brandWords?: string[] } = {}): LearnReport {
  const minPosts = opts.minPosts ?? 10;
  const brandWords = new Set((opts.brandWords || []).map((w) => w.toLowerCase()));
  const rows = posts
    .filter((p) => Number.isFinite(Date.parse(p.postedAt)))
    .map((p) => {
      const s = historyScore(p);
      return { ...p, score: s.score, flagged: s.flagged };
    });
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  // Top and bottom never overlap: with fewer than 40 posts each side takes at most half.
  const n = Math.min(TOP_N, Math.floor(sorted.length / 2));
  const top = sorted.slice(0, n);
  const bottom = n ? sorted.slice(-n).reverse() : [];
  const ist = (p: HistoryPost) => new Date(Date.parse(p.postedAt) + 5.5 * 3_600_000);

  const bottomWords = new Set<string>();
  for (const p of bottom) for (const w of words(p.captionHead)) bottomWords.add(w);
  const topCounts = new Map<string, number>();
  for (const p of top) for (const w of words(p.captionHead)) topCounts.set(w, (topCounts.get(w) || 0) + 1);
  const topWords = [...topCounts.entries()]
    .filter(([w, n]) => n >= 3 && !bottomWords.has(w) && !brandWords.has(w))
    .sort((a, b) => b[1] - a[1])
    .map(([w]) => w)
    .slice(0, 15);

  return {
    enough: rows.length >= minPosts,
    posts: rows.length,
    flaggedPosts: rows.filter((r) => r.flagged).length,
    avgScore: round1(avg(rows.map((r) => r.score))),
    top: top.map(({ flagged: _f, ...r }) => r),
    bottom: bottom.map(({ flagged: _f, ...r }) => r),
    byType: group(rows, (i) => rows[i].type),
    byPattern: group(rows, (i) => hookPatternOf(rows[i].captionHead)),
    byWeekday: group(rows, (i) => WEEKDAYS[ist(rows[i]).getUTCDay()]),
    byHour: group(rows, (i) => `${String(ist(rows[i]).getUTCHours()).padStart(2, '0')}:00`),
    byCaptionLength: group(rows, (i) => {
      const n = rows[i].captionHead.length;
      return n < 120 ? 'short' : n > 400 ? 'long' : 'medium';
    }),
    questionLift: lift(rows, (c) => c.split('\n')[0].includes('?')),
    ctaLift: lift(rows, (c) => CTA.test(c)),
    topWords,
  };
}
