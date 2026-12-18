import {
  ARTICLE_SYNDICATION_META,
  buildArticleSyndicationKit,
  extractMarkdownImages,
  parseArticleMarkdownBlocks,
  toSlug,
  type ArticleSyndicationTarget,
  type BrandArticle,
  type BrandProfile,
  type SyndicationTargetSummary,
} from '@brand-studio/shared';
import { resolveGoogleWorkspaceAccessToken, type GoogleWorkspaceSecret } from './googleWorkspace';
import type { FetchLike } from './livePublisher';

export interface SyndicationTargetSecret {
  target: ArticleSyndicationTarget;
  enabled: boolean;
  autoPostOnPublish?: boolean;
  /** Fix 52: true = this brand's own account; false = the shared account; unset = own if it has keys (saved before 52). */
  useOwnAccount?: boolean;
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  publicationId?: string;
  siteUrl?: string;
  blogId?: string;
  username?: string;
  appPassword?: string;
  accountLabel?: string;
  updatedAt: string;
}

export type BrandSyndicationSecretsMap = Partial<Record<ArticleSyndicationTarget, SyndicationTargetSecret>>;

export interface SyndicationExecutionResult {
  target: ArticleSyndicationTarget;
  ok: boolean;
  url?: string;
  externalId?: string;
  mediaCache?: Record<string, { id: number; url: string }>;
  secretPatch?: Partial<SyndicationTargetSecret>;
  skipped?: boolean;
  message: string;
}

function maskSecretValue(text: string, secret?: Partial<SyndicationTargetSecret>): string {
  let out = String(text || '');
  for (const val of [secret?.apiKey, secret?.accessToken, secret?.refreshToken, secret?.appPassword, secret?.clientSecret]) {
    if (val && val.length > 4) {
      out = out.split(val).join('***');
    }
  }
  return out;
}

async function readJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const raw = await res.text();
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return { message: raw.slice(0, 240) };
  }
}

export function maskSyndicationSummary(
  target: ArticleSyndicationTarget,
  secret: SyndicationTargetSecret,
): SyndicationTargetSummary {
  const meta = ARTICLE_SYNDICATION_META[target];
  const rawToken = secret.apiKey || secret.accessToken || secret.appPassword || secret.refreshToken || '';
  const detailLabel =
    secret.accountLabel ||
    secret.siteUrl ||
    secret.blogId ||
    secret.publicationId ||
    (rawToken ? `${meta.label} connected` : undefined);
  return {
    target,
    configured: Boolean(secret.enabled && (rawToken || secret.blogId || secret.siteUrl)),
    mode: meta.supportsApi ? 'api' : 'browser_import',
    autoPostOnPublish: Boolean(secret.autoPostOnPublish),
    ...(secret.accountLabel ? { accountLabel: secret.accountLabel } : {}),
    ...(rawToken ? { lastFour: rawToken.slice(-4) } : {}),
    ...(detailLabel ? { detailLabel } : {}),
    updatedAt: secret.updatedAt,
  };
}

function cleanHashnodeTags(tags: string[]): Array<{ name: string; slug: string }> {
  return tags
    .map((name) => {
      const cleanName = name.replace(/[^\w\s-]/g, '').trim().slice(0, 40);
      const slug = toSlug(cleanName);
      return cleanName && slug ? { name: cleanName, slug } : null;
    })
    .filter((item): item is { name: string; slug: string } => Boolean(item))
    .slice(0, 5);
}

export type SyndicationOAuthTarget = 'blogger' | 'wordpress' | 'tumblr';

export const SYNDICATION_OAUTH_REDIRECT = 'https://fv-brand-studio.web.app/api/articleOAuth';

const OAUTH_TOKEN_URLS: Record<SyndicationOAuthTarget, string> = {
  blogger: 'https://oauth2.googleapis.com/token',
  wordpress: 'https://public-api.wordpress.com/oauth2/token',
  tumblr: 'https://api.tumblr.com/v2/oauth2/token',
};

/** Builds the provider consent screen URL for Blogger, WordPress.com, or Tumblr OAuth2. */
export function buildSyndicationOAuthUrl(
  target: SyndicationOAuthTarget,
  clientId: string,
  state: string,
  redirectUri: string = SYNDICATION_OAUTH_REDIRECT,
): string {
  const cleanId = clientId.trim();
  if (!cleanId) {
    throw new Error(`${ARTICLE_SYNDICATION_META[target].label} OAuth Client ID is required first.`);
  }
  const params = new URLSearchParams({
    client_id: cleanId,
    redirect_uri: redirectUri,
    response_type: 'code',
    state,
  });
  if (target === 'blogger') {
    params.set('scope', 'https://www.googleapis.com/auth/blogger');
    params.set('access_type', 'offline');
    params.set('prompt', 'consent');
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }
  if (target === 'wordpress') {
    return `https://public-api.wordpress.com/oauth2/authorize?${params.toString()}`;
  }
  params.set('scope', 'basic write offline_access');
  return `https://www.tumblr.com/oauth2/authorize?${params.toString()}`;
}

