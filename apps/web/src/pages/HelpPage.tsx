import { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, HelpCircle, Search } from 'lucide-react';
import { HELP_TEXT, type HelpEntry } from '../help/helpText';
import { useStudio } from '../context/StudioContext';
import { WorkflowRoutePreview } from '../components/interactive/StudioOptionCards';

const HOW_TO_GUIDES = [
  {
    title: 'Connect your accounts & tokens',
    steps: [
      'Pick your brand in the top bar and open Accounts & Settings.',
      'Stay on Tab 1 (Accounts & Keys) and pick Social Accounts, Website for articles, or WhatsApp.',
      'Click Connect, open the helper link in Step 1 to copy your Account ID & Token, and Save.',
    ],
  },
  {
    title: 'Use Focus filters on Social Posts & Articles',
    steps: [
      'Social Posts & Articles open in Focus mode (Ready & Upcoming) so already posted items stay hidden.',
      'Stack filters to narrow fast: click Reels only, pick a Platform or Article Type, or search a title.',
      'Need to check history? Click Already posted / Already posted (Live) anytime.',
    ],
  },
  {
    title: 'Write, approve & publish an article',
    steps: [
      'Open Articles from the left menu and click New article.',
      'Write a title, SEO keyword, and Markdown body (add a 16:9 cover & 2+ images), then submit.',
      'Click Approve and then Publish to website (ensure your blog is connected in Accounts & Keys).',
    ],
  },
  {
    title: 'Make & approve social posts',
    steps: [
      'Click New post, pick a format (Picture, Carousel, Story, or Reel) and platforms.',
      'Upload media, add your caption, click a calendar date/time, and click Send for approval.',
      'Open Social Posts to Approve for auto-posting, or use Post by hand for IG music Reels.',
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
        <div className="grid gap-5 md:grid-cols-2">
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
