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

/** The AI tools the PC writer can use; anything else is dropped from the failure record. */
const WRITER_TOOL_NAMES: Record<string, string> = { gemini: 'Gemini CLI', claude: 'Claude Code', codex: 'Codex CLI' };

/** The longest error kept on the brand and quoted in the mail. */
export const WRITER_ERROR_MAX = 300;
/** The older PC writer cut every error at exactly this length, often mid-word. */
const LEGACY_PC_CUT = 200;

/** Terminal noise the AI tools print before the real error (Gemini CLI's 256-colour warning). */
const TERMINAL_NOISE = [
  /warning:\s*256-colou?r support not detected\.?/gi,
  /using a terminal with at least 256-colou?r support is recommended for a better visual experience\.?/gi,
  /warning:\s*true ?colou?r support not detected\.?/gi,
];

/** Cuts at a word boundary and marks the cut, so a mail never ends mid-word. */
function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const space = head.lastIndexOf(' ');
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s.,:;-]+$/, '')}…`;
}

/**
 * The PC writer's error as the owner should read it: colour codes and the terminal's 256-colour warning removed,
 * one line, and cut at a word (fix for the Dec 17 mail that ended "This client is no lo").
 */
export function cleanWriterError(raw: unknown, max = WRITER_ERROR_MAX): string {
  const text = String(raw ?? '');
  // An older PC writer sent at most 200 characters, cut wherever they ended.
  const wasCut = text.length === LEGACY_PC_CUT && !/\s$/.test(text);
  let cleaned = text
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');
  for (const re of TERMINAL_NOISE) cleaned = cleaned.replace(re, ' ');
  cleaned = cleaned.replace(/[<>]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'no error text';
  if (wasCut) {
    // Drop the half word the old cut left, and show that the text goes on.
    const space = cleaned.lastIndexOf(' ');
    const whole = space > 0 ? cleaned.slice(0, space).replace(/[\s.,:;-]+$/, '') : cleaned;
    return cutAtWord(`${whole}…`, max);
  }
  return cutAtWord(cleaned, max);
}

/** The AI tool's name for the mail, or '' when the PC did not say. */
export function writerToolName(tool: unknown): string {
  return WRITER_TOOL_NAMES[String(tool || '').trim().toLowerCase()] || '';
}

/** Only the known tool ids are stored. */
export function cleanWriterTool(tool: unknown): string | undefined {
  const id = String(tool || '').trim().toLowerCase();
  return WRITER_TOOL_NAMES[id] ? id : undefined;
}

/** Where the PC writer failed: the AI tool writing, or Brand Studio saving. Older PC writers do not say. */
export type WriterFailureStage = 'write' | 'save';

export function cleanWriterStage(stage: unknown): WriterFailureStage | undefined {
  return stage === 'write' || stage === 'save' ? stage : undefined;
}

export type WriterFailureKind =
  /** Nothing reported and the PC was not seen today. */
  | 'offline'
  /** The PC checked in today but the daily writer never reported. */
  | 'writer_did_not_run'
  /** Google retired Gemini CLI's free "Sign in with Google" (18 June 2026). */
  | 'gemini_login_retired'
  /** The AI tool's sign-in or account was refused. */
  | 'sign_in'
  /** The article was written, but Brand Studio did not save it (too short, template text). */
  | 'save_refused'
  /** The AI tool's usage limit or quota. */
  | 'limit'
  /** No AI tool installed on the PC. */
  | 'no_tool'
  /** Every planned topic was used in the last 60 days. */
  | 'no_topic'
  | 'other';

const GEMINI_LOGIN_RETIRED_RE = /IneligibleTierError|no longer supported for Gemini Code Assist|This client is no lo/i;
const SIGN_IN_RE =
  /error authenticating|authenticat(?:e|ion) (?:required|failed)|not (?:logged|signed) in|please (?:log|sign) ?in|login required|unauthori[sz]ed|invalid[_ ]?api[_ ]?key|api key (?:not valid|is invalid|missing)|invalid[_ ]?grant|token (?:has )?expired|credentials? (?:expired|invalid|not found)|permission[_ ]?denied|not eligible/i;
const LIMIT_RE =
  /\b429\b|rate[_ ]?limit|usage[_ ]?limit|token[_ ]?limit|weekly limit|daily limit|hit your limit|limit reached|quota|credit[_ ]?balance|out of credits|insufficient_quota|resource_exhausted|too many requests/i;
const NO_TOOL_RE = /no local ai cli|ENOENT|not recognized as an internal or external command|command not found/i;
const NO_TOPIC_RE = /^No fresh topic/i;

/** What today's failure was, from the recorded error (or its absence and whether the PC checked in today). */
export function classifyWriterFailure(
  error: string | undefined,
  pcSeenToday: boolean,
  stage?: WriterFailureStage,
): WriterFailureKind {
  if (!error) return pcSeenToday ? 'writer_did_not_run' : 'offline';
  if (NO_TOPIC_RE.test(error)) return 'no_topic';
  if (stage === 'save') return 'save_refused';
  if (GEMINI_LOGIN_RETIRED_RE.test(error)) return 'gemini_login_retired';
  if (SIGN_IN_RE.test(error)) return 'sign_in';
  if (LIMIT_RE.test(error)) return 'limit';
  if (NO_TOOL_RE.test(error)) return 'no_tool';
  return 'other';
}

/** The few words after the brand name in the mail's subject. */
const SUBJECT_CAUSE: Record<WriterFailureKind, string> = {
  offline: 'the PC or the CLI Bridge was offline',
  writer_did_not_run: 'the daily writer did not run on the PC',
  gemini_login_retired: "Gemini CLI's sign-in no longer works",
  sign_in: "the AI tool's sign-in was refused",
  save_refused: 'Brand Studio did not save the written article',
  limit: 'the AI tool hit its usage limit',
  no_tool: 'no AI tool is installed on the PC',
  no_topic: 'no fresh topic is left',
  other: 'the AI tool on the PC failed',
};

export interface OfflineMailInput {
  failure: BrandProfile['dailyWriterFailure'];
  /** `system/pcBridge.seenAt`: the PC helper's last check-in. */
  pcSeenAt?: string;
}

function todaysFailure(failure: BrandProfile['dailyWriterFailure'], today: string) {
  return failure && failure.day === today ? failure : undefined;
}

function pcSeenOn(pcSeenAt: string | undefined, today: string): string | null {
  if (!pcSeenAt) return null;
  const ist = istDayAndTime(pcSeenAt);
  return ist && ist.dateKey === today ? ist.hhmm : null;
}

/** The kind of today's failure, used by the subject and the body alike. */
export function offlineMailKind(input: OfflineMailInput, nowIso: string): WriterFailureKind {
  const today = istKey(nowIso);
  const failure = todaysFailure(input.failure, today);
  return classifyWriterFailure(failure?.error, pcSeenOn(input.pcSeenAt, today) !== null, failure?.stage);
}

/** The 13:00 IST mail's subject, naming the real cause. */
export function offlineMailSubject(brand: Pick<BrandProfile, 'name'>, input: OfflineMailInput, nowIso: string): string {
  return `Today's ${brand.name} article was not written: ${SUBJECT_CAUSE[offlineMailKind(input, nowIso)]}`;
}