/** Exchanges an OAuth2 authorization code from `articleOAuth` into reusable tokens + blog metadata. */
export async function exchangeSyndicationOAuthCode(
  target: SyndicationOAuthTarget,
  appCreds: { clientId: string; clientSecret: string },
  code: string,
  redirectUri: string = SYNDICATION_OAUTH_REDIRECT,
  f: FetchLike = fetch,
): Promise<Partial<SyndicationTargetSecret>> {
  const clientId = appCreds.clientId.trim();
  const clientSecret = appCreds.clientSecret.trim();
  if (!clientId || !clientSecret || !code.trim()) {
    throw new Error('OAuth clientId, clientSecret, and authorization code are required.');
  }
  const tokenRes = await f(OAUTH_TOKEN_URLS[target], {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code: code.trim(),
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }).toString(),
  });
  const tokenBody = await readJsonSafe(tokenRes);
  const accessToken = typeof tokenBody.access_token === 'string' ? tokenBody.access_token.trim() : '';
  const refreshToken = typeof tokenBody.refresh_token === 'string' ? tokenBody.refresh_token.trim() : '';
  if (!tokenRes.ok || !accessToken) {
    const errText = String(tokenBody.error_description || tokenBody.error || tokenRes.statusText);
    throw new Error(`${ARTICLE_SYNDICATION_META[target].label} OAuth ${tokenRes.status}: ${errText}`);
  }

  if (target === 'wordpress') {
    const blogId = tokenBody.blog_id ? String(tokenBody.blog_id) : '';
    const blogUrl = typeof tokenBody.blog_url === 'string' ? tokenBody.blog_url.trim() : '';
    if (!blogId) {
      throw new Error('WordPress.com returned no blog_id. Re-run OAuth Connect and select a blog.');
    }
    return {
      accessToken,
      ...(refreshToken ? { refreshToken } : {}),
      blogId,
      ...(blogUrl ? { siteUrl: blogUrl, accountLabel: blogUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '') } : {}),
    };
  }

  if (!refreshToken) {
    throw new Error(
      `${ARTICLE_SYNDICATION_META[target].label} returned no refresh_token. Reconnect or revoke prior app access first.`,
    );
  }

  const authHeaders = { Authorization: `Bearer ${accessToken}` };
  if (target === 'blogger') {
    const blogsRes = await f('https://www.googleapis.com/blogger/v3/users/self/blogs', { headers: authHeaders });
    const blogsBody = await readJsonSafe(blogsRes);
    const items = Array.isArray(blogsBody.items)
      ? (blogsBody.items as { id?: string; url?: string; name?: string }[])
      : [];
    const primary = items[0];
    if (!blogsRes.ok || !primary?.id) {
      throw new Error('No Blogger blog found for this Google account. Create a blog at blogger.com first.');
    }
    const cleanUrl = (primary.url || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return {
      accessToken,
      refreshToken,
      blogId: String(primary.id),
      ...(primary.url ? { siteUrl: primary.url } : {}),
      accountLabel: cleanUrl || primary.name || String(primary.id),
    };
  }

  const infoRes = await f('https://api.tumblr.com/v2/user/info', { headers: authHeaders });
  const infoBody = await readJsonSafe(infoRes);
  const blogs = ((infoBody.response as { user?: { blogs?: { name?: string; primary?: boolean; url?: string }[] } } | undefined)
    ?.user?.blogs ?? []);
  const blog = blogs.find((b) => b.primary) || blogs[0];
  if (!infoRes.ok || !blog?.name) {
    throw new Error('No Tumblr blog found for this account.');
  }
  return {
    accessToken,
    refreshToken,
    blogId: blog.name,
    siteUrl: blog.url || `https://www.tumblr.com/${blog.name}`,
    accountLabel: blog.name,
  };
}

/** Shown when Hashnode redirects an API call to a web page: its API is a Pro feature since June 2026. */
export const HASHNODE_PRO_REQUIRED_MESSAGE =
  "Hashnode sent the API call to its upgrade page: posting by API now needs Hashnode Pro on this publication. Post this copy by hand from the PC, or turn off auto-post for Hashnode in Settings.";

