import { SOCIAL_PLATFORMS, type SocialFormat } from '@brand-studio/shared';
import { BarChart3, Printer } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

const FORMATS: SocialFormat[] = ['feed', 'carousel', 'story', 'reel'];

export default function ReportsPage() {
  const { visibleBrands, activeBrand, posts, articles, connections } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];

  if (!brand) return null;

  const brandPosts = posts.filter((p) => p.brandId === brand.id);
  const brandArticles = articles.filter((a) => a.brandId === brand.id);
  const backlinksCount = brandArticles.reduce((sum, a) => sum + Object.keys(a.syndicationLinks).length, 0);
  const connectedCount = (connections[brand.id] ?? []).filter((c) => c.connected).length;

  const byFormat = FORMATS.map((f) => ({
    format: f,
    count: brandPosts.filter((p) => p.format === f).length,
  }));
  const maxFormat = Math.max(...byFormat.map((x) => x.count), 1);

  const byPlatform = SOCIAL_PLATFORMS.map((p) => ({
    platform: p,
    count: brandPosts.filter((post) => post.platforms.includes(p)).length,
  }));
  const maxPlatform = Math.max(...byPlatform.map((x) => x.count), 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Reports — {brand.name}</h1>
          <p className="text-xs text-slate-500">
            Live queue & syndication counts from workspace · Connected platforms: {connectedCount}
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
        >
          <Printer className="h-4 w-4" /> Print / Save PDF
        </button>
      </div>

      <div className="rounded-2xl border border-stone-200 bg-stone-100 p-4 text-xs text-slate-700">
        <p className="flex items-center gap-2 font-extrabold text-slate-900">
          <BarChart3 className="h-4 w-4 text-slate-700" /> External Reach & Engagement Insights Not Connected Yet
        </p>
        <p className="mt-1">
          Reach, saves, and click charts will appear once Firebase and this brand&apos;s social accounts are connected. Below are the real post, queue, article, and backlink counts stored in the app.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Total Tracked Posts</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{brandPosts.length}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Pending Approval</p>
          <p className="mt-1 text-2xl font-black text-amber-700">
            {brandPosts.filter((p) => p.status === 'pending').length}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Poster Manual Queue</p>
          <p className="mt-1 text-2xl font-black text-indigo-700">
            {brandPosts.filter((p) => p.status === 'manual_queue').length}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Articles</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{brandArticles.length}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-slate-500">Logged Backlinks</p>
          <p className="mt-1 text-2xl font-black text-teal-700">{backlinksCount}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-slate-900">Content Mix by Format</h2>
          <div className="mt-6 flex h-44 items-end gap-4">
            {byFormat.map((item) => {
              const pct = Math.round((item.count / maxFormat) * 100);
              return (
                <div key={item.format} className="flex flex-1 flex-col items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-600">{item.count}</span>
                  <div className="flex h-32 w-full items-end rounded-xl bg-stone-100 p-1">
                    <div
                      className="w-full rounded-lg transition-all"
                      style={{ height: `${item.count ? Math.max(pct, 12) : 0}%`, backgroundColor: brand.creative.primaryColor }}
                    />
                  </div>
                  <span className="text-xs font-bold uppercase text-slate-700">{item.format}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="text-sm font-extrabold text-slate-900">Posts Planned per Platform</h2>
          <div className="mt-4 space-y-3">
            {byPlatform.map((item) => (
              <div key={item.platform} className="space-y-1">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span className="capitalize">{item.platform}</span>
                  <span>{item.count} post(s)</span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-stone-100">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${item.count ? Math.round((item.count / maxPlatform) * 100) : 0}%`,
                      backgroundColor: brand.creative.accentColor,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
