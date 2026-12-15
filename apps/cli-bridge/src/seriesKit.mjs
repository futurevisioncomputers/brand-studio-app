// Weekly series (owner 2026-12-15): each recurring series has one Canva template the owner approved, fixed beats,
// and checks. The data is brand-studio-plugin/brands/<brandId>/series.json, written from the owner's rule books
// (skills/brand-playbook/rule-book.md and brands/<brandId>/rule-book.md). Reels first: no carousels or feed posters.
// One-off posts and article covers are not series: they keep the fresh-gallery-template rule.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const BRANDS_DIR = resolve(HERE, '..', '..', '..', '..', 'brand-studio-plugin', 'brands');

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const FORMATS = ['reel', 'story'];
const CTAS = {
  save: 'ask people to save the Reel',
  share: 'ask people to send it to one kind of friend',
  comment_answer: 'ask one question people answer in the comments',
  follow: 'ask people to follow for part 2',
};
const OPENERS = {
  result_first: 'the finished result, then rewind',
  mistake: 'someone doing it the slow or wrong way, red cross',
  question: 'a screen or object with a question over it',
  before_after: 'a split frame, plain left and finished right',
  small_number: 'a count the Reel really delivers',
  pattern_break: 'a fast zoom, a drop or a whip pan into the subject',
};
const TWISTS = {
  quiz: 'question, options A to D, a visible countdown, then the answer',
  spot_mistake: 'one error on screen, revealed at the end',
  this_or_that: 'two or three numbered choices side by side, held 3 s',
  guess: 'show the start, hide the result, reveal at about 70% of the Reel',
  fill_blank: 'a card with a blank, the answer after a pause',
  part_2: 'stop at the most useful moment; part 2 next day',
  ask: 'one question the viewer answers from their own life',
  poll: 'a poll sticker',
  save_list: '"Pause karo, screenshot lo"',
};
const TEMPLATE_ID = /^(?:DA|EA)[A-Za-z0-9_-]{6,}$/;
const W = 1080;
// Reel text: Meta's 9:16 safe zone (top 14%, bottom 35%, sides 6%), as read by the source the rule book names
// (hopperhq.com/blog/instagram-reel-size, 18 Sep 2026). Cover: the 3:4 grid crop. Story: the rule book's lines.
const ZONES = {
  reel: { left: 65, right: W - 65, top: 270, bottom: 1250 },
  cover: { left: 65, right: W - 65, top: 240, bottom: 1680 },
  story: { left: 65, right: W - 65, top: 250, bottom: 1600 },
};
// The same source keeps 40% clear at the bottom right, where Instagram's buttons stack up.
const REEL_CORNER = { left: 540, top: 1150 };
const MIN_PX = { hook: 45, code: 28, other: 22 };
const MAX_HOOK_WORDS = 8;
const MAX_SHOT_SECONDS = 4;

