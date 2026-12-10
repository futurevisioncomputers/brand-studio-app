import { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, HelpCircle, Search } from 'lucide-react';
import { HELP_TEXT, type HelpEntry } from '../help/helpText';
import { useStudio } from '../context/StudioContext';
import { WorkflowRoutePreview } from '../components/interactive/StudioOptionCards';

const HOW_TO_GUIDES = [
  {
    title: 'Make your first post',
    steps: [
      'Pick your brand in the top bar and click New post.',
      'Step 1: Enter a title, choose a format (Picture, Carousel, Story, or Reel), and pick platforms.',
      'Step 2: Upload your image/video and write or AI-draft the caption.',
      'Step 3 & 4: Pick a time, tick any Must-fix items, and click Send for approval.',
    ],
  },
  {
    title: 'Approve a post',
    steps: [
      'Open Calendar (or click Waiting for approval on Home).',
      'Click any post card to inspect its preview, platforms, and time.',
      'Click Approve to queue it automatically, or Approve, post by hand for Reels needing IG music.',
    ],
  },
  {
    title: 'Connect Instagram',
    steps: [
      'Make sure your Instagram account is a Business or Creator account linked to a Facebook Page.',
      'Open Settings → Connected accounts and click Connect next to Instagram.',
      'Follow the 3-step drawer guide to paste your Instagram Business Account ID and token.',
    ],
  },
];

export default function HelpPage() {
  const { setActiveTab } = useStudio();
  const [query, setQuery] = useState('');

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<HelpEntry['group'], { id: string; entry: HelpEntry }[]>();
    for (const [id, rawEntry] of Object.entries(HELP_TEXT)) {
      const entry: HelpEntry = rawEntry;
      if (
        q &&
        !entry.title.toLowerCase().includes(q) &&
        !entry.what.toLowerCase().includes(q) &&
        !entry.when.toLowerCase().includes(q) &&
        !entry.group.toLowerCase().includes(q) &&
        !(entry.placeholder?.toLowerCase().includes(q) ?? false)
      ) {
        continue;
      }
      const list = map.get(entry.group) ?? [];
      list.push({ id, entry });
      map.set(entry.group, list);
    }
    return Array.from(map.entries());
  }, [query]);

  return (
    <div className="space-y-8">
      <div className="border-b border-stone-200 pb-6">
        <div className="flex items-center gap-2.5">
          <HelpCircle className="h-6 w-6 text-teal-700" />
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Help &amp; Plain-English Guides</h1>
        </div>
        <p className="mt-1.5 text-sm text-slate-600">
          Every button, option, and status in Brand Studio explained in plain language.
        </p>
      </div>

      {/* How Brand Studio Keeps Every Brand Safe (moved here from Home per Section 5.5) */}
      <WorkflowRoutePreview
        title="How Brand Studio Keeps Every Brand Safe"
        steps={[
          { label: 'Create draft', detail: 'Writers draft posts checked against the brand rulebook.', status: 'done' },
          { label: 'Manager review', detail: 'Managers inspect previews and approve or edit.', status: 'active' },
          { label: 'Auto-publish', detail: 'Scheduled posts go live automatically on time.', status: 'auto' },
          { label: 'Post by hand', detail: 'Reels needing IG music wait safely for human upload.', status: 'manual' },
        ]}
      />

      {/* 3 Quick Guides */}
      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
          <BookOpen className="h-5 w-5 text-teal-700" /> Quick Start Guides
        </h2>
        <div className="grid gap-5 md:grid-cols-3">
          {HOW_TO_GUIDES.map((g) => (
            <div key={g.title} className="rounded-3xl border border-stone-200 bg-white p-6 space-y-3">
              <h3 className="text-base font-extrabold text-slate-900">{g.title}</h3>
              <ol className="space-y-2 text-sm text-slate-600">
                {g.steps.map((s, idx) => (
                  <li key={s} className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-50 text-xs font-extrabold text-teal-800">
                      {idx + 1}
                    </span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      {/* Searchable Dictionary */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-lg font-extrabold text-slate-900">Search Every Control &amp; Status</h2>
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Search help topics"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search e.g. Reel, Post by hand, Approve…"
              className="w-full rounded-xl border border-stone-300 bg-white py-2.5 pl-10 pr-4 text-sm"
            />
          </div>
        </div>

        {grouped.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-stone-300 bg-white p-10 text-center text-sm text-slate-500">
            No help topics matched &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <div className="space-y-6">
            {grouped.map(([groupName, entries]) => (
              <div key={groupName} className="space-y-3">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">{groupName}</h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {entries.map(({ id, entry }) => (
                    <div key={id} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1.5 text-sm">
                      <p className="font-extrabold text-slate-900 flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 text-teal-700" />
                        {entry.title}
                      </p>
                      <p className="text-slate-600">
                        <strong className="text-slate-800">What:</strong> {entry.what}
                      </p>
                      <p className="text-slate-600">
                        <strong className="text-slate-800">When:</strong> {entry.when}
                      </p>
                      {entry.placeholder && (
                        <p className="rounded-xl border border-stone-200/80 bg-stone-50 px-3 py-1.5 text-xs text-slate-700">
                          <strong className="text-slate-900">What to enter:</strong> {entry.placeholder}
                        </p>
                      )}
                      {entry.next && (
                        <p className="text-slate-600">
                          <strong className="text-slate-800">Next:</strong> {entry.next}
                        </p>
                      )}
                      {entry.undo && (
                        <p className="text-slate-600">
                          <strong className="text-slate-800">Undo:</strong> {entry.undo}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
        >
          Back to Home <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
