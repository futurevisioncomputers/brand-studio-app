import { useEffect, useMemo, useRef, useState } from 'react';
import {
  SOCIAL_LIMITS,
  SOCIAL_PLATFORMS,
  canPostFormatToPlatform,
  countHashtags,
  evaluateMediaPreflight,
  evaluateSocialPostRules,
  manualChecklistForPost,
  shouldRouteToManualQueue,
  toIstDatetimeLocalValue,
  toIstIsoString,
  type MediaMeta,
  type SocialFormat,
  type SocialPlatform,
} from '@brand-studio/shared';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  FileCheck2,
  Film,
  Image as ImageIcon,
  Layers,
  PackagePlus,
  Smartphone,
  Sparkles,
  Terminal,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import PluginPackImporterModal from '../components/PluginPackImporterModal';
import { SocialPlatformIcon } from '../components/SocialPlatformBadge';
import { MANUAL_REEL_AUDIO_PRESETS, SocialFeedMockup } from '../components/SocialPostPreview';
import {
  InteractiveOptionCards,
  InteractiveToggleCard,
  StudioPageHeader,
  WorkflowRoutePreview,
  type OptionCardSpec,
} from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';
import { inspectMediaFile } from '../utils/mediaInspect';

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
    editingPostId,
    clearEditingPost,
    createPost,
    updatePost,
    setActiveTab,
  } = useStudio();
  const targetBrand = activeBrand ?? visibleBrands[0];
  const editingPost = useMemo(
    () => (editingPostId ? posts.find((p) => p.id === editingPostId) : undefined),
    [editingPostId, posts],
  );
  const prevEditingIdRef = useRef<string | null>(null);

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
  const [existingMediaUrls, setExistingMediaUrls] = useState<string[]>([]);
  const [mediaPreviewUrl, setMediaPreviewUrl] = useState<string>('');
  const [uploadingMedia, setUploadingMedia] = useState(false);

  useEffect(() => {
    if (!mediaFile) {
      setMediaPreviewUrl('');
      return;
    }
    const objUrl = URL.createObjectURL(mediaFile);
    setMediaPreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [mediaFile]);

  const [uploadError, setUploadError] = useState('');
  const [cliBusy, setCliBusy] = useState(false);
  const [cliStatusMsg, setCliStatusMsg] = useState('');
  const [showPackImporter, setShowPackImporter] = useState(false);

  function resetDraftFields() {
    setTitle('');
    setFormat('carousel');
    setPlatforms(['instagram', 'facebook']);
    setInstagramCaption('');
    setFacebookText('');
    setLinkedinText('');
    setScheduledAt('');
    setIsFestivalSlot(false);
    setIsAiGeneratedImage(false);
    setRequiresManualPost(false);
    setManualMusicCue('');
    setCheckedIds([]);
    setTrackedLinkCode('');
    setMediaMeta(undefined);
    setMediaFile(null);
    setExistingMediaUrls([]);
    setUploadError('');
  }

  useEffect(() => {
    if (editingPost) {
      prevEditingIdRef.current = editingPost.id;
      setTitle(editingPost.title);
      setFormat(editingPost.format);
      setPlatforms(editingPost.platforms);
      setInstagramCaption(editingPost.instagramCaption ?? '');
      setFacebookText(editingPost.facebookText ?? '');
      setLinkedinText(editingPost.linkedinText ?? '');
      setScheduledAt(toIstDatetimeLocalValue(editingPost.scheduledAt));
      setIsFestivalSlot(Boolean(editingPost.isFestivalSlot));
      setIsAiGeneratedImage(Boolean(editingPost.isAiGeneratedImage));
      const postBrand = visibleBrands.find((b) => b.id === editingPost.brandId) ?? targetBrand;
      const shouldDefaultManual =
        Boolean(editingPost.requiresManualPost) ||
        (editingPost.format === 'reel' && postBrand?.creative.rulebook.reels.audioMode === 'manual_instagram_music');
      setRequiresManualPost(shouldDefaultManual);
      setManualMusicCue(
        editingPost.manualMusicCue?.trim() ||
          (editingPost.format === 'reel' && shouldDefaultManual ? MANUAL_REEL_AUDIO_PRESETS[0] : ''),
      );
      setCheckedIds(editingPost.checkedChecklistIds ?? []);
      setTrackedLinkCode(editingPost.trackedLinkCode ?? '');
      setMediaMeta(editingPost.mediaMeta);
      setMediaFile(null);
      setExistingMediaUrls(editingPost.mediaUrls ?? []);
      setUploadError('');
      return;
    }
    if (prevEditingIdRef.current !== null) {
      prevEditingIdRef.current = null;
      resetDraftFields();
    }
  }, [editingPost?.id, editingPost?.updatedAt]);

  useEffect(() => {
    if (!targetBrand) return;
    if (editingPost && editingPost.brandId === targetBrand.id) return;
    if (format === 'reel' && targetBrand.creative.rulebook.reels.audioMode === 'manual_instagram_music') {
      setRequiresManualPost(true);
      setManualMusicCue((prev) => (prev.trim() ? prev : MANUAL_REEL_AUDIO_PRESETS[0]));
    }
    setCheckedIds([]);
  }, [targetBrand?.id]);

  function handleFormatChange(nextFormat: SocialFormat) {
    setFormat(nextFormat);
    setCheckedIds([]);
    if (nextFormat === 'reel' && targetBrand?.creative.rulebook.reels.audioMode === 'manual_instagram_music') {
      setRequiresManualPost(true);
      setManualMusicCue((prev) => (prev.trim() ? prev : MANUAL_REEL_AUDIO_PRESETS[0]));
    }
  }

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
        id: editingPost?.id,
        brandId: targetBrand.id,
        title,
        format,
        platforms,
        instagramCaption,
        facebookText,
        linkedinText,
        scheduledAt: toIstIsoString(scheduledAt),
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
    editingPost?.id,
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
    return (
      <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-12 text-center text-sm text-slate-600">
        Select or create a brand to propose a post.
      </div>
    );
  }

  function togglePlatform(p: SocialPlatform) {
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  }

  function toggleChecklist(id: string) {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleMediaInspect(file?: File) {
    if (!file) {
      setMediaFile(null);
      return;
    }
    setMediaFile(file);
    setUploadError('');
    const meta = await inspectMediaFile(file);
    setMediaMeta(meta);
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
    let uploadedUrls: string[] = existingMediaUrls;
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
    const nextScheduledAt = toIstIsoString(scheduledAt);
    if (editingPost) {
      const needsManual = shouldRouteToManualQueue({ format, requiresManualPost }, targetBrand);
      const nextStatus =
        editingPost.status === 'scheduled' || editingPost.status === 'manual_queue'
          ? needsManual
            ? 'manual_queue'
            : 'scheduled'
          : editingPost.status;
      updatePost(editingPost.id, {
        title: title.trim(),
        format,
        status: nextStatus,
        ...(editingPost.status === 'scheduled' || editingPost.status === 'manual_queue'
          ? { scheduledPlatforms: platforms }
          : {}),
        platforms,
        requiresManualPost,
        manualMusicCue: manualMusicCue.trim(),
        isFestivalSlot,
        rulebookVersion: targetBrand.creative.rulebook.version,
        checkedChecklistIds: checkedIds,
        trackedLinkCode: trackedLinkCode || '',
        mediaMeta,
        instagramCaption,
        facebookText,
        linkedinText,
        mediaUrls: uploadedUrls,
        isAiGeneratedImage,
        ...(nextScheduledAt ? { scheduledAt: nextScheduledAt } : {}),
      });
      clearEditingPost();
      setActiveTab('calendar');
      return;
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
      scheduledAt: nextScheduledAt,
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

  const willRouteManual = shouldRouteToManualQueue({ format, requiresManualPost }, targetBrand);

  const formatOptions: OptionCardSpec<SocialFormat>[] = [
    {
      value: 'feed',
      title: 'Feed Post',
      shortDesc: `Single static banner (${targetBrand.creative.rulebook.posts.aspectRatio}).`,
      whenToChoose: 'Great for quick announcements, offers, and LinkedIn single-image updates.',
      outcomeBadge: 'IG · FB · LI · PIN · GBP',
      outcomeTone: 'teal',
      icon: <ImageIcon className="h-4 w-4" />,
    },
    {
      value: 'carousel',
      title: 'Carousel Deck',
      shortDesc: `Multi-slide story or catalog (${targetBrand.creative.rulebook.posts.aspectRatio}).`,
      whenToChoose: 'Best for step-by-step guides, course breakdowns, and saree lookbooks.',
      outcomeBadge: 'High Saves · IG · FB · LI',
      outcomeTone: 'emerald',
      icon: <Layers className="h-4 w-4" />,
    },
    {
      value: 'story',
      title: 'Story (9:16)',
      shortDesc: 'Vertical 24-hour update with interactive sticker safe zones.',
      whenToChoose: 'Best for behind-the-scenes, flash offers, and quick polls.',
      outcomeBadge: 'IG & FB Only (9:16)',
      outcomeTone: 'amber',
      avoidNote: 'You want permanent LinkedIn or YouTube reach.',
      icon: <Smartphone className="h-4 w-4" />,
    },
    {
      value: 'reel',
      title: 'Reel / Short (9:16)',
      shortDesc: 'Short vertical video up to ' + targetBrand.creative.rulebook.reels.maxSeconds + 's.',
      whenToChoose: 'Highest organic discovery reach across Instagram Reels, YouTube Shorts, and Facebook.',
      outcomeBadge:
        targetBrand.creative.rulebook.reels.audioMode === 'manual_instagram_music'
          ? 'Routes to Poster Queue'
          : 'Auto-Publishes Video',
      outcomeTone: 'indigo',
      icon: <Film className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-8">
      <StudioPageHeader
        title={editingPost ? `Edit Post — ${targetBrand.name}` : `Propose Post — ${targetBrand.name}`}
        subtitle={
          editingPost
            ? 'Refine copy, media, tracked CTA, or schedule and save directly back to Calendar & Queue.'
            : `Checked live against Rulebook v${targetBrand.creative.rulebook.version}. Proposals stay safe in Pending until a Manager approves.`
        }
        brandColor={targetBrand.creative.primaryColor}
        actions={
          <>
            {editingPost && (
              <button
                type="button"
                onClick={() => {
                  clearEditingPost();
                  setActiveTab('calendar');
                }}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-stone-50"
              >
                <X className="h-4 w-4" /> Cancel Edit
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowPackImporter(true)}
              className="inline-flex items-center gap-2 rounded-2xl border border-teal-700 bg-teal-50 px-4 py-2.5 text-xs font-bold text-teal-900 hover:bg-teal-100"
            >
              <PackagePlus className="h-4 w-4" /> Import Plugin Pack
            </button>
            {cliBridgeOnline ? (
              <div className="flex items-center gap-2">
                <select
                  aria-label="Draft CLI Provider"
                  value={cliBridgePreferredProvider}
                  onChange={(e) => setCliBridgePreferredProvider(e.target.value)}
                  className="rounded-2xl border border-stone-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800"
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
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Wand2 className="h-4 w-4" /> {cliBusy ? 'Generating…' : 'Draft via CLI Bridge'}
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-500">
                <Terminal className="h-4 w-4" /> CLI Bridge Offline
              </span>
            )}
          </>
        }
      />

      {cliStatusMsg && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50 px-5 py-3.5 text-sm font-semibold text-teal-900">
          {cliStatusMsg}
        </div>
      )}

      <div className="grid gap-8 xl:grid-cols-12">
        <form onSubmit={saveProposal} className="space-y-8 xl:col-span-7">
          {/* STAGE 1: FORMAT & PLATFORMS */}
          <section className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-teal-700">Step 1 of 3</span>
                <h2 className="text-lg font-extrabold text-slate-900">Title, Format & Platforms</h2>
              </div>
              <label className="sr-only">
                Format
                <select
                  aria-label="Format"
                  value={format}
                  onChange={(e) => handleFormatChange(e.target.value as SocialFormat)}
                >
                  <option value="feed">Feed</option>
                  <option value="carousel">Carousel</option>
                  <option value="story">Story</option>
                  <option value="reel">Reel</option>
                </select>
              </label>
            </div>

            <label className="block text-xs font-bold text-slate-700">
              Campaign / Post Title *
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Bridal Katan Silk Drop or Python Batch"
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-slate-900"
              />
            </label>

            <InteractiveOptionCards
              label="Choose Content Format"
              helperText="Click or hover a format to see where it can publish and how it routes after approval."
              value={format}
              onChange={handleFormatChange}
              options={formatOptions}
              columns={2}
            />

            <div className="space-y-2.5">
              <p className="text-sm font-bold text-slate-900">Target Platforms</p>
              <p className="text-xs text-slate-500">
                Incompatible platforms (like LinkedIn for 24h Stories) are automatically disabled so you cannot schedule invalid combinations.
              </p>
              <div className="flex flex-wrap gap-2.5">
                {SOCIAL_PLATFORMS.map((p) => {
                  const conn = brandConns.find((c) => c.platform === p);
                  const allowed = canPostFormatToPlatform(format, p, conn);
                  const platformEnabled = targetBrand.creative.rulebook.platforms?.[p]?.enabled !== false;
                  const checked = platforms.includes(p);
                  const disabled = !allowed || !platformEnabled;
                  return (
                    <button
                      key={p}
                      type="button"
                      disabled={disabled}
                      onClick={() => togglePlatform(p)}
                      title={
                        !platformEnabled
                          ? `${p} is disabled in this brand's Rulebook`
                          : !allowed
                            ? `${p} does not support ${format} format`
                            : `Toggle ${p}`
                      }
                      className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-bold capitalize transition ${
                        checked
                          ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                          : 'border-stone-300 bg-white text-slate-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40'
                      }`}
                    >
                      <SocialPlatformIcon platform={p} className="h-4 w-4" />
                      <span>{p === 'google_business' ? 'Google Business Profile' : p}</span>
                      {conn?.connected && conn.accountLabel && (
                        <span className="max-w-[120px] truncate text-[11px] font-normal opacity-75">
                          ({conn.accountLabel})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* STAGE 2: MEDIA, CTA & COPY */}
          <section className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-6">
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-teal-700">Step 2 of 3</span>
              <h2 className="text-lg font-extrabold text-slate-900">Media Asset, Tracked CTA & Captions</h2>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <label className="flex flex-col justify-between rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 p-4 text-xs font-bold text-slate-700 hover:border-teal-600">
                <div>
                  <span className="flex items-center gap-2 text-sm text-slate-900">
                    <Upload className="h-4 w-4 text-teal-700" /> Media File (Auto Pre-Flight Check)
                  </span>
                  <span className="mt-1 block font-normal text-slate-500">
                    Checks resolution, aspect ratio, and Reel length automatically.
                  </span>
                </div>
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={(e) => handleMediaInspect(e.target.files?.[0])}
                  className="mt-3 block w-full text-xs text-slate-600"
                />
                {mediaMeta && (
                  <span className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-900">
                    <FileCheck2 className="h-4 w-4" /> {mediaMeta.filename} ({mediaMeta.width}×{mediaMeta.height}
                    {typeof mediaMeta.durationSec === 'number' ? `, ${mediaMeta.durationSec}s` : ''})
                  </span>
                )}
                {!mediaFile && existingMediaUrls.length > 0 && (
                  <span className="mt-2 block text-xs font-semibold text-slate-600">
                    {existingMediaUrls.length} existing media asset(s) attached — upload a file only to replace.
                  </span>
                )}
              </label>

              <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  Attach Tracked Link / WhatsApp CTA
                  <select
                    value={trackedLinkCode}
                    onChange={(e) => setTrackedLinkCode(e.target.value)}
                    className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-900"
                  >
                    <option value="">None (No tracked link)</option>
                    {brandLinks.map((l) => (
                      <option key={l.code} value={l.code}>
                        /l/{l.code} — {l.label} ({l.targetType})
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Tracks clicks per post in ROI Reports and forwards visitors to WhatsApp or your product page.
                </p>
              </div>
            </div>

            <label className="block text-xs font-bold text-slate-700">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Instagram Caption ({instagramCaption.length}/{SOCIAL_LIMITS.instagramCaption} · Hashtags {tagCount}/{maxTags})
                </span>
                {igFoldWarn && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900">
                    First line exceeds 125-char fold — hook may get cut off
                  </span>
                )}
              </span>
              <textarea
                rows={4}
                value={instagramCaption}
                onChange={(e) => setInstagramCaption(e.target.value)}
                placeholder="Start with a crisp hook under 125 characters..."
                className="mt-2 w-full rounded-2xl border border-stone-300 p-3.5 text-sm font-normal leading-relaxed"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">
                Facebook Text (optional override)
                <textarea
                  rows={3}
                  value={facebookText}
                  onChange={(e) => setFacebookText(e.target.value)}
                  placeholder="Leave blank to reuse Instagram caption..."
                  className="mt-1.5 w-full rounded-2xl border border-stone-300 p-3 text-sm font-normal"
                />
              </label>
              <label className="text-xs font-bold text-slate-700">
                LinkedIn Text (optional professional tone)
                <textarea
                  rows={3}
                  value={linkedinText}
                  onChange={(e) => setLinkedinText(e.target.value)}
                  placeholder="Professional angle for LinkedIn audience..."
                  className="mt-1.5 w-full rounded-2xl border border-stone-300 p-3 text-sm font-normal"
                />
              </label>
            </div>
          </section>

          {/* STAGE 3: CHECKLIST, DELIVERY & SCHEDULE */}
          <section className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-6">
            <div>
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-teal-700">Step 3 of 3</span>
              <h2 className="text-lg font-extrabold text-slate-900">Checks, Delivery Route & Schedule</h2>
            </div>

            {checklist.length > 0 && (
              <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-3">
                <p className="text-sm font-extrabold text-slate-900">Pre-Submit Quality Checklist</p>
                <div className="space-y-2">
                  {checklist.map((item) => (
                    <label
                      key={item.id}
                      className="flex cursor-pointer items-start gap-3 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-800 hover:border-teal-400"
                    >
                      <input
                        type="checkbox"
                        checked={checkedIds.includes(item.id)}
                        onChange={() => toggleChecklist(item.id)}
                        className="mt-0.5 h-4 w-4 accent-teal-700"
                      />
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase shrink-0 ${
                          item.severity === 'hard' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {item.severity}
                      </span>
                      <span className="leading-snug">{item.text}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <InteractiveToggleCard
              title="Send to Poster Manual Queue after approval"
              description="Use this whenever a human must upload in the Instagram app (e.g. to attach trending in-app Reels music or Story stickers)."
              checked={requiresManualPost}
              tone="indigo"
              onChange={(checked) => {
                setRequiresManualPost(checked);
                if (checked && format === 'reel' && !manualMusicCue.trim()) {
                  setManualMusicCue(MANUAL_REEL_AUDIO_PRESETS[0]);
                }
              }}
              onSummary="After Manager approval, moves to Poster Manual Queue with download & caption copy buttons."
              offSummary="After Manager approval, auto-publishes via connected APIs at the scheduled time."
            />

            {requiresManualPost && (
              <div className="studio-animate-in rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-3">
                <p className="text-xs font-extrabold text-indigo-950">Music / Audio Cue for Poster</p>
                <input
                  placeholder="Music / Audio cue for Poster"
                  value={manualMusicCue}
                  onChange={(e) => setManualMusicCue(e.target.value)}
                  className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  {MANUAL_REEL_AUDIO_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setManualMusicCue(preset)}
                      className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100"
                    >
                      + {preset.split('(')[0].trim()}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">
                  Proposed Date & Time (IST)
                  <input
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
                  />
                </label>
                {sched.exactTimes.length > 0 && (
                  <p className="flex items-center gap-1.5 text-xs text-slate-500">
                    <CalendarClock className="h-3.5 w-3.5 text-teal-700" />
                    Brand preferred times: <strong className="text-slate-700">{sched.exactTimes.join(', ')}</strong>
                  </p>
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={isFestivalSlot}
                    onChange={(e) => setIsFestivalSlot(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <span>
                    <strong className="block text-slate-900">Festival Extra Slot</strong>
                    Allows +{sched.festivalExtraSlots} post(s) above normal {sched.maxPostsPerDay}/day limit.
                  </span>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={isAiGeneratedImage}
                    onChange={(e) => setIsAiGeneratedImage(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <span>
                    <strong className="block text-slate-900">Uses AI-generated product image</strong>
                    Checked against brand Real-Photo-Only guardrail.
                  </span>
                </label>
              </div>
            </div>

            <WorkflowRoutePreview
              steps={[
                { label: 'Submit Draft', detail: 'Enters queue as Pending for review', status: 'done' },
                { label: 'Manager Review', detail: 'Approver verifies brand fit & caption', status: 'active' },
                willRouteManual
                  ? {
                      label: 'Poster Manual Queue',
                      detail: 'Human Poster downloads media, adds IG music/stickers & publishes',
                      status: 'manual',
                    }
                  : {
                      label: 'Auto-Schedule',
                      detail: 'Publishes automatically at chosen IST slot',
                      status: 'auto',
                    },
              ]}
            />

            {ruleEval.hardErrors.length > 0 && (
              <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
                <p className="flex items-center gap-2 text-sm font-extrabold">
                  <AlertCircle className="h-4 w-4" /> Hard Rule Violations (Fix Before Submitting)
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {ruleEval.hardErrors.map((prob) => (
                    <li key={prob}>{prob}</li>
                  ))}
                </ul>
              </div>
            )}

            {ruleEval.softWarnings.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <p className="flex items-center gap-2 text-sm font-extrabold">
                  <AlertTriangle className="h-4 w-4" /> Soft Rule Advisories
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {ruleEval.softWarnings.map((warn) => (
                    <li key={warn}>{warn}</li>
                  ))}
                </ul>
              </div>
            )}

            {uploadError && (
              <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
                {uploadError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                {ruleEval.hardErrors.length === 0 ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" /> All hard rules passed — ready to submit
                  </>
                ) : (
                  <>Resolve {ruleEval.hardErrors.length} blocking rule(s) above to enable submit</>
                )}
              </span>

              <button
                type="submit"
                disabled={ruleEval.hardErrors.length > 0 || uploadingMedia}
                className="inline-flex items-center gap-2 rounded-2xl bg-teal-700 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-40"
              >
                <Sparkles className="h-4 w-4" />
                {uploadingMedia
                  ? 'Uploading Media to Cloud Storage…'
                  : editingPost
                    ? 'Save Changes & Return to Queue'
                    : 'Submit Proposal for Manager Approval'}
              </button>
            </div>
          </section>
        </form>

        {/* STICKY LIVE PREVIEW & RULEBOOK */}
        <div className="space-y-6 xl:col-span-5">
          <div className="sticky top-24 space-y-6">
            <div className="rounded-3xl border border-stone-200 bg-white p-6">
              <p className="mb-4 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Live Social Post Preview (Before Posting)
              </p>
              <SocialFeedMockup
                post={{
                  title,
                  format,
                  platforms,
                  instagramCaption,
                  facebookText,
                  linkedinText,
                  mediaUrls: mediaPreviewUrl ? [mediaPreviewUrl] : existingMediaUrls,
                  mediaMeta,
                  trackedLinkCode,
                  manualMusicCue,
                }}
                brand={targetBrand}
                connections={brandConns}
              />
            </div>

            <div className="rounded-3xl border border-stone-200 bg-white p-6 text-xs space-y-3">
              <p className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <BookOpen className="h-4 w-4 text-teal-700" /> Active Rulebook v{targetBrand.creative.rulebook.version} ({format})
              </p>
              <p className="leading-relaxed text-slate-600">
                <strong>Exact Times ({sched.timezone}):</strong> {sched.exactTimes.join(', ') || 'Any'} ·{' '}
                <strong>Max/day:</strong> {sched.maxPostsPerDay} (+{sched.festivalExtraSlots} festival) ·{' '}
                <strong>Min gap:</strong> {sched.minGapHours}h
                {sched.closedDays.length > 0 && ` · Closed: ${sched.closedDays.join(', ')}`}
              </p>
              {autoChecks.length > 0 && (
                <div className="pt-1">
                  <p className="font-bold text-slate-800">Automatic System Checks</p>
                  <ul className="mt-2 space-y-1.5 text-slate-700">
                    {autoChecks.map((rule) => (
                      <li key={rule.id} className="flex items-start gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                            rule.severity === 'hard' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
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
      </div>

      {showPackImporter && <PluginPackImporterModal onClose={() => setShowPackImporter(false)} />}
    </div>
  );
}
