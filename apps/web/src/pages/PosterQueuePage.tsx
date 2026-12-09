import { useState } from 'react';
import { CheckCircle2, Copy, Download, MapPin, Music, ShieldCheck } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

const GBP_WEEKLY_TASKS = [
  { id: 'gbp-post', label: 'Weekly GBP Offer / Update Post Published' },
  { id: 'gbp-photo', label: 'New Real Photo Uploaded' },
  { id: 'gbp-reviews', label: 'Latest Customer Reviews Replied' },
] as const;

export default function PosterQueuePage() {
  const { allBrands, activeBrand, posts, markManualPosted, can, updateBrand } = useStudio();
  const [liveUrls, setLiveUrls] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localGbpChecks, setLocalGbpChecks] = useState<Record<string, string[]>>({});

  const queue = posts.filter((p) => p.status === 'manual_queue' && (!activeBrand || p.brandId === activeBrand.id));

  function copyCaption(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Poster Manual Queue</h1>
        <p className="text-xs text-slate-500">
          Approved posts requiring manual upload (e.g., Instagram Reels needing trending in-app music or Story stickers).
        </p>
      </div>

      {queue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center text-xs font-semibold text-slate-500">
          No items waiting in the Poster manual queue.
        </div>
      ) : (
        <div className="space-y-4">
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
              <div key={post.id} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {brand && (
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: brand.creative.primaryColor }}
                        >
                          {brand.name}
                        </span>
                      )}
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-amber-900">
                        Manual {post.format}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        Target: {post.platforms.join(', ')}
                      </span>
                    </div>
                    <h2 className="mt-2 text-sm font-extrabold text-slate-900">{post.title}</h2>
                    {post.scheduledAt && (
                      <p className="text-xs text-slate-500">
                        Target time: <strong>{new Date(post.scheduledAt).toLocaleString('en-IN')}</strong>
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => copyCaption(post.id, caption)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
                  >
                    <Copy className="h-3.5 w-3.5" /> {copiedId === post.id ? 'Copied!' : 'Copy Caption'}
                  </button>
                </div>

                {post.manualMusicCue && (
                  <div className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-900">
                    <Music className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-extrabold">Audio / Instagram Music Cue</p>
                      <p>{post.manualMusicCue}</p>
                    </div>
                  </div>
                )}

                <p className="rounded-xl bg-stone-50 p-3 text-xs whitespace-pre-line text-slate-800">{caption}</p>

                {post.mediaUrls.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
                    {post.mediaUrls.map((url, idx) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        download
                        className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-bold text-slate-800 hover:bg-stone-100"
                      >
                        <Download className="h-3.5 w-3.5 text-teal-700" />
                        Download Media Asset {post.mediaUrls.length > 1 ? idx + 1 : ''}
                      </a>
                    ))}
                  </div>
                )}

                {checklist.length > 0 && (
                  <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
                    <p className="flex items-center gap-1.5 font-extrabold text-slate-800">
                      <ShieldCheck className="h-4 w-4 text-teal-700" /> Manual Checklist ({post.format})
                    </p>
                    <ul className="mt-1.5 space-y-1 text-slate-700">
                      {checklist.map((r) => (
                        <li key={r.id} className="flex items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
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

                <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3 text-xs">
                  <input
                    placeholder="Paste live post URL after uploading (optional)"
                    value={liveUrls[post.id] ?? ''}
                    onChange={(e) => setLiveUrls((p) => ({ ...p, [post.id]: e.target.value }))}
                    className="min-w-60 flex-1 rounded-xl border border-stone-300 px-3 py-2"
                  />
                  <input
                    placeholder="Poster note (e.g. music track attached)"
                    value={notes[post.id] ?? ''}
                    onChange={(e) => setNotes((p) => ({ ...p, [post.id]: e.target.value }))}
                    className="min-w-48 flex-1 rounded-xl border border-stone-300 px-3 py-2"
                  />
                  <button
                    type="button"
                    onClick={() => markManualPosted(post.id, liveUrls[post.id], notes[post.id])}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 font-bold text-white hover:bg-emerald-800"
                  >
                    <CheckCircle2 className="h-4 w-4" /> Mark Posted
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Google Business Profile Checklist (API pending — per-branch weekly ops) */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <MapPin className="h-4 w-4 text-teal-700" /> Google Business Profile — Manual Branch Checklist (API Pending)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Keep local Google Maps listings active across physical centres & stores while Google Business API approval is pending.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {(activeBrand ? [activeBrand] : allBrands.filter((b) => (b.locations?.length ?? 0) > 0)).map((b) => {
            const branches = b.locations?.length ? b.locations : [b.name];
            return branches.map((loc) => {
              const key = `${b.id}:${loc}`;
              const checked = localGbpChecks[key] ?? b.gbpChecklist?.[loc] ?? [];
              return (
                <div key={key} className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2 text-xs">
                  <p className="font-extrabold text-slate-900">
                    {b.name} — {loc}
                  </p>
                  {GBP_WEEKLY_TASKS.map((task) => {
                    const isDone = checked.includes(task.id);
                    return (
                      <label key={task.id} className="flex cursor-pointer items-center gap-2 text-slate-700">
                        <input
                          type="checkbox"
                          checked={isDone}
                          onChange={() => {
                            const next = isDone
                              ? checked.filter((x) => x !== task.id)
                              : [...checked, task.id];
                            setLocalGbpChecks((prev) => ({ ...prev, [key]: next }));
                            if (can('edit_brand_settings', b.id)) {
                              updateBrand(b.id, {
                                gbpChecklist: { ...(b.gbpChecklist ?? {}), [loc]: next },
                              });
                            }
                          }}
                          className="h-3.5 w-3.5 rounded border-stone-300"
                        />
                        <span className={isDone ? 'line-through text-slate-400' : ''}>{task.label}</span>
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
