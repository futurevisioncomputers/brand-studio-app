import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkSeriesPost, loadSeriesKit, packHistory, reelsFirstError, seriesForDay, seriesKitErrors, seriesPromptBlock } from '../src/seriesKit.mjs';
import { buildPluginPackJobPrompt, validateCanvaPackManifest } from '../src/runner.mjs';
import { HAS_BRAND_PLUGIN } from './localPlugins';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'series-'));
  dirs.push(d);
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const kit = (over: Record<string, unknown> = {}) => ({
  version: 2,
  brandId: 'futurevision',
  reelsFirst: true,
  dmActive: false,
  look: { colors: { box: '#1F1B5C', accent: '#B91C1C', text: '#F8FAFC' }, type: 'one heavy sans', lastFrame: 'website', signature: 'indigo card', coverLayout: ['real face'] },
  review: [{ words: ['tally', 'gst'], note: 'The CA faculty checks this Reel first.' }],
  templates: {
    plugin: { templateId: 'EAHdPLUGIN1', approvedAt: '2026-12-15', size: [1080, 1920], headlineWords: [3, 6] },
    cheat: { templateId: 'EAHdCHEAT01', approvedAt: '2026-12-15', size: [1080, 1920], headlineWords: [3, 6] },
    draft: { templateId: 'EAHdDRAFT01', approvedAt: null, size: [1080, 1920], headlineWords: [3, 6] },
  },
  series: [
    {
      id: 'plugin', name: 'AI Plugin Tuesday', days: ['tue'], format: 'reel', template: 'plugin', openers: ['result_first', 'mistake'], interactive: ['spot_mistake'],
      madeBy: 'screen', beats: ['0-3 s: the finished post'], cta: ['save', 'share'], seconds: [20, 45], toolCheck: true,
      topics: [{ id: 'social-post', title: 'Social post with the Marketing plugin', cover: 'AI se social post', tool: 'Claude', source: 'https://example.test/a' }, { id: 'product-research', title: 'Product research', cover: 'Product research AI se' }],
    },
    { id: 'cheat', name: 'Cheat-sheet Reel', days: ['sun'], format: 'reel', template: 'cheat', openers: ['small_number'], interactive: ['save_list'], madeBy: 'auto', beats: ['frames'], cta: ['save'], seconds: [15, 30], frames: [5, 8] },
    { id: 'story', name: 'Classroom story', days: ['wed'], format: 'reel', template: 'cheat', openers: ['mistake'], interactive: ['guess'], madeBy: 'people', beats: ['x'], cta: ['save'], seconds: [20, 45] },
    { id: 'draft', name: 'Draft', days: ['thu'], format: 'reel', template: 'draft', openers: ['question'], interactive: ['quiz'], madeBy: 'auto', beats: ['x'], cta: ['save'], seconds: [15, 30] },
    { id: 'poll', name: 'Story poll', days: ['sun'], format: 'story', madeBy: 'app', interactive: ['poll'], beats: ['poll sticker on the best Reel'] },
  ],
  ...over,
});
const TODAY = '2026-12-15';
const CAPTION = 'Marketing plugin se social post banao.\nPlugin add karo.\nShop ki detail do.\nEk galat line theek karo.\nAap kis dukaan ke liye banaoge?\n#AITools #ClaudeAI #Surat #AIPluginTuesday';
const COVER = [
  { role: 'headline', x: 100, y: 800, w: 880, h: 300, fontPx: 110 },
  { role: 'tag', x: 100, y: 700, w: 400, h: 70, fontPx: 34 },
  { role: 'logo', x: 80, y: 280, w: 200, h: 70 },
];
const plugin = (over: Record<string, unknown> = {}) => ({
  title: 'Social post plugin', seriesId: 'plugin', format: 'reel', templateId: 'EAHdPLUGIN1', headline: 'AI se social post banao', hook: 'Ye post AI ne banaya. Kaise?', opener: 'result_first',
  interactive: 'spot_mistake', cta: ['save'], seconds: 30, longestShot: 3, mediaFiles: ['./media/r.mp4'], coverFile: './media/cover.png', instagramCaption: CAPTION,
  tool: 'Claude Marketing plugin', toolSource: 'https://example.test/a', toolCheckedAt: TODAY,
  textBoxes: [{ role: 'hook', x: 100, y: 300, w: 800, h: 160, fontPx: 64 }], coverTextBoxes: COVER, ...over,
});
const cheat = (over: Record<string, unknown> = {}) =>
  plugin({ seriesId: 'cheat', templateId: 'EAHdCHEAT01', headline: '20 AI prompts', opener: 'small_number', interactive: 'save_list', seconds: 20, frames: 6, tool: undefined, toolSource: undefined, toolCheckedAt: undefined, ...over });
