/**
 * Articles go live before anything uses their URL, and each article goes to each site once (path-A fix list,
 * fixes 43, 44, 47; owner 2026-12-12).
 *
 * - Publishing ends in `waiting_live`. Only `checkArticleLive` (HTTP 200 and a canonical path equal to the article's
 *   own path) moves an article to `published_site`.
 * - Cross-posting claims each site first: for NerdIT articles through NERDIT's `claim-copy` / `record-copy` (NERDIT
 *   keeps the one list; Brand Studio never reads NERDIT Firestore), for other brands in a Firestore transaction on
 *   the article's `syndicationMeta`.
 */
import { ARTICLE_PICTURES_REFUSAL, articlePicturesReady } from '@brand-studio/shared';
import type { ArticleStatus, ArticleSyndicationTarget, BrandArticle } from '@brand-studio/shared';
import { isHashnodeProRequiredError } from './articleSyndication';
import { isPinterestAccessInactiveError } from './livePublisher';

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export const LIVE_CHECK_EVERY_MS = 60 * 60_000;
export const LIVE_CHECK_MAX_PER_RUN = 10;
export const SITE_CLAIM_MS = 15 * 60_000;
const LIVE_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

const trimPath = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

function pathOf(url: string, base?: string): string | null {
  try {
    return trimPath(new URL(url, base).pathname);
  } catch {
    return null;
  }
}

