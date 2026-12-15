// Weekly series (owner 2026-12-15): each recurring series has one Canva template the owner approved, fixed beats,
// and checks. The data is brand-studio-plugin/brands/<brandId>/series.json. One-off posts and article covers are
// not series: they keep the fresh-gallery-template rule.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const BRANDS_DIR = resolve(HERE, '..', '..', '..', '..', 'brand-studio-plugin', 'brands');

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const FORMATS = ['reel', 'carousel', 'feed', 'story'];
const CTAS = {
  save: 'ask people to save the post',
  share: 'ask people to send it to one kind of friend',
  comment_answer: 'ask one question people answer in the comments',
  link_in_bio: 'point to the link in bio',
};
const TEMPLATE_ID = /^(?:DA|EA)[A-Za-z0-9_-]{6,}$/;
const SAFE = { top: 150, bottom: 280, side: 108, width: 1080, height: 1920 };
const MIN_HOOK_PX = 45;

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${file} could not be read: ${err.message}`);
  }
}

/** The brand's series.json, or null when the brand has none. A broken file throws. */
export function loadSeriesKit(brandId, brandsDir = BRANDS_DIR) {
  if (!/^[a-z0-9-]{2,64}$/.test(String(brandId || ''))) return null;
  const file = resolve(brandsDir, brandId, 'series.json');
  return existsSync(file) ? readJson(file) : null;
}

/** The brand's banned phrases from brand.json (none when the brand has no kit). */
export function brandBannedPhrases(brandId, brandsDir = BRANDS_DIR) {
  if (!/^[a-z0-9-]{2,64}$/.test(String(brandId || ''))) return [];
  const file = resolve(brandsDir, brandId, 'brand.json');
  const list = existsSync(file) ? readJson(file)?.rules?.banned : [];
  return Array.isArray(list) ? list : [];
}

export function seriesKitErrors(kit) {
  const errors = [];
  const ids = new Set();
  for (const [key, t] of Object.entries(kit?.templates ?? {})) {
    if (t.templateId && !TEMPLATE_ID.test(t.templateId)) errors.push(`template ${key}: "${t.templateId}" is not a Canva ID`);
    if (t.approvedAt && !t.templateId) errors.push(`template ${key}: approved with no templateId`);
    if (!Array.isArray(t.size) || t.size.length !== 2) errors.push(`template ${key}: size is missing`);
    if (!Array.isArray(t.headlineWords) || t.headlineWords[0] > t.headlineWords[1]) errors.push(`template ${key}: headlineWords is wrong`);
  }
  for (const s of kit?.series ?? []) {
    if (!s.id || ids.has(s.id)) errors.push(`series "${s.id}": the id is missing or repeated`);
    ids.add(s.id);
    if (!kit.templates?.[s.template]) errors.push(`series ${s.id}: unknown template "${s.template}"`);
    if (!FORMATS.includes(s.format)) errors.push(`series ${s.id}: unknown format "${s.format}"`);
    if (!s.days?.length || s.days.some((d) => !DAYS.includes(d))) errors.push(`series ${s.id}: days are wrong`);
    if (!s.cta?.length || s.cta.some((c) => !CTAS[c])) errors.push(`series ${s.id}: calls to action are wrong`);
    if (!s.hookTypes?.length || !s.beats?.length) errors.push(`series ${s.id}: hookTypes and beats are required`);
    if (s.format === 'carousel' && !s.slides) errors.push(`series ${s.id}: slides are required`);
    if (s.format === 'reel' && !s.seconds) errors.push(`series ${s.id}: seconds are required`);
  }
  for (const s of kit?.series ?? []) {
    if (s.fallback && !ids.has(s.fallback)) errors.push(`series ${s.id}: unknown fallback "${s.fallback}"`);
  }
  if (ids.size === 0) errors.push('no series');
  return errors;
}

export function seriesForDay(kit, day) {
  return (kit?.series ?? []).filter((s) => s.days.includes(day));
}

function findSeries(kit, seriesId) {
  const series = (kit?.series ?? []).find((s) => s.id === seriesId);
  if (!series) throw new Error(`Unknown series "${seriesId}".`);
  const template = kit.templates?.[series.template];
  if (!template?.templateId || !template.approvedAt) throw new Error(`Series "${series.name}" has no approved template yet.`);
  return { series, template };
}

/** Every template an approved series owns: a one-off post may not use one. */
export function seriesTemplateIds(kit) {
  return Object.values(kit?.templates ?? {})
    .map((t) => t.templateId)
    .filter(Boolean);
}

const CLAIM = /(?:₹|Rs\.?\s?)\s?\d[\d,.]*|\d+(?:\.\d+)?\s?%/gi;
const FILE_WORD = /\b(?:file|pdf|template|sheet|guide|steps|notes)\b/i;
const SEND_WORD = /\b(?:we'?ll send|we will send|we'?ll dm|dm (?:you|mein)|bhej(?:enge|te)?|comment\s+["“']?[A-Z]{2,}["”']?\s+(?:for|and|to))\b/i;

/**
 * Checks one series post of a pack. `errors` stop the design; `warnings` are shown to the owner.
 * The design job records what the check cannot see: headline, hookType, cta, and textBoxes (Reels).
 */
export function checkSeriesPost(post, kit, { packDir = '', banned = [] } = {}) {
  let found;
  try {
    found = findSeries(kit, post?.seriesId);
  } catch (err) {
    return { errors: [err.message], warnings: [] };
  }
  const { series, template } = found;
  const errors = [];
  const warnings = [];
  const templateId = String(post.templateId || '').trim().replace(/^canva:/, '');
  if (templateId !== template.templateId) {
    errors.push(`${series.name} must use its approved template ${template.templateId}, not "${templateId || '(missing)'}".`);
  }
  if (post.format !== series.format) errors.push(`${series.name} is a ${series.format}, not a ${post.format || '(missing)'}.`);

  const headline = String(post.headline || '').trim();
  const words = headline.split(/\s+/).filter(Boolean).length;
  const [minW, maxW] = template.headlineWords;
  if (words < minW || words > maxW) errors.push(`The headline has ${words} words; ${series.name} needs ${minW} to ${maxW}.`);

  const media = Array.isArray(post.mediaFiles) ? post.mediaFiles : [];
  if (series.slides && (media.length < series.slides[0] || media.length > series.slides[1])) {
    errors.push(`${series.name} needs ${series.slides[0]} to ${series.slides[1]} slides; this pack has ${media.length}.`);
  }

  const captions = [post.instagramCaption, post.facebookText, post.linkedinText].map((c) => String(c || ''));
  const text = [post.title, headline, ...captions].join('\n');
  const flat = text.toLowerCase().replace(/\s+/g, ' ');
  for (const phrase of banned) {
    if (phrase && flat.includes(String(phrase).toLowerCase())) errors.push(`Banned phrase "${phrase}".`);
  }

  const cta = Array.isArray(post.cta) ? post.cta : [];
  if (cta.length !== 1) errors.push(`A post has exactly one call to action; this one lists ${cta.length}.`);
  else if (!series.cta.includes(cta[0])) errors.push(`"${cta[0]}" is not a call to action of ${series.name} (${series.cta.join(', ')}).`);

  if (series.format === 'reel' || series.format === 'story') {
    const boxes = Array.isArray(post.textBoxes) ? post.textBoxes : [];
    if (boxes.length === 0) errors.push('textBoxes are missing: record each text box so the safe zone can be checked.');
    for (const b of boxes) {
      const [x, y, w, h] = [b?.x, b?.y, b?.w, b?.h].map(Number);
      const inside =
        x >= SAFE.side && y >= SAFE.top && x + w <= SAFE.width - SAFE.side && y + h <= SAFE.height - SAFE.bottom;
      if (!inside) errors.push(`Text box "${b?.role || '?'}" is outside the safe zone.`); // also when a number is missing
      if (b?.role === 'hook' && !(Number(b.fontPx) >= MIN_HOOK_PX)) errors.push(`Hook text must be at least ${MIN_HOOK_PX} px.`);
    }
    if (boxes.length > 0 && series.format === 'reel' && !boxes.some((b) => b?.role === 'hook')) errors.push('No text box is marked as the hook.');
  }

  const promises = captions.some((c) => c.split('\n').some((line) => SEND_WORD.test(line) && FILE_WORD.test(line)));
  if (post.promisedFile) {
    const root = resolve(packDir || '.');
    const file = resolve(root, String(post.promisedFile));
    if (!file.startsWith(root + sep) || !existsSync(file)) errors.push(`The promised file "${post.promisedFile}" does not exist in the pack.`);
  } else if (promises) errors.push('The caption promises a file, but the pack has no promisedFile.');
  if ((promises || post.promisedFile) && !kit.dmActive) errors.push('The caption promises a file, but comment DMs are not switched on for this brand.');

  if (!post.claimSource) {
    const claims = [...new Set(text.match(CLAIM) ?? [])];
    if (claims.length > 0) warnings.push(`No source recorded for: ${claims.join(', ')}.`);
  }
  if (!series.hookTypes.includes(post.hookType)) warnings.push(`The hook type "${post.hookType || '(missing)'}" is not one of ${series.name}'s.`);
  return { errors, warnings };
}

