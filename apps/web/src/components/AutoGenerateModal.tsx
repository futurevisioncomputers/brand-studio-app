import { useState } from 'react';
import { toIstIsoString } from '@brand-studio/shared';
import { Cloud, Layers, Sparkles, Terminal, X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';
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
  const [engineMode, setEngineMode] = useState<'cloud' | 'cli_bridge' | 'plugin_pack'>(
    targetBrand?.googleWorkspace?.cloudAiConfigured || !cliBridgeOnline ? 'cloud' : 'cli_bridge',
  );
  const [stepMsg, setStepMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  if (!targetBrand) return null;

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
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
              Pulls Ready rows from Google Sheets &amp; clips from Drive, or runs CLI Bridge + Brand Studio Plugin + NERDIT hook/craft checks before Manager approval.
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
            Campaign Topic / Brief (or leave blank to read from Google Sheets Briefs &amp; Drive)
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
            <div className="grid gap-2 sm:grid-cols-3 text-xs">
              <button
                type="button"
                onClick={() => setEngineMode('cloud')}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left font-bold ${
                  engineMode === 'cloud'
                    ? 'border-teal-700 bg-teal-50 text-teal-900'
                    : 'border-stone-200 bg-white text-slate-700'
                }`}
              >
                <Cloud className="h-4 w-4 shrink-0" />
                <span>Cloud (Drive + Sheets + AI)</span>
              </button>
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
                <span>CLI Bridge + NERDIT Craft {cliBridgeOnline ? '' : '(Offline)'}</span>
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
                <span>Full Plugin Pack (Canva + Reels)</span>
              </button>
            </div>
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
              disabled={busy}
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
