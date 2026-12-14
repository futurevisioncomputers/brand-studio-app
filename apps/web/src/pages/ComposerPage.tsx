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
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileCheck2,
  PackagePlus,
  Send,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import PluginPackImporterModal from '../components/PluginPackImporterModal';
import { PLATFORM_DISPLAY_META, SocialPlatformIcon } from '../components/SocialPlatformBadge';
import { MANUAL_REEL_AUDIO_PRESETS, SocialFeedMockup } from '../components/SocialPostPreview';
import { InfoTip } from '../components/ui/InfoTip';
import { ScheduleDateTimePicker } from '../components/ui/DateTimeControls';
import { Field, SlideOverDrawer } from '../components/ui/StudioControls';
import { InteractiveToggleCard, WorkflowRoutePreview } from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT, type HelpId } from '../help/helpText';
import { inspectMediaFile } from '../utils/mediaInspect';

type WizardStep = 1 | 2 | 3 | 4;

const FORMAT_CARDS: {
  value: SocialFormat;
  title: string;
  desc: string;
  helpId: HelpId;
  shapeClass: string;
}[] = [
  {
    value: 'feed',
    title: 'Picture post',
    desc: 'Single static banner',
    helpId: 'composer.format.feed',
    shapeClass: 'h-7 w-6 rounded border-2 border-current',
  },
  {
    value: 'carousel',
    title: 'Carousel',
    desc: 'Multi-slide deck',
    helpId: 'composer.format.carousel',
    shapeClass: 'h-7 w-7 rounded border-2 border-current shadow-[3px_-3px_0_0_currentColor]',
  },
  {
    value: 'story',
    title: 'Story (9:16)',
    desc: '24h vertical card',
    helpId: 'composer.format.story',
    shapeClass: 'h-8 w-4.5 rounded border-2 border-current',
  },
  {
    value: 'reel',
    title: 'Reel / Short',
    desc: 'Vertical video (9:16)',
    helpId: 'composer.format.reel',
    shapeClass: 'h-8 w-4.5 rounded border-2 border-current bg-current/15',
  },
];

