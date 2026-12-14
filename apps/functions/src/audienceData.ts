/**
 * Part G, Task 18: comment text for "what people ask", and who follows us.
 * Read-only. Comment rows keep only the text and the time: never names, user ids or profile links.
 */
import type { SecretPayload } from './brandService';
import { instagramApiBase, FACEBOOK_GRAPH, type FetchLike } from './livePublisher';
import { readJsonSafe, youTubeAccessToken } from './insights';

export interface CommentText {
  text: string;
  at: string;
}

export interface AudienceSnapshot {
  ages?: { name: string; value: number }[];
  genders?: { name: string; value: number }[];
  cities?: { name: string; value: number }[];
  /** IST hours (0-23) when most followers are online, best first (top 3). */
  onlineHours?: number[];
  fetchedAt: string;
}

const iso = (t: unknown) => {
  const ms = Date.parse(String(t || ''));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
};

/** Up to 50 recent comments on one post: text and time only. */
export async function fetchCommentTexts(
  post: { platform: 'instagram' | 'facebook' | 'youtube' | 'pinterest'; mediaId: string },
  secret: SecretPayload,
  deps: { fetch?: FetchLike } = {},
): Promise<CommentText[]> {
  const f = deps.fetch ?? fetch;
  const tok = encodeURIComponent(secret.accessToken);
  const id = encodeURIComponent(post.mediaId);
  if (post.platform === 'instagram') {
    const res = await f(`${instagramApiBase(secret.accessToken)}/${id}/comments?fields=text,timestamp&limit=50&access_token=${tok}`);
    if (!res.ok) return [];
    const body = await readJsonSafe(res);
    return ((body.data as { text?: string; timestamp?: string }[]) || [])
      .filter((c) => c.text)
      .map((c) => ({ text: String(c.text), at: iso(c.timestamp) }));
  }
  if (post.platform === 'facebook') {
    const res = await f(`${FACEBOOK_GRAPH}/${id}/comments?fields=message,created_time&limit=50&access_token=${tok}`);
    if (!res.ok) return [];
    const body = await readJsonSafe(res);
    return ((body.data as { message?: string; created_time?: string }[]) || [])
      .filter((c) => c.message)
      .map((c) => ({ text: String(c.message), at: iso(c.created_time) }));
  }
  if (post.platform === 'youtube') {
    const token = await youTubeAccessToken(secret, { fetch: f });
    const res = await f(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&maxResults=50&videoId=${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const body = await readJsonSafe(res);
    return ((body.items as { snippet?: { topLevelComment?: { snippet?: { textOriginal?: string; publishedAt?: string } } } }[]) || [])
      .map((i) => i.snippet?.topLevelComment?.snippet)
      .filter((s) => s?.textOriginal)
      .map((s) => ({ text: String(s!.textOriginal), at: iso(s!.publishedAt) }));
  }
  return [];
}

function breakdownRows(body: Record<string, unknown>): { name: string; value: number }[] {
  const data = (body.data as { total_value?: { breakdowns?: { results?: { dimension_values?: string[]; value?: number }[] }[] } }[]) || [];
  const results = data[0]?.total_value?.breakdowns?.[0]?.results || [];
  return results
    .map((r) => ({ name: String(r.dimension_values?.[0] ?? ''), value: Number(r.value) || 0 }))
    .filter((r) => r.name)
    .sort((a, b) => b.value - a.value);
}

/**
 * Who follows us, from Instagram (Meta shows demographics only for accounts with 100+ followers).
 * Any error leaves that part out; it never throws. Facebook Page city metrics were retired by Meta, so they are not read.
 */
export async function fetchAudience(
  secrets: { instagram?: SecretPayload | null },
  deps: { fetch?: FetchLike; nowIso?: string } = {},
): Promise<AudienceSnapshot> {
  const f = deps.fetch ?? fetch;
  const out: AudienceSnapshot = { fetchedAt: deps.nowIso ?? new Date().toISOString() };
  const ig = secrets.instagram;
  if (!ig?.accessToken || !ig.accountId) return out;
  const api = instagramApiBase(ig.accessToken);
  const base = `${api}/${encodeURIComponent(ig.accountId)}/insights`;
  const tok = encodeURIComponent(ig.accessToken);
  for (const [breakdown, key] of [['age', 'ages'], ['gender', 'genders'], ['city', 'cities']] as const) {
    try {
      const res = await f(`${base}?metric=follower_demographics&period=lifetime&metric_type=total_value&breakdown=${breakdown}&access_token=${tok}`);
      if (!res.ok) continue;
      const rows = breakdownRows(await readJsonSafe(res));
      if (rows.length) out[key] = rows.slice(0, 10);
    } catch {
      // optional
    }
  }
  try {
    const res = await f(`${base}?metric=online_followers&period=lifetime&access_token=${tok}`);
    if (res.ok) {
      const body = await readJsonSafe(res);
      const values = (body.data as { values?: { value?: Record<string, number> }[] }[] | undefined)?.[0]?.values || [];
      const sums = new Map<number, number>();
      for (const v of values) {
        for (const [h, n] of Object.entries(v.value || {})) sums.set(Number(h), (sums.get(Number(h)) || 0) + (Number(n) || 0));
      }
      // Meta reports hours in Pacific time (UTC-8); IST is UTC+5:30, so add 13.5 h and round down.
      const ist = [...sums.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([h]) => Math.floor((h + 13.5) % 24));
      if (ist.length) out.onlineHours = ist;
    }
  } catch {
    // optional
  }
  return out;
}
