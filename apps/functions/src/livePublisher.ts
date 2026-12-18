import { getApps } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import {
  buildUtmUrl,
  isVideoMediaUrl,
  resolvePlatformPostUrl,
  type BrandProfile,
  type SocialPlatform,
  type SocialPost,
} from '@brand-studio/shared';
import type { SecretPayload } from './brandService';
import type { PublishAdapter } from './scheduler';

export const INSTAGRAM_GRAPH = 'https://graph.instagram.com/v23.0';
export const FACEBOOK_GRAPH = 'https://graph.facebook.com/v23.0';
export const LINKEDIN_VERSION = '202610';

export type FetchLike = typeof fetch;

export interface PublisherDeps {
  fetch?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  signMediaUrl?: (urlOrPath: string) => Promise<string>;
  onSecretRefresh?: (patch: Partial<SecretPayload>) => Promise<void>;
  pinterestMediaId?: string;
}

/** Typed error raised when Pinterest finishes uploading a video but is still transcoding. */
export class PinVideoPendingError extends Error {
  readonly mediaId: string;
  constructor(mediaId: string) {
    super(`Pinterest video (${mediaId}) is still processing. Retry Publish Now shortly to resume.`);
    this.name = 'PinVideoPendingError';
    this.mediaId = mediaId;
  }
}

/** Adds campaign UTM tags on publish when linking directly to a brand page (leaves /l/ shortlinks clean). */
export function buildPublishUtmUrl(
  rawUrl: string | undefined,
  brand: Pick<BrandProfile, 'slug'>,
  post: Pick<SocialPost, 'id' | 'format'>,
  platform: SocialPlatform,
): string | undefined {
  const clean = String(rawUrl || '').trim();
  if (!clean) return undefined;
  if (/\/l\/[A-Za-z0-9_-]+$/.test(clean) || /[?&]utm_source=/i.test(clean)) return clean;
  return buildUtmUrl(clean, { brandSlug: brand.slug, postId: post.id, platform, format: post.format });
}

/** Parses gs://, firebasestorage.googleapis.com, storage.googleapis.com, or bare `brands/...` Storage refs. */
export function parseStorageObjectLocation(urlOrPath: string): { bucket?: string; path: string } | null {
  const raw = String(urlOrPath || '').trim();
  if (!raw) return null;
  if (raw.startsWith('gs://')) {
    const rest = raw.slice(5);
    const slash = rest.indexOf('/');
    if (slash <= 0) return null;
    return { bucket: rest.slice(0, slash), path: rest.slice(slash + 1) };
  }
  if (raw.startsWith('brands/')) {
    return { path: raw };
  }
  try {
    const parsed = new URL(raw);
    if (parsed.hostname === 'firebasestorage.googleapis.com') {
      const match = /^\/v0\/b\/([^/]+)\/o\/(.+)$/.exec(parsed.pathname);
      if (match) return { bucket: match[1], path: decodeURIComponent(match[2]) };
    }
    if (parsed.hostname === 'storage.googleapis.com') {
      const parts = parsed.pathname.replace(/^\/+/, '').split('/');
      if (parts.length >= 2) return { bucket: parts[0], path: decodeURIComponent(parts.slice(1).join('/')) };
    }
  } catch {
    return null;
  }
  return null;
}

/** Creates a short-lived (60-minute) signed HTTPS URL for Firebase Storage assets at posting time. */
export async function signStorageUrlIfNeeded(urlOrPath: string): Promise<string> {
  const loc = parseStorageObjectLocation(urlOrPath);
  if (!loc || !getApps().length) return urlOrPath;
  const bucket = loc.bucket ? getStorage().bucket(loc.bucket) : getStorage().bucket();
  const [signedUrl] = await bucket.file(loc.path).getSignedUrl({
    version: 'v4',
    action: 'read',
    expires: Date.now() + 60 * 60_000,
  });
  return signedUrl;
}