export default function ComposerPage() {
  const {
    visibleBrands,
    activeBrand,
    posts,
    festivals,
    connections,
    trackedLinks,
    cliBridgeOnline,
    cliBridgeUrl,
    cliBridgePreferredProvider,
    uploadMedia,
    editingPostId,
    clearEditingPost,
    createPost,
    updatePost,
    setActiveTab,
    showHelpIcons,
    showToast,
    reportBridgeOffline,
  } = useStudio();

  const targetBrand = activeBrand ?? visibleBrands[0];
  const editingPost = useMemo(
    () => (editingPostId ? posts.find((p) => p.id === editingPostId) : undefined),
    [editingPostId, posts],
  );
  const prevEditingIdRef = useRef<string | null>(null);

  const [step, setStep] = useState<WizardStep>(1);
  const [captionTab, setCaptionTab] = useState<'instagram' | 'facebook' | 'linkedin' | 'threads' | 'bluesky'>('instagram');
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [attemptedNext, setAttemptedNext] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);

  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<SocialFormat>('carousel');
  const [platforms, setPlatforms] = useState<SocialPlatform[]>(['instagram', 'facebook']);
  const [instagramCaption, setInstagramCaption] = useState('');
  const [facebookText, setFacebookText] = useState('');
  const [linkedinText, setLinkedinText] = useState('');
  const [threadsText, setThreadsText] = useState('');
  const [blueskyText, setBlueskyText] = useState('');
  const [firstComment, setFirstComment] = useState('');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [imageAltText, setImageAltText] = useState('');
  const [collaboratorsInput, setCollaboratorsInput] = useState('');
  const [isTrialReel, setIsTrialReel] = useState(false);
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [documentUrl, setDocumentUrl] = useState('');
  const [documentTitle, setDocumentTitle] = useState('');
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
    setThreadsText('');
    setBlueskyText('');
    setFirstComment('');
    setSearchKeyword('');
    setImageAltText('');
    setCollaboratorsInput('');
    setIsTrialReel(false);
    setDocumentFile(null);
    setDocumentUrl('');
    setDocumentTitle('');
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
    setAttemptedNext(false);
    setTitleTouched(false);
    setStep(1);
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
      setThreadsText(editingPost.threadsText ?? '');
      setBlueskyText(editingPost.blueskyText ?? '');
      setFirstComment(editingPost.firstComment ?? '');
      setSearchKeyword(editingPost.searchKeyword ?? '');
      setImageAltText(editingPost.imageAltTexts?.[0] ?? '');
      setCollaboratorsInput((editingPost.collaborators ?? []).join(', '));
      setIsTrialReel(Boolean(editingPost.isTrialReel));
      setDocumentFile(null);
      setDocumentUrl(editingPost.documentUrl ?? '');
      setDocumentTitle(editingPost.documentTitle ?? '');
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
      setStep(1);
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
        threadsText: threadsText.trim() || undefined,
        blueskyText: blueskyText.trim() || undefined,
        firstComment: firstComment.trim() || undefined,
        searchKeyword: searchKeyword.trim() || undefined,
        imageAltTexts: imageAltText.trim() ? [imageAltText.trim()] : undefined,
        collaborators: collaboratorsInput
          .split(/[,\s]+/)
          .map((c) => c.trim().replace(/^@+/, ''))
          .filter(Boolean)
          .slice(0, 3),
        isTrialReel,
        scheduledAt: toIstIsoString(scheduledAt),
        isFestivalSlot,
        isAiGeneratedImage,
        requiresManualPost,
        manualMusicCue,
        checkedChecklistIds: checkedIds,
      },
      targetBrand,
      brandPosts,
      festivals.filter((f) => f.brandId === targetBrand.id),
    );
    return {
      hardErrors: [...base.hardErrors, ...mediaEval.hardErrors],
      softWarnings: [...base.softWarnings, ...mediaEval.softWarnings],
    };
  }, [
    editingPost?.id,
    targetBrand,
    brandPosts,
    festivals,
    mediaEval,
    title,
    format,
    platforms,
    instagramCaption,
    facebookText,
    linkedinText,
    threadsText,
    blueskyText,
    firstComment,
    searchKeyword,
    imageAltText,
    collaboratorsInput,
    isTrialReel,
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
        Select or create a brand to create a new post.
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
    if (!cliBridgeUrl || !cliBridgeOnline) {
      // Fix 53: say why nothing happens, and tell the owner (one mail per brand per day).
      setCliStatusMsg("The CLI Bridge is offline. It starts by itself when the owner's PC is logged in; ask the owner to turn the PC on.");
      if (targetBrand) void reportBridgeOffline(targetBrand.id, 'write a post with AI').catch(() => undefined);
      return;
    }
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
        craftAudit?: { summary?: { minHookScore?: number | null; totalIssues?: number } };
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCliStatusMsg(data.error || 'AI helper returned an error.');
      } else {
        if (data.instagramCaption) setInstagramCaption(data.instagramCaption);
        if (data.facebookText) setFacebookText(data.facebookText);
        if (data.linkedinText) setLinkedinText(data.linkedinText);
        const hookScore = data.craftAudit?.summary?.minHookScore;
        const issuesCount = data.craftAudit?.summary?.totalIssues ?? 0;
        const craftNote =
          typeof hookScore === 'number'
            ? ` · NERDIT Hook Score: ${hookScore}${issuesCount > 0 ? ` (${issuesCount} craft tip)` : ' (Pass)'}`
            : '';
        setCliStatusMsg(`Captions drafted via local ${data.provider || 'AI'} helper${craftNote}.`);
      }
    } catch (err) {
      setCliStatusMsg(err instanceof Error ? err.message : 'Failed to reach AI helper.');
    } finally {
      setCliBusy(false);
    }
  }

  async function saveProposal(e: React.FormEvent) {
    e.preventDefault();
    setAttemptedNext(true);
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
    let resolvedDocUrl = documentUrl.trim() || undefined;
    let resolvedDocTitle = documentTitle.trim() || undefined;
    if (documentFile) {
      setUploadingMedia(true);
      try {
        resolvedDocUrl = await uploadMedia(targetBrand.id, documentFile);
        resolvedDocTitle = resolvedDocTitle || documentFile.name.replace(/\.pdf$/i, '');
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'PDF upload failed.');
        setUploadingMedia(false);
        return;
      }
      setUploadingMedia(false);
    }
    const cleanCollabs = collaboratorsInput
      .split(/[,\s]+/)
      .map((c) => c.trim().replace(/^@+/, ''))
      .filter(Boolean)
      .slice(0, 3);
    const nextScheduledAt = toIstIsoString(scheduledAt);
    if (editingPost) {
      const needsManual = shouldRouteToManualQueue({ format, requiresManualPost, autoPostOverride: !requiresManualPost }, targetBrand);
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
        // The toggle starts from the brand's rule; switching it off means "post this one automatically".
        autoPostOverride: !requiresManualPost,
        manualMusicCue: manualMusicCue.trim(),
        isFestivalSlot,
        rulebookVersion: targetBrand.creative.rulebook.version,
        checkedChecklistIds: checkedIds,
        trackedLinkCode: trackedLinkCode || '',
        mediaMeta,
        instagramCaption,
        facebookText,
        linkedinText,
        ...(threadsText.trim() ? { threadsText: threadsText.trim() } : { threadsText: '' }),
        ...(blueskyText.trim() ? { blueskyText: blueskyText.trim() } : { blueskyText: '' }),
        ...(firstComment.trim() ? { firstComment: firstComment.trim() } : { firstComment: '' }),
        ...(searchKeyword.trim() ? { searchKeyword: searchKeyword.trim() } : { searchKeyword: '' }),
        ...(imageAltText.trim() ? { imageAltTexts: [imageAltText.trim()] } : { imageAltTexts: [] }),
        collaborators: cleanCollabs,
        isTrialReel: format === 'reel' ? isTrialReel : false,
        ...(resolvedDocUrl ? { documentUrl: resolvedDocUrl, documentTitle: resolvedDocTitle } : {}),
        mediaUrls: uploadedUrls,
        isAiGeneratedImage,
        ...(nextScheduledAt ? { scheduledAt: nextScheduledAt } : {}),
      });
      clearEditingPost();
      showToast({ message: `Updated "${title.trim()}".`, actionLabel: 'View', onAction: () => setActiveTab('calendar') });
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
      autoPostOverride: !requiresManualPost,
      manualMusicCue: manualMusicCue.trim() || undefined,
      isFestivalSlot,
      rulebookVersion: targetBrand.creative.rulebook.version,
      checkedChecklistIds: checkedIds,
      trackedLinkCode: trackedLinkCode || undefined,
      mediaMeta,
      instagramCaption,
      facebookText,
      linkedinText,
      ...(threadsText.trim() ? { threadsText: threadsText.trim() } : {}),
      ...(blueskyText.trim() ? { blueskyText: blueskyText.trim() } : {}),
      ...(firstComment.trim() ? { firstComment: firstComment.trim() } : {}),
      ...(searchKeyword.trim() ? { searchKeyword: searchKeyword.trim() } : {}),
      ...(imageAltText.trim() ? { imageAltTexts: [imageAltText.trim()] } : {}),
      ...(cleanCollabs.length > 0 ? { collaborators: cleanCollabs } : {}),
      ...(format === 'reel' && isTrialReel ? { isTrialReel: true } : {}),
      ...(resolvedDocUrl ? { documentUrl: resolvedDocUrl, documentTitle: resolvedDocTitle } : {}),
      mediaUrls: uploadedUrls,
      isAiGeneratedImage,
      scheduledAt: nextScheduledAt,
    });
    showToast({
      message: `Sent "${title.trim()}" for manager approval.`,
      actionLabel: 'View in Calendar',
      onAction: () => setActiveTab('calendar'),
    });
    setActiveTab('calendar');
  }

  const igFoldWarn = (instagramCaption.split('\n')[0]?.length ?? 0) > SOCIAL_LIMITS.instagramFold;
  const tagCount = countHashtags(instagramCaption);
  const maxTags = targetBrand.creative.rulebook.posts.maxHashtags;
  const sched = targetBrand.creative.rulebook.schedule;
  const willRouteManual = shouldRouteToManualQueue({ format, requiresManualPost, autoPostOverride: !requiresManualPost }, targetBrand);

  const step1TitleError = (titleTouched || attemptedNext) && !title.trim() ? 'Give this post a short title first.' : '';
  const step1PlatformError = attemptedNext && platforms.length === 0 ? 'Pick at least one platform.' : '';

  function goNext() {
    if (step === 1) {
      setAttemptedNext(true);
      if (!title.trim() || platforms.length === 0) return;
      setAttemptedNext(false);
    }
    if (step < 4) setStep((s) => (s + 1) as WizardStep);
  }

  const stepLabels = ['What and where', 'Media and words', 'When', 'Check and send'];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            {editingPost ? `Edit Post — ${targetBrand.name}` : `New post — ${targetBrand.name}`}
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Follow the 4 quick steps below. Your live social preview updates on the right.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {editingPost && (
            <button
              type="button"
              onClick={() => {
                clearEditingPost();
                setActiveTab('calendar');
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-stone-50"
            >
              <X className="h-4 w-4" /> Cancel edit
            </button>
          )}
          <span className="inline-flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setShowPackImporter(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
            >
              <PackagePlus className="h-4 w-4 text-teal-700" /> Import posts from file
            </button>
            <InfoTip helpId="composer.importPack" label="Import posts from file" visible={showHelpIcons} />
          </span>
          <button
            type="button"
            onClick={() => setMobilePreviewOpen(true)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 xl:hidden"
          >
            <Eye className="h-4 w-4" /> Preview
          </button>
        </div>
      </div>

      {/* Progress Strip */}
      <div className="rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span className="text-xs font-extrabold uppercase tracking-wider text-teal-800">
            Step {step} of 4 · {stepLabels[step - 1]}
          </span>
          <div className="flex items-center gap-1.5">
            {([1, 2, 3, 4] as WizardStep[]).map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`Step ${n}: ${stepLabels[n - 1]}`}
                onClick={() => setStep(n)}
                className={`h-2.5 rounded-full transition-all ${
                  n === step ? 'w-10 bg-teal-700' : n < step ? 'w-6 bg-emerald-500' : 'w-6 bg-stone-200'
                }`}
              />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-4 gap-2 text-xs">
          {stepLabels.map((lbl, idx) => {
            const n = (idx + 1) as WizardStep;
            return (
              <button
                key={lbl}
                type="button"
                onClick={() => setStep(n)}
                className={`truncate rounded-lg px-2 py-1 text-left font-bold transition ${
                  step === n ? 'bg-teal-50 text-teal-900' : 'text-slate-500 hover:bg-stone-50'
                }`}
              >
                {n}. {lbl}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-8 xl:grid-cols-12">
        <form onSubmit={saveProposal} className="xl:col-span-7 space-y-6">
          {/* STEP 1: WHAT AND WHERE */}
          {step === 1 && (
            <section className="studio-animate-in max-w-[720px] rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-6">
              <Field
                label="Post title"
                helpId="composer.title"
                showHelpIcons={showHelpIcons}
                error={step1TitleError}
              >
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => setTitleTouched(true)}
                  placeholder={HELP_TEXT['composer.title'].placeholder}
                  className="w-full rounded-xl border border-stone-300 px-4 py-2.5 text-slate-900"
                />
              </Field>

              {/* Synced accessible Format select */}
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

              <div className="space-y-2.5">
                <p className="text-sm font-semibold text-slate-800">What are you posting?</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {FORMAT_CARDS.map((card) => {
                    const selected = format === card.value;
                    return (
                      <div
                        key={card.value}
                        className={`flex items-start justify-between gap-2 rounded-2xl border p-4 transition ${
                          selected
                            ? 'border-teal-700 bg-teal-50/70 ring-2 ring-teal-700/15'
                            : 'border-stone-200 bg-white hover:bg-stone-50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleFormatChange(card.value)}
                          className="flex flex-1 items-start gap-3 text-left"
                        >
                          <span className={`mt-0.5 flex shrink-0 items-center justify-center ${selected ? 'text-teal-700' : 'text-slate-500'}`}>
                            <span className={card.shapeClass} />
                          </span>
                          <span>
                            <span className="block text-sm font-extrabold text-slate-900">{card.title}</span>
                            <span className="block text-xs text-slate-500">{card.desc}</span>
                          </span>
                        </button>
                        <InfoTip helpId={card.helpId} label={card.title} visible={showHelpIcons} />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center gap-1">
                  <p className="text-sm font-semibold text-slate-800">Where should it go?</p>
                  <InfoTip helpId="composer.platform" label="Platform selection" visible={showHelpIcons} />
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {SOCIAL_PLATFORMS.map((p) => {
                    const meta = PLATFORM_DISPLAY_META[p];
                    const conn = brandConns.find((c) => c.platform === p);
                    const allowed = canPostFormatToPlatform(format, p, conn);
                    const platformEnabled = targetBrand.creative.rulebook.platforms?.[p]?.enabled !== false;
                    const checked = platforms.includes(p);
                    const disabled = !allowed || !platformEnabled;
                    return (
                      <span key={p} className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => togglePlatform(p)}
                          className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-bold transition ${
                            checked
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-stone-300 bg-white text-slate-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40'
                          }`}
                        >
                          <SocialPlatformIcon
                            platform={p}
                            className={`h-4 w-4 ${checked ? 'text-white' : meta.iconBgClass}`}
                          />
                          <span>{meta.label}</span>
                        </button>
                        {disabled && showHelpIcons && (
                          <InfoTip
                            helpId="composer.platform"
                            label={`${meta.label} unavailable for ${format}`}
                            visible={showHelpIcons}
                          />
                        )}
                      </span>
                    );
                  })}
                </div>
                {step1PlatformError && <p className="text-xs font-semibold text-rose-700">{step1PlatformError}</p>}
              </div>
            </section>
          )}

          {/* STEP 2: MEDIA AND WORDS */}
          {step === 2 && (
            <section className="studio-animate-in max-w-[720px] rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-6">
              <Field label="Picture or video file" helpId="composer.media" showHelpIcons={showHelpIcons}>
                <label className="flex cursor-pointer flex-col gap-2 rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 p-4 hover:border-teal-600">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-800">
                    <Upload className="h-4 w-4 text-teal-700" /> Choose image or video
                  </span>
                  <input
                    type="file"
                    accept="image/*,video/*"
                    onChange={(e) => handleMediaInspect(e.target.files?.[0])}
                    className="block w-full text-xs text-slate-600"
                  />
                  {mediaMeta && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                      <FileCheck2 className="h-4 w-4" /> Checked: {mediaMeta.filename} ({mediaMeta.width}×{mediaMeta.height}
                      {typeof mediaMeta.durationSec === 'number' ? `, ${mediaMeta.durationSec}s` : ''})
                    </span>
                  )}
                  {!mediaFile && existingMediaUrls.length > 0 && (
                    <span className="text-xs font-semibold text-slate-600">
                      {existingMediaUrls.length} existing media asset(s) attached — upload a file only to replace.
                    </span>
                  )}
                </label>
              </Field>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-sm font-semibold text-slate-800">Words &amp; captions</span>
                    <InfoTip helpId="composer.caption" label="Post caption" visible={showHelpIcons} />
                  </div>
                  <span className="inline-flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={cliBusy}
                      onClick={runCliBridgeDraft}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-50 disabled:opacity-45"
                    >
                      <Wand2 className="h-3.5 w-3.5 text-teal-700" />
                      {cliBusy ? 'Writing…' : cliBridgeOnline ? 'Write with AI' : 'Write with AI (Offline)'}
                    </button>
                    <InfoTip helpId="composer.writeWithAi" label="Write with AI" visible={showHelpIcons} />
                  </span>
                </div>

                {cliStatusMsg && (
                  <p className="rounded-xl bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-900">{cliStatusMsg}</p>
                )}

                <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-2 text-xs">
                  {(['instagram', 'facebook', 'linkedin', 'threads', 'bluesky'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setCaptionTab(tab)}
                      className={`rounded-lg px-3 py-1.5 font-bold capitalize transition ${
                        captionTab === tab ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-stone-100'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {captionTab === 'instagram' && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        {instagramCaption.length}/{SOCIAL_LIMITS.instagramCaption} chars · Hashtags {tagCount}/{maxTags}
                      </span>
                      {igFoldWarn && <span className="font-bold text-amber-800">Opening line exceeds 125 chars</span>}
                    </div>
                    <textarea
                      aria-label="Instagram Caption"
                      rows={5}
                      value={instagramCaption}
                      onChange={(e) => setInstagramCaption(e.target.value)}
                      placeholder={HELP_TEXT['composer.caption'].placeholder}
                      className="w-full rounded-2xl border border-stone-300 p-3.5 leading-relaxed"
                    />
                  </div>
                )}

                {captionTab === 'facebook' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                      <span>Facebook caption (optional override)</span>
                      <InfoTip helpId="composer.facebookCaption" label="Facebook text override" visible={showHelpIcons} />
                    </div>
                    <textarea
                      aria-label="Facebook Text"
                      rows={4}
                      value={facebookText}
                      onChange={(e) => setFacebookText(e.target.value)}
                      placeholder={HELP_TEXT['composer.facebookCaption'].placeholder}
                      className="w-full rounded-2xl border border-stone-300 p-3.5 leading-relaxed"
                    />
                  </div>
                )}

                {captionTab === 'linkedin' && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                        <span>LinkedIn caption (optional override)</span>
                        <InfoTip helpId="composer.linkedinCaption" label="LinkedIn text override" visible={showHelpIcons} />
                      </div>
                      <textarea
                        aria-label="LinkedIn Text"
                        rows={4}
                        value={linkedinText}
                        onChange={(e) => setLinkedinText(e.target.value)}
                        placeholder={HELP_TEXT['composer.linkedinCaption'].placeholder}
                        className="w-full rounded-2xl border border-stone-300 p-3.5 leading-relaxed"
                      />
                    </div>
                    <Field label="LinkedIn PDF Document Carousel (optional 4:5 PDF)" helpId="composer.documentPdf" showHelpIcons={showHelpIcons}>
                      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-stone-50 p-3 text-xs">
                        <input
                          type="file"
                          accept="application/pdf"
                          aria-label="Upload LinkedIn PDF Carousel"
                          onChange={(e) => setDocumentFile(e.target.files?.[0] ?? null)}
                          className="min-w-44 flex-1 text-xs text-slate-700"
                        />
                        {(documentFile || documentUrl) && (
                          <span className="rounded-lg bg-sky-100 px-2.5 py-1 font-bold text-sky-900">
                            PDF: {documentFile?.name || documentTitle || 'Attached'}
                          </span>
                        )}
                      </div>
                    </Field>
                  </div>
                )}

                {captionTab === 'threads' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-slate-600">Threads post copy (max {SOCIAL_LIMITS.threadsText} chars)</span>
                      <span>{threadsText.length}/{SOCIAL_LIMITS.threadsText}</span>
                    </div>
                    <textarea
                      aria-label="Threads Text"
                      rows={3}
                      value={threadsText}
                      onChange={(e) => setThreadsText(e.target.value)}
                      placeholder="Short tip or discussion hook for Threads…"
                      className="w-full rounded-2xl border border-stone-300 p-3.5 leading-relaxed"
                    />
                  </div>
                )}

                {captionTab === 'bluesky' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-slate-600">Bluesky copy (max {SOCIAL_LIMITS.blueskyText} graphemes)</span>
                      <span>{blueskyText.length}/{SOCIAL_LIMITS.blueskyText}</span>
                    </div>
                    <textarea
                      aria-label="Bluesky Text"
                      rows={3}
                      value={blueskyText}
                      onChange={(e) => setBlueskyText(e.target.value)}
                      placeholder="Concise post + clickable link for Bluesky…"
                      className="w-full rounded-2xl border border-stone-300 p-3.5 leading-relaxed"
                    />
                  </div>
                )}
              </div>

              {/* Zero-Cost Google/IG SEO + First-Comment + Collab + Trial Reel */}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Google & IG Search Keyword (optional)" helpId="composer.searchKeyword" showHelpIcons={showHelpIcons}>
                  <input
                    aria-label="Search Keyword"
                    placeholder="e.g. computer classes in Surat"
                    value={searchKeyword}
                    onChange={(e) => setSearchKeyword(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-xs"
                  />
                </Field>
                <Field label="Picture Alt Text (for Google & accessibility)" helpId="composer.searchKeyword" showHelpIcons={showHelpIcons}>
                  <input
                    aria-label="Picture Alt Text"
                    placeholder="Describe the image + keyword"
                    value={imageAltText}
                    onChange={(e) => setImageAltText(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-xs"
                  />
                </Field>
              </div>

              {platforms.includes('instagram') && (
                <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
                  <Field label="Instagram Partner Collaborators (up to 3 @handles)" helpId="composer.collaborators" showHelpIcons={showHelpIcons}>
                    <input
                      aria-label="Instagram Collaborators"
                      placeholder="e.g. nerdit.in, futurevisioncomputers"
                      value={collaboratorsInput}
                      onChange={(e) => setCollaboratorsInput(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs"
                    />
                  </Field>
                  {format === 'reel' && (
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-800">
                      <input
                        type="checkbox"
                        checked={isTrialReel}
                        onChange={(e) => setIsTrialReel(e.target.checked)}
                        className="h-4 w-4 accent-teal-700"
                      />
                      Trial Reel (test with non-followers first before main grid)
                    </label>
                  )}
                </div>
              )}

              <Field label="First Comment Link / CTA (keeps caption links off-post)" helpId="composer.firstComment" showHelpIcons={showHelpIcons}>
                <div className="space-y-2">
                  <input
                    aria-label="First Comment"
                    placeholder={targetBrand.defaultFirstCommentTemplate || 'e.g. Full batch syllabus & timings: https://fv-brand-studio.web.app/l/...'}
                    value={firstComment}
                    onChange={(e) => setFirstComment(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-xs"
                  />
                  {trackedLinkCode && (
                    <button
                      type="button"
                      onClick={() =>
                        setFirstComment(`Open the link here: https://fv-brand-studio.web.app/l/${trackedLinkCode}`)
                      }
                      className="rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-stone-100"
                    >
                      + Drop tracked link /l/{trackedLinkCode} into First Comment
                    </button>
                  )}
                </div>
              </Field>

              <Field label="Tracked link / WhatsApp CTA" helpId="composer.trackedLink" showHelpIcons={showHelpIcons}>
                <select
                  value={trackedLinkCode}
                  onChange={(e) => setTrackedLinkCode(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
                >
                  <option value="">None</option>
                  {brandLinks.map((l) => (
                    <option key={l.code} value={l.code}>
                      /l/{l.code} — {l.label} ({l.targetType})
                    </option>
                  ))}
                </select>
              </Field>
            </section>
          )}

          {/* STEP 3: WHEN */}
          {step === 3 && (
            <section className="studio-animate-in max-w-[720px] rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-6">
              <Field label="Proposed Date & Time (IST)" helpId="composer.scheduleTime" showHelpIcons={showHelpIcons}>
                <ScheduleDateTimePicker
                  value={scheduledAt}
                  onChange={setScheduledAt}
                  bestTimes={sched.exactTimes}
                />
              </Field>

              <div className="space-y-2">
                <div className="flex items-center gap-1">
                  <span className="text-sm font-semibold text-slate-800">Posting method</span>
                  <InfoTip helpId="composer.postByHand" label="Post by hand" visible={showHelpIcons} />
                </div>
                <InteractiveToggleCard
                  title="Post by hand (instead of auto-posting)"
                  description="Use for Reels needing trending Instagram audio or Stories with interactive stickers."
                  checked={requiresManualPost}
                  tone="indigo"
                  onChange={(checked) => {
                    setRequiresManualPost(checked);
                    if (checked && format === 'reel' && !manualMusicCue.trim()) {
                      setManualMusicCue(MANUAL_REEL_AUDIO_PRESETS[0]);
                    }
                  }}
                  onSummary="After approval, waits in Post by hand with download & caption copy."
                  offSummary="After approval, publishes automatically at the scheduled time."
                />
              </div>

              {requiresManualPost && (
                <Field label="Music / Audio cue for Poster" helpId="poster.audioCue" showHelpIcons={showHelpIcons}>
                  <input
                    placeholder={HELP_TEXT['poster.audioCue'].placeholder}
                    value={manualMusicCue}
                    onChange={(e) => setManualMusicCue(e.target.value)}
                    className="w-full rounded-xl border border-indigo-200 bg-indigo-50/40 px-3.5 py-2.5"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    {MANUAL_REEL_AUDIO_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setManualMusicCue(preset)}
                        className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50"
                      >
                        + {preset.split('(')[0].trim()}
                      </button>
                    ))}
                  </div>
                </Field>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-stone-50/70 p-4 text-sm font-semibold text-slate-800">
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isFestivalSlot}
                      onChange={(e) => setIsFestivalSlot(e.target.checked)}
                      className="h-4 w-4 accent-teal-700"
                    />
                    <span>Festival extra slot</span>
                  </span>
                  <InfoTip helpId="composer.festivalSlot" label="Festival extra slot" visible={showHelpIcons} />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-stone-50/70 p-4 text-sm font-semibold text-slate-800">
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isAiGeneratedImage}
                      onChange={(e) => setIsAiGeneratedImage(e.target.checked)}
                      className="h-4 w-4 accent-teal-700"
                    />
                    <span>AI-made image</span>
                  </span>
                  <InfoTip helpId="composer.aiImage" label="AI-made image" visible={showHelpIcons} />
                </label>
              </div>
            </section>
          )}

          {/* STEP 4: CHECK AND SEND */}
          {step === 4 && (
            <section className="studio-animate-in max-w-[720px] rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-6">
              {checklist.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-1">
                    <p className="text-sm font-bold text-slate-900">Quality checklist</p>
                    <InfoTip helpId="composer.checklist" label="Quality checklist" visible={showHelpIcons} />
                  </div>
                  <div className="space-y-2">
                    {checklist.map((item) => (
                      <label
                        key={item.id}
                        className="flex cursor-pointer items-start gap-3 rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-sm font-medium text-slate-800"
                      >
                        <input
                          type="checkbox"
                          checked={checkedIds.includes(item.id)}
                          onChange={() => toggleChecklist(item.id)}
                          className="mt-1 h-4 w-4 accent-teal-700"
                        />
                        <span
                          className={`mt-0.5 rounded-md px-2 py-0.5 text-xs font-extrabold ${
                            item.severity === 'hard' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {item.severity === 'hard' ? 'Must fix' : 'Tip'}
                        </span>
                        <span>{item.text}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <WorkflowRoutePreview
                title="What happens next"
                steps={[
                  { label: 'Send for approval', detail: 'Waits in Calendar for manager review', status: 'done' },
                  { label: 'Manager approves', detail: 'Checks copy, media, and slot', status: 'active' },
                  willRouteManual
                    ? { label: 'Post by hand', detail: 'Poster downloads & uploads on Instagram', status: 'manual' }
                    : { label: 'Scheduled', detail: 'Publishes automatically at set IST time', status: 'auto' },
                ]}
              />

              {ruleEval.hardErrors.length > 0 && (
                <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                  <p className="flex items-center gap-2 font-extrabold">
                    <AlertCircle className="h-4 w-4" /> Must fix before sending
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                    {ruleEval.hardErrors.map((prob) => (
                      <li key={prob}>{prob}</li>
                    ))}
                  </ul>
                </div>
              )}

              {ruleEval.softWarnings.length > 0 && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  <p className="flex items-center gap-2 font-extrabold">
                    <AlertTriangle className="h-4 w-4" /> Helpful tips
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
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
            </section>
          )}

          {/* Wizard Navigation Footer */}
          <div className="max-w-[720px] flex flex-wrap items-center justify-between gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s - 1) as WizardStep)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-800 hover:bg-stone-50"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
            ) : (
              <span />
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={goNext}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
              >
                Next <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <span className="inline-flex items-center gap-0.5">
                <button
                  type="submit"
                  disabled={ruleEval.hardErrors.length > 0 || uploadingMedia}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-40"
                >
                  {ruleEval.hardErrors.length === 0 ? <CheckCircle2 className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                  {uploadingMedia
                    ? 'Uploading media…'
                    : editingPost
                      ? 'Save Changes & Return to Queue'
                      : 'Send for approval'}
                </button>
                <InfoTip helpId="composer.submit" label="Send for approval" visible={showHelpIcons} />
              </span>
            )}
          </div>
        </form>

        {/* Desktop Sticky Live Preview */}
        <div className="hidden xl:block xl:col-span-5">
          <div className="sticky top-24 rounded-3xl border border-stone-200 bg-white p-6">
            <p className="mb-4 text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Live Preview
            </p>
            <SocialFeedMockup
              post={{
                title,
                format,
                platforms,
                instagramCaption,
                facebookText,
                linkedinText,
                threadsText,
                blueskyText,
                firstComment,
                searchKeyword,
                collaborators: collaboratorsInput
                  .split(/[,\s]+/)
                  .map((c) => c.trim().replace(/^@+/, ''))
                  .filter(Boolean)
                  .slice(0, 3),
                isTrialReel,
                documentUrl: documentFile ? documentFile.name : documentUrl,
                documentTitle: documentFile?.name || documentTitle,
                mediaUrls: mediaPreviewUrl ? [mediaPreviewUrl] : existingMediaUrls,
                mediaMeta,
                trackedLinkCode,
                manualMusicCue,
              }}
              brand={targetBrand}
              connections={brandConns}
            />
          </div>
        </div>
      </div>

      {/* Mobile Preview Drawer */}
      <SlideOverDrawer
        open={mobilePreviewOpen}
        title="Live social preview"
        onClose={() => setMobilePreviewOpen(false)}
      >
        <SocialFeedMockup
          post={{
            title,
            format,
            platforms,
            instagramCaption,
            facebookText,
            linkedinText,
            threadsText,
            blueskyText,
            firstComment,
            searchKeyword,
            collaborators: collaboratorsInput
              .split(/[,\s]+/)
              .map((c) => c.trim().replace(/^@+/, ''))
              .filter(Boolean)
              .slice(0, 3),
            isTrialReel,
            documentUrl: documentFile ? documentFile.name : documentUrl,
            documentTitle: documentFile?.name || documentTitle,
            mediaUrls: mediaPreviewUrl ? [mediaPreviewUrl] : existingMediaUrls,
            mediaMeta,
            trackedLinkCode,
            manualMusicCue,
          }}
          brand={targetBrand}
          connections={brandConns}
        />
      </SlideOverDrawer>

      {showPackImporter && <PluginPackImporterModal onClose={() => setShowPackImporter(false)} />}
    </div>
  );
}
