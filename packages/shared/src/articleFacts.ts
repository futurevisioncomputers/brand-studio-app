import type { BrandArticle, BrandProfile } from './types';

/**
 * Pure numeric fact-guard ported cleanly from NERDIT's Article Studio fact check:
 * Every money figure, percentage, year, or entity count in an article's title or body
 * must be backed by either the brand's owner-approved facts list (`brand.approvedFacts`)
 * or a saved `researchSources` quote on the article itself.
 */
const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;
const DASH = String.raw`\s?(?:–|—|-|\bto\b)\s?`;
const RANGE = String.raw`${NUM}(?:${DASH}${NUM})?`;
const MONEY_PREFIX = String.raw`(?:₹|\bRs\.?|\bINR|\$)`;
const MONEY_SUFFIX = String.raw`(?:lakhs?|crores?|LPA|k)\b`;
const COUNT_NOUNS =
  'people|jobs|companies|students|professionals|employers|employees|learners|users|roles|openings|vacancies' +
  '|developers|engineers|candidates|members|customers|graduates|freshers|hires|analysts|workers|businesses|centres|centers|projects|hours|modules';

const FACT_RE = new RegExp(
  [
    String.raw`${MONEY_PREFIX}\s?${RANGE}(?:\s?${MONEY_SUFFIX})?`,
    String.raw`(?<![\d.])${RANGE}\s?${MONEY_SUFFIX}`,
    String.raw`(?<![\d.])${RANGE}\s?(?:%|percent\b)`,
    String.raw`(?<![\d.,])\b(?:19|20)\d{2}\b(?![.,]\d)`,
    String.raw`(?<![\d.])${NUM}(?:\s(?:million|billion|thousand))?\+?\s(?:${COUNT_NOUNS})\b`,
    String.raw`(?<![\d.])${NUM}\s(?:million|billion)\b`,
    String.raw`(?<![\w.])\d+(?:\.\d+)?x\b`,
  ].join('|'),
  'g',
);

const BARE_CELL_RE = new RegExp(String.raw`^\s*${RANGE}\s*$`);
const TABLE_ROW_RE = /^\s*\|/;
const TABLE_RULE_RE = /^\s*\|?\s*:?-{2,}/;
const LIST_MARK_RE = /^\s*(?:\d+[.)]|[-*+])\s+/;
const URL_RE = /https?:\/\/\S+/g;

export type FactUnit = 'money' | 'percent' | 'year' | 'count';

export interface FactNumber {
  snippet: string;
  numbers: string[];
  unit: FactUnit;
}

export interface ArticleFactCheckResult {
  state: 'ready' | 'held';
  problems: string[];
  reason?: string;
}

const digitsOf = (s: string): string[] =>
  (s.match(new RegExp(NUM, 'g')) || []).map((n) => n.replace(/,/g, ''));

function unitOf(snippet: string): FactUnit {
  if (/₹|\bRs\b|\bINR\b|\$|lakh|crore|LPA|\dk\b/i.test(snippet)) return 'money';
  if (/%|percent/i.test(snippet)) return 'percent';
  if (/^(?:19|20)\d{2}$/.test(snippet)) return 'year';
  return 'count';
}

function tableUnit(header: string): FactUnit {
  if (/₹|\bRs\b|INR|lakh|crore|LPA|salary|ctc|\bpay\b|package|fee|price/i.test(header)) return 'money';
  if (/%|percent/i.test(header)) return 'percent';
  return 'count';
}

function proseLines(markdown: string): string[] {
  return String(markdown || '')
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/~~~[\s\S]*?~~~/g, '\n')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/<https?:[^>\s]+>/g, ' ')
    .replace(URL_RE, ' ')
    .split('\n')
    .map((line) => line.replace(LIST_MARK_RE, ''));
}

function scanFacts(text: string, out: FactNumber[]): void {
  for (const m of text.matchAll(FACT_RE)) {
    const snippet = m[0].trim();
    const numbers = digitsOf(snippet);
    if (numbers.length > 0) out.push({ snippet, numbers, unit: unitOf(snippet) });
  }
}