/** True when an error is the Hashnode Pro-required message. */
export function isHashnodeProRequiredError(message?: string): boolean {
  return (message || '').includes(HASHNODE_PRO_REQUIRED_MESSAGE.slice(0, 60));
}

/** True when fetch followed a redirect off Hashnode's GraphQL host (its paywall answer to free publications). */
function isHashnodeRedirectAway(res: Response): boolean {
  if (!res.redirected) return false;
  try {
    return new URL(res.url).hostname !== 'gql.hashnode.com';
  } catch {
    return true;
  }
}

/** Exchanges a stored OAuth2 `refreshToken` for a fresh Bearer token (persisting rotated refresh tokens cleanly). */
async function refreshSyndicationOAuthToken(
  target: 'blogger' | 'tumblr',
  secret: SyndicationTargetSecret,
  f: FetchLike,
  onTargetRefresh?: (patch: Partial<SyndicationTargetSecret>) => Promise<void>,
): Promise<string> {
  const refreshToken = (secret.refreshToken || '').trim();
  const clientId = (secret.clientId || '').trim();
  const clientSecret = (secret.clientSecret || '').trim();
  if (!refreshToken || !clientId || !clientSecret) return '';

  const res = await f(OAUTH_TOKEN_URLS[target], {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }).toString(),
  });
  const body = await readJsonSafe(res);
  const nextAccess = typeof body.access_token === 'string' ? body.access_token.trim() : '';
  const nextRefresh = typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';
  if (!res.ok || !nextAccess) {
    const errMsg = String(body.error_description || body.error || res.statusText);
    throw new Error(maskSecretValue(`${ARTICLE_SYNDICATION_META[target].label} OAuth refresh ${res.status}: ${errMsg}`, secret));
  }
  if (nextRefresh && nextRefresh !== refreshToken && onTargetRefresh) {
    await onTargetRefresh({ refreshToken: nextRefresh, accessToken: nextAccess, updatedAt: new Date().toISOString() });
  }
  return nextAccess;
}

/** Converts clean article Markdown blocks into Telegra.ph Node[] DOM elements. */
function buildTelegraphNodes(
  article: Pick<BrandArticle, 'title' | 'markdown' | 'coverImageUrl'>,
  brandName: string,
  trackedUrl: string,
): unknown[] {
  const nodes: unknown[] = [];
  if (article.coverImageUrl?.startsWith('https://')) {
    nodes.push({ tag: 'figure', children: [{ tag: 'img', attrs: { src: article.coverImageUrl } }] });
  }
  for (const block of parseArticleMarkdownBlocks(article.markdown)) {
    if (block.type === 'h1' || block.type === 'h2') {
      nodes.push({ tag: 'h3', children: [block.text] });
    } else if (block.type === 'h3') {
      nodes.push({ tag: 'h4', children: [block.text] });
    } else if (block.type === 'ul') {
      nodes.push({ tag: 'ul', children: block.items.map((item) => ({ tag: 'li', children: [item] })) });
    } else if (block.type === 'image' && block.url.startsWith('https://')) {
      nodes.push({ tag: 'figure', children: [{ tag: 'img', attrs: { src: block.url } }] });
    } else if (block.type === 'p') {
      nodes.push({ tag: 'p', children: [block.text] });
    }
  }
  nodes.push({ tag: 'hr' });
  nodes.push({
    tag: 'p',
    children: [
      `Originally published on ${brandName}: `,
      { tag: 'a', attrs: { href: trackedUrl }, children: [article.title] },
    ],
  });
  return nodes;
}

/** Uploads an HTTPS image into WordPress Media Library when updating/publishing self-hosted WP posts. */
async function sideloadWordPressMedia(
  wpBase: string,
  basicAuth: string,
  imageUrl: string,
  alt: string,
  f: FetchLike,
): Promise<{ id: number; url: string } | null> {
  try {
    const imgRes = await f(imageUrl);
    if (!imgRes.ok) return null;
    const ct = imgRes.headers.get('content-type') || 'image/jpeg';
    const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
    const bytes = Buffer.from(await imgRes.arrayBuffer());
    const form = new FormData();
    form.append('file', new Blob([bytes as unknown as BlobPart], { type: ct }), `article-img.${ext}`);
    if (alt) form.append('alt_text', alt);
    const upRes = await f(`${wpBase}/wp-json/wp/v2/media`, {
      method: 'POST',
      headers: { Authorization: `Basic ${basicAuth}` },
      body: form,
    });
    const body = await readJsonSafe(upRes);
    if (!upRes.ok || typeof body.id !== 'number' || typeof body.source_url !== 'string') return null;
    return { id: body.id, url: body.source_url };
  } catch {
    return null;
  }
}

