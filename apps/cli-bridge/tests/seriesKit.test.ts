import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkSeriesPost, loadSeriesKit, seriesForDay, seriesKitErrors, seriesPromptBlock } from '../src/seriesKit.mjs';
import { buildPluginPackJobPrompt, validateCanvaPackManifest } from '../src/runner.mjs';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'series-'));
  dirs.push(d);
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const kit = (over: Record<string, unknown> = {}) => ({
  version: 1,
  brandId: 'futurevision',
  dmActive: false,
  templates: {
    cheat: { templateId: 'EAHdCHEAT01', approvedAt: '2026-12-15', size: [1080, 1350], headlineWords: [3, 10] },
    reel: { templateId: 'EAHdREEL001', approvedAt: '2026-12-15', size: [1080, 1920], headlineWords: [3, 6] },
    draft: { templateId: 'EAHdDRAFT01', approvedAt: null, size: [1080, 1350], headlineWords: [3, 10] },
  },
  series: [
    { id: 'tally', name: 'Tally Tuesday', days: ['tue'], format: 'carousel', template: 'cheat', hookTypes: ['number_promise'], madeBy: 'auto', beats: ['slide 1'], cta: ['save'], slides: [7, 10] },
    { id: 'trick', name: 'Kaam ki Trick', days: ['mon'], format: 'reel', template: 'reel', hookTypes: ['student_doubt'], madeBy: 'screen', beats: ['0-1 s'], cta: ['save'], seconds: [20, 45] },
    { id: 'draft', name: 'Draft', days: ['sun'], format: 'carousel', template: 'draft', hookTypes: ['number_promise'], madeBy: 'auto', beats: ['x'], cta: ['save'], slides: [7, 10] },
  ],
  ...over,
});
const slides = (n: number) => Array.from({ length: n }, (_, i) => `./media/s${i + 1}.png`);
const tally = (over: Record<string, unknown> = {}) => ({
  title: 'Tally shortcuts',
  seriesId: 'tally',
  format: 'carousel',
  templateId: 'EAHdCHEAT01',
  headline: 'Tally ke 12 shortcuts',
  hookType: 'number_promise',
  cta: ['save'],
  mediaFiles: slides(8),
  instagramCaption: 'Accounts job ke pehle din kaam aayenge.\nSave karo.',
  ...over,
});
const reel = (over: Record<string, unknown> = {}) => ({
  title: 'Trick', seriesId: 'trick', format: 'reel', templateId: 'EAHdREEL001', headline: 'Passport photo Word mein', hookType: 'student_doubt', cta: ['save'],
  mediaFiles: ['./media/r.mp4'], instagramCaption: 'Save karo.', textBoxes: [{ role: 'hook', x: 120, y: 300, w: 800, h: 160, fontPx: 64 }], ...over,
});
const errs = (p: Record<string, unknown>, k = kit(), packDir = '') => checkSeriesPost(p, k, { packDir, banned: ['free course'] }).errors;

describe('weekly series kit (owner 2026-12-15)', () => {
  it('a good carousel and a good Reel pass', () => {
    expect(errs(tally())).toEqual([]);
    expect(errs(reel())).toEqual([]);
  });

  it('stops the wrong template, an unapproved template and an unknown series', () => {
    expect(errs(tally({ templateId: 'DAHdOTHER01' }))[0]).toMatch(/approved template/);
    expect(errs(tally({ seriesId: 'draft', templateId: 'EAHdDRAFT01' }))[0]).toMatch(/no approved template/);
    expect(errs(tally({ seriesId: 'nope' }))[0]).toMatch(/unknown series/i);
  });

  it('stops headline length, slide count, banned words and more than one call to action', () => {
    expect(errs(reel({ headline: 'one two three four five six seven' })).join()).toMatch(/headline/i);
    expect(errs(reel({ headline: '' })).join()).toMatch(/headline/i);
    expect(errs(tally({ mediaFiles: slides(4) })).join()).toMatch(/7 to 10 slides/);
    expect(errs(tally({ instagramCaption: 'A FREE  course for you' })).join()).toMatch(/free course/);
    expect(errs(tally({ cta: ['save', 'share'] })).join()).toMatch(/one call to action/);
    expect(errs(tally({ cta: ['comment_answer'] })).join()).toMatch(/call to action/);
  });

  it('stops Reel text outside the safe zone, a small hook, or no recorded text boxes', () => {
    const box = { role: 'hook', x: 120, y: 300, w: 800, h: 160, fontPx: 64 };
    expect(errs(reel({ textBoxes: [{ ...box, y: 100 }] })).join()).toMatch(/safe zone/);
    expect(errs(reel({ textBoxes: [{ ...box, role: 'logo', y: 1600 }] })).join()).toMatch(/safe zone/);
    expect(errs(reel({ textBoxes: [{ ...box, x: 60 }] })).join()).toMatch(/safe zone/);
    expect(errs(reel({ textBoxes: [{ ...box, fontPx: 40 }] })).join()).toMatch(/45 px/);
    expect(errs(reel({ textBoxes: undefined })).join()).toMatch(/textBoxes/);
  });

  it('stops a promised file that is missing or cannot be sent', () => {
    const promise = { instagramCaption: "Comment EXCEL and we'll send the practice file" };
    expect(errs(tally(promise)).join()).toMatch(/promises a file/);
    const packDir = tmp();
    writeFileSync(join(packDir, 'sheet.pdf'), 'x');
    const withFile = { ...promise, promisedFile: './sheet.pdf' };
    expect(errs(tally(withFile), kit(), packDir).join()).toMatch(/DM/);
    expect(errs(tally(withFile), kit({ dmActive: true }), packDir)).toEqual([]);
    expect(errs(tally({ ...promise, promisedFile: './none.pdf' }), kit({ dmActive: true }), packDir).join()).toMatch(/does not exist/);
  });

  it('warns, and does not stop, for a claim with no source or a hook type outside the series', () => {
    const a = checkSeriesPost(tally({ instagramCaption: '99% log galat karte hain. Save karo.' }), kit(), { packDir: '', banned: [] });
    expect(a.errors).toEqual([]);
    expect(a.warnings.join()).toMatch(/99%/);
    expect(checkSeriesPost(tally({ headline: 'Salary ₹50,000 wali job' }), kit(), {}).warnings.join()).toMatch(/₹50,000/);
    expect(checkSeriesPost(tally({ instagramCaption: '99% ...', claimSource: 'https://x.test' }), kit(), {}).warnings).toEqual([]);
    expect(checkSeriesPost(tally({ hookType: 'named_hero' }), kit(), {}).warnings.join()).toMatch(/hook type/);
  });

  it('picks a day, and the prompt block carries the template, beats and call to action', () => {
    expect(seriesForDay(kit(), 'tue').map((s: { id: string }) => s.id)).toEqual(['tally']);
    const block = seriesPromptBlock(kit(), 'tally');
    expect(block).toContain('EAHdCHEAT01');
    expect(block).toContain('slide 1');
    expect(() => seriesPromptBlock(kit(), 'draft')).toThrow(/no approved template/);
    expect(() => seriesPromptBlock(kit(), 'nope')).toThrow(/unknown series/i);
  });

  it('the three real brand files are valid', () => {
    for (const id of ['futurevision', 'nerdit', 'shaurya-creation']) {
      const k = loadSeriesKit(id);
      expect(k, id).toBeTruthy();
      expect(seriesKitErrors(k), id).toEqual([]);
    }
    expect(loadSeriesKit('akruti-sarees')).toBeNull();
    expect(loadSeriesKit('../secrets')).toBeNull();
  });
});