/** The series part of a design job's prompt. Throws for an unknown series or one with no approved template. */
export function seriesPromptBlock(kit, seriesId) {
  const { series, template } = findSeries(kit, seriesId);
  const limit = series.slides ? `${series.slides[0]}-${series.slides[1]} slides` : series.seconds ? `${series.seconds[0]}-${series.seconds[1]} seconds` : '1 page';
  return [
    `WEEKLY SERIES: "${series.name}" (seriesId "${series.id}"), ${series.format}, ${template.size.join('x')} px, ${limit}.`,
    `Template: ${template.templateId}. It is the owner-approved frame of this series: keep its layout, fonts, headline box, logo and series tag. Change only the words, the pictures and the accent.`,
    'Build it in this order:',
    ...series.beats.map((b) => `- ${b}`),
    `Headline: ${template.headlineWords[0]}-${template.headlineWords[1]} words. Hook type, one of: ${series.hookTypes.join(', ')}.`,
    `Exactly one call to action, one of: ${series.cta.map((c) => `${c} (${CTAS[c]})`).join('; ')}.`,
    'Never invent a number, price, salary, result or student. A percentage, price or salary needs "claimSource". Never use an AI-made person or garment.',
    kit.dmActive ? 'A promised file must be in the pack as "promisedFile".' : 'Never promise to send a file: comment DMs are not switched on.',
    `In social-pack.json the post also has: "seriesId":"${series.id}", "templateId":"${template.templateId}", "headline", "hookType", "cta":["one"]` +
      (series.format === 'reel' || series.format === 'story'
        ? `, "textBoxes":[{"role":"hook","x","y","w","h","fontPx"}, ...] for every text and logo box at 1080x1920. Keep all of them ${SAFE.top} px from the top, ${SAFE.bottom} px from the bottom and ${SAFE.side} px from each side; hook text at least ${MIN_HOOK_PX} px.`
        : '.'),
  ].join('\n');
}
