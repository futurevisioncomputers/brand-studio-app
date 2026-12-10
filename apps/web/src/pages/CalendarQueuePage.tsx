import { useMemo, useState } from 'react';
import {
  SOCIAL_PLATFORMS,
  resolvePlatformPostUrl,
  shouldRouteToManualQueue,
  type SocialPlatform,
  type SocialPost,
  type SocialPostStatus,
} from '@brand-studio/shared';
import {
  Check,
  ClipboardCheck,
  ExternalLink,
  Eye,
  Link2,
  PackagePlus,
  PauseCircle,
  Pencil,
  RotateCcw,
  Send,
  SkipForward,
} from 'lucide-react';
import PluginPackImporterModal from '../components/PluginPackImporterModal';
import { SocialPlatformIcon, TargetPlatformRow } from '../components/SocialPlatformBadge';
import { SocialMediaFrame, SocialPostPreviewModal } from '../components/SocialPostPreview';
import { StudioPageHeader } from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';

const STATUS_BADGE: Record<SocialPostStatus, string> = {
  pending: 'bg-amber-100 text-amber-900 border-amber-200',
  scheduled: 'bg-sky-100 text-sky-900 border-sky-200',
  manual_queue: 'bg-indigo-100 text-indigo-900 border-indigo-200',
  posting: 'bg-stone-200 text-slate-800 border-stone-300',
  posted: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  partial: 'bg-orange-100 text-orange-900 border-orange-200',
  failed: 'bg-rose-100 text-rose-900 border-rose-200',
  skipped: 'bg-stone-100 text-slate-600 border-stone-200',
};

const STATUS_LABEL: Record<SocialPostStatus, string> = {
  pending: 'Proposed (Pending Manager)',
  scheduled: 'Scheduled (Auto)',
  manual_queue: 'Poster Manual Queue',
  posting: 'Posting',
  posted: 'Posted',
  partial: 'Partly Posted',
  failed: 'Failed',
  skipped: 'Skipped',
};

const STATUS_FILTERS: { id: 'all' | SocialPostStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending Review' },
  { id: 'manual_queue', label: 'Poster Queue' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'posted', label: 'Posted' },
  { id: 'failed', label: 'Needs Attention' },
  { id: 'skipped', label: 'Skipped' },
];

