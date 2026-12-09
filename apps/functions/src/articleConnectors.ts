import { toSlug, type BrandArticle, type BrandProfile } from '@brand-studio/shared';
import type { FetchLike } from './livePublisher';

export interface WebsiteCmsSecret {
  type: 'nerdit_firestore' | 'github_pages' | 'shopify_blog' | 'custom_webhook';
  endpointUrl?: string;
  apiKey?: string;
  repo?: string;
  branch?: string;
  postsDir?: string;
  siteUrl?: string;
  shopDomain?: string;
  blogId?: string;
  updatedAt: string;
}

export interface ArticlePublishResult {
  canonicalUrl: string;
  externalId?: string;
  viaDraftImport?: boolean;
  message: string;
}

function maskCmsValue(text: string, secret?: Partial<WebsiteCmsSecret>): string {
  let out = text;
  if (secret?.apiKey) out = out.split(secret.apiKey).join('***');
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

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineMdToHtml(line: string): string {
  let s = escapeHtml(line);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
  return s;
}

/** Converts clean article markdown into safe HTML for Shopify Blog / webhooks without external deps. */
export function markdownToSafeHtml(md: string): string {
  const lines = String(md || '').split(/\r?\n/);
  const out: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith('### ')) {
      closeList();
      out.push(`<h3>${inlineMdToHtml(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      closeList();
      out.push(`<h2>${inlineMdToHtml(line.slice(3))}</h2>`);
    } else if (line.startsWith('# ')) {
      closeList();
      out.push(`<h1>${inlineMdToHtml(line.slice(2))}</h1>`);
    } else if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${inlineMdToHtml(line.replace(/^[-*]\s+/, ''))}</li>`);
    } else {
      closeList();
      out.push(`<p>${inlineMdToHtml(line)}</p>`);
    }
  }
  closeList();
  return out.join('\n');
}

