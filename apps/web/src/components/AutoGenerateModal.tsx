import { useEffect, useRef, useState } from 'react';
import { toIstIsoString } from '@brand-studio/shared';
import { Layers, RefreshCw, Sparkles, Terminal, X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';
import { pcRoute } from '../services/pcJobs';
import { ScheduleDateTimePicker, istDateKeyOffset } from './ui/DateTimeControls';

export default function AutoGenerateModal({
  onClose,
  defaultIncludeArticle = true,
}: {
  onClose: () => void;
  defaultIncludeArticle?: boolean;
}) {
  const {
    visibleBrands,
    activeBrand,
    cliBridgeOnline,
    pcOnline,
    queuePcJob,
    checkCliBridge,
    reportBridgeOffline,
    autoGenerateCampaign,
    showToast,
    setActiveTab,
  } = useStudio();

  const targetBrand = activeBrand ?? visibleBrands[0];
  const [topicPrompt, setTopicPrompt] = useState('');
  const [postCount, setPostCount] = useState(3);
  const [startAt, setStartAt] = useState(
    () => `${istDateKeyOffset(1)}T${targetBrand?.creative.rulebook.schedule.exactTimes[0] || '19:00'}`,
  );
  const [includeArticle, setIncludeArticle] = useState(defaultIncludeArticle);
  const [referencePhotosDir, setReferencePhotosDir] = useState('');
  // Fix 53: no Cloud engine. Articles and posts are written only by the CLI Bridge or the plugin pack.
  const [engineMode, setEngineMode] = useState<'cli_bridge' | 'plugin_pack'>('cli_bridge');
  const [stepMsg, setStepMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const alertedRef = useRef(false);
  // Fix 53 part 6: offline only when the PC's own signal is stale; a phone with the PC on queues a job instead.
  const route = pcRoute(cliBridgeOnline, pcOnline);

  // Someone tried to write while the bridge is offline: the owner gets one mail per brand per day.
  useEffect(() => {
    if (!route.mailOwner || !targetBrand || alertedRef.current) return;
    alertedRef.current = true;
    void reportBridgeOffline(targetBrand.id, 'auto-generate posts and an article').catch(() => undefined);
  }, [route.mailOwner, targetBrand, reportBridgeOffline]);

  if (!targetBrand) return null;

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    if (route.route === 'offline') return;
    if (route.route === 'queue') {
      // Away from the PC: the PC writes today's article from the queue. Posts are made from Brand Studio on the PC.
      setBusy(true);
      setErrMsg('');
      try {
        const res = await queuePcJob(targetBrand.id, 'write_article', { title: topicPrompt.trim() });
        showToast({ message: `${res.message} (today's article; posts are made from Brand Studio on the PC).` });
        onClose();
      } catch (err) {
        setErrMsg(err instanceof Error ? err.message : 'Could not queue the job.');
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    setErrMsg('');
    setStepMsg('');
    try {
      const res = await autoGenerateCampaign(targetBrand.id, {
        topicPrompt,
        postCount,
        startAt: toIstIsoString(startAt),
        includeArticle,
        mode: engineMode,
        referencePhotosDir,
        onProgress: (msg) => setStepMsg(msg),
      });
      const reqCount = res.designRequestsCount ?? 0;
      showToast({
        message:
          reqCount > 0
            ? `Queued ${reqCount} Path A Canva design request(s) + ${res.articlesCount} article(s) (${res.engine}).`
            : `Generated ${res.postsCount} pending post(s) and ${res.articlesCount} article(s) via ${res.engine}.`,
      });
      setActiveTab(res.postsCount > 0 || reqCount > 0 ? 'calendar' : 'articles');
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Auto-generation failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Auto-Generate Posts & Article"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl space-y-5 text-sm"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-teal-800">
              <Sparkles className="h-4 w-4" /> 1-Click Automation
            </p>
            <h2 className="text-lg font-extrabold text-slate-900">
              Auto-Generate Posts &amp; Article — {targetBrand.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Written on the owner's PC by the CLI Bridge (or the plugin pack), with NERDIT hook and craft checks, then sent for Manager approval.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close auto-generator"
            className="rounded-xl border border-stone-200 p-1.5 text-slate-500 hover:bg-stone-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleRun} className="space-y-4">
          <label className="block text-xs font-bold text-slate-700">
            Campaign Topic / Brief
            <input
              value={topicPrompt}
              onChange={(e) => setTopicPrompt(e.target.value)}
              placeholder={`e.g. Festive Kurtis Edit or ${targetBrand.name} Admission Highlights`}
              className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-bold text-slate-700">
              Social Posts &amp; Reels Count
              <input
                type="number"
                min={1}
                max={10}
                value={postCount}
                onChange={(e) => setPostCount(Number(e.target.value))}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
              />
            </label>
            <label className="flex items-center gap-2.5 self-end rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs font-bold text-slate-800">
              <input
                type="checkbox"
                checked={includeArticle}
                onChange={(e) => setIncludeArticle(e.target.checked)}
              />
              Also generate SEO Article
            </label>
          </div>

          <div className="space-y-1.5 rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
            <p className="text-xs font-bold text-slate-700">Start Date &amp; Time (IST)</p>
            <ScheduleDateTimePicker
              value={startAt}
              onChange={setStartAt}
              bestTimes={targetBrand.creative.rulebook.schedule.exactTimes}
              accessibleLabel="Auto-generate start date and time"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-700">Generation Engine</p>
            <div className="grid gap-2 sm:grid-cols-2 text-xs">
              <button
                type="button"
                disabled={!cliBridgeOnline}
                onClick={() => setEngineMode('cli_bridge')}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left font-bold disabled:opacity-40 ${
                  engineMode === 'cli_bridge'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-stone-200 bg-white text-slate-700'
                }`}
              >
                <Terminal className="h-4 w-4 shrink-0" />
                <span>Local CLI Bridge {cliBridgeOnline ? '' : '(Offline)'}</span>
              </button>
              <button
                type="button"
                disabled={!cliBridgeOnline}
                onClick={() => setEngineMode('plugin_pack')}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left font-bold disabled:opacity-40 ${
                  engineMode === 'plugin_pack'
                    ? 'border-indigo-700 bg-indigo-50 text-indigo-950'
                    : 'border-stone-200 bg-white text-slate-700'
                }`}
              >
                <Layers className="h-4 w-4 shrink-0" />
                <span>Plugin pack (Canva + Reels)</span>
              </button>
            </div>
            {route.route === 'queue' && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-semibold text-sky-900">
                Your PC is on. Run queues today's article for it: it starts within a minute.
              </div>
            )}
            {route.route === 'offline' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                <span>
                  The CLI Bridge is offline. It starts by itself when the owner's PC is logged in; ask the owner to turn the PC on.
                </span>
                <button
                  type="button"
                  disabled={checking}
                  onClick={async () => {
                    setChecking(true);
                    try {
                      await checkCliBridge();
                    } finally {
                      setChecking(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {checking ? 'Checking…' : 'Check again'}
                </button>
              </div>
            )}
          </div>

          {engineMode === 'plugin_pack' && (
            <label className="block text-xs font-bold text-slate-700">
              Reference Photos Folder on PC (optional, for real product photography)
              <input
                value={referencePhotosDir}
                onChange={(e) => setReferencePhotosDir(e.target.value)}
                placeholder="C:\\Users\\siddh\\Downloads\\shaurya_creation"
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-normal"
              />
            </label>
          )}

          {stepMsg && (
            <p className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-semibold text-teal-900">
              {stepMsg}
            </p>
          )}

          {errMsg && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              {errMsg}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || route.route === 'offline'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {busy ? 'Generating & Syncing…' : 'Generate & Queue for Approval'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
