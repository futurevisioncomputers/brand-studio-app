import { useEffect, useMemo, useState } from 'react';
import {
  SOCIAL_LIMITS,
  SOCIAL_PLATFORMS,
  canPostFormatToPlatform,
  countHashtags,
  evaluateMediaPreflight,
  evaluateSocialPostRules,
  manualChecklistForPost,
  type MediaMeta,
  type SocialFormat,
  type SocialPlatform,
} from '@brand-studio/shared';
import { AlertCircle, AlertTriangle, BookOpen, FileCheck2, Sparkles, Terminal, Upload, Wand2 } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function ComposerPage() {
  const {
    visibleBrands,
    activeBrand,
    posts,
    connections,
    trackedLinks,
    cliBridgeOnline,
    cliBridgeUrl,
    cliBridgePreferredProvider,
    setCliBridgePreferredProvider,
    cliBridgeAvailableProviders,
    uploadMedia,
    createPost,
    setActiveTab,
  } = useStudio();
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
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [trackedLinkCode, setTrackedLinkCode] = useState('');
  const [mediaMeta, setMediaMeta] = useState<MediaMeta | undefined>(undefined);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [cliBusy, setCliBusy] = useState(false);
  const [cliStatusMsg, setCliStatusMsg] = useState('');

  useEffect(() => {
    if (!targetBrand) return;
    if (format === 'reel' && targetBrand.creative.rulebook.reels.audioMode === 'manual_instagram_music') {
      setRequiresManualPost(true);
    }
    setCheckedIds([]);
  }, [format, targetBrand]);

  const brandConns = connections[targetBrand?.id ?? ''] ?? [];
  const brandPosts = useMemo(
    () => (targetBrand ? posts.filter((p) => p.brandId === targetBrand.id) : []),
    [posts, targetBrand],
  );
  const brandLinks = useMemo(
    () => (targetBrand ? trackedLinks.filter((l) => l.brandId === targetBrand.id) : []),
    [trackedLinks, targetBrand],
  );

  const checklist = useMemo(
    () => (targetBrand ? manualChecklistForPost(targetBrand, format, platforms) : []),
    [targetBrand, format, platforms],
  );

  const mediaEval = useMemo(() => {
    if (!targetBrand || !mediaMeta) return { hardErrors: [], softWarnings: [] };
    return evaluateMediaPreflight(mediaMeta, format, targetBrand);
  }, [targetBrand, mediaMeta, format]);

  const ruleEval = useMemo(() => {
    if (!targetBrand) return { hardErrors: ['No brand selected.'], softWarnings: [] };
    const base = evaluateSocialPostRules(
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
        checkedChecklistIds: checkedIds,
      },
      targetBrand,
      brandPosts,
    );
    return {
      hardErrors: [...base.hardErrors, ...mediaEval.hardErrors],
      softWarnings: [...base.softWarnings, ...mediaEval.softWarnings],
    };
  }, [
    targetBrand,
    brandPosts,
    mediaEval,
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
    checkedIds,
  ]);

  if (!targetBrand) {
    return <p className="text-sm text-slate-600">Select or create a brand to propose a post.</p>;
  }

  function togglePlatform(p: SocialPlatform) {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  }

  function toggleChecklist(id: string) {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function handleMediaInspect(file?: File) {
    if (!file) {
      setMediaFile(null);
      return;
    }
    setMediaFile(file);
    setUploadError('');
    const url = URL.createObjectURL(file);
    if (file.type.startsWith('video/')) {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.onloadedmetadata = () => {
        setMediaMeta({
          kind: 'video',
          width: vid.videoWidth || 1080,
          height: vid.videoHeight || 1920,
          durationSec: Math.round(vid.duration || 0),
          hasAudio: true,
          filename: file.name,
        });
        URL.revokeObjectURL(url);
      };
      vid.src = url;
    } else {
      const img = new Image();
      img.onload = () => {
        setMediaMeta({
          kind: 'image',
          width: img.naturalWidth || 1080,
          height: img.naturalHeight || 1350,
          filename: file.name,
        });
        URL.revokeObjectURL(url);
      };
      img.src = url;
    }
  }

  async function runCliBridgeDraft() {
    if (!cliBridgeUrl || !cliBridgeOnline) return;
    setCliBusy(true);
    setCliStatusMsg('');
    try {
      const res = await fetch(`${cliBridgeUrl.replace(/\/$/, '')}/draft-post`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: cliBridgePreferredProvider === 'auto' ? undefined : cliBridgePreferredProvider,
          brandId: targetBrand.id,
          brandName: targetBrand.name,
          industry: targetBrand.industryLabel,
          interestSkill: targetBrand.creative.interestSkill,
          format,
          title,
          cta: targetBrand.cta,
          bannedPhrases: targetBrand.creative.bannedPhrases,
          maxHashtags: targetBrand.creative.rulebook.posts.maxHashtags,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        provider?: string;
        instagramCaption?: string;
        facebookText?: string;
        linkedinText?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCliStatusMsg(data.error || 'CLI bridge returned an error.');
      } else {
        if (data.instagramCaption) setInstagramCaption(data.instagramCaption);
        if (data.facebookText) setFacebookText(data.facebookText);
        if (data.linkedinText) setLinkedinText(data.linkedinText);
        setCliStatusMsg(`Draft generated via local ${data.provider || 'CLI'} bridge (zero API keys).`);
      }
    } catch (err) {
      setCliStatusMsg(err instanceof Error ? err.message : 'Failed to reach CLI bridge.');
    } finally {
      setCliBusy(false);
    }
  }

  async function saveProposal(e: React.FormEvent) {
    e.preventDefault();
    if (ruleEval.hardErrors.length > 0 || uploadingMedia) return;
    setUploadError('');
    let uploadedUrls: string[] = [];
    if (mediaFile) {
      setUploadingMedia(true);
      try {
        const uploadedUrl = await uploadMedia(targetBrand.id, mediaFile);
        uploadedUrls = [uploadedUrl];
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Media upload failed.');
        setUploadingMedia(false);
        return;
      }
      setUploadingMedia(false);
    }
    createPost({
      brandId: targetBrand.id,
      title: title.trim(),
      format,
      status: 'pending',
      platforms,
      requiresManualPost,
      manualMusicCue: manualMusicCue.trim() || undefined,
      isFestivalSlot,
      rulebookVersion: targetBrand.creative.rulebook.version,
      checkedChecklistIds: checkedIds,
      trackedLinkCode: trackedLinkCode || undefined,
      mediaMeta,
      instagramCaption,
      facebookText,
      linkedinText,
      mediaUrls: uploadedUrls,
      isAiGeneratedImage,
      scheduledAt: scheduledAt || undefined,
    });
    setActiveTab('calendar');
  }

  const igFoldWarn = (instagramCaption.split('\n')[0]?.length ?? 0) > SOCIAL_LIMITS.instagramFold;
  const tagCount = countHashtags(instagramCaption);
  const maxTags = targetBrand.creative.rulebook.posts.maxHashtags;
  const sched = targetBrand.creative.rulebook.schedule;
  const autoChecks = [
    ...(format === 'reel'
      ? targetBrand.creative.rulebook.reels.autoChecks
      : format === 'story'
        ? targetBrand.creative.rulebook.stories.autoChecks
        : targetBrand.creative.rulebook.posts.autoChecks),
    ...platforms.flatMap((p) => targetBrand.creative.rulebook.platforms?.[p]?.autoChecks ?? []),
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <form onSubmit={saveProposal} className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">Propose Post — {targetBrand.name}</h1>
            <p className="text-xs text-slate-500">
              Checked against Rulebook <strong>v{targetBrand.creative.rulebook.version}</strong> · Goes to <strong>Pending</strong> until Manager approves.
            </p>
          </div>
          {cliBridgeOnline ? (
            <div className="flex items-center gap-2">
              <select
                aria-label="Draft CLI Provider"
                value={cliBridgePreferredProvider}
                onChange={(e) => setCliBridgePreferredProvider(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
              >
                <option value="auto">Auto</option>
                {(cliBridgeAvailableProviders.length > 0
                  ? cliBridgeAvailableProviders
                  : ['codex', 'claude', 'gemini']
                ).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={cliBusy}
                onClick={runCliBridgeDraft}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" /> {cliBusy ? 'Generating…' : 'Draft via CLI Bridge'}
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-slate-500">
              <Terminal className="h-3.5 w-3.5" /> CLI Bridge Offline
            </span>
          )}
        </div>

        {cliStatusMsg && <p className="rounded-xl bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900">{cliStatusMsg}</p>}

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

        {/* Media Pre-Flight Check & Tracked Link */}
        <div className="grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3 sm:grid-cols-2 text-xs">
          <label className="font-bold text-slate-700">
            <span className="flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" /> Media File (Auto Pre-Flight Check)
            </span>
            <input
              type="file"
              accept="image/*,video/*"
              onChange={(e) => handleMediaInspect(e.target.files?.[0])}
              className="mt-1.5 block w-full text-xs text-slate-600"
            />
            {mediaMeta && (
              <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800">
                <FileCheck2 className="h-3.5 w-3.5" /> {mediaMeta.filename} ({mediaMeta.width}×{mediaMeta.height}
                {typeof mediaMeta.durationSec === 'number' ? `, ${mediaMeta.durationSec}s` : ''})
              </span>
            )}
          </label>

          <label className="font-bold text-slate-700">
            Attach Tracked Link / WhatsApp CTA
            <select
              value={trackedLinkCode}
              onChange={(e) => setTrackedLinkCode(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs font-semibold"
            >
              <option value="">None</option>
              {brandLinks.map((l) => (
                <option key={l.code} value={l.code}>
                  /l/{l.code} — {l.label} ({l.targetType})
                </option>
              ))}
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

        {checklist.length > 0 && (
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs space-y-2">
            <p className="font-extrabold text-slate-800">Manual Checklist Items (Before Approval)</p>
            {checklist.map((item) => (
              <label key={item.id} className="flex items-start gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={checkedIds.includes(item.id)}
                  onChange={() => toggleChecklist(item.id)}
                  className="mt-0.5"
                />
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                    item.severity === 'hard' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {item.severity}
                </span>
                <span>{item.text}</span>
              </label>
            ))}
          </div>
        )}

        <div className="grid gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
          <label className="flex items-center gap-2 font-bold text-slate-800">
            <input
              type="checkbox"
              checked={requiresManualPost}
              onChange={(e) => setRequiresManualPost(e.target.checked)}
            />
            Send to Poster Manual Queue after approval (Instagram trending music / manual Story stickers)
          </label>
          {requiresManualPost && (
            <input
              placeholder="Music / Audio cue for Poster"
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
              <input type="checkbox" checked={isFestivalSlot} onChange={(e) => setIsFestivalSlot(e.target.checked)} />
              Festival extra slot (+{sched.festivalExtraSlots} above max {sched.maxPostsPerDay}/day)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={isAiGeneratedImage} onChange={(e) => setIsAiGeneratedImage(e.target.checked)} />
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

        {uploadError && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {uploadError}
          </p>
        )}

        <button
          type="submit"
          disabled={ruleEval.hardErrors.length > 0 || uploadingMedia}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-40"
        >
          <Sparkles className="h-4 w-4" />
          {uploadingMedia ? 'Uploading Media to Cloud Storage…' : 'Submit Proposal for Manager Approval'}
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
              {trackedLinkCode && (
                <p className="mt-2 inline-block rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-teal-800">
                  Tracked CTA: /l/{trackedLinkCode}
                </p>
              )}
            </div>

            <div className="border-t border-stone-300/60 pt-3 text-[11px] font-bold" style={{ color: targetBrand.creative.primaryColor }}>
              {targetBrand.branches && <p className="text-[10px] tracking-wide">{targetBrand.branches}</p>}
              <p>{targetBrand.handle || targetBrand.cta}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 text-xs space-y-2">
          <p className="flex items-center gap-1.5 font-extrabold uppercase tracking-wide text-slate-700">
            <BookOpen className="h-4 w-4 text-teal-700" /> Rulebook v{targetBrand.creative.rulebook.version} ({format})
          </p>
          <p className="text-slate-600">
            <strong>Exact Times ({sched.timezone}):</strong> {sched.exactTimes.join(', ') || 'Any'} ·{' '}
            <strong>Max/day:</strong> {sched.maxPostsPerDay} (+{sched.festivalExtraSlots} festival) ·{' '}
            <strong>Min gap:</strong> {sched.minGapHours}h
            {sched.closedDays.length > 0 && ` · Closed: ${sched.closedDays.join(', ')}`}
          </p>
          {autoChecks.length > 0 && (
            <div>
              <p className="font-bold text-slate-800">Automatic Checks</p>
              <ul className="mt-1 space-y-1 text-slate-700">
                {autoChecks.map((rule) => (
                  <li key={rule.id} className="flex items-start gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${rule.severity === 'hard' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                      {rule.severity}
                    </span>
                    <span>{rule.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