/** The path in `<link rel="canonical">`, else in `og:url`, or null. */
export function canonicalPathOf(html: string): string | null {
  const tags = html.match(/<(?:link|meta)\b[^>]*>/gi) ?? [];
  const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
  const canonical = tags.find((t) => /^<link\b/i.test(t) && /\brel\s*=\s*["']canonical["']/i.test(t));
  const og = tags.find((t) => /^<meta\b/i.test(t) && /\bproperty\s*=\s*["']og:url["']/i.test(t));
  const href = (canonical && attr(canonical, 'href')) || (og && attr(og, 'content'));
  return href ? pathOf(href) : null;
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.byteLength;
    if (size >= MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** GET the article URL (at most 3 redirects, 15 s): live = HTTP 200 and its canonical path is the article's path. */
export async function checkArticleLive(url: string, f: FetchLike = fetch): Promise<{ live: boolean; reason: string }> {
  const want = pathOf(url);
  if (!want || !/^https?:\/\//i.test(url)) return { live: false, reason: 'The article has no website address yet.' };
  let at = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await f(at, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(LIVE_TIMEOUT_MS) });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location');
        if (!next) return { live: false, reason: `HTTP ${res.status} without a Location.` };
        at = new URL(next, at).toString();
        continue;
      }
      if (res.status !== 200) return { live: false, reason: `HTTP ${res.status}: not on the website yet.` };
      const got = canonicalPathOf(await readCapped(res));
      if (got !== want) return { live: false, reason: `HTTP 200, but the page's canonical is ${got ?? 'missing'}, not ${want}.` };
      return { live: true, reason: 'HTTP 200, canonical matches.' };
    }
    return { live: false, reason: `More than ${MAX_REDIRECTS} redirects.` };
  } catch (err) {
    return { live: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

type LiveCandidate = Pick<BrandArticle, 'id' | 'status' | 'canonicalUrl'> & { liveCheckedAt?: string };

/** Waiting articles due for a check: each at most once an hour, at most 10 per scheduler run. */
export function pickLiveChecks<T extends LiveCandidate>(articles: readonly T[], nowIso: string, max = LIVE_CHECK_MAX_PER_RUN): T[] {
  const now = Date.parse(nowIso);
  return articles
    .filter((a) => a.status === 'waiting_live' && !!a.canonicalUrl)
    .filter((a) => !a.liveCheckedAt || now - Date.parse(a.liveCheckedAt) >= LIVE_CHECK_EVERY_MS)
    .slice(0, max);
}

/** Fix 53: publishing (button, scheduler 2.6, NERDIT draft) and new copies need the cover and 2 animated pictures. */
export function picturesRefusal(article: Pick<BrandArticle, 'markdown' | 'motionVisuals' | 'coverImageUrl'>): string | null {
  return articlePicturesReady(article) ? null : ARTICLE_PICTURES_REFUSAL;
}

/** Copies, teasers, stats and reports use the URL only once the article is live on its website (fix 44). */
export function syndicateAllowed(status: ArticleStatus | undefined): boolean {
  return status === 'published_site' || status === 'syndicated';
}

type MetaEntry = NonNullable<NonNullable<BrandArticle['syndicationMeta']>[ArticleSyndicationTarget]>;

/** Sites whose API edits an existing copy by its id (articleSyndication.ts `existingId` branches). */
const UPDATABLE_TARGETS: ReadonlySet<ArticleSyndicationTarget> = new Set<ArticleSyndicationTarget>([
  'hashnode', 'devto', 'wordpress', 'blogger', 'tumblr', 'telegraph', 'gist',
]);

/** Update all copies (fix 44): posted sites with a stored post id whose API can edit that post in place. */
export function updatableTargets(meta: BrandArticle['syndicationMeta'] | undefined): ArticleSyndicationTarget[] {
  return (Object.entries(meta ?? {}) as Array<[ArticleSyndicationTarget, MetaEntry | undefined]>)
    .filter(([t, e]) => UPDATABLE_TARGETS.has(t) && e?.status === 'posted' && !!e.externalId)
    .map(([t]) => t);
}

/**
 * Brands other than NerdIT: claim one site on the article's own list (inside a Firestore transaction). Skip a posted
 * site, or one claimed in the last 15 minutes. `force` (Update all copies) claims a posted site to edit it in place.
 */
export function claimMetaSite(entry: MetaEntry | undefined, nowIso: string, o: { force?: boolean } = {}):
  { claim: MetaEntry } | { skip: 'posted' | 'posting'; url?: string } {
  const fresh = entry?.status === 'posting' && !!entry.claimedAt && Date.parse(nowIso) - Date.parse(entry.claimedAt) < SITE_CLAIM_MS;
  if (fresh) return { skip: 'posting' };
  if (entry?.status === 'posted' && !o.force) return { skip: 'posted', ...(entry.url ? { url: entry.url } : {}) };
  const keep = entry?.status === 'posted' ? { ...(entry.url ? { url: entry.url } : {}), ...(entry.externalId ? { externalId: entry.externalId } : {}) } : {};
  return { claim: { status: 'posting', ...keep, claimedAt: nowIso, updatedAt: nowIso } };
}

export type ClaimResult = { ok: true } | { ok: false; reason: 'posted' | 'posting'; url?: string };

export interface CrossPostResult {
  target: ArticleSyndicationTarget;
  ok: boolean;
  url?: string;
  externalId?: string;
  message?: string;
  skipped?: boolean;
}

/** Claim, post, record; release the claim when the post fails. Two runs at once make one post. */
export async function crossPostOnce<R extends CrossPostResult>(target: ArticleSyndicationTarget, o: {
  claim: () => Promise<ClaimResult>;
  post: () => Promise<R>;
  record: (r: R) => Promise<void>;
  release: () => Promise<void>;
}): Promise<R | CrossPostResult> {
  const claimed = await o.claim();
  if (!claimed.ok) {
    return claimed.reason === 'posted'
      ? { target, ok: true, skipped: true, ...(claimed.url ? { url: claimed.url } : {}), message: `${target} already posted.` }
      : { target, ok: true, skipped: true, message: `${target} is being posted right now.` };
  }
  try {
    const r = await o.post();
    if (r.ok && r.url) await o.record(r);
    else await o.release();
    return r;
  } catch (err) {
    await o.release().catch(() => undefined);
    return { target, ok: false, message: err instanceof Error ? err.message : `Failed on ${target}.` };
  }
}

export interface CopyList {
  claim(slug: string, site: ArticleSyndicationTarget): Promise<ClaimResult>;
  record(slug: string, site: ArticleSyndicationTarget, url: string, id?: string): Promise<void>;
}

/** The article's own site entry (`syndicationMeta.<site>`), written by the caller (Firestore in production). */
export interface LocalSiteStore<R extends CrossPostResult> {
  /** Claim the entry in a transaction (`claimMetaSite`); `edit` claims a posted copy to change it in place. */
  claim(edit: boolean): Promise<ClaimResult>;
  /** Put the entry back as it was before the claim. */
  restore(): Promise<void>;
  posted(r: R): Promise<void>;
  /** `keepPosted`: a failed edit leaves the old copy online, so the row stays posted and shows the error. */
  failed(message: string, keepPosted: boolean): Promise<void>;
  note(message: string): Promise<void>;
}

/**
 * One site, posted once (fixes 44, 47): claim on the article's own list, then for NerdIT articles on NERDIT's list
 * too, post, record in both. An edit in place (Update all copies) changes a copy Brand Studio already holds on
 * NERDIT's list, so it makes no new claim there and records only a changed link.
 */
export async function crossPostSite<R extends CrossPostResult>(o: {
  target: ArticleSyndicationTarget;
  slug: string;
  edit: boolean;
  prevUrl?: string;
  /** A link saved before claims existed: counts as posted unless this is an edit. */
  legacyUrl?: string;
  nerdit: CopyList | null;
  local: LocalSiteStore<R>;
  post: () => Promise<R>;
}): Promise<R | CrossPostResult> {
  const { target: t, slug, edit, nerdit, local } = o;
  if (nerdit && t === 'telegraph') {
    return { target: t, ok: true, skipped: true, message: 'Telegraph is not used for NerdIT articles.' };
  }
  if (o.legacyUrl && !edit) {
    return { target: t, ok: true, skipped: true, url: o.legacyUrl, message: `${t} already posted.` };
  }
  let r: R | CrossPostResult;
  try {
    r = await crossPostOnce<R>(t, {
      claim: async () => {
        const mine = await local.claim(edit);
        if (!mine.ok || !nerdit || edit) return mine;
        try {
          const theirs = await nerdit.claim(slug, t);
          if (!theirs.ok) await local.restore();
          return theirs;
        } catch (err) {
          await local.restore().catch(() => undefined);
          throw err;
        }
      },
      post: o.post,
      record: async (res) => {
        await local.posted(res);
        if (!nerdit || (edit && res.url === o.prevUrl)) return;
        // The copy is online: a failed record must not undo it. Retry once, then say so on the site's row.
        await nerdit
          .record(slug, t, res.url!, res.externalId)
          .catch(() => nerdit.record(slug, t, res.url!, res.externalId))
          .catch((err) =>
            local.note(`Posted, but NERDIT's copy list was not updated: ${err instanceof Error ? err.message : String(err)}`),
          );
      },
      release: async () => {
        await local.restore();
        if (nerdit && !edit) await nerdit.record(slug, t, '').catch(() => undefined);
      },
    });
  } catch (err) {
    r = { target: t, ok: false, message: err instanceof Error ? err.message : `Failed on ${t}.` };
  }
  if (!r.ok) await local.failed(r.message ?? `Failed on ${t}.`, edit).catch(() => undefined);
  return r;
}

/**
 * The status a site's row gets when its API post fails (owner 2026-12-19). A refusal that no retry can fix, because
 * Pinterest has not switched on the app's API access or Hashnode now wants Pro, becomes `pending_local_chrome` so the
 * copy is posted from the PC, not shown as Failed again. Any other error stays `failed`.
 */
export function siteFailureStatus(target: ArticleSyndicationTarget, message?: string): 'failed' | 'pending_local_chrome' {
  if (target === 'pinterest' && isPinterestAccessInactiveError(message)) return 'pending_local_chrome';
  if (target === 'hashnode' && isHashnodeProRequiredError(message)) return 'pending_local_chrome';
  return 'failed';
}

/** NERDIT's copy list for NerdIT articles, through the same drafts-only writer key the import uses (fix 47a). */
export function nerditCopyClient(endpointUrl: string, writerKey: string, f: FetchLike = fetch) {
  async function call(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await f(endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Nerdit-Writer-Key': writerKey },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(`NERDIT ${String(body.action)} ${res.status}: ${String(json.error || res.statusText).slice(0, 200)}`);
    return json;
  }
  return {
    async claim(slug: string, site: ArticleSyndicationTarget): Promise<ClaimResult> {
      const r = await call({ action: 'claim-copy', slug, site });
      if (r.ok === true) return { ok: true };
      return typeof r.url === 'string' && r.url ? { ok: false, reason: 'posted', url: r.url } : { ok: false, reason: 'posting' };
    },
    async record(slug: string, site: ArticleSyndicationTarget, url: string, id?: string): Promise<void> {
      await call({ action: 'record-copy', slug, site, url, ...(id ? { id } : {}) });
    },
  };
}

/**
 * Owner 2026-12-14: the sites "Cross-post all" (and auto-post on publish) send by API. Medium gives no new API keys,
 * so Medium without a saved (legacy) key is never tried: it is posted with Medium Import, not marked Failed.
 */
export function apiPostTargets(
  secretsMap: Partial<Record<ArticleSyndicationTarget, { enabled?: boolean; autoPostOnPublish?: boolean; apiKey?: string; accessToken?: string }>>,
  o: { onPublish?: boolean } = {},
): ArticleSyndicationTarget[] {
  return (Object.keys(secretsMap) as ArticleSyndicationTarget[]).filter((t) => {
    const s = secretsMap[t];
    if (!s?.enabled || (o.onPublish && !s.autoPostOnPublish)) return false;
    if (t === 'medium' && !String(s.apiKey || s.accessToken || '').trim()) return false;
    return true;
  });
}
