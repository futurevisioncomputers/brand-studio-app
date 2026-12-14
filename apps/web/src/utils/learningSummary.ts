import type { AskKind, LearnReport } from '@brand-studio/shared';

const TYPE_NAMES: Record<string, string> = {
  reel: 'Reels',
  carousel: 'carousels',
  image: 'pictures',
  video: 'videos',
  text: 'text posts',
  pin: 'pins',
};

/** Plain-words lines for the Reports page "What our audience likes" card. */
export function learningSummaryLines(r: Omit<LearnReport, 'top' | 'bottom'> & { top?: unknown[]; bottom?: unknown[] }): string[] {
  if (!r.enough) return [`Only ${r.posts} past posts so far. The app needs 10 or more to learn from.`];
  const lines: string[] = [];
  const [best, ...rest] = r.byType;
  const worst = rest.at(-1);
  if (best && worst && worst.avgScore > 0) {
    const name = TYPE_NAMES[best.key] || best.key;
    lines.push(`${name[0].toUpperCase()}${name.slice(1)} score ${Math.round((best.avgScore / worst.avgScore) * 10) / 10}× more than ${TYPE_NAMES[worst.key] || worst.key}.`);
  }
  if (r.byPattern[0]) lines.push(`Best hook style: ${r.byPattern[0].key.replace('_', ' ')}.`);
  const day = r.byWeekday[0]?.key;
  const hour = r.byHour[0]?.key;
  if (day || hour) lines.push([day ? `Best day: ${day}.` : '', hour ? `Best hour: ${hour} IST.` : ''].filter(Boolean).join(' '));
  if (r.questionLift !== null) {
    lines.push(
      r.questionLift > 1
        ? `Posts that ask a question score ${r.questionLift}× more.`
        : `Asking a question did not help yet (${r.questionLift}×).`,
    );
  }
  if (r.ctaLift !== null) {
    lines.push(r.ctaLift > 1 ? `A call to action scores ${r.ctaLift}× more.` : `A call to action did not help yet (${r.ctaLift}×).`);
  }
  if (r.topWords.length) lines.push(`Words in top posts only: ${r.topWords.slice(0, 8).join(', ')}.`);
  if (r.flaggedPosts) lines.push(`${r.flaggedPosts} of ${r.posts} scores are estimates (the platform gave no reach).`);
  return lines;
}

const ASK_LABELS: Record<AskKind, string> = {
  price: 'Price',
  fees: 'Fees',
  size: 'Size',
  availability: 'Available / in stock',
  batch: 'Batch and timing',
  location: 'Address and location',
  catalogue: 'Catalogue',
  how: 'How to',
  other_question: 'Other questions',
};

export function askLabel(kind: AskKind): string {
  return ASK_LABELS[kind] ?? kind;
}
