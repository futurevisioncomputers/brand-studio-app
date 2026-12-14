import type { ArticleMotionVisual } from '@brand-studio/shared';

/** Fix 53: the PC daily writer uploads each animated visual (GIF) and its still (PNG) through brandApi. */
export const MAX_VISUAL_BYTES = 3.5 * 1024 * 1024;
const MOTION_STYLES: readonly ArticleMotionVisual['style'][] = ['journey', 'data', 'story', 'bands', 'chart'];

/**
 * Owner 2026-12-14: a daily post's MP4 Reel. Kept under the functions request limit (32 MB) once base64 grows it by a third.
 */
export const MAX_POST_VIDEO_BYTES = 22 * 1024 * 1024;

const MAGIC: Record<string, { ext: string; head: (b: Buffer) => boolean; label: string; postOnly?: boolean }> = {
  'image/gif': { ext: '.gif', head: (b) => b.subarray(0, 6).toString('latin1') === 'GIF89a' || b.subarray(0, 6).toString('latin1') === 'GIF87a', label: 'a GIF' },
  'image/png': { ext: '.png', head: (b) => b.length > 8 && b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG', label: 'a PNG' },
  'video/mp4': { ext: '.mp4', head: (b) => b.length > 12 && b.subarray(4, 8).toString('latin1') === 'ftyp', label: 'an MP4', postOnly: true },
};

/**
 * Checks one upload and returns where it goes. Throws a plain message the endpoint turns into a 400.
 * purpose 'post' (a daily post's picture or Reel) goes to brands/<id>/post-media/ and may be an MP4.
 */
export function checkVisualUpload(
  body: { brandId?: unknown; name?: unknown; contentType?: unknown; dataBase64?: unknown; purpose?: unknown },
  day: string,
): { path: string; contentType: string; bytes: Buffer } {
  const brandId = String(body.brandId || '');
  if (!/^[a-z0-9-]{2,64}$/.test(brandId)) throw new Error('brandId is required.');
  const forPost = body.purpose === 'post';
  const contentType = String(body.contentType || '');
  const kind = MAGIC[contentType];
  if (!kind || (kind.postOnly && !forPost)) throw new Error(forPost ? 'Only a GIF, PNG or MP4 can be uploaded.' : 'Only a GIF or PNG visual can be uploaded.');
  const name = String(body.name || '');
  if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(name) || name.includes('..') || !name.toLowerCase().endsWith(kind.ext)) {
    throw new Error(`The file name must be plain and end in ${kind.ext}.`);
  }
  const max = kind.postOnly ? MAX_POST_VIDEO_BYTES : MAX_VISUAL_BYTES;
  const tooBig = kind.postOnly ? `A video can be at most ${max / 1024 / 1024} MB.` : 'A visual can be at most 3.5 MB.';
  const b64 = String(body.dataBase64 || '');
  if (b64.length > Math.ceil((max * 4) / 3) + 8) throw new Error(tooBig);
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length > max) throw new Error(tooBig);
  if (!kind.head(bytes)) throw new Error(`The file is not ${kind.label}.`);
  const folder = forPost ? 'post-media' : 'article-visuals';
  return { path: `brands/${brandId}/${folder}/${day}/${name}`, contentType, bytes };
}

/** The start of every download link of this brand's uploaded visuals. */
export function visualUrlPrefix(bucket: string, brandId: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(`brands/${brandId}/article-visuals/`)}`;
}

export function visualDownloadUrl(bucket: string, path: string, token: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** Keeps only motion visuals whose GIF and PNG live in this brand's visuals folder. */
export function cleanMotionVisuals(raw: unknown, prefix: string): ArticleMotionVisual[] {
  if (!Array.isArray(raw)) return [];
  const out: ArticleMotionVisual[] = [];
  for (const v of raw.slice(0, 8)) {
    if (!v || typeof v !== 'object') continue;
    const item = v as Record<string, unknown>;
    const gif = String(item.gif || '');
    const png = String(item.png || '');
    const style = String(item.style || '') as ArticleMotionVisual['style'];
    if (!gif.startsWith(prefix) || !png.startsWith(prefix) || !MOTION_STYLES.includes(style)) continue;
    out.push({
      gif,
      png,
      style,
      caption: String(item.caption || '').slice(0, 200),
      ...(item.alt ? { alt: String(item.alt).slice(0, 300) } : {}),
    });
  }
  return out;
}
