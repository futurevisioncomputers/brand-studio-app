import { useState } from 'react';
import {
  SOCIAL_PLATFORMS,
  aggregatePostInsights,
  computePackageQuota,
  scorePostForRecycling,
  type SocialFormat,
} from '@brand-studio/shared';
import {
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Eye,
  Inbox,
  MoreHorizontal,
  MousePointerClick,
  Printer,
  RefreshCw,
  Repeat2,
  Sparkles,
  Table2,
} from 'lucide-react';
import { PLATFORM_DISPLAY_META } from '../components/SocialPlatformBadge';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { istMonthKeyOffset, openNativePicker } from '../components/ui/DateTimeControls';
import { InfoTip } from '../components/ui/InfoTip';
import { useStudio } from '../context/StudioContext';

const FORMATS: SocialFormat[] = ['feed', 'carousel', 'story', 'reel'];

export default function ReportsPage() {
  const {
    visibleBrands,
    activeBrand,
    posts,
    articles,
    trackedLinks,
    enquiries,
    festivals,
    reportSnapshots,
    can,
    showHelpIcons,
    showToast,
    updateBrand,
    syncBrandInsights,
    generateMonthlyReport,
    syncBrandToGoogleSheets,
    recycleWinnerPost,
  } = useStudio();

  const brand = activeBrand ?? visibleBrands[0];
  const [selectedMonth, setSelectedMonth] = useState(() => istMonthKeyOffset(0));
  const [rankBy, setRankBy] = useState<'rewards' | 'reach'>('rewards');
  const [busyAction, setBusyAction] = useState<'sync' | 'snapshot' | 'sheets' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!brand) return null;

  const brandPosts = posts.filter((p) => p.brandId === brand.id);
  const brandArticles = articles.filter((a) => a.brandId === brand.id);
  const brandLinks = trackedLinks.filter((l) => l.brandId === brand.id);
  const brandEnquiries = enquiries.filter((e) => e.brandId === brand.id);
  const brandFestivals = festivals.filter((f) => f.brandId === brand.id);
  const brandSnapshots = [...reportSnapshots]
    .filter((s) => s.brandId === brand.id)
    .sort((a, b) => b.month.localeCompare(a.month));

  const totalClicks = brandLinks.reduce((sum, l) => sum + l.clicks, 0);
  const convertedEnquiries = brandEnquiries.filter((e) => e.status === 'converted').length;
  const quota = computePackageQuota(brand, posts, articles, selectedMonth);
  const insights = aggregatePostInsights(brandPosts, brand.creative.rulebook.schedule.timezone || 'Asia/Kolkata');

  const canManageSettings = can('edit_brand_settings', brand.id);
  const currentTimes = brand.creative.rulebook.schedule.exactTimes ?? [];
  const bestSlotAlreadyApplied = Boolean(insights.bestTimeSlot && currentTimes.includes(insights.bestTimeSlot));

  const byFormat = FORMATS.map((f) => ({
    format: f === 'feed' ? 'Picture' : f,
    count: brandPosts.filter((p) => p.format === f).length,
  }));
  const maxFormat = Math.max(...byFormat.map((x) => x.count), 1);

  const byPlatform = SOCIAL_PLATFORMS.map((p) => ({
    platform: PLATFORM_DISPLAY_META[p].label,
    count: brandPosts.filter((post) => post.platforms.includes(p)).length,
  }));
  const maxPlatform = Math.max(...byPlatform.map((x) => x.count), 1);

  // Previous month snapshot comparison (if one exists)
  const prevMonthDate = new Date(`${selectedMonth}-01T00:00:00Z`);
  prevMonthDate.setUTCMonth(prevMonthDate.getUTCMonth() - 1);
  const prevMonthKey = prevMonthDate.toISOString().slice(0, 7);
  const prevSnapshot = brandSnapshots.find((s) => s.month === prevMonthKey);

  function deltaLabel(current: number, previous?: number): string | null {
    if (typeof previous !== 'number') return null;
    const diff = current - previous;
    if (diff === 0) return 'Same as last month';
    return `${diff > 0 ? '↑ +' : '↓ '}${diff} vs last month`;
  }

  async function handleSyncInsights() {
    setBusyAction('sync');
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await syncBrandInsights(brand.id);
      const msg = `Refreshed ${res.metricsSynced} metric(s) across ${res.updatedPosts} post(s).`;
      setFeedback(msg);
      showToast({ message: msg });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to refresh numbers.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateSnapshot() {
    setBusyAction('snapshot');
    setFeedback(null);
    setErrorMsg(null);
    try {
      const { snapshot } = await generateMonthlyReport(brand.id, selectedMonth, false);
      const msg = `Saved monthly report snapshot for ${snapshot.month}.`;
      setFeedback(msg);
      showToast({ message: msg });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save monthly report.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleApplyBestTime() {
    if (!insights.bestTimeSlot) return;
    const rb = brand.creative.rulebook;
    const nextTimes = Array.from(new Set([...(rb.schedule.exactTimes ?? []), insights.bestTimeSlot])).sort();
    updateBrand(brand.id, {
      creative: {
        ...brand.creative,
        rulebook: {
          ...rb,
          version: rb.version + 1,
          updatedAt: new Date().toISOString(),
          schedule: { ...rb.schedule, exactTimes: nextTimes },
        },
      },
    });
    const msg = `Added ${insights.bestTimeSlot} to ${brand.name} rules (v${rb.version + 1}).`;
    setFeedback(msg);
    showToast({ message: msg });
  }

  const postsThisMonth = quota.posts.used + quota.reels.used;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="flex items-center gap-3.5">
          <BrandAvatar brand={brand} size="lg" />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Results — {brand.name}</h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Reach, clicks, enquiries, and monthly deliverables in one calm view.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <div className="inline-flex items-center gap-1.5">
            <input
              type="month"
              aria-label="Report month"
              value={selectedMonth}
              onClick={(e) => openNativePicker(e.currentTarget)}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="min-h-11 cursor-pointer rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:border-teal-600"
            />
            <button
              type="button"
              onClick={() => setSelectedMonth(istMonthKeyOffset(0))}
              className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-bold ${
                selectedMonth === istMonthKeyOffset(0)
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-stone-300 bg-white text-slate-700 hover:bg-stone-50'
              }`}
            >
              This month
            </button>
            <button
              type="button"
              onClick={() => setSelectedMonth(istMonthKeyOffset(-1))}
              className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-bold ${
                selectedMonth === istMonthKeyOffset(-1)
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-stone-300 bg-white text-slate-700 hover:bg-stone-50'
              }`}
            >
              Last month
            </button>
            <InfoTip helpId="results.month" label="Report month" visible={showHelpIcons} />
          </div>

          <span className="inline-flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
            >
              <Printer className="h-4 w-4" /> Download PDF
            </button>
            <InfoTip helpId="results.downloadPdf" label="Download PDF" visible={showHelpIcons} />
          </span>

          {canManageSettings && (
            <div className="relative">
              <button
                type="button"
                aria-label="More report actions"
                onClick={() => setMenuOpen((v) => !v)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-stone-50"
              >
                <MoreHorizontal className="h-4 w-4" /> More
              </button>

              {menuOpen && (
                <div className="studio-animate-in absolute right-0 z-20 mt-2 w-64 rounded-2xl border border-stone-200 bg-white p-2 shadow-xl space-y-1 text-sm">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => {
                        setMenuOpen(false);
                        void handleSyncInsights();
                      }}
                      className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-4 w-4 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
                      Refresh numbers
                    </button>
                    <InfoTip helpId="results.refreshNumbers" label="Refresh numbers" visible={showHelpIcons} />
                  </div>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => {
                        setMenuOpen(false);
                        void handleGenerateSnapshot();
                      }}
                      className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
                    >
                      <BarChart3 className="h-4 w-4 text-teal-700" />
                      Save this month’s report
                    </button>
                    <InfoTip helpId="results.saveSnapshot" label="Save this month’s report" visible={showHelpIcons} />
                  </div>
                  {brand.googleWorkspace?.spreadsheetId && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        setMenuOpen(false);
                        setBusyAction('sheets');
                        setErrorMsg(null);
                        try {
                          const summary = await syncBrandToGoogleSheets(brand.id);
                          const msg = `Synced ${summary.reportsRows} report(s), ${summary.postsRows} post(s), and ${summary.articlesRows} article(s) to Google Sheets.`;
                          setFeedback(msg);
                          showToast({ message: msg });
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Google Sheets sync failed.');
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
                    >
                      <Table2 className="h-4 w-4 text-emerald-700" />
                      {busyAction === 'sheets' ? 'Syncing Google Sheets…' : 'Sync all data to Google Sheets'}
                    </button>
                  )}
                  {brand.googleWorkspace?.spreadsheetUrl && (
                    <a
                      href={brand.googleWorkspace.spreadsheetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 font-bold text-emerald-800 hover:bg-emerald-50"
                    >
                      <span>Open Google Sheet</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-sm font-semibold text-emerald-900 print:hidden">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
          <span>{feedback}</span>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-sm font-semibold text-rose-900 print:hidden">
          {errorMsg}
        </div>
      )}

      {/* 4 Neutral Headline Cards */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Reach',
            value: insights.totalReach.toLocaleString(),
            delta: deltaLabel(insights.totalReach, prevSnapshot?.totalReach),
            icon: Eye,
          },
          {
            label: 'Clicks',
            value: totalClicks.toLocaleString(),
            delta: deltaLabel(totalClicks, prevSnapshot?.totalTrackedClicks),
            icon: MousePointerClick,
          },
          {
            label: 'Enquiries',
            value: `${brandEnquiries.length} (${convertedEnquiries} won)`,
            delta: deltaLabel(brandEnquiries.length, prevSnapshot?.totalEnquiries),
            icon: Inbox,
          },
          {
            label: 'Posts this month',
            value: postsThisMonth.toString(),
            delta: `${brandArticles.length} article(s)`,
            icon: BarChart3,
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="rounded-3xl border border-stone-200 bg-white p-6">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">{card.label}</p>
                <Icon className="h-5 w-5 text-slate-500" />
              </div>
              <p className="mt-3 text-2xl font-black text-slate-900">{card.value}</p>
              {card.delta && <p className="mt-1 text-xs font-semibold text-slate-500">{card.delta}</p>}
            </div>
          );
        })}
      </div>

      {/* Monthly Deliverables Quota (moved from Home per Section 5.5) */}
      <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-extrabold text-slate-900">
          Monthly deliverables ({selectedMonth})
        </h2>
        <div className="grid gap-5 sm:grid-cols-3 text-sm">
          {[
            { label: 'Picture & Carousel Posts', item: quota.posts },
            { label: 'Reels / Shorts', item: quota.reels },
            { label: 'Articles', item: quota.articles },
          ].map((row) => {
            const pct = row.item.target > 0 ? Math.min(100, Math.round((row.item.used / row.item.target) * 100)) : 0;
            return (
              <div key={row.label} className="rounded-2xl border border-stone-100 bg-stone-50/70 p-4 space-y-2">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span>{row.label}</span>
                  <span>
                    {row.item.used} / {row.item.target}
                  </span>
                </div>
                <div className="h-3 overflow-hidden rounded-full bg-stone-200">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct}%`, backgroundColor: brand.creative.primaryColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Charts in Brand / Neutral Colors */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-3xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-extrabold text-slate-900">Content mix by format</h2>
          <div className="mt-6 flex h-44 items-end gap-4">
            {byFormat.map((item) => {
              const pct = Math.round((item.count / maxFormat) * 100);
              return (
                <div key={item.format} className="flex flex-1 flex-col items-center gap-2">
                  <span className="text-xs font-bold text-slate-600">{item.count}</span>
                  <div className="flex h-32 w-full items-end rounded-2xl bg-stone-100 p-1.5">
                    <div
                      className="w-full rounded-xl transition-all"
                      style={{ height: `${item.count ? Math.max(pct, 12) : 0}%`, backgroundColor: brand.creative.primaryColor }}
                    />
                  </div>
                  <span className="text-xs font-bold text-slate-700">{item.format}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-3xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-extrabold text-slate-900">Posts by platform</h2>
          <div className="mt-5 space-y-3.5">
            {byPlatform.map((item) => (
              <div key={item.platform} className="space-y-1.5">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span>{item.platform}</span>
                  <span>{item.count} post(s)</span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-stone-100">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${item.count ? Math.round((item.count / maxPlatform) * 100) : 0}%`,
                      backgroundColor: '#0f766e',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Best Time Insight */}
      <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <Sparkles className="h-5 w-5 text-teal-700" /> Performance &amp; best time insight
            </h2>
            <p className="mt-1 text-sm text-slate-600">{insights.recommendationNote}</p>
          </div>
          {canManageSettings && insights.bestTimeSlot && (
            <button
              type="button"
              disabled={bestSlotAlreadyApplied}
              onClick={handleApplyBestTime}
              className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-stone-50 disabled:opacity-50 print:hidden"
            >
              {bestSlotAlreadyApplied
                ? `Best slot ${insights.bestTimeSlot} active`
                : `Add ${insights.bestTimeSlot} to schedule`}
            </button>
          )}
        </div>
      </div>

      {insights.topPosts.length > 0 && (
        <div className="rounded-3xl border border-stone-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {rankBy === 'rewards'
                  ? 'Top performing posts (Platform Rewards: Saves & Sends / Reach)'
                  : 'Top performing posts (Reach & Engagement)'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Platforms reward saves and DM shares per person reached — reuse winning opening lines below.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-stone-200 bg-stone-50 p-1 text-xs font-bold print:hidden">
              <button
                type="button"
                onClick={() => setRankBy('rewards')}
                className={`rounded-lg px-3 py-1.5 transition ${rankBy === 'rewards' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Saves &amp; Sends / Reach
              </button>
              <button
                type="button"
                onClick={() => setRankBy('reach')}
                className={`rounded-lg px-3 py-1.5 transition ${rankBy === 'reach' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Total Reach
              </button>
            </div>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-slate-500">
                  <th className="py-2.5 pr-3 font-bold">Post &amp; Opening Hook</th>
                  <th className="py-2.5 pr-3 font-bold">Format</th>
                  <th className="py-2.5 pr-3 font-bold">Reach</th>
                  <th className="py-2.5 pr-3 font-bold">Saves / 100</th>
                  <th className="py-2.5 pr-3 font-bold">Sends / 100</th>
                  <th className="py-2.5 pr-3 font-bold">{rankBy === 'rewards' ? 'Reward Score' : 'Reach Score'}</th>
                  {canManageSettings && <th className="py-2.5 font-bold print:hidden">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {(rankBy === 'rewards' ? insights.topPostsByRewards : insights.topPosts).map((tp) => {
                  const fullPost = brandPosts.find((p) => p.id === tp.postId);
                  const recycleEval = fullPost ? scorePostForRecycling(fullPost, totalClicks, brandEnquiries.length) : null;
                  return (
                    <tr key={tp.postId} className="border-b border-stone-100">
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-slate-900">{tp.title}</p>
                        {tp.hookLine && (
                          <p className="mt-0.5 text-[11px] text-slate-500">Hook: “{tp.hookLine}”</p>
                        )}
                      </td>
                      <td className="py-3 pr-3 capitalize text-slate-600">{tp.format}</td>
                      <td className="py-3 pr-3 text-slate-800">{tp.reach.toLocaleString()}</td>
                      <td className="py-3 pr-3 font-semibold text-slate-800">{tp.savesPer100Reach ?? 0}%</td>
                      <td className="py-3 pr-3 font-semibold text-teal-800">{tp.sendsPer100Reach ?? 0}%</td>
                      <td className="py-3 pr-3 font-extrabold text-teal-700">
                        {rankBy === 'rewards' ? (tp.rewardScore ?? 0).toFixed(1) : tp.score.toLocaleString()}
                      </td>
                      {canManageSettings && (
                        <td className="py-3 print:hidden">
                          <div className="flex flex-wrap gap-1.5">
                            {tp.hookLine && (
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(tp.hookLine!).catch(() => {});
                                  showToast({ message: 'Copied winning opening hook to clipboard.' });
                                }}
                                className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 font-bold text-slate-700 hover:bg-stone-50"
                              >
                                Copy hook
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                recycleWinnerPost(tp.postId);
                                showToast({ message: `Cloned "${tp.title}" as a fresh draft.` });
                              }}
                              title={recycleEval ? `Age: ${recycleEval.ageDays}d (60d+ ideal)` : 'Clone as fresh draft'}
                              className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 font-bold text-slate-800 hover:bg-stone-50"
                            >
                              <Repeat2 className="h-3.5 w-3.5 text-teal-700" /> Reuse
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Saved Monthly Reports */}
      <div className="rounded-3xl border border-stone-200 bg-white p-6">
        <h2 className="text-base font-extrabold text-slate-900">Saved monthly reports</h2>
        {brandSnapshots.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            No monthly snapshots saved yet. Open the More menu above and click &ldquo;Save this month’s report&rdquo;.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-slate-500">
                  <th className="py-2.5 pr-3 font-bold">Month</th>
                  <th className="py-2.5 pr-3 font-bold">Delivery</th>
                  <th className="py-2.5 pr-3 font-bold">Reach / Views</th>
                  <th className="py-2.5 pr-3 font-bold">Clicks &amp; Leads</th>
                  <th className="py-2.5 font-bold">Email Status</th>
                </tr>
              </thead>
              <tbody>
                {brandSnapshots.map((snap) => (
                  <tr key={snap.id} className="border-b border-stone-100">
                    <td className="py-3 pr-3 font-extrabold text-slate-900">{snap.month}</td>
                    <td className="py-3 pr-3 text-slate-700">
                      {snap.totalPosts} posts · {snap.totalReels} reels · {snap.totalArticles} articles
                    </td>
                    <td className="py-3 pr-3 text-slate-700">
                      {snap.totalReach} reach · {snap.totalViews} views
                    </td>
                    <td className="py-3 pr-3 text-slate-700">
                      {snap.totalTrackedClicks} clicks · {snap.totalEnquiries} leads ({snap.convertedEnquiries} won)
                    </td>
                    <td className="py-3 font-semibold text-slate-600">{snap.emailStatus ?? 'snapshot_only'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {brandFestivals.length > 0 && (
        <div className="rounded-3xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-extrabold text-slate-900">Upcoming seasons</h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {brandFestivals.map((f) => (
              <li key={f.id}>
                <strong>{f.date}</strong> — <strong>{f.name}</strong> (+{f.extraSlots} extra slots)
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