describe('pack check with series posts', () => {
  const setup = () => {
    const d = tmp();
    const brandsDir = join(d, 'brands');
    mkdirSync(join(brandsDir, 'futurevision'), { recursive: true });
    writeFileSync(join(brandsDir, 'futurevision', 'series.json'), JSON.stringify(kit()));
    const catalog = join(d, 'catalog.md');
    writeFileSync(catalog, '| 2026-12-15 | DAHdFRESH01 | fresh |\n| 2026-12-15 | EAHdCHEAT01 | series |');
    const used = join(d, 'used.json');
    writeFileSync(used, JSON.stringify({ EAHdCHEAT01: { packDir: 'D:/earlier' } }));
    return { d, brandsDir, catalog, used };
  };

  it('allows the same series template every week and never lists it as used', () => {
    const s = setup();
    const r = validateCanvaPackManifest({ brandId: 'futurevision', posts: [tally()] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(r).toMatchObject({ ok: true, templateIds: [] });
  });

  it('checks a mixed pack post by post', () => {
    const s = setup();
    const fresh = { title: 'Diwali', format: 'feed', templateId: 'DAHdFRESH01' };
    const ok = validateCanvaPackManifest({ brandId: 'futurevision', templateSource: 'canva:DAHdFRESH01', posts: [tally(), fresh] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(ok).toMatchObject({ ok: true, templateIds: ['DAHdFRESH01'] });
    const noTemplate = validateCanvaPackManifest({ brandId: 'futurevision', posts: [tally(), { title: 'Diwali' }] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(noTemplate.ok).toBe(false);
  });

  it('refuses a one-off post on a series template, a bad series post, and a series post for a brand with no series file', () => {
    const s = setup();
    const oneOff = { brandId: 'futurevision', templateSource: 'canva:DAHdFRESH01', posts: [{ title: 'x', templateId: 'EAHdCHEAT01' }] };
    expect(validateCanvaPackManifest(oneOff, s.catalog, s.used, s.d, s.brandsDir).ok).toBe(false);
    const bad = validateCanvaPackManifest({ brandId: 'futurevision', posts: [tally({ cta: [] })] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(bad).toMatchObject({ ok: false, error: expect.stringMatching(/one call to action/) });
    const none = validateCanvaPackManifest({ brandId: 'akruti-sarees', posts: [tally()] }, s.catalog, s.used, s.d, s.brandsDir);
    expect(none).toMatchObject({ ok: false, error: expect.stringMatching(/series/) });
  });

  it('a broken series file gives a clear error for series posts and does not touch other posts', () => {
    const s = setup();
    writeFileSync(join(s.brandsDir, 'futurevision', 'series.json'), '{ broken');
    expect(validateCanvaPackManifest({ brandId: 'futurevision', posts: [tally()] }, s.catalog, s.used, s.d, s.brandsDir)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/series\.json/),
    });
    const fresh = { brandId: 'futurevision', templateSource: 'canva:DAHdFRESH01', posts: [{ title: 'x', templateId: 'DAHdFRESH01' }] };
    expect(validateCanvaPackManifest(fresh, s.catalog, s.used, s.d, s.brandsDir).ok).toBe(true);
  });

  it('the job prompt for a series names its template and drops the gallery step', () => {
    const p = buildPluginPackJobPrompt({ brandId: 'futurevision', packDir: 'D:/p', seriesId: 'tally', seriesKit: kit() });
    expect(p).toContain('EAHdCHEAT01');
    expect(p).toContain('create-design-from-brand-template');
    expect(p).not.toContain('open `canva.com/templates`');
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