export default function CalendarQueuePage() {
  const {
    allBrands,
    activeBrand,
    connections,
    posts,
    can,
    approvePost,
    publishPostNow,
    resolveStartedPlatform,
    skipPost,
    restorePost,
    startEditingPost,
    setActiveTab,
  } = useStudio();
  const [platformFilter, setPlatformFilter] = useState<'all' | SocialPlatform>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SocialPostStatus>('all');
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [resolvingKey, setResolvingKey] = useState<string | null>(null);
  const [manualPostIds, setManualPostIds] = useState<Record<string, string>>({});
  const [publishErr, setPublishErr] = useState<string | null>(null);
  const [previewPost, setPreviewPost] = useState<SocialPost | null>(null);
  const [showPackImporter, setShowPackImporter] = useState(false);

  const brandScoped = useMemo(
    () => posts.filter((p) => !activeBrand || p.brandId === activeBrand.id),
    [posts, activeBrand],
  );

  const filtered = useMemo(() => {
    return brandScoped.filter((p) => {
      if (platformFilter !== 'all' && !p.platforms.includes(platformFilter)) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [brandScoped, platformFilter, statusFilter]);

  return (
    <div className="space-y-8">
      <StudioPageHeader
        title="Calendar & Approval Queue"
        subtitle="Brand Managers propose drafts; Managers inspect previews and either Auto-Schedule them or route them to Poster Manual Queue."
        brandColor={activeBrand?.creative.primaryColor}
        actions={
          <>
            {can('propose_draft', activeBrand?.id) && (
              <button
                type="button"
                onClick={() => setShowPackImporter(true)}
                className="inline-flex items-center gap-2 rounded-2xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
              >
                <PackagePlus className="h-4 w-4" /> Import Plugin Pack
              </button>
            )}
            <select
              aria-label="Filter by platform"
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value as 'all' | SocialPlatform)}
              className="rounded-2xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-800"
            >
              <option value="all">All Platforms</option>
              {SOCIAL_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p === 'google_business' ? 'Google Business Profile' : p}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | SocialPostStatus)}
              className="rounded-2xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Proposed (Pending)</option>
              <option value="manual_queue">Poster Manual Queue</option>
              <option value="scheduled">Scheduled (Auto)</option>
              <option value="posted">Posted</option>
              <option value="partial">Partial</option>
              <option value="failed">Failed</option>
              <option value="skipped">Skipped</option>
            </select>
          </>
        }
      />

      {/* Interactive Status Filter Tabs with Counts */}
      <div role="tablist" aria-label="Filter posts by status" className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((f) => {
          const count =
            f.id === 'all'
              ? brandScoped.length
              : brandScoped.filter((p) => p.status === f.id).length;
          const active = statusFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(f.id)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold transition ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
              }`}
            >
              <span>{f.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                  active ? 'bg-teal-400 text-slate-950' : 'bg-stone-100 text-slate-600'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {publishErr && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-xs font-semibold text-rose-800">
          {publishErr}
        </div>
      )}

      <div className="space-y-5">
        {filtered.map((post) => {
          const brand = allBrands.find((b) => b.id === post.brandId);
          const autoManual = brand ? shouldRouteToManualQueue(post, brand) : Boolean(post.requiresManualPost);

          return (
            <article key={post.id} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {brand && (
                      <span
                        className="rounded-full px-3 py-1 text-xs font-bold text-white"
                        style={{ backgroundColor: brand.creative.primaryColor }}
                      >
                        {brand.name}
                      </span>
                    )}
                    <span className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-bold uppercase text-slate-700">
                      {post.format}
                    </span>
                    <span className={`rounded-full border px-3 py-1 text-xs font-bold ${STATUS_BADGE[post.status]}`}>
                      {STATUS_LABEL[post.status]}
                    </span>
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900">{post.title}</h3>
                  <TargetPlatformRow platforms={post.platforms} connections={connections[post.brandId]} />
                  {post.scheduledAt && (
                    <p className="text-xs text-slate-500">
                      Target time: <strong className="text-slate-700">{new Date(post.scheduledAt).toLocaleString('en-IN')}</strong>
                    </p>
                  )}
                  {post.manualMusicCue && (
                    <p className="inline-block rounded-xl bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-900">
                      Music cue: {post.manualMusicCue}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewPost(post)}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-stone-50"
                  >
                    <Eye className="h-4 w-4" /> Preview Post
                  </button>
                  {can('approve_schedule', post.brandId) && post.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        disabled={approvingId === post.id}
                        title={
                          autoManual
                            ? 'Brand Rulebook requires manual upload for this format'
                            : 'Approves post and queues for automated publishing at target time'
                        }
                        onClick={async () => {
                          setPublishErr(null);
                          setApprovingId(post.id);
                          try {
                            await approvePost(post.id, post.scheduledAt, autoManual ? undefined : false);
                          } catch (err) {
                            setPublishErr(err instanceof Error ? err.message : 'Approval failed.');
                          } finally {
                            setApprovingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-40"
                      >
                        <Check className="h-4 w-4" />
                        {approvingId === post.id
                          ? 'Approving…'
                          : autoManual
                            ? 'Approve (Rulebook -> Poster)'
                            : 'Approve & Schedule'}
                      </button>
                      <button
                        type="button"
                        disabled={approvingId === post.id}
                        title="Approves post and hands it off to a human Poster for manual Instagram audio or Story stickers"
                        onClick={async () => {
                          setPublishErr(null);
                          setApprovingId(post.id);
                          try {
                            await approvePost(post.id, post.scheduledAt, true);
                          } catch (err) {
                            setPublishErr(err instanceof Error ? err.message : 'Approval failed.');
                          } finally {
                            setApprovingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-40"
                      >
                        <ClipboardCheck className="h-4 w-4" /> Send to Poster Queue
                      </button>
                    </>
                  )}
                  {post.status === 'pending' && !can('approve_schedule', post.brandId) && (
                    <span className="rounded-2xl bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800">
                      Awaiting Manager Approval
                    </span>
                  )}
                  {post.status === 'manual_queue' && can('manual_post', post.brandId) && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('poster')}
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800"
                    >
                      Open in Poster Queue →
                    </button>
                  )}
                  {can('publish_now', post.brandId) &&
                    ['scheduled', 'partial', 'failed'].includes(post.status) &&
                    Boolean(post.approvedBy) &&
                    !post.requiresManualPost && (
                      <button
                        type="button"
                        disabled={Boolean(brand?.publishingPaused) || publishingId === post.id}
                        title={
                          brand?.publishingPaused
                            ? `Auto-publishing is paused for ${brand.name}`
                            : 'Publish immediately via wired platform APIs'
                        }
                        onClick={async () => {
                          setPublishErr(null);
                          setPublishingId(post.id);
                          try {
                            await publishPostNow(post.id);
                          } catch (err) {
                            setPublishErr(err instanceof Error ? err.message : 'Publish failed.');
                          } finally {
                            setPublishingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                      >
                        {brand?.publishingPaused ? (
                          <>
                            <PauseCircle className="h-4 w-4 text-amber-300" /> Paused
                          </>
                        ) : (
                          <>
                            <Send className="h-4 w-4" /> {publishingId === post.id ? 'Publishing…' : 'Publish Now'}
                          </>
                        )}
                      </button>
                    )}
                  {can('approve_schedule', post.brandId) && post.status === 'skipped' && (
                    <button
                      type="button"
                      onClick={() => restorePost(post.id)}
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700"
                    >
                      <RotateCcw className="h-4 w-4" /> Restore to Pending
                    </button>
                  )}
                  {post.status !== 'posted' &&
                    (can('approve_schedule', post.brandId) ||
                      (post.status === 'pending' && can('propose_draft', post.brandId))) && (
                      <button
                        type="button"
                        onClick={() => startEditingPost(post.id)}
                        className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
                      >
                        <Pencil className="h-4 w-4" /> Edit
                      </button>
                    )}
                  {can('approve_schedule', post.brandId) && post.status !== 'posted' && post.status !== 'skipped' && (
                    <button
                      type="button"
                      onClick={() => skipPost(post.id)}
                      className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
                    >
                      <SkipForward className="h-4 w-4" /> Skip
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                <div className="sm:shrink-0">
                  <SocialMediaFrame
                    compact
                    mediaUrls={post.mediaUrls}
                    format={post.format}
                    mediaMeta={post.mediaMeta}
                    title={post.title}
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-3">
                  <p className="rounded-2xl border border-stone-100 bg-stone-50/80 p-4 text-sm leading-relaxed whitespace-pre-line text-slate-700">
                    {post.instagramCaption || post.facebookText || post.linkedinText}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {post.trackedLinkCode && (
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-teal-50 px-3 py-1 font-bold text-teal-800">
                        <Link2 className="h-3.5 w-3.5" /> Tracked CTA: /l/{post.trackedLinkCode}
                      </span>
                    )}
                    {post.manualLiveUrl && (
                      <a
                        href={post.manualLiveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1 font-bold text-emerald-800 hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> View Manual Live Post
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {post.errorAlert && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
                  {post.errorAlert}
                </div>
              )}

              {Object.keys(post.results ?? {}).length > 0 && (
                <div className="space-y-3 border-t border-stone-100 pt-4 text-xs">
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(post.results).map(([plat, res]) => {
                      const typedPlat = plat as SocialPlatform;
                      const liveUrl =
                        res?.status === 'posted'
                          ? resolvePlatformPostUrl(typedPlat, res.postId, res.postUrl, post.format)
                          : undefined;
                      return (
                        <span
                          key={plat}
                          className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 font-bold ${
                            res?.status === 'posted'
                              ? 'bg-emerald-50 text-emerald-800'
                              : res?.status === 'started'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-rose-50 text-rose-800'
                          }`}
                        >
                          <SocialPlatformIcon platform={typedPlat} className="h-3.5 w-3.5" />
                          <span>
                            {plat}:{' '}
                            {res?.status === 'posted'
                              ? `posted (${res.postId})`
                              : res?.status === 'started'
                                ? 'upload started — verify on platform before retry'
                                : res?.error || 'failed'}
                          </span>
                          {liveUrl && (
                            <a
                              href={liveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-emerald-800"
                            >
                              View <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </span>
                      );
                    })}
                  </div>

                  {can('publish_now', post.brandId) &&
                    Object.entries(post.results)
                      .filter(([, res]) => res?.status === 'started')
                      .map(([plat]) => {
                        const key = `${post.id}:${plat}`;
                        const busy = resolvingKey === key;
                        return (
                          <div
                            key={key}
                            className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5"
                          >
                            <span className="font-extrabold capitalize text-amber-900">{plat} check:</span>
                            <input
                              type="text"
                              placeholder="Live Post ID (optional)"
                              value={manualPostIds[key] ?? ''}
                              onChange={(e) => setManualPostIds((p) => ({ ...p, [key]: e.target.value }))}
                              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setPublishErr(null);
                                setResolvingKey(key);
                                try {
                                  await resolveStartedPlatform(post.id, plat as SocialPlatform, 'not_posted');
                                } catch (err) {
                                  setPublishErr(err instanceof Error ? err.message : 'Failed to clear started mark.');
                                } finally {
                                  setResolvingKey(null);
                                }
                              }}
                              className="rounded-xl border border-rose-300 bg-white px-3 py-1.5 font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                            >
                              Not posted, allow retry
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setPublishErr(null);
                                setResolvingKey(key);
                                try {
                                  await resolveStartedPlatform(
                                    post.id,
                                    plat as SocialPlatform,
                                    'mark_posted',
                                    manualPostIds[key],
                                  );
                                } catch (err) {
                                  setPublishErr(err instanceof Error ? err.message : 'Failed to mark platform posted.');
                                } finally {
                                  setResolvingKey(null);
                                }
                              }}
                              className="rounded-xl bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                            >
                              Mark as posted
                            </button>
                          </div>
                        );
                      })}
                </div>
              )}
            </article>
          );
        })}

        {filtered.length === 0 && (
          <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-12 text-center text-sm font-semibold text-slate-500">
            No posts match the current brand/platform filter.
          </div>
        )}
      </div>

      {previewPost && (
        <SocialPostPreviewModal
          post={previewPost}
          brand={allBrands.find((b) => b.id === previewPost.brandId)}
          connections={connections[previewPost.brandId]}
          onClose={() => setPreviewPost(null)}
        />
      )}
      {showPackImporter && <PluginPackImporterModal onClose={() => setShowPackImporter(false)} />}
    </div>
  );
}
