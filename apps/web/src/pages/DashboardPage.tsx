import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  Hand,
  Inbox,
  Link2,
  Plus,
} from 'lucide-react';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { InfoTip } from '../components/ui/InfoTip';
import { StatusChip, formatHumanSchedule } from '../components/ui/StudioStatus';
import { PLATFORM_DISPLAY_META, SocialPlatformIcon } from '../components/SocialPlatformBadge';
import { useStudio } from '../context/StudioContext';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardPage() {
  const {
    currentUser,
    visibleBrands,
    activeBrand,
    activeBrandRole,
    posts,
    articles,
    enquiries,
    connections,
    can,
    showHelpIcons,
    setActiveTab,
    setSettingsSection,
    setActiveBrandId,
  } = useStudio();

  const [startDismissed, setStartDismissed] = useState(false);

  const role = activeBrandRole ?? currentUser.globalRole ?? null;
  const isPosterOnly = role === 'poster';

  const scopedBrands = activeBrand ? [activeBrand] : visibleBrands;
  const scopedPosts = activeBrand ? posts.filter((p) => p.brandId === activeBrand.id) : posts;
  const scopedArticles = activeBrand ? articles.filter((a) => a.brandId === activeBrand.id) : articles;
  const scopedEnquiries = activeBrand ? enquiries.filter((e) => e.brandId === activeBrand.id) : enquiries;

  const pendingCount = scopedPosts.filter((p) => p.status === 'pending').length;
  const pendingArticlesCount = scopedArticles.filter((a) => a.status === 'proposed' || a.status === 'waiting_live').length;
  const manualCount = scopedPosts.filter((p) => p.status === 'manual_queue').length;
  const newEnqCount = scopedEnquiries.filter((e) => e.status === 'new').length;

  const upcomingPosts = [...scopedPosts]
    .filter((p) => ['pending', 'scheduled', 'manual_queue', 'failed', 'partial'].includes(p.status))
    .sort((a, b) => (a.scheduledAt || a.createdAt).localeCompare(b.scheduledAt || b.createdAt))
    .slice(0, 5);

  const firstName = currentUser.displayName.split(' ')[0] || 'there';

  const targetBrand = activeBrand ?? visibleBrands[0];
  const hasLogo = Boolean(targetBrand?.logoLightUrl || targetBrand?.id === 'futurevision' || targetBrand?.id === 'nerdit');
  const hasInstagram = targetBrand
    ? (connections[targetBrand.id] ?? []).some((c) => c.platform === 'instagram' && c.connected)
    : false;
  const hasScheduleTimes = Boolean(targetBrand && targetBrand.creative.rulebook.schedule.exactTimes.length > 0);
  const allStartDone = hasLogo && hasInstagram && hasScheduleTimes;

  return (
    <div className="space-y-8">
      {/* Greeting Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="flex items-center gap-3.5">
          {activeBrand && <BrandAvatar brand={activeBrand} size="lg" />}
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              {getGreeting()}, {firstName}
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              {activeBrand
                ? `Working on ${activeBrand.name}`
                : `Viewing ${scopedBrands.length} brand workspace(s)`}
            </p>
          </div>
        </div>

        {can('propose_draft', activeBrand?.id) && (
          <button
            type="button"
            onClick={() => setActiveTab('composer')}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>New post</span>
          </button>
        )}
      </div>

      {/* NEEDS YOU NOW */}
      <section className="space-y-3">
        <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">Needs you now</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {!isPosterOnly && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-amber-300">
              <button
                type="button"
                onClick={() => setActiveTab('calendar')}
                className="flex flex-1 items-center justify-between text-left"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                    <Clock className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-xl font-black text-slate-900">{pendingCount}</span>
                    <span className="text-sm font-semibold text-slate-600">waiting for approval</span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </button>
              <InfoTip helpId="home.needsApproval" label="Waiting for approval" visible={showHelpIcons} />
            </div>
          )}

          {!isPosterOnly && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-sky-300">
              <button
                type="button"
                onClick={() => setActiveTab('articles')}
                className="flex flex-1 items-center justify-between text-left"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                    <FileText className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-xl font-black text-slate-900">{pendingArticlesCount}</span>
                    <span className="text-sm font-semibold text-slate-600">articles to review</span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </button>
              <InfoTip helpId="nav.articles" label="Articles to review" visible={showHelpIcons} />
            </div>
          )}

          {can('manual_post', activeBrand?.id) && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-purple-300">
              <button
                type="button"
                onClick={() => setActiveTab('poster')}
                className="flex flex-1 items-center justify-between text-left"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-50 text-purple-700">
                    <Hand className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-xl font-black text-slate-900">{manualCount}</span>
                    <span className="text-sm font-semibold text-slate-600">to post by hand</span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </button>
              <InfoTip helpId="home.postByHand" label="To post by hand" visible={showHelpIcons} />
            </div>
          )}

          {!isPosterOnly && (can('propose_draft', activeBrand?.id) || can('approve_schedule', activeBrand?.id)) && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-teal-300">
              <button
                type="button"
                onClick={() => setActiveTab('enquiries')}
                className="flex flex-1 items-center justify-between text-left"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <Inbox className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-xl font-black text-slate-900">{newEnqCount}</span>
                    <span className="text-sm font-semibold text-slate-600">new enquiries</span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </button>
              <InfoTip helpId="home.enquiries" label="New enquiries" visible={showHelpIcons} />
            </div>
          )}
        </div>
      </section>

      {/* QUICK ACTIONS */}
      {!isPosterOnly && (
        <section className="space-y-3">
          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">Quick actions</p>
          <div className="flex flex-wrap gap-3">
            {can('propose_draft', activeBrand?.id) && (
              <button
                type="button"
                onClick={() => setActiveTab('composer')}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-stone-50"
              >
                <Plus className="h-4 w-4 text-teal-700" />
                <span>New post</span>
              </button>
            )}
            {can('propose_draft', activeBrand?.id) && (
              <button
                type="button"
                onClick={() => setActiveTab('articles')}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-stone-50"
              >
                <FileText className="h-4 w-4 text-slate-600" />
                <span>New article</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('linkinbio')}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-stone-50"
            >
              <Link2 className="h-4 w-4 text-slate-600" />
              <span>Bio page &amp; tracked links</span>
            </button>
            {can('view_reports', activeBrand?.id) && (
              <button
                type="button"
                onClick={() => setActiveTab('reports')}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-stone-50"
              >
                <BarChart3 className="h-4 w-4 text-slate-600" />
                <span>See results</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* COMING UP */}
      <section className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">Coming up</p>
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className="inline-flex items-center gap-1 text-sm font-bold text-teal-800 hover:underline"
          >
            Open Social Posts <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {upcomingPosts.length === 0 ? (
          <p className="py-4 text-sm text-slate-500">
            No upcoming posts scheduled right now.{' '}
            {can('propose_draft', activeBrand?.id) && (
              <button type="button" onClick={() => setActiveTab('composer')} className="font-bold text-teal-800 underline">
                Create a new post
              </button>
            )}
          </p>
        ) : (
          <div className="divide-y divide-stone-100">
            {upcomingPosts.map((post) => {
              const postBrand = visibleBrands.find((b) => b.id === post.brandId);
              return (
                <div
                  key={post.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {postBrand && <BrandAvatar brand={postBrand} size="sm" />}
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveBrandId(post.brandId);
                          setActiveTab('calendar');
                        }}
                        className="truncate text-left text-sm font-bold text-slate-900 hover:text-teal-800"
                      >
                        {post.title}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{formatHumanSchedule(post.scheduledAt)}</span>
                        <span>·</span>
                        <span className="capitalize font-semibold">{post.format === 'feed' ? 'Picture' : post.format}</span>
                        <span className="inline-flex items-center gap-1.5">
                          {post.platforms.map((p) => (
                            <SocialPlatformIcon
                              key={p}
                              platform={p}
                              className={`h-3.5 w-3.5 ${PLATFORM_DISPLAY_META[p].iconBgClass}`}
                            />
                          ))}
                        </span>
                      </div>
                    </div>
                  </div>
                  <StatusChip status={post.status} showHelpIcons={showHelpIcons} />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* START HERE (until done, Admins/Managers only) */}
      {!startDismissed && !allStartDone && targetBrand && can('edit_brand_settings', targetBrand.id) && (
        <section className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                Start here ({targetBrand.name})
              </p>
              <InfoTip helpId="home.startHere" label="Start here checklist" visible={showHelpIcons} />
            </div>
            <button
              type="button"
              onClick={() => setStartDismissed(true)}
              className="text-xs font-bold text-slate-500 hover:text-slate-900"
            >
              Hide checklist
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 text-sm">
            <button
              type="button"
              onClick={() => {
                setSettingsSection('rules');
                setActiveTab('settings');
              }}
              className="flex items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-left font-bold text-slate-800 hover:bg-stone-100"
            >
              {hasLogo ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <Circle className="h-5 w-5 text-slate-400" />}
              <span>Add brand logo &amp; style</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsSection('accounts');
                setActiveTab('settings');
              }}
              className="flex items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-left font-bold text-slate-800 hover:bg-stone-100"
            >
              {hasInstagram ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <Circle className="h-5 w-5 text-slate-400" />}
              <span>Connect Instagram</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSettingsSection('rules');
                setActiveTab('settings');
              }}
              className="flex items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-left font-bold text-slate-800 hover:bg-stone-100"
            >
              {hasScheduleTimes ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <Circle className="h-5 w-5 text-slate-400" />}
              <span>Set posting times</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
