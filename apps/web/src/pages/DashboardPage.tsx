import { computePackageQuota, scorePostForRecycling } from '@brand-studio/shared';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  Clock,
  Inbox,
  MousePointerClick,
  Repeat,
  Sparkles,
} from 'lucide-react';
import { StudioPageHeader, WorkflowRoutePreview } from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';

export default function DashboardPage() {
  const {
    visibleBrands,
    activeBrand,
    posts,
    articles,
    enquiries,
    trackedLinks,
    connections,
    can,
    firebaseReady,
    setActiveBrandId,
    setActiveTab,
    recycleWinnerPost,
  } = useStudio();

  const scopedBrands = activeBrand ? [activeBrand] : visibleBrands;
  const scopedPosts = activeBrand ? posts.filter((p) => p.brandId === activeBrand.id) : posts;
  const scopedEnquiries = activeBrand ? enquiries.filter((e) => e.brandId === activeBrand.id) : enquiries;

  const pendingCount = scopedPosts.filter((p) => p.status === 'pending').length;
  const manualCount = scopedPosts.filter((p) => p.status === 'manual_queue').length;
  const newEnqCount = scopedEnquiries.filter((e) => e.status === 'new').length;
  const totalClicks = (activeBrand ? trackedLinks.filter((l) => l.brandId === activeBrand.id) : trackedLinks).reduce(
    (s, l) => s + l.clicks,
    0,
  );

  const monthKey = new Date().toISOString().slice(0, 7);
  const quota = activeBrand ? computePackageQuota(activeBrand, posts, articles, monthKey) : null;

  const recyclableWinners = scopedPosts
    .map((p) => {
      const clicks = trackedLinks.filter((l) => l.postId === p.id).reduce((s, l) => s + l.clicks, 0);
      const enq = enquiries.filter((e) => e.sourcePostId === p.id).length;
      const evalRes = scorePostForRecycling(p, clicks, enq);
      return { post: p, ...evalRes };
    })
    .filter((item) => item.eligible);

  const expiringTokens = scopedBrands.flatMap((b) =>
    (connections[b.id] ?? [])
      .filter((c) => c.connected && typeof c.daysLeft === 'number' && c.daysLeft <= 7)
      .map((c) => ({ brandName: b.name, brandId: b.id, platform: c.platform, daysLeft: c.daysLeft! })),
  );

  return (
    <div className="space-y-8">
      <StudioPageHeader
        title={activeBrand ? activeBrand.name : visibleBrands.length ? 'All Allowed Brands Overview' : 'No Brands Assigned'}
        subtitle={
          activeBrand
            ? `${activeBrand.industryLabel} · Website CMS: ${activeBrand.websiteCms.type.replace(/_/g, ' ')} · Playbook: ${activeBrand.creative.interestSkill.replace('interest-', '').replace(/-/g, ' ')}`
            : `Managing ${scopedBrands.length} brand workspace(s) from one studio.`
        }
        brandColor={activeBrand?.creative.primaryColor}
        actions={
          can('propose_draft', activeBrand?.id) ? (
            <button
              type="button"
              onClick={() => setActiveTab('composer')}
              className="inline-flex items-center gap-2 rounded-2xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-teal-800"
            >
              <Sparkles className="h-4 w-4" />
              Propose New Post
            </button>
          ) : undefined
        }
      />

      {!firebaseReady && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-5 py-4 text-sm text-amber-950">
          <strong>Local Browser Mode:</strong> Firebase is not configured yet (<code>.env.local</code> empty). All edits save safely in your browser so you can explore every screen freely.
        </div>
      )}

      {/* Interactive KPI Cards */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-3xl border border-stone-200 bg-white p-6 transition hover:border-amber-300 hover:shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Needs Manager Review</p>
            <Clock className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-3 text-3xl font-black text-amber-700">{pendingCount}</p>
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900"
          >
            Review in Queue <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-3xl border border-stone-200 bg-white p-6 transition hover:border-indigo-300 hover:shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Poster Manual Queue</p>
            <ClipboardCheck className="h-5 w-5 text-indigo-600" />
          </div>
          <p className="mt-3 text-3xl font-black text-indigo-700">{manualCount}</p>
          {can('manual_post', activeBrand?.id) ? (
            <button
              type="button"
              onClick={() => setActiveTab('poster')}
              className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              Open Handoff Queue <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <p className="mt-2 text-xs font-medium text-slate-400">Handled by assigned Poster</p>
          )}
        </div>

        <div className="rounded-3xl border border-stone-200 bg-white p-6 transition hover:border-rose-300 hover:shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">New Enquiries</p>
            <Inbox className="h-5 w-5 text-rose-600" />
          </div>
          <p className="mt-3 text-3xl font-black text-rose-700">{newEnqCount}</p>
          {(can('propose_draft', activeBrand?.id) || can('approve_schedule', activeBrand?.id)) && (
            <button
              type="button"
              onClick={() => setActiveTab('enquiries')}
              className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              Open Lead Inbox <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="rounded-3xl border border-stone-200 bg-white p-6 transition hover:border-teal-300 hover:shadow-sm">
          <div className="flex items-center justify-between">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Tracked Link Clicks</p>
            <MousePointerClick className="h-5 w-5 text-teal-700" />
          </div>
          <p className="mt-3 text-3xl font-black text-teal-700">{totalClicks}</p>
          <button
            type="button"
            onClick={() => setActiveTab('linkinbio')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900"
          >
            Manage Links & Bio <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Clear Studio Journey Strip for New Users */}
      <WorkflowRoutePreview
        title="How Brand Studio Keeps Every Brand Safe"
        steps={[
          { label: 'Propose Draft', detail: 'Creators draft posts or import packs checked against the brand Rulebook.', status: 'done' },
          { label: 'Manager Review', detail: 'Managers inspect live previews and approve or send back edits.', status: 'active' },
          { label: 'Auto-Schedule', detail: 'Clean static/video posts publish automatically on exact IST times.', status: 'auto' },
          { label: 'Poster Queue', detail: 'Reels needing trending IG music wait safely for human upload.', status: 'manual' },
        ]}
      />

      {quota && activeBrand && (
        <div className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-slate-900">
              Monthly Client Package Quota — {activeBrand.name} ({monthKey})
            </h2>
            <span className="text-xs font-semibold text-slate-500">Tracks committed monthly deliverables</span>
          </div>
          <div className="grid gap-6 sm:grid-cols-3 text-sm">
            {[
              { label: 'Feed / Carousel / Story Posts', item: quota.posts },
              { label: 'Reels / Shorts', item: quota.reels },
              { label: 'Articles', item: quota.articles },
            ].map((row) => {
              const pct = row.item.target > 0 ? Math.min(100, Math.round((row.item.used / row.item.target) * 100)) : 0;
              return (
                <div key={row.label} className="rounded-2xl border border-stone-100 bg-stone-50/70 p-4 space-y-2.5">
                  <div className="flex justify-between text-xs font-bold text-slate-700">
                    <span>{row.label}</span>
                    <span>
                      {row.item.used} / {row.item.target} ({Math.max(0, row.item.target - row.item.used)} left)
                    </span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-stone-200">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: activeBrand.creative.primaryColor }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {recyclableWinners.length > 0 && (
        <div className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-4">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <Repeat className="h-5 w-5 text-teal-700" /> Top 10% Winners Ready to Recycle (60+ days)
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {recyclableWinners.map(({ post, score, ageDays }) => (
              <div key={post.id} className="flex items-center justify-between rounded-2xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
                <div>
                  <p className="text-sm font-bold text-slate-900">{post.title}</p>
                  <p className="mt-0.5 text-slate-500">
                    {ageDays} days old · ROI score {score}
                  </p>
                </div>
                {can('propose_draft', post.brandId) && (
                  <button
                    type="button"
                    onClick={() => recycleWinnerPost(post.id)}
                    className="rounded-xl bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800"
                  >
                    Re-Propose
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {expiringTokens.length > 0 && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
          <p className="flex items-center gap-2 text-sm font-extrabold text-amber-950">
            <AlertTriangle className="h-5 w-5" /> Token Expiry Alerts
          </p>
          <ul className="mt-2.5 space-y-1.5 text-xs text-amber-900">
            {expiringTokens.map((t) => (
              <li key={`${t.brandId}-${t.platform}`}>
                <strong>{t.brandName}</strong> ({t.platform}) expires in <strong>{t.daysLeft} day(s)</strong>.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setActiveBrandId(t.brandId);
                    setActiveTab('accounts');
                  }}
                  className="font-bold underline"
                >
                  Renew now
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-4">
        <h2 className="text-base font-extrabold text-slate-900">Brand Workspaces</h2>
        {scopedBrands.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm font-semibold text-slate-500">
            No brands are assigned to your account. Ask an Admin or Manager to assign a brand role.
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {scopedBrands.map((brand) => {
              const brandConns = (connections[brand.id] ?? []).filter((c) => c.connected);
              const brandPosts = posts.filter((p) => p.brandId === brand.id);
              const sched = brand.creative.rulebook.schedule;
              return (
                <div
                  key={brand.id}
                  className="flex flex-col justify-between rounded-3xl border border-stone-200 bg-white p-6 transition hover:border-stone-300 hover:shadow-xs"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5">
                        <span
                          className="flex h-12 w-12 items-center justify-center rounded-2xl text-sm font-black text-white shadow-xs"
                          style={{ backgroundColor: brand.creative.primaryColor }}
                        >
                          {brand.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <h3 className="text-base font-extrabold text-slate-900">{brand.name}</h3>
                          <p className="text-xs text-slate-500">
                            Handle: {brand.handle || 'Not set'} · CMS: {brand.websiteCms.type}
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-bold text-slate-700">
                        {brand.creative.designTool.replace(/_/g, ' ')}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-600">
                      Exact times: <strong>{sched.exactTimes.join(', ') || 'None'}</strong> · Max/day:{' '}
                      <strong>{sched.maxPostsPerDay}</strong> (+{sched.festivalExtraSlots} festival)
                      {sched.closedDays.length ? ` · Closed: ${sched.closedDays.join(', ')}` : ''}
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {brandConns.map((c) => (
                        <span
                          key={c.platform}
                          className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800"
                        >
                          {c.platform}: {c.accountLabel}
                        </span>
                      ))}
                      {brandConns.length === 0 && (
                        <span className="text-xs font-semibold text-slate-400">No social accounts connected yet</span>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-stone-100 pt-4 text-xs">
                    <span className="font-semibold text-slate-500">{brandPosts.length} post(s) in queue</span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveBrandId(brand.id);
                        setActiveTab('calendar');
                      }}
                      className="inline-flex items-center gap-1 font-extrabold text-slate-900 hover:text-teal-800"
                    >
                      Open Queue <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
