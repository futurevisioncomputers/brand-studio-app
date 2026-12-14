import { useEffect, useState } from 'react';
import type { AskKind, LearnReport } from '@brand-studio/shared';
import { cloudLoadLearning } from '../services/cloudStore';
import { askLabel, learningSummaryLines } from '../utils/learningSummary';

type Loaded = Awaited<ReturnType<typeof cloudLoadLearning>>;
type SlimPost = { platform: string; type: string; permalink: string; hook: string; score: number; likes: number; comments: number };

/** Part G: "What our audience likes", "What people ask" and "Who follows us", from every past post. */
export function AudienceLearningPanel({ brandId }: { brandId: string }) {
  const [data, setData] = useState<Loaded | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    cloudLoadLearning(brandId).then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, [brandId]);

  if (!data) return null;
  const learn = data.learn as (Omit<LearnReport, 'top' | 'bottom'> & { top: SlimPost[]; bottom: SlimPost[]; updatedAt?: string }) | undefined;
  const signals = data.ask?.signals ?? [];
  const aud = data.audience;

  return (
    <div className="rounded-3xl border border-stone-200 bg-white p-6 space-y-5">
      <div>
        <h2 className="text-base font-extrabold text-slate-900">What our audience likes</h2>
        <p className="mt-1 text-sm text-slate-600">Learned from every past post on Instagram, Facebook, YouTube and Pinterest. Updated daily.</p>
      </div>
      {!learn ? (
        <p className="text-sm text-slate-600">Past posts are still being imported. Check back tomorrow.</p>
      ) : (
        <>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-800">
            {learningSummaryLines(learn).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          {learn.enough && learn.top.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-slate-900">Best past posts</h3>
              <ol className="mt-2 space-y-1 text-sm">
                {learn.top.slice(0, 5).map((p) => (
                  <li key={p.permalink} className="flex flex-wrap gap-2">
                    <a href={p.permalink} target="_blank" rel="noreferrer" className="font-semibold text-teal-800 underline">
                      {p.hook || '(no caption)'}
                    </a>
                    <span className="text-slate-500">
                      {p.platform} {p.type} · score {p.score} · {p.likes} likes · {p.comments} comments
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
      <div>
        <h3 className="text-sm font-bold text-slate-900">What people ask in comments</h3>
        {signals.length === 0 ? (
          <p className="mt-1 text-sm text-slate-600">No questions found yet.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm text-slate-800">
            {signals.slice(0, 8).map((s) => (
              <li key={s.kind}>
                <span className="font-semibold">{askLabel(s.kind as AskKind)}</span> ({s.count}): {s.examples.map((e) => `“${e}”`).join(', ')}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="text-sm font-bold text-slate-900">Who follows us (Instagram)</h3>
        {!aud?.cities && !aud?.ages && !aud?.onlineHours ? (
          <p className="mt-1 text-sm text-slate-600">Not available yet. Instagram shows this once the account has 100 or more followers.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm text-slate-800">
            {aud.cities && <li>Top cities: {aud.cities.slice(0, 3).map((c) => c.name).join(', ')}</li>}
            {aud.ages && <li>Main age group: {aud.ages[0]?.name}</li>}
            {aud.genders && <li>Gender: {aud.genders.map((g) => `${g.name} ${g.value}`).join(' · ')}</li>}
            {aud.onlineHours && <li>Most online: {aud.onlineHours.map((h) => `${String(h).padStart(2, '0')}:00`).join(', ')} IST</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
