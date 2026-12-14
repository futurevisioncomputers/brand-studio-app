/**
 * Part G, Task 17: import every past post and its stats per brand, read-only from the platforms.
 *
 * - A one-time backfill walks each platform's full history one page per run, saving a cursor,
 *   inside the one scheduler job (never an extra job).
 * - Once the backfill is done, it refreshes only posts from the last 60 days, once per IST day.
 * - Only numbers, the link and the caption's first 500 characters are stored; no picture files.
 */
import type { HistoryPost } from '@brand-studio/shared';
import type { SecretPayload } from './brandService';
import { FACEBOOK_GRAPH, instagramApiBase, type FetchLike } from './livePublisher';
import { maskSecretValues, readJsonSafe, youTubeAccessToken } from './insights';

type HistoryPlatform = HistoryPost['platform'];
export const HISTORY_PLATFORMS: HistoryPlatform[] = ['instagram', 'facebook', 'youtube', 'pinterest'];

const CAPTION_HEAD = 500;
const IG_PAGE = 25;
const PAGE = 50;
const CALL_TIMEOUT_MS = 4_000;
const REFRESH_DAYS = 60;
const REFRESH_MAX_PAGES = 4;
/** Stop starting new pages when less than this much of the scheduler budget remains. */
const BUDGET_RESERVE_MS = 20_000;

export interface HistoryPage {
  items: HistoryPost[];
  next?: string;
}

export interface HistoryFetchDeps {
  fetch?: FetchLike;
  nowIso?: string;
  onSecretRefresh?: (patch: Partial<SecretPayload>) => Promise<void>;
}

export type HistoryCursorState = Partial<
  Record<HistoryPlatform, { after?: string; done?: boolean; backfilledAt?: string; lastRefreshDay?: string }>
>;

export interface PostHistoryDeps extends HistoryFetchDeps {
  loadSecret: (brandId: string, platform: HistoryPlatform) => Promise<SecretPayload | null | undefined>;
  getState: () => Promise<HistoryCursorState>;
  setState: (state: HistoryCursorState) => Promise<void>;
  saveItems: (items: HistoryPost[]) => Promise<void>;
  /** Absolute time (ms) by which the scheduler run must finish. */
  deadlineMs: number;
  /** Test hook: pages per platform per run (default 1 in backfill). */
  maxPagesPerPlatform?: number;
}

