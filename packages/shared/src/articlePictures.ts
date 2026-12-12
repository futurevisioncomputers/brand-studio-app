import type { BrandArticle } from './types';

/** Fix 53: one animated teaching visual made by the PC (a looping GIF in the text, a PNG of its last frame). */
export interface ArticleMotionVisual {
  gif: string;
  png: string;
  style: 'journey' | 'data' | 'story' | 'bands' | 'chart';
  caption: string;
  alt?: string;
}

export const MIN_ARTICLE_VISUALS = 2;

/** What the server and the app say when an article without its pictures is approved, published or copied. */
export const ARTICLE_PICTURES_REFUSAL = 'Add the cover and at least 2 pictures first';

/** Animated visuals the PC recorded for this article that are still in its text. */
export function articleMotionCount(article: Pick<BrandArticle, 'markdown' | 'motionVisuals'>): number {
  const md = String(article.markdown || '');
  return (article.motionVisuals ?? []).filter((v) => v.gif && md.includes(v.gif)).length;
}

/** Fix 53: an article may be approved, published or copied only with its cover and at least 2 animated visuals. */
export function articlePicturesReady(article: Pick<BrandArticle, 'markdown' | 'motionVisuals' | 'coverImageUrl'>): boolean {
  return Boolean(String(article.coverImageUrl || '').trim()) && articleMotionCount(article) >= MIN_ARTICLE_VISUALS;
}

/**
 * Puts one picture into the article: after its "## " heading, or (a story, position "before") on its own line just
 * above that heading. With no matching heading it goes under the n-th heading, or at the end.
 */
export function placeArticleVisual(
  markdown: string,
  img: { url: string; caption: string; anchorHeading?: string; position?: 'before' | 'after' },
  fallbackIndex: number,
): string {
  const md = String(markdown || '');
  const alt = String(img.caption || '').replace(/[[\]\n]/g, ' ').trim() || 'Teaching visual';
  const line = `![${alt}](${img.url})`;
  const anchor = String(img.anchorHeading || '').trim();
  const lines = md.split('\n');
  let at = anchor ? lines.findIndex((l) => l.trim() === anchor) : -1;
  if (at < 0) {
    const heads = lines.map((l, i) => (/^##\s+/.test(l) ? i : -1)).filter((i) => i >= 0);
    if (!heads.length) return `${md}\n\n${line}\n`;
    at = heads[Math.min(Math.max(0, fallbackIndex), heads.length - 1)];
  }
  if (img.position === 'before') {
    lines.splice(at, 0, line, '');
  } else {
    lines.splice(at + 1, 0, '', line);
  }
  return lines.join('\n');
}
