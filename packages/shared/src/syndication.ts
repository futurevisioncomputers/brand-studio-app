import { ARTICLE_SYNDICATION_TARGETS } from './types';
import type { ArticleSyndicationTarget, BrandArticle, BrandProfile, SocialPlatform } from './types';
import { toSlug } from './validation';

export interface ArticleSyndicationMeta {
  target: ArticleSyndicationTarget;
  label: string;
  supportsApi: boolean;
  supportsCanonical: boolean;
  composeUrl: string;
  credentialHint: string;
  modeNote: string;
}

export const ARTICLE_SYNDICATION_META: Record<ArticleSyndicationTarget, ArticleSyndicationMeta> = {
  hashnode: {
    target: 'hashnode',
    label: 'Hashnode',
    supportsApi: true,
    supportsCanonical: true,
    composeUrl: 'https://hashnode.com/',
    credentialHint: 'Hashnode Personal Access Token + Publication ID',
    modeNote: 'Full GraphQL API auto-post with originalArticleURL canonical tag.',
  },
  devto: {
    target: 'devto',
    label: 'Dev.to',
    supportsApi: true,
    supportsCanonical: true,
    composeUrl: 'https://dev.to/new',
    credentialHint: 'Dev.to API key (Settings → Extensions)',
    modeNote: 'Open REST API auto-post with canonical_url & up to 4 tags.',
  },
  wordpress: {
    target: 'wordpress',
    label: 'WordPress',
    supportsApi: true,
    supportsCanonical: false,
    composeUrl: 'https://wordpress.com/post',
    credentialHint: 'WordPress.com OAuth token + site, or self-hosted site URL + Application Password',
    modeNote: 'Posts clean opening excerpt + tracked backlink via WordPress REST API.',
  },
  blogger: {
    target: 'blogger',
    label: 'Blogger',
    supportsApi: true,
    supportsCanonical: false,
    composeUrl: 'https://www.blogger.com/',
    credentialHint: 'Blogger Blog ID + Google OAuth / Workspace token',
    modeNote: 'Posts formatted opening excerpt + tracked backlink via Blogger v3 API.',
  },
  tumblr: {
    target: 'tumblr',
    label: 'Tumblr',
    supportsApi: true,
    supportsCanonical: true,
    composeUrl: 'https://www.tumblr.com/new/text',
    credentialHint: 'Tumblr Blog name + OAuth2 Bearer token',
    modeNote: 'Posts text NPF story + source_url backlink via Tumblr v2 API.',
  },
  medium: {
    target: 'medium',
    label: 'Medium',
    supportsApi: true,
    supportsCanonical: true,
    composeUrl: 'https://medium.com/p/import',
    credentialHint: 'Legacy Medium Integration Token (optional — Medium stopped issuing new tokens; use Importer or Local Bridge otherwise)',
    modeNote: 'API-posts if legacy token saved; otherwise one-click Medium Importer preserves canonical URL.',
  },
  telegraph: {
    target: 'telegraph',
    label: 'Telegraph (teleg.ph)',
    supportsApi: true,
    supportsCanonical: false,
    composeUrl: 'https://telegra.ph/',
    credentialHint: 'Optional teleg.ph access_token (leave blank to auto-create one on first post)',
    modeNote: 'Instant public PR article API with clean HTML formatting & indexed editorial backlink (auto-updates via editPage).',
  },
  gist: {
    target: 'gist',
    label: 'GitHub Gist',
    supportsApi: true,
    supportsCanonical: false,
    composeUrl: 'https://gist.github.com/',
    credentialHint: 'GitHub Personal Access Token (gist scope)',
    modeNote: 'Publishes public Markdown guide + tracked backlink Gist via GitHub REST API (supports PATCH updates).',
  },
  linkedin: {
    target: 'linkedin',
    label: 'LinkedIn',
    supportsApi: true,
    supportsCanonical: false,
    composeUrl: 'https://www.linkedin.com/feed/',
    credentialHint: 'Uses connected LinkedIn account from Settings → Connected accounts',
    modeNote: 'Shares teaser + tracked link directly to LinkedIn via your connected Social account.',
  },
  pinterest: {
    target: 'pinterest',
    label: 'Pinterest',
    supportsApi: true,
    supportsCanonical: false,
    composeUrl: 'https://www.pinterest.com/pin-builder/',
    credentialHint: 'Uses connected Pinterest account + Board ID from Settings → Connected accounts',
    modeNote: 'Pins article cover image + tracked backlink directly via your connected Pinterest account.',
  },
};

