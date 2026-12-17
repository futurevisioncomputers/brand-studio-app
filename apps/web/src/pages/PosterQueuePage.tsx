import { useState } from 'react';
import {
  buildFbGroupShareText,
  countDailyFbGroupShares,
  FB_GROUP_DAILY_SAFE_CAP,
  normalizeFacebookGroupUrl,
  toIstDatetimeLocalValue,
  toIstIsoString,
} from '@brand-studio/shared';
import { CalendarDays, Check, CheckCircle2, Copy, Download, ExternalLink, Hand, MapPin, Music, Pencil, Share2, ShieldCheck } from 'lucide-react';
import { MANUAL_REEL_AUDIO_PRESETS, SocialMediaFrame } from '../components/SocialPostPreview';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { ScheduleDateTimePicker } from '../components/ui/DateTimeControls';
import { InfoTip } from '../components/ui/InfoTip';
import { EmptyStateCard, Field } from '../components/ui/StudioControls';
import { formatHumanSchedule } from '../components/ui/StudioStatus';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

const GBP_WEEKLY_TASKS = [
  { id: 'gbp-post', label: 'Weekly GBP Offer / Update Post Published' },
  { id: 'gbp-photo', label: 'New Real Photo Uploaded' },
  { id: 'gbp-reviews', label: 'Latest Customer Reviews Replied' },
] as const;