async function resolvePostMedia(post: SocialPost, deps: PublisherDeps): Promise<SocialPost> {
  const signer = deps.signMediaUrl ?? signStorageUrlIfNeeded;
  const mediaUrls = await Promise.all((post.mediaUrls ?? []).map((u) => signer(u)));
  const coverUrl = post.coverUrl ? await signer(post.coverUrl) : undefined;
  const documentUrl = post.documentUrl ? await signer(post.documentUrl) : undefined;
  return { ...post, mediaUrls, coverUrl, ...(documentUrl ? { documentUrl } : {}) };
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function instagramApiBase(token: string): string {
  return token.startsWith('IG') ? INSTAGRAM_GRAPH : FACEBOOK_GRAPH;
}

export function linkedInVersions(now: Date = new Date()): string[] {
  const out = [LINKEDIN_VERSION];
  for (let i = 1; i <= 12; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const v = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

export function escapeLinkedInText(s: string): string {
  const esc = (t: string) => t.replace(/[|{}@[\]()<>#\\*_~]/g, (ch) => `\\${ch}`);
  return s
    .split(/(#[A-Za-z0-9]+)/g)
    .map((part) => (/^#[A-Za-z0-9]+$/.test(part) ? `{hashtag|\\#|${part.slice(1)}}` : esc(part)))
    .join('');
}

function maskSecrets(text: string, secret: Partial<SecretPayload>): string {
  let out = text;
  for (const val of [secret.accessToken, secret.refreshToken, secret.clientSecret]) {
    if (val) out = out.split(val).join('***');
  }
  return out;
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const raw = await res.text();
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return { message: raw.slice(0, 240) };
  }
}

/**
 * Pinterest answers 401 "Your application consumer type is not supported" when the app's API access is not active:
 * Trial access still pending or denied. A new token does not fix it, and Trial pins are visible only to the owner,
 * so public Pins need Standard access (owner 2026-12-19).
 */
export const PINTEREST_ACCESS_INACTIVE_HINT =
  "Pinterest has not switched on API access for this app (Trial access pending or denied). Check the app under My apps on developers.pinterest.com. Trial Pins are visible only to you; public Pins need Standard access. Until then, post this Pin from the PC's Chrome.";

/** True when an error says Pinterest refused the call because the app's API access is not active. */
export function isPinterestAccessInactiveError(message?: string): boolean {
  return /pinterest/i.test(message || '') && /consumer type is not supported/i.test(message || '');
}

function apiError(platform: string, res: Response, body: Record<string, unknown>, secret: SecretPayload): Error {
  const err = body.error as { message?: string } | undefined;
  const msg = err?.message || (typeof body.error === 'string' ? body.error : undefined) || (body.message as string | undefined) || res.statusText;
  const cleanMsg = maskSecrets(String(msg || 'request failed'), secret);
  if (platform === 'Pinterest' && res.status === 401 && /consumer type is not supported/i.test(cleanMsg)) {
    return new Error(`Pinterest 401: ${cleanMsg} — ${PINTEREST_ACCESS_INACTIVE_HINT}`);
  }
  return new Error(`${platform} ${res.status}: ${cleanMsg}`);
}

function isVideoUrl(url?: string, post?: SocialPost): boolean {
  return isVideoMediaUrl(url, post?.format, post?.mediaMeta?.kind);
}

/** Fetches an Instagram post's public permalink best-effort after publishing. */
async function fetchInstagramPermalink(
  api: string,
  postId: string,
  accessToken: string,
  f: FetchLike,
): Promise<string | undefined> {
  try {
    const res = await f(
      `${api}/${encodeURIComponent(postId)}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`,
    );
    if (!res.ok) return undefined;
    const body = await readJson(res);
    return typeof body.permalink === 'string' && body.permalink.trim() ? body.permalink.trim() : undefined;
  } catch {
    return undefined;
  }
}

function withResolvedUrl(
  platform: SocialPlatform,
  postId: string,
  format?: SocialPost['format'],
): { postId: string; postUrl?: string } {
  const postUrl = resolvePlatformPostUrl(platform, postId, undefined, format);
  return { postId, ...(postUrl ? { postUrl } : {}) };
}

async function downloadBufferWithMeta(url: string, f: FetchLike): Promise<{ bytes: Uint8Array; contentType: string }> {
  const res = await f(url);
  if (!res.ok) throw new Error(`Failed to fetch media asset (HTTP ${res.status}).`);
  const hdrType = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  let contentType = hdrType;
  if (!contentType || contentType === 'application/octet-stream') {
    const cleanUrl = url.split('?')[0].toLowerCase();
    contentType = cleanUrl.endsWith('.png')
      ? 'image/png'
      : cleanUrl.endsWith('.webp')
        ? 'image/webp'
        : cleanUrl.endsWith('.gif')
          ? 'image/gif'
          : 'image/jpeg';
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()), contentType };
}

async function downloadBuffer(url: string, f: FetchLike): Promise<Uint8Array> {
  return (await downloadBufferWithMeta(url, f)).bytes;
}

function normalizeCollabs(collaborators?: readonly string[]): string[] {
  return (collaborators ?? [])
    .map((h) => String(h || '').trim().replace(/^@+/, ''))
    .filter(Boolean)
    .slice(0, 3);
}

/** Posts an optional first comment (best-effort) right after publishing so outbound links stay out of captions. */
async function postFirstCommentBestEffort(
  platform: 'instagram' | 'facebook' | 'linkedin',
  postId: string,
  firstComment: string | undefined,
  secret: SecretPayload,
  f: FetchLike,
): Promise<{ firstCommentId?: string; firstCommentWarning?: string }> {
  const msg = firstComment?.trim();
  if (!msg || !postId || postId === 'posted') return {};
  try {
    if (platform === 'instagram') {
      const api = instagramApiBase(secret.accessToken);
      const res = await f(`${api}/${encodeURIComponent(postId)}/comments`, {
        method: 'POST',
        body: new URLSearchParams({ message: msg, access_token: secret.accessToken }),
      });
      const body = await readJson(res);
      if (!res.ok) return { firstCommentWarning: `IG first comment skipped (${res.status}): ${String(body.message || res.statusText)}` };
      return body.id ? { firstCommentId: String(body.id) } : {};
    }
    if (platform === 'facebook') {
      const res = await f(`${FACEBOOK_GRAPH}/${encodeURIComponent(postId)}/comments`, {
        method: 'POST',
        body: new URLSearchParams({ message: msg, access_token: secret.accessToken }),
      });
      const body = await readJson(res);
      if (!res.ok) return { firstCommentWarning: `FB first comment skipped (${res.status}): ${String(body.message || res.statusText)}` };
      return body.id ? { firstCommentId: String(body.id) } : {};
    }
    const author = secret.accountId.startsWith('urn:li:') ? secret.accountId : `urn:li:person:${secret.accountId}`;
    const res = await f(`https://api.linkedin.com/rest/socialActions/${encodeURIComponent(postId)}/comments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret.accessToken}`,
        'LinkedIn-Version': LINKEDIN_VERSION,
        'X-Restli-Protocol-Version': '2.0.0',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ actor: author, object: postId, message: { text: msg } }),
    });
    const body = await readJson(res);
    if (!res.ok) return { firstCommentWarning: `LinkedIn first comment skipped (${res.status})` };
    return body.id ? { firstCommentId: String(body.id) } : {};
  } catch (err) {
    return { firstCommentWarning: err instanceof Error ? err.message : 'First comment skipped' };
  }
}

/** Publishes to Instagram (Feed photo, Carousel, Reel/Trial Reel, or Story + Alt Text, Collabs & First Comment). */
export async function publishToInstagram(
  post: SocialPost,
  secret: SecretPayload,
  deps: PublisherDeps = {},
): Promise<{ postId: string; postUrl?: string; firstCommentId?: string; firstCommentWarning?: string }> {
  const f = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const api = instagramApiBase(secret.accessToken);
  const igUser = encodeURIComponent(secret.accountId);
  const caption = post.instagramCaption || post.facebookText || post.title;
  const mediaUrls = post.mediaUrls ?? [];
  const collabs = post.format !== 'story' ? normalizeCollabs(post.collaborators) : [];

  if (mediaUrls.length === 0) {
    throw new Error('Instagram requires at least one public image or video URL in mediaUrls.');
  }

  async function waitAndPublish(
    containerId: string,
    video: boolean,
  ): Promise<{ postId: string; postUrl?: string; firstCommentId?: string; firstCommentWarning?: string }> {
    let finished = false;
    for (let i = 0; i < (video ? 30 : 10); i++) {
      const st = await f(`${api}/${containerId}?fields=status_code&access_token=${encodeURIComponent(secret.accessToken)}`);
      const body = await readJson(st);
      if (body.status_code === 'FINISHED') {
        finished = true;
        break;
      }
      if (body.status_code === 'ERROR' || body.status_code === 'EXPIRED') {
        throw new Error(`Instagram container ${String(body.status_code)}`);
      }
      await sleep(video ? 5000 : 2500);
    }
    if (video && !finished) {
      throw new Error('Instagram is still processing the video. Retry Publish Now in a few minutes.');
    }
    const pub = await f(`${api}/${igUser}/media_publish`, {
      method: 'POST',
      body: new URLSearchParams({ creation_id: containerId, access_token: secret.accessToken }),
    });
    const pubBody = await readJson(pub);
    if (!pub.ok || !pubBody.id) throw apiError('Instagram', pub, pubBody, secret);
    const postId = String(pubBody.id);
    const postUrl = await fetchInstagramPermalink(api, postId, secret.accessToken, f);
    const firstCommentOutcome =
      post.format !== 'story' ? await postFirstCommentBestEffort('instagram', postId, post.firstComment, secret, f) : {};
    return { postId, ...(postUrl ? { postUrl } : {}), ...firstCommentOutcome };
  }

  if (post.format === 'carousel' && mediaUrls.length >= 2) {
    const children: string[] = [];
    for (let idx = 0; idx < mediaUrls.length; idx += 1) {
      const url = mediaUrls[idx];
      const alt = post.imageAltTexts?.[idx]?.trim();
      const childRes = await f(`${api}/${igUser}/media`, {
        method: 'POST',
        body: new URLSearchParams({
          image_url: url,
          is_carousel_item: 'true',
          ...(alt ? { alt_text: alt.slice(0, 1000) } : {}),
          access_token: secret.accessToken,
        }),
      });
      const childBody = await readJson(childRes);
      if (!childRes.ok || !childBody.id) throw apiError('Instagram', childRes, childBody, secret);
      children.push(String(childBody.id));
    }
    const parentRes = await f(`${api}/${igUser}/media`, {
      method: 'POST',
      body: new URLSearchParams({
        media_type: 'CAROUSEL',
        children: children.join(','),
        caption,
        ...(collabs.length > 0 ? { collaborators: JSON.stringify(collabs) } : {}),
        access_token: secret.accessToken,
      }),
    });
    const parentBody = await readJson(parentRes);
    if (!parentRes.ok || !parentBody.id) throw apiError('Instagram', parentRes, parentBody, secret);
    return waitAndPublish(String(parentBody.id), false);
  }

  const primaryUrl = mediaUrls[0];
  const primaryAlt = post.imageAltTexts?.[0]?.trim();
  const isVideo = post.format === 'reel' || isVideoUrl(primaryUrl, post);
  const params: Record<string, string> =
    post.format === 'story'
      ? {
          media_type: 'STORIES',
          ...(isVideo ? { video_url: primaryUrl } : { image_url: primaryUrl }),
          access_token: secret.accessToken,
        }
      : isVideo
        ? {
            media_type: 'REELS',
            video_url: primaryUrl,
            caption,
            share_to_feed: 'true',
            ...(post.coverUrl ? { cover_url: post.coverUrl } : {}),
            ...(collabs.length > 0 ? { collaborators: JSON.stringify(collabs) } : {}),
            ...(post.isTrialReel && post.format === 'reel'
              ? { trial_params: JSON.stringify({ graduation_strategy: 'SS_PERFORMANCE' }) }
              : {}),
            access_token: secret.accessToken,
          }
        : {
            image_url: primaryUrl,
            caption,
            ...(primaryAlt ? { alt_text: primaryAlt.slice(0, 1000) } : {}),
            ...(collabs.length > 0 ? { collaborators: JSON.stringify(collabs) } : {}),
            access_token: secret.accessToken,
          };

  const createRes = await f(`${api}/${igUser}/media`, {
    method: 'POST',
    body: new URLSearchParams(params),
  });
  const created = await readJson(createRes);
  if (!createRes.ok || !created.id) throw apiError('Instagram', createRes, created, secret);
  return waitAndPublish(String(created.id), isVideo);
}

/** Publishes to Facebook Page (Photo, Multi-Photo Album, Video/Reel, Story, or Text/Link post). */
export async function publishToFacebook(
  post: SocialPost,
  secret: SecretPayload,
  deps: PublisherDeps = {},
): Promise<{ postId: string }> {
  const f = deps.fetch ?? fetch;
  const page = encodeURIComponent(secret.accountId);
  const message = post.facebookText || post.instagramCaption || post.title;
  const mediaUrls = post.mediaUrls ?? [];

  if (post.format === 'story') {
    if (mediaUrls.length === 0) throw new Error('Facebook Story requires an image or video URL.');
    const mediaUrl = mediaUrls[0];
    if (isVideoUrl(mediaUrl, post)) {
      const storiesUrl = `${FACEBOOK_GRAPH}/${page}/video_stories`;
      const start = await f(storiesUrl, {
        method: 'POST',
        body: new URLSearchParams({ upload_phase: 'start', access_token: secret.accessToken }),
      });
      const started = await readJson(start);
      if (!start.ok || !started.video_id || !started.upload_url) throw apiError('Facebook', start, started, secret);
      const up = await f(String(started.upload_url), {
        method: 'POST',
        headers: { Authorization: `OAuth ${secret.accessToken}`, file_url: mediaUrl },
      });
      const sent = await readJson(up);
      if (!up.ok || sent.success === false) throw apiError('Facebook', up, sent, secret);
      const finish = await f(storiesUrl, {
        method: 'POST',
        body: new URLSearchParams({ upload_phase: 'finish', video_id: String(started.video_id), access_token: secret.accessToken }),
      });
      const done = await readJson(finish);
      if (!finish.ok || !(done.post_id || done.success)) throw apiError('Facebook', finish, done, secret);
      return withResolvedUrl('facebook', String(done.post_id || started.video_id), post.format);
    }
    const up = await f(`${FACEBOOK_GRAPH}/${page}/photos`, {
      method: 'POST',
      body: new URLSearchParams({ url: mediaUrl, published: 'false', access_token: secret.accessToken }),
    });
    const photo = await readJson(up);
    if (!up.ok || !photo.id) throw apiError('Facebook', up, photo, secret);
    const st = await f(`${FACEBOOK_GRAPH}/${page}/photo_stories`, {
      method: 'POST',
      body: new URLSearchParams({ photo_id: String(photo.id), access_token: secret.accessToken }),
    });
    const stBody = await readJson(st);
    if (!st.ok || !(stBody.post_id || stBody.success)) throw apiError('Facebook', st, stBody, secret);
    return withResolvedUrl('facebook', String(stBody.post_id || photo.id), post.format);
  }

  if (mediaUrls.length >= 2 && post.format === 'carousel') {
    const ids: string[] = [];
    for (const url of mediaUrls) {
      const up = await f(`${FACEBOOK_GRAPH}/${page}/photos`, {
        method: 'POST',
        body: new URLSearchParams({ url, published: 'false', access_token: secret.accessToken }),
      });
      const photo = await readJson(up);
      if (!up.ok || !photo.id) throw apiError('Facebook', up, photo, secret);
      ids.push(String(photo.id));
    }
    const params = new URLSearchParams({ message, access_token: secret.accessToken });
    ids.forEach((id, idx) => params.set(`attached_media[${idx}]`, JSON.stringify({ media_fbid: id })));
    const res = await f(`${FACEBOOK_GRAPH}/${page}/feed`, { method: 'POST', body: params });
    const body = await readJson(res);
    if (!res.ok || !body.id) throw apiError('Facebook', res, body, secret);
    const fbId = String(body.id);
    const commentOut = await postFirstCommentBestEffort('facebook', fbId, post.firstComment, secret, f);
    return { ...withResolvedUrl('facebook', fbId, post.format), ...commentOut };
  }

  const primary = mediaUrls[0];
  if (!primary) {
    const params = new URLSearchParams({
      message,
      ...(post.url ? { link: post.url } : {}),
      access_token: secret.accessToken,
    });
    const res = await f(`${FACEBOOK_GRAPH}/${page}/feed`, { method: 'POST', body: params });
    const body = await readJson(res);
    if (!res.ok || !body.id) throw apiError('Facebook', res, body, secret);
    const fbId = String(body.id);
    const commentOut = await postFirstCommentBestEffort('facebook', fbId, post.firstComment, secret, f);
    return { ...withResolvedUrl('facebook', fbId, post.format), ...commentOut };
  }

  const isReel = post.format === 'reel' && isVideoUrl(primary, post);
  if (isReel) {
    const reelsUrl = `${FACEBOOK_GRAPH}/${page}/video_reels`;
    const start = await f(reelsUrl, {
      method: 'POST',
      body: new URLSearchParams({ upload_phase: 'start', access_token: secret.accessToken }),
    });
    const started = await readJson(start);
    if (!start.ok || !started.video_id || !started.upload_url) throw apiError('Facebook', start, started, secret);

    const up = await f(String(started.upload_url), {
      method: 'POST',
      headers: { Authorization: `OAuth ${secret.accessToken}`, file_url: primary },
    });
    const sent = await readJson(up);
    if (!up.ok || sent.success === false) throw apiError('Facebook', up, sent, secret);

    const finish = await f(reelsUrl, {
      method: 'POST',
      body: new URLSearchParams({
        upload_phase: 'finish',
        video_id: String(started.video_id),
        video_state: 'PUBLISHED',
        description: message,
        access_token: secret.accessToken,
      }),
    });
    const done = await readJson(finish);
    if (!finish.ok || (!done.success && !done.post_id && !done.id)) throw apiError('Facebook', finish, done, secret);
    return withResolvedUrl('facebook', String(done.post_id || done.id || started.video_id), post.format);
  }

  const isVid = isVideoUrl(primary, post);
  const res = isVid
    ? await f(`https://graph-video.facebook.com/v23.0/${page}/videos`, {
        method: 'POST',
        body: new URLSearchParams({ file_url: primary, description: message, access_token: secret.accessToken }),
      })
    : await f(`${FACEBOOK_GRAPH}/${page}/photos`, {
        method: 'POST',
        body: new URLSearchParams({ url: primary, message, published: 'true', access_token: secret.accessToken }),
      });
  const body = await readJson(res);
  if (!res.ok || !(body.post_id || body.id)) throw apiError('Facebook', res, body, secret);
  const fbId = String(body.post_id || body.id);
  const commentOut = await postFirstCommentBestEffort('facebook', fbId, post.firstComment, secret, f);
  return { ...withResolvedUrl('facebook', fbId, post.format), ...commentOut };
}

/** Publishes to LinkedIn Posts API (single image, multi-image carousel, or text/article post). */
export async function publishToLinkedIn(
  post: SocialPost,
  secret: SecretPayload,
  deps: PublisherDeps = {},
): Promise<{ postId: string }> {
  const f = deps.fetch ?? fetch;
  const author = secret.accountId.startsWith('urn:li:')
    ? secret.accountId
    : `urn:li:person:${secret.accountId}`;
  const text = post.linkedinText || post.facebookText || post.instagramCaption || post.title;
  const headers = (version: string) => ({
    Authorization: `Bearer ${secret.accessToken}`,
    'LinkedIn-Version': version,
    'X-Restli-Protocol-Version': '2.0.0',
    'Content-Type': 'application/json',
  });

  async function uploadImage(url: string, fixedVersion?: string): Promise<{ image: string; version: string }> {
    const bytes = await downloadBuffer(url, f);
    let used = fixedVersion ?? LINKEDIN_VERSION;
    let initRes!: Response;
    let initBody: Record<string, unknown> = {};
    for (const v of fixedVersion ? [fixedVersion] : linkedInVersions()) {
      used = v;
      initRes = await f('https://api.linkedin.com/rest/images?action=initializeUpload', {
        method: 'POST',
        headers: headers(used),
        body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
      });
      initBody = await readJson(initRes);
      if (initRes.status !== 426) break;
    }
    const value = initBody.value as { uploadUrl?: string; image?: string } | undefined;
    if (!initRes.ok || !value?.uploadUrl || !value.image) throw apiError('LinkedIn', initRes, initBody, secret);

    const put = await f(value.uploadUrl, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${secret.accessToken}`, 'Content-Type': 'image/jpeg' },
      body: bytes as unknown as BodyInit,
    });
    if (!put.ok) throw new Error(`LinkedIn image upload ${put.status}: ${put.statusText}`);
    return { image: value.image, version: used };
  }

  async function uploadDocument(url: string, fixedVersion?: string): Promise<{ docUrn: string; version: string }> {
    const bytes = await downloadBuffer(url, f);
    let used = fixedVersion ?? LINKEDIN_VERSION;
    let initRes!: Response;
    let initBody: Record<string, unknown> = {};
    for (const v of fixedVersion ? [fixedVersion] : linkedInVersions()) {
      used = v;
      initRes = await f('https://api.linkedin.com/rest/documents?action=initializeUpload', {
        method: 'POST',
        headers: headers(used),
        body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
      });
      initBody = await readJson(initRes);
      if (initRes.status !== 426) break;
    }
    const value = initBody.value as { uploadUrl?: string; document?: string } | undefined;
    if (!initRes.ok || !value?.uploadUrl || !value.document) throw apiError('LinkedIn', initRes, initBody, secret);

    const put = await f(value.uploadUrl, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${secret.accessToken}`, 'Content-Type': 'application/pdf' },
      body: bytes as unknown as BodyInit,
    });
    if (!put.ok) throw new Error(`LinkedIn PDF document upload ${put.status}: ${put.statusText}`);
    return { docUrn: value.document, version: used };
  }

  let version = LINKEDIN_VERSION;
  let content: Record<string, unknown> | undefined;
  const imageUrls = (post.mediaUrls ?? []).filter((u) => !isVideoUrl(u, post) && !/\.pdf(\?|$)/i.test(u));
  if (post.documentUrl) {
    const uploadedDoc = await uploadDocument(post.documentUrl);
    version = uploadedDoc.version;
    content = { media: { title: (post.documentTitle || post.title).slice(0, 200), id: uploadedDoc.docUrn } };
  } else if (imageUrls.length >= 2) {
    const first = await uploadImage(imageUrls[0]);
    version = first.version;
    const ids = [first.image];
    for (const u of imageUrls.slice(1, 20)) {
      ids.push((await uploadImage(u, version)).image);
    }
    content = { multiImage: { images: ids.map((id, idx) => ({ id, altText: (post.imageAltTexts?.[idx] || '').slice(0, 300) })) } };
  } else if (imageUrls.length === 1) {
    const uploaded = await uploadImage(imageUrls[0]);
    version = uploaded.version;
    content = { media: { title: (post.imageAltTexts?.[0] || post.title).slice(0, 200), id: uploaded.image } };
  }

  let postRes!: Response;
  for (const v of content ? [version] : linkedInVersions()) {
    postRes = await f('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      headers: headers(v),
      body: JSON.stringify({
        author,
        commentary: escapeLinkedInText(text),
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        ...(content ? { content } : {}),
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      }),
    });
    if (postRes.status !== 426) break;
  }
  if (postRes.status !== 201) throw apiError('LinkedIn', postRes, await readJson(postRes), secret);
  const liId = postRes.headers.get('x-restli-id') || 'posted';
  const commentOut = await postFirstCommentBestEffort('linkedin', liId, post.firstComment, secret, f);
  return { ...withResolvedUrl('linkedin', liId, post.format), ...commentOut };
}

/** Publishes a Pin (image, carousel, or video) via Pinterest v5 API (`standard` or `trial` sandbox). */
export async function publishToPinterest(
  brand: BrandProfile,
  post: SocialPost,
  secret: SecretPayload,
  deps: PublisherDeps = {},
): Promise<{ postId: string }> {
  const f = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const base = secret.mode === 'standard' ? 'https://api.pinterest.com/v5' : 'https://api-sandbox.pinterest.com/v5';
  const authHeaders = { Authorization: `Bearer ${secret.accessToken}`, 'Content-Type': 'application/json' };
  const mediaUrls = post.mediaUrls ?? [];
  if (mediaUrls.length === 0) throw new Error('Pinterest requires at least one image or video URL in mediaUrls.');

  const boardId = secret.boardId?.trim();
  if (!boardId) {
    throw new Error(`Pinterest Board ID is required for ${brand.name}. Set it in Social Accounts before publishing.`);
  }

  const title = (post.pinterestTitle || post.title).slice(0, 100);
  const description = (post.pinterestText || post.instagramCaption || post.title).slice(0, 500);
  const link = buildPublishUtmUrl(post.url || brand.website, brand, post, 'pinterest');

  let mediaSource: Record<string, unknown>;
  if (post.format === 'reel' || isVideoUrl(mediaUrls[0], post)) {
    let mediaId = (deps.pinterestMediaId || post.results?.pinterest?.error?.match(/\(([^)]+)\)/)?.[1] || '').trim();
    if (!mediaId) {
      const videoBytes = await downloadBuffer(mediaUrls[0], f);
      const regRes = await f(`${base}/media`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ media_type: 'video' }),
      });
      const regBody = await readJson(regRes);
      if (!regRes.ok || !regBody.media_id || !regBody.upload_url) throw apiError('Pinterest', regRes, regBody, secret);
      const form = new FormData();
      for (const [k, v] of Object.entries((regBody.upload_parameters as Record<string, unknown>) || {})) {
        form.append(k, String(v));
      }
      form.append('file', new Blob([videoBytes as unknown as BlobPart], { type: 'video/mp4' }), 'video.mp4');
      const upRes = await f(String(regBody.upload_url), { method: 'POST', body: form });
      if (!upRes.ok) throw new Error(`Pinterest video upload failed (HTTP ${upRes.status}).`);
      mediaId = String(regBody.media_id);
    }
    let ready = false;
    for (let i = 0; i < 20; i++) {
      const stRes = await f(`${base}/media/${encodeURIComponent(mediaId)}`, {
        headers: { Authorization: `Bearer ${secret.accessToken}` },
      });
      const stBody = await readJson(stRes);
      if (stBody.status === 'succeeded') {
        ready = true;
        break;
      }
      if (stBody.status === 'failed') throw new Error('Pinterest could not process the uploaded video.');
      await sleep(5000);
    }
    if (!ready) throw new PinVideoPendingError(mediaId);
    mediaSource = {
      source_type: 'video_id',
      media_id: mediaId,
      ...(post.coverUrl ? { cover_image_url: post.coverUrl } : {}),
    };
  } else if (mediaUrls.length >= 2) {
    mediaSource = {
      source_type: 'multiple_image_urls',
      items: mediaUrls.slice(0, 5).map((url) => ({ url, title })),
    };
  } else {
    mediaSource = { source_type: 'image_url', url: mediaUrls[0] };
  }

  const pinRes = await f(`${base}/pins`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      board_id: boardId,
      title,
      description,
      alt_text: (post.imageAltTexts?.[0] || title).slice(0, 500),
      ...(link ? { link } : {}),
      media_source: mediaSource,
    }),
  });
  const pinBody = await readJson(pinRes);
  if (!pinRes.ok || !pinBody.id) throw apiError('Pinterest', pinRes, pinBody, secret);
  return withResolvedUrl('pinterest', String(pinBody.id), post.format);
}

