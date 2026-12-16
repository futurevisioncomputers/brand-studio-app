import {
  escapeSyndicationHtml,
  extractArticleSummary,
  injectRelatedCoursesMarkdown,
  markdownToSafeHtml,
  pickRelatedCoursesForArticle,
  toSlug,
  type BrandArticle,
  type BrandProfile,
} from '@brand-studio/shared';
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
  return escapeSyndicationHtml(text);
}

export interface NerditImportOptions {
  publishNow?: boolean;
  preferredAt?: string;
}

function buildNerditDescription(brandName: string, title: string, markdown: string): string {
  const base = extractArticleSummary({ title, markdown }).replace(/\s+/g, ' ').trim();
  const padded = base.length >= 50 ? base : `${base}${base ? ' — ' : ''}${title} (${brandName} practical guide)`.replace(/\s+/g, ' ').trim();
  if (padded.length >= 50 && padded.length <= 165) return padded;
  if (padded.length < 50) return `${padded} Step-by-step career and implementation guide.`.slice(0, 165).trim();
  return `${padded.slice(0, 160).trim()}...`;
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
  opts: NerditImportOptions = {},
): Promise<ArticlePublishResult> {
  const endpointUrl = (secret.endpointUrl || brand.websiteCms.endpointUrl || '').trim();
  const writerKey = (secret.apiKey || '').trim();
  if (!endpointUrl.startsWith('https://') || !writerKey) {
    throw new Error('NERDIT articleAction HTTPS URL and drafts-only X-Nerdit-Writer-Key are required.');
  }

  const slug = article.slug || toSlug(article.title);
  const pickedCourse = pickRelatedCoursesForArticle(brand.id, `${article.title} ${article.targetKeyword}`, 1)[0];
  const rawCourseCandidate =
    pickedCourse?.slug?.split('-').pop() ||
    toSlug(article.secondaryKeywords?.[0] || article.targetKeyword || 'python-fundamentals') ||
    'python-fundamentals';
  const courseCandidate = rawCourseCandidate.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || '1778144523584';
  const enrichedMarkdown = injectRelatedCoursesMarkdown(
    article.markdown,
    brand.id,
    `${article.title} ${article.targetKeyword}`,
    5,
  );
  let coverBase64: string | undefined;
  let coverType: string | undefined;
  if (article.coverImageUrl && article.coverImageUrl.startsWith('https://')) {
    try {
      const imgRes = await f(article.coverImageUrl);
      const mime = (imgRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (imgRes.ok && (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp')) {
        const bytes = Buffer.from(await imgRes.arrayBuffer());
        if (bytes.length > 0 && bytes.length <= 4 * 1024 * 1024) {
          coverBase64 = bytes.toString('base64');
          coverType = mime;
        }
      }
    } catch {
      // Non-fatal: still import article draft cleanly even if cover fetch fails.
    }
  }
  const preferredAt = (opts.preferredAt || article.scheduledPublishAt || new Date().toISOString()).trim();
  const payload = {
    action: 'import-pack',
    publishNow: Boolean(opts.publishNow),
    ...(coverBase64 ? { coverBase64, coverType } : {}),
    article: {
      slug,
      title: article.title,
      description: buildNerditDescription(brand.name, article.title, enrichedMarkdown),
      markdown: enrichedMarkdown,
      ...(article.coverImageUrl ? { coverImage: article.coverImageUrl } : {}),
      tags: [article.targetKeyword, ...article.secondaryKeywords].filter(Boolean).slice(0, 8),
      category: 'How-to',
      schedule: {
        look: 'A',
        kind: article.kind || 'career roadmap',
        courseId: courseCandidate,
        writer: 'claude',
        preferredAt,
        sources: article.researchSources?.length
          ? article.researchSources
          : brand.website
            ? [{ url: brand.website, quote: `${brand.name} practical guide on ${article.title}` }]
            : [],
        // Fix 47: NERDIT's Publish posts no copies of Brand Studio's articles; Brand Studio posts them after its live check.
        source: 'brand_studio',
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
  const publishedNow = body.published === true || body.alreadyPublished === true;
  return {
    canonicalUrl: article.canonicalUrl || `${baseSite}/blog/${slug}`,
    viaDraftImport: !publishedNow,
    message: publishedNow
      ? 'Published live on NERDIT.'
      : 'Scheduled as a draft in NERDIT Admin via X-Nerdit-Writer-Key.',
  };
}

interface GitHubCommitParams {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
  contentBase64: string;
  message: string;
  headers: Record<string, string>;
  secret: WebsiteCmsSecret;
  f: FetchLike;
}

/** Reads any existing blob SHA on GitHub Contents API and commits/updates one file cleanly. */
async function commitGitHubFile(params: GitHubCommitParams): Promise<{ commitUrl?: string }> {
  const { owner, repo, branch, filePath, contentBase64, message, headers, secret, f } = params;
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
      message: message.slice(0, 100),
      content: contentBase64,
      branch,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });
  const putBody = await readJsonSafe(putRes);
  if (!putRes.ok) {
    throw new Error(maskCmsValue(`GitHub Pages ${putRes.status}: ${String(putBody.message || putRes.statusText)}`, secret));
  }
  const commitUrl = (putBody.commit as { html_url?: string } | undefined)?.html_url;
  return { ...(commitUrl ? { commitUrl } : {}) };
}

function sanitizeFrontmatterLine(value: string): string {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const FV_CATEGORY_MAP: {
  match: RegExp;
  category: string;
  courses: string;
  ctaHref: string;
  ctaCourseLabel: string;
}[] = [
  {
    match: /\b(python|fastapi|agentic|rag|llm|ai|machine learning|flask|django|programming|c\+\+|javascript)\b/i,
    category: 'python-ai',
    courses: 'python-foundation, professionalpythondeveloper, pythonagentic-ai',
    ctaHref: '/python-foundation/',
    ctaCourseLabel: 'Python Foundations & Agentic AI Courses',
  },
  {
    match: /\b(excel|power\s?bi|sql|data analytics|data science|dashboard|tableau|analytics)\b/i,
    category: 'data-analytics',
    courses: 'excel-powerbi, data-analytics, business-analytics',
    ctaHref: '/data-analytics/',
    ctaCourseLabel: 'Excel, Power BI & Data Analytics Programs',
  },
  {
    match: /\b(tally|gst|accounting|zoho books|tax|finance|balance sheet)\b/i,
    category: 'accounting-tally',
    courses: 'advanced-computer-accounting, business-finance-accounting',
    ctaHref: '/advanced-computer-accounting/',
    ctaCourseLabel: 'Tally Prime with GST & Practical Accounting',
  },
  {
    match: /\b(photoshop|illustrator|canva|coreldraw|graphic|ui|ux|design|logo|branding|video editing|reels)\b/i,
    category: 'graphic-design',
    courses: 'graphic-designing',
    ctaHref: '/graphic-designing/',
    ctaCourseLabel: 'Graphic Design, Photoshop, Illustrator & Canva Track',
  },
  {
    match: /\b(seo|digital marketing|meta ads|google ads|instagram|social media|marketing|leads|paid ads)\b/i,
    category: 'digital-marketing',
    courses: 'digital-marketing-seo',
    ctaHref: '/digital-marketing-seo/',
    ctaCourseLabel: 'Digital Marketing & SEO Certification in Surat',
  },
];

function resolveFutureVisionCategoryAndCourses(article: BrandArticle) {
  const primaryText = `${article.title || ''} ${article.targetKeyword || ''}`;
  const secondaryText = (article.secondaryKeywords ?? []).join(' ');
  const hit =
    FV_CATEGORY_MAP.find((entry) => entry.match.test(primaryText)) ??
    FV_CATEGORY_MAP.find((entry) => entry.match.test(secondaryText));
  return (
    hit ?? {
      category: 'computer-basics',
      courses: 'computer-basics-genai, professional-office-genai',
      ctaHref: '/computer-basics-genai/',
      ctaCourseLabel: 'Computer Basics & Office with GenAI',
    }
  );
}

/** Formats an article into Future Vision's `blog-src/posts/<slug>.html` schema for `tools/build-blog.py`. */
function buildHomeFutureVisionPostHtml(
  brand: BrandProfile,
  article: BrandArticle,
  opts: { datePrefix: string; slug: string; imagePath: string },
): string {
  const { category, courses, ctaHref, ctaCourseLabel } = resolveFutureVisionCategoryAndCourses(article);
  const pickedRelated = pickRelatedCoursesForArticle('futurevision', `${article.title} ${article.targetKeyword}`, 5);
  const mergedCourseSlugs = Array.from(
    new Set([
      ...courses.split(',').map((s) => s.trim()).filter(Boolean),
      ...pickedRelated.map((c) => c.slug),
    ]),
  )
    .slice(0, 5)
    .join(', ');
  const wordCount = article.markdown.trim() ? article.markdown.trim().split(/\s+/).length : 300;
  const readtime = String(Math.max(4, Math.min(18, Math.round(wordCount / 180))));
  const summaryRaw = sanitizeFrontmatterLine(extractArticleSummary(article));
  const description = (summaryRaw.length > 158 ? `${summaryRaw.slice(0, 155).trim()}...` : summaryRaw) || sanitizeFrontmatterLine(article.title);
  const dek = summaryRaw || `${sanitizeFrontmatterLine(article.title)} — practical guide for students and working professionals in Surat.`;

  const headerLines = [
    '---',
    `title: ${sanitizeFrontmatterLine(article.title)}`,
    `slug: ${opts.slug}`,
    `category: ${category}`,
    `description: ${description}`,
    `dek: ${dek}`,
    `date: ${opts.datePrefix}`,
    `updated: ${opts.datePrefix}`,
    `readtime: ${readtime}`,
    `image: ${opts.imagePath}`,
    `courses: ${mergedCourseSlugs || courses}`,
    ...(article.researchSources ?? [])
      .filter((s) => s?.url && /^https?:\/\//i.test(s.url))
      .slice(0, 6)
      .map((s) => `source: ${sanitizeFrontmatterLine(s.quote || s.url)} | ${s.url.trim()}`),
    '---',
  ];

  const preparedMarkdown = injectRelatedCoursesMarkdown(
    article.markdown,
    'futurevision',
    `${article.title} ${article.targetKeyword}`,
    5,
  );
  let bodyHtml = markdownToSafeHtml(preparedMarkdown)
    .replace(/<h1>[\s\S]*?<\/h1>\s*/i, '')
    .trim();

  const h2Titles: string[] = [];
  // Give every <h2> a clean anchor id so build-blog.py builds #fvToc automatically
  bodyHtml = bodyHtml.replace(/<h2>([\s\S]*?)<\/h2>/gi, (_m, inner: string) => {
    const cleanText = inner.replace(/<[^>]+>/g, '').trim();
    if (cleanText && h2Titles.length < 4 && !/faq|source/i.test(cleanText)) {
      h2Titles.push(cleanText);
    }
    const id = toSlug(cleanText) || 'section';
    return `<h2 id="${id}">${inner}</h2>`;
  });

  // Upgrade plain Markdown tables & ordered lists into styled Future Vision editorial blocks
  bodyHtml = bodyHtml
    .replace(/<table>([\s\S]*?)<\/table>/gi, '<div class="fv-tw"><table>$1</table></div>\n<p class="fv-hint">Swipe the table sideways to see everything &rarr;</p>')
    .replace(/<ol>/gi, '<ol class="fv-steps">');

  if (!/class="fv-answer"/i.test(bodyHtml)) {
    const firstP = bodyHtml.match(/<p>([\s\S]*?)<\/p>/i);
    if (firstP) {
      const rest = bodyHtml.replace(firstP[0], '').trim();
      bodyHtml = `<div class="fv-answer" id="answer">\n  <p><strong>Short answer.</strong> ${firstP[1]}</p>\n</div>\n\n${rest}`;
    } else {
      bodyHtml = `<div class="fv-answer" id="answer">\n  <p><strong>Short answer.</strong> ${escapeHtml(dek)}</p>\n</div>\n\n${bodyHtml}`;
    }
  }

  // Auto-inject a lightweight visual SVG roadmap when an article lacks charts/figures so no post renders as text-only
  if (!/<svg\b|<figure\b/i.test(bodyHtml) && h2Titles.length >= 2) {
    const steps = h2Titles.slice(0, 3);
    const colW = 200;
    const boxes = steps
      .map((label, idx) => {
        const x = 18 + idx * colW;
        const short = escapeHtml(label.length > 26 ? `${label.slice(0, 24)}...` : label);
        const arrow = idx < steps.length - 1 ? `<path d="M${x + 178} 66 L${x + 196} 66" stroke="#0f766e" stroke-width="2.5" marker-end="url(#fvArr)" />` : '';
        return `<rect x="${x}" y="28" width="176" height="76" rx="12" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.5" /><circle cx="${x + 24}" cy="52" r="11" fill="#0f766e" /><text x="${x + 24}" y="56" text-anchor="middle" font-size="11" font-weight="700" fill="#ffffff">${idx + 1}</text><text x="${x + 16}" y="84" font-size="11.5" font-weight="700" fill="#0f172a">${short}</text>${arrow}`;
      })
      .join('');
    const svgFigure = [
      '<figure class="fv-fig">',
      `  <svg viewBox="0 0 640 128" width="640" height="128" role="img" aria-label="Article workflow roadmap" style="width:100%;height:auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">`,
      '    <defs><marker id="fvArr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#0f766e" /></marker></defs>',
      `    <text x="18" y="18" font-size="11" font-weight="700" fill="#475569">STEP-BY-STEP FLOW CHART — ${escapeHtml(brand.name.toUpperCase())}</text>`,
      `    ${boxes}`,
      '  </svg>',
      `  <figcaption>Visual roadmap across the ${steps.length} core stages covered in this guide.</figcaption>`,
      '</figure>',
    ].join('\n');
    bodyHtml = bodyHtml.replace(/(<\/div>\s*\n)/, `$1\n${svgFigure}\n\n`);
  }

  if (!/class="fv-cta"/i.test(bodyHtml)) {
    const waDigits = (brand.whatsappNumber || '919825771678').replace(/\D/g, '') || '919825771678';
    const waHref = waDigits.startsWith('91') ? `https://wa.me/${waDigits}` : `https://wa.me/91${waDigits}`;
    bodyHtml += [
      '',
      '<div class="fv-callout">',
      `  <p><strong>Want practical classroom guidance in Surat?</strong> Explore our <a href="${ctaHref}">${escapeHtml(ctaCourseLabel)}</a> across Vesu, Citylight &amp; Pal.</p>`,
      `  <a class="fv-go" href="${ctaHref}">View course &rarr;</a>`,
      '</div>',
      '',
      '<div class="fv-cta">',
      '  <h3>Need help choosing the right batch or career track?</h3>',
      '  <p>Speak directly with a trainer at Future Vision Computer Institute (Vesu, Citylight or Pal).</p>',
      `  <a class="fv-btn" href="${waHref}">Talk to a counsellor on WhatsApp</a>`,
      '</div>',
    ].join('\n');
  }

  return `${headerLines.join('\n')}\n${bodyHtml.trim()}\n`;
}

/**
 * Commits an article post into a GitHub Pages repository via GitHub Contents API.
 * Supports Future Vision's `blog-src/posts/*.html` pipeline (`tools/build-blog.py`) as well as generic Jekyll `_posts/*.md`.
 */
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
  const postsDir = (secret.postsDir || (repo === 'homefuturevision' ? 'blog-src/posts' : '_posts')).replace(/^\/+|\/+$/g, '');
  const slug = article.slug || toSlug(article.title);
  const datePrefix = nowIso.slice(0, 10);
  const isHomeFutureVisionFeed = postsDir.startsWith('blog-src');
  const fileName = isHomeFutureVisionFeed
    ? `${slug}.html`
    : postsDir.includes('blog')
      ? `${slug}.md`
      : `${datePrefix}-${slug}.md`;
  const filePath = postsDir ? `${postsDir}/${fileName}` : fileName;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'BrandStudio-Publisher/1.0',
  };

  const baseSite = (secret.siteUrl || brand.website || `https://${owner}.github.io/${repo}`).replace(/\/$/, '');

  if (isHomeFutureVisionFeed) {
    let imagePath = '/assets/prerendered/89055029bb97a967.webp';
    const rawCover = String(article.coverImageUrl || '').trim();
    if (rawCover.startsWith('/')) {
      imagePath = rawCover;
    } else if (/^https:\/\//i.test(rawCover)) {
      try {
        const imgRes = await f(rawCover);
        if (imgRes.ok) {
          const ct = (imgRes.headers.get('content-type') || '').toLowerCase();
          const ext = ct.includes('webp') ? 'webp' : ct.includes('jpeg') || ct.includes('jpg') ? 'jpg' : 'png';
          const coverRepoPath = `assets/blog/${slug}-cover.${ext}`;
          const imgBuf = Buffer.from(await imgRes.arrayBuffer());
          await commitGitHubFile({
            owner,
            repo,
            branch,
            filePath: coverRepoPath,
            contentBase64: imgBuf.toString('base64'),
            message: `Add blog cover image: ${slug}`,
            headers,
            secret,
            f,
          });
          imagePath = `/${coverRepoPath}`;
        }
      } catch {
        // Non-fatal: keep default site image if external cover fetch is unreachable
      }
    }

    const htmlDoc = buildHomeFutureVisionPostHtml(brand, article, { datePrefix, slug, imagePath });
    const committed = await commitGitHubFile({
      owner,
      repo,
      branch,
      filePath,
      contentBase64: Buffer.from(htmlDoc, 'utf8').toString('base64'),
      message: `The Feed: publish "${article.title}"`,
      headers,
      secret,
      f,
    });
    return {
      canonicalUrl: `${baseSite}/blog/${slug}/`,
      ...(committed.commitUrl ? { externalId: committed.commitUrl } : {}),
      message: `Committed ${filePath} to ${owner}/${repo} (${branch}); GitHub Actions will build The Feed.`,
    };
  }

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
    ...(article.coverImageUrl ? [`image: "${article.coverImageUrl.replace(/"/g, '\\"')}"`] : []),
    '---',
    '',
    article.markdown,
    '',
  ].join('\n');

  const committed = await commitGitHubFile({
    owner,
    repo,
    branch,
    filePath,
    contentBase64: Buffer.from(frontmatter, 'utf8').toString('base64'),
    message: `Publish article: ${article.title}`,
    headers,
    secret,
    f,
  });

  return {
    canonicalUrl,
    ...(committed.commitUrl ? { externalId: committed.commitUrl } : {}),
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
    ...(article.coverImageUrl?.startsWith('https://')
      ? { image: { src: article.coverImageUrl, alt: article.title } }
      : {}),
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
  nerditOpts: NerditImportOptions = {},
): Promise<ArticlePublishResult> {
  const cmsType = brand.websiteCms.type;
  if (cmsType === 'none') {
    throw new Error(`${brand.name} has no website CMS configured (articles stay social/syndication-only).`);
  }
  if (!secret) {
    throw new Error(`Website CMS connector (${cmsType}) is not configured in Integration Secrets yet.`);
  }
  if (cmsType === 'nerdit_firestore') {
    return publishToNerditImport(brand, article, secret, f, nerditOpts);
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
