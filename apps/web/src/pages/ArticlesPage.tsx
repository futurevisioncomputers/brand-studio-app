import { useState } from 'react';
import { toSlug, validateArticleAgainstRulebook, type ArticleSyndicationTarget } from '@brand-studio/shared';
import { Check, ExternalLink, Globe, Plus, Sparkles, Terminal, Wand2 } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function ArticlesPage() {
  const {
    visibleBrands,
    activeBrand,
    articles,
    can,
    cliBridgeOnline,
    cliBridgeUrl,
    cliBridgePreferredProvider,
    setCliBridgePreferredProvider,
    cliBridgeAvailableProviders,
    createArticle,
    approveArticle,
    publishArticleToSite,
    addSyndicationLink,
  } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];
  const scoped = activeBrand ? articles.filter((a) => a.brandId === activeBrand.id) : articles;

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('buying guide');
  const [targetKeyword, setTargetKeyword] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [cliBusy, setCliBusy] = useState(false);
  const [cliMsg, setCliMsg] = useState('');
  const [backlinkInput, setBacklinkInput] = useState<Record<string, { target: ArticleSyndicationTarget; url: string }>>({});

  if (!brand) return null;

  async function draftArticleViaCli() {
    if (!cliBridgeOnline || !cliBridgeUrl) return;
    setCliBusy(true);
    setCliMsg('');
    try {
      const res = await fetch(`${cliBridgeUrl.replace(/\/$/, '')}/draft-article`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: cliBridgePreferredProvider === 'auto' ? undefined : cliBridgePreferredProvider,
          brandName: brand.name,
          industry: brand.industryLabel,
          website: brand.website,
          title: title.trim() || 'Untitled Guide',
          kind,
          targetKeyword: targetKeyword.trim() || title.trim(),
          minWords: brand.creative.rulebook.articles.minWords,
          maxWords: brand.creative.rulebook.articles.maxWords,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; provider?: string; markdown?: string; error?: string };
      if (!res.ok || !data.ok) {
        setCliMsg(data.error || 'CLI bridge failed to draft article.');
      } else {
        if (data.markdown) setMarkdown(data.markdown);
        setCliMsg(`Article drafted via local ${data.provider || 'CLI'} bridge.`);
      }
    } catch (err) {
      setCliMsg(err instanceof Error ? err.message : 'Failed to reach CLI bridge.');
    } finally {
      setCliBusy(false);
    }
  }

  const draftEval = validateArticleAgainstRulebook({ title, markdown, researchSources: [] }, brand);

  function submitDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || draftEval.hardErrors.length > 0) return;
    createArticle({
      brandId: brand.id,
      title: title.trim(),
      slug: toSlug(title),
      kind,
      targetKeyword: targetKeyword.trim() || title.trim(),
      secondaryKeywords: [],
      researchSources: [],
      markdown: markdown.trim() || `# ${title.trim()}\n\nProposed draft for ${brand.name}.`,
      status: 'proposed',
      rulebookVersion: brand.creative.rulebook.version,
    });
    setTitle('');
    setTargetKeyword('');
    setMarkdown('');
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Articles Studio & External Syndication</h1>
        <p className="text-xs text-slate-500">
          Brand Managers propose articles; Managers approve and publish to brand CMS ({brand.websiteCms.type}) or external sites.
        </p>
      </div>

      {can('propose_draft', brand.id) && (
        <form onSubmit={submitDraft} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900">Propose Article — {brand.name}</h2>
            <div className="flex flex-wrap items-center gap-2">
              {cliBridgeOnline ? (
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Article CLI Provider"
                    value={cliBridgePreferredProvider}
                    onChange={(e) => setCliBridgePreferredProvider(e.target.value)}
                    className="rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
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
                    onClick={() => void draftArticleViaCli()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                  >
                    <Wand2 className="h-3.5 w-3.5" /> {cliBusy ? 'Drafting…' : 'Draft via CLI Bridge'}
                  </button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-bold text-slate-500">
                  <Terminal className="h-3 w-3" /> CLI Bridge Offline
                </span>
              )}
              <span className="rounded-full bg-stone-100 px-3 py-1 text-[11px] font-bold text-slate-600">
                Rulebook: {brand.creative.rulebook.articles.minWords}-{brand.creative.rulebook.articles.maxWords || '∞'} words
                {brand.creative.rulebook.articles.requireSources ? ' · Sources required' : ''}
              </span>
            </div>
          </div>
          {cliMsg && <p className="rounded-xl bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900">{cliMsg}</p>}

          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <input
              required
              placeholder="Article title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-2 sm:col-span-2"
            />
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-2"
            >
              <option value="buying guide">Buying / Product Guide</option>
              <option value="how-to guide">How-To Guide</option>
              <option value="career roadmap">Career Roadmap</option>
              <option value="lookbook story">Lookbook / Trend Story</option>
            </select>
          </div>

          <input
            placeholder="Target SEO keyword"
            value={targetKeyword}
            onChange={(e) => setTargetKeyword(e.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
          />

          <textarea
            rows={3}
            placeholder="Markdown draft..."
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            className="w-full rounded-xl border border-stone-300 p-3 text-xs"
          />

          {title && draftEval.softWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              {draftEval.softWarnings.join(' ')}
            </div>
          )}

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Sparkles className="h-3.5 w-3.5" /> Submit Article Proposal
          </button>
        </form>
      )}

      <div className="space-y-4">
        {scoped.map((art) => {
          const artBrand = visibleBrands.find((b) => b.id === art.brandId);
          const linkEntry = backlinkInput[art.id] ?? { target: artBrand?.articleTargets[0] ?? 'medium', url: '' };
          return (
            <div key={art.id} className="rounded-2xl border border-stone-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-800">
                      {artBrand?.name}
                    </span>
                    <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-800">
                      {art.kind}
                    </span>
                    <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-sky-800">
                      {art.status.replace('_', ' ')}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-extrabold text-slate-900">{art.title}</h3>
                  <p className="text-xs text-slate-500">Keyword: {art.targetKeyword}</p>
                  {art.canonicalUrl && (
                    <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-teal-700">
                      <Globe className="h-3.5 w-3.5" /> Canonical: {art.canonicalUrl}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {can('publish_article', art.brandId) && (art.status === 'draft' || art.status === 'proposed') && (
                    <button
                      type="button"
                      onClick={() => approveArticle(art.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve
                    </button>
                  )}
                  {can('publish_article', art.brandId) &&
                    artBrand?.websiteCms.type !== 'none' &&
                    art.status !== 'published_site' &&
                    art.status !== 'syndicated' && (
                      <button
                        type="button"
                        onClick={() => publishArticleToSite(art.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800"
                      >
                        <Globe className="h-3.5 w-3.5" /> Mark Published on {artBrand?.websiteCms.type}
                      </button>
                    )}
                </div>
              </div>

              <div className="mt-3 border-t border-stone-100 pt-3">
                <p className="text-[11px] font-bold uppercase text-slate-500">External Syndication & Backlinks</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {Object.entries(art.syndicationLinks).map(([site, url]) => (
                    <a
                      key={site}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-bold text-slate-800 hover:bg-stone-100"
                    >
                      {site} <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                </div>

                {can('publish_article', art.brandId) && (
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <select
                      value={linkEntry.target}
                      onChange={(e) =>
                        setBacklinkInput((p) => ({
                          ...p,
                          [art.id]: { ...linkEntry, target: e.target.value as ArticleSyndicationTarget },
                        }))
                      }
                      className="rounded-xl border border-stone-300 px-2.5 py-1.5 font-semibold"
                    >
                      {(artBrand?.articleTargets ?? ['medium', 'hashnode', 'substack', 'linkedin', 'pinterest', 'blogger']).map(
                        (t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ),
                      )}
                    </select>
                    <input
                      placeholder="Paste syndicated post URL..."
                      value={linkEntry.url}
                      onChange={(e) => setBacklinkInput((p) => ({ ...p, [art.id]: { ...linkEntry, url: e.target.value } }))}
                      className="min-w-60 flex-1 rounded-xl border border-stone-300 px-3 py-1.5"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!linkEntry.url.trim()) return;
                        addSyndicationLink(art.id, linkEntry.target, linkEntry.url);
                        setBacklinkInput((p) => ({ ...p, [art.id]: { ...linkEntry, url: '' } }));
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 font-bold text-white"
                    >
                      <Plus className="h-3.5 w-3.5" /> Log Backlink
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