/** Refreshes a Google OAuth 2.0 access token when refresh credentials exist and expiry is missing/imminent. */
async function refreshGoogleOAuthToken(
  platformLabel: string,
  secret: SecretPayload,
  deps: PublisherDeps,
): Promise<string> {
  const f = deps.fetch ?? fetch;
  let accessToken = secret.accessToken;
  if (secret.refreshToken && secret.clientId && secret.clientSecret) {
    const parsedExpiry = secret.expiresAt ? Date.parse(secret.expiresAt) : NaN;
    const needsRefresh = !Number.isFinite(parsedExpiry) || parsedExpiry - Date.now() < 5 * 60_000;
    if (needsRefresh) {
      const tokRes = await f('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: secret.clientId,
          client_secret: secret.clientSecret,
          refresh_token: secret.refreshToken,
          grant_type: 'refresh_token',
        }).toString(),
      });
      const tokBody = await readJson(tokRes);
      if (!tokRes.ok || !tokBody.access_token) {
        throw apiError(platformLabel, tokRes, tokBody, secret);
      }
      accessToken = String(tokBody.access_token);
      const ttlSec = Number(tokBody.expires_in) || 3600;
      const nextExpiresAt = new Date(Date.now() + ttlSec * 1000).toISOString();
      await deps.onSecretRefresh?.({ accessToken, expiresAt: nextExpiresAt });
    }
  }
  return accessToken;
}