function extractArticleSummary(article: BrandArticle): string {
  const lines = String(article.markdown || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const candidate = lines[0] || article.title;
  return candidate.replace(/[*_`[\]()]/g, '').slice(0, 155);
}

/**
 * Publishes NERDIT articles ONLY via NERDIT's drafts-only import endpoint (`X-Nerdit-Writer-Key`).
 * Brand Studio NEVER directly writes to NERDIT's Firestore database (§8.2 / §13).
 */
export async function publishToNerditImport(
  brand: BrandProfile,
  article: BrandArticle,
  secret: WebsiteCmsSecret,
  f: FetchLike = fetch,
): Promise<ArticlePublishResult> {
  const endpointUrl = (secret.endpointUrl || brand.websiteCms.endpointUrl || '').trim();
  const writerKey = (secret.apiKey || '').trim();
  if (!endpointUrl.startsWith('https://') || !writerKey) {
    throw new Error('NERDIT articleAction HTTPS URL and drafts-only X-Nerdit-Writer-Key are required.');
  }

  const slug = article.slug || toSlug(article.title);
  const courseCandidate = toSlug(article.secondaryKeywords?.[0] || article.targetKeyword || 'python-fundamentals') || 'python-fundamentals';
  const payload = {
    action: 'import-pack',
    article: {
      slug,
      title: article.title,
      description: extractArticleSummary(article),
      markdown: article.markdown,
      tags: [article.targetKeyword, ...article.secondaryKeywords].filter(Boolean).slice(0, 8),
      category: 'How-to',
      schedule: {
        look: 'A',
        kind: article.kind || 'career roadmap',
        courseId: courseCandidate,
        writer: 'claude',
        sources: article.researchSources ?? [],
      },
    },
  };

  const res = await f(endpointUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Nerdit-Writer-Key': writerKey,
    },
    body: JSON.stringify(payload),
  });
  const body = await readJsonSafe(res);
  if (!res.ok || body.ok === false) {
    throw new Error(maskCmsValue(`NERDIT import ${res.status}: ${String(body.error || body.message || res.statusText)}`, secret));
  }

  const baseSite = (brand.website || 'https://nerdit.in').replace(/\/$/, '');
  return {
    canonicalUrl: article.canonicalUrl || `${baseSite}/blog/${slug}`,
    viaDraftImport: true,
    message: 'Sent to NERDIT as a draft via X-Nerdit-Writer-Key (never direct Firestore write).',
  };
}

/** Commits a Markdown post to a Future Vision / client GitHub Pages repository via GitHub Contents API. */
export async function publishToGitHubPages(
  brand: BrandProfile,
  article: BrandArticle,
  secret: WebsiteCmsSecret,
  f: FetchLike = fetch,
  nowIso: string = new Date().toISOString(),
): Promise<ArticlePublishResult> {
  const token = (secret.apiKey || '').trim();
  const repoMatch = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.exec((secret.repo || '').trim());
  if (!token || !repoMatch) {
    throw new Error('GitHub Pages requires a fine-grained repo token and owner/repo.');
  }
  const [, owner, repo] = repoMatch;
  const branch = (secret.branch || 'main').trim();
  const postsDir = (secret.postsDir || '_posts').replace(/^\/+|\/+$/g, '');
  const slug = article.slug || toSlug(article.title);
  const datePrefix = nowIso.slice(0, 10);
  const fileName = postsDir.includes('blog') ? `${slug}.md` : `${datePrefix}-${slug}.md`;
  const filePath = postsDir ? `${postsDir}/${fileName}` : fileName;

  const baseSite = (secret.siteUrl || brand.website || `https://${owner}.github.io/${repo}`).replace(/\/$/, '');
  const canonicalUrl = `${baseSite}/blog/${slug}`;
  const description = extractArticleSummary(article);
  const frontmatter = [
    '---',
    'layout: post',
    `title: "${article.title.replace(/"/g, '\\"')}"`,
    `description: "${description.replace(/"/g, '\\"')}"`,
    `date: ${datePrefix}`,
    `keyword: "${article.targetKeyword.replace(/"/g, '\\"')}"`,
    `canonical_url: "${canonicalUrl}"`,
    '---',
    '',
    article.markdown,
    '',
  ].join('\n');

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'BrandStudio-Publisher/1.0',
  };
  const contentsUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`;

  let existingSha: string | undefined;
  const checkRes = await f(`${contentsUrl}?ref=${encodeURIComponent(branch)}`, { headers });
  if (checkRes.ok) {
    const checkBody = await readJsonSafe(checkRes);
    if (typeof checkBody.sha === 'string') existingSha = checkBody.sha;
  }

  const putRes = await f(contentsUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message: `${existingSha ? 'Update' : 'Publish'} article: ${article.title}`.slice(0, 100),
      content: Buffer.from(frontmatter, 'utf8').toString('base64'),
      branch,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });
  const putBody = await readJsonSafe(putRes);
  if (!putRes.ok) {
    throw new Error(maskCmsValue(`GitHub Pages ${putRes.status}: ${String(putBody.message || putRes.statusText)}`, secret));
  }

  const commitHtmlUrl = (putBody.commit as { html_url?: string } | undefined)?.html_url;
  return {
    canonicalUrl,
    ...(commitHtmlUrl ? { externalId: commitHtmlUrl } : {}),
    message: `Committed ${filePath} to ${owner}/${repo} (${branch}).`,
  };
}

/** Publishes an article cleanly into a Shopify store blog via Shopify Admin API (2025-10). */
export async function publishToShopifyBlog(
  brand: BrandProfile,
  article: BrandArticle,
  secret: WebsiteCmsSecret,
  f: FetchLike = fetch,
): Promise<ArticlePublishResult> {
  const token = (secret.apiKey || '').trim();
  const cleanDomain = (secret.shopDomain || brand.shopifyIntegration?.shopDomain || brand.website || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  if (!token || !cleanDomain || !cleanDomain.includes('.')) {
    throw new Error('Shopify Blog requires shopDomain and Shopify Admin API access token.');
  }

  const headers: Record<string, string> = {
    'X-Shopify-Access-Token': token,
    'Content-Type': 'application/json',
  };
  const apiBase = `https://${cleanDomain}/admin/api/2025-10`;

  let resolvedBlogId = (secret.blogId || '').trim();
  let blogHandle = 'news';

  const blogsRes = await f(`${apiBase}/blogs.json`, { headers });
  if (blogsRes.ok) {
    const blogsBody = await readJsonSafe(blogsRes);
    const blogs = Array.isArray(blogsBody.blogs)
      ? (blogsBody.blogs as { id?: number | string; handle?: string }[])
      : [];
    const matched = resolvedBlogId
      ? blogs.find((b) => String(b.id) === resolvedBlogId || b.handle === resolvedBlogId)
      : blogs[0];
    if (matched?.id) {
      resolvedBlogId = String(matched.id);
      if (matched.handle) blogHandle = matched.handle;
    }
  } else if (!resolvedBlogId) {
    const errBody = await readJsonSafe(blogsRes);
    throw new Error(maskCmsValue(`Shopify ${blogsRes.status}: ${String(errBody.errors || blogsRes.statusText)}`, secret));
  }

  if (!resolvedBlogId) {
    throw new Error('No Shopify Blog found for this store.');
  }

  const slug = article.slug || toSlug(article.title);
  const articlePayload = {
    title: article.title,
    handle: slug,
    body_html: markdownToSafeHtml(article.markdown),
    summary_html: `<p>${escapeHtml(extractArticleSummary(article))}</p>`,
    tags: [article.targetKeyword, ...article.secondaryKeywords].filter(Boolean).slice(0, 8).join(', '),
    published: true,
  };

  let res: Response | null = null;
  if (article.shopifyArticleId) {
    res = await f(
      `${apiBase}/blogs/${encodeURIComponent(resolvedBlogId)}/articles/${encodeURIComponent(article.shopifyArticleId)}.json`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          article: {
            id: article.shopifyArticleId,
            ...articlePayload,
          },
        }),
      },
    );
    if (res.status === 404) {
      res = null; // Fall back to create if the remote Shopify article was deleted.
    }
  }

  if (!res) {
    res = await f(`${apiBase}/blogs/${encodeURIComponent(resolvedBlogId)}/articles.json`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ article: articlePayload }),
    });
  }

  const createBody = await readJsonSafe(res);
  if (!res.ok) {
    throw new Error(maskCmsValue(`Shopify Blog ${res.status}: ${String(createBody.errors || createBody.message || res.statusText)}`, secret));
  }

  const createdArt = createBody.article as { id?: number | string; handle?: string } | undefined;
  const liveHandle = createdArt?.handle || slug;
  const shopifyArticleId = createdArt?.id ? String(createdArt.id) : article.shopifyArticleId;
  return {
    canonicalUrl: `https://${cleanDomain}/blogs/${blogHandle}/${liveHandle}`,
    ...(shopifyArticleId ? { externalId: shopifyArticleId } : {}),
    message: `${article.shopifyArticleId && res.status === 200 ? 'Updated' : 'Published'} article on Shopify blog "${blogHandle}" (${cleanDomain}).`,
  };
}