const VALID_ARTICLE_TARGETS = new Set<string>([
  'hashnode',
  'devto',
  'wordpress',
  'blogger',
  'tumblr',
  'telegraph',
  'gist',
  'medium',
  'linkedin',
  'pinterest',
]);

/** Filters out retired no-public-API targets stored in older Firestore brand documents. */
export function filterSupportedArticleTargets(
  targets?: readonly string[] | null,
): ArticleSyndicationTarget[] {
  const clean = (targets ?? []).filter((t): t is ArticleSyndicationTarget => VALID_ARTICLE_TARGETS.has(t));
  return clean.length > 0 ? Array.from(new Set(clean)) : ['hashnode', 'devto', 'wordpress', 'blogger', 'tumblr', 'telegraph', 'gist', 'medium', 'linkedin', 'pinterest'];
}

/** Sites no brand is offered any more (fix 26): Telegraph and Medium have no usable API for us. */
export const RETIRED_ARTICLE_SITES: readonly ArticleSyndicationTarget[] = ['telegraph', 'medium'];

/** Developer sites: only tech brands post there (fix 26). */
export const TECH_ONLY_ARTICLE_SITES: readonly ArticleSyndicationTarget[] = ['devto', 'hashnode', 'gist'];

const DEFAULT_TECH_BRAND_IDS = ['nerdit', 'futurevision'];

/** A brand that teaches or sells tech. Set `techBrand` on the brand to override the default list. */
export function isTechBrand(brand: { id: string; techBrand?: boolean }): boolean {
  return brand.techBrand ?? DEFAULT_TECH_BRAND_IDS.includes(brand.id);
}

/** The article sites this brand may use: never a retired site, and developer sites only for tech brands. */
export function articleSitesFor(brand: { id: string; techBrand?: boolean }): ArticleSyndicationTarget[] {
  const tech = isTechBrand(brand);
  return ARTICLE_SYNDICATION_TARGETS.filter(
    (t) => !RETIRED_ARTICLE_SITES.includes(t) && (tech || !TECH_ONLY_ARTICLE_SITES.includes(t)),
  );
}

/** Where an article teaser goes (fix 46). Instagram and Pinterest need a picture, so they need the cover. */
export function articleTeaserPlatforms(hasCover: boolean, pinterestConnected: boolean): SocialPlatform[] {
  if (!hasCover) return ['linkedin', 'facebook'];
  return pinterestConnected ? ['linkedin', 'facebook', 'instagram', 'pinterest'] : ['linkedin', 'facebook', 'instagram'];
}

/** The first topic no article has used yet, compared by title, so a "-YYYYMMDD" slug never hides a used topic (fix 46). */
export function unusedTopicByTitle(pool: readonly string[], articles: readonly Pick<BrandArticle, 'title' | 'slug'>[]): string {
  const used = new Set<string>();
  for (const a of articles) {
    if (a.title) used.add(toSlug(a.title));
    if (a.slug) used.add(toSlug(String(a.slug).replace(/-\d{8}$/, '')));
  }
  return pool.find((t) => !used.has(toSlug(t))) ?? pool[0];
}

export function escapeSyndicationHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface MarkdownImageRef {
  alt: string;
  url: string;
}

export type ArticleRenderBlock =
  | { type: 'h1'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'blockquote'; text: string }
  | { type: 'code'; lang?: string; code: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'image'; alt: string; url: string };

const SAFE_IMAGE_URL_RE = /^!\[([^\]]*)\]\(((?:https?:\/\/|local-asset:\/\/)[^)\s]+)\)$/;

/** Extracts embedded Markdown images (`![alt](https://...)`) from article Markdown. */
export function extractMarkdownImages(md: string): MarkdownImageRef[] {
  const images: MarkdownImageRef[] = [];
  for (const rawLine of String(md || '').split(/\r?\n/)) {
    const match = SAFE_IMAGE_URL_RE.exec(rawLine.trim());
    if (match) {
      images.push({ alt: match[1] || 'Article illustration', url: match[2] });
    }
  }
  return images;
}