const errs = (p: Record<string, unknown>, k = kit(), packDir = '') => checkSeriesPost(p, k, { packDir, banned: ['free course', 'fat'], today: TODAY }).errors;
const warns = (p: Record<string, unknown>, opts = {}) => checkSeriesPost(p, kit(), { today: TODAY, ...opts }).warnings;

describe('weekly series kit, reels first (owner rule books 2026-12-15)', () => {
  it('a good screen Reel and a good cheat-sheet Reel pass', () => {
    expect(errs(plugin())).toEqual([]);
    expect(errs(cheat())).toEqual([]);
    expect(warns(plugin())).toEqual([]);
  });

  it('stops the wrong template, an unapproved template, an unknown series and an app-only series', () => {
    expect(errs(plugin({ templateId: 'DAHdOTHER01' })).join()).toMatch(/approved template/);
    expect(errs(plugin({ seriesId: 'draft', templateId: 'EAHdDRAFT01' }))[0]).toMatch(/no approved template/);
    expect(errs(plugin({ seriesId: 'nope' }))[0]).toMatch(/unknown series/i);
    expect(errs(plugin({ seriesId: 'poll' }))[0]).toMatch(/Instagram app/);
  });

  it('stops a carousel or feed picture', () => {
    expect(errs(plugin({ format: 'carousel' })).join()).toMatch(/is a reel/);
  });

  it('stops cover words outside the limit and a hook that is missing or over 8 words', () => {
    expect(errs(plugin({ headline: 'one two three four five six seven' })).join()).toMatch(/cover has 7 words/i);
    expect(errs(plugin({ hook: '' })).join()).toMatch(/hook/i);
    expect(errs(plugin({ hook: 'one two three four five six seven eight nine' })).join()).toMatch(/8 words/);
  });

  it('stops an opener or twist the series does not use, and warns when the last Reel opened the same way', () => {
    expect(errs(plugin({ opener: 'question' })).join()).toMatch(/opener/);
    expect(errs(plugin({ interactive: 'quiz' })).join()).toMatch(/interactive/);
    expect(warns(plugin(), { lastOpener: 'result_first' }).join()).toMatch(/same opener/);
  });

  it('stops wrong length, a shot over 4 s, and the wrong number of frames', () => {
    expect(errs(plugin({ seconds: 60 })).join()).toMatch(/20 to 45 seconds/);
    expect(errs(plugin({ seconds: undefined })).join()).toMatch(/20 to 45 seconds/);
    expect(errs(plugin({ longestShot: 5 })).join()).toMatch(/4 seconds/);
    expect(errs(plugin({ longestShot: undefined })).join()).toMatch(/4 seconds/);
    expect(errs(cheat({ frames: 4 })).join()).toMatch(/5 to 8 frames/);
  });

  it('keeps Reel text inside x 65-1015 and y 270-1250, the hook at 45 px and other text at 22 px', () => {
    const box = { role: 'hook', x: 100, y: 300, w: 800, h: 160, fontPx: 64 };
    expect(errs(plugin({ textBoxes: [{ ...box, y: 270, x: 65, w: 950, h: 880 }, { ...box, role: 'step', y: 1150, x: 65, w: 475, h: 100 }] }))).toEqual([]);
    expect(errs(plugin({ textBoxes: [box, { ...box, role: 'step', y: 1100, x: 400, w: 400, h: 100 }] })).join()).toMatch(/bottom right/);
    expect(errs(plugin({ textBoxes: [{ ...box, y: 260 }] })).join()).toMatch(/safe zone/);
    expect(errs(plugin({ textBoxes: [box, { role: 'logo', x: 100, y: 1200, w: 100, h: 80 }] })).join()).toMatch(/safe zone/);
    expect(errs(plugin({ textBoxes: [{ ...box, x: 50 }] })).join()).toMatch(/safe zone/);
    expect(errs(plugin({ textBoxes: [{ ...box, fontPx: 40 }] })).join()).toMatch(/45 px/);
    expect(errs(plugin({ textBoxes: [box, { ...box, role: 'step', fontPx: 18 }] })).join()).toMatch(/22 px/);
    expect(errs(plugin({ textBoxes: [box, { ...box, role: 'code', fontPx: 24 }] })).join()).toMatch(/28 px/);
    expect(errs(plugin({ textBoxes: undefined })).join()).toMatch(/textBoxes/);
  });

  it('needs a cover: words inside the grid crop, one logo, a series tag, and no address or website', () => {
    expect(errs(plugin({ coverFile: '' })).join()).toMatch(/cover/);
    expect(errs(plugin({ coverTextBoxes: [{ ...COVER[0], y: 200 }, COVER[1], COVER[2]] })).join()).toMatch(/grid crop/);
    expect(errs(plugin({ coverTextBoxes: [COVER[0], COVER[2]] })).join()).toMatch(/series tag/);
    expect(errs(plugin({ coverTextBoxes: [...COVER, COVER[2]] })).join()).toMatch(/one logo/);
    expect(errs(plugin({ coverTextBoxes: [...COVER, { role: 'website', x: 100, y: 1500, w: 300, h: 50, fontPx: 30 }] })).join()).toMatch(/website/);
    expect(errs(plugin(), kit(), tmp()).join()).toMatch(/cover.*does not exist/i);
  });

  it('checks the Instagram caption: no link, 4 or 5 hashtags, and a question', () => {
    expect(errs(plugin({ instagramCaption: CAPTION + '\nnerdit.in' })).join()).toMatch(/link in bio/);
    expect(errs(plugin({ instagramCaption: 'Kaise?\n#one #two' })).join()).toMatch(/4 or 5 hashtags/);
    expect(warns(plugin({ instagramCaption: CAPTION.replace('?', '.') })).join()).toMatch(/question/);
  });

  it('matches banned words as whole words, so "fat" does not stop "fatafat"', () => {
    expect(errs(plugin({ instagramCaption: 'A FREE  course for you\n' + CAPTION })).join()).toMatch(/free course/);
    expect(errs(plugin({ instagramCaption: 'Fatafat seekho.\n' + CAPTION }))).toEqual([]);
    expect(errs(plugin({ hook: 'Fat lag rahi ho?' })).join()).toMatch(/"fat"/);
    expect(errs(plugin({ hook: 'Free courses dekho' })).join()).toMatch(/free course/);
  });

  it('has exactly one call to action, from the series', () => {
    expect(errs(plugin({ cta: ['save', 'share'] })).join()).toMatch(/one call to action/);
    expect(errs(plugin({ cta: ['comment_answer'] })).join()).toMatch(/call to action/);
  });

  it('an AI tool Reel names its tool and was checked on the tool\'s own page that day', () => {
    expect(errs(plugin({ tool: '' })).join()).toMatch(/tool/);
    expect(errs(plugin({ toolSource: 'example' })).join()).toMatch(/toolSource/);
    expect(errs(plugin({ toolCheckedAt: '2026-12-10' })).join()).toMatch(/checked today/);
    expect(errs(cheat({ tool: 'Claude Code' })).join()).toMatch(/toolSource/);
  });

  it('a Reel with people records their consent, and a Tally or GST Reel warns that faculty checks it', () => {
    const story = { seriesId: 'story', templateId: 'EAHdCHEAT01', opener: 'mistake', interactive: 'guess' };
    expect(errs(plugin(story)).join()).toMatch(/agreed/);
    expect(errs(plugin({ ...story, peopleAgreed: true }))).toEqual([]);
    expect(warns(plugin({ hook: 'GST bill 2 minute mein' })).join()).toMatch(/CA faculty/);
  });

  it('stops a promised file that is missing or cannot be sent', () => {
    const promise = { instagramCaption: "Comment EXCEL and we'll send the practice file\n" + CAPTION };
    expect(errs(plugin(promise)).join()).toMatch(/promises a file/);
    const packDir = tmp();
    mkdirSync(join(packDir, 'media'));
    writeFileSync(join(packDir, 'media', 'cover.png'), 'x');
    writeFileSync(join(packDir, 'sheet.pdf'), 'x');
    const withFile = { ...promise, promisedFile: './sheet.pdf' };
    expect(errs(plugin(withFile), kit(), packDir).join()).toMatch(/DM/);
    expect(errs(plugin(withFile), kit({ dmActive: true }), packDir)).toEqual([]);
    expect(errs(plugin({ ...promise, promisedFile: './none.pdf' }), kit({ dmActive: true }), packDir).join()).toMatch(/does not exist/);
  });

  it('warns for a claim with no source', () => {
    expect(warns(plugin({ instagramCaption: '99% sahi.\n' + CAPTION })).join()).toMatch(/99%/);
    expect(warns(plugin({ instagramCaption: '99% sahi.\n' + CAPTION, claimSource: 'https://x.test' }))).toEqual([]);
  });

  it('the prompt block carries the brand look, safe lines, beats, unused topics and the last opener', () => {
    expect(seriesForDay(kit(), 'tue').map((s: { id: string }) => s.id)).toEqual(['plugin']);
    const block = seriesPromptBlock(kit(), 'plugin', { lastOpener: 'mistake', usedTopics: ['social-post'] });
    for (const part of ['EAHdPLUGIN1', '#1F1B5C', 'indigo card', '270', '1250', 'the finished post', 'product-research']) expect(block).toContain(part);
    expect(block).not.toContain('social-post:');
    expect(block).toMatch(/last Reel opened with "mistake"/);
    expect(() => seriesPromptBlock(kit(), 'draft')).toThrow(/no approved template/);
    expect(() => seriesPromptBlock(kit(), 'nope')).toThrow(/unknown series/i);
  });

  it('reads the last opener and the used topics from the brand\'s earlier packs', () => {
    const root = tmp();
    const pack = (name: string, post: unknown, at: number) => {
      mkdirSync(join(root, name));
      const f = join(root, name, 'social-pack.json');
      writeFileSync(f, JSON.stringify({ posts: [post] }));
      utimesSync(f, at, at);
    };
    pack('futurevision-job-a', { opener: 'question', topicId: 't1' }, 100);
    pack('futurevision-job-b', { opener: 'mistake', topicId: 't2' }, 200);
    pack('nerdit-job-c', { opener: 'quiz', topicId: 't3' }, 300);
    mkdirSync(join(root, 'futurevision-job-empty'));
    expect(packHistory('futurevision', join(root, 'futurevision-job-now'))).toEqual({ lastOpener: 'mistake', usedTopics: ['t2', 't1'] });
    expect(packHistory('futurevision', join(root, 'futurevision-job-b'))).toEqual({ lastOpener: 'question', usedTopics: ['t1'] });
    expect(packHistory('futurevision', join(root, 'none', 'x'))).toEqual({ lastOpener: '', usedTopics: [] });
  });

  it('a kit is wrong with a carousel, fewer than 2 interactive Reels a week, or a topic cover outside the word limit', () => {
    const k = kit();
    expect(seriesKitErrors(k)).toEqual([]);
    expect(seriesKitErrors({ ...k, series: [{ ...k.series[0], format: 'carousel' }] }).join()).toMatch(/format/);
    expect(seriesKitErrors({ ...k, series: [k.series[1]] }).join()).toMatch(/2 interactive/);
    expect(seriesKitErrors({ ...k, series: [...k.series.slice(1), { ...k.series[0], topics: [{ id: 'a', title: 'A', cover: 'two words' }] }] }).join()).toMatch(/topic a/);
  });

  it.skipIf(!HAS_BRAND_PLUGIN)('the three real brand files are valid, cover every day, and follow their rule books', () => {
    for (const id of ['futurevision', 'nerdit', 'shaurya-creation']) {
      const k = loadSeriesKit(id);
      expect(k, id).toBeTruthy();
      expect(seriesKitErrors(k), id).toEqual([]);
      for (const d of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) expect(seriesForDay(k, d).length, `${id} ${d}`).toBeGreaterThan(0);
    }
    const fv = loadSeriesKit('futurevision');
    expect(fv.series.some((s: { name: string }) => /tally/i.test(s.name))).toBe(false);
    const jobs = seriesForDay(fv, 'tue')[0].topics.map((t: { id: string }) => t.id);
    expect(jobs).toEqual(expect.arrayContaining(['social-post', 'product-research', 'marketing-research']));
    expect(loadSeriesKit('nerdit').look.colors.background).toBe('#0B1F3A');
    expect(loadSeriesKit('akruti-sarees')).toBeNull();
    expect(loadSeriesKit('../secrets')).toBeNull();
  });
});

