import {
  ARTICLE_SYNDICATION_META,
  buildArticleSyndicationKit,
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

/** Publishes or cross-posts an article cleanly to an external API-capable syndication site. */
export async function syndicateArticleToTarget(
  brand: BrandProfile,
  article: BrandArticle,
  target: ArticleSyndicationTarget,
  secret: SyndicationTargetSecret | undefined,
  options?: {
    googleWorkspaceSecret?: GoogleWorkspaceSecret | null;
    onGoogleRefresh?: (patch: Partial<GoogleWorkspaceSecret>) => Promise<void>;
    fetchImpl?: FetchLike;
  },
): Promise<SyndicationExecutionResult> {
  const f = options?.fetchImpl ?? fetch;
  const kit = buildArticleSyndicationKit(article, brand, target);

  if (!ARTICLE_SYNDICATION_META[target].supportsApi) {
    return {
      target,
      ok: false,
      message: `${ARTICLE_SYNDICATION_META[target].label} has no open write API — use Copy Kit + Open or CLI Bridge browser poster.`,
    };
  }

  if (target === 'hashnode') {
    const token = (secret?.apiKey || secret?.accessToken || '').trim();
    const publicationId = (secret?.publicationId || secret?.blogId || '').trim();
    if (!token || !publicationId) {
      throw new Error('Hashnode Personal Access Token and Publication ID are required in Settings.');
    }
    const query = `mutation PublishPost($input: PublishPostInput!) {
      publishPost(input: $input) {
        post { id title slug url canonicalUrl }
      }
    }`;
    const variables = {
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
    const body = await readJsonSafe(res);
    const gqlErrors = Array.isArray(body.errors)
      ? (body.errors as Array<{ message?: string }>).map((e) => e.message).filter(Boolean).join('; ')
      : '';
    const post = (body.data as { publishPost?: { post?: { url?: string } } } | undefined)?.publishPost?.post;
    if (!res.ok || gqlErrors || !post?.url) {
      throw new Error(maskSecretValue(`Hashnode API error: ${gqlErrors || String(body.message || res.statusText)}`, secret));
    }
    return { target, ok: true, url: post.url, message: `Cross-posted to Hashnode (${post.url}).` };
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
    const res = await f('https://dev.to/api/articles', {
      method: 'POST',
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
    return { target, ok: true, url: body.url, message: `Cross-posted to Dev.to (${body.url}).` };
  }

  if (target === 'wordpress') {
    const token = (secret?.accessToken || secret?.apiKey || '').trim();
    const siteRaw = (secret?.siteUrl || secret?.blogId || '').trim();
    if (!siteRaw) {
      throw new Error('WordPress site domain/URL is required in Settings.');
    }
    const cleanSite = siteRaw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const isWpCom = cleanSite.endsWith('.wordpress.com') || !cleanSite.includes('.');
    if (isWpCom && token) {
      const res = await f(`https://public-api.wordpress.com/rest/v1.1/sites/${encodeURIComponent(cleanSite)}/posts/new`, {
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
      return { target, ok: true, url, message: `Cross-posted teaser + backlink to WordPress.com (${url}).` };
    }

    const username = (secret?.username || '').trim();
    const appPassword = (secret?.appPassword || token).trim();
    if (!username || !appPassword) {
      throw new Error('Self-hosted WordPress requires Username + Application Password (or WordPress.com OAuth token).');
    }
    const wpBase = siteRaw.startsWith('https://') ? siteRaw.replace(/\/+$/, '') : `https://${cleanSite}`;
    const basic = Buffer.from(`${username}:${appPassword}`).toString('base64');
    const res = await f(`${wpBase}/wp-json/wp/v2/posts`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: article.title,
        content: kit.excerptHtml,
        excerpt: kit.summary,
        status: 'publish',
      }),
    });
    const body = await readJsonSafe(res);
    const url = typeof body.link === 'string' ? body.link : '';
    if (!res.ok || !url) {
      throw new Error(maskSecretValue(`WordPress REST ${res.status}: ${String(body.message || body.code || res.statusText)}`, secret));
    }
    return { target, ok: true, url, message: `Cross-posted teaser + backlink to WordPress (${url}).` };
  }

  if (target === 'blogger') {
    const blogId = (secret?.blogId || '').trim();
    if (!blogId) {
      throw new Error('Blogger Blog ID is required in Settings.');
    }
    let googleToken = (secret?.accessToken || secret?.apiKey || '').trim();
    if (!googleToken && options?.googleWorkspaceSecret) {
      googleToken = await resolveGoogleWorkspaceAccessToken(options.googleWorkspaceSecret, {
        fetch: f,
        onSecretRefresh: options.onGoogleRefresh,
      });
    }
    if (!googleToken) {
      throw new Error('Blogger requires a Google OAuth token (or connected Google Workspace token).');
    }
    const res = await f(`https://www.googleapis.com/blogger/v3/blogs/${encodeURIComponent(blogId)}/posts/`, {
      method: 'POST',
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
    return { target, ok: true, url, message: `Cross-posted teaser + backlink to Blogger (${url}).` };
  }

  if (target === 'tumblr') {
    const blogId = (secret?.blogId || secret?.siteUrl || '')
      .trim()
      .replace(/^https?:\/\/(www\.)?tumblr\.com\//i, '')
      .replace(/\/+$/, '');
    const token = (secret?.accessToken || secret?.apiKey || '').trim();
    if (!blogId || !token) {
      throw new Error('Tumblr blog identifier and OAuth2 access token are required in Settings.');
    }
    const res = await f(`https://api.tumblr.com/v2/blog/${encodeURIComponent(blogId)}/posts`, {
      method: 'POST',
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
    const postId = responseData?.id_string || (responseData?.id ? String(responseData.id) : '');
    if (!res.ok || !postId) {
      throw new Error(maskSecretValue(`Tumblr API ${res.status}: ${String(body.meta ? JSON.stringify(body.meta) : res.statusText)}`, secret));
    }
    const cleanHost = blogId.includes('.') ? blogId.split('.')[0] : blogId;
    const url = `https://www.tumblr.com/${cleanHost}/${postId}`;
    return { target, ok: true, url, message: `Cross-posted teaser + backlink to Tumblr (${url}).` };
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