function withTimeout(f: FetchLike): FetchLike {
  return (async (url: string, init?: RequestInit) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CALL_TIMEOUT_MS);
    try {
      return await f(url, { ...(init || {}), signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }) as FetchLike;
}

async function getJson(f: FetchLike, url: string, secret: SecretPayload, label: string, init?: RequestInit) {
  const res = await f(url, init);
  const body = await readJsonSafe(res);
  if (!res.ok) {
    const msg = (body.error as { message?: string } | undefined)?.message || body.message || res.statusText;
    throw new Error(`${label} ${res.status}: ${maskSecretValues(String(msg || 'request failed'), secret)}`);
  }
  return body;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function metric(entries: unknown, name: string): number | undefined {
  if (!Array.isArray(entries)) return undefined;
  const found = entries.find((e) => (e as { name?: string })?.name === name) as { values?: { value?: unknown }[]; total_value?: { value?: unknown } } | undefined;
  const v = found?.values?.[0]?.value ?? found?.total_value?.value;
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

const head = (text: unknown) => String(text || '').slice(0, CAPTION_HEAD);
const isoOf = (t: unknown) => {
  const ms = Date.parse(String(t || ''));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
};

function igType(mediaType: string, productType: string): HistoryPost['type'] {
  if (productType === 'REELS') return 'reel';
  if (mediaType === 'CAROUSEL_ALBUM') return 'carousel';
  if (mediaType === 'VIDEO') return 'video';
  return 'image';
}

/** One page of Instagram media, each with its insights where Meta allows them. */
export async function fetchIgHistoryPage(
  brandId: string,
  secret: SecretPayload,
  after: string | undefined,
  deps: HistoryFetchDeps = {},
): Promise<HistoryPage> {
  const f = withTimeout(deps.fetch ?? fetch);
  const nowIso = deps.nowIso ?? new Date().toISOString();
  const api = instagramApiBase(secret.accessToken);
  const tok = encodeURIComponent(secret.accessToken);
  const fields = 'id,caption,media_type,media_product_type,timestamp,like_count,comments_count,permalink';
  const url = `${api}/${encodeURIComponent(secret.accountId)}/media?fields=${fields}&limit=${IG_PAGE}${after ? `&after=${encodeURIComponent(after)}` : ''}&access_token=${tok}`;
  const body = await getJson(f, url, secret, 'Instagram');
  const rows = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
  const items: HistoryPost[] = [];
  for (const r of rows) {
    const mediaId = String(r.id || '');
    if (!mediaId) continue;
    const type = igType(String(r.media_type || ''), String(r.media_product_type || ''));
    const item: HistoryPost = {
      id: `${brandId}_instagram_${mediaId}`,
      brandId,
      platform: 'instagram',
      mediaId,
      type,
      postedAt: isoOf(r.timestamp),
      captionHead: head(r.caption),
      permalink: String(r.permalink || ''),
      likes: num(r.like_count),
      comments: num(r.comments_count),
      syncedAt: nowIso,
    };
    const metrics = ['reach', 'saved', 'shares', 'views', 'total_interactions', ...(type === 'reel' ? ['ig_reels_avg_watch_time'] : [])];
    try {
      let res = await f(`${api}/${encodeURIComponent(mediaId)}/insights?metric=${metrics.join(',')}&access_token=${tok}`);
      if (!res.ok) res = await f(`${api}/${encodeURIComponent(mediaId)}/insights?metric=reach,saved,shares&access_token=${tok}`);
      if (res.ok) {
        const ins = await readJsonSafe(res);
        const reach = metric(ins.data, 'reach');
        const saves = metric(ins.data, 'saved');
        const shares = metric(ins.data, 'shares');
        const views = metric(ins.data, 'views');
        const watchMs = metric(ins.data, 'ig_reels_avg_watch_time');
        if (reach !== undefined) item.reach = reach;
        if (saves !== undefined) item.saves = saves;
        if (shares !== undefined) item.shares = shares;
        if (views !== undefined) item.views = views;
        if (watchMs !== undefined) item.avgWatchSec = Math.round(watchMs / 100) / 10;
      }
    } catch {
      // Insights are optional: older media (before the account was a business account) has none.
    }
    items.push(item);
  }
  const paging = body.paging as { cursors?: { after?: string }; next?: string } | undefined;
  return { items, ...(paging?.next && paging.cursors?.after ? { next: paging.cursors.after } : {}) };
}

function fbType(attachments: unknown): HistoryPost['type'] {
  const first = (attachments as { data?: { media_type?: string }[] } | undefined)?.data?.[0]?.media_type || '';
  if (first === 'album') return 'carousel';
  if (first === 'photo') return 'image';
  if (first === 'video') return 'video';
  return 'text';
}

/** One page of Facebook Page posts with reaction, comment and share totals. */
export async function fetchFbHistoryPage(
  brandId: string,
  secret: SecretPayload,
  after: string | undefined,
  deps: HistoryFetchDeps = {},
): Promise<HistoryPage> {
  const f = withTimeout(deps.fetch ?? fetch);
  const nowIso = deps.nowIso ?? new Date().toISOString();
  const fields =
    'id,message,created_time,permalink_url,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0),attachments{media_type}';
  const url = `${FACEBOOK_GRAPH}/${encodeURIComponent(secret.accountId)}/posts?fields=${encodeURIComponent(fields)}&limit=${PAGE}${after ? `&after=${encodeURIComponent(after)}` : ''}&access_token=${encodeURIComponent(secret.accessToken)}`;
  const body = await getJson(f, url, secret, 'Facebook');
  const rows = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
  const items: HistoryPost[] = rows
    .filter((r) => r.id)
    .map((r) => {
      const mediaId = String(r.id);
      const total = (x: unknown) => num((x as { summary?: { total_count?: unknown } } | undefined)?.summary?.total_count);
      return {
        id: `${brandId}_facebook_${mediaId}`,
        brandId,
        platform: 'facebook' as const,
        mediaId,
        type: fbType(r.attachments),
        postedAt: isoOf(r.created_time),
        captionHead: head(r.message),
        permalink: String(r.permalink_url || ''),
        likes: total(r.reactions),
        comments: total(r.comments),
        shares: num((r.shares as { count?: unknown } | undefined)?.count),
        syncedAt: nowIso,
      };
    });
  const paging = body.paging as { cursors?: { after?: string }; next?: string } | undefined;
  return { items, ...(paging?.next && paging.cursors?.after ? { next: paging.cursors.after } : {}) };
}

function isoDurationSec(d: unknown): number {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(d || ''));
  if (!m) return 0;
  return num(m[1]) * 3600 + num(m[2]) * 60 + num(m[3]);
}

/** One page of the channel's uploads with view, like and comment counts. Shorts (60 s or less) count as reels. */
export async function fetchYtHistoryPage(
  brandId: string,
  secret: SecretPayload,
  pageToken: string | undefined,
  deps: HistoryFetchDeps = {},
): Promise<HistoryPage> {
  const f = withTimeout(deps.fetch ?? fetch);
  const nowIso = deps.nowIso ?? new Date().toISOString();
  const token = await youTubeAccessToken(secret, { fetch: f, onSecretRefresh: deps.onSecretRefresh });
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  let playlist = secret.uploadsPlaylist;
  if (!playlist) {
    const ch = await getJson(f, 'https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true', secret, 'YouTube', auth);
    playlist = (ch.items as { contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] | undefined)?.[0]?.contentDetails?.relatedPlaylists?.uploads;
    if (!playlist) return { items: [] };
  }
  const list = await getJson(
    f,
    `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=${PAGE}&playlistId=${encodeURIComponent(playlist)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
    secret,
    'YouTube',
    auth,
  );
  const ids = ((list.items as { contentDetails?: { videoId?: string } }[] | undefined) || [])
    .map((i) => i.contentDetails?.videoId)
    .filter(Boolean) as string[];
  if (!ids.length) return { items: [] };
  const vids = await getJson(
    f,
    `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet,contentDetails&id=${ids.map(encodeURIComponent).join(',')}`,
    secret,
    'YouTube',
    auth,
  );
  const items: HistoryPost[] = ((vids.items as Record<string, unknown>[] | undefined) || []).map((v) => {
    const mediaId = String(v.id);
    const sn = (v.snippet || {}) as { title?: string; description?: string; publishedAt?: string };
    const st = (v.statistics || {}) as Record<string, unknown>;
    const secs = isoDurationSec((v.contentDetails as { duration?: string } | undefined)?.duration);
    return {
      id: `${brandId}_youtube_${mediaId}`,
      brandId,
      platform: 'youtube' as const,
      mediaId,
      type: secs > 0 && secs <= 60 ? ('reel' as const) : ('video' as const),
      postedAt: isoOf(sn.publishedAt),
      captionHead: head([sn.title, sn.description].filter(Boolean).join('\n')),
      permalink: `https://www.youtube.com/watch?v=${mediaId}`,
      likes: num(st.likeCount),
      comments: num(st.commentCount),
      views: num(st.viewCount),
      syncedAt: nowIso,
    };
  });
  const next = typeof list.nextPageToken === 'string' ? list.nextPageToken : undefined;
  return { items, ...(next ? { next } : {}) };
}

