import { useMemo, useState, type ChangeEvent } from 'react';
import { mediumImportOnly } from '../services/siteRows';
import { pcRoute } from '../services/pcJobs';
import {
  ARTICLE_SYNDICATION_META,
  MIN_ARTICLE_VISUALS,
  articleMotionCount,
  articlePicturesReady,
  articleSitesFor,
  articleCoverIssue,
  coverJobNeeded,
  coverMakerNote,
  madeByLabel,
  madeOnLabel,
  articleTeaserPlatforms,
  buildArticleSyndicationKit,
  buildUtmUrl,
  extractMarkdownImages,
  filterSupportedArticleTargets,
  istDayAndTime,
  toIstDatetimeLocalValue,
  toIstIsoString,
  toSlug,
  unusedTopicByTitle,
  validateArticleAgainstRulebook,
  type ArticleMotionVisual,
  type ArticleSyndicationTarget,
  type BrandArticle,
} from '@brand-studio/shared';
import {
  BarChart3,
  CalendarClock,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  ImagePlus,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import ArticlePreviewModal from '../components/ArticlePreviewModal';
import AutoGenerateModal from '../components/AutoGenerateModal';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { ScheduleDateTimePicker } from '../components/ui/DateTimeControls';
import { InfoTip } from '../components/ui/InfoTip';
import { ConfirmDialog, EmptyStateCard, Field, SlideOverDrawer } from '../components/ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

/** Sites whose API edits a posted copy in place (matches the functions' updatable list). */
const UPDATABLE_TARGETS: ArticleSyndicationTarget[] = ['hashnode', 'devto', 'wordpress', 'blogger', 'tumblr', 'gist'];

type ArticleFocusFilter = 'focus' | 'proposed' | 'approved' | 'waiting_live' | 'needs_media' | 'live' | 'all';
type ArticleMediaFilter = 'all' | 'ready' | 'missing_media' | 'needs_writing';

const ARTICLE_STAGE_FILTERS: { id: ArticleFocusFilter; label: string }[] = [
  { id: 'focus', label: 'Ready & In Progress' },
  { id: 'proposed', label: 'Needs approval' },
  { id: 'approved', label: 'Approved' },
  { id: 'waiting_live', label: 'Waiting live' },
  { id: 'needs_media', label: 'Needs cover / pictures' },
  { id: 'live', label: 'Already posted (Live)' },
  { id: 'all', label: 'All' },
];

export default function ArticlesPage() {
  const {
    visibleBrands,
    activeBrand,
    connections,
    articles,
    can,
    cliBridgeOnline,
    cliBridgeUrl,
    cliBridgePreferredProvider,
    showHelpIcons,
    showToast,
    createArticle,
    updateArticle,
    approveArticle,
    deleteArticle,
    publishArticleToSite,
    syndicateArticle,
    checkArticleLive,
    syncArticleStats,
    emailArticleCrossPostReport,
    reportBridgeOffline,
    draftArticleWithCliVisuals,
    illustrateArticleWithPlugin,
    queueArticleCanvaCover,
    autoRunLocalPosterOnPublish,
    setAutoRunLocalPosterOnPublish,
    triggerLocalArticlePoster,
    triggerGithubCrosspost,
    createPost,
    uploadMedia,
    addSyndicationLink,
    designRequests,
    pcOnline,
    queuePcJob,
  } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];
  const scoped = activeBrand ? articles.filter((a) => a.brandId === activeBrand.id) : articles;
  const [articleStageFilter, setArticleStageFilter] = useState<ArticleFocusFilter>('focus');
  const [articleTypeFilter, setArticleTypeFilter] = useState<'all' | string>('all');
  const [articleMediaFilter, setArticleMediaFilter] = useState<ArticleMediaFilter>('all');
  const [articleSearch, setArticleSearch] = useState('');
  const [showAdvancedTools, setShowAdvancedTools] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingArticleId, setEditingArticleId] = useState<string | null>(null);
  const [previewArticle, setPreviewArticle] = useState<BrandArticle | null>(null);
  const [autoGenOpen, setAutoGenOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('buying guide');
  const [targetKeyword, setTargetKeyword] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [markdown, setMarkdown] = useState('');
  // Fix 53: the PC's animated visuals in this draft (saved with it; the picture gate counts them).
  const [motionVisuals, setMotionVisuals] = useState<ArticleMotionVisual[]>([]);
  const [bodyImageUrl, setBodyImageUrl] = useState('');
  const [bodyImageAlt, setBodyImageAlt] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [cliBusy, setCliBusy] = useState(false);
  const [cliMsg, setCliMsg] = useState('');
  const [publishingArticleId, setPublishingArticleId] = useState<string | null>(null);
  const [syndicatingKey, setSyndicatingKey] = useState<string | null>(null);
  const [liveCheckingId, setLiveCheckingId] = useState<string | null>(null);
  const [dailyBusy, setDailyBusy] = useState(false);
  const [illustratingId, setIllustratingId] = useState<string | null>(null);
  const [statsBusyId, setStatsBusyId] = useState<string | null>(null);
  const [emailBusyId, setEmailBusyId] = useState<string | null>(null);
  const [confirmDeleteArticle, setConfirmDeleteArticle] = useState<BrandArticle | null>(null);
  const [crosspostBusy, setCrosspostBusy] = useState<'github' | 'local' | null>(null);
  const [scheduledPublishAtLocal, setScheduledPublishAtLocal] = useState('');
  const [pubErr, setPubErr] = useState<string | null>(null);
  const [backlinkInput, setBacklinkInput] = useState<Record<string, { target: ArticleSyndicationTarget; url: string }>>({});

  if (!brand) return null;

  async function draftArticleViaCli() {
    if (!cliBridgeOnline || !cliBridgeUrl) {
      setCliMsg("The CLI Bridge is offline. It starts by itself when the owner's PC is logged in; ask the owner to turn the PC on.");
      void reportBridgeOffline(brand.id, 'write an article with AI').catch(() => undefined);
      return;
    }
    setCliBusy(true);
    setCliMsg('');
    try {
      const res = await draftArticleWithCliVisuals(brand.id, {
        title: title.trim() || 'Untitled Guide',
        kind,
        targetKeyword: targetKeyword.trim() || title.trim(),
      });
      setMarkdown(res.markdown);
      setMotionVisuals(res.motionVisuals);
      setCliMsg(
        `Drafted via local ${res.provider} CLI (${res.motionVisuals.length} animated visuals + 5 related courses).${
          res.visualsError ? ` ${res.visualsError} Press "Make pictures" to try again.` : ''
        } The 16:9 Canva cover is made on the PC.`,
      );
    } catch (err) {
      setCliMsg(err instanceof Error ? err.message : 'Failed to reach AI helper.');
    } finally {
      setCliBusy(false);
    }
  }

  const draftEval = validateArticleAgainstRulebook({ title, markdown, researchSources: [] }, brand);
  const wordCount = markdown.trim() ? markdown.trim().split(/\s+/).length : 0;
  const editorEmbeddedImages = extractMarkdownImages(markdown);

  function openNewArticleDrawer() {
    setEditingArticleId(null);
    setTitle('');
    setKind('buying guide');
    setTargetKeyword('');
    setCoverImageUrl('');
    setMarkdown('');
    setMotionVisuals([]);
    setScheduledPublishAtLocal('');
    setBodyImageUrl('');
    setBodyImageAlt('');
    setCliMsg('');
    setEditorOpen(true);
  }

  function openEditArticleDrawer(art: BrandArticle) {
    setEditingArticleId(art.id);
    setTitle(art.title);
    setKind(art.kind || 'buying guide');
    setTargetKeyword(art.targetKeyword || '');
    setCoverImageUrl(art.coverImageUrl || '');
    setMarkdown(art.markdown || '');
    setMotionVisuals(art.motionVisuals ?? []);
    setScheduledPublishAtLocal(toIstDatetimeLocalValue(art.scheduledPublishAt));
    setBodyImageUrl('');
    setBodyImageAlt('');
    setCliMsg('');
    setEditorOpen(true);
  }

  async function handleCoverUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    setPubErr(null);
    try {
      const url = await uploadMedia(brand.id, file);
      setCoverImageUrl(url);
      showToast({ message: `Uploaded article cover "${file.name}".` });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Cover upload failed.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  }

  async function handleBodyImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    setPubErr(null);
    try {
      const url = await uploadMedia(brand.id, file);
      const cleanAlt = bodyImageAlt.trim() || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      setMarkdown((prev) => `${prev.trim()}\n\n![${cleanAlt}](${url})\n`.trim());
      setBodyImageUrl('');
      setBodyImageAlt('');
      showToast({ message: `Uploaded & inserted "${cleanAlt}" into article Markdown.` });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  }

  function handleInsertBodyImageUrl() {
    const url = bodyImageUrl.trim();
    if (!url) return;
    const alt = bodyImageAlt.trim() || `${title.trim() || brand.name} illustration`;
    setMarkdown((prev) => `${prev.trim()}\n\n![${alt}](${url})\n`.trim());
    setBodyImageUrl('');
    setBodyImageAlt('');
    showToast({ message: `Inserted "${alt}" into article body.` });
  }

  function handleCopyCoverBriefAndOpenCanva() {
    const prompt = `${brand.name} 16:9 Blog Article Cover\nTitle: ${title.trim() || 'Article Cover'}\nKeyword: ${targetKeyword.trim() || brand.industryLabel}\nSize: 16:9 (1600x900)\nRule: Clean Canva template (no AI generated template), official ${brand.name} logo once, legible sans-serif typography.`;
    navigator.clipboard?.writeText(prompt).catch(() => {});
    window.open('https://www.canva.com/templates/', '_blank', 'noopener,noreferrer');
    showToast({ message: 'Copied 16:9 Canva cover brief and opened Canva Templates.' });
  }

  async function handleIllustrateExistingArticle(art: BrandArticle) {
    setIllustratingId(art.id);
    setPubErr(null);
    try {
      const res = await illustrateArticleWithPlugin(art.brandId, {
        articleId: art.id,
        title: art.title,
        targetKeyword: art.targetKeyword,
        markdown: art.markdown,
        queueCanvaCover: !art.coverImageUrl,
      });
      showToast({
        message: `Added ${res.motionVisuals.length} animated visual(s) to "${art.title}" via ${res.provider}${res.queuedCanvaCover ? ' + queued 16:9 Canva cover' : ''}.`,
      });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to generate plugin visuals.');
    } finally {
      setIllustratingId(null);
    }
  }

  async function handleIllustrateEditorDraft() {
    if (!markdown.trim()) {
      setCliMsg('Write or generate article Markdown first before generating SVG diagrams.');
      return;
    }
    setCliBusy(true);
    setCliMsg('');
    try {
      const res = await illustrateArticleWithPlugin(brand.id, {
        title: title.trim() || 'Article',
        targetKeyword: targetKeyword.trim() || title.trim(),
        markdown,
      });
      setMarkdown(res.markdown);
      setMotionVisuals((prev) => [...prev.filter((v) => res.markdown.includes(v.gif)), ...res.motionVisuals]);
      setCliMsg(`Added ${res.motionVisuals.length} animated visual(s) (${res.provider}). Save changes when ready.`);
    } catch (err) {
      setCliMsg(err instanceof Error ? err.message : 'Failed to generate SVG/graph visuals.');
    } finally {
      setCliBusy(false);
    }
  }

  async function handleQueueCanvaCover() {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setCliMsg('Enter an Article title first so the Canva cover brief knows the headline.');
      return;
    }
    setPubErr(null);
    try {
      const res = await queueArticleCanvaCover(brand.id, {
        title: cleanTitle,
        targetKeyword: targetKeyword.trim() || cleanTitle,
        ...(editingArticleId ? { articleId: editingArticleId } : {}),
      });
      showToast({
        message: res.queued
          ? `Queued 16:9 Canva cover for "${cleanTitle}" in Calendar -> Waiting for PC -> Process with Canva.`
          : `Canva cover request for "${cleanTitle}" is already queued in Calendar.`,
      });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to queue Canva cover.');
    }
  }

  async function handleImportArticlePack(e: ChangeEvent<HTMLInputElement>) {
    const fileList = Array.from(e.target.files ?? []);
    if (fileList.length === 0) return;
    setUploadingImage(true);
    setPubErr(null);
    try {
      const jsonFile = fileList.find((f) => f.name.toLowerCase() === 'placements.json');
      const articleJsonFile = fileList.find((f) => f.name.toLowerCase() === 'article.json');
      const mediaFiles = fileList.filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f.name));

      let nextMd = markdown;
      if (articleJsonFile) {
        const rawArt = JSON.parse(await articleJsonFile.text()) as { title?: string; markdown?: string; keyword?: string };
        if (rawArt.title && !title.trim()) setTitle(rawArt.title);
        if (rawArt.keyword && !targetKeyword.trim()) setTargetKeyword(rawArt.keyword);
        if (rawArt.markdown) nextMd = rawArt.markdown;
      }

      const byName = new Map<string, string>();
      for (const f of mediaFiles) {
        const url = await uploadMedia(brand.id, f);
        byName.set(f.name.toLowerCase(), url);
      }

      let placed = 0;
      if (jsonFile) {
        const placements = JSON.parse(await jsonFile.text()) as Array<{
          file?: string;
          svg?: string;
          anchor?: string;
          alt?: string;
          caption?: string;
        }>;
        for (const p of Array.isArray(placements) ? placements : []) {
          const url =
            (p.file && byName.get(p.file.toLowerCase())) ||
            (p.svg && byName.get(p.svg.toLowerCase()));
          if (!url) continue;
          const label = p.caption?.trim() || p.alt?.trim() || `${title.trim() || brand.name} diagram`;
          const imgMd = `\n![${label}](${url})\n`;
          const anchor = p.anchor?.trim();
          if (anchor && nextMd.includes(anchor)) {
            nextMd = nextMd.replace(anchor, `${anchor}\n${imgMd}`);
          } else {
            nextMd = `${nextMd.trim()}\n${imgMd}`;
          }
          placed += 1;
        }
      } else {
        for (const [name, url] of byName.entries()) {
          const label = name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
          nextMd = `${nextMd.trim()}\n\n![${label}](${url})\n`;
          placed += 1;
        }
      }
      setMarkdown(nextMd.trim());
      showToast({ message: `Imported ${placed} plugin visual(s) into Markdown.` });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to import NERDIT plugin pack.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  }

  function submitDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || draftEval.hardErrors.length > 0) return;
    const cleanCover = coverImageUrl.trim();
    const scheduledPublishAt = scheduledPublishAtLocal ? toIstIsoString(scheduledPublishAtLocal) : undefined;
    if (editingArticleId) {
      const existingArt = articles.find((a) => a.id === editingArticleId);
      updateArticle(editingArticleId, {
        title: title.trim(),
        slug: toSlug(title),
        kind,
        targetKeyword: targetKeyword.trim() || title.trim(),
        coverImageUrl: cleanCover || undefined,
        ...(scheduledPublishAt ? { scheduledPublishAt } : {}),
        markdown: markdown.trim() || `# ${title.trim()}\n\nUpdated guide for ${brand.name}.`,
        motionVisuals: motionVisuals.filter((v) => markdown.includes(v.gif)),
      });
      if (existingArt?.status === 'approved' && brand.websiteCms.type === 'nerdit_firestore' && scheduledPublishAt) {
        void approveArticle(editingArticleId, scheduledPublishAt).catch((err) => {
          setPubErr(err instanceof Error ? err.message : 'Failed to sync scheduled date to NERDIT Admin.');
        });
      }
      showToast({ message: `Updated article "${title.trim()}" & visuals.` });
      setEditingArticleId(null);
      setEditorOpen(false);
      return;
    }
    createArticle({
      brandId: brand.id,
      title: title.trim(),
      slug: toSlug(title),
      kind,
      targetKeyword: targetKeyword.trim() || title.trim(),
      secondaryKeywords: [],
      researchSources: [],
      ...(cleanCover ? { coverImageUrl: cleanCover } : {}),
      ...(scheduledPublishAt ? { scheduledPublishAt } : {}),
      markdown: markdown.trim() || `# ${title.trim()}\n\nProposed draft for ${brand.name}.`,
      ...(motionVisuals.length ? { motionVisuals: motionVisuals.filter((v) => markdown.includes(v.gif)) } : {}),
      status: 'proposed',
      rulebookVersion: brand.creative.rulebook.version,
    });
    showToast({ message: `Submitted article "${title.trim()}" for review.` });
    setMotionVisuals([]);
    setTitle('');
    setTargetKeyword('');
    setCoverImageUrl('');
    setMarkdown('');
    setScheduledPublishAtLocal('');
    setEditorOpen(false);
  }

  // Fix 53: Approve refuses an article without its cover and 2 pictures; show why instead of a success toast.
  async function handleApproveArticle(art: BrandArticle) {
    setPubErr(null);
    try {
      const res = await approveArticle(art.id, art.scheduledPublishAt);
      showToast({ message: res.message || `Approved article "${art.title}".` });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to approve article.');
    }
  }

  async function handleMakeCover(art: BrandArticle) {
    setPubErr(null);
    try {
      const res = await queueArticleCanvaCover(art.brandId, {
        title: art.title,
        targetKeyword: art.targetKeyword || art.title,
        articleId: art.id,
      });
      // Fix 53 part 6: away from the PC, with the PC on, the PC claims the cover itself from the queue.
      if (pcRoute(cliBridgeOnline, pcOnline).route === 'queue') {
        await queuePcJob(art.brandId, 'cover', { articleId: art.id, title: art.title });
      }
      showToast({
        message: res.queued
          ? `Queued the Canva cover for "${art.title}".`
          : `The Canva cover for "${art.title}" is already queued.`,
      });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to queue Canva cover.');
    }
  }

  const isLiveArticle = (a: BrandArticle) => a.status === 'published_site' || a.status === 'syndicated';

  function matchesArticleStage(a: BrandArticle, stage: ArticleFocusFilter): boolean {
    if (stage === 'all') return true;
    if (stage === 'focus') return !isLiveArticle(a);
    if (stage === 'live') return isLiveArticle(a);
    if (stage === 'needs_media') return !articlePicturesReady(a) || Boolean(a.needsWriting);
    return a.status === stage;
  }

  const liveArticlesCount = scoped.filter((a) => isLiveArticle(a)).length;

  const filteredArticles = useMemo(() => {
    const q = articleSearch.trim().toLowerCase();
    return scoped.filter((a) => {
      if (!matchesArticleStage(a, articleStageFilter)) return false;
      if (articleTypeFilter !== 'all' && (a.kind || '').toLowerCase() !== articleTypeFilter) return false;
      if (articleMediaFilter === 'ready' && !articlePicturesReady(a)) return false;
      if (articleMediaFilter === 'missing_media' && articlePicturesReady(a)) return false;
      if (articleMediaFilter === 'needs_writing' && !a.needsWriting) return false;
      if (q) {
        const hay = `${a.title} ${a.targetKeyword} ${a.kind} ${a.markdown}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scoped, articleStageFilter, articleTypeFilter, articleMediaFilter, articleSearch]);

  const hasArticleFilterOverrides =
    articleStageFilter !== 'focus' ||
    articleTypeFilter !== 'all' ||
    articleMediaFilter !== 'all' ||
    Boolean(articleSearch.trim());

  async function handlePublishArticle(articleId: string) {
    setPublishingArticleId(articleId);
    setPubErr(null);
    try {
      const res = await publishArticleToSite(articleId);
      showToast({
        message: `${res.message || `Published article (${res.canonicalUrl || 'saved'}).`} Moved to "Already posted (Live)".`,
      });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to publish article.');
    } finally {
      setPublishingArticleId(null);
    }
  }

  async function handleCheckLive(articleId: string) {
    setLiveCheckingId(articleId);
    setPubErr(null);
    try {
      const res = await checkArticleLive(articleId);
      showToast({ message: res.message });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Live check failed.');
    } finally {
      setLiveCheckingId(null);
    }
  }

  async function handleSyndicate(articleId: string, target: ArticleSyndicationTarget | 'all', force = false) {
    const key = `${articleId}:${target}`;
    setSyndicatingKey(key);
    setPubErr(null);
    try {
      const res = await syndicateArticle(articleId, target, force);
      showToast({ message: res.message });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Cross-post failed.');
    } finally {
      setSyndicatingKey(null);
    }
  }

  async function handleSyncArticleStats(art: BrandArticle) {
    setStatsBusyId(art.id);
    setPubErr(null);
    try {
      const res = await syncArticleStats(art.brandId, art.id);
      showToast({
        message: res.updatedArticles > 0
          ? `Synced per-site views, likes, comments & clicks for "${art.title}".`
          : `Checked site stats for "${art.title}" (no new remote metrics returned yet).`,
      });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to sync site stats.');
    } finally {
      setStatsBusyId(null);
    }
  }

  async function handleEmailArticleReport(art: BrandArticle) {
    setEmailBusyId(art.id);
    setPubErr(null);
    try {
      const res = await emailArticleCrossPostReport(art.brandId, art.id);
      showToast({ message: res.message || `Sent per-site cross-post report for "${art.title}".` });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to email site report.');
    } finally {
      setEmailBusyId(null);
    }
  }

  function handleCopyKitAndOpen(articleId: string, target: ArticleSyndicationTarget) {
    const art = scoped.find((a) => a.id === articleId);
    const b = visibleBrands.find((item) => item.id === art?.brandId) ?? brand;
    if (!art || !b) return;
    const kit = buildArticleSyndicationKit(art, b, target);
    const textToCopy = target === 'medium' ? kit.canonicalUrl : target === 'pinterest' ? `${kit.trackedUrl}\n\n${kit.summary}` : kit.excerptMarkdown;
    navigator.clipboard?.writeText(textToCopy).catch(() => {});
    window.open(kit.composeUrl, '_blank', 'noopener,noreferrer');
    showToast({
      message:
        target === 'medium'
          ? `Copied article URL for Medium Importer and opened medium.com/p/import.`
          : `Copied ${ARTICLE_SYNDICATION_META[target].label} teaser kit (with UTM link) and opened site.`,
    });
  }

  function handleCreateArticleTeaserPost(articleId: string) {
    const art = scoped.find((a) => a.id === articleId);
    const b = visibleBrands.find((item) => item.id === art?.brandId) ?? brand;
    if (!art || !b) return;
    const baseLink = art.canonicalUrl || `${(b.website || 'https://futurevisioncomputers.com').replace(/\/$/, '')}/blog/${art.slug}`;
    const tracked = buildUtmUrl(baseLink, { brandSlug: b.slug, postId: art.id, platform: 'linkedin' });
    const summary = buildArticleSyndicationKit(art, b, 'linkedin').summary;
    const pinEnabled = Boolean(art.coverImageUrl && b.autoQueueArticlePinterest !== false);
    // Fix 46: Instagram and Pinterest need a picture, so without the cover the teaser goes to LinkedIn and Facebook only.
    const teaserPlatforms = articleTeaserPlatforms(Boolean(art.coverImageUrl), pinEnabled);
    createPost({
      brandId: b.id,
      title: `Article Teaser: ${art.title}`,
      format: 'feed',
      status: 'pending',
      platforms: teaserPlatforms,
      url: tracked,
      searchKeyword: art.targetKeyword,
      ...(art.coverImageUrl ? { imageAltTexts: [`${art.title} — ${art.targetKeyword}`] } : {}),
      instagramCaption: `${art.title}\n\n${summary}\n\nRead full guide via link in bio.`,
      facebookText: `${art.title}\n\n${summary}\n\nRead full guide: ${tracked}`,
      linkedinText: `${art.title}\n\n${summary}\n\nFull breakdown on ${b.name}:`,
      ...(pinEnabled
        ? {
            pinterestTitle: art.title.slice(0, 100),
            pinterestText: `${art.title} (${art.targetKeyword}). ${summary}`,
          }
        : {}),
      firstComment: `Full article & resources: ${tracked}`,
      mediaUrls: art.coverImageUrl ? [art.coverImageUrl] : [],
      rulebookVersion: b.creative.rulebook.version,
      isAiGeneratedImage: false,
    });
    showToast({
      message: `Added social teaser${pinEnabled ? ' + Pinterest Pin' : ''} for "${art.title}" to Approvals.${
        art.coverImageUrl ? '' : ' LinkedIn and Facebook only: add a cover for Instagram.'
      }`,
    });
  }

  async function handleGenerateDailyCliArticle() {
    if (!brand || !cliBridgeOnline) return;
    setDailyBusy(true);
    setPubErr(null);
    try {
      const topicPool =
        brand.dailyArticleTopics && brand.dailyArticleTopics.length > 0
          ? brand.dailyArticleTopics
          : [
              brand.id === 'nerdit'
                ? 'How New AI Tools Help Students Learn Coding & Python Faster'
                : 'New AI Tools Every Student & Working Professional in Surat Should Learn',
            ];
      // Fix 46: compare titles, so a dated "-YYYYMMDD" slug never hides a topic already written.
      const topic = unusedTopicByTitle(topicPool, scoped);
      const drafted = await draftArticleWithCliVisuals(brand.id, {
        title: topic,
        kind: 'career roadmap',
        targetKeyword: topic,
        queueCanvaCover: true,
      });
      const istHHmm = /^\d{2}:\d{2}$/.test(brand.dailyArticleTimeIst || '') ? brand.dailyArticleTimeIst! : '10:00';
      const todayIst = istDayAndTime(new Date().toISOString())?.dateKey || new Date().toISOString().slice(0, 10);
      const slotIso = toIstIsoString(`${todayIst}T${istHHmm}`) || new Date().toISOString();
      createArticle({
        brandId: brand.id,
        title: topic,
        slug: toSlug(topic),
        kind: 'career roadmap',
        targetKeyword: topic,
        secondaryKeywords: drafted.secondaryKeywords,
        researchSources: brand.website ? [{ url: brand.website, quote: `${brand.name} reference` }] : [],
        markdown: drafted.markdown,
        ...(drafted.motionVisuals.length ? { motionVisuals: drafted.motionVisuals } : {}),
        status: 'proposed',
        scheduledPublishAt: slotIso,
        rulebookVersion: brand.creative.rulebook.version,
      });
      showToast({
        message: `Generated "${topic}" via local CLI (${drafted.uploadedGraphsCount} graph/diagram PNGs + 5 related courses) & queued a 16:9 Canva cover request.`,
      });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Local CLI article generation failed.');
    } finally {
      setDailyBusy(false);
    }
  }

  async function handleCrosspostScheduler(mode: 'github' | 'local') {
    if (!brand) return;
    setCrosspostBusy(mode);
    setPubErr(null);
    try {
      if (mode === 'github') {
        const res = await triggerGithubCrosspost(brand.id);
        showToast({ message: res.message });
      } else {
        const latestPublished = scoped.find((a) => a.status === 'published_site' || a.status === 'syndicated');
        const res = await triggerLocalArticlePoster(
          latestPublished
            ? {
                slug: latestPublished.slug,
                title: latestPublished.title,
                canonicalUrl: latestPublished.canonicalUrl,
                brandId: brand.id,
                brandName: brand.name,
              }
            : { brandId: brand.id, brandName: brand.name },
        );
        showToast({ message: res.message });
      }
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Cross-post trigger failed.');
    } finally {
      setCrosspostBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="flex items-center gap-3.5">
          <BrandAvatar brand={brand} size="lg" />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Articles</h1>
            <p className="mt-0.5 text-sm text-slate-600">
              Long-form guides for your brand blog. Website connections live in Settings → Website for articles.
            </p>
          </div>
        </div>

        {can('propose_draft', brand.id) && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoGenOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
            >
              <Sparkles className="h-4 w-4" /> Auto-generate article
            </button>
            <span className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={openNewArticleDrawer}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" /> New article
              </button>
              <InfoTip helpId="articles.new" label="New article" visible={showHelpIcons} />
            </span>
          </div>
        )}
      </div>

      {pubErr && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-sm font-semibold text-rose-900">
          {pubErr}
        </div>
      )}

      {/* Daily Auto-Article & Developer Tools Collapsible Bar */}
      <div className="rounded-3xl border border-stone-200 bg-stone-50 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarClock className="h-4 w-4 text-teal-700" />
            <span className="text-sm font-extrabold text-slate-900">Daily Auto-Article Schedule</span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                brand.autoGenerateDailyArticle ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-200 text-slate-700'
              }`}
            >
              {brand.autoGenerateDailyArticle ? `Auto-daily ON · ${brand.dailyArticleTimeIst || '10:00'} IST` : 'Auto-daily OFF'}
            </span>
          </div>
          <span className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setShowAdvancedTools((v) => !v)}
              className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-100"
            >
              {showAdvancedTools ? 'Hide Auto & PC Tools' : 'Auto-Daily & PC Tools'}
            </button>
            <InfoTip helpId="articles.advancedTools" label="Auto-daily & developer tools" visible={showHelpIcons} />
          </span>
        </div>

        {showAdvancedTools && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-3">
            <p className="text-xs text-slate-600">
              Creates 1 daily proposal for approval, auto-publishes &amp; cross-posts when approved via{' '}
              <span className="font-semibold text-slate-800">{brand.githubActionsRepo || 'futurevisioncomputers/nerdit-cloud-poster'}</span>.
            </p>
            {can('propose_draft', brand.id) && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={dailyBusy || !cliBridgeOnline}
                  onClick={() => void handleGenerateDailyCliArticle()}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-45"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  {dailyBusy ? 'Generating…' : cliBridgeOnline ? 'Generate Daily via CLI (+ Graphs)' : 'CLI Daily (Offline)'}
                </button>
                {can('publish_article', brand.id) && (
                  <>
                    <button
                      type="button"
                      disabled={crosspostBusy === 'github'}
                      onClick={() => void handleCrosspostScheduler('github')}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
                    >
                      <Share2 className="h-3.5 w-3.5 text-teal-700" />
                      {crosspostBusy === 'github' ? 'Dispatching…' : 'Run GitHub Cross-Post'}
                    </button>
                    {brand.websiteCms.type === 'nerdit_firestore' && (
                      <>
                        <button
                          type="button"
                          disabled={crosspostBusy === 'local' || !cliBridgeOnline}
                          title={cliBridgeOnline ? 'Run local NERDIT browser poster (WordPress, Blogger, Tumblr, Medium, Pinterest)' : 'Start Local CLI Bridge to run local poster'}
                          onClick={() => void handleCrosspostScheduler('local')}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-45"
                        >
                          <Terminal className="h-3.5 w-3.5 text-teal-700" />
                          {crosspostBusy === 'local' ? 'Starting…' : cliBridgeOnline ? 'Run Local Poster' : 'Local Poster (Offline)'}
                        </button>
                        <label
                          title="When on and the Local CLI Bridge is running, the Local Poster starts once a NerdIT article is live"
                          className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
                            autoRunLocalPosterOnPublish
                              ? 'border-teal-300 bg-teal-50 text-teal-900'
                              : 'border-stone-300 bg-white text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={autoRunLocalPosterOnPublish}
                            onChange={(e) => setAutoRunLocalPosterOnPublish(e.target.checked)}
                          />
                          Auto when live
                        </label>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Multi-Filter Focus Panel for Articles */}
      <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">1. Article Stage</span>
            <InfoTip helpId="articles.focusFilter" label="Articles focus mode" visible={showHelpIcons} />
          </div>
          {articleStageFilter === 'focus' && liveArticlesCount > 0 && (
            <button
              type="button"
              onClick={() => setArticleStageFilter('live')}
              className="text-xs font-bold text-teal-800 hover:underline"
            >
              Hiding {liveArticlesCount} already live article(s) · View live
            </button>
          )}
        </div>

        <div role="tablist" aria-label="Filter articles by status" className="flex flex-wrap gap-2">
          {ARTICLE_STAGE_FILTERS.map((f) => {
            const count = scoped.filter((a) => matchesArticleStage(a, f.id)).length;
            const active = articleStageFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setArticleStageFilter(f.id)}
                className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                    active ? 'bg-teal-400 text-slate-950' : 'bg-stone-100 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-stone-100 pt-3.5">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
            More filters
            <InfoTip helpId="articles.typeFilter" label="Article type & media filter" visible={showHelpIcons} />
          </span>

          <select
            aria-label="Filter by article type"
            value={articleTypeFilter}
            onChange={(e) => setArticleTypeFilter(e.target.value)}
            className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
          >
            <option value="all">All article types</option>
            <option value="buying guide">Buying / Product Guide</option>
            <option value="how-to guide">How-To Guide</option>
            <option value="career roadmap">Career Roadmap</option>
            <option value="lookbook story">Lookbook Story</option>
          </select>

          <select
            aria-label="Filter by media readiness"
            value={articleMediaFilter}
            onChange={(e) => setArticleMediaFilter(e.target.value as ArticleMediaFilter)}
            className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
          >
            <option value="all">All readiness</option>
            <option value="ready">Ready (Cover + Images)</option>
            <option value="missing_media">Missing cover or images</option>
            <option value="needs_writing">Needs writing (too short)</option>
          </select>

          <input
            type="search"
            aria-label="Search articles"
            placeholder="Search article title or keyword…"
            value={articleSearch}
            onChange={(e) => setArticleSearch(e.target.value)}
            className="min-h-10 min-w-52 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
          />

          {hasArticleFilterOverrides && (
            <button
              type="button"
              onClick={() => {
                setArticleStageFilter('focus');
                setArticleTypeFilter('all');
                setArticleMediaFilter('all');
                setArticleSearch('');
              }}
              className="min-h-10 rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-100"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Filtered Article List */}
      <div className="space-y-4">
        {filteredArticles.map((art) => {
          const artBrand = visibleBrands.find((b) => b.id === art.brandId);
          const linkEntry = backlinkInput[art.id] ?? { target: artBrand?.articleTargets[0] ?? 'medium', url: '' };
          const embeddedCount = extractMarkdownImages(art.markdown).length;
          // Fix 44: copies, teasers and backlinks use the article's URL, so they wait until it is live.
          const isLive = art.status === 'published_site' || art.status === 'syndicated';
          // Fix 53: cover + at least 2 animated pictures before approve/publish.
          const picturesReady = articlePicturesReady(art);
          const motionCount = articleMotionCount(art);
          // Fix 53 part 5: its cover job found Canva not connected; it is made once Canva is signed in.
          const coverWaitingForCanva =
            !art.coverImageUrl &&
            designRequests.some(
              (r) => r.status === 'waiting_for_canva' && r.kind === 'article_cover' && r.articleId === art.id,
            );
          const editableCopies = Object.entries(art.syndicationMeta ?? {}).filter(
            ([t, e]) => e?.status === 'posted' && Boolean(e.externalId) && UPDATABLE_TARGETS.includes(t as ArticleSyndicationTarget),
          ).length;
          return (
            <div key={art.id} className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-wrap items-start gap-4">
                  {art.coverImageUrl ? (
                    <img
                      src={art.coverImageUrl}
                      alt={`${art.title} cover`}
                      className="h-20 w-36 shrink-0 rounded-2xl border border-stone-200 object-cover"
                    />
                  ) : (
                    <div className="flex h-20 w-36 shrink-0 flex-col items-center justify-center rounded-2xl border border-dashed border-amber-300 bg-amber-50 px-2 text-center text-[11px] font-bold text-amber-800">
                      <ImagePlus className="mb-1 h-4 w-4" />
                      No cover 16:9
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {artBrand && <BrandAvatar brand={artBrand} size="sm" />}
                      {artBrand && <span className="text-xs font-extrabold text-slate-700">{artBrand.name}</span>}
                      <span className="rounded-full bg-teal-50 px-3 py-0.5 text-xs font-bold text-teal-800">{art.kind}</span>
                      <span
                        className={`rounded-full px-3 py-0.5 text-xs font-bold capitalize ${
                          art.status === 'waiting_live' ? 'bg-amber-100 text-amber-900' : 'bg-sky-100 text-sky-900'
                        }`}
                      >
                        {art.status === 'waiting_live' ? 'Waiting to go live' : art.status.replace(/_/g, ' ')}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          art.coverImageUrl ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {art.coverImageUrl ? 'Cover ✓' : 'Cover missing'} · {embeddedCount} body img
                      </span>
                      {!picturesReady && !isLive && art.status !== 'waiting_live' && (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                          Waiting for pictures
                        </span>
                      )}
                      {coverWaitingForCanva && (
                        <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-900">
                          Waiting for Canva
                        </span>
                      )}
                      {art.needsWriting && (
                        <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-900">
                          Too short · Needs writing
                        </span>
                      )}
                      {art.scheduledPublishAt && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                          <CalendarClock className="h-3 w-3" />
                          {new Date(art.scheduledPublishAt).toLocaleString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}{' '}
                          IST
                        </span>
                      )}
                    </div>
                    <h2 className="text-lg font-extrabold text-slate-900">{art.title}</h2>
                    <p className="text-xs text-slate-500">Keyword: {art.targetKeyword}</p>
                    <p className="text-xs text-slate-500">{`Made ${madeOnLabel(art.createdAt)} · ${madeByLabel(art)}`}</p>
                    {coverMakerNote(art) && <p className="text-xs font-semibold text-amber-800">{coverMakerNote(art)}</p>}
                    {(() => {
                      const coverIssue = articleCoverIssue(art, designRequests);
                      return coverIssue ? (
                        <p className="text-xs font-semibold text-amber-800">{coverIssue}</p>
                      ) : null;
                    })()}
                    {art.canonicalUrl && (
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                        <Globe className="h-4 w-4" /> Canonical: {art.canonicalUrl}
                      </p>
                    )}
                    {art.status === 'waiting_live' && (
                      <p className="text-xs font-medium text-amber-800">
                        {artBrand?.websiteCms.type === 'nerdit_firestore'
                          ? 'Publish it in the NERDIT admin. Copies start when the page is live.'
                          : 'The website is updating. Copies start when the page is live.'}
                        {art.liveCheckResult ? ` Last check: ${art.liveCheckResult}` : ''}
                        {art.liveCheckedAt
                          ? ` (${new Date(art.liveCheckedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST)`
                          : ''}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewArticle(art)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
                  >
                    <Eye className="h-4 w-4 text-teal-700" /> Preview
                  </button>
                  {can('propose_draft', art.brandId) && (
                    <button
                      type="button"
                      onClick={() => openEditArticleDrawer(art)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
                    >
                      <Edit3 className="h-4 w-4" /> Edit &amp; images
                    </button>
                  )}
                  {can('propose_draft', art.brandId) && cliBridgeOnline && motionCount < MIN_ARTICLE_VISUALS && (
                    <button
                      type="button"
                      disabled={illustratingId === art.id}
                      onClick={() => void handleIllustrateExistingArticle(art)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-sm font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                    >
                      <Wand2 className="h-4 w-4 text-teal-700" />
                      {illustratingId === art.id ? 'Drawing…' : 'Make pictures'}
                    </button>
                  )}
                  {can('propose_draft', art.brandId) && !art.coverImageUrl && !isLive && (
                    coverJobNeeded(art, designRequests) ? (
                      <button
                        type="button"
                        onClick={() => void handleMakeCover(art)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-bold text-amber-900 hover:bg-amber-100"
                      >
                        <ImagePlus className="h-4 w-4" /> Make cover
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-sm font-bold text-stone-500"
                      >
                        <ImagePlus className="h-4 w-4" /> Cover queued
                      </button>
                    )
                  )}
                  {can('publish_article', art.brandId) && (art.status === 'draft' || art.status === 'proposed') && (
                    <button
                      type="button"
                      onClick={() => handleApproveArticle(art)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white"
                    >
                      <Check className="h-4 w-4" /> Approve
                    </button>
                  )}
                  {can('publish_article', art.brandId) &&
                    artBrand?.websiteCms.type !== 'none' &&
                    !isLive &&
                    art.status !== 'waiting_live' && (
                      <button
                        type="button"
                        disabled={publishingArticleId === art.id}
                        onClick={() => void handlePublishArticle(art.id)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        <Globe className="h-4 w-4" />
                        {publishingArticleId === art.id ? 'Publishing…' : 'Publish to website'}
                      </button>
                    )}
                  {can('publish_article', art.brandId) && art.status === 'waiting_live' && (
                    <button
                      type="button"
                      disabled={liveCheckingId === art.id}
                      onClick={() => void handleCheckLive(art.id)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      <RefreshCw className="h-4 w-4" />
                      {liveCheckingId === art.id ? 'Checking…' : 'Check if live'}
                    </button>
                  )}
                  {can('publish_article', art.brandId) && (
                    <button
                      type="button"
                      title={`Delete ${art.title}`}
                      onClick={() => setConfirmDeleteArticle(art)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-bold text-rose-800 hover:bg-rose-100"
                    >
                      <Trash2 className="h-4 w-4" /> Delete
                    </button>
                  )}
                </div>
              </div>

              <div className="border-t border-stone-100 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Auto Cross-Post &amp; Backlinks
                  </p>
                  {!isLive && (
                    <p className="text-xs font-medium text-slate-500">Copies start after the article is live on the website.</p>
                  )}
                  {can('publish_article', art.brandId) && isLive && (
                    <div className="flex flex-wrap items-center gap-2">
                      {editableCopies > 0 && (
                        <button
                          type="button"
                          disabled={syndicatingKey === `${art.id}:all`}
                          onClick={() => void handleSyndicate(art.id, 'all', true)}
                          title="Edit every copy Brand Studio posted, in place, with the article's current text"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {syndicatingKey === `${art.id}:all` ? 'Updating…' : `Update all copies (${editableCopies})`}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={syndicatingKey === `${art.id}:all`}
                        onClick={() => void handleSyndicate(art.id, 'all')}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {syndicatingKey === `${art.id}:all` ? 'Cross-posting…' : 'Cross-post all API sites'}
                      </button>
                      {isLive && (
                        <>
                          <button
                            type="button"
                            disabled={statsBusyId === art.id}
                            onClick={() => void handleSyncArticleStats(art)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-50 disabled:opacity-50"
                          >
                            <BarChart3 className="h-3.5 w-3.5 text-teal-700" />
                            {statsBusyId === art.id ? 'Syncing…' : 'Sync Site Stats'}
                          </button>
                          <button
                            type="button"
                            disabled={emailBusyId === art.id}
                            onClick={() => void handleEmailArticleReport(art)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-50 disabled:opacity-50"
                          >
                            <Mail className="h-3.5 w-3.5 text-teal-700" />
                            {emailBusyId === art.id ? 'Emailing…' : 'Email Site Report'}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCreateArticleTeaserPost(art.id)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-50"
                      >
                        <Share2 className="h-3.5 w-3.5 text-teal-700" />
                        Create social teaser
                      </button>
                    </div>
                  )}
                </div>

                {/* Target Matrix matching NERDIT Article Poster workflow (API-capable PR & syndication sites) */}
                <div className="grid gap-2 sm:grid-cols-2">
                  {filterSupportedArticleTargets([
                    ...(artBrand?.articleTargets ?? []),
                    ...(Object.keys(art.syndicationLinks ?? {}) as ArticleSyndicationTarget[]),
                  ])
                    // Fix 26: only the sites this brand is offered; a copy already posted elsewhere keeps its row.
                    .filter((t) => (artBrand ? articleSitesFor(artBrand).includes(t) : true) || Boolean(art.syndicationLinks?.[t]))
                    .map((t) => {
                    const meta = ARTICLE_SYNDICATION_META[t];
                    const liveUrl = art.syndicationLinks?.[t];
                    const siteMeta = art.syndicationMeta?.[t];
                    const siteStats = siteMeta?.stats;
                    // Medium with no API key is posted with Medium Import: shown as that, never as Failed.
                    const useMediumImport = !liveUrl && mediumImportOnly(t, siteMeta);
                    const siteFailed = !liveUrl && siteMeta?.status === 'failed' && !useMediumImport;
                    const sitePendingLocal = !liveUrl && siteMeta?.status === 'pending_local_chrome';
                    const sitePosting = !liveUrl && siteMeta?.status === 'posting';
                    const socialConnected =
                      (t === 'linkedin' || t === 'pinterest') &&
                      Boolean(connections[art.brandId]?.some((c) => c.platform === t && c.connected));
                    const apiConfigured =
                      Boolean(artBrand?.syndicationTargets?.[t]?.configured) ||
                      socialConnected;
                    const ghConfigured =
                      (t === 'hashnode' || t === 'gist') && Boolean(artBrand?.githubActionsRepo);
                    const rowBusy = syndicatingKey === `${art.id}:${t}`;
                    const canUpdateInPlace = Boolean(
                      liveUrl && apiConfigured && siteMeta?.externalId && UPDATABLE_TARGETS.includes(t),
                    );
                    const statsChips = [
                      typeof siteStats?.views === 'number' ? `${siteStats.views} views` : '',
                      typeof siteStats?.likes === 'number' ? `${siteStats.likes} likes` : '',
                      typeof siteStats?.comments === 'number' ? `${siteStats.comments} comments` : '',
                      typeof siteStats?.clicks === 'number' ? `${siteStats.clicks} clicks` : '',
                    ].filter(Boolean);
                    return (
                      <div
                        key={t}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-900">{meta?.label || t}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                liveUrl
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : siteFailed
                                    ? 'bg-rose-100 text-rose-800'
                                    : sitePosting || sitePendingLocal || useMediumImport
                                      ? 'bg-amber-100 text-amber-800'
                                      : apiConfigured
                                        ? 'bg-teal-100 text-teal-800'
                                        : ghConfigured
                                          ? 'bg-sky-100 text-sky-800'
                                          : 'bg-stone-200 text-slate-700'
                              }`}
                            >
                              {liveUrl
                                ? '✓ Posted'
                                : useMediumImport
                                  ? 'Use Medium Import'
                                  : siteFailed
                                  ? 'Failed'
                                  : sitePosting
                                    ? 'Posting…'
                                    : sitePendingLocal
                                    ? 'Local Chrome'
                                    : apiConfigured
                                      ? 'API Ready'
                                      : ghConfigured
                                        ? 'Cloud Action'
                                        : 'Setup API'}
                            </span>
                          </div>
                          {statsChips.length > 0 && (
                            <p className="mt-0.5 text-[10px] font-semibold text-teal-800">
                              {statsChips.join(' · ')}
                            </p>
                          )}
                          {(siteFailed || liveUrl) && siteMeta?.error && (
                            <p className="mt-0.5 truncate text-[10px] font-medium text-rose-700" title={siteMeta.error}>
                              {siteMeta.error}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {liveUrl ? (
                            <>
                              <a
                                href={liveUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-bold text-teal-800 border border-stone-200 hover:bg-stone-100"
                              >
                                View <ExternalLink className="h-3 w-3" />
                              </a>
                              {canUpdateInPlace && can('publish_article', art.brandId) && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => void handleSyndicate(art.id, t, true)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 font-bold text-slate-700 hover:bg-stone-100 disabled:opacity-50"
                                >
                                  {rowBusy ? 'Updating…' : 'Update copy'}
                                </button>
                              )}
                            </>
                          ) : (
                            can('publish_article', art.brandId) &&
                            isLive &&
                            !sitePosting && (
                              <>
                                {apiConfigured && (
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => void handleSyndicate(art.id, t)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                                  >
                                    {rowBusy ? 'Posting…' : 'Post copy'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleCopyKitAndOpen(art.id, t)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 font-bold text-slate-700 hover:bg-stone-100"
                                >
                                  <Copy className="h-3 w-3" />
                                  {t === 'medium' ? 'Medium Import' : 'Copy kit'}
                                </button>
                              </>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {can('publish_article', art.brandId) && isLive && (
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <InfoTip helpId="articles.syndication" label="Syndicated backlink log" visible={showHelpIcons} />
                    <select
                      aria-label={`Syndication site for ${art.title}`}
                      value={linkEntry.target}
                      onChange={(e) =>
                        setBacklinkInput((p) => ({
                          ...p,
                          [art.id]: { ...linkEntry, target: e.target.value as ArticleSyndicationTarget },
                        }))
                      }
                      className="rounded-xl border border-stone-300 px-3 py-2 font-semibold"
                    >
                      {filterSupportedArticleTargets(artBrand?.articleTargets).map(
                        (t) => (
                          <option key={t} value={t}>
                            {ARTICLE_SYNDICATION_META[t]?.label || t}
                          </option>
                        ),
                      )}
                    </select>
                    <input
                      placeholder={HELP_TEXT['articles.syndication'].placeholder}
                      value={linkEntry.url}
                      onChange={(e) => setBacklinkInput((p) => ({ ...p, [art.id]: { ...linkEntry, url: e.target.value } }))}
                      className="min-w-60 flex-1 rounded-xl border border-stone-300 px-3.5 py-2"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!linkEntry.url.trim()) return;
                        addSyndicationLink(art.id, linkEntry.target, linkEntry.url);
                        setBacklinkInput((p) => ({ ...p, [art.id]: { ...linkEntry, url: '' } }));
                        showToast({ message: `Logged ${linkEntry.target} backlink.` });
                      }}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-bold text-white"
                    >
                      <Plus className="h-4 w-4" /> Log backlink
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {filteredArticles.length === 0 && (
          <EmptyStateCard
            icon={<FileText className="h-6 w-6" />}
            title={scoped.length === 0 ? 'No articles yet' : 'No articles match these filters'}
            description={
              scoped.length === 0
                ? 'Write guides, roadmaps, or lookbook stories to publish to your brand blog.'
                : articleStageFilter === 'focus' && liveArticlesCount > 0
                  ? `${liveArticlesCount} already live article(s) are hidden in Focus mode.`
                  : 'Try clearing or widening your stage, type, or readiness filters.'
            }
            actionLabel={
              scoped.length > 0 && hasArticleFilterOverrides
                ? 'Reset filters'
                : scoped.length > 0 && articleStageFilter === 'focus' && liveArticlesCount > 0
                  ? 'View already live articles'
                  : can('propose_draft', brand.id)
                    ? 'New article'
                    : undefined
            }
            onAction={
              scoped.length > 0 && hasArticleFilterOverrides
                ? () => {
                    setArticleStageFilter('focus');
                    setArticleTypeFilter('all');
                    setArticleMediaFilter('all');
                    setArticleSearch('');
                  }
                : scoped.length > 0 && articleStageFilter === 'focus' && liveArticlesCount > 0
                  ? () => setArticleStageFilter('live')
                  : can('propose_draft', brand.id)
                    ? openNewArticleDrawer
                    : undefined
            }
          />
        )}
      </div>

      {/* Article Editor Drawer */}
      <SlideOverDrawer
        open={editorOpen}
        title={editingArticleId ? `Edit article & visuals — ${brand.name}` : `New article — ${brand.name}`}
        subtitle={`Current words: ${wordCount} · ${editorEmbeddedImages.length} inline image(s) (Rulebook: ${brand.creative.rulebook.articles.minWords}–${brand.creative.rulebook.articles.maxWords || '∞'} words)`}
        onClose={() => {
          setEditorOpen(false);
          setEditingArticleId(null);
        }}
      >
        <form onSubmit={submitDraft} className="space-y-5">
          <div className="flex flex-wrap justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setPreviewArticle({
                  id: editingArticleId || 'draft-preview',
                  brandId: brand.id,
                  title: title.trim() || 'Untitled Article Preview',
                  slug: toSlug(title || 'untitled-article'),
                  kind,
                  targetKeyword: targetKeyword.trim() || title.trim() || brand.industryLabel,
                  secondaryKeywords: [],
                  researchSources: [],
                  ...(coverImageUrl.trim() ? { coverImageUrl: coverImageUrl.trim() } : {}),
                  markdown: markdown.trim() || `# ${title.trim() || 'Article Preview'}\n\nAdd body text and images to preview.`,
                  status: 'proposed',
                  syndicationLinks: {},
                  createdBy: 'preview',
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                })
              }
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-50"
            >
              <Eye className="h-3.5 w-3.5 text-teal-700" />
              Preview draft
            </button>
            <button
              type="button"
              disabled={cliBusy}
              onClick={() => void draftArticleViaCli()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-50 disabled:opacity-45"
            >
              <Wand2 className="h-3.5 w-3.5 text-teal-700" />
              {cliBusy ? 'Writing…' : cliBridgeOnline ? 'Write with AI' : 'Write with AI (Offline)'}
            </button>
          </div>
          {cliMsg && <p className="rounded-xl bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-900">{cliMsg}</p>}

          <Field label="Article title" helpId="articles.title" showHelpIcons={showHelpIcons}>
            <input
              required
              placeholder={HELP_TEXT['articles.title'].placeholder}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Article type" helpId="articles.kind" showHelpIcons={showHelpIcons}>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
              >
                <option value="buying guide">Buying / Product Guide</option>
                <option value="how-to guide">How-To Guide</option>
                <option value="career roadmap">Career Roadmap</option>
                <option value="lookbook story">Lookbook / Trend Story</option>
              </select>
            </Field>

            <Field label="Target SEO keyword" helpId="articles.keyword" showHelpIcons={showHelpIcons}>
              <input
                placeholder={HELP_TEXT['articles.keyword'].placeholder}
                value={targetKeyword}
                onChange={(e) => setTargetKeyword(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
              />
            </Field>
          </div>

          {/* 16:9 Cover Image + Canva Helper */}
          <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800">Article cover image (16:9)</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleQueueCanvaCover()}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-teal-800"
                >
                  <Sparkles className="h-3 w-3" /> Queue Canva Cover
                </button>
                <button
                  type="button"
                  onClick={handleCopyCoverBriefAndOpenCanva}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-stone-100"
                >
                  <Copy className="h-3 w-3" /> Copy cover brief &amp; open Canva
                </button>
              </div>
            </div>
            {coverImageUrl && (
              <div className="overflow-hidden rounded-xl border border-stone-200 bg-white aspect-video">
                <img src={coverImageUrl} alt="Article cover preview" className="h-full w-full object-cover" />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="url"
                aria-label="Cover image URL"
                placeholder="Paste cover image HTTPS URL or upload file"
                value={coverImageUrl}
                onChange={(e) => setCoverImageUrl(e.target.value)}
                className="min-w-48 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
              />
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800">
                <Upload className="h-3.5 w-3.5" />
                {uploadingImage ? 'Uploading…' : 'Upload cover'}
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Upload article cover image"
                  onChange={(e) => void handleCoverUpload(e)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Related Illustrations / Body Visuals */}
          <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
            <p className="text-xs font-extrabold text-slate-800">
              Related diagrams &amp; body images ({editorEmbeddedImages.length} inserted)
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                placeholder="Image caption / alt text (e.g. RAG pipeline flow)"
                value={bodyImageAlt}
                onChange={(e) => setBodyImageAlt(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
              />
              <input
                type="url"
                placeholder="Paste image HTTPS URL"
                value={bodyImageUrl}
                onChange={(e) => setBodyImageUrl(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={cliBusy || !cliBridgeOnline}
                onClick={() => void handleIllustrateEditorDraft()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45"
              >
                <Wand2 className="h-3.5 w-3.5 text-teal-400" />
                {cliBusy ? 'Generating SVG/Graphs…' : cliBridgeOnline ? 'Generate SVG / Graphs (Plugin)' : 'Plugin Visuals (Offline)'}
              </button>
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-100">
                <FileText className="h-3.5 w-3.5 text-teal-700" />
                Import pack (placements.json + PNG/SVG)
                <input
                  type="file"
                  multiple
                  accept=".json,.png,.jpg,.jpeg,.webp,.svg,image/*"
                  aria-label="Import NERDIT illustrator pack"
                  onChange={(e) => void handleImportArticlePack(e)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={handleInsertBodyImageUrl}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-100"
              >
                <ImagePlus className="h-3.5 w-3.5 text-teal-700" /> Insert image URL into Markdown
              </button>
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800">
                <Upload className="h-3.5 w-3.5" /> Upload &amp; insert diagram
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Upload article body image"
                  onChange={(e) => void handleBodyImageUpload(e)}
                  className="hidden"
                />
              </label>
            </div>
            {editorEmbeddedImages.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {editorEmbeddedImages.map((img, idx) => (
                  <div key={`${img.url}-${idx}`} className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white p-1.5 text-[11px]">
                    <img src={img.url} alt={img.alt} className="h-10 w-14 rounded-lg object-cover" />
                    <span className="max-w-36 truncate font-semibold text-slate-700">{img.alt}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Field label="Article body (Markdown)" helpId="articles.markdown" showHelpIcons={showHelpIcons}>
            <textarea
              rows={8}
              placeholder={HELP_TEXT['articles.markdown'].placeholder}
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              className="w-full rounded-2xl border border-stone-300 p-3.5 leading-relaxed"
            />
          </Field>

          {title && draftEval.softWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {draftEval.softWarnings.join(' ')}
            </div>
          )}

          <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4 space-y-2">
            <p className="text-xs font-extrabold text-slate-800">
              Scheduled Auto-Publish Date &amp; Time (IST)
            </p>
            <p className="text-[11px] text-slate-500">
              Optional. Once approved, the 15-minute scheduler publishes &amp; cross-posts automatically at this time.
            </p>
            <ScheduleDateTimePicker
              value={scheduledPublishAtLocal}
              onChange={setScheduledPublishAtLocal}
              bestTimes={[brand.dailyArticleTimeIst || '10:00']}
              accessibleLabel="Scheduled publish date and time (IST)"
            />
          </div>

          <button
            type="submit"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Sparkles className="h-4 w-4" /> {editingArticleId ? 'Save article changes' : 'Submit article for approval'}
          </button>
        </form>
      </SlideOverDrawer>

      {previewArticle && (
        <ArticlePreviewModal
          article={previewArticle}
          brand={visibleBrands.find((b) => b.id === previewArticle.brandId) ?? brand}
          canApproveOrPublish={can('publish_article', previewArticle.brandId)}
          publishing={publishingArticleId === previewArticle.id}
          onApprove={() => handleApproveArticle(previewArticle)}
          onPublish={() => void handlePublishArticle(previewArticle.id)}
          onEditVisuals={
            previewArticle.id === 'draft-preview' || !can('propose_draft', previewArticle.brandId)
              ? undefined
              : () => openEditArticleDrawer(previewArticle)
          }
          onClose={() => setPreviewArticle(null)}
        />
      )}

      {autoGenOpen && <AutoGenerateModal defaultIncludeArticle onClose={() => setAutoGenOpen(false)} />}

      <ConfirmDialog
        open={Boolean(confirmDeleteArticle)}
        tone="danger"
        title="Delete this article permanently?"
        message={
          confirmDeleteArticle
            ? `Permanently delete "${confirmDeleteArticle.title}" from Brand Studio? This removes the draft/scheduled article and its tracked site matrix, and cannot be undone.`
            : ''
        }
        confirmLabel="Yes, delete article"
        onCancel={() => setConfirmDeleteArticle(null)}
        onConfirm={() => {
          if (!confirmDeleteArticle) return;
          const victim = confirmDeleteArticle;
          setConfirmDeleteArticle(null);
          deleteArticle(victim.id);
          showToast({ message: `Deleted article "${victim.title}".` });
        }}
      />
    </div>
  );
}
