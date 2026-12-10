import { useState } from 'react';
import { Cloud, Sparkles, Terminal, X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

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
  const [includeArticle, setIncludeArticle] = useState(defaultIncludeArticle);
  const [engineMode, setEngineMode] = useState<'cloud' | 'cli_bridge'>(
    targetBrand?.googleWorkspace?.cloudAiConfigured || !cliBridgeOnline ? 'cloud' : 'cli_bridge',
  );
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  if (!targetBrand) return null;

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrMsg('');
    try {
      const res = await autoGenerateCampaign(targetBrand.id, {
        topicPrompt,
        postCount,
        includeArticle,
        mode: engineMode,
      });
      showToast({
        message: `Generated ${res.postsCount} pending post(s) and ${res.articlesCount} article(s) via ${res.engine}.`,
      });
      setActiveTab(res.postsCount > 0 ? 'calendar' : 'articles');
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
        className="w-full max-w-lg rounded-3xl border border-stone-200 bg-white p-6 shadow-2xl space-y-5 text-sm"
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
              Pulls Ready rows from Google Sheets &amp; clips from Drive (if connected), applies Rulebook checks, and queues for Manager approval.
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

          <div className="space-y-2">
            <p className="text-xs font-bold text-slate-700">Generation Engine</p>
            <div className="grid gap-2 sm:grid-cols-2 text-xs">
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
                <span>Local CLI Bridge {cliBridgeOnline ? '(Online)' : '(Offline)'}</span>
              </button>
            </div>
          </div>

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