/** One page of Pinterest pins with 90-day impressions, saves and clicks. */
export async function fetchPinHistoryPage(
  brandId: string,
  secret: SecretPayload,
  bookmark: string | undefined,
  deps: HistoryFetchDeps = {},
): Promise<HistoryPage> {
  const f = withTimeout(deps.fetch ?? fetch);
  const nowIso = deps.nowIso ?? new Date().toISOString();
  const base = secret.mode === 'standard' ? 'https://api.pinterest.com/v5' : 'https://api-sandbox.pinterest.com/v5';
  const auth = { headers: { Authorization: `Bearer ${secret.accessToken}` } };
  const body = await getJson(f, `${base}/pins?page_size=${PAGE}${bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''}`, secret, 'Pinterest', auth);
  const rows = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
  const end = nowIso.slice(0, 10);
  const start = new Date(Date.parse(nowIso) - 89 * 86_400_000).toISOString().slice(0, 10);
  const items: HistoryPost[] = [];
  for (const r of rows) {
    const mediaId = String(r.id || '');
    if (!mediaId) continue;
    const item: HistoryPost = {
      id: `${brandId}_pinterest_${mediaId}`,
      brandId,
      platform: 'pinterest',
      mediaId,
      type: 'pin',
      postedAt: isoOf(r.created_at),
      captionHead: head([r.title, r.description].filter(Boolean).join('\n')),
      permalink: String(r.link || `https://www.pinterest.com/pin/${mediaId}/`),
      likes: 0,
      comments: 0,
      syncedAt: nowIso,
    };
    try {
      const a = await getJson(
        f,
        `${base}/pins/${encodeURIComponent(mediaId)}/analytics?start_date=${start}&end_date=${end}&metric_types=IMPRESSION,SAVE,PIN_CLICK`,
        secret,
        'Pinterest',
        auth,
      );
      const all = (a.all as { lifetime_metrics?: Record<string, unknown>; summary_metrics?: Record<string, unknown> } | undefined) || {};
      const m = all.summary_metrics || all.lifetime_metrics || {};
      item.reach = num(m.IMPRESSION);
      item.saves = num(m.SAVE);
    } catch {
      // Analytics are optional (sandbox and trial apps often have none).
    }
    items.push(item);
  }
  const next = typeof body.bookmark === 'string' && body.bookmark ? body.bookmark : undefined;
  return { items, ...(next ? { next } : {}) };
}