export default function PosterQueuePage() {
  const {
    allBrands,
    activeBrand,
    posts,
    markManualPosted,
    toggleFbGroupShare,
    can,
    updateBrand,
    updatePost,
    startEditingPost,
    showHelpIcons,
    showToast,
  } = useStudio();
  const [liveUrls, setLiveUrls] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [cueDrafts, setCueDrafts] = useState<Record<string, string>>({});
  const [savedCueId, setSavedCueId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [rescheduleDraft, setRescheduleDraft] = useState('');
  const [localGbpChecks, setLocalGbpChecks] = useState<Record<string, string[]>>({});
  const [quickGroupName, setQuickGroupName] = useState('');
  const [quickGroupUrl, setQuickGroupUrl] = useState('');
  const [quickGroupNote, setQuickGroupNote] = useState('');

  const queue = posts.filter((p) => p.status === 'manual_queue' && (!activeBrand || p.brandId === activeBrand.id));

  function copyCaption(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    showToast({ message: 'Caption copied to clipboard.' });
    window.setTimeout(() => setCopiedId(null), 1500);
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-stone-200 pb-6">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Post by hand</h1>
        <p className="mt-1 text-sm text-slate-600">
          Download the approved video/image, copy the caption, upload inside Instagram with trending music, and mark it live.
        </p>
      </div>

      {queue.length === 0 ? (
        <EmptyStateCard
          icon={<Hand className="h-6 w-6 text-purple-700" />}
          title="Nothing to post by hand"
          description="Reels that need Instagram music or Stories with stickers will appear here once approved."
        />
      ) : (
        <div className="space-y-6">
          {queue.map((post) => {
            const brand = allBrands.find((b) => b.id === post.brandId);
            const caption =
              post.instagramCaption ||
              post.facebookText ||
              post.linkedinText ||
              post.threadsText ||
              post.blueskyText ||
              post.pinterestText ||
              post.googleBusinessText ||
              '';
            const checklist =
              post.format === 'reel'
                ? brand?.creative.rulebook.reels.manualChecklist ?? []
                : post.format === 'story'
                  ? brand?.creative.rulebook.stories.manualChecklist ?? []
                  : brand?.creative.rulebook.posts.manualChecklist ?? [];

            return (
              <div key={post.id} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    {brand && <BrandAvatar brand={brand} size="md" />}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {brand && <span className="text-xs font-extrabold text-slate-700">{brand.name}</span>}
                        <span className="rounded-full bg-purple-100 px-3 py-0.5 text-xs font-bold uppercase text-purple-900">
                          {post.format === 'feed' ? 'Picture' : post.format}
                        </span>
                        {post.isTrialReel && (
                          <span className="rounded-full bg-violet-100 px-3 py-0.5 text-xs font-bold text-violet-900">
                            Post as Trial Reel in IG
                          </span>
                        )}
                        {post.collaborators && post.collaborators.length > 0 && (
                          <span className="rounded-full bg-pink-100 px-3 py-0.5 text-xs font-bold text-pink-900">
                            Invite Collab: {post.collaborators.map((c) => `@${c.replace(/^@+/, '')}`).join(', ')}
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-extrabold text-slate-900">{post.title}</h2>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>
                          Target time: <strong>{post.scheduledAt ? formatHumanSchedule(post.scheduledAt) : 'Not set yet'}</strong>
                        </span>
                        {can('approve_schedule', post.brandId) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (reschedulingId === post.id) {
                                setReschedulingId(null);
                              } else {
                                setReschedulingId(post.id);
                                setRescheduleDraft(toIstDatetimeLocalValue(post.scheduledAt));
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-stone-50 px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:border-teal-600 hover:text-teal-900"
                          >
                            <CalendarDays className="h-3 w-3" /> Change date &amp; time
                          </button>
                        )}
                      </div>
                      {reschedulingId === post.id && (
                        <div className="mt-3 rounded-2xl border border-stone-200 bg-stone-50 p-4 space-y-3">
                          <ScheduleDateTimePicker
                            value={rescheduleDraft}
                            onChange={setRescheduleDraft}
                            bestTimes={brand?.creative.rulebook.schedule.exactTimes ?? []}
                            accessibleLabel={`Target date and time for ${post.title}`}
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setReschedulingId(null)}
                              className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const iso = toIstIsoString(rescheduleDraft);
                                if (!iso) return;
                                updatePost(post.id, { scheduledAt: iso });
                                setReschedulingId(null);
                                showToast({ message: `Updated target time to ${formatHumanSchedule(iso)}.` });
                              }}
                              className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800"
                            >
                              <Check className="h-3.5 w-3.5" /> Save date &amp; time
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {can('approve_schedule', post.brandId) && (
                      <button
                        type="button"
                        onClick={() => startEditingPost(post.id)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-stone-50"
                      >
                        <Pencil className="h-4 w-4" /> Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyCaption(post.id, caption)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-stone-50"
                    >
                      <Copy className="h-4 w-4" /> {copiedId === post.id ? 'Copied!' : 'Copy caption'}
                    </button>
                    <a
                      href="https://www.instagram.com/"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-pink-200 bg-pink-50 px-4 py-2 text-sm font-bold text-pink-900 hover:bg-pink-100"
                    >
                      Open Instagram <ExternalLink className="h-4 w-4" />
                    </a>
                  </div>
                </div>

                {/* Audio cue */}
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3 text-sm text-indigo-950">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <Music className="mt-0.5 h-5 w-5 shrink-0 text-indigo-700" />
                      <div>
                        <p className="font-extrabold">Music / audio cue</p>
                        <p className="text-xs text-indigo-900">
                          {post.manualMusicCue || 'No specific song set yet — add one below.'}
                        </p>
                      </div>
                    </div>
                    <InfoTip helpId="poster.audioCue" label="Music / audio cue" visible={showHelpIcons} />
                  </div>

                  {can('approve_schedule', post.brandId) && (
                    <div className="space-y-2 pt-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          aria-label={`Music / Audio cue for ${post.title}`}
                          placeholder={HELP_TEXT['poster.audioCue'].placeholder}
                          value={cueDrafts[post.id] ?? post.manualMusicCue ?? ''}
                          onChange={(e) => setCueDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))}
                          className="min-w-56 flex-1 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const nextCue = (cueDrafts[post.id] ?? post.manualMusicCue ?? '').trim();
                            if (!nextCue) return;
                            updatePost(post.id, { manualMusicCue: nextCue });
                            setSavedCueId(post.id);
                            showToast({ message: 'Saved audio cue.' });
                            window.setTimeout(() => setSavedCueId(null), 1500);
                          }}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 font-bold text-white hover:bg-indigo-800"
                        >
                          <Check className="h-4 w-4" /> {savedCueId === post.id ? 'Saved!' : 'Save Audio Cue'}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {MANUAL_REEL_AUDIO_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setCueDrafts((prev) => ({ ...prev, [post.id]: preset }))}
                            className="rounded-xl border border-indigo-200 bg-white px-3 py-1 font-semibold text-indigo-900 hover:bg-indigo-100"
                          >
                            + {preset.split('(')[0].trim()}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Big Preview + Caption + Download */}
                <div className="grid gap-6 md:grid-cols-[300px,1fr]">
                  {post.mediaUrls.length > 0 && (
                    <SocialMediaFrame
                      mediaUrls={post.mediaUrls}
                      format={post.format}
                      mediaMeta={post.mediaMeta}
                      title={post.title}
                      manualMusicCue={cueDrafts[post.id] ?? post.manualMusicCue}
                    />
                  )}
                  <div className="space-y-4">
                    <p className="rounded-2xl border border-stone-100 bg-stone-50/80 p-4 text-sm leading-relaxed whitespace-pre-line text-slate-800">
                      {caption}
                    </p>
                    {post.mediaUrls.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2.5">
                        {post.mediaUrls.map((url, idx) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            download
                            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
                          >
                            <Download className="h-4 w-4 text-teal-700" />
                            Download video/image {post.mediaUrls.length > 1 ? idx + 1 : ''}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {checklist.length > 0 && (
                  <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 text-xs space-y-2">
                    <p className="flex items-center gap-2 text-sm font-extrabold text-slate-800">
                      <ShieldCheck className="h-4 w-4 text-teal-700" /> Quality checks
                    </p>
                    <ul className="space-y-1.5 text-slate-700">
                      {checklist.map((r) => (
                        <li key={r.id} className="flex items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 text-xs font-extrabold ${
                              r.severity === 'hard' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {r.severity === 'hard' ? 'Must fix' : 'Tip'}
                          </span>
                          <span>{r.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid gap-3 border-t border-stone-100 pt-4 sm:grid-cols-3">
                  <Field label="Live post URL (optional)" helpId="poster.liveUrl" showHelpIcons={showHelpIcons}>
                    <input
                      placeholder={HELP_TEXT['poster.liveUrl'].placeholder}
                      value={liveUrls[post.id] ?? ''}
                      onChange={(e) => setLiveUrls((p) => ({ ...p, [post.id]: e.target.value }))}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                    />
                  </Field>
                  <Field label="Poster note (optional)" helpId="poster.note" showHelpIcons={showHelpIcons}>
                    <input
                      placeholder={HELP_TEXT['poster.note'].placeholder}
                      value={notes[post.id] ?? ''}
                      onChange={(e) => setNotes((p) => ({ ...p, [post.id]: e.target.value }))}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                    />
                  </Field>
                  <div className="flex items-end gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        markManualPosted(post.id, liveUrls[post.id], notes[post.id]);
                        showToast({ message: `Marked "${post.title}" as Posted!` });
                      }}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-4 w-4" /> Mark as posted
                    </button>
                    <InfoTip helpId="poster.markPosted" label="Mark as posted" visible={showHelpIcons} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Facebook Groups safe manual share queue */}
      <div className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
              <Share2 className="h-5 w-5 text-sky-700" /> Facebook Groups — Safe Share Queue
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Meta discontinued automated group posting in 2024. Share your top published Page posts by hand (keep to at most {FB_GROUP_DAILY_SAFE_CAP} group shares per brand per day).
            </p>
          </div>
          {activeBrand && (() => {
            const todayShares = countDailyFbGroupShares(posts, activeBrand.id);
            const atCap = todayShares >= FB_GROUP_DAILY_SAFE_CAP;
            return (
              <span
                className={`rounded-full px-3.5 py-1.5 text-xs font-extrabold ${
                  atCap ? 'bg-amber-100 text-amber-900' : 'bg-sky-50 text-sky-900'
                }`}
              >
                Today: {todayShares} / {FB_GROUP_DAILY_SAFE_CAP} shares{atCap ? ' · Safety cap reached' : ''}
              </span>
            );
          })()}
        </div>

        {activeBrand && can('edit_brand_settings', activeBrand.id) && (
          <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-2.5">
            <p className="text-xs font-extrabold text-slate-800">Add a target Facebook Group for {activeBrand.name}</p>
            <div className="grid gap-2 sm:grid-cols-4">
              <input
                aria-label="Quick Facebook Group Name"
                placeholder="Group name"
                value={quickGroupName}
                onChange={(e) => setQuickGroupName(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
              />
              <input
                aria-label="Quick Facebook Group URL"
                placeholder="https://www.facebook.com/groups/..."
                value={quickGroupUrl}
                onChange={(e) => setQuickGroupUrl(e.target.value)}
                className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs sm:col-span-2"
              />
              <div className="flex gap-2">
                <input
                  aria-label="Quick Facebook Group Note"
                  placeholder="Rule note (optional)"
                  value={quickGroupNote}
                  onChange={(e) => setQuickGroupNote(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const name = quickGroupName.trim();
                    const url = normalizeFacebookGroupUrl(quickGroupUrl);
                    if (!name || !url) {
                      showToast({ message: 'Enter a group name and valid facebook.com/groups/... URL.' });
                      return;
                    }
                    const nextGroups = [
                      ...(activeBrand.facebookGroups ?? []),
                      {
                        id: `fbg-${Date.now().toString(36)}`,
                        name,
                        url,
                        ...(quickGroupNote.trim() ? { note: quickGroupNote.trim() } : {}),
                      },
                    ];
                    updateBrand(activeBrand.id, { facebookGroups: nextGroups });
                    setQuickGroupName('');
                    setQuickGroupUrl('');
                    setQuickGroupNote('');
                    showToast({ message: `Added "${name}" to ${activeBrand.name}'s Share Queue.` });
                  }}
                  className="shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  + Add
                </button>
              </div>
            </div>
          </div>
        )}

        {(() => {
          const targetBrands = activeBrand ? [activeBrand] : allBrands;
          const fbPosts = posts
            .filter(
              (p) =>
                p.results?.facebook?.status === 'posted' &&
                targetBrands.some((b) => b.id === p.brandId),
            )
            .sort((a, b) =>
              String(b.results?.facebook?.at || b.updatedAt).localeCompare(
                String(a.results?.facebook?.at || a.updatedAt),
              ),
            )
            .slice(0, 8);

          if (fbPosts.length === 0) {
            return (
              <p className="rounded-2xl border border-stone-200 bg-stone-50 p-4 text-xs text-slate-600">
                No published Facebook Page posts found yet for the current brand filter. Once a post publishes to Facebook, it will appear here ready to share into your groups.
              </p>
            );
          }

          return (
            <div className="space-y-4">
              {fbPosts.map((post) => {
                const brand = allBrands.find((b) => b.id === post.brandId);
                const groups = brand?.facebookGroups ?? [];
                const shares = post.fbGroupShares ?? [];
                const fbUrl = post.results?.facebook?.postUrl;
                const shareText = buildFbGroupShareText(post);

                return (
                  <div key={post.id} className="rounded-2xl border border-stone-200 bg-stone-50/60 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {brand && <span className="font-extrabold text-slate-700">{brand.name}</span>}
                          <span className="rounded-full bg-sky-100 px-2.5 py-0.5 font-bold uppercase text-sky-900">
                            {post.format === 'feed' ? 'Post' : post.format}
                          </span>
                          <span className="text-slate-500">
                            {formatHumanSchedule(post.results?.facebook?.at || post.updatedAt)}
                          </span>
                        </div>
                        <p className="text-sm font-extrabold text-slate-900">{post.title}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyCaption(`fbg-copy-${post.id}`, shareText)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-100"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          {copiedId === `fbg-copy-${post.id}` ? 'Copied!' : 'Copy Share Text'}
                        </button>
                        {fbUrl && (
                          <a
                            href={fbUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-100"
                          >
                            View FB Post <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {groups.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No Facebook Groups saved for {brand?.name ?? 'this brand'} yet — add your curated groups above or in Brand Settings.
                      </p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {groups.map((g) => {
                          const logged = shares.find((s) => s.groupId === g.id);
                          const isShared = Boolean(logged);
                          return (
                            <div
                              key={g.id}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                                isShared ? 'border-emerald-200 bg-emerald-50/70' : 'border-stone-200 bg-white'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="truncate font-bold text-slate-900">{g.name}</p>
                                {g.note && <p className="truncate text-[11px] text-slate-500">{g.note}</p>}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <a
                                  href={g.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="rounded-lg border border-stone-200 bg-white px-2 py-1 font-bold text-sky-800 hover:bg-sky-50"
                                >
                                  Open
                                </a>
                                <button
                                  type="button"
                                  onClick={() => toggleFbGroupShare(post.id, g.id, g.name, !isShared)}
                                  className={`rounded-lg px-2 py-1 font-bold ${
                                    isShared
                                      ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                      : 'border border-stone-300 bg-stone-50 text-slate-700 hover:bg-stone-100'
                                  }`}
                                >
                                  {isShared ? 'Shared ✓' : 'Mark Shared'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Google Business Profile weekly checklist */}
      <div className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
        <div>
          <div className="flex items-center gap-1">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
              <MapPin className="h-5 w-5 text-teal-700" /> Google Business Profile — Branch Checklist
            </h2>
            <InfoTip helpId="poster.gbpChecklist" label="Google Business weekly tasks" visible={showHelpIcons} />
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Resets every Monday. Keep local Google Maps branches active while automated API approval is pending.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(activeBrand ? [activeBrand] : allBrands.filter((b) => (b.locations?.length ?? 0) > 0)).map((b) => {
            const branches = b.locations?.length ? b.locations : [b.name];
            return branches.map((loc) => {
              const key = `${b.id}:${loc}`;
              const checked = localGbpChecks[key] ?? b.gbpChecklist?.[loc] ?? [];
              return (
                <div key={key} className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-2.5 text-sm">
                  <p className="font-extrabold text-slate-900">
                    {b.name} — {loc}
                  </p>
                  {GBP_WEEKLY_TASKS.map((task) => {
                    const isDone = checked.includes(task.id);
                    return (
                      <label key={task.id} className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={isDone}
                          onChange={() => {
                            const next = isDone ? checked.filter((x) => x !== task.id) : [...checked, task.id];
                            setLocalGbpChecks((prev) => ({ ...prev, [key]: next }));
                            if (can('edit_brand_settings', b.id)) {
                              updateBrand(b.id, {
                                gbpChecklist: { ...(b.gbpChecklist ?? {}), [loc]: next },
                              });
                            }
                          }}
                          className="h-4 w-4 rounded border-stone-300 accent-teal-700"
                        />
                        <span className={isDone ? 'line-through text-slate-400' : 'font-medium'}>{task.label}</span>
                      </label>
                    );
                  })}
                </div>
              );
            });
          })}
        </div>
      </div>
    </div>
  );
}
