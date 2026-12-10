import { useEffect, useState } from 'react';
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
  Mail,
  Printer,
  RefreshCw,
  Repeat2,
  Sparkles,
} from 'lucide-react';
import { InteractiveGuideTip } from '../components/interactive/StudioOptionCards';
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
    connections,
    reportSnapshots,
    can,
    updateBrand,
    syncBrandInsights,
    generateMonthlyReport,
    saveReportEmailConfig,
    recycleWinnerPost,
  } = useStudio();

  const brand = activeBrand ?? visibleBrands[0];
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [busyAction, setBusyAction] = useState<'sync' | 'snapshot' | 'email' | 'save-email' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [recipientsInput, setRecipientsInput] = useState('');
  const [emailMode, setEmailMode] = useState<'none' | 'resend' | 'webhook'>('none');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [fromEmail, setFromEmail] = useState('');

  const recipientsSyncKey = brand?.reportRecipients?.join(', ') ?? '';
  useEffect(() => {
    setRecipientsInput(recipientsSyncKey);
    setFeedback(null);
    setErrorMsg(null);
  }, [brand?.id, recipientsSyncKey]);

  if (!brand) return null;

  const brandPosts = posts.filter((p) => p.brandId === brand.id);
  const brandArticles = articles.filter((a) => a.brandId === brand.id);
  const brandLinks = trackedLinks.filter((l) => l.brandId === brand.id);
  const brandEnquiries = enquiries.filter((e) => e.brandId === brand.id);
  const brandFestivals = festivals.filter((f) => f.brandId === brand.id);
  const brandSnapshots = [...reportSnapshots]
    .filter((s) => s.brandId === brand.id)
    .sort((a, b) => b.month.localeCompare(a.month));

  const backlinksCount = brandArticles.reduce((sum, a) => sum + Object.keys(a.syndicationLinks).length, 0);
  const totalClicks = brandLinks.reduce((sum, l) => sum + l.clicks, 0);
  const convertedEnquiries = brandEnquiries.filter((e) => e.status === 'converted').length;
  const connectedCount = (connections[brand.id] ?? []).filter((c) => c.connected).length;
  const quota = computePackageQuota(brand, posts, articles, selectedMonth);
  const insights = aggregatePostInsights(brandPosts, brand.creative.rulebook.schedule.timezone || 'Asia/Kolkata');

  const canManageSettings = can('edit_brand_settings', brand.id);
  const canManageConnections = can('manage_connections', brand.id);
  const currentTimes = brand.creative.rulebook.schedule.exactTimes ?? [];
  const bestSlotAlreadyApplied = Boolean(insights.bestTimeSlot && currentTimes.includes(insights.bestTimeSlot));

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

  async function handleSyncInsights() {
    setBusyAction('sync');
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await syncBrandInsights(brand.id);
      const errNote = res.errors.length ? ` (${res.errors.length} error: ${res.errors[0].error})` : '';
      setFeedback(
        `Scanned ${res.scannedPosts} published post(s): synced ${res.metricsSynced} metric set(s) across ${res.updatedPosts} post(s).${errNote}`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync insights.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateSnapshot(sendEmail: boolean) {
    setBusyAction(sendEmail ? 'email' : 'snapshot');
    setFeedback(null);
    setErrorMsg(null);
    try {
      const { snapshot, emailError } = await generateMonthlyReport(brand.id, selectedMonth, sendEmail);
      if (sendEmail && emailError) {
        setErrorMsg(`Snapshot ${snapshot.month} saved, but email failed: ${emailError}`);
      } else if (sendEmail) {
        const emailNote =
          snapshot.emailStatus === 'sent'
            ? `Emailed to ${(snapshot.emailedTo ?? []).join(', ')}.`
            : 'Email skipped because Resend/Webhook delivery is not configured yet.';
        setFeedback(`Saved report snapshot ${snapshot.month}. ${emailNote}`);
      } else {
        setFeedback(`Saved monthly report snapshot for ${snapshot.month}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate monthly snapshot.');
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
          schedule: {
            ...rb.schedule,
            exactTimes: nextTimes,
          },
        },
      },
    });
    setFeedback(`Added ${insights.bestTimeSlot} to ${brand.name} Rulebook v${rb.version + 1}.`);
    setErrorMsg(null);
  }

  async function handleSaveEmailConfig(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction('save-email');
    setFeedback(null);
    setErrorMsg(null);
    try {
      const recipients = recipientsInput
        .split(/[\s,;]+/)
        .map((r) => r.trim())
        .filter(Boolean);
      await saveReportEmailConfig(brand.id, {
        recipients,
        ...(emailMode !== 'none' ? { mode: emailMode, endpointUrl, apiKey, fromEmail } : {}),
      });
      setApiKey('');
      setFeedback(`Saved ${recipients.length} client report recipient(s) for automated 1st-of-month delivery.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save email automation settings.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-stone-200 bg-white p-6 lg:p-7">
        <div className="flex items-center gap-4">
          <span
            className="flex h-12 w-12 items-center justify-center rounded-2xl text-base font-black text-white shadow-xs"
            style={{ backgroundColor: brand.creative.primaryColor }}
          >
            {brand.name.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">Monthly ROI Report — {brand.name}</h1>
            <p className="text-sm text-slate-500">
              Connected platforms: {connectedCount} · Rulebook v{brand.creative.rulebook.version}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <input
            type="month"
            aria-label="Report month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-2xl border border-stone-300 px-3.5 py-2 text-xs font-bold text-slate-800"
          />
          {canManageSettings && (
            <>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleSyncInsights}
                title="Pull latest Reach, Engagement, and Views from connected Meta & YouTube accounts"
                className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-stone-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
                Sync Meta / YouTube Insights
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleGenerateSnapshot(false)}
                title="Save a frozen monthly snapshot to compare growth month-over-month"
                className="inline-flex items-center gap-1.5 rounded-2xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <BarChart3 className="h-4 w-4" />
                Generate Monthly Snapshot
              </button>
            </>
          )}
          {canManageSettings && (brand.reportRecipients?.length ?? 0) > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleGenerateSnapshot(true)}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
            >
              <Mail className="h-4 w-4" />
              Generate & Email Client
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" /> Print / Save Client ROI PDF
          </button>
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

      <div className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <Sparkles className="h-5 w-5 text-amber-600" /> Meta & YouTube Performance + Rulebook Tuning
            </h2>
            <p className="mt-1 text-sm text-slate-600">{insights.recommendationNote}</p>
          </div>
          {canManageSettings && insights.bestTimeSlot && (
            <button
              type="button"
              disabled={bestSlotAlreadyApplied}
              onClick={handleApplyBestTime}
              className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50 print:hidden"
            >
              {bestSlotAlreadyApplied
                ? `Best Slot ${insights.bestTimeSlot} in Rulebook`
                : `Apply Best Time (${insights.bestTimeSlot}) to Rulebook`}
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl bg-stone-50 p-4">
            <p className="text-xs font-bold uppercase text-slate-500">Synced Meta Reach</p>
            <p className="mt-1.5 text-2xl font-black text-slate-900">{insights.totalReach.toLocaleString()}</p>
          </div>
          <div className="rounded-2xl bg-stone-50 p-4">
            <p className="text-xs font-bold uppercase text-slate-500">Likes, Saves & Shares</p>
            <p className="mt-1.5 text-2xl font-black text-indigo-700">{insights.totalEngagement.toLocaleString()}</p>
          </div>
          <div className="rounded-2xl bg-stone-50 p-4">
            <p className="text-xs font-bold uppercase text-slate-500">YouTube Views</p>
            <p className="mt-1.5 text-2xl font-black text-rose-700">{insights.totalViews.toLocaleString()}</p>
          </div>
          <div className="rounded-2xl bg-stone-50 p-4">
            <p className="text-xs font-bold uppercase text-slate-500">Top Format & Slot</p>
            <p className="mt-1.5 text-xl font-black uppercase text-teal-700">
              {insights.bestFormat ?? '—'} · {insights.bestTimeSlot ?? '—'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-3xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-bold text-slate-500">Posts Quota ({selectedMonth})</p>
          <p className="mt-2 text-2xl font-black text-slate-900">
            {quota.posts.used}/{quota.posts.target}
          </p>
        </div>
        <div className="rounded-3xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-bold text-slate-500">Reels Quota ({selectedMonth})</p>
          <p className="mt-2 text-2xl font-black text-indigo-700">
            {quota.reels.used}/{quota.reels.target}
          </p>
        </div>
        <div className="rounded-3xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-bold text-slate-500">Tracked Link Clicks</p>
          <p className="mt-2 text-2xl font-black text-teal-700">{totalClicks}</p>
        </div>
        <div className="rounded-3xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-bold text-slate-500">Enquiries (Converted)</p>
          <p className="mt-2 text-2xl font-black text-rose-700">
            {brandEnquiries.length} <span className="text-sm font-bold text-emerald-700">({convertedEnquiries})</span>
          </p>
        </div>
        <div className="rounded-3xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-bold text-slate-500">Articles & Backlinks</p>
          <p className="mt-2 text-2xl font-black text-slate-900">
            {brandArticles.length} <span className="text-sm font-bold text-slate-500">/ {backlinksCount} links</span>
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-3xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-extrabold text-slate-900">Content Mix by Format</h2>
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
                  <span className="text-xs font-bold uppercase text-slate-700">{item.format}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-3xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-extrabold text-slate-900">Posts Planned per Platform</h2>
          <div className="mt-5 space-y-3.5">
            {byPlatform.map((item) => (
              <div key={item.platform} className="space-y-1.5">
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

      {insights.topPosts.length > 0 && (
        <div className="rounded-3xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-extrabold text-slate-900">Top Performing Synced Posts</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-slate-500">
                  <th className="py-2.5 pr-3 font-bold">Post</th>
                  <th className="py-2.5 pr-3 font-bold">Format</th>
                  <th className="py-2.5 pr-3 font-bold">Reach</th>
                  <th className="py-2.5 pr-3 font-bold">Engagement</th>
                  <th className="py-2.5 pr-3 font-bold">Score</th>
                  {canManageSettings && <th className="py-2.5 font-bold print:hidden">Recycle</th>}
                </tr>
              </thead>
              <tbody>
                {insights.topPosts.map((tp) => {
                  const fullPost = brandPosts.find((p) => p.id === tp.postId);
                  const recycleEval = fullPost ? scorePostForRecycling(fullPost, totalClicks, brandEnquiries.length) : null;
                  return (
                    <tr key={tp.postId} className="border-b border-stone-100">
                      <td className="py-3 pr-3 font-semibold text-slate-900">{tp.title}</td>
                      <td className="py-3 pr-3 uppercase text-slate-600">{tp.format}</td>
                      <td className="py-3 pr-3 text-slate-800">{tp.reach.toLocaleString()}</td>
                      <td className="py-3 pr-3 text-slate-800">{tp.engagement.toLocaleString()}</td>
                      <td className="py-3 pr-3 font-extrabold text-teal-700">{tp.score.toLocaleString()}</td>
                      {canManageSettings && (
                        <td className="py-3 print:hidden">
                          <button
                            type="button"
                            onClick={() => recycleWinnerPost(tp.postId)}
                            title={recycleEval ? `Age: ${recycleEval.ageDays}d (60d+ ideal)` : 'Clone as fresh draft'}
                            className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-1.5 font-bold text-slate-800 hover:bg-stone-50"
                          >
                            <Repeat2 className="h-3.5 w-3.5" /> Recycle Draft
                          </button>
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

      <div className="rounded-3xl border border-stone-200 bg-white p-6">
        <h2 className="text-base font-extrabold text-slate-900">Saved Monthly Report Snapshots</h2>
        {brandSnapshots.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            No monthly snapshots saved yet. Click &ldquo;Generate Monthly Snapshot&rdquo; above or wait for the automatic 1st-of-month schedule.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-slate-500">
                  <th className="py-2.5 pr-3 font-bold">Month</th>
                  <th className="py-2.5 pr-3 font-bold">Delivery</th>
                  <th className="py-2.5 pr-3 font-bold">Reach / Views</th>
                  <th className="py-2.5 pr-3 font-bold">Clicks & Leads</th>
                  <th className="py-2.5 pr-3 font-bold">Best Slot</th>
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
                    <td className="py-3 pr-3 font-semibold uppercase text-teal-700">
                      {snap.bestFormat ?? '—'} {snap.bestTimeSlot ? `@ ${snap.bestTimeSlot}` : ''}
                    </td>
                    <td className="py-3 font-semibold text-slate-600">{snap.emailStatus ?? 'snapshot_only'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {canManageConnections && (
        <form onSubmit={handleSaveEmailConfig} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-4 print:hidden">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <Mail className="h-5 w-5 text-indigo-700" /> Automated Monthly Client Email (1st of Month, 09:00 IST)
          </h2>
          <InteractiveGuideTip prompt="How does automated client emailing work?">
            Snapshots always save automatically on the 1st of every month. To send formatted emails to clients automatically, add recipient emails below and choose either <strong>Resend API</strong> or a <strong>Custom HTTPS Webhook</strong> (Make, Zapier, or Google Apps Script).
          </InteractiveGuideTip>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-xs font-bold text-slate-700 md:col-span-2">
              Client Report Recipients (comma-separated emails)
              <input
                type="text"
                placeholder="owner@brand.com, marketing@brand.com"
                value={recipientsInput}
                onChange={(e) => setRecipientsInput(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Email Delivery Channel (Optional)
              <select
                value={emailMode}
                onChange={(e) => setEmailMode(e.target.value as 'none' | 'resend' | 'webhook')}
                className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal text-slate-900"
              >
                <option value="none">Keep existing server config / Recipients only</option>
                <option value="resend">Resend API (https://api.resend.com/emails)</option>
                <option value="webhook">Custom HTTPS Webhook (Make / Zapier / Apps Script)</option>
              </select>
            </label>
            {emailMode === 'webhook' && (
              <label className="block text-xs font-bold text-slate-700">
                Webhook HTTPS URL
                <input
                  type="url"
                  placeholder="https://hook.eu2.make.com/..."
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                />
              </label>
            )}
            {emailMode === 'resend' && (
              <label className="block text-xs font-bold text-slate-700">
                From Email
                <input
                  type="text"
                  placeholder="Brand Studio <reports@yourdomain.com>"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                />
              </label>
            )}
            {emailMode !== 'none' && (
              <label className="block text-xs font-bold text-slate-700 md:col-span-2">
                {emailMode === 'resend' ? 'Resend API Key' : 'Optional Bearer Secret Header'}
                <input
                  type="password"
                  placeholder={emailMode === 'resend' ? 're_...' : 'Optional secret token'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                />
              </label>
            )}
          </div>
          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={busyAction !== null}
              className="rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Save Email Automation Settings
            </button>
          </div>
        </form>
      )}

      <div className="rounded-3xl border border-stone-200 bg-white p-6">
        <h2 className="text-base font-extrabold text-slate-900">Upcoming Season & Next Month Plan</h2>
        {brandFestivals.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No upcoming season events configured yet.</p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {brandFestivals.map((f) => (
              <li key={f.id}>
                <strong>{f.date}</strong> — <strong>{f.name}</strong> (+{f.extraSlots} extra festival slots)
                {f.notes ? `: ${f.notes}` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