/** Publishes a YouTube Short via Data API v3 resumable upload. */
export async function publishToYouTube(
  post: SocialPost,
  secret: SecretPayload,
  deps: PublisherDeps = {},
): Promise<{ postId: string }> {
  const f = deps.fetch ?? fetch;
  const videoUrl = (post.mediaUrls ?? []).find((u) => isVideoUrl(u, post)) || post.mediaUrls?.[0];
  if (!videoUrl) throw new Error('YouTube Short requires an uploaded video URL in mediaUrls.');

  const accessToken = await refreshGoogleOAuthToken('YouTube', secret, deps);

  const videoBytes = await downloadBuffer(videoUrl, f);
  const title = (post.youtubeTitle || post.title).slice(0, 100);
  const description = (post.youtubeText || post.instagramCaption || post.title).slice(0, 4500);
  const lang = (post.youtubeSpokenLanguage || 'en').trim();
  const metadata = {
    snippet: {
      title,
      description,
      categoryId: '27',
      defaultLanguage: lang,
      defaultAudioLanguage: lang,
    },
    status: {
      privacyStatus: 'public',
      selfDeclaredMadeForKids: false,
      embeddable: true,
      ...(post.youtubeSyntheticMedia !== undefined ? { containsSyntheticMedia: Boolean(post.youtubeSyntheticMedia) } : {}),
    },
  };

  const start = await f(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'video/mp4',
        'X-Upload-Content-Length': String(videoBytes.length),
      },
      body: JSON.stringify(metadata),
    },
  );
  if (!start.ok) throw apiError('YouTube', start, await readJson(start), secret);
  const uploadSession = start.headers.get('location');
  if (!uploadSession) throw new Error('YouTube did not return an upload session URL.');

  const put = await f(uploadSession, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'video/mp4' },
    body: videoBytes as unknown as BodyInit,
  });
  const body = await readJson(put);
  if (!put.ok || !body.id) throw apiError('YouTube', put, body, secret);
  return withResolvedUrl('youtube', String(body.id), post.format);
}