/** Shared parser turning Markdown into structured blocks for both HTML export and React preview. */
export function parseArticleMarkdownBlocks(md: string): ArticleRenderBlock[] {
  const lines = String(md || '').split(/\r?\n/);
  const blocks: ArticleRenderBlock[] = [];
  let listItems: string[] | null = null;
  let orderedItems: string[] | null = null;
  let tableLines: string[] | null = null;
  let codeLang = '';
  let codeLines: string[] | null = null;

  const parsePipeRow = (row: string): string[] =>
    row
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const normalizeCodeBlock = (rawLines: string[], lang: string): string => {
    // Collapse accidental alternating blank lines inside copied/AI code fences (e.g., line \n \n line)
    const nonEmptyCount = rawLines.filter((l) => l.trim().length > 0).length;
    const emptyCount = rawLines.length - nonEmptyCount;
    let cleaned = rawLines;
    if (rawLines.length >= 4 && emptyCount >= Math.floor(nonEmptyCount / 2)) {
      cleaned = rawLines.filter((l) => l.trim().length > 0);
    }
    if (/^py/i.test(lang)) {
      const hasIndent = cleaned.some((l) => /^\s+\S/.test(l));
      if (!hasIndent) {
        let indent = 0;
        cleaned = cleaned.map((l) => {
          const t = l.trim();
          if (!t) return '';
          if (/^(class|def|async\s+def)\s+/.test(t) && t.endsWith(':')) {
            indent = 0;
            const out = t;
            indent = 4;
            return out;
          }
          if (/^(app\s*=|from\s+|import\s+|@)/.test(t)) {
            indent = 0;
            return t;
          }
          return `${' '.repeat(indent)}${t}`;
        });
      }
    }
    return cleaned.join('\n').trimEnd();
  };

  const flushListsAndTable = () => {
    if (listItems && listItems.length > 0) {
      blocks.push({ type: 'ul', items: listItems });
    }
    listItems = null;
    if (orderedItems && orderedItems.length > 0) {
      blocks.push({ type: 'ol', items: orderedItems });
    }
    orderedItems = null;
    if (tableLines && tableLines.length >= 2) {
      const headers = parsePipeRow(tableLines[0]);
      const dataStart = /^\|?[\s:-]+\|[\s|:-]*$/.test(tableLines[1]) ? 2 : 1;
      const rows = tableLines.slice(dataStart).map(parsePipeRow);
      blocks.push({ type: 'table', headers, rows });
    } else if (tableLines && tableLines.length === 1) {
      blocks.push({ type: 'p', text: tableLines[0] });
    }
    tableLines = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (codeLines !== null) {
      if (trimmed.startsWith('```')) {
        blocks.push({
          type: 'code',
          ...(codeLang ? { lang: codeLang } : {}),
          code: normalizeCodeBlock(codeLines, codeLang),
        });
        codeLines = null;
        codeLang = '';
      } else {
        codeLines.push(rawLine);
      }
      continue;
    }
    if (trimmed.startsWith('```')) {
      flushListsAndTable();
      codeLang = trimmed.slice(3).trim();
      codeLines = [];
      continue;
    }
    const line = trimmed;
    if (!line) {
      flushListsAndTable();
      continue;
    }
    if (/^\|.+\|$/.test(line)) {
      if (listItems || orderedItems) flushListsAndTable();
      if (!tableLines) tableLines = [];
      tableLines.push(line);
      continue;
    }
    if (tableLines) flushListsAndTable();

    const imgMatch = SAFE_IMAGE_URL_RE.exec(line);
    if (imgMatch) {
      flushListsAndTable();
      blocks.push({ type: 'image', alt: imgMatch[1] || 'Article illustration', url: imgMatch[2] });
    } else if (line.startsWith('### ')) {
      flushListsAndTable();
      blocks.push({ type: 'h3', text: line.slice(4) });
    } else if (line.startsWith('## ')) {
      flushListsAndTable();
      blocks.push({ type: 'h2', text: line.slice(3) });
    } else if (line.startsWith('# ')) {
      flushListsAndTable();
      blocks.push({ type: 'h1', text: line.slice(2) });
    } else if (line.startsWith('> ')) {
      flushListsAndTable();
      blocks.push({ type: 'blockquote', text: line.slice(2) });
    } else if (/^[-*]\s+/.test(line)) {
      if (orderedItems) flushListsAndTable();
      if (!listItems) listItems = [];
      listItems.push(line.replace(/^[-*]\s+/, ''));
    } else if (/^\d+\.\s+/.test(line)) {
      if (listItems) flushListsAndTable();
      if (!orderedItems) orderedItems = [];
      orderedItems.push(line.replace(/^\d+\.\s+/, ''));
    } else {
      flushListsAndTable();
      blocks.push({ type: 'p', text: line });
    }
  }
  if (codeLines !== null) {
    blocks.push({
      type: 'code',
      ...(codeLang ? { lang: codeLang } : {}),
      code: normalizeCodeBlock(codeLines, codeLang),
    });
  }
  flushListsAndTable();
  return blocks;
}

