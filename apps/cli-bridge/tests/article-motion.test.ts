import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkArticleMotions, renderArticleMotions } from '../src/runner.mjs';
import { HAS_NERDIT_PLUGIN } from './localPlugins';

const MD = [
  '# Python vs Data Analytics',
  '',
  'Short answer first.',
  '',
  '## Why it matters',
  '',
  'Meera runs a shop in Surat. She saves sales.csv every day.',
  '',
  '## How the course runs',
  '',
  'You write sales_report.py. The Python interpreter reads each line. The output shows on your screen.',
  '',
  '## Hours and projects',
  '',
  '| Course | Hours |',
  '|---|---|',
  '| Python | 90 |',
  '| Data Analytics | 180 |',
].join('\n');

const journey = {
  v: 1,
  style: 'journey',
  label: 'Your file goes into the Python interpreter, which shows the output.',
  anchorHeading: '## How the course runs',
  caption: 'Your file goes through the interpreter to the output.',
  traveller: { label: 'sales_report.py', icon: 'file' },
  stations: [
    { label: 'Your file', note: 'sales_report.py', icon: 'file', badge: 'saved' },
    { label: 'Python interpreter', note: 'reads each line', icon: 'terminal', badge: 'reading' },
    { label: 'Output', note: 'on your screen', icon: 'screen', badge: 'done' },
  ],
};
const chart = {
  v: 1,
  style: 'chart',
  label: 'Course hours compared.',
  kind: 'bar',
  title: 'Course hours',
  anchorHeading: '## Hours and projects',
  caption: 'Data Analytics runs twice the hours of Python.',
  labels: ['Python', 'Data Analytics'],
  series: [{ name: 'Hours', values: [90, 180] }],
};

const gifWidth = (b: Buffer) => b.readUInt16LE(6);
const pngWidth = (b: Buffer) => b.readUInt32BE(16);

describe.skipIf(!HAS_NERDIT_PLUGIN)('animated article visuals (fix 53)', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  it('refuses a second visual of one style, a story not before the first section, and a number not in the article', async () => {
    const story = {
      v: 1,
      style: 'story',
      label: 'Meera keeps her sales in a file.',
      anchorHeading: '## How the course runs',
      caption: 'Meera saves her sales every day.',
      cast: [{ id: 'owner', name: 'Meera' }],
      panels: [
        { who: 'owner', says: 'I save sales.csv every day.', props: [{ icon: 'file' }] },
        { who: 'owner', says: 'Now I want answers from it.', props: [{ icon: 'chart' }] },
      ],
    };
    const badNumber = { ...chart, style: 'chart', series: [{ name: 'Hours', values: [90, 240] }] };
    const out = await checkArticleMotions(MD, [journey, { ...journey }, story, badNumber]);
    expect(out.kept).toEqual(['motion-1']);
    const reasons = Object.fromEntries(out.refused.map((r: { id: string; reason: string }) => [r.id, r.reason]));
    expect(reasons['motion-2']).toMatch(/second journey/);
    expect(reasons['motion-3']).toMatch(/story goes only before the article's first section/);
    expect(reasons['motion-4']).toMatch(/not in the article text: '240'/);
    expect(out.ok).toBe(false);
  });

  it('records each visual as a looping 960 px GIF (at most 12 s and 3 MB) and a 1600 px PNG', async () => {
    dir = mkdtempSync(join(tmpdir(), 'motion-'));
    const out = await renderArticleMotions(dir, MD, [journey, chart], { primary: '#0f2747', accent: '#b91c1c' });
    expect(out.ok).toBe(true);
    expect(out.visualFiles).toHaveLength(2);
    expect(new Set(out.visualFiles.map((v: { style: string }) => v.style))).toEqual(new Set(['journey', 'chart']));
    for (const v of out.visualFiles) {
      const gif = readFileSync(join(dir, v.relPath));
      expect(gif.subarray(0, 6).toString('ascii')).toBe('GIF89a');
      expect(gifWidth(gif)).toBe(960);
      expect(gif.length).toBeLessThanOrEqual(3 * 1024 * 1024);
      expect(v.gif.durationMs).toBeLessThanOrEqual(12_000);
      const png = readFileSync(join(dir, v.still));
      expect(pngWidth(png)).toBe(1600);
      expect(v.anchorHeading).toMatch(/^## /);
    }
  }, 120_000);
});
