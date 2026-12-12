/**
 * Fix 53 (owner 2026-12-12): no cloud AI writing. The daily article comes from the owner's PC writer
 * (`apps/cli-bridge/src/nightly-articles.mjs`), which asks for today's plan and saves each article here with its own
 * token. The owner gets one mail per brand per IST day when the PC did not write it by 12:00 IST.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  evaluateBrandArticleFacts,
  injectRelatedCoursesMarkdown,
  istDayAndTime,
  sanitizeBannedText,
  toIstIsoString,
  toSlug,
  type BrandArticle,
  type BrandProfile,
} from '@brand-studio/shared';
import { pickNextDailyArticleTopic } from './googleWorkspace';

/** `createdBy` of every article the PC writer saves. */
export const LOCAL_WRITER = 'local-daily-writer';
/** From this IST hour the owner is told that today's article is missing. */
export const OFFLINE_MAIL_HOUR_IST = 12;

/** A new PC writer token. Shown once; only its hash is stored (`systemSecrets/cliBridge`). */
export function newBridgeToken(): string {
  return `bsw_${randomBytes(32).toString('hex')}`;
}

export function hashBridgeToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Constant-time check of a presented token against the stored hash. */
export function bridgeTokenMatches(token: string, storedHash: string): boolean {
  if (!token || !storedHash) return false;
  const a = Buffer.from(hashBridgeToken(token), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

const istKey = (nowIso: string) => istDayAndTime(nowIso)?.dateKey || nowIso.slice(0, 10);

/** One local article per brand per IST day: a fixed id makes a second save of the same day a no-op. */
export function localDailyArticleId(brandId: string, istDateKey: string): string {
  return `art-daily-${brandId}-${istDateKey.replace(/-/g, '')}`;
}

/** The body the removed cloud fallback (and the old demo filler) produced. Never saved as an article. */
export function isTemplateArticleBody(markdown: string): boolean {
  const md = String(markdown || '');
  return (
    (/^##\s+Key Highlights\s*$/m.test(md) && /Built specifically around/i.test(md)) ||
    /Practical guide covering \*\*/.test(md)
  );
}

const countWords = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

/** Why a PC-written article cannot be saved, or null when it can. */
export function checkLocalArticle(brand: BrandProfile, input: { title?: string; markdown?: string }): string | null {
  const title = String(input.title || '').trim();
  const markdown = String(input.markdown || '');
  if (!title) return 'Title is missing.';
  if (isTemplateArticleBody(markdown)) return 'Template text is never saved as an article.';
  const min = brand.creative.rulebook.articles.minWords || 600;
  const n = countWords(markdown);
  if (n < min) return `Too short: ${n} words, ${brand.name} needs at least ${min}.`;
  return null;
}

/** The brand's daily slot today, or tomorrow when today's has passed. */
export function nextDailySlot(brand: Pick<BrandProfile, 'dailyArticleTimeIst'>, nowIso: string): string {
  const hhmm = /^\d{2}:\d{2}$/.test(brand.dailyArticleTimeIst || '') ? brand.dailyArticleTimeIst! : '10:00';
  const today = istKey(nowIso);
  const todaySlot = toIstIsoString(`${today}T${hhmm}:00`) || nowIso;
  if (Date.parse(todaySlot) > Date.parse(nowIso)) return todaySlot;
  const tomorrow = istKey(new Date(Date.parse(todaySlot) + 86_400_000).toISOString());
  return toIstIsoString(`${tomorrow}T${hhmm}:00`) || todaySlot;
}

export interface LocalArticleInput {
  title: string;
  markdown: string;
  kind?: string;
  targetKeyword?: string;
  secondaryKeywords?: string[];
}

/** The proposed article the PC writer saves: the brand's own related courses only, waiting for approval. */
export function buildLocalDailyArticle(brand: BrandProfile, input: LocalArticleInput, nowIso: string): BrandArticle {
  const today = istKey(nowIso);
  const title = sanitizeBannedText(input.title.trim(), brand.creative.bannedPhrases);
  const keyword = (input.targetKeyword || title).trim();
  const markdown = injectRelatedCoursesMarkdown(
    sanitizeBannedText(input.markdown.trim(), brand.creative.bannedPhrases),
    brand.id,
    `${title} ${keyword}`,
    5,
  );
  const researchSources = brand.website ? [{ url: brand.website, quote: `${brand.name} official reference` }] : [];
  const facts = evaluateBrandArticleFacts({ title, markdown, researchSources }, brand);
  return {
    id: localDailyArticleId(brand.id, today),
    brandId: brand.id,
    title,
    slug: `${toSlug(title)}-${today.replace(/-/g, '')}`,
    kind: input.kind || 'career roadmap',
    targetKeyword: keyword,
    secondaryKeywords: Array.isArray(input.secondaryKeywords) ? input.secondaryKeywords.map(String).slice(0, 6) : [],
    researchSources,
    markdown,
    factCheckStatus: facts.state,
    ...(facts.problems.length > 0 ? { factCheckProblems: facts.problems } : {}),
    status: 'proposed',
    scheduledPublishAt: nextDailySlot(brand, nowIso),
    rulebookVersion: brand.creative.rulebook.version,
    syndicationLinks: {},
    createdBy: LOCAL_WRITER,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface DailyWriterBrief {
  brandId: string;
  brandName: string;
  industry: string;
  website?: string;
  title: string;
  kind: string;
  targetKeyword: string;
  minWords: number;
  maxWords: number;
}

/** Today's work for the PC writer: active brands with the daily article on and nothing saved today. */
export function dailyWriterPlan(
  brands: readonly BrandProfile[],
  existingByBrand: ReadonlyMap<string, readonly Pick<BrandArticle, 'title' | 'slug' | 'targetKeyword' | 'createdAt'>[]>,
  savedToday: ReadonlySet<string>,
): DailyWriterBrief[] {
  return brands
    .filter((b) => b.active && b.autoGenerateDailyArticle && !savedToday.has(b.id))
    .map((b) => {
      const title = pickNextDailyArticleTopic(b, existingByBrand.get(b.id) ?? []);
      return {
        brandId: b.id,
        brandName: b.name,
        industry: b.industryLabel,
        ...(b.website ? { website: b.website } : {}),
        title,
        kind: 'career roadmap',
        targetKeyword: title,
        minWords: b.creative.rulebook.articles.minWords || 600,
        maxWords: b.creative.rulebook.articles.maxWords || 1400,
      };
    });
}

/** The scheduler's "today's article was not written" mail: from 12:00 IST, once per brand per IST day. */
export function offlineMailDue(
  brand: Pick<BrandProfile, 'active' | 'autoGenerateDailyArticle' | 'bridgeOfflineMailSentAt'>,
  localArticleExists: boolean,
  nowIso: string,
): boolean {
  if (!brand.active || !brand.autoGenerateDailyArticle || localArticleExists) return false;
  const ist = istDayAndTime(nowIso);
  if (!ist || Number(ist.hhmm.slice(0, 2)) < OFFLINE_MAIL_HOUR_IST) return false;
  return brand.bridgeOfflineMailSentAt !== ist.dateKey;
}

/** Once-per-IST-day claim (used inside a transaction on the brand doc). */
export function claimDailyOnce(lastDayKey: string | undefined, nowIso: string): { claim: boolean; dayKey: string } {
  const dayKey = istKey(nowIso);
  return { claim: lastDayKey !== dayKey, dayKey };
}
