import { describe, expect, it } from 'vitest';
import { checkVisualUpload, cleanMotionVisuals, visualUrlPrefix } from '../src/pcVisuals';

const GIF = Buffer.from('GIF89a' + 'x'.repeat(30)).toString('base64');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(30)]).toString('base64');

describe('PC writer visuals upload (fix 53)', () => {
  it('takes a GIF or PNG of the right kind and size into the brand\'s visuals folder', () => {
    const ok = checkVisualUpload({ brandId: 'nerdit', name: 'motion-1.gif', contentType: 'image/gif', dataBase64: GIF }, '2026-12-12');
    expect(ok.path).toBe('brands/nerdit/article-visuals/2026-12-12/motion-1.gif');
    expect(ok.bytes.subarray(0, 6).toString()).toBe('GIF89a');
    expect(checkVisualUpload({ brandId: 'nerdit', name: 'still.png', contentType: 'image/png', dataBase64: PNG }, '2026-12-12').contentType).toBe('image/png');
  });

  it('refuses another file type, a file that is not what it says, a bad name or more than 3.5 MB', () => {
    expect(() => checkVisualUpload({ brandId: 'nerdit', name: 'x.svg', contentType: 'image/svg+xml', dataBase64: GIF }, 'd')).toThrow(/GIF or PNG/);
    expect(() => checkVisualUpload({ brandId: 'nerdit', name: 'x.gif', contentType: 'image/gif', dataBase64: PNG }, 'd')).toThrow(/not a GIF/);
    expect(() => checkVisualUpload({ brandId: 'nerdit', name: '../x.gif', contentType: 'image/gif', dataBase64: GIF }, 'd')).toThrow(/name/);
    const big = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(3.6 * 1024 * 1024)]).toString('base64');
    expect(() => checkVisualUpload({ brandId: 'nerdit', name: 'x.gif', contentType: 'image/gif', dataBase64: big }, 'd')).toThrow(/3.5 MB/);
  });

  it('keeps only visuals stored in this brand\'s own visuals folder', () => {
    const prefix = visualUrlPrefix('fv-brand-studio.firebasestorage.app', 'nerdit');
    const mine = { gif: `${prefix}2026-12-12%2Fmotion-1.gif?alt=media&token=t`, png: `${prefix}2026-12-12%2Fmotion-1.png?alt=media&token=t`, style: 'journey', caption: 'Flow.' };
    const foreign = { ...mine, gif: 'https://evil.example/x.gif' };
    const otherBrand = { ...mine, gif: mine.gif.replace('nerdit', 'futurevision') };
    expect(cleanMotionVisuals([mine, foreign, otherBrand, { ...mine, style: 'meme' }], prefix)).toEqual([mine]);
  });
});

describe('post media upload (daily posts, owner 2026-12-14)', () => {
  const mp4 = (bytes: number) => Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.alloc(bytes)]).toString('base64');

  it('takes an MP4 into the post media folder when purpose is post', () => {
    const ok = checkVisualUpload({ brandId: 'nerdit', name: 'reel-1.mp4', contentType: 'video/mp4', dataBase64: mp4(100), purpose: 'post' }, '2026-12-15');
    expect(ok.path).toBe('brands/nerdit/post-media/2026-12-15/reel-1.mp4');
    expect(ok.contentType).toBe('video/mp4');
    const png = checkVisualUpload({ brandId: 'nerdit', name: 'p.png', contentType: 'image/png', dataBase64: PNG, purpose: 'post' }, '2026-12-15');
    expect(png.path).toBe('brands/nerdit/post-media/2026-12-15/p.png');
  });

  it('refuses an MP4 over the limit, a fake MP4, or an MP4 for an article', () => {
    expect(() => checkVisualUpload({ brandId: 'nerdit', name: 'r.mp4', contentType: 'video/mp4', dataBase64: mp4(26 * 1024 * 1024), purpose: 'post' }, 'd')).toThrow(/MB/);
    expect(() => checkVisualUpload({ brandId: 'nerdit', name: 'r.mp4', contentType: 'video/mp4', dataBase64: GIF, purpose: 'post' }, 'd')).toThrow(/not an MP4/);
    expect(() => checkVisualUpload({ brandId: 'nerdit', name: 'r.mp4', contentType: 'video/mp4', dataBase64: mp4(100) }, 'd')).toThrow(/GIF or PNG/);
  });
});
