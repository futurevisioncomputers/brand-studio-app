import { useState } from 'react';
import { toSlug, validateArticleAgainstRulebook, type ArticleSyndicationTarget } from '@brand-studio/shared';
import { Check, ExternalLink, FileText, Globe, Plus, Sparkles, Wand2 } from 'lucide-react';
import AutoGenerateModal from '../components/AutoGenerateModal';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { InfoTip } from '../components/ui/InfoTip';
import { EmptyStateCard, Field, SlideOverDrawer } from '../components/ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

export default function ArticlesPage() {
  const {
    visibleBrands,
    activeBrand,
    articles,
    can,
    cliBridgeOnline,
    cliBridgeUrl,
    cliBridgePreferredProvider,
    showHelpIcons,
    showToast,
    createArticle,
    approveArticle,
    publishArticleToSite,
    addSyndicationLink,
  } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];
  const scoped = activeBrand ? articles.filter((a) => a.brandId === activeBrand.id) : articles;

  const [editorOpen, setEditorOpen] = useState(false);
  const [autoGenOpen, setAutoGenOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('buying guide');
  const [targetKeyword, setTargetKeyword] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [cliBusy, setCliBusy] = useState(false);
  const [cliMsg, setCliMsg] = useState('');
  const [publishingArticleId, setPublishingArticleId] = useState<string | null>(null);
  const [pubErr, setPubErr] = useState<string | null>(null);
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
        setCliMsg(data.error || 'AI helper failed to draft article.');
      } else {
        if (data.markdown) setMarkdown(data.markdown);
        setCliMsg(`Drafted via local ${data.provider || 'AI'} helper.`);
      }
    } catch (err) {
      setCliMsg(err instanceof Error ? err.message : 'Failed to reach AI helper.');
    } finally {
      setCliBusy(false);
    }
  }

  const draftEval = validateArticleAgainstRulebook({ title, markdown, researchSources: [] }, brand);
  const wordCount = markdown.trim() ? markdown.trim().split(/\s+/).length : 0;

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
    showToast({ message: `Submitted article "${title.trim()}" for review.` });
    setTitle('');
    setTargetKeyword('');
    setMarkdown('');
    setEditorOpen(false);
  }

  async function handlePublishArticle(articleId: string) {
    setPublishingArticleId(articleId);
    setPubErr(null);
    try {
      const res = await publishArticleToSite(articleId);
      showToast({ message: res.message || `Published article (${res.canonicalUrl || 'saved'}).` });
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to publish article.');
    } finally {
      setPublishingArticleId(null);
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
                onClick={() => setEditorOpen(true)}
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

      {/* List First */}
      <div className="space-y-4">
        {scoped.map((art) => {
          const artBrand = visibleBrands.find((b) => b.id === art.brandId);
          const linkEntry = backlinkInput[art.id] ?? { target: artBrand?.articleTargets[0] ?? 'medium', url: '' };
          return (
            <div key={art.id} className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {artBrand && <BrandAvatar brand={artBrand} size="sm" />}
                    {artBrand && <span className="text-xs font-extrabold text-slate-700">{artBrand.name}</span>}
                    <span className="rounded-full bg-teal-50 px-3 py-0.5 text-xs font-bold text-teal-800">{art.kind}</span>
                    <span className="rounded-full bg-sky-100 px-3 py-0.5 text-xs font-bold capitalize text-sky-900">
                      {art.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <h2 className="text-lg font-extrabold text-slate-900">{art.title}</h2>
                  <p className="text-xs text-slate-500">Keyword: {art.targetKeyword}</p>
                  {art.canonicalUrl && (
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                      <Globe className="h-4 w-4" /> Canonical: {art.canonicalUrl}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {can('publish_article', art.brandId) && (art.status === 'draft' || art.status === 'proposed') && (
                    <button
                      type="button"
                      onClick={() => {
                        approveArticle(art.id);
                        showToast({ message: `Approved article "${art.title}".` });
                      }}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white"
                    >
                      <Check className="h-4 w-4" /> Approve
                    </button>
                  )}
                  {can('publish_article', art.brandId) &&
                    artBrand?.websiteCms.type !== 'none' &&
                    art.status !== 'published_site' &&
                    art.status !== 'syndicated' && (
                      <button
                        type="button"
                        disabled={publishingArticleId === art.id}
                        onClick={() => void handlePublishArticle(art.id)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        <Globe className="h-4 w-4" />
                        {publishingArticleId === art.id
                          ? 'Publishing…'
                          : artBrand?.websiteCms.type === 'nerdit_firestore'
                            ? 'Send draft to NERDIT'
                            : 'Publish to website'}
                      </button>
                    )}
                </div>
              </div>

              <div className="border-t border-stone-100 pt-4 space-y-3">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Syndication &amp; backlinks</p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(art.syndicationLinks).map(([site, url]) => (
                    <a
                      key={site}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-100"
                    >
                      {site} <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ))}
                </div>

                {can('publish_article', art.brandId) && (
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
                      {(artBrand?.articleTargets ?? ['medium', 'hashnode', 'substack', 'linkedin', 'pinterest', 'blogger']).map(
                        (t) => (
                          <option key={t} value={t}>
                            {t}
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

        {scoped.length === 0 && (
          <EmptyStateCard
            icon={<FileText className="h-6 w-6" />}
            title="No articles yet"
            description="Write guides, roadmaps, or lookbook stories to publish to your brand blog."
            actionLabel={can('propose_draft', brand.id) ? 'New article' : undefined}
            onAction={can('propose_draft', brand.id) ? () => setEditorOpen(true) : undefined}
          />
        )}
      </div>

      {/* Article Editor Drawer */}
      <SlideOverDrawer
        open={editorOpen}
        title={`New article — ${brand.name}`}
        subtitle={`Current words: ${wordCount} (Rulebook target: ${brand.creative.rulebook.articles.minWords}–${brand.creative.rulebook.articles.maxWords || '∞'})`}
        onClose={() => setEditorOpen(false)}
      >
        <form onSubmit={submitDraft} className="space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              disabled={cliBusy || !cliBridgeOnline}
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

          <button
            type="submit"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Sparkles className="h-4 w-4" /> Submit article for approval
          </button>
        </form>
      </SlideOverDrawer>

      {autoGenOpen && <AutoGenerateModal defaultIncludeArticle onClose={() => setAutoGenOpen(false)} />}
    </div>
  );
}