function inlineMdToHtml(line: string): string {
  let s = escapeSyndicationHtml(line);
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  return s;
}

/** Converts clean article markdown into safe HTML without external dependencies. */
export function markdownToSafeHtml(md: string): string {
  return parseArticleMarkdownBlocks(md)
    .map((block): string => {
      switch (block.type) {
        case 'h1':
          return `<h1>${inlineMdToHtml(block.text)}</h1>`;
        case 'h2':
          return `<h2>${inlineMdToHtml(block.text)}</h2>`;
        case 'h3':
          return `<h3>${inlineMdToHtml(block.text)}</h3>`;
        case 'ul':
          return `<ul>${block.items.map((item) => `<li>${inlineMdToHtml(item)}</li>`).join('')}</ul>`;
        case 'ol':
          return `<ol>${block.items.map((item) => `<li>${inlineMdToHtml(item)}</li>`).join('')}</ol>`;
        case 'blockquote':
          return `<blockquote><p>${inlineMdToHtml(block.text)}</p></blockquote>`;
        case 'code':
          return `<pre style="background:#0f172a;color:#f8fafc;padding:14px 16px;border-radius:10px;overflow-x:auto;font-family:monospace;font-size:13px;line-height:1.5;"><code>${escapeSyndicationHtml(block.code)}</code></pre>`;
        case 'table': {
          const ths = block.headers.map((h) => `<th>${inlineMdToHtml(h)}</th>`).join('');
          const trs = block.rows
            .map((row) => `<tr>${row.map((cell) => `<td>${inlineMdToHtml(cell)}</td>`).join('')}</tr>`)
            .join('');
          return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
        }
        case 'image':
          return `<figure><img src="${escapeSyndicationHtml(block.url)}" alt="${escapeSyndicationHtml(block.alt)}" style="max-width:100%;height:auto;" />${block.alt ? `<figcaption>${escapeSyndicationHtml(block.alt)}</figcaption>` : ''}</figure>`;
        case 'p':
          return `<p>${inlineMdToHtml(block.text)}</p>`;
      }
    })
    .join('\n');
}

