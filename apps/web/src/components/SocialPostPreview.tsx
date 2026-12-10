import { useEffect, useRef, useState } from 'react';
import {
  isVideoMediaUrl,
  type BrandProfile,
  type MediaMeta,
  type SocialConnectionSummary,
  type SocialFormat,
  type SocialPlatform,
  type SocialPost,
} from '@brand-studio/shared';
import { ChevronLeft, ChevronRight, Eye, Film, ImageIcon, Link2, Music, Volume2, VolumeX, X } from 'lucide-react';
import { PLATFORM_DISPLAY_META, SocialPlatformIcon } from './SocialPlatformBadge';

export const MANUAL_REEL_AUDIO_PRESETS = [
  'Trending Instagram Reels audio (attach before publishing)',
  'Aesthetic ethnic / acoustic instrumental (Instagram Audio Library)',
  'Upbeat festive beat drop (Instagram Audio Library)',
] as const;

export interface PreviewPostData {
  id?: string;
  title: string;
  format: SocialFormat;
  platforms: SocialPlatform[];
  instagramCaption: string;
  facebookText?: string;
  linkedinText?: string;
  pinterestTitle?: string;
  pinterestText?: string;
  youtubeTitle?: string;
  youtubeText?: string;
  googleBusinessText?: string;
  threadsText?: string;
  blueskyText?: string;
  firstComment?: string;
  searchKeyword?: string;
  collaborators?: string[];
  isTrialReel?: boolean;
  documentUrl?: string;
  documentTitle?: string;
  mediaUrls: string[];
  mediaMeta?: MediaMeta;
  trackedLinkCode?: string;
  manualMusicCue?: string;
}

function getPlatformPreviewText(post: PreviewPostData, platform: SocialPlatform): { headline?: string; body: string } {
  switch (platform) {
    case 'facebook':
      return { body: post.facebookText || post.instagramCaption || post.title };
    case 'linkedin':
      return { body: post.linkedinText || post.instagramCaption || post.title };
    case 'youtube':
      return {
        headline: post.youtubeTitle || post.title,
        body: post.youtubeText || post.instagramCaption || post.title,
      };
    case 'pinterest':
      return {
        headline: post.pinterestTitle || post.title,
        body: post.pinterestText || post.instagramCaption || post.title,
      };
    case 'google_business':
      return { body: post.googleBusinessText || post.facebookText || post.instagramCaption || post.title };
    case 'threads':
      return { body: post.threadsText || post.linkedinText || post.instagramCaption || post.title };
    case 'bluesky':
      return { body: post.blueskyText || post.linkedinText || post.instagramCaption || post.title };
    case 'instagram':
    default:
      return { body: post.instagramCaption || post.facebookText || post.title };
  }
}

