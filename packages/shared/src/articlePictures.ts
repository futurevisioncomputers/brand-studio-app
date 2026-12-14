import type { BrandArticle, DesignRequest } from './types';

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

export const ARTICLE_COVER_TOPIC_PREFIX = '16:9 Canva Blog Cover: ';

/**
 * Fix 42/53: the cover-only Canva PC job for one article. With the article's id the job id is fixed, so one article
 * never gets two cover jobs. No captions: a cover never becomes a social post.
 */
export function articleCoverRequest(
  brandId: string,
  article: { id?: string; title: string; targetKeyword?: string; scheduledAt?: string },
  createdBy: string,
  nowIso: string,
): DesignRequest {
  const title = article.title.trim();
  return {
    id: article.id ? `dr-artcov-${article.id}` : `dr-artcov-${Date.now().toString(36)}`,
    brandId,
    topic: `${ARTICLE_COVER_TOPIC_PREFIX}${title}`,
    format: 'feed',
    targetKeyword: article.targetKeyword || title,
    kind: 'article_cover',
    ...(article.id ? { articleId: article.id } : {}),
    status: 'waiting_for_pc',
    ...(article.scheduledAt ? { scheduledAt: article.scheduledAt } : {}),
    source: 'auto_generate',
    createdBy,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function isCoverRequest(r: Pick<DesignRequest, 'kind' | 'topic'>): boolean {
  return r.kind === 'article_cover' || r.topic.toLowerCase().startsWith(ARTICLE_COVER_TOPIC_PREFIX.toLowerCase());
}

function coverTitle(r: Pick<DesignRequest, 'topic'>): string {
  return r.topic.slice(ARTICLE_COVER_TOPIC_PREFIX.length).trim().toLowerCase();
}

/** The cover job already waiting, waiting for Canva, or running for this article (by id; by title for one queued while drafting). */
export function existingCoverRequest(
  article: { id: string; brandId: string; title: string },
  requests: readonly DesignRequest[],
): DesignRequest | undefined {
  const title = article.title.trim().toLowerCase();
  return requests.find(
    (r) =>
      r.brandId === article.brandId &&
      (r.status === 'waiting_for_pc' || r.status === 'waiting_for_canva' || r.status === 'in_progress') &&
      isCoverRequest(r) &&
      (article.id && r.articleId ? r.articleId === article.id : coverTitle(r) === title),
  );
}

/**
 * Owner 2026-12-14: the open cover jobs (waiting for the PC or for Canva) of an article being deleted, so they go with
 * it. Matched by articleId, or by the `dr-artcov-<articleId>` id for jobs saved without one. A job the PC is running
 * is left alone: the PC skips a cover whose article is gone.
 */
export function coverJobsForDeletedArticle(
  article: { id: string; brandId: string },
  requests: readonly DesignRequest[],
): DesignRequest[] {
  if (!article.id) return [];
  return requests.filter(
    (r) =>
      r.brandId === article.brandId &&
      (r.status === 'waiting_for_pc' || r.status === 'waiting_for_canva') &&
      isCoverRequest(r) &&
      (r.articleId === article.id || r.id === `dr-artcov-${article.id}`),
  );
}

/** Fix 53: a new article needs a cover job unless it has a cover or one is already waiting (by id, or by title for one queued while drafting). */
export function coverJobNeeded(
  article: { id: string; brandId: string; title: string; coverImageUrl?: string },
  requests: readonly DesignRequest[],
): boolean {
  if (String(article.coverImageUrl || '').trim()) return false;
  return !existingCoverRequest(article, requests);
}

/** The article a finished cover job belongs to: its id when it has one (even if the browser has not loaded it), else the title inside its brand. */
export function coverTargetArticleId(
  req: Pick<DesignRequest, 'articleId' | 'brandId' | 'topic'>,
  articles: readonly { id: string; brandId: string; title: string }[],
): string | undefined {
  if (req.articleId) return req.articleId;
  const title = coverTitle(req);
  return articles.find((a) => a.brandId === req.brandId && a.title.trim().toLowerCase() === title)?.id;
}

/**
 * Owner 2026-12-14: what is wrong with an article's cover, for its card, or null when it has one. Its job is found by
 * articleId, or by the `dr-artcov-<articleId>` id for jobs saved without one.
 */
export function articleCoverIssue(
  article: { id: string; brandId: string; coverImageUrl?: string },
  requests: readonly DesignRequest[],
): string | null {
  if (String(article.coverImageUrl || '').trim()) return null;
  const job = requests.find(
    (r) =>
      r.brandId === article.brandId &&
      isCoverRequest(r) &&
      (r.articleId ? r.articleId === article.id : r.id === `dr-artcov-${article.id}`),
  );
  if (!job) return 'No cover and no cover job';
  switch (job.status) {
    case 'waiting_for_pc':
      return 'Cover waiting for the PC';
    case 'waiting_for_canva':
      return 'Cover waiting: Canva is not signed in on the PC';
    case 'in_progress':
      return 'Cover being made in Canva';
    case 'failed':
      return 'Cover design failed or was skipped';
    default:
      return 'Cover made but not attached';
  }
}

/**
 * Owner 2026-12-14 (two cover jobs for one article): what a new article needs. A job queued by title while drafting is
 * linked to the article (it gets the articleId), never doubled; an article with a cover or its own job needs nothing.
 */
export function coverJobForNewArticle(
  article: { id: string; brandId: string; title: string; coverImageUrl?: string },
  requests: readonly DesignRequest[],
): { action: 'none' } | { action: 'link'; requestId: string } | { action: 'queue' } {
  if (String(article.coverImageUrl || '').trim()) return { action: 'none' };
  const open = existingCoverRequest(article, requests);
  if (!open) return { action: 'queue' };
  return open.articleId ? { action: 'none' } : { action: 'link', requestId: open.id };
}

/** Owner 2026-12-14: the Articles page says when the cover came from the image AI backup (Canva failed twice). */
export function coverMakerNote(article: Pick<BrandArticle, 'coverImageUrl' | 'coverMaker'>): string | null {
  return article.coverImageUrl && article.coverMaker === 'ai' ? 'Cover: AI picture (Canva failed twice)' : null;
}
