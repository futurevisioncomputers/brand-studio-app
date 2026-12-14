import { useEffect, useMemo, useState } from 'react';
import {
  AI_REFERRER_CHANNELS,
  SOCIAL_PLATFORMS,
  aggregatePostInsights,
  computeAttributedReport,
  computePackageQuota,
  formatSafeCsv,
  scorePostForRecycling,
  type MailCampaign,
  type MailSubscriber,
  type SocialFormat,
} from '@brand-studio/shared';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  Inbox,
  Mail,
  MoreHorizontal,
  MousePointerClick,
  Printer,
  RefreshCw,
  Repeat2,
  Send,
  ShieldCheck,
  Sparkles,
  Table2,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { PLATFORM_DISPLAY_META } from '../components/SocialPlatformBadge';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { istMonthKeyOffset, openNativePicker } from '../components/ui/DateTimeControls';
import { InfoTip } from '../components/ui/InfoTip';
import { useStudio } from '../context/StudioContext';
import { AudienceLearningPanel } from '../components/AudienceLearningPanel';

const FORMATS: SocialFormat[] = ['feed', 'carousel', 'story', 'reel'];

export default function ReportsPage() {
  const {
    visibleBrands,
    activeBrand,
    connections,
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
    listMailData,
    upsertSubscribers,
    toggleSubscriberStatus,
    sendNewsletterCampaign,
    loadPaidAnalyticsReports,
    runTrackingAudit,
    syncPaidAnalytics,
    setActiveTab,
    setSettingsSection,
  } = useStudio();

  const canViewPaidAnalytics = can('view_paid_analytics');

  const brand = activeBrand ?? visibleBrands[0];
  const [selectedMonth, setSelectedMonth] = useState(() => istMonthKeyOffset(0));
  const [periodDays, setPeriodDays] = useState<7 | 30 | 90>(30);
  const [rankBy, setRankBy] = useState<'rewards' | 'reach'>('rewards');
  const [busyAction, setBusyAction] = useState<'sync' | 'snapshot' | 'sheets' | 'audit' | 'paid' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Domain mailing / newsletter hub state
  const [subscribers, setSubscribers] = useState<MailSubscriber[]>([]);
  const [campaigns, setCampaigns] = useState<MailCampaign[]>([]);
  const [mailLoading, setMailLoading] = useState(false);
  const [subBulkInput, setSubBulkInput] = useState('');
  // Fix 30: subscribers are added only after the consent tick.
  const [subConsent, setSubConsent] = useState(false);
  const [subTagInput, setSubTagInput] = useState('newsletter');
  const [campSubject, setCampSubject] = useState('');
  const [campPreheader, setCampPreheader] = useState('');
  const [campHtml, setCampHtml] = useState('');
  const [campTagFilter, setCampTagFilter] = useState('');
  const [sendingMail, setSendingMail] = useState(false);

  useEffect(() => {
    if (!brand) return;
    let cancelled = false;
    setMailLoading(true);
    listMailData(brand.id)
      .then((res) => {
        if (!cancelled) {
          setSubscribers(res.subscribers);
          setCampaigns(res.campaigns);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setMailLoading(false);
      });
    if (canViewPaidAnalytics) {
      loadPaidAnalyticsReports(brand.id).catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [brand?.id, canViewPaidAnalytics]);

  const attributed = useMemo(
    () =>
      brand
        ? computeAttributedReport(
            brand,
            periodDays,
            posts,
            articles,
            trackedLinks,
            enquiries,
            connections[brand.id] ?? [],
          )
        : null,
    [brand, periodDays, posts, articles, trackedLinks, enquiries, connections],
  );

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

  function downloadBlob(filename: string, content: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleExportCsv() {
    if (!brand || !attributed) return;
    const rows = attributed.funnelBySource.map((row) => [
      row.source,
      row.clicks,
      row.enquiries,
      row.converted,
      `${row.conversionRate}%`,
    ]);
    const csv = formatSafeCsv(['Source / Platform', 'Tracked Clicks', 'Leads / Enquiries', 'Converted', 'Conversion %'], rows);
    downloadBlob(`${brand.slug}-funnel-${periodDays}d-${selectedMonth}.csv`, csv, 'text/csv;charset=utf-8');
    showToast({ message: `Exported ${periodDays}-day attribution CSV for ${brand.name}.` });
  }

  function handleExportHtml() {
    if (!brand || !attributed) return;
    const rowsHtml = attributed.funnelBySource
      .map(
        (r) =>
          `<tr><td>${r.source}</td><td>${r.clicks}</td><td>${r.enquiries}</td><td>${r.converted}</td><td>${r.conversionRate}%</td></tr>`,
      )
      .join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${brand.name} — Performance Report (${periodDays}d)</title><style>body{font-family:system-ui,sans-serif;max-width:860px;margin:32px auto;padding:0 16px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{padding:10px;border-bottom:1px solid #e2e8f0;text-align:left}</style></head><body><h1>${brand.name} — ${periodDays}-Day Attribution &amp; ROI Report</h1><p>Month: ${selectedMonth} · Published Posts: ${attributed.postsPublished} · Articles: ${attributed.articlesPublished} · Clicks: ${attributed.totalClicks} · Enquiries: ${attributed.totalEnquiries} (${attributed.convertedEnquiries} converted) · AI Referrer Clicks: ${attributed.aiReferrerClicks}</p><table><thead><tr><th>Source</th><th>Clicks</th><th>Leads</th><th>Won</th><th>Conv %</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
    downloadBlob(`${brand.slug}-report-${periodDays}d-${selectedMonth}.html`, html, 'text/html;charset=utf-8');
    showToast({ message: `Exported standalone HTML report for ${brand.name}.` });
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
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        handleExportCsv();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-slate-800 hover:bg-stone-100"
                    >
                      <Download className="h-4 w-4 text-slate-700" />
                      Export CSV ({periodDays}d Funnel)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        handleExportHtml();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-slate-800 hover:bg-stone-100"
                    >
                      <Download className="h-4 w-4 text-teal-700" />
                      Export HTML Report
                    </button>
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

      {brand && <AudienceLearningPanel brandId={brand.id} />}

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

      {/* NERDIT Parity: 7/30/90d Funnel, AI Referrer Visibility & Token Health */}
      {attributed && (
        <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Conversion Funnel &amp; AI Answer-Engine Attribution
              </h2>
              <p className="text-xs text-slate-500">
                Rolling window tracking social clicks, ChatGPT/Perplexity/Claude/Gemini referrals, and token health.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-stone-200 bg-stone-50 p-1 text-xs font-bold print:hidden">
              {([7, 30, 90] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setPeriodDays(days)}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    periodDays === days ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
          </div>

          {attributed.alerts.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-1.5 text-xs text-amber-950">
              <p className="flex items-center gap-1.5 font-extrabold">
                <AlertTriangle className="h-4 w-4 text-amber-700" /> Operational Alerts &amp; Token Health
              </p>
              <ul className="list-disc pl-5 space-y-0.5">
                {attributed.alerts.map((al) => (
                  <li key={al}>{al}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600">
                <Bot className="h-4 w-4 text-teal-700" /> AI Search Referrals ({attributed.aiReferrerClicks})
              </p>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {AI_REFERRER_CHANNELS.map((ch) => (
                  <div key={ch} className="flex items-center justify-between rounded-xl bg-white px-2.5 py-1.5 border border-stone-200">
                    <span className="capitalize font-semibold text-slate-700">{ch}</span>
                    <span className="font-extrabold text-slate-900">{attributed.referrerBreakdown[ch] ?? 0}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-slate-500">
                    <th className="py-2 pr-3 font-bold">Channel / Source</th>
                    <th className="py-2 pr-3 font-bold">Clicks</th>
                    <th className="py-2 pr-3 font-bold">Enquiries</th>
                    <th className="py-2 pr-3 font-bold">Won</th>
                    <th className="py-2 font-bold">Click → Lead %</th>
                  </tr>
                </thead>
                <tbody>
                  {attributed.funnelBySource.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 text-slate-500">
                        No tracked clicks or enquiries in the last {periodDays} days yet.
                      </td>
                    </tr>
                  ) : (
                    attributed.funnelBySource.map((row) => (
                      <tr key={row.source} className="border-b border-stone-100">
                        <td className="py-2.5 pr-3 font-bold capitalize text-slate-900">{row.source}</td>
                        <td className="py-2.5 pr-3 text-slate-700">{row.clicks}</td>
                        <td className="py-2.5 pr-3 text-slate-700">{row.enquiries}</td>
                        <td className="py-2.5 pr-3 font-bold text-emerald-700">{row.converted}</td>
                        <td className="py-2.5 font-extrabold text-teal-800">{row.conversionRate}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Native Paid Ads ROAS, Wasted-Spend Cuts & Conversion Tracking Audit ($0/mo built-in) */}
      {canViewPaidAnalytics && (
      <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <TrendingUp className="h-5 w-5 text-teal-700" /> Paid Ads ROAS, Wasted Spend &amp; Conversion Tracking Audit
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Native spend, CPA, ROAS across Meta/Google Ads + live Pixel/GA4/GTM website scan — replaces paid analytics plugins.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('audit');
                setErrorMsg(null);
                try {
                  const res = await runTrackingAudit(brand.id);
                  showToast({ message: `Tracking Audit Grade ${res.grade} (${res.score}%) on ${res.websiteUrl}.` });
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'Tracking audit failed.');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-stone-50 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              {busyAction === 'audit' ? 'Auditing…' : 'Audit Website Tracking'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('paid');
                setErrorMsg(null);
                try {
                  const snap = await syncPaidAnalytics(brand.id, periodDays);
                  showToast({
                    message: `Synced ${snap.periodDays}d paid performance (${snap.currency} ${snap.blended.totalSpend} spend).`,
                  });
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'Paid analytics sync failed.');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'paid' ? 'animate-spin' : ''}`} />
              {busyAction === 'paid' ? 'Syncing…' : `Sync ${periodDays}d Ad Spend & ROAS`}
            </button>
            {canManageSettings && (
              <button
                type="button"
                onClick={() => {
                  setSettingsSection('analytics');
                  setActiveTab('settings');
                }}
                className="rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-stone-100"
              >
                Setup IDs
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Blended Spend / CPA / ROAS + Wasted Spend Cut List */}
          <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Blended Channel Spend, CPA &amp; ROAS ({brand.latestPaidSnapshot?.periodDays ?? periodDays}d)
              </p>
              {brand.latestPaidSnapshot && (
                <span className="text-[11px] font-semibold text-slate-500">
                  Offline Won Leads: {brand.latestPaidSnapshot.blended.offlineConvertedEnquiries}
                </span>
              )}
            </div>

            {!brand.latestPaidSnapshot ? (
              <p className="text-xs text-slate-600">
                Click <strong>Sync {periodDays}d Ad Spend &amp; ROAS</strong> above after saving your Meta Ad Account / GA4 ID in Settings.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-xl bg-white p-2.5 border border-stone-200">
                    <p className="text-slate-500">Total Spend</p>
                    <p className="mt-0.5 text-sm font-black text-slate-900">
                      {brand.latestPaidSnapshot.currency} {brand.latestPaidSnapshot.blended.totalSpend.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white p-2.5 border border-stone-200">
                    <p className="text-slate-500">Conversions</p>
                    <p className="mt-0.5 text-sm font-black text-slate-900">
                      {brand.latestPaidSnapshot.blended.totalConversions}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white p-2.5 border border-stone-200">
                    <p className="text-slate-500">Blended CPA</p>
                    <p className="mt-0.5 text-sm font-black text-slate-900">
                      {brand.latestPaidSnapshot.blended.blendedCpa !== null
                        ? `${brand.latestPaidSnapshot.currency} ${brand.latestPaidSnapshot.blended.blendedCpa}`
                        : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white p-2.5 border border-stone-200">
                    <p className="text-slate-500">Blended ROAS</p>
                    <p className="mt-0.5 text-sm font-black text-emerald-700">
                      {brand.latestPaidSnapshot.blended.blendedRoas !== null
                        ? `${brand.latestPaidSnapshot.blended.blendedRoas}x`
                        : '—'}
                    </p>
                  </div>
                </div>

                {brand.latestPaidSnapshot.channels.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-stone-200 text-slate-500">
                          <th className="py-1.5 pr-2 font-bold">Channel</th>
                          <th className="py-1.5 pr-2 font-bold">Spend</th>
                          <th className="py-1.5 pr-2 font-bold">Conv</th>
                          <th className="py-1.5 pr-2 font-bold">CPA</th>
                          <th className="py-1.5 font-bold">ROAS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {brand.latestPaidSnapshot.channels.map((ch) => (
                          <tr key={ch.channel} className="border-b border-stone-100">
                            <td className="py-1.5 pr-2 font-bold text-slate-900">{ch.label}</td>
                            <td className="py-1.5 pr-2">{ch.spend.toLocaleString()}</td>
                            <td className="py-1.5 pr-2">{ch.conversions}</td>
                            <td className="py-1.5 pr-2">{ch.cpa ?? '—'}</td>
                            <td className="py-1.5 font-bold text-emerald-700">{ch.roas !== null ? `${ch.roas}x` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {brand.latestPaidSnapshot.wasteSuggestions.length > 0 && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-1.5 text-xs">
                    <p className="font-extrabold text-rose-950">
                      Wasted Spend to Cut (Est. {brand.latestPaidSnapshot.currency}{' '}
                      {brand.latestPaidSnapshot.estimatedMonthlyWaste}/mo savings)
                    </p>
                    {brand.latestPaidSnapshot.wasteSuggestions.slice(0, 4).map((w) => (
                      <div key={w.campaignId} className="flex items-start justify-between gap-2 text-rose-900">
                        <span>
                          <strong>{w.name}</strong> — {w.reason}
                        </span>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold uppercase text-rose-800 border border-rose-200">
                          {w.action.replace(/_/g, ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Conversion Tracking Audit Card */}
          <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Conversion Tracking Audit (Pixel, GA4 &amp; GTM)
              </p>
              {brand.latestTrackingAudit && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                    brand.latestTrackingAudit.grade === 'A'
                      ? 'bg-emerald-100 text-emerald-900'
                      : brand.latestTrackingAudit.grade === 'B'
                        ? 'bg-teal-100 text-teal-900'
                        : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  Grade {brand.latestTrackingAudit.grade} ({brand.latestTrackingAudit.score}%)
                </span>
              )}
            </div>

            {!brand.latestTrackingAudit ? (
              <p className="text-xs text-slate-600">
                Click <strong>Audit Website Tracking</strong> to inspect {brand.website || 'your site'} for Meta Pixel, GTM container, GA4 tags &amp; conversion capture paths.
              </p>
            ) : (
              <div className="space-y-2">
                {brand.latestTrackingAudit.checks.map((chk) => (
                  <div key={chk.id} className="flex items-start justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs border border-stone-200">
                    <div>
                      <p className="font-bold text-slate-900">{chk.label}</p>
                      <p className="text-[11px] text-slate-600">{chk.detail}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        chk.passed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {chk.passed ? 'PASS' : chk.severity === 'critical' ? 'FIX NOW' : 'MISSING'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Mailchimp-style Domain Mailing & Newsletter Hub */}
      {canManageSettings && (
        <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-6 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Mail className="h-5 w-5 text-teal-700" />
                Domain Mail &amp; Newsletter Campaigns — {brand.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Send branded updates &amp; course launches using your domain ({brand.mailConfig?.fromEmail || brand.website || 'configure GoDaddy SMTP'}) with 1-click unsubscribe.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSettingsSection('emails');
                setActiveTab('settings');
              }}
              className="rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-stone-50"
            >
              {brand.mailConfig?.configured ? `SMTP: ${brand.mailConfig.provider}` : 'Setup Domain SMTP'}
            </button>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Audience / Subscribers */}
            <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Subscribers ({subscribers.filter((s) => s.status === 'subscribed').length} active / {subscribers.length} total)
                </p>
                {mailLoading && <span className="text-[11px] text-slate-500">Loading…</span>}
              </div>

              <div className="space-y-2">
                <textarea
                  rows={2}
                  aria-label="Add or import subscriber emails"
                  placeholder="Add emails (comma or newline separated, optional: Name <email@domain.com>)"
                  value={subBulkInput}
                  onChange={(e) => setSubBulkInput(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label="Subscriber tag"
                    placeholder="Tag (e.g. students)"
                    value={subTagInput}
                    onChange={(e) => setSubTagInput(e.target.value)}
                    className="w-36 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs"
                  />
                  <label className="flex w-full items-start gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={subConsent}
                      onChange={(e) => setSubConsent(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-teal-700"
                    />
                    <span>These people agreed to get email from {brand.name}</span>
                  </label>
                  <button
                    type="button"
                    disabled={!subConsent}
                    onClick={async () => {
                      const tokens = subBulkInput
                        .split(/[\n,;]+/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      const entries = tokens
                        .map((tok) => {
                          const angle = /^([^<]+)<([^>]+)>$/.exec(tok);
                          if (angle) {
                            return { name: angle[1].trim(), email: angle[2].trim(), tags: subTagInput ? [subTagInput] : [] };
                          }
                          return { email: tok, tags: subTagInput ? [subTagInput] : [] };
                        })
                        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.email));
                      if (entries.length === 0) {
                        setErrorMsg('Enter at least one valid email address.');
                        return;
                      }
                      try {
                        const res = await upsertSubscribers(brand.id, entries);
                        setSubBulkInput('');
                        setSubConsent(false);
                        const refreshed = await listMailData(brand.id);
                        setSubscribers(refreshed.subscribers);
                        showToast({ message: `Added/updated ${res.added} subscriber(s).` });
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Failed to add subscribers.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add Subscribers
                  </button>
                </div>
              </div>

              <div className="max-h-44 overflow-y-auto space-y-1.5 pt-1">
                {subscribers.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-900">{sub.email}</p>
                      <p className="text-[11px] text-slate-500">
                        {sub.name ? `${sub.name} · ` : ''}{sub.tags.join(', ') || 'general'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const nextStatus = sub.status === 'subscribed' ? 'unsubscribed' : 'subscribed';
                        await toggleSubscriberStatus(brand.id, sub.id, nextStatus);
                        setSubscribers((prev) =>
                          prev.map((s) => (s.id === sub.id ? { ...s, status: nextStatus } : s)),
                        );
                      }}
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        sub.status === 'subscribed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-200 text-slate-600'
                      }`}
                    >
                      {sub.status === 'subscribed' ? 'Subscribed' : 'Unsubscribed'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Newsletter Campaign Composer */}
            <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Compose Newsletter / Promotional Mail
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (brand.id === 'nerdit') {
                      setCampSubject('Master Python, Agentic AI & Job-Ready Tech Stacks — NERDIT');
                      setCampPreheader('Curated hands-on coding cohorts, mentor feedback & career roadmaps at nerdit.in');
                      setCampHtml(
                        `<p>Hi there,</p>` +
                        `<p>Ready to level up your engineering career? <strong>NERDIT</strong> brings practical Python, Agentic AI, Full-Stack &amp; Data workflows built around real projects — not passive slides.</p>` +
                        `<ul><li>Live project portfolios &amp; interview prep</li><li>Weekly AI &amp; Digital Career Playbooks at <a href="https://nerdit.in/blog">nerdit.in</a></li><li>Need guidance? Just hit Reply to reach us directly</li></ul>` +
                        `<p><a href="https://nerdit.in" style="display:inline-block;background:#0f766e;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700;">Explore Courses at NERDIT.in</a></p>`,
                      );
                    } else if (brand.id === 'futurevision') {
                      setCampSubject('New Batch Alert: Python, Full-Stack & AI Courses in Surat — Future Vision');
                      setCampPreheader('Book your free demo class across Vesu, Citylight & Pal — Future Vision Computers');
                      setCampHtml(
                        `<p>Hello,</p>` +
                        `<p>Admissions are open for new small-group practical batches at <strong>Future Vision Computers Institute</strong> across <strong>Vesu, Citylight &amp; Pal (Surat)</strong>.</p>` +
                        `<ul><li>Python, Agentic AI, Full-Stack Web &amp; Tally / Digital Marketing</li><li>1-on-1 mentorship &amp; real-world capstone projects</li><li>Reply to this email or book a free career counselling demo</li></ul>` +
                        `<p><a href="https://futurevisioncomputers.com" style="display:inline-block;background:#b91c1c;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700;">Book Your Demo at futurevisioncomputers.com</a></p>`,
                      );
                    } else {
                      setCampSubject(`Fresh Arrivals & Updates from ${brand.name}`);
                      setCampPreheader(`Explore the latest updates from ${brand.name}`);
                      setCampHtml(
                        `<p>Hello,</p><p>Discover our latest collections and updates from <strong>${brand.name}</strong>.</p>` +
                        `<p><a href="${brand.website || 'https://futurevisioncomputers.com'}" style="display:inline-block;background:#0f172a;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:700;">Visit ${brand.name}</a></p>`,
                      );
                    }
                  }}
                  className="rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-900 hover:bg-teal-100"
                >
                  Load {brand.id === 'nerdit' ? 'NERDIT Promo Template' : brand.id === 'futurevision' ? 'Future Vision Promo Template' : 'Promo Template'}
                </button>
              </div>
              <input
                type="text"
                aria-label="Campaign subject"
                placeholder="Email Subject (e.g. New Batch Alert: Python & Agentic AI in Surat)"
                value={campSubject}
                onChange={(e) => setCampSubject(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold"
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  aria-label="Preheader text"
                  placeholder="Preview / Preheader line (optional)"
                  value={campPreheader}
                  onChange={(e) => setCampPreheader(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  aria-label="Filter by subscriber tag"
                  placeholder="Optional tag filter (e.g. students)"
                  value={campTagFilter}
                  onChange={(e) => setCampTagFilter(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <textarea
                rows={4}
                aria-label="Newsletter HTML or text body"
                placeholder="<p>Hello!</p><p>Admissions are open for our upcoming Python &amp; AI cohort across Vesu, Citylight &amp; Pal.</p>"
                value={campHtml}
                onChange={(e) => setCampHtml(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-mono"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">Includes List-Unsubscribe + 1-click footer automatically.</span>
                <button
                  type="button"
                  disabled={sendingMail || !campSubject.trim() || !campHtml.trim()}
                  onClick={async () => {
                    setSendingMail(true);
                    setErrorMsg(null);
                    try {
                      const res = await sendNewsletterCampaign(brand.id, {
                        subject: campSubject.trim(),
                        preheader: campPreheader.trim(),
                        htmlBody: campHtml.trim(),
                        tagFilter: campTagFilter.trim(),
                      });
                      setCampaigns((prev) => [res.campaign, ...prev]);
                      setCampSubject('');
                      setCampPreheader('');
                      setCampHtml('');
                      showToast({
                        message: `Campaign dispatched: ${res.campaign.sentCount} sent, ${res.campaign.failedCount} failed.`,
                      });
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Failed to send newsletter.');
                    } finally {
                      setSendingMail(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingMail ? 'Sending…' : 'Send Newsletter Now'}
                </button>
              </div>

              {campaigns.length > 0 && (
                <div className="pt-2 space-y-1">
                  <p className="text-[11px] font-bold uppercase text-slate-500">Recent Campaigns</p>
                  {campaigns.slice(0, 4).map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-xl bg-white px-3 py-1.5 text-xs border border-stone-200">
                      <span className="truncate font-semibold text-slate-800">{c.subject}</span>
                      <span className="shrink-0 font-bold text-emerald-700">
                        {c.sentCount}/{c.recipientCount} sent
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
