import type { MediaMeta } from '@brand-studio/shared';

/** Inspects natural pixel dimensions and duration of a local image or video File. */
export function inspectMediaFile(file: File): Promise<MediaMeta> {
  const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
  const fallbackMeta = (durationSec = isVideo ? 15 : 0): MediaMeta => ({
    kind: isVideo ? 'video' : 'image',
    width: 1080,
    height: isVideo ? 1920 : 1350,
    ...(isVideo ? { durationSec, hasAudio: true } : {}),
    filename: file.name,
  });

  return new Promise((resolve) => {
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      resolve(fallbackMeta());
      return;
    }

    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (meta: MediaMeta) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(meta);
    };
    const timer = setTimeout(() => finish(fallbackMeta()), 350);

    if (isVideo) {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.onloadedmetadata = () => {
        finish({
          kind: 'video',
          width: vid.videoWidth || 1080,
          height: vid.videoHeight || 1920,
          durationSec: Math.round(vid.duration || 0),
          hasAudio: true,
          filename: file.name,
        });
      };
      vid.onerror = () => finish(fallbackMeta(0));
      vid.src = url;
      return;
    }

    const img = new Image();
    img.onload = () => {
      finish({
        kind: 'image',
        width: img.naturalWidth || 1080,
        height: img.naturalHeight || 1350,
        filename: file.name,
      });
    };
    img.onerror = () => finish(fallbackMeta());
    img.src = url;
  });
}
