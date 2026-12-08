import { useEffect, useMemo, useState } from 'react';
import {
  SOCIAL_LIMITS,
  SOCIAL_PLATFORMS,
  canPostFormatToPlatform,
  countHashtags,
  evaluateSocialPostRules,
  type SocialFormat,
  type SocialPlatform,
} from '@brand-studio/shared';
import { AlertCircle, AlertTriangle, BookOpen, Sparkles, Terminal } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function ComposerPage() {
  const { visibleBrands, activeBrand, posts, connections, cliBridgeOnline, createPost, setActiveTab } = useStudio();
  const targetBrand = activeBrand ?? visibleBrands[0];

  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<SocialFormat>('carousel');
  const [platforms, setPlatforms] = useState<SocialPlatform[]>(['instagram', 'facebook']);
  const [instagramCaption, setInstagramCaption] = useState('');
  const [facebookText, setFacebookText] = useState('');
  const [linkedinText, setLinkedinText] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [isFestivalSlot, setIsFestivalSlot] = useState(false);
  const [isAiGeneratedImage, setIsAiGeneratedImage] = useState(false);
  const [requiresManualPost, setRequiresManualPost] = useState(false);
  const [manualMusicCue, setManualMusicCue] = useState('');

  useEffect(() => {
    if (!targetBrand) return;
    if (format === 'reel' && targetBrand.creative.rulebook.reels.audioMode === 'manual_instagram_music') {
      setRequiresManualPost(true);
    }
  }, [format, targetBrand]);

  const brandConns = connections[targetBrand?.id ?? ''] ?? [];
  const brandPosts = useMemo(
    () => (targetBrand ? posts.filter((p) => p.brandId === targetBrand.id) : []),
    [posts, targetBrand],
  );

  const ruleEval = useMemo(() => {
    if (!targetBrand) return { hardErrors: ['No brand selected.'], softWarnings: [] };
    return evaluateSocialPostRules(
      {
        brandId: targetBrand.id,
        title,
        format,
        platforms,
        instagramCaption,
        facebookText,
        linkedinText,
        scheduledAt: scheduledAt || undefined,
        isFestivalSlot,
        isAiGeneratedImage,
        requiresManualPost,
        manualMusicCue,
      },
      targetBrand,
      brandPosts,
    );
  }, [
    targetBrand,
    brandPosts,
    title,
    format,
    platforms,
    instagramCaption,
    facebookText,
    linkedinText,
    scheduledAt,
    isFestivalSlot,
    isAiGeneratedImage,
    requiresManualPost,
    manualMusicCue,
  ]);

  if (!targetBrand) {
    return <p className="text-sm text-slate-600">Select or create a brand to propose a post.</p>;
  }

  function togglePlatform(p: SocialPlatform) {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  }

  function saveProposal(e: React.FormEvent) {
    e.preventDefault();
    if (ruleEval.hardErrors.length > 0) return;
    createPost({
      brandId: targetBrand.id,
      title: title.trim(),
      format,
      status: 'pending',
      platforms,
      requiresManualPost,
      manualMusicCue: manualMusicCue.trim() || undefined,
      isFestivalSlot,
      instagramCaption,
      facebookText,
      linkedinText,
      mediaUrls: [],
      isAiGeneratedImage,
      scheduledAt: scheduledAt || undefined,
    });
    setActiveTab('calendar');
  }

  const igFoldWarn = (instagramCaption.split('\n')[0]?.length ?? 0) > SOCIAL_LIMITS.instagramFold;
  const tagCount = countHashtags(instagramCaption);
  const maxTags = targetBrand.creative.rulebook.posts.maxHashtags;

  const activeFormatRules =
    format === 'reel'
      ? targetBrand.creative.rulebook.reels.rules
      : format === 'story'
        ? targetBrand.creative.rulebook.stories.rules
        : targetBrand.creative.rulebook.posts.rules;

  const sched = targetBrand.creative.rulebook.schedule;

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <form onSubmit={saveProposal} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">Propose Post — {targetBrand.name}</h1>
            <p className="text-xs text-slate-500">
              Brand Manager drafts go to <strong>Pending</strong> until a Manager approves.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
              cliBridgeOnline
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-stone-200 bg-stone-50 text-slate-500'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            {cliBridgeOnline ? 'CLI Bridge Connected' : 'CLI Bridge Offline'}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-700">
            Campaign / Post Title *
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Bridal Katan Silk Drop or Python Batch"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-bold text-slate-700">
            Format
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as SocialFormat)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="feed">Feed ({targetBrand.creative.rulebook.posts.aspectRatio})</option>
              <option value="carousel">Carousel ({targetBrand.creative.rulebook.posts.aspectRatio})</option>
              <option value="story">Story (9:16)</option>
              <option value="reel">Reel / Short (9:16)</option>
            </select>
          </label>
        </div>

        <div>
          <p className="text-xs font-bold text-slate-700">Target Platforms</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {SOCIAL_PLATFORMS.map((p) => {
              const conn = brandConns.find((c) => c.platform === p);
              const allowed = canPostFormatToPlatform(format, p, conn);
              const platformEnabled = targetBrand.creative.rulebook.platforms?.[p]?.enabled !== false;
              const checked = platforms.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  disabled={!allowed || !platformEnabled}
                  onClick={() => togglePlatform(p)}
                  title={!platformEnabled ? `${p} disabled in brand rulebook` : ''}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold capitalize transition ${
                    checked
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-stone-300 bg-white text-slate-700 disabled:opacity-40'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block text-xs font-bold text-slate-700">
          Instagram Caption ({instagramCaption.length}/{SOCIAL_LIMITS.instagramCaption} · Hashtags {tagCount}/{maxTags})
          {igFoldWarn && <span className="ml-2 text-amber-700">First line exceeds 125-char fold</span>}
          <textarea
            rows={4}
            value={instagramCaption}
            onChange={(e) => setInstagramCaption(e.target.value)}
            className="mt-1 w-full rounded-xl border border-stone-300 p-3 text-sm font-normal"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-700">
            Facebook Text
            <textarea
              rows={3}
              value={facebookText}
              onChange={(e) => setFacebookText(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-sm font-normal"
            />
          </label>
          <label className="text-xs font-bold text-slate-700">
            LinkedIn Text
            <textarea
              rows={3}
              value={linkedinText}
              onChange={(e) => setLinkedinText(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 p-2.5 text-sm font-normal"
            />
          </label>
        </div>

        <div className="grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
          <label className="flex items-center gap-2 font-bold text-slate-800">
            <input
              type="checkbox"
              checked={requiresManualPost}
              onChange={(e) => setRequiresManualPost(e.target.checked)}
            />
            Send to Poster Manual Queue after approval (for Instagram trending music / manual Story stickers)
          </label>
          {requiresManualPost && (
            <input
              placeholder="Music / Audio cue for Poster (e.g. Trending acoustic wedding song)"
              value={manualMusicCue}
              onChange={(e) => setManualMusicCue(e.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
            />
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-700">
            Proposed Date & Time (Exact slots: {sched.exactTimes.join(', ')})
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </label>
          <div className="mt-4 space-y-2 text-xs font-semibold text-slate-700">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={isFestivalSlot}
                onChange={(e) => setIsFestivalSlot(e.target.checked)}
              />
              Festival extra slot (+{sched.festivalExtraSlots} above max {sched.maxPostsPerDay}/day)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={isAiGeneratedImage}
                onChange={(e) => setIsAiGeneratedImage(e.target.checked)}
              />
              Media uses AI-generated product image
            </label>
          </div>
        </div>

        {ruleEval.hardErrors.length > 0 && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <p className="flex items-center gap-1.5 font-bold">
              <AlertCircle className="h-4 w-4" /> Hard Rule Violations (Must Fix)
            </p>
            <ul className="mt-1 list-disc pl-5">
              {ruleEval.hardErrors.map((prob) => (
                <li key={prob}>{prob}</li>
              ))}
            </ul>
          </div>
        )}

        {ruleEval.softWarnings.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-4 w-4" /> Soft Rule Advisories
            </p>
            <ul className="mt-1 list-disc pl-5">
              {ruleEval.softWarnings.map((warn) => (
                <li key={warn}>{warn}</li>
              ))}
            </ul>
          </div>
        )}

        <button
          type="submit"
          disabled={ruleEval.hardErrors.length > 0}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-40"
        >
          <Sparkles className="h-4 w-4" /> Submit Proposal for Manager Approval
        </button>
      </form>

      <div className="space-y-4 lg:col-span-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Live Brand Canvas Preview</p>
          <div
            className="mt-3 flex flex-col justify-between rounded-2xl border border-stone-200 p-5"
            style={{
              backgroundColor: targetBrand.creative.backgroundColor,
              minHeight: format === 'story' || format === 'reel' ? '320px' : '260px',
            }}
          >
            <div className="flex items-center justify-between">
              <span
                className="rounded-lg px-2.5 py-1 text-[11px] font-black text-white"
                style={{ backgroundColor: targetBrand.creative.primaryColor }}
              >
                {targetBrand.name}
              </span>
              <span
                className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase text-white"
                style={{ backgroundColor: targetBrand.creative.accentColor }}
              >
                {format}
              </span>
            </div>

            <div className="my-5">
              <h2
                className="text-lg font-black leading-snug"
                style={{ color: targetBrand.creative.primaryColor, fontFamily: targetBrand.creative.headingFont }}
              >
                {title || 'Headline Preview'}
              </h2>
              <p className="mt-2 whitespace-pre-line text-xs text-slate-700">
                {instagramCaption || 'Caption preview appears here.'}
              </p>
            </div>

            <div className="border-t border-stone-300/60 pt-3 text-[11px] font-bold" style={{ color: targetBrand.creative.primaryColor }}>
              {targetBrand.branches && <p className="text-[10px] tracking-wide">{targetBrand.branches}</p>}
              <p>{targetBrand.handle || targetBrand.cta}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs">
          <p className="flex items-center gap-1.5 font-extrabold uppercase tracking-wide text-slate-700">
            <BookOpen className="h-4 w-4 text-teal-700" /> {targetBrand.name} Rulebook ({format})
          </p>
          <p className="mt-2 text-slate-600">
            <strong>Exact Times ({sched.timezone}):</strong> {sched.exactTimes.join(', ') || 'Any'} ·{' '}
            <strong>Max/day:</strong> {sched.maxPostsPerDay} (+{sched.festivalExtraSlots} festival)
            {sched.closedDays.length > 0 && ` · Closed: ${sched.closedDays.join(', ')}`}
          </p>
          <ul className="mt-2 space-y-1.5 text-slate-700">
            {activeFormatRules.map((rule) => (
              <li key={rule.text} className="flex items-start gap-2">
                <span
                  className={`mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                    rule.severity === 'hard' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {rule.severity}
                </span>
                <span>{rule.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