describe('pack check with series posts', () => {
  const seriesPost = (over: Record<string, unknown> = {}) => cheat(over);
  const setup = () => {
    const d = tmp();
    const brandsDir = join(d, 'brands');
    mkdirSync(join(brandsDir, 'futurevision'), { recursive: true });
    writeFileSync(join(brandsDir, 'futurevision', 'series.json'), JSON.stringify(kit()));
    const catalog = join(d, 'catalog.md');
    writeFileSync(catalog, '| 2026-12-15 | DAHdFRESH01 | fresh |\n| 2026-12-15 | EAHdCHEAT01 | series |');
    const used = join(d, 'used.json');
    writeFileSync(used, JSON.stringify({ EAHdCHEAT01: { packDir: 'D:/earlier' } }));
    mkdirSync(join(d, 'media'));
    writeFileSync(join(d, 'media', 'cover.png'), 'x');
    return { d, brandsDir, catalog, used };
  };

  it('allows the same series template every week and never lists it as used', () => {
    const s = setup();
    const r = validateCanvaPackManifest({ brandId: 'futurevision', posts: [seriesPost()] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(r).toMatchObject({ ok: true, templateIds: [] });
  });

  it('checks a mixed pack post by post', () => {
    const s = setup();
    const fresh = { title: 'Diwali', format: 'reel', templateId: 'DAHdFRESH01' };
    const ok = validateCanvaPackManifest({ brandId: 'futurevision', templateSource: 'canva:DAHdFRESH01', posts: [seriesPost(), fresh] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(ok).toMatchObject({ ok: true, templateIds: ['DAHdFRESH01'] });
    const noTemplate = validateCanvaPackManifest({ brandId: 'futurevision', posts: [seriesPost(), { title: 'Diwali' }] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(noTemplate.ok).toBe(false);
  });

  it('refuses a one-off post on a series template, a bad series post, and a series post for a brand with no series file', () => {
    const s = setup();
    const oneOff = { brandId: 'futurevision', templateSource: 'canva:DAHdFRESH01', posts: [{ title: 'x', templateId: 'EAHdCHEAT01' }] };
    expect(validateCanvaPackManifest(oneOff, s.catalog, s.used, s.d, s.brandsDir).ok).toBe(false);
    const bad = validateCanvaPackManifest({ brandId: 'futurevision', posts: [seriesPost({ cta: [] })] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(bad).toMatchObject({ ok: false, error: expect.stringMatching(/one call to action/) });
    const none = validateCanvaPackManifest({ brandId: 'akruti-sarees', posts: [seriesPost()] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(none).toMatchObject({ ok: false, error: expect.stringMatching(/series/) });
  });

  it('a broken series file gives a clear error for series posts and does not touch other posts', () => {
    const s = setup();
    writeFileSync(join(s.brandsDir, 'futurevision', 'series.json'), '{ broken');
    expect(validateCanvaPackManifest({ brandId: 'futurevision', posts: [seriesPost()] }, s.catalog, s.used, s.d, s.brandsDir)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/series\.json/),
    });
    const fresh = { brandId: 'futurevision', templateSource: 'canva:DAHdFRESH01', posts: [{ title: 'x', templateId: 'DAHdFRESH01' }] };
    expect(validateCanvaPackManifest(fresh, s.catalog, s.used, s.d, s.brandsDir).ok).toBe(true);
  });

  it('a new job for a reels-first brand may not return a carousel or feed picture, except for LinkedIn or a Story', () => {
    const check = (post: Record<string, unknown>, k: unknown = kit()) => reelsFirstError({ posts: [{ title: 'x', ...post }] }, k);
    expect(check({ format: 'carousel' })).toMatch(/Reels first/);
    expect(check({ format: 'feed', platforms: ['instagram', 'linkedin'] })).toMatch(/Reels first/);
    expect(check({ format: 'feed', platforms: ['linkedin'] })).toBe('');
    expect(check({ format: 'story' })).toBe('');
    expect(check({ format: 'reel' })).toBe('');
    expect(check({ format: 'carousel' }, null)).toBe('');
  });

  it.skipIf(!HAS_BRAND_PLUGIN)('a one-off job asks a reels-first brand for Reels, and keeps the mix for other brands', () => {
    expect(buildPluginPackJobPrompt({ brandId: 'futurevision', packDir: 'D:/p' })).toContain('every one a 9:16 Reel');
    expect(buildPluginPackJobPrompt({ brandId: 'akruti-sarees', packDir: 'D:/p' })).toContain('mix carousel, reel, feed');
  });

  it('the job prompt for a series names its template and drops the gallery step', () => {
    const p = buildPluginPackJobPrompt({ brandId: 'futurevision', packDir: 'D:/p', seriesId: 'cheat', seriesKit: kit() });
    expect(p).toContain('EAHdCHEAT01');
    expect(p).toContain('create-design-from-brand-template');
    expect(p).not.toContain('open `canva.com/templates`');
    expect(p).toContain('last frame only');
    expect(p).not.toContain('light pages');
    expect(buildPluginPackJobPrompt({ brandId: 'futurevision', packDir: 'D:/p' })).toContain('open `canva.com/templates`');
  });
});

describe('starting a series job', () => {
  it('a series with no approved template is refused before any Canva check or job', async () => {
    const { createCliBridgeServer } = await import('../src/server.mjs');
    const canvaConnected = vi.fn(async () => true);
    const server = createCliBridgeServer({ resolvePathAProvider: () => 'claude', canvaConnected, packsRoot: tmp(), jobsDir: tmp() } as never);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    try {
      const { port } = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${port}/generate-plugin-pack`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId: 'futurevision', topicPrompt: 'x', seriesId: 'no-such-series' }),
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toMatch(/unknown series/i);
      expect(canvaConnected).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });
});
