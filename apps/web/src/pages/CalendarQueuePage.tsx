import { useMemo, useState } from 'react';
import {
  SOCIAL_PLATFORMS,
  evaluateSocialPostRules,
  resolvePlatformPostUrl,
  shouldRouteToManualQueue,
  madeByLabel,
  madeOnLabel,
  missingMediaError,
  toIstDatetimeLocalValue,
  toIstIsoString,
  type SocialFormat,
  type SocialPlatform,
  type SocialPost,
  type SocialPostStatus,
} from '@brand-studio/shared';
import {
  CalendarClock,
  CalendarDays,
  Check,
  ExternalLink,
  CalendarCheck,
  Hand,
  ImageOff,
  Layers,
  Link2,
  List,
  MoreHorizontal,
  PackagePlus,
  PauseCircle,
  Pencil,
  RotateCcw,
  Send,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import AutoGenerateModal from '../components/AutoGenerateModal';
import PluginPackImporterModal from '../components/PluginPackImporterModal';
import { PLATFORM_DISPLAY_META, SocialPlatformIcon, TargetPlatformRow } from '../components/SocialPlatformBadge';
import { SocialFeedMockup, SocialMediaFrame } from '../components/SocialPostPreview';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { ScheduleDateTimePicker, istDateKeyOffset, istMonthKeyOffset, openNativePicker } from '../components/ui/DateTimeControls';
import { InfoTip } from '../components/ui/InfoTip';
import { ConfirmDialog, EmptyStateCard, SlideOverDrawer } from '../components/ui/StudioControls';
import { StatusChip, formatHumanSchedule } from '../components/ui/StudioStatus';
import { useStudio } from '../context/StudioContext';
import { approveLabel, approvedToast, scheduleLine } from '../utils/postActions';
import { HELP_TEXT } from '../help/helpText';

type CalendarViewMode = 'list' | 'week' | 'month';
type PostStatusFilter = 'focus' | 'pending' | 'scheduled' | 'manual_queue' | 'needs_fix' | 'posted' | 'skipped' | 'all';
type PostDateFilter = 'all' | 'today' | 'next_7' | 'month';

const STATUS_FILTERS: { id: PostStatusFilter; label: string }[] = [
  { id: 'focus', label: 'Ready & Upcoming' },
  { id: 'pending', label: 'Waiting for approval' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'manual_queue', label: 'Post by hand' },
  { id: 'needs_fix', label: 'Needs fix' },
  { id: 'posted', label: 'Already posted' },
  { id: 'skipped', label: 'Skipped' },
  { id: 'all', label: 'All' },
];

const FORMAT_CHIPS: { id: 'all' | SocialFormat; label: string }[] = [
  { id: 'all', label: 'All formats' },
  { id: 'reel', label: 'Reels only' },
  { id: 'carousel', label: 'Carousels' },
  { id: 'feed', label: 'Pictures' },
  { id: 'story', label: 'Stories' },
];

export default function CalendarQueuePage() {
  const {
    allBrands,
    activeBrand,
    connections,
    posts,
    designRequests,
    cliBridgeOnline,
    can,
    showHelpIcons,
    showToast,
    approvePost,
    generateDailyPost,
    processDesignRequestWithPc,
    dismissDesignRequest,
    updatePost,
    publishPostNow,
    resolveStartedPlatform,
    skipPost,
    restorePost,
    deletePost,
    startEditingPost,
    setActiveTab,
  } = useStudio();

  const [viewMode, setViewMode] = useState<CalendarViewMode>('list');
  const [calendarMonth, setCalendarMonth] = useState(() => istMonthKeyOffset(0));
  const [drawerRescheduleAt, setDrawerRescheduleAt] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | SocialPlatform>('all');
  const [formatFilter, setFormatFilter] = useState<'all' | SocialFormat>('all');
  const [dateFilter, setDateFilter] = useState<PostDateFilter>('all');
  const [filterMonth, setFilterMonth] = useState(() => istMonthKeyOffset(0));
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PostStatusFilter>('focus');
  const [bulkApproving, setBulkApproving] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [resolvingKey, setResolvingKey] = useState<string | null>(null);
  const [manualPostIds, setManualPostIds] = useState<Record<string, string>>({});
  const [publishErr, setPublishErr] = useState<string | null>(null);
  const [showPackImporter, setShowPackImporter] = useState(false);
  const [showAutoGenerate, setShowAutoGenerate] = useState(false);
  const [dailyPostBusy, setDailyPostBusy] = useState(false);
  const [designReqBusyId, setDesignReqBusyId] = useState<string | null>(null);
  const [designReqStep, setDesignReqStep] = useState('');

  const waitingDesignRequests = useMemo(
    () =>
      designRequests.filter(
        (d) => (d.status === 'waiting_for_pc' || d.status === 'in_progress') && (!activeBrand || d.brandId === activeBrand.id),
      ),
    [designRequests, activeBrand],
  );

  const [confirmAction, setConfirmAction] = useState<{
    type: 'publish' | 'skip' | 'delete';
    post: SocialPost;
  } | null>(null);

  const brandScoped = useMemo(
    () => posts.filter((p) => !activeBrand || p.brandId === activeBrand.id),
    [posts, activeBrand],
  );

  const postedCount = useMemo(
    () => brandScoped.filter((p) => p.status === 'posted').length,
    [brandScoped],
  );

  function matchesStatus(post: SocialPost, filter: PostStatusFilter): boolean {
    if (filter === 'all') return true;
    if (filter === 'focus') return post.status !== 'posted' && post.status !== 'skipped';
    if (filter === 'needs_fix') return post.status === 'failed' || post.status === 'partial';
    return post.status === filter;
  }

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayKey = istDateKeyOffset(0);
    const weekEndKey = istDateKeyOffset(7);
    return brandScoped.filter((p) => {
      if (!matchesStatus(p, statusFilter)) return false;
      if (platformFilter !== 'all' && !p.platforms.includes(platformFilter)) return false;
      if (formatFilter !== 'all' && p.format !== formatFilter) return false;
      if (dateFilter !== 'all') {
        const postDateKey = toIstDatetimeLocalValue(p.scheduledAt || p.createdAt).slice(0, 10);
        if (dateFilter === 'today' && postDateKey !== todayKey) return false;
        if (dateFilter === 'next_7' && (postDateKey < todayKey || postDateKey > weekEndKey)) return false;
        if (dateFilter === 'month' && postDateKey.slice(0, 7) !== filterMonth) return false;
      }
      if (q) {
        const hay = `${p.title} ${p.instagramCaption} ${p.facebookText} ${p.linkedinText} ${p.searchKeyword || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [brandScoped, platformFilter, formatFilter, statusFilter, dateFilter, filterMonth, searchQuery]);

  const hasNonDefaultFilters =
    statusFilter !== 'focus' ||
    formatFilter !== 'all' ||
    platformFilter !== 'all' ||
    dateFilter !== 'all' ||
    Boolean(searchQuery.trim());

  const approvablePending = useMemo(
    () =>
      filtered.filter((p) => {
        if (p.status !== 'pending' || !can('approve_schedule', p.brandId) || missingMediaError(p)) return false;
        const postBrand = allBrands.find((b) => b.id === p.brandId);
        if (!postBrand) return false;
        return evaluateSocialPostRules(p, postBrand, brandScoped).hardErrors.length === 0;
      }),
    [filtered, can, allBrands, brandScoped],
  );

  const selectedPost = useMemo(
    () => (selectedPostId ? posts.find((p) => p.id === selectedPostId) ?? null : null),
    [selectedPostId, posts],
  );

  // Build 7-day rolling week buckets and current-month grid cells
  const weekBuckets = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const dateKey = d.toISOString().slice(0, 10);
      const dayPosts = filtered.filter((p) => (p.scheduledAt || p.createdAt).slice(0, 10) === dateKey);
      return {
        dateKey,
        label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }),
        posts: dayPosts,
      };
    });
  }, [filtered]);

  const monthCells = useMemo(() => {
    const [yearStr, monthStr] = calendarMonth.split('-');
    const year = Number(yearStr) || new Date().getFullYear();
    const month = (Number(monthStr) || new Date().getMonth() + 1) - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return {
        day,
        dateKey,
        posts: filtered.filter((p) => (p.scheduledAt || p.createdAt).slice(0, 10) === dateKey),
      };
    });
  }, [filtered, calendarMonth]);

  async function runApprove(post: SocialPost, forceManual?: boolean) {
    setPublishErr(null);
    setApprovingId(post.id);
    try {
      await approvePost(post.id, post.scheduledAt, forceManual);
      showToast({
        message: forceManual
          ? `Approved "${post.title}" for Post by hand.`
          : approvedToast(post),
      });
      setSelectedPostId(null);
    } catch (err) {
      setPublishErr(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setApprovingId(null);
    }
  }

  async function runPublishNow(post: SocialPost) {
    setPublishErr(null);
    setPublishingId(post.id);
    try {
      await publishPostNow(post.id);
      showToast({ message: `Published "${post.title}" now.` });
      setSelectedPostId(null);
    } catch (err) {
      setPublishErr(err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setPublishingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <div className="flex items-center gap-1.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Social Posts</h1>
            <InfoTip helpId="socialPosts.focusFilter" label="Social Posts queue" visible={showHelpIcons} />
          </div>
          <p className="mt-0.5 text-sm text-slate-600">
            Focus on drafts, scheduled posts, and Reels. Already posted items stay tucked out of the way by default.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* View Mode Switcher */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white p-1">
            {(
              [
                { id: 'list', label: 'List', icon: List },
                { id: 'week', label: 'Week', icon: CalendarDays },
                { id: 'month', label: 'Month', icon: CalendarDays },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active = viewMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-stone-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{m.label}</span>
                </button>
              );
            })}
            <InfoTip helpId="calendar.view" label="Calendar view" visible={showHelpIcons} />
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('festivals')}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
          >
            Seasonal &amp; Products
          </button>

          {can('propose_draft', activeBrand?.id) && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAutoGenerate(true)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
              >
                <Sparkles className="h-4 w-4" /> Auto-generate posts
              </button>
              <span className="inline-flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setShowPackImporter(true)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800"
                >
                  <PackagePlus className="h-4 w-4" /> Import posts from file
                </button>
                <InfoTip helpId="composer.importPack" label="Import posts from file" visible={showHelpIcons} />
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Daily Social Auto-Post Banner (when viewing a brand) */}
      {activeBrand && (
        <div className="rounded-3xl border border-stone-200 bg-stone-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarClock className="h-4 w-4 text-teal-700" />
              <span className="text-sm font-extrabold text-slate-900">
                Auto-Post Schedule — {activeBrand.name}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  activeBrand.publishingPaused ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'
                }`}
              >
                {activeBrand.publishingPaused ? 'Paused' : 'Auto-Publishing LIVE'}
              </span>
              {activeBrand.autoGenerateDailyPosts && (
                <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-800">
                  Daily Post · {activeBrand.dailyPostTimeIst || '09:30'} IST
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              {activeBrand.autoGenerateDailyPosts
                ? 'Queues 1 daily post for approval + publishes approved slots automatically every 15 min.'
                : 'Enable daily auto-posts or add Ready rows in Google Sheets Content Briefs.'}
            </p>
          </div>
          {can('propose_draft', activeBrand.id) && (
            <button
              type="button"
              disabled={dailyPostBusy}
              onClick={async () => {
                setDailyPostBusy(true);
                setPublishErr(null);
                try {
                  const res = await generateDailyPost(activeBrand.id);
                  showToast({ message: res.message });
                } catch (err) {
                  setPublishErr(err instanceof Error ? err.message : 'Failed to generate daily post.');
                } finally {
                  setDailyPostBusy(false);
                }
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              {dailyPostBusy ? 'Generating…' : "Generate Today's Scheduled Post"}
            </button>
          )}
        </div>
      )}

      {/* Waiting for PC Canva Design Requests (Path A queue) */}
      {waitingDesignRequests.length > 0 && (
        <div className="rounded-3xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-700" />
              <span className="text-sm font-extrabold text-indigo-950">
                Waiting for PC Canva Design ({waitingDesignRequests.length})
              </span>
              {designReqStep && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                  {designReqStep}
                </span>
              )}
            </div>
            <span className="text-xs font-semibold text-indigo-800">
              {cliBridgeOnline ? 'CLI Bridge online — ready to design in Canva' : 'Start Local CLI Bridge on PC to build Canva visuals'}
            </span>
          </div>

          <div className="space-y-2">
            {waitingDesignRequests.map((dr) => {
              const drBrand = allBrands.find((b) => b.id === dr.brandId);
              const isBusy = designReqBusyId === dr.id;
              return (
                <div
                  key={dr.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-white px-4 py-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {drBrand && <span className="font-extrabold text-slate-900">{drBrand.name}</span>}
                      <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-bold uppercase text-indigo-900">
                        {dr.format}
                      </span>
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 font-semibold text-slate-700">
                        {dr.source.replace(/_/g, ' ')}
                      </span>
                      {dr.scheduledAt && (
                        <span className="text-slate-500">Target: {formatHumanSchedule(dr.scheduledAt)}</span>
                      )}
                    </div>
                    <p className="font-bold text-slate-900">{dr.topic}</p>
                  </div>

                  {can('propose_draft', dr.brandId) && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!cliBridgeOnline || designReqBusyId !== null || dr.status === 'in_progress'}
                        onClick={async () => {
                          setDesignReqBusyId(dr.id);
                          setDesignReqStep('');
                          setPublishErr(null);
                          try {
                            const created = await processDesignRequestWithPc(dr.id, (s) => setDesignReqStep(s));
                            showToast({ message: `Designed "${created.title}" in Canva and queued for approval.` });
                          } catch (err) {
                            setPublishErr(err instanceof Error ? err.message : 'Canva design request failed.');
                          } finally {
                            setDesignReqBusyId(null);
                            setDesignReqStep('');
                          }
                        }}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-indigo-700 px-3 py-1.5 font-bold text-white hover:bg-indigo-800 disabled:opacity-45"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {dr.status === 'in_progress' && !isBusy
                          ? 'Designing on the PC…'
                          : isBusy
                            ? 'Designing…'
                            : cliBridgeOnline
                              ? 'Design in Canva (PC)'
                              : 'Bridge Offline'}
                      </button>
                      <button
                        type="button"
                        disabled={designReqBusyId !== null}
                        aria-label={`Dismiss design request ${dr.topic}`}
                        onClick={() => void dismissDesignRequest(dr.id)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-stone-200 px-2.5 py-1.5 font-bold text-slate-600 hover:bg-stone-100"
                      >
                        <X className="h-3.5 w-3.5" /> Skip
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Multi-Filter Focus Panel */}
      <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">1. Focus Stage</span>
            <InfoTip helpId="socialPosts.focusFilter" label="Focus mode" visible={showHelpIcons} />
          </div>
          {statusFilter === 'focus' && postedCount > 0 && (
            <button
              type="button"
              onClick={() => setStatusFilter('posted')}
              className="text-xs font-bold text-teal-800 hover:underline"
            >
              Hiding {postedCount} already posted · View history
            </button>
          )}
        </div>

        <div role="tablist" aria-label="Filter posts by status" className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((f) => {
            const count = brandScoped.filter((p) => matchesStatus(p, f.id)).length;
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(f.id)}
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

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3.5">
          {/* 1-click Format pills + accessible select */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 mr-1">
              Format
              <InfoTip helpId="socialPosts.formatFilter" label="Format filter" visible={showHelpIcons} />
            </span>
            {FORMAT_CHIPS.map((fc) => {
              const active = formatFilter === fc.id;
              return (
                <button
                  key={fc.id}
                  type="button"
                  onClick={() => setFormatFilter(fc.id)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-stone-200 bg-stone-50 text-slate-700 hover:bg-stone-100'
                  }`}
                >
                  {fc.label}
                </button>
              );
            })}
            <select
              aria-label="Filter by format"
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value as 'all' | SocialFormat)}
              className="sr-only"
            >
              <option value="all">All formats</option>
              <option value="feed">Feed</option>
              <option value="carousel">Carousel</option>
              <option value="reel">Reel</option>
              <option value="story">Story</option>
            </select>
          </div>

          {/* Platform + Date Window + Search + Approve all */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by platform"
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value as 'all' | SocialPlatform)}
              className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <option value="all">All Platforms</option>
              {SOCIAL_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_DISPLAY_META[p].label}
                </option>
              ))}
            </select>

            <span className="inline-flex items-center gap-1">
              <select
                aria-label="Filter posts by date range"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as PostDateFilter)}
                className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
              >
                <option value="all">All dates</option>
                <option value="today">Today</option>
                <option value="next_7">Next 7 days</option>
                <option value="month">Pick month</option>
              </select>
              <InfoTip helpId="socialPosts.dateFilter" label="Date window filter" visible={showHelpIcons} />
            </span>

            {dateFilter === 'month' && (
              <input
                type="month"
                aria-label="Filter posts by month"
                value={filterMonth}
                onClick={(e) => openNativePicker(e.currentTarget)}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="min-h-10 cursor-pointer rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
              />
            )}

            <input
              type="search"
              aria-label="Search posts"
              placeholder="Search title or caption…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="min-h-10 w-48 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
            />

            {hasNonDefaultFilters && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('focus');
                  setFormatFilter('all');
                  setPlatformFilter('all');
                  setDateFilter('all');
                  setSearchQuery('');
                }}
                className="min-h-10 rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-100"
              >
                Reset filters
              </button>
            )}

            {approvablePending.length > 1 && (
              <button
                type="button"
                disabled={bulkApproving}
                onClick={async () => {
                  setBulkApproving(true);
                  setPublishErr(null);
                  let approvedCount = 0;
                  try {
                    for (const post of approvablePending) {
                      const postBrand = allBrands.find((b) => b.id === post.brandId);
                      if (!postBrand) continue;
                      const forceManual = shouldRouteToManualQueue(post, postBrand);
                      await approvePost(post.id, post.scheduledAt, forceManual);
                      approvedCount += 1;
                    }
                    showToast({ message: `Approved ${approvedCount} pending post(s) cleanly.` });
                  } catch (err) {
                    setPublishErr(err instanceof Error ? err.message : 'Bulk approve failed.');
                  } finally {
                    setBulkApproving(false);
                  }
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                {bulkApproving ? 'Approving…' : `Approve all (${approvablePending.length})`}
              </button>
            )}
          </div>
        </div>
      </div>

      {publishErr && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-sm font-semibold text-rose-800">
          {publishErr}
        </div>
      )}

      {/* MONTH VIEW */}
      {viewMode === 'month' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600">
                <span>Month</span>
                <input
                  type="month"
                  aria-label="Calendar month"
                  value={calendarMonth}
                  onClick={(e) => openNativePicker(e.currentTarget)}
                  onChange={(e) => setCalendarMonth(e.target.value)}
                  className="cursor-pointer rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 hover:border-teal-600"
                />
              </label>
              <InfoTip helpId="calendar.monthPicker" label="Calendar month selector" visible={showHelpIcons} />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCalendarMonth(istMonthKeyOffset(0))}
                className="rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-100"
              >
                This month
              </button>
              <button
                type="button"
                onClick={() => setCalendarMonth(istMonthKeyOffset(1))}
                className="rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-100"
              >
                Next month
              </button>
            </div>
          </div>

          <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
            {monthCells.map((cell) => (
              <div key={cell.dateKey} className="min-h-28 rounded-2xl border border-stone-200 bg-white p-3 space-y-2">
                <p className="text-xs font-extrabold text-slate-500">{cell.day}</p>
                {cell.posts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setDrawerRescheduleAt(toIstDatetimeLocalValue(p.scheduledAt));
                      setSelectedPostId(p.id);
                    }}
                    className="block w-full truncate rounded-lg bg-stone-100 px-2 py-1 text-left text-xs font-bold text-slate-800 hover:bg-teal-50 hover:text-teal-900"
                  >
                    {p.title}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* WEEK VIEW */}
      {viewMode === 'week' && (
        <div className="grid gap-4 md:grid-cols-7">
          {weekBuckets.map((day) => (
            <div key={day.dateKey} className="rounded-2xl border border-stone-200 bg-white p-4 space-y-3">
              <p className="border-b border-stone-100 pb-2 text-xs font-extrabold text-slate-700">{day.label}</p>
              {day.posts.length === 0 ? (
                <p className="text-xs text-slate-400">Open slot</p>
              ) : (
                <div className="space-y-2">
                  {day.posts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setSelectedPostId(p.id);
                      }}
                      className="w-full rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-left hover:border-teal-500"
                    >
                      <p className="truncate text-xs font-extrabold text-slate-900">{p.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{formatHumanSchedule(p.scheduledAt)}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* LIST VIEW */}
      {viewMode === 'list' && (
        <div className="space-y-4">
          {filtered.map((post) => {
            const brand = allBrands.find((b) => b.id === post.brandId);
            const autoManual = brand ? shouldRouteToManualQueue(post, brand) : Boolean(post.requiresManualPost);
            const noMedia = missingMediaError(post);

            return (
              <article
                key={post.id}
                className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4 transition hover:border-stone-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0 flex-1">
                    <div className="shrink-0">
                      <SocialMediaFrame
                        compact
                        mediaUrls={post.mediaUrls}
                        format={post.format}
                        mediaMeta={post.mediaMeta}
                        title={post.title}
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {brand && <BrandAvatar brand={brand} size="sm" />}
                        {brand && <span className="text-xs font-extrabold text-slate-700">{brand.name}</span>}
                        <span className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 text-xs font-bold capitalize text-slate-700">
                          {post.format === 'feed' ? 'Picture' : post.format}
                        </span>
                        <StatusChip status={post.status} showHelpIcons={showHelpIcons} />
                        {noMedia && post.status !== 'posted' && post.status !== 'skipped' && (
                          <span
                            title={noMedia}
                            className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-900"
                          >
                            <ImageOff className="h-3.5 w-3.5" /> No picture yet
                          </span>
                        )}
                      </div>

                      <h2 className="text-lg font-extrabold text-slate-900">
                        <button
                          type="button"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setSelectedPostId(post.id);
                          }}
                          className="text-left hover:text-teal-800"
                        >
                          {post.title}
                        </button>
                      </h2>

                      <p className="text-xs font-semibold text-slate-500">
                        {scheduleLine(post)}
                      </p>
                      <p className="text-xs text-slate-500">{`Made ${madeOnLabel(post.createdAt)} · ${madeByLabel(post)}`}</p>

                      <TargetPlatformRow platforms={post.platforms} connections={connections[post.brandId]} />

                      <p className="line-clamp-2 text-sm text-slate-600">
                        {post.instagramCaption || post.facebookText || post.linkedinText}
                      </p>
                    </div>
                  </div>

                  {/* Calm Ranked Action Area: 1 Primary + Inspect/More */}
                  <div className="flex flex-wrap items-center gap-2">
                    {can('approve_schedule', post.brandId) && post.status === 'pending' && (
                      <span className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={approvingId === post.id || Boolean(noMedia)}
                          title={noMedia ?? undefined}
                          onClick={() => void runApprove(post, autoManual ? undefined : false)}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-40"
                        >
                          <Check className="h-4 w-4" />
                          {approvingId === post.id
                            ? 'Approving…'
                            : approveLabel(post, { manual: Boolean(autoManual), long: false })}
                        </button>
                        <InfoTip
                          helpId={autoManual ? 'calendar.approveManual' : 'calendar.approveAuto'}
                          label={autoManual ? 'Approve, post by hand' : 'Approve'}
                          visible={showHelpIcons}
                        />
                      </span>
                    )}

                    {post.status === 'manual_queue' && can('manual_post', post.brandId) && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('poster')}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-purple-700 px-4 py-2 text-sm font-bold text-white hover:bg-purple-800"
                      >
                        <Hand className="h-4 w-4" /> Open Post by hand
                      </button>
                    )}

                    {post.status === 'manual_queue' && can('approve_schedule', post.brandId) && (
                      <button
                        type="button"
                        disabled={Boolean(noMedia)}
                        onClick={() => {
                          updatePost(post.id, { status: 'scheduled', requiresManualPost: false, autoPostOverride: true });
                          showToast({ message: `"${post.title}" will post automatically at its time.` });
                        }}
                        title={noMedia ?? 'Take it out of Post by hand: it posts by itself at its scheduled time (no Instagram trending music)'}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-4 py-2 text-sm font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-45"
                      >
                        <CalendarCheck className="h-4 w-4" /> Schedule automatically
                      </button>
                    )}

                    {can('approve_schedule', post.brandId) && post.status === 'skipped' && (
                      <button
                        type="button"
                        onClick={() => {
                          restorePost(post.id);
                          showToast({ message: `Restored "${post.title}" to Waiting for approval.` });
                        }}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700"
                      >
                        <RotateCcw className="h-4 w-4" /> Restore
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setSelectedPostId(post.id);
                      }}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
                    >
                      Open details
                    </button>
                    {can('approve_schedule', post.brandId) && (
                      <button
                        type="button"
                        title={`Delete ${post.title}`}
                        onClick={() => setConfirmAction({ type: 'delete', post })}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-800 hover:bg-rose-100"
                      >
                        <Trash2 className="h-4 w-4" /> Delete
                      </button>
                    )}
                  </div>
                </div>

                {post.errorAlert && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
                    {post.errorAlert}
                  </div>
                )}

                {Object.keys(post.results ?? {}).length > 0 && (
                  <div className="space-y-2 border-t border-stone-100 pt-3 text-xs">
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(post.results).map(([plat, res]) => {
                        const typedPlat = plat as SocialPlatform;
                        const liveUrl =
                          res?.status === 'posted'
                            ? resolvePlatformPostUrl(typedPlat, res.postId, res.postUrl, post.format)
                            : undefined;
                        return (
                          <span
                            key={plat}
                            className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 font-bold ${
                              res?.status === 'posted'
                                ? 'bg-emerald-50 text-emerald-800'
                                : res?.status === 'started'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-800'
                            }`}
                          >
                            <SocialPlatformIcon platform={typedPlat} className="h-3.5 w-3.5" />
                            <span>
                              {PLATFORM_DISPLAY_META[typedPlat].label}:{' '}
                              {res?.status === 'posted'
                                ? `posted (${res.postId})`
                                : res?.status === 'started'
                                  ? 'upload started — verify before retry'
                                  : res?.error || 'needs fix'}
                            </span>
                            {liveUrl && (
                              <a
                                href={liveUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white hover:bg-emerald-800"
                              >
                                View <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </span>
                        );
                      })}
                    </div>

                    {can('publish_now', post.brandId) &&
                      Object.entries(post.results)
                        .filter(([, res]) => res?.status === 'started')
                        .map(([plat]) => {
                          const key = `${post.id}:${plat}`;
                          const busy = resolvingKey === key;
                          return (
                            <div
                              key={key}
                              className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-3"
                            >
                              <span className="inline-flex items-center gap-1 font-extrabold capitalize text-amber-900">
                                {plat} check:
                                <InfoTip helpId="calendar.livePostId" label="Live Post ID check" visible={showHelpIcons} />
                              </span>
                              <input
                                type="text"
                                placeholder={HELP_TEXT['calendar.livePostId'].placeholder}
                                value={manualPostIds[key] ?? ''}
                                onChange={(e) => setManualPostIds((p) => ({ ...p, [key]: e.target.value }))}
                                className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setResolvingKey(key);
                                  try {
                                    await resolveStartedPlatform(post.id, plat as SocialPlatform, 'not_posted');
                                  } finally {
                                    setResolvingKey(null);
                                  }
                                }}
                                className="rounded-xl border border-rose-300 bg-white px-3 py-1.5 font-bold text-rose-800"
                              >
                                Not posted, allow retry
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setResolvingKey(key);
                                  try {
                                    await resolveStartedPlatform(
                                      post.id,
                                      plat as SocialPlatform,
                                      'mark_posted',
                                      manualPostIds[key],
                                    );
                                  } finally {
                                    setResolvingKey(null);
                                  }
                                }}
                                className="rounded-xl bg-emerald-700 px-3 py-1.5 font-bold text-white"
                              >
                                Mark as posted
                              </button>
                            </div>
                          );
                        })}
                  </div>
                )}
              </article>
            );
          })}

          {filtered.length === 0 && (
            <EmptyStateCard
              icon={<CalendarDays className="h-6 w-6" />}
              title="No posts in this view"
              description="Create a new post or clear your platform/status filters to see all posts."
              actionLabel={can('propose_draft', activeBrand?.id) ? 'Create new post' : undefined}
              onAction={can('propose_draft', activeBrand?.id) ? () => setActiveTab('composer') : undefined}
            />
          )}
        </div>
      )}

      {/* Slide-over Post Inspection & Approval Drawer */}
      <SlideOverDrawer
        open={Boolean(selectedPost)}
        title={selectedPost?.title ?? 'Post details'}
        subtitle={selectedPost ? scheduleLine(selectedPost) : undefined}
        onClose={() => {
          setSelectedPostId(null);
          setDrawerRescheduleAt('');
        }}
      >
        {selectedPost && (() => {
          const brand = allBrands.find((b) => b.id === selectedPost.brandId);
          const autoManual = brand ? shouldRouteToManualQueue(selectedPost, brand) : Boolean(selectedPost.requiresManualPost);
          const canApprove = can('approve_schedule', selectedPost.brandId);
          const canEdit =
            selectedPost.status !== 'posted' &&
            (canApprove || (selectedPost.status === 'pending' && can('propose_draft', selectedPost.brandId)));

          return (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip status={selectedPost.status} showHelpIcons={showHelpIcons} />
                {selectedPost.trackedLinkCode && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                    <Link2 className="h-3.5 w-3.5" /> /l/{selectedPost.trackedLinkCode}
                  </span>
                )}
                {selectedPost.driveWebViewLink && (
                  <a
                    href={selectedPost.driveWebViewLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800 hover:bg-sky-100"
                  >
                    Google Drive <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {brand && (
                <SocialFeedMockup
                  post={selectedPost}
                  brand={brand}
                  connections={connections[selectedPost.brandId]}
                />
              )}

              {canApprove && selectedPost.status !== 'posted' && (
                <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-sm font-extrabold text-slate-900">
                      Pick a different date &amp; time
                      <InfoTip helpId="calendar.reschedule" label="Reschedule date & time" visible={showHelpIcons} />
                    </span>
                  </div>
                  <ScheduleDateTimePicker
                    value={drawerRescheduleAt || toIstDatetimeLocalValue(selectedPost.scheduledAt)}
                    onChange={setDrawerRescheduleAt}
                    bestTimes={brand?.creative.rulebook.schedule.exactTimes ?? []}
                    accessibleLabel="Reschedule post date and time"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const iso = toIstIsoString(drawerRescheduleAt);
                        if (!iso) return;
                        updatePost(selectedPost.id, { scheduledAt: iso });
                        showToast({ message: `Updated schedule to ${formatHumanSchedule(iso)}.` });
                      }}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      <Check className="h-3.5 w-3.5" /> Save new date &amp; time
                    </button>
                  </div>
                </div>
              )}

              {/* Approval & Action Panel */}
              <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <p className="text-sm font-extrabold text-slate-900">Ready to go?</p>

                <div className="flex flex-wrap items-center gap-2.5">
                  {canApprove && selectedPost.status === 'pending' && (
                    <span className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={approvingId === selectedPost.id}
                        onClick={() => void runApprove(selectedPost, autoManual ? undefined : false)}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
                      >
                        <Check className="h-4 w-4" />
                        {approveLabel(selectedPost, { manual: Boolean(autoManual), long: true })}
                      </button>
                      <InfoTip
                        helpId={autoManual ? 'calendar.approveManual' : 'calendar.approveAuto'}
                        label="Approve"
                        visible={showHelpIcons}
                      />
                    </span>
                  )}

                  {canEdit && (
                    <span className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPostId(null);
                          startEditingPost(selectedPost.id);
                        }}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-100"
                      >
                        <Pencil className="h-4 w-4" /> Edit
                      </button>
                      <InfoTip helpId="calendar.edit" label="Edit post" visible={showHelpIcons} />
                    </span>
                  )}

                  <div className="relative">
                    <button
                      type="button"
                      aria-label="More post actions"
                      onClick={() => setMoreMenuOpen((v) => !v)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-stone-100"
                    >
                      <MoreHorizontal className="h-4 w-4" /> More
                    </button>

                    {moreMenuOpen && (
                      <div className="studio-animate-in absolute left-0 bottom-full z-20 mb-2 w-64 rounded-2xl border border-stone-200 bg-white p-2 shadow-xl space-y-1 text-sm">
                        {canApprove && selectedPost.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              void runApprove(selectedPost, true);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-purple-800 hover:bg-purple-50"
                          >
                            <Hand className="h-4 w-4" /> Approve, post by hand
                          </button>
                        )}
                        {can('publish_now', selectedPost.brandId) &&
                          ['scheduled', 'partial', 'failed'].includes(selectedPost.status) &&
                          Boolean(selectedPost.approvedBy) &&
                          !selectedPost.requiresManualPost && (
                            <button
                              type="button"
                              disabled={Boolean(brand?.publishingPaused) || publishingId === selectedPost.id}
                              onClick={() => {
                                setMoreMenuOpen(false);
                                setConfirmAction({ type: 'publish', post: selectedPost });
                              }}
                              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-45"
                            >
                              {brand?.publishingPaused ? (
                                <>
                                  <PauseCircle className="h-4 w-4 text-amber-600" /> Auto-posting paused
                                </>
                              ) : (
                                <>
                                  <Send className="h-4 w-4" /> Publish now
                                </>
                              )}
                            </button>
                          )}
                        {canApprove && selectedPost.status !== 'posted' && selectedPost.status !== 'skipped' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              setConfirmAction({ type: 'skip', post: selectedPost });
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-amber-800 hover:bg-amber-50"
                          >
                            <SkipForward className="h-4 w-4" /> Skip post
                          </button>
                        )}
                        {canApprove && (
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              setConfirmAction({ type: 'delete', post: selectedPost });
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left font-bold text-rose-700 hover:bg-rose-50"
                          >
                            <Trash2 className="h-4 w-4" /> Delete post permanently
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </SlideOverDrawer>

      {/* Confirmation dialog for Publish now, Skip & Delete */}
      <ConfirmDialog
        open={Boolean(confirmAction)}
        tone={confirmAction?.type === 'skip' ? 'amber' : 'danger'}
        title={
          confirmAction?.type === 'publish'
            ? 'Publish this post right now?'
            : confirmAction?.type === 'delete'
              ? 'Delete this post permanently?'
              : 'Skip this post?'
        }
        message={
          confirmAction?.type === 'publish'
            ? `"${confirmAction.post.title}" will go live immediately on ${confirmAction.post.platforms.join(', ')}. Once published to social platforms, it cannot be undone automatically.`
            : confirmAction?.type === 'delete'
              ? `Permanently delete "${confirmAction.post.title}" from Brand Studio? This removes it from Calendar, Approvals, and Queue and cannot be undone.`
              : `"${confirmAction?.post.title}" will be taken off the schedule without deleting it. You can restore it anytime from Skipped.`
        }
        confirmLabel={
          confirmAction?.type === 'publish'
            ? 'Yes, publish now'
            : confirmAction?.type === 'delete'
              ? 'Yes, delete post'
              : 'Yes, skip post'
        }
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return;
          const target = confirmAction;
          setConfirmAction(null);
          if (target.type === 'publish') {
            void runPublishNow(target.post);
          } else if (target.type === 'delete') {
            deletePost(target.post.id);
            showToast({ message: `Deleted post "${target.post.title}".` });
            setSelectedPostId(null);
          } else {
            skipPost(target.post.id);
            showToast({ message: `Skipped "${target.post.title}".` });
            setSelectedPostId(null);
          }
        }}
      />

      {showPackImporter && <PluginPackImporterModal onClose={() => setShowPackImporter(false)} />}
      {showAutoGenerate && <AutoGenerateModal onClose={() => setShowAutoGenerate(false)} />}
    </div>
  );
}