const wordCount = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
const inZone = (b, z) => {
  const [x, y, w, h] = [b?.x, b?.y, b?.w, b?.h].map(Number);
  return x >= z.left && y >= z.top && x + w <= z.right && y + h <= z.bottom; // false when a number is missing
};
/** Whole-word search: "fat" must not match "fatafat". */
const hasPhrase = (text, phrase) => {
  const p = String(phrase || '').trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return p !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${p}s?(?![\\p{L}\\p{N}])`, 'iu').test(text);
};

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
  for (const key of ['box', 'accent', 'text']) {
    if (!/^#[0-9a-f]{6}$/i.test(kit?.look?.colors?.[key] || '')) errors.push(`look.colors.${key} is missing`);
  }
  for (const [key, t] of Object.entries(kit?.templates ?? {})) {
    if (t.templateId && !TEMPLATE_ID.test(t.templateId)) errors.push(`template ${key}: "${t.templateId}" is not a Canva ID`);
    if (t.approvedAt && !t.templateId) errors.push(`template ${key}: approved with no templateId`);
    if (t.size?.[0] !== 1080 || t.size?.[1] !== 1920) errors.push(`template ${key}: size must be 1080x1920`);
    if (!Array.isArray(t.headlineWords) || t.headlineWords[0] > t.headlineWords[1]) errors.push(`template ${key}: headlineWords is wrong`);
  }
  for (const s of kit?.series ?? []) {
    if (!s.id || ids.has(s.id)) errors.push(`series "${s.id}": the id is missing or repeated`);
    ids.add(s.id);
    if (!FORMATS.includes(s.format)) errors.push(`series ${s.id}: unknown format "${s.format}"`);
    if (!s.monthly && (!s.days?.length || s.days.some((d) => !DAYS.includes(d)))) errors.push(`series ${s.id}: days are wrong`);
    if (!s.interactive?.length || s.interactive.some((i) => !TWISTS[i])) errors.push(`series ${s.id}: interactive is wrong`);
    if (!s.beats?.length) errors.push(`series ${s.id}: beats are required`);
    if (s.madeBy === 'app') continue; // made by hand in the Instagram app: no template, no design job
    const template = kit.templates?.[s.template];
    if (!template) errors.push(`series ${s.id}: unknown template "${s.template}"`);
    if (!s.cta?.length || s.cta.some((c) => !CTAS[c])) errors.push(`series ${s.id}: calls to action are wrong`);
    if (!s.openers?.length || s.openers.some((o) => !OPENERS[o])) errors.push(`series ${s.id}: openers are wrong`);
    if (!s.seconds || s.seconds[0] > s.seconds[1] || s.seconds[1] > 45) errors.push(`series ${s.id}: seconds are wrong (45 at most)`);
    const topicIds = new Set();
    for (const t of s.topics ?? []) {
      if (!t.id || !t.title || topicIds.has(t.id)) errors.push(`series ${s.id}: topic "${t.id}" has no id or title, or is repeated`);
      topicIds.add(t.id);
      const [minW, maxW] = template?.headlineWords ?? [0, 0];
      if (wordCount(t.cover) < minW || wordCount(t.cover) > maxW) errors.push(`series ${s.id}: topic ${t.id} cover needs ${minW} to ${maxW} words`);
      if (t.source && !/^https:\/\//.test(t.source)) errors.push(`series ${s.id}: topic ${t.id} source is not a link`);
    }
  }
  for (const s of kit?.series ?? []) {
    if (s.fallback && !ids.has(s.fallback)) errors.push(`series ${s.id}: unknown fallback "${s.fallback}"`);
  }
  if (ids.size === 0) errors.push('no series');
  const asks = (kit?.series ?? []).filter((s) => s.format === 'reel' && !s.monthly && s.interactive?.some((i) => i !== 'save_list'));
  if (asks.length < 2) errors.push('a week needs at least 2 interactive Reels');
  return errors;
}

export function seriesForDay(kit, day) {
  return (kit?.series ?? []).filter((s) => s.days?.includes(day));
}

/** The last opener and the topics (newest first) of the brand's earlier packs, so Reels don't start or repeat the same. */
export function packHistory(brandId, currentPackDir) {
  const root = dirname(resolve(currentPackDir || '.'));
  const own = basename(resolve(currentPackDir || '.'));
  const packs = [];
  if (existsSync(root)) {
    for (const name of readdirSync(root)) {
      const file = resolve(root, name, 'social-pack.json');
      if (name === own || !name.startsWith(`${brandId}-`) || !existsSync(file)) continue;
      try {
        packs.push({ at: statSync(file).mtimeMs, posts: JSON.parse(readFileSync(file, 'utf8'))?.posts ?? [] });
      } catch {
        // An unreadable old pack has no say in what comes next.
      }
    }
  }
  const posts = packs.sort((a, b) => b.at - a.at).flatMap((p) => (Array.isArray(p.posts) ? p.posts : []));
  return {
    lastOpener: posts.find((p) => p?.opener)?.opener ?? '',
    usedTopics: posts.map((p) => p?.topicId).filter(Boolean),
  };
}

function findSeries(kit, seriesId) {
  const series = (kit?.series ?? []).find((s) => s.id === seriesId);
  if (!series) throw new Error(`Unknown series "${seriesId}".`);
  if (series.madeBy === 'app') throw new Error(`Series "${series.name}" is made in the Instagram app, not by a design job.`);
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
const WEB_LINK = /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|in|org|net|io|ai|co)\b/i;
const COVER_EXTRAS = ['website', 'address', 'footer', 'phone', 'price'];
const SEND_WORD = /\b(?:we'?ll send|we will send|we'?ll dm|dm (?:you|mein)|bhej(?:enge|te)?|comment\s+["“']?[A-Z]{2,}["”']?\s+(?:for|and|to))\b/i;

/**
 * Why a new job's pack breaks "Reels first", or ''. LinkedIn-only pictures and Story notices are allowed.
 * Only new design jobs are held to this: a pack made before the rule can still be imported by hand.
 */
export function reelsFirstError(pack, kit) {
  if (!kit?.reelsFirst) return '';
  const still = (Array.isArray(pack?.posts) ? pack.posts : []).find((p) => {
    const platforms = Array.isArray(p?.platforms) ? p.platforms : [];
    return ['carousel', 'feed'].includes(p?.format) && !(platforms.length > 0 && platforms.every((x) => x === 'linkedin'));
  });
  return still
    ? `Pack rejected: post "${still.title || 'Untitled'}" is a ${still.format}; this brand posts Reels first (a picture is for LinkedIn only, a notice is a Story).`
    : '';
}

/**
 * Checks one series Reel of a pack. `errors` stop the design; `warnings` are shown to the owner.
 * The design job records what the check cannot see: cover words, hook, opener, length, text boxes, the tool check.
 */
export function checkSeriesPost(post, kit, { packDir = '', banned = [], today = new Date().toISOString().slice(0, 10), lastOpener = '' } = {}) {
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
  const hook = String(post.hook || '').trim();
  const [minW, maxW] = template.headlineWords;
  if (wordCount(headline) < minW || wordCount(headline) > maxW) {
    errors.push(`The cover has ${wordCount(headline)} words; ${series.name} needs ${minW} to ${maxW}.`);
  }
  if (!hook || wordCount(hook) > MAX_HOOK_WORDS) errors.push(`The hook has ${wordCount(hook)} words; it needs 1 to ${MAX_HOOK_WORDS} words.`);
  if (!series.openers.includes(post.opener)) errors.push(`The opener "${post.opener || '(missing)'}" is not one of ${series.name}'s (${series.openers.join(', ')}).`);
  else if (post.opener === lastOpener) warnings.push(`This Reel starts with the same opener as the last one (${lastOpener}).`);
  if (!series.interactive.includes(post.interactive)) {
    errors.push(`The interactive part "${post.interactive || '(missing)'}" is not one of ${series.name}'s (${series.interactive.join(', ')}).`);
  }

  if (!(post.seconds >= series.seconds[0] && post.seconds <= series.seconds[1])) {
    errors.push(`${series.name} is ${series.seconds[0]} to ${series.seconds[1]} seconds long; this one is ${post.seconds ?? '(missing)'}.`);
  }
  if (!(post.longestShot > 0 && post.longestShot <= MAX_SHOT_SECONDS)) {
    errors.push(`No shot may be held over ${MAX_SHOT_SECONDS} seconds; longestShot is ${post.longestShot ?? '(missing)'}.`);
  }
  if (series.frames && !(post.frames >= series.frames[0] && post.frames <= series.frames[1])) {
    errors.push(`${series.name} needs ${series.frames[0]} to ${series.frames[1]} frames; this one has ${post.frames ?? '(missing)'}.`);
  }

  const boxes = Array.isArray(post.textBoxes) ? post.textBoxes : [];
  if (boxes.length === 0) errors.push('textBoxes are missing: record each text box so the safe zone can be checked.');
  else if (!boxes.some((b) => b?.role === 'hook')) errors.push('No text box is marked as the hook.');
  for (const b of boxes) {
    if (!inZone(b, ZONES[series.format])) errors.push(`Text box "${b?.role || '?'}" is outside the safe zone.`);
    else if (series.format === 'reel' && Number(b.x) + Number(b.w) > REEL_CORNER.left && Number(b.y) + Number(b.h) > REEL_CORNER.top) {
      errors.push(`Text box "${b?.role || '?'}" runs under the buttons at the bottom right.`);
    }
    const min = MIN_PX[b?.role] ?? MIN_PX.other;
    if (b?.role !== 'logo' && !(Number(b?.fontPx) >= min)) errors.push(`Text "${b?.role || '?'}" must be at least ${min} px.`);
  }

  const coverFile = String(post.coverFile || '').trim();
  if (!coverFile) errors.push('coverFile is missing: every Reel has a designed cover.');
  else if (packDir && !existsSync(resolve(packDir, coverFile))) errors.push(`The cover "${coverFile}" does not exist in the pack.`);
  const cover = Array.isArray(post.coverTextBoxes) ? post.coverTextBoxes : [];
  for (const b of cover) {
    if (!inZone(b, ZONES.cover)) errors.push(`Cover text "${b?.role || '?'}" is outside the 3:4 grid crop.`);
    if (COVER_EXTRAS.includes(b?.role)) errors.push(`A cover has no ${b.role}.`);
  }
  const count = (role) => cover.filter((b) => b?.role === role).length;
  if (count('headline') !== 1) errors.push('The cover needs one headline box in coverTextBoxes.');
  if (count('tag') !== 1) errors.push('The cover needs its series tag.');
  if (count('logo') !== 1) errors.push('The cover needs exactly one logo.');

  const instagram = String(post.instagramCaption || '');
  const captions = [instagram, post.facebookText, post.linkedinText].map((c) => String(c || ''));
  const text = [post.title, headline, hook, ...captions].join('\n');
  for (const phrase of banned) if (hasPhrase(text, phrase)) errors.push(`Banned phrase "${phrase}".`);
  if (WEB_LINK.test(instagram)) errors.push('The Instagram caption has a web link; write "link in bio".');
  const tags = instagram.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  if (tags.length < 4 || tags.length > 5) errors.push(`The Instagram caption needs 4 or 5 hashtags; it has ${tags.length}.`);
  if (!instagram.includes('?')) warnings.push('The Instagram caption has no question.');

  const cta = Array.isArray(post.cta) ? post.cta : [];
  if (cta.length !== 1) errors.push(`A post has exactly one call to action; this one lists ${cta.length}.`);
  else if (!series.cta.includes(cta[0])) errors.push(`"${cta[0]}" is not a call to action of ${series.name} (${series.cta.join(', ')}).`);

  if (series.toolCheck || post.tool) {
    if (!String(post.tool || '').trim()) errors.push('Name the AI tool shown ("tool").');
    if (!/^https:\/\//.test(String(post.toolSource || ''))) errors.push('toolSource must link the tool\'s own page.');
    const days = (Date.parse(today) - Date.parse(post.toolCheckedAt)) / 86_400_000;
    if (!(Math.abs(days) <= 1)) errors.push('The tool\'s steps must be checked today on its own page (toolCheckedAt).');
  }
  if (series.madeBy === 'people' && post.peopleAgreed !== true) errors.push('Record that everyone on screen agreed to appear (peopleAgreed).');
  for (const r of kit.review ?? []) if (r.words.some((w) => hasPhrase(text, w))) warnings.push(r.note);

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
  return { errors, warnings };
}

/** The series part of a design job's prompt. Throws for an unknown series or one with no approved template. */
export function seriesPromptBlock(kit, seriesId, { lastOpener = '', usedTopics = [] } = {}) {
  const { series, template } = findSeries(kit, seriesId);
  const { colors, type, lastFrame, signature, coverLayout = [], accentUse = 'Colour one word per line in the accent' } = kit.look;
  const zone = (z) => `x ${z.left}-${z.right}, y ${z.top}-${z.bottom}`;
  const list = (ids, names) => ids.map((i) => `${i} (${names[i]})`).join('; ');
  const topics = (series.topics ?? []).filter((t) => !usedTopics.includes(t.id)).slice(0, 5);
  return [
    `WEEKLY SERIES: "${series.name}" (seriesId "${series.id}"), a ${template.size.join('x')} px ${series.format}, ${series.seconds[0]}-${series.seconds[1]} seconds${series.frames ? `, ${series.frames[0]}-${series.frames[1]} frames` : ''}, plus one cover.`,
    `Read first: brand-studio-plugin/skills/brand-playbook/rule-book.md and brand-studio-plugin/brands/${kit.brandId}/rule-book.md.`,
    `Template: ${template.templateId}. It is the owner-approved frame of this series: keep its layout, fonts, box, logo and series tag. Change only the words, the pictures and the number.`,
    `Colours: ${Object.entries(colors).map(([k, v]) => `${k} ${v}`).join(', ')}. Type: ${type}. ${accentUse}.`,
    'Beats:',
    ...series.beats.map((b) => `- ${b}`),
    `Ending: ${signature}. Last frame only: ${lastFrame}.`,
    `Hook: on screen from frame 1, ${MAX_HOOK_WORDS} words or fewer, and the voice says the same words. Frame 1 already moves; no logo intro, title card or fade from black. Something changes every 2-3 s; no shot over ${MAX_SHOT_SECONDS} s.`,
    `Opener, one of: ${list(series.openers, OPENERS)}.${lastOpener ? ` The last Reel opened with "${lastOpener}": use another one when the list allows it.` : ''}`,
    `Interactive part, one of: ${list(series.interactive, TWISTS)}.${series.twistLine ? ` Line: "${series.twistLine}".` : ''}`,
    `Cover: ${template.headlineWords[0]}-${template.headlineWords[1]} words. ${coverLayout.join('. ')}. ${template.use}. No website, address, phone or price on it.`,
    `Exactly one call to action, in the last 3 s and the last caption line, one of: ${list(series.cta, CTAS)}.`,
    'Instagram caption: the promise in plain searchable words, 3-5 short lines, a question, "link in bio" and never a web link, 4-5 hashtags.',
    topics.length ? `The brief names the topic. If it doesn't, take the first of these:\n${topics.map((t) => `- ${t.id}: ${t.title}${t.show ? `. Show: ${t.show}` : ''}. Cover: "${t.cover}"${t.course ? `. Course: ${t.course}` : ''}${t.source ? `. Check: ${t.source}` : ''}`).join('\n')}` : '',
    series.toolCheck
      ? 'AI tool Reel: open the tool\'s own page today and check each step, menu name and plan before you write it. Name the tool in plain text, without its logo. Use our own screen recording with made-up shop data: no customer data, email address, password or key on screen. Never draw a fake tool screen. Show the viewer how to check the AI\'s answer.'
      : '',
    'Never invent a number, price, salary, result or student. A percentage, price or salary needs "claimSource". Never use an AI-made person or garment.',
    series.madeBy === 'people' ? 'Use only clips of people who agreed to appear. Write "peopleAgreed": true only when the brief says so.' : '',
    kit.dmActive ? 'A promised file must be in the pack as "promisedFile".' : 'Never promise to send a file: comment DMs are not switched on.',
    `In social-pack.json the post also has: "seriesId":"${series.id}", "templateId":"${template.templateId}", "topicId", "headline" (the cover words), "hook", "opener", "interactive", "cta":["one"], "seconds", "longestShot"${series.frames ? ', "frames"' : ''}, "coverFile":"./media/cover.png"${series.toolCheck ? ', "tool", "toolSource", "toolCheckedAt":"YYYY-MM-DD"' : ''}, ` +
      `"textBoxes":[{"role":"hook","x","y","w","h","fontPx"}, ...] for every text and logo box (inside ${zone(ZONES[series.format])}, and nothing right of x ${REEL_CORNER.left} below y ${REEL_CORNER.top}; hook at least ${MIN_PX.hook} px, code ${MIN_PX.code} px, the rest ${MIN_PX.other} px), and "coverTextBoxes" with one "headline", one "tag" and one "logo" (inside ${zone(ZONES.cover)}).`,
  ]
    .filter(Boolean)
    .join('\n');
}
