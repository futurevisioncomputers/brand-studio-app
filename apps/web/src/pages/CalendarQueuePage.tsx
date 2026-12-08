import { useMemo, useState } from 'react';
import { SOCIAL_PLATFORMS, shouldRouteToManualQueue, type SocialPlatform, type SocialPostStatus } from '@brand-studio/shared';
import { Check, ClipboardCheck, SkipForward } from 'lucide-react';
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
  const { allBrands, activeBrand, posts, can, approvePost, skipPost, setActiveTab } = useStudio();
  const [platformFilter, setPlatformFilter] = useState<'all' | SocialPlatform>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SocialPostStatus>('all');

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