/** The owner's 13:00 IST mail: the real cause, the plain fix, and the AI tool's own words. */
export function offlineMailLines(brand: Pick<BrandProfile, 'name'>, input: OfflineMailInput, nowIso: string): string[] {
  const today = istKey(nowIso);
  const failure = todaysFailure(input.failure, today);
  const seenAt = pcSeenOn(input.pcSeenAt, today);
  const kind = classifyWriterFailure(failure?.error, seenAt !== null, failure?.stage);
  const tool = writerToolName(failure?.tool) || (kind === 'gemini_login_retired' ? 'Gemini CLI' : 'the AI tool on the PC');
  const pcOn = 'The PC was on and the daily writer ran';
  const lines: string[] = [];
  switch (kind) {
    case 'offline':
      lines.push(
        `Today's ${brand.name} article was not written: the PC or the CLI Bridge was offline. The PC did not check in today and the daily writer did not report.`,
        'To fix: check that the PC is on, logged in, and that the CLI Bridge is running.',
      );
      break;
    case 'writer_did_not_run':
      lines.push(
        `Today's ${brand.name} article was not written. The PC was online (last check-in ${seenAt} IST), but the daily writer did not report today.`,
        'To fix: check that the daily writer task is scheduled on the PC and ran after 11:00 IST.',
      );
      break;
    case 'gemini_login_retired':
      lines.push(
        `Today's ${brand.name} article was not written. ${pcOn}, but Gemini CLI refused its sign-in.`,
        `Google stopped Gemini CLI's free "Sign in with Google" for personal accounts on 18 June 2026, so signing in again will not fix it.`,
        'To fix: install and sign in to Claude Code or Codex CLI on the PC (the writer switches to whichever works), or give Gemini CLI a paid Gemini API key.',
      );
      break;
    case 'sign_in':
      lines.push(
        `Today's ${brand.name} article was not written. ${pcOn}, but ${tool} could not sign in to its account.`,
        `To fix: on the PC, update ${tool}, open it once and sign in again, or give it an API key.`,
      );
      break;
    case 'save_refused':
      lines.push(
        `Today's ${brand.name} article was not written. ${pcOn} and wrote it, but Brand Studio did not save it (reason below).`,
        'To fix: run the writer again on the PC.',
      );
      break;
    case 'limit':
      lines.push(
        `Today's ${brand.name} article was not written. ${pcOn}, but ${tool} hit its usage limit.`,
        'To fix: wait for the limit to reset and run the writer again, or sign in to a second AI tool on the PC (Claude Code, Codex CLI or Gemini CLI) so the writer can switch.',
      );
      break;
    case 'no_tool':
      lines.push(
        `Today's ${brand.name} article was not written. ${pcOn}, but no AI tool was found on the PC.`,
        'To fix: install and sign in to Claude Code, Codex CLI or Gemini CLI on the PC.',
      );
      break;
    case 'no_topic':
      lines.push(
        `Today's ${brand.name} article was not written: every planned topic was used in the last 60 days.`,
        'To fix: add new topics in Settings.',
      );
      break;
    default:
      lines.push(
        `Today's ${brand.name} article was not written. ${pcOn}, but ${tool} failed while writing.`,
        'To fix: open the CLI Bridge on the PC to see the full error, then run the writer again.',
      );
  }
  if (failure && kind !== 'no_topic') {
    const tries = `${failure.count} ${failure.count === 1 ? 'try' : 'tries'} today`;
    const from = kind === 'save_refused' ? 'Brand Studio' : tool;
    lines.push(`Last error from ${from} (${tries}): ${cleanWriterError(failure.error)}`);
  }
  lines.push('Or write today\'s article by hand in Articles.');
  return lines;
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
