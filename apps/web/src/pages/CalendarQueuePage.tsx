import { useMemo, useState } from 'react';
import { SOCIAL_PLATFORMS, shouldRouteToManualQueue, type SocialPlatform, type SocialPostStatus } from '@brand-studio/shared';
import { Check, ClipboardCheck, PauseCircle, Send, SkipForward } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

const STATUS_BADGE: Record<SocialPostStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  scheduled: 'bg-sky-100 text-sky-800',
  manual_queue: 'bg-indigo-100 text-indigo-800',
  posting: 'bg-stone-200 text-slate-700',
  posted: 'bg-emerald-100 text-emerald-800',
  partial: 'bg-orange-100 text-orange-800',
  failed: 'bg-rose-100 text-rose-800',
  skipped: 'bg-stone-100 text-slate-500',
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

export default function CalendarQueuePage() {
  const { allBrands, activeBrand, posts, can, approvePost, publishPostNow, resolveStartedPlatform, skipPost, setActiveTab } = useStudio();
  const [platformFilter, setPlatformFilter] = useState<'all' | SocialPlatform>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SocialPostStatus>('all');
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [resolvingKey, setResolvingKey] = useState<string | null>(null);
  const [manualPostIds, setManualPostIds] = useState<Record<string, string>>({});
  const [publishErr, setPublishErr] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return posts.filter((p) => {
      if (activeBrand && p.brandId !== activeBrand.id) return false;
      if (platformFilter !== 'all' && !p.platforms.includes(platformFilter)) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [posts, activeBrand, platformFilter, statusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Calendar & Approval Queue</h1>
          <p className="text-xs text-slate-500">
            Brand Managers propose drafts; Managers/Admins approve to Auto-Schedule or Poster Manual Queue.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <select
            aria-label="Filter by platform"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value as 'all' | SocialPlatform)}
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 font-semibold text-slate-800"
          >
            <option value="all">All Platforms</option>
            {SOCIAL_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SocialPostStatus)}
            className="rounded-xl border border-stone-300 bg-white px-3 py-2 font-semibold text-slate-800"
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
        </div>
      </div>

      {publishErr && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          {publishErr}
        </div>
      )}

      <div className="space-y-3">
        {filtered.map((post) => {
          const brand = allBrands.find((b) => b.id === post.brandId);
          const autoManual = brand ? shouldRouteToManualQueue(post, brand) : Boolean(post.requiresManualPost);

          return (
            <div key={post.id} className="rounded-2xl border border-stone-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {brand && (
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                        style={{ backgroundColor: brand.creative.primaryColor }}
                      >
                        {brand.name}
                      </span>
                    )}
                    <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-slate-700">
                      {post.format}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_BADGE[post.status]}`}>
                      {STATUS_LABEL[post.status]}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-extrabold text-slate-900">{post.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Platforms: <strong>{post.platforms.join(', ')}</strong>
                    {post.scheduledAt ? ` · Target: ${new Date(post.scheduledAt).toLocaleString('en-IN')}` : ''}
                  </p>
                  {post.manualMusicCue && (
                    <p className="mt-1 text-xs font-semibold text-indigo-800">Music cue: {post.manualMusicCue}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {can('approve_schedule', post.brandId) && post.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => approvePost(post.id, post.scheduledAt, false)}
                        className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {autoManual ? 'Approve (Rulebook -> Poster)' : 'Approve & Schedule'}
                      </button>
                      <button
                        type="button"
                        onClick={() => approvePost(post.id, post.scheduledAt, true)}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" /> Send to Poster Queue
                      </button>
                    </>
                  )}
                  {post.status === 'pending' && !can('approve_schedule', post.brandId) && (
                    <span className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
                      Awaiting Manager Approval
                    </span>
                  )}
                  {post.status === 'manual_queue' && can('manual_post', post.brandId) && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('poster')}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-700 px-3 py-2 text-xs font-bold text-white"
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
                        className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                      >
                        {brand?.publishingPaused ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-amber-300" /> Paused
                          </>
                        ) : (
                          <>
                            <Send className="h-3.5 w-3.5" /> {publishingId === post.id ? 'Publishing…' : 'Publish Now'}
                          </>
                        )}
                      </button>
                    )}
                  {can('approve_schedule', post.brandId) && post.status !== 'posted' && post.status !== 'skipped' && (
                    <button
                      type="button"
                      onClick={() => skipPost(post.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
                    >
                      <SkipForward className="h-3.5 w-3.5" /> Skip
                    </button>
                  )}
                </div>
              </div>

              <p className="mt-3 rounded-xl bg-stone-50 p-3 text-xs whitespace-pre-line text-slate-700">
                {post.instagramCaption || post.facebookText || post.linkedinText}
              </p>

              {post.errorAlert && (
                <div className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                  {post.errorAlert}
                </div>
              )}

              {Object.keys(post.results ?? {}).length > 0 && (
                <div className="mt-2.5 space-y-2 text-[11px]">
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(post.results).map(([plat, res]) => (
                      <span
                        key={plat}
                        className={`rounded-lg px-2.5 py-1 font-bold ${
                          res?.status === 'posted'
                            ? 'bg-emerald-50 text-emerald-800'
                            : res?.status === 'started'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-rose-50 text-rose-800'
                        }`}
                      >
                        {plat}:{' '}
                        {res?.status === 'posted'
                          ? `posted (${res.postId})`
                          : res?.status === 'started'
                            ? 'upload started — verify on platform before retry'
                            : res?.error || 'failed'}
                      </span>
                    ))}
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
                            className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5"
                          >
                            <span className="font-extrabold capitalize text-amber-900">{plat} check:</span>
                            <input
                              type="text"
                              placeholder="Live Post ID (optional)"
                              value={manualPostIds[key] ?? ''}
                              onChange={(e) => setManualPostIds((p) => ({ ...p, [key]: e.target.value }))}
                              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] text-slate-900"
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
                              className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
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
                              className="rounded-lg bg-emerald-700 px-2.5 py-1 font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                            >
                              Mark as posted
                            </button>
                          </div>
                        );
                      })}
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center text-xs font-semibold text-slate-500">
            No posts match the current brand/platform filter.
          </div>
        )}
      </div>
    </div>
  );
}