/** Renders an uploaded photo or playable video inside a fixed-aspect frame. */
export function SocialMediaFrame({
  mediaUrls,
  format,
  mediaMeta,
  title,
  compact = false,
  manualMusicCue,
}: {
  mediaUrls: readonly string[];
  format: SocialFormat;
  mediaMeta?: MediaMeta;
  title: string;
  compact?: boolean;
  manualMusicCue?: string;
}) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [testAudioFile, setTestAudioFile] = useState<File | null>(null);
  const [testAudioUrl, setTestAudioUrl] = useState('');
  const [muteOriginalVideo, setMuteOriginalVideo] = useState(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const safeUrls = mediaUrls.filter(Boolean);
  useEffect(() => {
    setSlideIdx(0);
  }, [mediaUrls.length, mediaUrls[0]]);

  useEffect(() => {
    if (!testAudioFile) {
      setTestAudioUrl('');
      return;
    }
    const objUrl = URL.createObjectURL(testAudioFile);
    setTestAudioUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [testAudioFile]);

  function syncAudioToVideo(action: 'play' | 'pause' | 'seek') {
    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video || !audio || !testAudioUrl) return;
    if (Math.abs((audio.currentTime || 0) - (video.currentTime || 0)) > 0.25 || action === 'seek') {
      try {
        audio.currentTime = video.currentTime || 0;
      } catch {
        // ignore unseekable metadata state
      }
    }
    if (action === 'play') {
      audio.play?.()?.catch?.(() => {});
    } else if (action === 'pause') {
      audio.pause?.();
    }
  }

  if (safeUrls.length === 0) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 bg-stone-100 text-slate-400 ${
          compact ? 'h-40 w-full sm:w-40' : 'h-64 w-full'
        }`}
      >
        <ImageIcon className="h-6 w-6" />
        <span className="mt-1 text-[11px] font-semibold">No media attached</span>
      </div>
    );
  }

  const activeUrl = safeUrls[Math.min(slideIdx, safeUrls.length - 1)];
  const isVideo = isVideoMediaUrl(activeUrl, format, mediaMeta?.kind);
  const aspectClass = format === 'reel' || format === 'story' ? 'aspect-[9/16]' : 'aspect-[4/5]';

  return (
    <div className="space-y-1.5">
      <div
        className={`relative overflow-hidden rounded-xl border border-stone-200 bg-slate-950 ${
          compact ? `${aspectClass} w-full max-w-[170px]` : `${aspectClass} mx-auto w-full max-w-[300px]`
        }`}
      >
        {isVideo ? (
          <video
            ref={videoRef}
            key={activeUrl}
            src={activeUrl}
            controls
            muted={Boolean(testAudioUrl && muteOriginalVideo)}
            playsInline
            preload="metadata"
            onPlay={() => syncAudioToVideo('play')}
            onPause={() => syncAudioToVideo('pause')}
            onEnded={() => syncAudioToVideo('pause')}
            onSeeked={() => syncAudioToVideo('seek')}
            aria-label={title || 'Video preview'}
            className="h-full w-full object-contain"
          />
        ) : (
          <img
            src={activeUrl}
            alt={title || 'Post visual preview'}
            loading="lazy"
            className="h-full w-full object-contain"
          />
        )}

        <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-black/65 px-2 py-0.5 text-[10px] font-bold text-white uppercase">
          {isVideo ? <Film className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}
          {format}
        </span>

        {safeUrls.length > 1 && (
          <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white">
            <button
              type="button"
              aria-label="Previous slide"
              onClick={() => setSlideIdx((i) => (i - 1 + safeUrls.length) % safeUrls.length)}
              className="p-0.5 hover:text-amber-300"
            >
              <ChevronLeft className="h-3 w-3" />
            </button>
            <span>
              {slideIdx + 1}/{safeUrls.length}
            </span>
            <button
              type="button"
              aria-label="Next slide"
              onClick={() => setSlideIdx((i) => (i + 1) % safeUrls.length)}
              className="p-0.5 hover:text-amber-300"
            >
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {isVideo && !compact && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5 text-[11px] text-slate-700 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-extrabold text-indigo-950">
              <Music className="h-3.5 w-3.5 text-indigo-700" /> Preview Reel with Test Music Track
            </span>
            {testAudioUrl && (
              <button
                type="button"
                onClick={() => setMuteOriginalVideo((m) => !m)}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-0.5 font-bold text-indigo-900"
              >
                {muteOriginalVideo ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                {muteOriginalVideo ? 'Video audio muted' : 'Blending video audio'}
              </button>
            )}
          </div>
          {manualMusicCue && (
            <p className="text-[11px] font-semibold text-indigo-900">
              Instagram cue: {manualMusicCue}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-bold text-slate-800 hover:bg-stone-50">
              {testAudioFile ? `Track: ${testAudioFile.name}` : 'Pick Test Audio (.mp3 / .m4a / .wav)'}
              <input
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => setTestAudioFile(e.target.files?.[0] ?? null)}
              />
            </label>
            {testAudioFile && (
              <button
                type="button"
                onClick={() => setTestAudioFile(null)}
                className="rounded-lg border border-stone-300 bg-white px-2 py-1 font-semibold text-slate-600 hover:bg-stone-50"
              >
                Clear Track
              </button>
            )}
          </div>
          {testAudioUrl && (
            <audio
              ref={audioRef}
              src={testAudioUrl}
              controls
              className="h-8 w-full"
            />
          )}
          <p className="text-[10px] text-slate-500">
            Instagram&apos;s app music library cannot stream outside Instagram; attach a local track above and press Play on the video to test look + timing together.
          </p>
        </div>
      )}
    </div>
  );
}

/** Realistic platform-by-platform social post mockup card used both in Composer and Approval Modal. */
export function SocialFeedMockup({
  post,
  brand,
  connections = [],
}: {
  post: PreviewPostData;
  brand?: BrandProfile;
  connections?: readonly SocialConnectionSummary[];
}) {
  const availablePlatforms: SocialPlatform[] = post.platforms.length > 0 ? post.platforms : ['instagram'];
  const [selectedPlatform, setSelectedPlatform] = useState<SocialPlatform>(availablePlatforms[0]);

  useEffect(() => {
    if (!availablePlatforms.includes(selectedPlatform)) {
      setSelectedPlatform(availablePlatforms[0]);
    }
  }, [availablePlatforms.join(','), selectedPlatform]);

  const activePlatform = availablePlatforms.includes(selectedPlatform) ? selectedPlatform : availablePlatforms[0];
  const conn = connections.find((c) => c.platform === activePlatform);
  const meta = PLATFORM_DISPLAY_META[activePlatform];
  const accountName = conn?.connected ? conn.accountLabel || conn.accountId || brand?.name : brand?.handle || brand?.name || 'Brand Account';
  const copy = getPlatformPreviewText(post, activePlatform);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {availablePlatforms.map((plat) => {
          const pMeta = PLATFORM_DISPLAY_META[plat];
          const pConn = connections.find((c) => c.platform === plat);
          const active = plat === activePlatform;
          return (
            <button
              key={plat}
              type="button"
              onClick={() => setSelectedPlatform(plat)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-stone-300 bg-white text-slate-700 hover:bg-stone-50'
              }`}
            >
              <SocialPlatformIcon platform={plat} className="h-3.5 w-3.5" />
              <span>{pMeta.label}</span>
              {pConn?.connected && pConn.accountLabel && (
                <span className="max-w-[110px] truncate text-[10px] font-normal opacity-75">
                  ({pConn.accountLabel})
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-stone-100 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-black text-white"
              style={{ backgroundColor: brand?.creative.primaryColor || '#0f172a' }}
            >
              {(brand?.name || 'B').slice(0, 2).toUpperCase()}
            </div>
            <div>
              <p className="text-xs font-extrabold text-slate-900">{accountName}</p>
              <p className="flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                <SocialPlatformIcon platform={activePlatform} className={`h-3 w-3 ${meta.iconBgClass}`} />
                <span>{meta.label}</span>
                <span>· {post.format === 'reel' && activePlatform === 'youtube' ? 'YouTube Short' : post.format.toUpperCase()}</span>
              </p>
            </div>
          </div>
          {!conn?.connected && (
            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
              Account not connected
            </span>
          )}
        </div>

        <div className="bg-stone-50 p-3">
          <SocialMediaFrame
            mediaUrls={post.mediaUrls}
            format={post.format}
            mediaMeta={post.mediaMeta}
            title={post.title}
            manualMusicCue={post.manualMusicCue}
          />
        </div>

        <div className="space-y-2 border-t border-stone-100 px-4 py-3 text-xs text-slate-800">
          {post.documentUrl && activePlatform === 'linkedin' && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] font-bold text-sky-900">
              LinkedIn PDF Carousel attached: {post.documentTitle || 'document.pdf'}
            </div>
          )}
          {copy.headline && <p className="font-extrabold text-slate-900">{copy.headline}</p>}
          <p className="whitespace-pre-line leading-relaxed">{copy.body || 'Post caption appears here.'}</p>
          {post.firstComment && (
            <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-[11px] text-slate-700">
              <span className="font-bold text-slate-900">First comment:</span> {post.firstComment}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
            {post.trackedLinkCode && (
              <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2 py-0.5 font-bold text-teal-800">
                <Link2 className="h-3 w-3" /> /l/{post.trackedLinkCode}
              </span>
            )}
            {post.isTrialReel && post.format === 'reel' && (
              <span className="rounded-md bg-violet-50 px-2 py-0.5 font-bold text-violet-900">
                Trial Reel (Non-followers)
              </span>
            )}
            {post.collaborators && post.collaborators.length > 0 && (
              <span className="rounded-md bg-pink-50 px-2 py-0.5 font-bold text-pink-900">
                Collab: {post.collaborators.map((c) => `@${c.replace(/^@+/, '')}`).join(', ')}
              </span>
            )}
            {post.searchKeyword && (
              <span className="rounded-md bg-amber-50 px-2 py-0.5 font-bold text-amber-900">
                SEO: {post.searchKeyword}
              </span>
            )}
            {brand?.branches && <span className="font-semibold text-slate-500">{brand.branches}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Full-screen modal displaying the multi-platform visual mockup before approving a queued post. */
export function SocialPostPreviewModal({
  post,
  brand,
  connections = [],
  onClose,
}: {
  post: SocialPost;
  brand?: BrandProfile;
  connections?: readonly SocialConnectionSummary[];
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${post.title}`}
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
              <Eye className="h-3.5 w-3.5" /> Social Feed Preview
            </p>
            <h2 className="text-sm font-extrabold text-slate-900">{post.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="rounded-lg border border-stone-200 p-1.5 text-slate-500 hover:bg-stone-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <SocialFeedMockup post={post} brand={brand} connections={connections} />
      </div>
    </div>
  );
}