/** Routes article publishing cleanly based on `brand.websiteCms.type` (never writes foreign DBs directly). */
export async function publishArticleViaConnector(
  brand: BrandProfile,
  article: BrandArticle,
  secret: WebsiteCmsSecret | null,
  f: FetchLike = fetch,
  nowIso: string = new Date().toISOString(),
): Promise<ArticlePublishResult> {
  const cmsType = brand.websiteCms.type;
  if (cmsType === 'none') {
    throw new Error(`${brand.name} has no website CMS configured (articles stay social/syndication-only).`);
  }
  if (!secret) {
    throw new Error(`Website CMS connector (${cmsType}) is not configured in Integration Secrets yet.`);
  }
  if (cmsType === 'nerdit_firestore') {
    return publishToNerditImport(brand, article, secret, f);
  }
  if (cmsType === 'github_pages') {
    return publishToGitHubPages(brand, article, secret, f, nowIso);
  }
  if (cmsType === 'shopify_blog') {
    return publishToShopifyBlog(brand, article, secret, f);
  }
  if (cmsType === 'custom_webhook') {
    const endpointUrl = (secret.endpointUrl || brand.websiteCms.endpointUrl || '').trim();
    if (!endpointUrl.startsWith('https://')) throw new Error('Custom CMS webhook URL must start with https://');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (secret.apiKey) headers.Authorization = `Bearer ${secret.apiKey}`;
    const res = await f(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ brandId: brand.id, article, html: markdownToSafeHtml(article.markdown) }),
    });
    const body = await readJsonSafe(res);
    if (!res.ok) throw new Error(maskCmsValue(`CMS webhook ${res.status}: ${String(body.message || res.statusText)}`, secret));
    const slug = article.slug || toSlug(article.title);
    const canonicalUrl = typeof body.canonicalUrl === 'string' && body.canonicalUrl
      ? body.canonicalUrl
      : `${(brand.website || '').replace(/\/$/, '')}/blog/${slug}`;
    return { canonicalUrl, message: 'Published via custom CMS webhook.' };
  }
  throw new Error(`Unsupported website CMS connector: ${cmsType}`);
}

export function maskCmsSummary(
  type: BrandProfile['websiteCms']['type'],
  secret: WebsiteCmsSecret,
): { configured: boolean; lastFour?: string; detailLabel?: string; endpointUrl?: string } {
  const lastFour = secret.apiKey ? secret.apiKey.slice(-4) : undefined;
  const detailLabel =
    type === 'github_pages'
      ? `${secret.repo || ''}${secret.branch ? `@${secret.branch}` : ''}`
      : type === 'shopify_blog'
        ? `${secret.shopDomain || ''}${secret.blogId ? ` (#${secret.blogId})` : ''}`
        : type === 'nerdit_firestore'
          ? 'NERDIT drafts-only key'
          : secret.endpointUrl || type;
  return {
    configured: true,
    ...(lastFour ? { lastFour } : {}),
    ...(detailLabel ? { detailLabel } : {}),
    ...(secret.endpointUrl ? { endpointUrl: secret.endpointUrl } : {}),
  };
}
