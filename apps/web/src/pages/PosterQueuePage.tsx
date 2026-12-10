import { useState } from 'react';
import { Check, CheckCircle2, Copy, Download, MapPin, Music, Pencil, ShieldCheck } from 'lucide-react';
import { MANUAL_REEL_AUDIO_PRESETS, SocialMediaFrame } from '../components/SocialPostPreview';
import { StudioPageHeader } from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';

const GBP_WEEKLY_TASKS = [
  { id: 'gbp-post', label: 'Weekly GBP Offer / Update Post Published' },
  { id: 'gbp-photo', label: 'New Real Photo Uploaded' },
  { id: 'gbp-reviews', label: 'Latest Customer Reviews Replied' },
] as const;

export default function PosterQueuePage() {
  const { allBrands, activeBrand, posts, markManualPosted, can, updateBrand, updatePost, startEditingPost } = useStudio();
  const [liveUrls, setLiveUrls] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [cueDrafts, setCueDrafts] = useState<Record<string, string>>({});
  const [savedCueId, setSavedCueId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localGbpChecks, setLocalGbpChecks] = useState<Record<string, string[]>>({});

  const queue = posts.filter((p) => p.status === 'manual_queue' && (!activeBrand || p.brandId === activeBrand.id));

  function copyCaption(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  }

  return (
    <div className="space-y-8">
      <StudioPageHeader
        title="Poster Manual Queue"
        subtitle="Approved posts waiting for human upload in Instagram/Facebook (for trending in-app Reels music or interactive Story stickers), plus weekly Google Business tasks."
        brandColor={activeBrand?.creative.primaryColor}
      />

      {queue.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-12 text-center text-sm font-semibold text-slate-500">
          No items waiting in the Poster manual queue right now.
        </div>
      ) : (
        <div className="space-y-6">
          {queue.map((post) => {
            const brand = allBrands.find((b) => b.id === post.brandId);
            const caption = post.instagramCaption || post.facebookText || post.linkedinText;
            const checklist =
              post.format === 'reel'
                ? brand?.creative.rulebook.reels.manualChecklist ?? []
                : post.format === 'story'
                  ? brand?.creative.rulebook.stories.manualChecklist ?? []
                  : brand?.creative.rulebook.posts.manualChecklist ?? [];

            return (
              <div key={post.id} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {brand && (
                        <span
                          className="rounded-full px-3 py-1 text-xs font-bold text-white"
                          style={{ backgroundColor: brand.creative.primaryColor }}
                        >
                          {brand.name}
                        </span>
                      )}
                      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold uppercase text-amber-900">
                        Manual {post.format}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        Target: {post.platforms.join(', ')}
                      </span>
                    </div>
                    <h2 className="text-lg font-extrabold text-slate-900">{post.title}</h2>
                    {post.scheduledAt && (
                      <p className="text-xs text-slate-500">
                        Target upload time: <strong>{new Date(post.scheduledAt).toLocaleString('en-IN')}</strong>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {can('approve_schedule', post.brandId) && (
                      <button
                        type="button"
                        onClick={() => startEditingPost(post.id)}
                        className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
                      >
                        <Pencil className="h-4 w-4" /> Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyCaption(post.id, caption)}
                      className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
                    >
                      <Copy className="h-4 w-4" /> {copiedId === post.id ? 'Copied!' : 'Copy Caption'}
                    </button>
                  </div>
                </div>

                {/* Step 1: Audio Cue */}
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Music className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold">Step 1 · Audio / Instagram Music Cue</p>
                      <p className="mt-0.5 text-indigo-900">
                        {post.manualMusicCue || 'No specific song set yet — add your track title or link below.'}
                      </p>
                    </div>
                  </div>
                  {can('approve_schedule', post.brandId) && (
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          aria-label={`Music / Audio cue for ${post.title}`}
                          placeholder="Type Instagram song name, artist, or audio link"
                          value={cueDrafts[post.id] ?? post.manualMusicCue ?? ''}
                          onChange={(e) => setCueDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))}
                          className="min-w-56 flex-1 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const nextCue = (cueDrafts[post.id] ?? post.manualMusicCue ?? '').trim();
                            if (!nextCue) return;
                            updatePost(post.id, { manualMusicCue: nextCue });
                            setSavedCueId(post.id);
                            window.setTimeout(() => setSavedCueId(null), 1500);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800"
                        >
                          <Check className="h-3.5 w-3.5" /> {savedCueId === post.id ? 'Saved!' : 'Save Audio Cue'}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {MANUAL_REEL_AUDIO_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setCueDrafts((prev) => ({ ...prev, [post.id]: preset }))}
                            className="rounded-xl border border-indigo-200 bg-white px-3 py-1 text-[11px] font-semibold text-indigo-900 hover:bg-indigo-100"
                          >
                            + {preset.split('(')[0].trim()}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Step 2: Media + Caption */}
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
                      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-xs">
                        {post.mediaUrls.map((url, idx) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            download
                            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 font-bold text-slate-800 hover:bg-stone-100"
                          >
                            <Download className="h-4 w-4 text-teal-700" />
                            Download Media Asset {post.mediaUrls.length > 1 ? idx + 1 : ''}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {checklist.length > 0 && (
                  <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 text-xs">
                    <p className="flex items-center gap-2 font-extrabold text-slate-800">
                      <ShieldCheck className="h-4 w-4 text-teal-700" /> Manual Checklist ({post.format})
                    </p>
                    <ul className="mt-2 space-y-1.5 text-slate-700">
                      {checklist.map((r) => (
                        <li key={r.id} className="flex items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                              r.severity === 'hard' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {r.severity}
                          </span>
                          <span>{r.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Step 3: Mark Live */}
                <div className="flex flex-wrap items-center gap-3 border-t border-stone-100 pt-4 text-xs">
                  <input
                    placeholder="Paste live post URL after uploading (optional)"
                    value={liveUrls[post.id] ?? ''}
                    onChange={(e) => setLiveUrls((p) => ({ ...p, [post.id]: e.target.value }))}
                    className="min-w-60 flex-1 rounded-xl border border-stone-300 px-3.5 py-2.5"
                  />
                  <input
                    placeholder="Poster note (e.g. music track attached)"
                    value={notes[post.id] ?? ''}
                    onChange={(e) => setNotes((p) => ({ ...p, [post.id]: e.target.value }))}
                    className="min-w-48 flex-1 rounded-xl border border-stone-300 px-3.5 py-2.5"
                  />
                  <button
                    type="button"
                    onClick={() => markManualPosted(post.id, liveUrls[post.id], notes[post.id])}
                    className="inline-flex items-center gap-2 rounded-2xl bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    <CheckCircle2 className="h-4 w-4" /> Mark Posted
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Google Business Profile Checklist */}
      <div className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <MapPin className="h-5 w-5 text-teal-700" /> Google Business Profile — Manual Branch Checklist (API Pending)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Keep local Google Maps listings active across physical centres & stores while Google Business API approval is pending.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(activeBrand ? [activeBrand] : allBrands.filter((b) => (b.locations?.length ?? 0) > 0)).map((b) => {
            const branches = b.locations?.length ? b.locations : [b.name];
            return branches.map((loc) => {
              const key = `${b.id}:${loc}`;
              const checked = localGbpChecks[key] ?? b.gbpChecklist?.[loc] ?? [];
              return (
                <div key={key} className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-2.5 text-xs">
                  <p className="text-sm font-extrabold text-slate-900">
                    {b.name} — {loc}
                  </p>
                  {GBP_WEEKLY_TASKS.map((task) => {
                    const isDone = checked.includes(task.id);
                    return (
                      <label key={task.id} className="flex cursor-pointer items-center gap-2.5 text-slate-700">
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
