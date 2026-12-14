/**
 * Fix 53 (owner 2026-12-12): no cloud AI writing. The daily article comes from the owner's PC writer
 * (`apps/cli-bridge/src/nightly-articles.mjs`), which asks for today's plan and saves each article here with its own
 * token. The owner gets one mail per brand per IST day when the PC did not write it by 12:00 IST.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BRAND_COURSE_CATALOG,
  articleCoverRequest,
  cleanMadeByTool,
  evaluateBrandArticleFacts,
  injectRelatedCoursesMarkdown,
  istDayAndTime,
  sanitizeBannedText,
  toIstIsoString,
  toSlug,
  type BrandArticle,
  type BrandProfile,
  type DesignRequest,
} from '@brand-studio/shared';
import { dailyArticleTopicPool, nextScheduleSlots, type SheetBriefRow } from './googleWorkspace';

/** `createdBy` of every article the PC writer saves. */
export const LOCAL_WRITER = 'local-daily-writer';
/** From this IST hour the owner is told that today's article is missing. */
export const OFFLINE_MAIL_HOUR_IST = 13;
/** Fix 53: a daily topic is never used again within this many days. */
export const TOPIC_REST_DAYS = 60;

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
  /** Owner 2026-12-14: the PC tool that wrote it (claude, codex, gemini); unknown names are dropped. */
  generatedBy?: string;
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
  const generatedBy = cleanMadeByTool(input.generatedBy);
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
    ...(generatedBy ? { generatedBy } : {}),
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
  /** The brand's own courses or products to link (never another brand's). */
  courses: string[];
  /** Fix 53: the brand's colours for the animated visuals the PC records. */
  colors: { primary: string; accent: string };
}

type ExistingArticle = Pick<BrandArticle, 'title' | 'slug' | 'targetKeyword' | 'createdAt'>;

/**
 * Today's topic from the brand's content plan: a topic never used first, else the one rested longest, and never one
 * used in the last 60 days (null then: the owner adds topics).
 */
export function freshDailyTopic(brand: BrandProfile, existing: readonly ExistingArticle[], nowIso: string): string | null {
  const cutoff = Date.parse(nowIso) - TOPIC_REST_DAYS * 24 * 60 * 60 * 1000;
  let rested: { topic: string; lastUsed: number } | null = null;
  for (const topic of dailyArticleTopicPool(brand)) {
    const key = toSlug(topic);
    const uses = existing.filter((a) =>
      [toSlug(a.title), toSlug(a.targetKeyword), toSlug(String(a.slug || '').replace(/-\d{8}$/, ''))].includes(key),
    );
    if (uses.length === 0) return topic;
    const lastUsed = Math.max(...uses.map((a) => Date.parse(a.createdAt) || 0));
    if (lastUsed < cutoff && (!rested || lastUsed < rested.lastUsed)) rested = { topic, lastUsed };
  }
  return rested?.topic ?? null;
}

/** Today's work for the PC writer: active brands with the daily article on, nothing saved today, a fresh topic. */
export function dailyWriterPlan(
  brands: readonly BrandProfile[],
  existingByBrand: ReadonlyMap<string, readonly ExistingArticle[]>,
  savedToday: ReadonlySet<string>,
  nowIso: string,
): { briefs: DailyWriterBrief[]; noFreshTopic: string[] } {
  const briefs: DailyWriterBrief[] = [];
  const noFreshTopic: string[] = [];
  for (const b of brands) {
    if (!b.active || !b.autoGenerateDailyArticle || savedToday.has(b.id)) continue;
    const title = freshDailyTopic(b, existingByBrand.get(b.id) ?? [], nowIso);
    if (!title) {
      noFreshTopic.push(b.id);
      continue;
    }
    briefs.push({
      brandId: b.id,
      brandName: b.name,
      industry: b.industryLabel,
      ...(b.website ? { website: b.website } : {}),
      title,
      kind: 'career roadmap',
      targetKeyword: title,
      minWords: b.creative.rulebook.articles.minWords || 600,
      maxWords: b.creative.rulebook.articles.maxWords || 1400,
      courses: (BRAND_COURSE_CATALOG[b.id] ?? []).map((c) => c.title),
      colors: { primary: b.creative.primaryColor, accent: b.creative.accentColor },
    });
  }
  return { briefs, noFreshTopic };
}

/** Fix 53: the cover-only Canva PC job for an article the PC saved: tied by id, so it is made once and lands on that article. */
export function dailyArticleCoverRequest(
  article: Pick<BrandArticle, 'id' | 'brandId' | 'title' | 'targetKeyword' | 'scheduledPublishAt'>,
  nowIso: string,
): DesignRequest {
  return articleCoverRequest(
    article.brandId,
    { id: article.id, title: article.title, targetKeyword: article.targetKeyword, scheduledAt: article.scheduledPublishAt },
    LOCAL_WRITER,
    nowIso,
  );
}

/**
 * Scheduler 3B (fix 53): each ready Sheet brief becomes a design request waiting for the PC, carrying the brief.
 * The cloud writes no post text; on the PC the CLI writes the captions and the Canva PC job makes the media.
 */
export function sheetBriefsToDesignRequests(brand: BrandProfile, rows: readonly SheetBriefRow[], nowIso: string): DesignRequest[] {
  const slots = rows.length > 0 ? nextScheduleSlots(brand, rows.length, nowIso) : [];
  return rows.map((row, i) => ({
    id: `dr-sheet-${brand.id}-r${row.rowNumber}-${toSlug(row.topic).slice(0, 32) || 'brief'}`,
    brandId: brand.id,
    topic: row.topic,
    format: row.format,
    targetKeyword: row.keyword || row.topic,
    ...(row.audioCue ? { audioCue: row.audioCue } : {}),
    ...(row.mediaUrl ? { mediaUrl: row.mediaUrl } : {}),
    status: 'waiting_for_pc',
    scheduledAt: toIstIsoString(row.scheduledAtRaw) || slots[i],
    source: 'sheet_brief',
    createdBy: 'scheduler-sheet-briefs',
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}

/** The owner's 13:00 IST mail: what happened, and today's PC writer failures if any. */
export function offlineMailLines(
  brand: Pick<BrandProfile, 'name'>,
  failure: BrandProfile['dailyWriterFailure'],
  nowIso: string,
): string[] {
  const today = istKey(nowIso);
  return [
    `Today's ${brand.name} article was not written: the PC or the CLI Bridge was offline.`,
    ...(failure && failure.day === today
      ? [`The PC writer tried ${failure.count} ${failure.count === 1 ? 'time' : 'times'} today. Last error: ${failure.error}`]
      : []),
    'The daily writer runs on the PC from 11:00 IST. Check that the PC is on and logged in, or write the article by hand in Articles.',
  ];
}

/** The scheduler's "today's article was not written" mail: from 13:00 IST (fix 55), once per brand per IST day. */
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

/** Fix 53 part 5: the owner gets ONE mail per IST day while designs wait for Canva, and none when nothing waits. */
export function canvaWaitingMailDue(
  lastDayKey: string | undefined,
  waitingCount: number,
  nowIso: string,
): { send: boolean; dayKey: string } {
  const c = claimDailyOnce(lastDayKey, nowIso);
  return { send: waitingCount > 0 && c.claim, dayKey: c.dayKey };
}
