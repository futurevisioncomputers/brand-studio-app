import {
  cleanMadeByTool,
  isVideoMediaUrl,
  istDayAndTime,
  toIstIsoString,
  type BrandProfile,
  type SocialFormat,
  type SocialPlatform,
  type SocialPost,
} from '@brand-studio/shared';
import { defaultPlatformsForFormat } from './googleWorkspace';

/**
 * Owner 2026-12-14: the PC makes each daily post's picture or Reel in Canva and saves it here.
 * - bridge-record-pack: remembers the pack folder on the design request (so a retry can reuse it);
 * - bridge-save-post: a daily_post request becomes a new pending post; a post_picture request fills the media of
 *   its existing post and keeps that post's captions.
 * Every call is refused unless the job named holds the request.
 */
export class PcPostError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface HeldRequest {
  id: string;
  brandId: string;
  status?: string;
  jobId?: string;
  source?: string;
  format?: string;
  topic?: string;
  targetKeyword?: string;
  scheduledAt?: string;
  postId?: string;
}

/** The start of every download link of this brand's post media. */
export function postMediaPrefix(bucket: string, brandId: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(`brands/${brandId}/post-media/`)}`;
}

function assertHeld(jobId: unknown, dr: HeldRequest | null | undefined): asserts dr is HeldRequest {
  if (!dr) throw new PcPostError(404, 'Design request not found.');
  if (dr.status !== 'in_progress' || !dr.jobId || dr.jobId !== String(jobId || '')) {
    throw new PcPostError(409, 'That job does not hold this design request.');
  }
}

export function checkRecordPack(
  body: { jobId?: unknown; packDir?: unknown; files?: unknown },
  dr: HeldRequest | null | undefined,
): { packDir: string; packFiles: string[] } {
  assertHeld(body.jobId, dr);
  const packDir = String(body.packDir || '').trim().slice(0, 400);
  if (!packDir) throw new PcPostError(400, 'packDir is required.');
  const files = Array.isArray(body.files) ? body.files : [];
  const packFiles = files
    .map((f) => String(f || '').trim())
    .filter((f) => f && f.length <= 300 && !f.includes('..'))
    .slice(0, 40);
  return { packDir, packFiles };
}

/** The brand's daily post time: dailyPostTimeIst, else the rulebook's first exact time, else 09:30. */
export function dailySlotHhmm(brand: Pick<BrandProfile, 'dailyPostTimeIst'> & { creative?: { rulebook?: { schedule?: { exactTimes?: string[] } } } }): string {
  if (/^\d{2}:\d{2}$/.test(brand.dailyPostTimeIst || '')) return brand.dailyPostTimeIst as string;
  const first = brand.creative?.rulebook?.schedule?.exactTimes?.[0] || '';
  return /^\d{2}:\d{2}$/.test(first) ? first : '09:30';
}

/** Today's or a later day's daily slot, on the first IST day with no other post of this brand. */
export function nextFreeDailySlot(brand: Parameters<typeof dailySlotHhmm>[0], takenIsos: readonly string[], nowIso: string): string {
  const hhmm = dailySlotHhmm(brand);
  const taken = new Set(takenIsos.map((iso) => istDayAndTime(iso)?.dateKey).filter(Boolean));
  const todayKey = istDayAndTime(nowIso)?.dateKey || nowIso.slice(0, 10);
  let slot = toIstIsoString(`${todayKey}T${hhmm}`) as string;
  for (let i = 0; i < 60; i += 1) {
    const key = istDayAndTime(slot)?.dateKey;
    if (Date.parse(slot) > Date.parse(nowIso) && key && !taken.has(key)) return slot;
    slot = new Date(Date.parse(slot) + 86_400_000).toISOString();
  }
  return slot;
}

const FORMATS: readonly SocialFormat[] = ['reel', 'carousel', 'feed', 'story'] as SocialFormat[];

export type SavePostPlan =
  | {
      kind: 'create';
      post: Omit<SocialPost, 'id'> & { designRequestId: string };
      companionPosts?: Array<Omit<SocialPost, 'id'> & { designRequestId: string }>;
    }
  | { kind: 'update'; postId: string; patch: { mediaUrls: string[]; status: 'pending'; scheduledAt: string; updatedAt: string } };

export function planSavePost(
  body: { jobId?: unknown; mediaUrls?: unknown; coverUrl?: unknown; captions?: unknown; provider?: unknown },
  dr: HeldRequest | null | undefined,
  ctx: {
    bucket: string;
    brand: Parameters<typeof dailySlotHhmm>[0] & { id: string; website?: string };
    nowIso: string;
    takenIsos: readonly string[];
    connectedPlatforms?: readonly SocialPlatform[];
  },
): SavePostPlan {
  assertHeld(body.jobId, dr);
  const prefix = postMediaPrefix(ctx.bucket, dr.brandId);
  const mediaUrls = (Array.isArray(body.mediaUrls) ? body.mediaUrls : []).map((u) => String(u || '').trim()).slice(0, 10);
  if (mediaUrls.length === 0) throw new PcPostError(400, 'At least one media link is required.');
  if (mediaUrls.some((u) => !u.startsWith(prefix))) throw new PcPostError(400, "Every media link must be one of this brand's uploaded post media.");
  const rawCoverUrl = typeof body.coverUrl === 'string' ? body.coverUrl.trim() : '';
  if (rawCoverUrl && !rawCoverUrl.startsWith(prefix)) {
    throw new PcPostError(400, "The cover link must be one of this brand's uploaded post media.");
  }

  if (dr.source === 'post_picture') {
    if (!dr.postId) throw new PcPostError(400, 'This picture request names no post.');
    return {
      kind: 'update',
      postId: dr.postId,
      patch: { mediaUrls, status: 'pending', scheduledAt: nextFreeDailySlot(ctx.brand, ctx.takenIsos, ctx.nowIso), updatedAt: ctx.nowIso },
    };
  }
  if (dr.source !== 'daily_post') throw new PcPostError(400, 'Only daily post and post picture requests are saved here.');

  const c = (body.captions && typeof body.captions === 'object' ? body.captions : {}) as Record<string, unknown>;
  const instagramCaption = String(c.instagramCaption || '').trim().slice(0, 2200);
  const facebookText = String(c.facebookText || '').trim().slice(0, 5000);
  const linkedinText = String(c.linkedinText || '').trim().slice(0, 3000);
  const googleBusinessText = String(c.googleBusinessText || '').trim().slice(0, 1500);
  if (!instagramCaption) throw new PcPostError(400, 'The Instagram caption is required.');
  const format = (FORMATS.includes(dr.format as SocialFormat) ? dr.format : 'carousel') as SocialFormat;
  const generatedBy = cleanMadeByTool(body.provider);
  const brand = ctx.brand as BrandProfile;
  const scheduledAt = dr.scheduledAt || nextFreeDailySlot(ctx.brand, ctx.takenIsos, ctx.nowIso);
  const platforms = defaultPlatformsForFormat(brand, format, ctx.connectedPlatforms);
  const gbpSummary = googleBusinessText || (facebookText || instagramCaption).slice(0, 1500);
  const stillPhoto =
    rawCoverUrl ||
    mediaUrls.find((u) => !isVideoMediaUrl(u, format)) ||
    '';
  const gbpEnabled = brand.creative?.rulebook?.platforms?.google_business?.enabled !== false;
  const gbpConnected = new Set(ctx.connectedPlatforms ?? []).has('google_business');
  const companionPosts: Array<Omit<SocialPost, 'id'> & { designRequestId: string }> =
    format === 'reel' && gbpEnabled && gbpConnected && stillPhoto
      ? [
          {
            brandId: dr.brandId,
            title: String(dr.targetKeyword || dr.topic || 'Daily update').slice(0, 120),
            format: 'feed',
            status: 'pending',
            platforms: ['google_business'],
            instagramCaption,
            facebookText: facebookText || instagramCaption,
            linkedinText: linkedinText || instagramCaption,
            googleBusinessText: gbpSummary,
            ...(brand.website ? { url: brand.website } : {}),
            mediaUrls: [stillPhoto],
            scheduledAt,
            results: {},
            designRequestId: dr.id,
            ...(generatedBy ? { generatedBy } : {}),
            createdBy: 'pc-daily-post',
            createdAt: ctx.nowIso,
            updatedAt: ctx.nowIso,
          },
        ]
      : [];

  return {
    kind: 'create',
    post: {
      brandId: dr.brandId,
      title: String(dr.targetKeyword || dr.topic || 'Daily post').slice(0, 120),
      format,
      status: 'pending',
      platforms,
      instagramCaption,
      facebookText: facebookText || instagramCaption,
      linkedinText: linkedinText || instagramCaption,
      ...(platforms.includes('google_business') ? { googleBusinessText: gbpSummary } : {}),
      ...(rawCoverUrl ? { coverUrl: rawCoverUrl } : {}),
      mediaUrls,
      scheduledAt,
      results: {},
      designRequestId: dr.id,
      ...(generatedBy ? { generatedBy } : {}),
      createdBy: 'pc-daily-post',
      createdAt: ctx.nowIso,
      updatedAt: ctx.nowIso,
    },
    ...(companionPosts.length > 0 ? { companionPosts } : {}),
  };
}