/**
 * Publishes a Local Post update to one or more Google Business Profile locations
 * (pass comma-separated `accounts/{acct}/locations/{loc}` paths or an `accounts/{acct}` parent ID).
 */
export async function publishToGoogleBusiness(
  brand: BrandProfile,
  post: SocialPost,
  secret: SecretPayload,
  deps: PublisherDeps = {},
): Promise<{ postId: string }> {
  const f = deps.fetch ?? fetch;
  const accessToken = await refreshGoogleOAuthToken('Google Business Profile', secret, deps);
  const authHeaders = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

  const rawTargets = secret.accountId
    .split(',')
    .map((s) => s.trim().replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
  if (rawTargets.length === 0) {
    throw new Error('Google Business Profile Account or Location ID is required.');
  }

  let locationPaths: string[] = [];
  for (const target of rawTargets) {
    if (target.includes('/locations/')) {
      locationPaths.push(target);
    } else {
      const bareId = target.replace(/^accounts\//, '');
      const acctPath = target.startsWith('accounts/') ? target : `accounts/${target}`;
      const listRes = await f(
        `https://mybusinessbusinessinformation.googleapis.com/v1/${acctPath}/locations?readMask=name,title&pageSize=20`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      const listBody = await readJson(listRes);
      if (listRes.status === 404) {
        // Fallback: inspect accessible GBP accounts to resolve a pasted Location ID or surface exact account IDs.
        const acctRes = await f('https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20', {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const acctBody = await readJson(acctRes);
        const accounts = acctRes.ok && Array.isArray(acctBody.accounts)
          ? (acctBody.accounts as { name?: string; accountName?: string }[])
          : [];
        let matchedLoc: string | undefined;
        for (const acct of accounts) {
          if (!acct.name) continue;
          const probeRes = await f(
            `https://mybusinessbusinessinformation.googleapis.com/v1/${acct.name}/locations?readMask=name,title&pageSize=50`,
            { headers: { Authorization: `Bearer ${accessToken}` } },
          );
          const probeBody = await readJson(probeRes);
          const probeLocs = probeRes.ok && Array.isArray(probeBody.locations)
            ? (probeBody.locations as { name?: string }[])
            : [];
          const hit = probeLocs.find((l) => l.name === `locations/${bareId}` || l.name?.endsWith(`/locations/${bareId}`));
          if (hit?.name) {
            matchedLoc = hit.name.startsWith('accounts/') ? hit.name : `${acct.name}/${hit.name}`;
            break;
          }
        }
        if (matchedLoc) {
          locationPaths.push(matchedLoc);
          continue;
        }
        const hint = accounts.length
          ? ` Accessible GBP accounts: ${accounts.map((a) => `${a.name}${a.accountName ? ` (${a.accountName})` : ''}`).join(', ')}.`
          : ' No GBP accounts were returned by mybusinessaccountmanagement/v1/accounts for this OAuth token.';
        throw new Error(`Google Business Profile 404 listing locations for "${acctPath}".${hint}`);
      }
      if (!listRes.ok) throw apiError('Google Business Profile', listRes, listBody, secret);
      const locs = Array.isArray(listBody.locations)
        ? (listBody.locations as { name?: string }[])
        : [];
      for (const loc of locs) {
        if (!loc.name) continue;
        locationPaths.push(loc.name.startsWith('accounts/') ? loc.name : `${acctPath}/${loc.name}`);
      }
    }
  }
  locationPaths = Array.from(new Set(locationPaths));
  if (locationPaths.length === 0) {
    throw new Error('No Google Business Profile locations found for this account.');
  }

  const summary = (post.googleBusinessText || post.facebookText || post.instagramCaption || post.title).slice(0, 1500);
  const rawCtaUrl = (post.url || brand.website || '').trim();
  const ctaUrl = rawCtaUrl && !/^https?:\/\//i.test(rawCtaUrl) ? `https://${rawCtaUrl}` : rawCtaUrl;
  const photoUrl = (post.mediaUrls ?? []).find((u) => !isVideoUrl(u, post));

  const createdIds: string[] = [];
  for (const locPath of locationPaths) {
    const payload: Record<string, unknown> = {
      languageCode: 'en',
      topicType: 'STANDARD',
      summary,
      ...(ctaUrl ? { callToAction: { actionType: 'LEARN_MORE', url: ctaUrl } } : {}),
      ...(photoUrl ? { media: [{ mediaFormat: 'PHOTO', sourceUrl: photoUrl }] } : {}),
    };
    const res = await f(`https://mybusiness.googleapis.com/v4/${locPath}/localPosts`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(payload),
    });
    const body = await readJson(res);
    if (!res.ok || !body.name) {
      const baseErr = apiError('Google Business Profile', res, body, secret);
      throw new Error(`${baseErr.message} (posting to ${locPath}/localPosts)`);
    }
    createdIds.push(String(body.name));
  }

  return { postId: createdIds.join(',') };
}

/** Publishes to Meta Threads Graph API v1.0 (text, image, carousel, or video). */
export async function publishToThreads(
  post: SocialPost,
  secret: SecretPayload,
  deps: PublisherDeps = {},
): Promise<{ postId: string; postUrl?: string }> {
  const f = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const userId = encodeURIComponent(secret.accountId);
  const text = (post.threadsText || post.linkedinText || post.instagramCaption || post.title).slice(0, 500);
  const primary = post.mediaUrls?.[0];
  const isVid = primary ? isVideoUrl(primary, post) : false;
  const mediaType = primary ? (isVid ? 'VIDEO' : 'IMAGE') : 'TEXT';

  const params = new URLSearchParams({
    media_type: mediaType,
    text,
    ...(primary ? (isVid ? { video_url: primary } : { image_url: primary }) : {}),
    access_token: secret.accessToken,
  });
  const createRes = await f(`https://graph.threads.net/v1.0/${userId}/threads`, { method: 'POST', body: params });
  const createBody = await readJson(createRes);
  if (!createRes.ok || !createBody.id) throw apiError('Threads', createRes, createBody, secret);

  const containerId = String(createBody.id);
  if (mediaType !== 'TEXT') {
    // Meta Threads docs: wait ~30 seconds and poll container status until FINISHED before threads_publish.
    await sleep(30_000);
    let finished = false;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const stRes = await f(
        `https://graph.threads.net/v1.0/${encodeURIComponent(containerId)}?fields=status,error_message&access_token=${encodeURIComponent(secret.accessToken)}`,
      );
      const stBody = await readJson(stRes);
      if (!stRes.ok || stBody.status === 'FINISHED' || (!stBody.status && stRes.ok)) {
        finished = true;
        break;
      }
      if (stBody.status === 'ERROR' || stBody.status === 'EXPIRED') {
        throw new Error(`Threads container ${String(stBody.status)}: ${String(stBody.error_message || 'media processing failed')}`);
      }
      await sleep(5_000);
    }
    if (!finished) {
      throw new Error('Threads media container is still processing. Retry Publish Now shortly.');
    }
  }

  const pubRes = await f(`https://graph.threads.net/v1.0/${userId}/threads_publish`, {
    method: 'POST',
    body: new URLSearchParams({ creation_id: containerId, access_token: secret.accessToken }),
  });
  const pubBody = await readJson(pubRes);
  if (!pubRes.ok || !pubBody.id) throw apiError('Threads', pubRes, pubBody, secret);
  return withResolvedUrl('threads', String(pubBody.id), post.format);
}

/** Cuts Bluesky text safely on whole Unicode code points without splitting an https:// link in half. */
export function truncateBlueskyText(raw: string, maxGraphemes = 300): string {
  const chars = Array.from(String(raw || ''));
  if (chars.length <= maxGraphemes) return chars.join('');
  const rough = chars.slice(0, maxGraphemes).join('');
  // Check if a URL in `raw` crosses the cut boundary; if so, trim before that URL starts.
  const urlRe = /https?:\/\/[^\s<>()]+/g;
  let m: RegExpExecArray | null;
  while ((m = urlRe.exec(raw)) !== null) {
    const startCharLen = Array.from(raw.slice(0, m.index)).length;
    const endCharLen = startCharLen + Array.from(m[0]).length;
    if (startCharLen < maxGraphemes && endCharLen > maxGraphemes) {
      return raw.slice(0, m.index).trimEnd();
    }
  }
  return rough.trimEnd();
}

/** Builds UTF-8 byte-offset link facets for AT Protocol (`app.bsky.richtext.facet#link`). */
function extractBlueskyLinkFacets(text: string): Array<{
  index: { byteStart: number; byteEnd: number };
  features: Array<{ $type: string; uri: string }>;
}> {
  const facets: Array<{ index: { byteStart: number; byteEnd: number }; features: Array<{ $type: string; uri: string }> }> = [];
  const urlRe = /https?:\/\/[^\s<>()]+/g;
  let match: RegExpExecArray | null;
  while ((match = urlRe.exec(text)) !== null) {
    const uri = match[0].replace(/[.,!?;:]+$/, '');
    const byteStart = Buffer.byteLength(text.slice(0, match.index), 'utf8');
    const byteEnd = byteStart + Buffer.byteLength(uri, 'utf8');
    facets.push({
      index: { byteStart, byteEnd },
      features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
    });
  }
  return facets;
}

/** Publishes natively to Bluesky via AT Protocol (`com.atproto.server.createSession` + `createRecord`, zero app review). */
export async function publishToBluesky(
  post: SocialPost,
  secret: SecretPayload,
  deps: PublisherDeps = {},
): Promise<{ postId: string; postUrl?: string; firstCommentWarning?: string }> {
  const f = deps.fetch ?? fetch;
  const sessionRes = await f('https://bsky.social/xrpc/com.atproto.server.createSession', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: secret.accountId, password: secret.accessToken }),
  });
  const sessionBody = await readJson(sessionRes);
  const accessJwt = typeof sessionBody.accessJwt === 'string' ? sessionBody.accessJwt : '';
  const did = typeof sessionBody.did === 'string' ? sessionBody.did : '';
  if (!sessionRes.ok || !accessJwt || !did) throw apiError('Bluesky', sessionRes, sessionBody, secret);

  const text = truncateBlueskyText(post.blueskyText || post.linkedinText || post.instagramCaption || post.title, 300);
  const facets = extractBlueskyLinkFacets(text);
  const imageUrls = (post.mediaUrls ?? []).filter((u) => !isVideoUrl(u, post)).slice(0, 4);

  let embed: Record<string, unknown> | undefined;
  const droppedWarnings: string[] = [];
  if (imageUrls.length > 0) {
    const uploadedImages: Array<{ alt: string; image: unknown }> = [];
    for (let i = 0; i < imageUrls.length; i += 1) {
      const { bytes, contentType } = await downloadBufferWithMeta(imageUrls[i], f);
      if (bytes.byteLength > 1_000_000) {
        droppedWarnings.push(`Bluesky skipped image #${i + 1} (${Math.round(bytes.byteLength / 1024)} KB > 1 MB limit).`);
        continue;
      }
      const blobRes = await f('https://bsky.social/xrpc/com.atproto.repo.uploadBlob', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessJwt}`, 'Content-Type': contentType },
        body: bytes as unknown as BodyInit,
      });
      const blobBody = await readJson(blobRes);
      if (blobRes.ok && blobBody.blob) {
        uploadedImages.push({
          alt: truncateBlueskyText(post.imageAltTexts?.[i] || post.title, 300),
          image: blobBody.blob,
        });
      } else {
        droppedWarnings.push(`Bluesky image #${i + 1} upload rejected (${blobRes.status}).`);
      }
    }
    if (uploadedImages.length > 0) {
      embed = { $type: 'app.bsky.embed.images', images: uploadedImages };
    }
  } else if (post.url) {
    embed = {
      $type: 'app.bsky.embed.external',
      external: { uri: post.url, title: truncateBlueskyText(post.title, 120), description: truncateBlueskyText(text, 200) },
    };
  }

  const recordRes = await f('https://bsky.social/xrpc/com.atproto.repo.createRecord', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo: did,
      collection: 'app.bsky.feed.post',
      record: {
        $type: 'app.bsky.feed.post',
        text,
        ...(facets.length > 0 ? { facets } : {}),
        ...(embed ? { embed } : {}),
        createdAt: new Date().toISOString(),
      },
    }),
  });
  const recordBody = await readJson(recordRes);
  if (!recordRes.ok || typeof recordBody.uri !== 'string') throw apiError('Bluesky', recordRes, recordBody, secret);
  const resOut = withResolvedUrl('bluesky', recordBody.uri, post.format);
  return {
    ...resOut,
    ...(droppedWarnings.length > 0 ? { firstCommentWarning: droppedWarnings.join(' ') } : {}),
  };
}