export function extractArticleSummary(article: Pick<BrandArticle, 'markdown' | 'title'>): string {
  const lines = String(article.markdown || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !SAFE_IMAGE_URL_RE.test(l));
  const candidate = lines[0] || article.title;
  return candidate.replace(/[*_`[\]()]/g, '').slice(0, 155);
}

export interface RelatedCourseItem {
  title: string;
  url: string;
  slug: string;
  note: string;
  keywords: readonly string[];
}

export const BRAND_COURSE_CATALOG: Record<string, readonly RelatedCourseItem[]> = {
  nerdit: [
    {
      title: 'Foundation Course in Generative AI',
      url: 'https://nerdit.in/course/foundation-course-in-generative-ai-1778312954780/preview',
      slug: 'foundation-course-in-generative-ai-1778312954780',
      note: 'Prompt engineering, GenAI workflows, and practical study automation.',
      keywords: ['ai', 'genai', 'generative', 'agent', 'prompt', 'llm', 'rag'],
    },
    {
      title: 'Python OOP Programming',
      url: 'https://nerdit.in/course/python-oop-programming-1778144523584/preview',
      slug: 'python-oop-programming-1778144523584',
      note: 'Object-oriented Python foundations for clean backend & AI scripts.',
      keywords: ['python', 'oop', 'coding', 'backend', 'script', 'developer'],
    },
    {
      title: 'Machine Learning Fundamentals',
      url: 'https://nerdit.in/course/machine-learning-fundamentals-1792397644108/preview',
      slug: 'machine-learning-fundamentals-1792397644108',
      note: 'Core ML models, feature preparation, and evaluation from scratch.',
      keywords: ['ml', 'machine learning', 'ai', 'data', 'model', 'science'],
    },
    {
      title: 'Python Flask REST API Development',
      url: 'https://nerdit.in/course/python-flask-rest-api-development-from-basics-to-real-world-projects-1793087299597/preview',
      slug: 'python-flask-rest-api-development-from-basics-to-real-world-projects-1793087299597',
      note: 'Build and test production REST APIs with real backend projects.',
      keywords: ['flask', 'api', 'rest', 'python', 'web', 'backend', 'project'],
    },
    {
      title: 'Data Modelling, ETL & Data Warehousing',
      url: 'https://nerdit.in/course/data-modelling-etl-data-warehousing-for-analysts-1791872050976/preview',
      slug: 'data-modelling-etl-data-warehousing-for-analysts-1791872050976',
      note: 'Structured data pipelines, SQL tables, and warehouse analytics.',
      keywords: ['data', 'sql', 'etl', 'analytics', 'warehouse', 'database'],
    },
    {
      title: 'Digital Marketing for Business Growth',
      url: 'https://nerdit.in/course/digital-marketing-for-business-growth-1779177659694/preview',
      slug: 'digital-marketing-for-business-growth-1779177659694',
      note: 'Search Ads, SEO, conversion tracking, and practical growth strategy.',
      keywords: ['marketing', 'seo', 'ads', 'search', 'growth', 'digital', 'business'],
    },
  ],
  futurevision: [
    {
      title: 'Advanced Certificate in Python & Agentic AI',
      url: 'https://futurevisioncomputers.com/pythonagentic-ai/',
      slug: 'pythonagentic-ai',
      note: 'Python fundamentals, APIs, RAG, and multi-agent AI automation in Surat.',
      keywords: ['python', 'agentic', 'ai', 'rag', 'llm', 'coding', 'automation'],
    },
    {
      title: 'Advanced Data Analytics',
      url: 'https://futurevisioncomputers.com/data-analytics/',
      slug: 'data-analytics',
      note: 'SQL, Python analytics, dashboards, and business decision reporting.',
      keywords: ['data', 'analytics', 'sql', 'ai', 'science', 'reporting'],
    },
    {
      title: 'Advanced Excel & Power BI',
      url: 'https://futurevisioncomputers.com/excel-powerbi/',
      slug: 'excel-powerbi',
      note: 'Interactive KPI dashboards, Power Query automation, and MIS reporting.',
      keywords: ['excel', 'power bi', 'dashboard', 'reporting', 'office', 'business'],
    },
    {
      title: 'Digital Marketing with Strategies & Business Automation',
      url: 'https://futurevisioncomputers.com/digital-marketing-seo/',
      slug: 'digital-marketing-seo',
      note: 'SEO, Google Search Ads, Meta Ads, GA4 tracking & WhatsApp automation.',
      keywords: ['seo', 'ads', 'digital', 'marketing', 'growth', 'business', 'surat'],
    },
    {
      title: 'Advanced Graphic Designing with Gen AI',
      url: 'https://futurevisioncomputers.com/graphic-designing/',
      slug: 'graphic-designing',
      note: 'Photoshop, Illustrator, Canva & Generative AI workflows for real creatives.',
      keywords: ['graphic', 'design', 'canva', 'photoshop', 'illustrator', 'ai', 'creative'],
    },
    {
      title: 'Frontend Development, MERN & AI UI/UX',
      url: 'https://futurevisioncomputers.com/frontend-development/',
      slug: 'frontend-development',
      note: 'Modern React, Tailwind, MERN full-stack & AI UI workflows.',
      keywords: ['frontend', 'web', 'react', 'mern', 'ui', 'ux', 'javascript'],
    },
  ],
};

/** Selects up to `maxCount` (default 5) verified brand courses ordered by relevance to article topic/body. */
export function pickRelatedCoursesForArticle(
  brandId: string,
  topicText: string,
  maxCount = 5,
): RelatedCourseItem[] {
  const catalog = BRAND_COURSE_CATALOG[String(brandId || '').toLowerCase()];
  if (!catalog || catalog.length === 0) return [];
  const hay = String(topicText || '').toLowerCase();
  const scored = catalog.map((course, idx) => {
    const score = course.keywords.reduce((acc, kw) => (hay.includes(kw) ? acc + 2 : acc), 0);
    return { course, score, idx };
  });
  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
  return scored.slice(0, Math.max(1, Math.min(5, maxCount))).map((s) => s.course);
}

/** Appends or inserts a clean Related Courses section (up to 5 courses) inside Markdown if not already present. */
export function injectRelatedCoursesMarkdown(
  markdown: string,
  brandId: string,
  topicText: string,
  maxCount = 5,
): string {
  const md = String(markdown || '').trim();
  if (!md || /##\s+Related Courses/i.test(md)) return md;
  const picks = pickRelatedCoursesForArticle(brandId, `${topicText}\n${md}`, maxCount);
  if (picks.length === 0) return md;

  const heading = brandId === 'nerdit' ? '## Related Courses on NerdIT (Free to Start)' : '## Related Courses at Future Vision Computers (Up to 5 Tracks)';
  const section = [
    heading,
    '',
    ...picks.map((c) => `- **[${c.title}](${c.url})** — ${c.note}`),
  ].join('\n');

  const faqMatch = md.match(/\n(##\s+(?:Frequently Asked Questions|FAQ|Common Questions))/i);
  if (faqMatch && typeof faqMatch.index === 'number') {
    return `${md.slice(0, faqMatch.index).trim()}\n\n${section}\n${md.slice(faqMatch.index)}`;
  }
  return `${md}\n\n${section}`;
}

/** Extracts the clean opening section (~maxWords) for excerpt syndication (WordPress/Blogger/Tumblr/Telegraph). */
export function extractArticleOpeningMarkdown(markdown: string, maxWords = 240): string {
  const blocks = String(markdown || '')
    .trim()
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  const picked: string[] = [];
  let count = 0;
  for (const block of blocks) {
    const words = block.split(/\s+/).filter(Boolean).length;
    if (picked.length > 0 && count + words > maxWords) break;
    picked.push(block);
    count += words;
    if (count >= maxWords) break;
  }
  return picked.join('\n\n') || String(markdown || '').slice(0, 1200);
}

export interface ArticleSyndicationKit {
  target: ArticleSyndicationTarget;
  canonicalUrl: string;
  trackedUrl: string;
  coverImageUrl?: string;
  summary: string;
  tags: string[];
  fullMarkdown: string;
  excerptMarkdown: string;
  excerptHtml: string;
  composeUrl: string;
}

/** Builds clean canonical + UTM-tracked markdown/HTML kit matching NERDIT cross-poster rules. */
export function buildArticleSyndicationKit(
  article: Pick<BrandArticle, 'title' | 'slug' | 'markdown' | 'targetKeyword' | 'secondaryKeywords' | 'canonicalUrl' | 'coverImageUrl'>,
  brand: Pick<BrandProfile, 'name' | 'website'>,
  target: ArticleSyndicationTarget,
): ArticleSyndicationKit {
  const slug = article.slug || toSlug(article.title) || 'guide';
  const baseSite = String(brand.website || 'https://futurevisioncomputers.com').replace(/\/+$/, '');
  const canonicalUrl = (article.canonicalUrl || `${baseSite}/blog/${slug}`).trim();
  const sep = canonicalUrl.includes('?') ? '&' : '?';
  const trackedUrl = `${canonicalUrl}${sep}utm_source=${encodeURIComponent(target)}&utm_medium=syndication&utm_campaign=${encodeURIComponent(slug)}`;
  const summary = extractArticleSummary(article);
  const tags = [article.targetKeyword, ...(article.secondaryKeywords || [])]
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .slice(0, 5);

  const attributionMd = `\n\n---\n\n*Originally published on **${brand.name}**: [Read the full guide](${trackedUrl})*`;
  const openingMd = extractArticleOpeningMarkdown(article.markdown, 240);
  const excerptMarkdown = `${openingMd}\n\n**Read the full guide on ${brand.name}:** [${article.title}](${trackedUrl})`;
  const fullMarkdown = `${String(article.markdown || '').trim()}${attributionMd}`;

  const coverHtml = article.coverImageUrl
    ? `<p><img src="${escapeSyndicationHtml(article.coverImageUrl)}" alt="${escapeSyndicationHtml(article.title)}" style="max-width:100%;height:auto;" /></p>\n`
    : '';
  const openingHtml = markdownToSafeHtml(openingMd);
  const excerptHtml = `${coverHtml}${openingHtml}\n<p><strong>Read the full guide on ${escapeSyndicationHtml(brand.name)}:</strong> <a href="${escapeSyndicationHtml(trackedUrl)}" rel="noopener">${escapeSyndicationHtml(trackedUrl)}</a></p>`;

  return {
    target,
    canonicalUrl,
    trackedUrl,
    ...(article.coverImageUrl ? { coverImageUrl: article.coverImageUrl } : {}),
    summary,
    tags,
    fullMarkdown,
    excerptMarkdown,
    excerptHtml,
    composeUrl: ARTICLE_SYNDICATION_META[target].composeUrl,
  };
}