/** Extracts every numeric fact in reading order (prose + markdown tables). */
export function extractArticleFactNumbers(markdown: string): FactNumber[] {
  const out: FactNumber[] = [];
  let header: string | null = null;
  let inTable = false;
  for (const line of proseLines(markdown)) {
    if (!TABLE_ROW_RE.test(line)) {
      inTable = false;
      header = null;
      scanFacts(line, out);
      continue;
    }
    if (!inTable) {
      inTable = true;
      header = line;
    }
    if (TABLE_RULE_RE.test(line)) continue;
    for (const cell of line.split('|').slice(1, -1)) {
      if (BARE_CELL_RE.test(cell)) {
        out.push({ snippet: cell.trim(), numbers: digitsOf(cell), unit: tableUnit(header || '') });
      } else {
        scanFacts(cell, out);
      }
    }
  }
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function backedIn(hay: string, n: string, unit: FactUnit): boolean {
  const num = String.raw`(?<!\d)(?<!\d\.)${escapeRe(n)}(?!\.?\d)`;
  const rangeTail = String.raw`(?:${DASH}${NUM})?`;
  if (unit === 'money') {
    return (
      new RegExp(String.raw`${MONEY_PREFIX}\s?(?:${NUM}${DASH})?${num}`, 'i').test(hay) ||
      new RegExp(String.raw`${num}${rangeTail}\s?${MONEY_SUFFIX}`, 'i').test(hay)
    );
  }
  if (unit === 'percent') return new RegExp(String.raw`${num}${rangeTail}\s?(?:%|percent\b)`, 'i').test(hay);
  return new RegExp(num).test(hay);
}

/** Returns unsourced numeric snippets found in `markdown` relative to `allowedTexts`. */
export function findUnsourcedFactSnippets(markdown: string, allowedTexts: readonly string[]): string[] {
  const hay = allowedTexts.join('\n').replace(URL_RE, ' ').replace(/(\d),(?=\d)/g, '$1');
  const problems: string[] = [];
  for (const f of extractArticleFactNumbers(markdown)) {
    if (!f.numbers.every((n) => backedIn(hay, n, f.unit)) && !problems.includes(f.snippet)) {
      problems.push(f.snippet);
    }
  }
  return problems;
}

/** Normalizes owner-approved fact lines (max 200 lines x 300 chars). */
export function cleanApprovedFactLines(input: unknown): string[] {
  const raw = typeof input === 'string' ? input.split(/\r?\n/) : Array.isArray(input) ? input.map(String) : [];
  const out: string[] = [];
  for (const line of raw) {
    const clean = line.trim().slice(0, 300);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length === 200) break;
  }
  return out;
}

/** Checks an article's title + markdown against the brand's approved facts + cited source quotes. */
export function evaluateBrandArticleFacts(
  article: Pick<BrandArticle, 'title' | 'markdown' | 'researchSources'>,
  brand: Pick<BrandProfile, 'approvedFacts'>,
): ArticleFactCheckResult {
  const approvedFacts = brand.approvedFacts ?? [];
  const sourceQuotes = (article.researchSources ?? []).map((s) => s.quote).filter(Boolean);
  // Only enforce the numeric allowlist when the brand configures approved facts OR has research quotes.
  if (approvedFacts.length === 0 && sourceQuotes.length === 0) {
    return { state: 'ready', problems: [] };
  }
  const text = `${article.title || ''}\n\n${article.markdown || ''}`;
  const problems = findUnsourcedFactSnippets(text, [...approvedFacts, ...sourceQuotes]);
  if (problems.length === 0) return { state: 'ready', problems: [] };
  const shown = problems
    .slice(0, 3)
    .map((p) => `"${p}"`)
    .join(', ');
  const more = problems.length > 3 ? ` +${problems.length - 3} more` : '';
  return {
    state: 'held',
    problems,
    reason: `Unsourced numeric claims: ${shown}${more}`,
  };
}