/** Publishes or updates (in place when `externalId` exists) an article across open-API PR backlink platforms. */
export async function syndicateArticleToTarget(
  brand: BrandProfile,
  article: BrandArticle,
  target: ArticleSyndicationTarget,
  secret: SyndicationTargetSecret | undefined,
  options?: {
    googleWorkspaceSecret?: GoogleWorkspaceSecret | null;
    githubToken?: string;
    onGoogleRefresh?: (patch: Partial<GoogleWorkspaceSecret>) => Promise<void>;
    onTargetRefresh?: (patch: Partial<SyndicationTargetSecret>) => Promise<void>;
    fetchImpl?: FetchLike;
  },
): Promise<SyndicationExecutionResult> {
  const f = options?.fetchImpl ?? fetch;
  const kit = buildArticleSyndicationKit(article, brand, target);
  const existingMeta = article.syndicationMeta?.[target];
  const existingId = existingMeta?.externalId;

  if (!ARTICLE_SYNDICATION_META[target]?.supportsApi) {
    return {
      target,
      ok: false,
      message: `${ARTICLE_SYNDICATION_META[target]?.label || target} has no open write API.`,
    };
  }

  if (target === 'hashnode') {
    const token = (secret?.apiKey || secret?.accessToken || '').trim();
    const publicationId = (secret?.publicationId || secret?.blogId || '').trim();
    if (!token || !publicationId) {
      throw new Error('Hashnode Personal Access Token and Publication ID are required in Settings.');
    }
    const isUpdate = Boolean(existingId);
    const query = isUpdate
      ? `mutation UpdatePost($input: UpdatePostInput!) {
          updatePost(input: $input) {
            post { id title slug url canonicalUrl }
          }
        }`
      : `mutation PublishPost($input: PublishPostInput!) {
          publishPost(input: $input) {
            post { id title slug url canonicalUrl }
          }
        }`;
    const variables = isUpdate
      ? {
          input: {
            id: existingId,
            title: article.title,
            subtitle: kit.summary,
            contentMarkdown: kit.fullMarkdown,
            originalArticleURL: kit.canonicalUrl,
            ...(article.coverImageUrl ? { coverImageOptions: { coverImageURL: article.coverImageUrl } } : {}),
            tags: cleanHashnodeTags(kit.tags),
          },
        }
      : {
          input: {
            publicationId,
            title: article.title,
            subtitle: kit.summary,
            contentMarkdown: kit.fullMarkdown,
            originalArticleURL: kit.canonicalUrl,
            ...(article.coverImageUrl ? { coverImageOptions: { coverImageURL: article.coverImageUrl } } : {}),
            tags: cleanHashnodeTags(kit.tags),
          },
        };
    const res = await f('https://gql.hashnode.com', {
      method: 'POST',
      headers: {
        Authorization: token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
    });
    const rawBody = await res.text();
    let body: Record<string, unknown>;
    try {
      body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
    } catch {
      // Fix 45: Hashnode (or its firewall) answered with a web page, not JSON. Log it; show a short message.
      console.warn(`Hashnode returned a non-JSON reply (HTTP ${res.status}): ${rawBody.slice(0, 200)}`);
      if (isHashnodeRedirectAway(res)) {
        // Owner 2026-12-19: since June 2026 Hashnode sends free publications' API calls to its Pro upgrade page.
        throw new Error(HASHNODE_PRO_REQUIRED_MESSAGE);
      }
      throw new Error(`Hashnode refused the request (HTTP ${res.status}). Try again later, or post it from the PC.`);
    }
    const gqlErrors = Array.isArray(body.errors)
      ? (body.errors as Array<{ message?: string }>).map((e) => e.message).filter(Boolean).join('; ')
      : '';
    const dataObj = body.data as
      | { publishPost?: { post?: { id?: string; url?: string } }; updatePost?: { post?: { id?: string; url?: string } } }
      | undefined;
    const post = isUpdate ? dataObj?.updatePost?.post : dataObj?.publishPost?.post;
    if (!res.ok || gqlErrors || !post?.url) {
      throw new Error(maskSecretValue(`Hashnode API error: ${gqlErrors || String(body.message || res.statusText)}`, secret));
    }
    return {
      target,
      ok: true,
      url: post.url,
      externalId: post.id || existingId,
      message: `${isUpdate ? 'Updated copy on' : 'Cross-posted to'} Hashnode (${post.url}).`,
    };
  }

  if (target === 'devto') {
    const apiKey = (secret?.apiKey || '').trim();
    if (!apiKey) {
      throw new Error('Dev.to API key is required in Settings.');
    }
    const devtoTags = kit.tags
      .map((t) => toSlug(t).replace(/-/g, '').slice(0, 20))
      .filter(Boolean)
      .slice(0, 4);
    const isUpdate = Boolean(existingId);
    const endpoint = isUpdate ? `https://dev.to/api/articles/${encodeURIComponent(existingId!)}` : 'https://dev.to/api/articles';
    const res = await f(endpoint, {
      method: isUpdate ? 'PUT' : 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        'User-Agent': 'BrandStudio/1.0',
      },
      body: JSON.stringify({
        article: {
          title: article.title,
          published: true,
          body_markdown: kit.fullMarkdown,
          canonical_url: kit.canonicalUrl,
          description: kit.summary,
          tags: devtoTags,
          ...(article.coverImageUrl ? { main_image: article.coverImageUrl } : {}),
        },
      }),
    });
    const body = await readJsonSafe(res);
    if (!res.ok || typeof body.url !== 'string') {
      throw new Error(maskSecretValue(`Dev.to API ${res.status}: ${String(body.error || body.message || res.statusText)}`, secret));
    }
    return {
      target,
      ok: true,
      url: body.url,
      externalId: body.id ? String(body.id) : existingId,
      message: `${isUpdate ? 'Updated copy on' : 'Cross-posted to'} Dev.to (${body.url}).`,
    };
  }

  if (target === 'wordpress') {
    const token = (secret?.accessToken || secret?.apiKey || '').trim();
    const numericId = (secret?.blogId || '').trim();
    const siteRaw = (secret?.siteUrl || numericId).trim();
    if (!siteRaw) {
      throw new Error('WordPress site domain/URL is required in Settings.');
    }
    const cleanSite = siteRaw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const wpComSite = /^\d+$/.test(numericId) ? numericId : cleanSite;
    const isWpCom = /^\d+$/.test(wpComSite) || cleanSite.endsWith('.wordpress.com') || !cleanSite.includes('.');
    if (isWpCom && token) {
      const endpoint = existingId
        ? `https://public-api.wordpress.com/rest/v1.1/sites/${encodeURIComponent(wpComSite)}/posts/${encodeURIComponent(existingId)}`
        : `https://public-api.wordpress.com/rest/v1.1/sites/${encodeURIComponent(wpComSite)}/posts/new`;
      const res = await f(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: article.title,
          content: kit.excerptHtml,
          status: 'publish',
          tags: kit.tags.join(','),
        }),
      });
      const body = await readJsonSafe(res);
      const url = typeof body.URL === 'string' ? body.URL : typeof body.short_URL === 'string' ? body.short_URL : '';
      if (!res.ok || !url) {
        throw new Error(maskSecretValue(`WordPress.com API ${res.status}: ${String(body.message || body.error || res.statusText)}`, secret));
      }
      return {
        target,
        ok: true,
        url,
        externalId: body.ID ? String(body.ID) : existingId,
        message: `${existingId ? 'Updated' : 'Cross-posted teaser + backlink to'} WordPress.com (${url}).`,
      };
    }

    const username = (secret?.username || '').trim();
    const appPassword = (secret?.appPassword || token).trim();
    if (!username || !appPassword) {
      throw new Error('Self-hosted WordPress requires Username + Application Password (or WordPress.com OAuth token).');
    }
    const wpBase = siteRaw.startsWith('https://') ? siteRaw.replace(/\/+$/, '') : `https://${cleanSite}`;
    const basic = Buffer.from(`${username}:${appPassword}`).toString('base64');

    const mediaCache: Record<string, { id: number; url: string }> = { ...(existingMeta?.media ?? {}) };
    let contentHtml = kit.excerptHtml;
    const imgUrls = [
      ...(article.coverImageUrl?.startsWith('https://') ? [article.coverImageUrl] : []),
      ...extractMarkdownImages(article.markdown)
        .map((m) => m.url)
        .filter((u) => u.startsWith('https://')),
    ];
    let featuredMediaId: number | undefined;
    for (const imgUrl of Array.from(new Set(imgUrls))) {
      if (!mediaCache[imgUrl]) {
        const uploaded = await sideloadWordPressMedia(wpBase, basic, imgUrl, article.title, f);
        if (uploaded) mediaCache[imgUrl] = uploaded;
      }
      const mapped = mediaCache[imgUrl];
      if (mapped) {
        if (!featuredMediaId && imgUrl === article.coverImageUrl) featuredMediaId = mapped.id;
        contentHtml = contentHtml.split(imgUrl).join(mapped.url);
      }
    }

    const endpoint = existingId ? `${wpBase}/wp-json/wp/v2/posts/${encodeURIComponent(existingId)}` : `${wpBase}/wp-json/wp/v2/posts`;
    const res = await f(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: article.title,
        content: contentHtml,
        excerpt: kit.summary,
        ...(featuredMediaId ? { featured_media: featuredMediaId } : {}),
        status: 'publish',
      }),
    });
    const body = await readJsonSafe(res);
    const url = typeof body.link === 'string' ? body.link : '';
    if (!res.ok || !url) {
      throw new Error(maskSecretValue(`WordPress REST ${res.status}: ${String(body.message || body.code || res.statusText)}`, secret));
    }
    return {
      target,
      ok: true,
      url,
      externalId: body.id ? String(body.id) : existingId,
      ...(Object.keys(mediaCache).length > 0 ? { mediaCache } : {}),
      message: `${existingId ? 'Updated' : 'Cross-posted teaser + backlink to'} WordPress (${url}).`,
    };
  }

  if (target === 'blogger') {
    const blogId = (secret?.blogId || '').trim();
    if (!blogId) {
      throw new Error('Blogger Blog ID is required in Settings.');
    }
    let googleToken = (secret?.refreshToken && secret?.clientId && secret?.clientSecret
      ? await refreshSyndicationOAuthToken('blogger', secret, f, options?.onTargetRefresh)
      : (secret?.accessToken || secret?.apiKey || '')).trim();
    if (!googleToken && options?.googleWorkspaceSecret) {
      googleToken = await resolveGoogleWorkspaceAccessToken(options.googleWorkspaceSecret, {
        fetch: f,
        onSecretRefresh: options.onGoogleRefresh,
      });
    }
    if (!googleToken) {
      throw new Error('Blogger requires a Google OAuth token (or connected Google Workspace token).');
    }
    const isUpdate = Boolean(existingId);
    const endpoint = isUpdate
      ? `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/${encodeURIComponent(existingId!)}`
      : `https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/`;
    const res = await f(endpoint, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${googleToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        kind: 'blogger#post',
        blog: { id: blogId },
        title: article.title,
        content: kit.excerptHtml,
        labels: kit.tags,
      }),
    });
    const body = await readJsonSafe(res);
    const url = typeof body.url === 'string' ? body.url : '';
    if (!res.ok || !url) {
      const msg = (body.error as { message?: string } | undefined)?.message || String(body.message || res.statusText);
      throw new Error(maskSecretValue(`Blogger API ${res.status}: ${msg}`, secret));
    }
    return {
      target,
      ok: true,
      url,
      externalId: body.id ? String(body.id) : existingId,
      message: `${isUpdate ? 'Updated copy on' : 'Cross-posted teaser + backlink to'} Blogger (${url}).`,
    };
  }

  if (target === 'tumblr') {
    const blogId = (secret?.blogId || secret?.siteUrl || '')
      .trim()
      .replace(/^https?:\/\/(www\.)?tumblr\.com\//i, '')
      .replace(/\/+$/, '');
    const token = (secret?.refreshToken && secret?.clientId && secret?.clientSecret
      ? await refreshSyndicationOAuthToken('tumblr', secret, f, options?.onTargetRefresh)
      : (secret?.accessToken || secret?.apiKey || '')).trim();
    if (!blogId || !token) {
      throw new Error('Tumblr blog identifier and OAuth2 access token are required in Settings.');
    }
    const isUpdate = Boolean(existingId);
    const endpoint = isUpdate
      ? `https://api.tumblr.com/v2/blog/${encodeURIComponent(blogId)}/posts/${encodeURIComponent(existingId!)}`
      : `https://api.tumblr.com/v2/blog/${encodeURIComponent(blogId)}/posts`;
    const res = await f(endpoint, {
      method: isUpdate ? 'PUT' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        content: [
          ...(article.coverImageUrl?.startsWith('https://')
            ? [{ type: 'image', media: [{ url: article.coverImageUrl }] }]
            : []),
          { type: 'text', subtype: 'heading1', text: article.title },
          { type: 'text', text: `${kit.summary}\n\nRead the full guide on ${brand.name}:` },
          { type: 'link', url: kit.trackedUrl, title: article.title, description: kit.summary },
        ],
        state: 'published',
        source_url: kit.canonicalUrl,
        tags: kit.tags.join(','),
      }),
    });
    const body = await readJsonSafe(res);
    const responseData = body.response as { id_string?: string; id?: string | number } | undefined;
    const postId = responseData?.id_string || (responseData?.id ? String(responseData.id) : existingId || '');
    if (!res.ok || !postId) {
      throw new Error(maskSecretValue(`Tumblr API ${res.status}: ${String(body.meta ? JSON.stringify(body.meta) : res.statusText)}`, secret));
    }
    const cleanHost = blogId.includes('.') ? blogId.split('.')[0] : blogId;
    const url = `https://www.tumblr.com/${cleanHost}/${postId}`;
    return {
      target,
      ok: true,
      url,
      externalId: postId,
      message: `${isUpdate ? 'Updated copy on' : 'Cross-posted teaser + backlink to'} Tumblr (${url}).`,
    };
  }

  if (target === 'telegraph') {
    let accessToken = (secret?.accessToken || secret?.apiKey || '').trim();
    let secretPatch: Partial<SyndicationTargetSecret> | undefined;
    if (!accessToken) {
      const acctRes = await f('https://api.telegra.ph/createAccount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          short_name: (brand.slug || brand.name).slice(0, 32),
          author_name: brand.name.slice(0, 128),
          ...(brand.website?.startsWith('https://') ? { author_url: brand.website } : {}),
        }),
      });
      const acctBody = await readJsonSafe(acctRes);
      const tokenVal = (acctBody.result as { access_token?: string } | undefined)?.access_token;
      if (!acctRes.ok || !acctBody.ok || !tokenVal) {
        throw new Error(`Telegraph createAccount failed: ${String(acctBody.error || acctRes.statusText)}`);
      }
      accessToken = tokenVal;
      secretPatch = {
        accessToken,
        enabled: true,
        accountLabel: brand.name,
        updatedAt: new Date().toISOString(),
      };
    }

    const content = buildTelegraphNodes(article, brand.name, kit.trackedUrl);
    const isUpdate = Boolean(existingId);
    const endpoint = isUpdate ? 'https://api.telegra.ph/editPage' : 'https://api.telegra.ph/createPage';
    const res = await f(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        access_token: accessToken,
        ...(isUpdate ? { path: existingId } : {}),
        title: article.title.slice(0, 256),
        author_name: brand.name.slice(0, 128),
        ...(brand.website?.startsWith('https://') ? { author_url: brand.website } : {}),
        content,
        return_content: false,
      }),
    });
    const body = await readJsonSafe(res);
    const pageResult = body.result as { path?: string; url?: string } | undefined;
    if (!res.ok || !body.ok || !pageResult?.url) {
      throw new Error(maskSecretValue(`Telegraph API error: ${String(body.error || res.statusText)}`, secret));
    }
    return {
      target,
      ok: true,
      url: pageResult.url,
      externalId: pageResult.path || existingId,
      ...(secretPatch ? { secretPatch } : {}),
      message: `${isUpdate ? 'Updated copy on' : 'Published PR article on'} Telegraph (${pageResult.url}).`,
    };
  }

  if (target === 'gist') {
    const ghToken = (secret?.apiKey || secret?.accessToken || options?.githubToken || '').trim();
    if (!ghToken) {
      throw new Error('GitHub Personal Access Token (gist scope) is required in Settings → Auto Cross-Posting.');
    }
    const filename = `${article.slug || toSlug(article.title) || 'guide'}.md`;
    const isUpdate = Boolean(existingId);
    const endpoint = isUpdate ? `https://api.github.com/gists/${encodeURIComponent(existingId!)}` : 'https://api.github.com/gists';
    const res = await f(endpoint, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'BrandStudio-Gist/1.0',
      },
      body: JSON.stringify({
        description: `${article.title} — ${brand.name} (${kit.canonicalUrl})`,
        public: true,
        files: {
          [filename]: {
            content: `# ${article.title}\n\n${kit.fullMarkdown}`,
          },
        },
      }),
    });
    const body = await readJsonSafe(res);
    const url = typeof body.html_url === 'string' ? body.html_url : '';
    if (!res.ok || !url) {
      throw new Error(maskSecretValue(`GitHub Gist ${res.status}: ${String(body.message || res.statusText)}`, secret));
    }
    return {
      target,
      ok: true,
      url,
      externalId: body.id ? String(body.id) : existingId,
      message: `${isUpdate ? 'Updated copy on' : 'Published PR backlink on'} GitHub Gist (${url}).`,
    };
  }

  if (target === 'medium') {
    const token = (secret?.apiKey || secret?.accessToken || '').trim();
    if (!token) {
      throw new Error('Medium stopped issuing new API tokens. Paste a legacy token if you have one, or click "Medium Import" / CLI Bridge.');
    }
    const meRes = await f('https://api.medium.com/v1/me', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    const meBody = await readJsonSafe(meRes);
    const authorId = (meBody.data as { id?: string } | undefined)?.id;
    if (!meRes.ok || !authorId) {
      throw new Error(maskSecretValue(`Medium auth ${meRes.status}: ${String(meBody.errors ? JSON.stringify(meBody.errors) : meRes.statusText)}`, secret));
    }
    const postRes = await f(`https://api.medium.com/v1/users/${encodeURIComponent(authorId)}/posts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        title: article.title,
        contentFormat: 'markdown',
        content: kit.fullMarkdown,
        canonicalUrl: kit.canonicalUrl,
        tags: kit.tags,
        publishStatus: 'public',
      }),
    });
    const postBody = await readJsonSafe(postRes);
    const liveUrl = (postBody.data as { url?: string } | undefined)?.url;
    if (!postRes.ok || !liveUrl) {
      throw new Error(maskSecretValue(`Medium publish ${postRes.status}: ${String(postBody.errors ? JSON.stringify(postBody.errors) : postRes.statusText)}`, secret));
    }
    return { target, ok: true, url: liveUrl, message: `Cross-posted to Medium (${liveUrl}).` };
  }

  throw new Error(`Unsupported syndication target: ${target}`);
}

/** Optional instant search discovery ping (Bing, Yandex, AI crawlers) when website publishes a new URL. */
export async function pingIndexNow(
  canonicalUrl: string,
  indexNowKey: string,
  f: FetchLike = fetch,
): Promise<{ ok: boolean; status: number }> {
  const cleanKey = indexNowKey.trim();
  if (!cleanKey || !canonicalUrl.startsWith('https://')) {
    return { ok: false, status: 0 };
  }
  const parsed = new URL(canonicalUrl);
  const res = await f('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: parsed.host,
      key: cleanKey,
      keyLocation: `${parsed.origin}/${cleanKey}.txt`,
      urlList: [canonicalUrl],
    }),
  });
  return { ok: res.ok, status: res.status };
}

export interface ArticleSiteStats {
  views?: number;
  likes?: number;
  comments?: number;
  fetchedAt: string;
}

/** Fetches live engagement metrics (views, likes, comments) from syndication APIs that expose stats. */
export async function fetchArticleSyndicationStats(
  article: Pick<BrandArticle, 'syndicationLinks' | 'syndicationMeta'>,
  target: ArticleSyndicationTarget,
  secretsMap: BrandSyndicationSecretsMap,
  f: FetchLike = fetch,
): Promise<ArticleSiteStats | null> {
  const url = article.syndicationLinks?.[target] || article.syndicationMeta?.[target]?.url;
  const externalId = article.syndicationMeta?.[target]?.externalId;
  const secret = secretsMap[target];
  const fetchedAt = new Date().toISOString();

  if (target === 'devto' && externalId && secret?.apiKey) {
    try {
      const res = await f(`https://dev.to/api/articles/${encodeURIComponent(externalId)}`, {
        headers: { 'api-key': secret.apiKey, Accept: 'application/vnd.forem.api-v1+json' },
      });
      if (!res.ok) return null;
      const body = await readJsonSafe(res);
      return {
        ...(typeof body.page_views_count === 'number' ? { views: body.page_views_count } : {}),
        ...(typeof body.public_reactions_count === 'number' ? { likes: body.public_reactions_count } : {}),
        ...(typeof body.comments_count === 'number' ? { comments: body.comments_count } : {}),
        fetchedAt,
      };
    } catch {
      return null;
    }
  }

  if (target === 'hashnode' && externalId && secret?.apiKey) {
    try {
      const res = await f('https://gql.hashnode.com/', {
        method: 'POST',
        headers: {
          Authorization: secret.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query: 'query PostStats($id: ID!) { post(id: $id) { views reactionCount responseCount } }',
          variables: { id: externalId },
        }),
      });
      if (!res.ok) return null;
      const body = await readJsonSafe(res);
      const post = (body.data as { post?: { views?: number; reactionCount?: number; responseCount?: number } } | undefined)?.post;
      if (!post) return null;
      return {
        ...(typeof post.views === 'number' ? { views: post.views } : {}),
        ...(typeof post.reactionCount === 'number' ? { likes: post.reactionCount } : {}),
        ...(typeof post.responseCount === 'number' ? { comments: post.responseCount } : {}),
        fetchedAt,
      };
    } catch {
      return null;
    }
  }

  if (target === 'telegraph' && url && url.includes('telegra.ph/')) {
    try {
      const pathSlug = url.split('telegra.ph/')[1]?.split('?')[0]?.trim();
      if (!pathSlug) return null;
      const res = await f(`https://api.telegra.ph/getViews/${encodeURIComponent(pathSlug)}`);
      if (!res.ok) return null;
      const body = await readJsonSafe(res);
      const views = (body.result as { views?: number } | undefined)?.views;
      return typeof views === 'number' ? { views, fetchedAt } : null;
    } catch {
      return null;
    }
  }

  return null;
}
