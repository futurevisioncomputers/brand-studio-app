import { AlertTriangle, CheckCircle2, ClipboardCheck, Clock, FileText, Sparkles } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function DashboardPage() {
  const { visibleBrands, activeBrand, posts, articles, connections, can, firebaseReady, setActiveBrandId, setActiveTab } = useStudio();

  const scopedBrands = activeBrand ? [activeBrand] : visibleBrands;
  const scopedPosts = activeBrand ? posts.filter((p) => p.brandId === activeBrand.id) : posts;
  const scopedArticles = activeBrand ? articles.filter((a) => a.brandId === activeBrand.id) : articles;

  const pendingCount = scopedPosts.filter((p) => p.status === 'pending').length;
  const manualCount = scopedPosts.filter((p) => p.status === 'manual_queue').length;
  const scheduledCount = scopedPosts.filter((p) => p.status === 'scheduled').length;

  const expiringTokens = scopedBrands.flatMap((b) =>
    (connections[b.id] ?? [])
      .filter((c) => c.connected && typeof c.daysLeft === 'number' && c.daysLeft <= 7)
      .map((c) => ({ brandName: b.name, brandId: b.id, platform: c.platform, daysLeft: c.daysLeft! })),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            {activeBrand ? activeBrand.name : visibleBrands.length ? 'All Allowed Brands Overview' : 'No Brands Assigned'}
          </h1>
          <p className="text-xs text-slate-500">
            {activeBrand
              ? `${activeBrand.industryLabel} · CMS: ${activeBrand.websiteCms.type} · ${activeBrand.creative.interestSkill}`
              : `Access to ${scopedBrands.length} brand workspace(s)`}
          </p>
        </div>
        {can('propose_draft', activeBrand?.id) && (
          <button
            type="button"
            onClick={() => setActiveTab('composer')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800"
          >
            <Sparkles className="h-4 w-4" />
            Propose New Post
          </button>
        )}
      </div>

      {!firebaseReady && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
          <strong>Local Browser Mode:</strong> Firebase is not configured yet (<code>.env.local</code> empty). Changes save in browser <code>localStorage</code>, and no social accounts are connected yet.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Proposed (Needs Manager)</p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-black text-amber-700">
            <Clock className="h-5 w-5" /> {pendingCount}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Poster Manual Queue</p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-black text-indigo-700">
            <ClipboardCheck className="h-5 w-5" /> {manualCount}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Auto-Scheduled</p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-black text-sky-700">
            <CheckCircle2 className="h-5 w-5" /> {scheduledCount}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Articles</p>
          <p className="mt-2 flex items-center gap-2 text-2xl font-black text-slate-900">
            <FileText className="h-5 w-5 text-slate-500" /> {scopedArticles.length}
          </p>
        </div>
      </div>

      {expiringTokens.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
            <AlertTriangle className="h-4 w-4" /> Token Expiry Alerts
          </p>
          <ul className="mt-2 space-y-1 text-xs text-amber-800">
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

      <div>
        <h2 className="mb-3 text-sm font-extrabold text-slate-800">Brand Workspaces</h2>
        {scopedBrands.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-xs font-semibold text-slate-500">
            No brands are assigned to your account. Ask an Admin or Manager to assign a brand role.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {scopedBrands.map((brand) => {
              const brandConns = (connections[brand.id] ?? []).filter((c) => c.connected);
              const brandPosts = posts.filter((p) => p.brandId === brand.id);
              const sched = brand.creative.rulebook.schedule;
              return (
                <div
                  key={brand.id}
                  className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-slate-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span
                          className="flex h-10 w-10 items-center justify-center rounded-xl text-sm font-black text-white"
                          style={{ backgroundColor: brand.creative.primaryColor }}
                        >
                          {brand.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">{brand.name}</h3>
                          <p className="text-xs text-slate-500">
                            Handle: {brand.handle || 'Not set'} · CMS: {brand.websiteCms.type}
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-bold text-slate-700">
                        {brand.creative.designTool}
                      </span>
                    </div>
                    <p className="mt-3 text-xs text-slate-600">
                      Exact times: <strong>{sched.exactTimes.join(', ') || 'None'}</strong> · Max/day:{' '}
                      <strong>{sched.maxPostsPerDay}</strong> (+{sched.festivalExtraSlots} festival)
                      {sched.closedDays.length ? ` · Closed: ${sched.closedDays.join(', ')}` : ''}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {brandConns.map((c) => (
                        <span key={c.platform} className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          {c.platform}: {c.accountLabel}
                        </span>
                      ))}
                      {brandConns.length === 0 && (
                        <span className="text-[11px] font-semibold text-slate-400">No social accounts connected yet</span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3 text-xs">
                    <span className="font-semibold text-slate-500">{brandPosts.length} post(s) in queue</span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveBrandId(brand.id);
                        setActiveTab('calendar');
                      }}
                      className="font-bold text-slate-900 hover:underline"
                    >
                      Open Queue →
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