/** Creates a live multi-platform PublishAdapter wired to Meta, LinkedIn, Pinterest, YouTube, GBP, Threads & Bluesky. */
export function createLivePublishAdapter(deps: PublisherDeps = {}): PublishAdapter {
  return {
    async publish(
      brand: BrandProfile,
      post: SocialPost,
      platform: SocialPlatform,
      secret: SecretPayload,
      onSecretRefresh?: (patch: Partial<SecretPayload>) => Promise<void>,
    ) {
      const resolvedPost = await resolvePostMedia(post, deps);
      const callDeps: PublisherDeps = { ...deps, onSecretRefresh };
      switch (platform) {
        case 'instagram':
          return publishToInstagram(resolvedPost, secret, callDeps);
        case 'facebook':
          return publishToFacebook(resolvedPost, secret, callDeps);
        case 'linkedin':
          return publishToLinkedIn(resolvedPost, secret, callDeps);
        case 'pinterest':
          return publishToPinterest(brand, resolvedPost, secret, callDeps);
        case 'youtube':
          return publishToYouTube(resolvedPost, secret, callDeps);
        case 'google_business':
          return publishToGoogleBusiness(brand, resolvedPost, secret, callDeps);
        case 'threads':
          return publishToThreads(resolvedPost, secret, callDeps);
        case 'bluesky':
          return publishToBluesky(resolvedPost, secret, callDeps);
      }
    },
  };
}

export const livePublishAdapter = createLivePublishAdapter();