const FETCHERS: Record<HistoryPlatform, (b: string, s: SecretPayload, c: string | undefined, d: HistoryFetchDeps) => Promise<HistoryPage>> = {
  instagram: fetchIgHistoryPage,
  facebook: fetchFbHistoryPage,
  youtube: fetchYtHistoryPage,
  pinterest: fetchPinHistoryPage,
};

const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * One scheduler step for one brand. Backfill: a page per connected platform, the cursor saved after each page.
 * After the backfill: refresh posts from the last 60 days once per IST day. LinkedIn is not read
 * (its personal-post stats are not open to our token).
 */
export async function runPostHistoryStep(brandId: string, deps: PostHistoryDeps): Promise<{ written: number; done: boolean }> {
  const nowIso = deps.nowIso ?? new Date().toISOString();
  const today = istDay(nowIso);
  const state: HistoryCursorState = { ...(await deps.getState()) };
  const fetchDeps: HistoryFetchDeps = { fetch: deps.fetch, nowIso, onSecretRefresh: deps.onSecretRefresh };
  let written = 0;
  let allDone = true;
  const timeLeft = () => deps.deadlineMs - Date.now() > BUDGET_RESERVE_MS;

  for (const platform of HISTORY_PLATFORMS) {
    const secret = await deps.loadSecret(brandId, platform);
    if (!secret?.accessToken) continue;
    const ps = { ...(state[platform] || {}) };
    try {
      if (!ps.done) {
        const pages = deps.maxPagesPerPlatform ?? 1;
        for (let i = 0; i < pages && !ps.done; i++) {
          if (!timeLeft()) break;
          const page = await FETCHERS[platform](brandId, secret, ps.after, fetchDeps);
          if (page.items.length) await deps.saveItems(page.items);
          written += page.items.length;
          if (page.next) ps.after = page.next;
          else {
            ps.done = true;
            ps.backfilledAt = nowIso;
            delete ps.after;
          }
          state[platform] = ps;
          await deps.setState(state);
        }
      } else if (ps.lastRefreshDay !== today && timeLeft()) {
        const cutoff = Date.parse(nowIso) - REFRESH_DAYS * 86_400_000;
        let cursor: string | undefined;
        for (let i = 0; i < REFRESH_MAX_PAGES; i++) {
          if (!timeLeft()) break;
          const page = await FETCHERS[platform](brandId, secret, cursor, fetchDeps);
          const recent = page.items.filter((it) => Date.parse(it.postedAt) >= cutoff);
          if (recent.length) await deps.saveItems(recent);
          written += recent.length;
          if (!page.next || recent.length < page.items.length) break;
          cursor = page.next;
        }
        ps.lastRefreshDay = today;
        state[platform] = ps;
        await deps.setState(state);
      }
    } catch {
      // One platform failing (expired token, API error) never stops the others; it retries next run.
    }
    if (!ps.done) allDone = false;
  }
  return { written, done: allDone };
}
