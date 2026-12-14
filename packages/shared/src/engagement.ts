/** Engagement scores (Task 12 / Task 19): (likes + 2·comments + 3·shares + 3·saves) ÷ reach × 100. */
import type { HistoryPost, SocialPost } from './types';

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A Brand Studio post's score, summed over its platforms. Null when no platform has stats yet. */
export function engagementScore(post: Pick<SocialPost, 'results'>): number | null {
  let seen = false;
  let reach = 0;
  let points = 0;
  for (const r of Object.values(post.results || {})) {
    const i = r?.insights;
    if (!i) continue;
    seen = true;
    reach += i.reach ?? i.views ?? 0;
    points += (i.likes || 0) + 2 * (i.comments || 0) + 3 * (i.shares || 0) + 3 * (i.saves || 0);
  }
  if (!seen) return null;
  return round1((points / Math.max(reach, 1)) * 100);
}

/**
 * A past post's score. When reach is missing (old media, Facebook posts) it falls back to views, then to
 * likes + comments, and is flagged so the report can say how many scores are estimates.
 */
export function historyScore(h: HistoryPost): { score: number; flagged: boolean } {
  const points = (h.likes || 0) + 2 * (h.comments || 0) + 3 * (h.shares || 0) + 3 * (h.saves || 0);
  const flagged = typeof h.reach !== 'number';
  const reach = h.reach ?? h.views ?? (h.likes || 0) + (h.comments || 0);
  return { score: round1((points / Math.max(reach, 1)) * 100), flagged };
}
