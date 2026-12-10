import { useEffect, useState } from 'react';
import { toSlug, validateArticleAgainstRulebook, type ArticleSyndicationTarget, type WebsiteCmsType } from '@brand-studio/shared';
import { Check, ChevronDown, ChevronUp, ExternalLink, Globe, Plus, Settings2, Sparkles, Terminal, Wand2 } from 'lucide-react';
import { InteractiveGuideTip, StudioPageHeader } from '../components/interactive/StudioOptionCards';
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
    saveCmsConfig,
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
  const [publishingArticleId, setPublishingArticleId] = useState<string | null>(null);
  const [pubMsg, setPubMsg] = useState<string | null>(null);
  const [pubErr, setPubErr] = useState<string | null>(null);

  const [cmsOpen, setCmsOpen] = useState(true);
  const [cmsType, setCmsType] = useState<WebsiteCmsType>('none');
  const [cmsEndpoint, setCmsEndpoint] = useState('');
  const [cmsRepo, setCmsRepo] = useState('');
  const [cmsBranch, setCmsBranch] = useState('main');
  const [cmsPostsDir, setCmsPostsDir] = useState('_posts');
  const [cmsSiteUrl, setCmsSiteUrl] = useState('');
  const [cmsShopDomain, setCmsShopDomain] = useState('');
  const [cmsBlogId, setCmsBlogId] = useState('');
  const [cmsApiKey, setCmsApiKey] = useState('');
  const [cmsSaving, setCmsSaving] = useState(false);
  const [cmsMsg, setCmsMsg] = useState<string | null>(null);

  const [backlinkInput, setBacklinkInput] = useState<Record<string, { target: ArticleSyndicationTarget; url: string }>>({});

  useEffect(() => {
    if (!brand) return;
    setCmsType(brand.websiteCms.type);
    setCmsEndpoint(brand.websiteCms.endpointUrl ?? '');
    setCmsSiteUrl(brand.website ?? '');
    setCmsShopDomain(brand.shopifyIntegration?.shopDomain ?? brand.website?.replace(/^https?:\/\//i, '').replace(/\/+$/, '') ?? '');
    setCmsApiKey('');
    setCmsMsg(null);
  }, [brand?.id]);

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
    setTitle('');
    setTargetKeyword('');
    setMarkdown('');
  }

  async function handleSaveCmsConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!brand) return;
    setCmsSaving(true);
    setCmsMsg(null);
    setPubErr(null);
    try {
      await saveCmsConfig(brand.id, {
        type: cmsType,
        endpointUrl: cmsEndpoint,
        apiKey: cmsApiKey,
        repo: cmsRepo,
        branch: cmsBranch,
        postsDir: cmsPostsDir,
        siteUrl: cmsSiteUrl,
        shopDomain: cmsShopDomain,
        blogId: cmsBlogId,
      });
      setCmsApiKey('');
      setCmsMsg(`Saved ${cmsType} website connector for ${brand.name}.`);
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to save CMS connector.');
    } finally {
      setCmsSaving(false);
    }
  }

  async function handlePublishArticle(articleId: string) {
    setPublishingArticleId(articleId);
    setPubMsg(null);
    setPubErr(null);
    try {
      const res = await publishArticleToSite(articleId);
      setPubMsg(res.message || `Published article (${res.canonicalUrl || 'saved'}).`);
    } catch (err) {
      setPubErr(err instanceof Error ? err.message : 'Failed to publish article to CMS.');
    } finally {
      setPublishingArticleId(null);
    }
  }

  return (
    <div className="space-y-8">
      <StudioPageHeader
        title="Articles Studio & Website CMS Connectors"
        subtitle="Write SEO guides per brand, get Manager approval, publish to the brand's own website for canonical SEO, and log Medium/Hashnode/Substack backlinks."
        brandColor={brand.creative.primaryColor}
      />

      {pubMsg && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-sm font-semibold text-emerald-900">
          {pubMsg}
        </div>
      )}
      {pubErr && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-sm font-semibold text-rose-900">
          {pubErr}
        </div>
      )}

      {can('manage_connections', brand.id) && (
        <form onSubmit={handleSaveCmsConfig} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                <Settings2 className="h-5 w-5 text-teal-700" /> Website CMS Connector — {brand.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Configures where approved articles go when you click Publish.
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {brand.websiteCms.configured ? (
                <span className="rounded-full bg-emerald-100 px-3.5 py-1 text-xs font-bold text-emerald-800">
                  Connected ({brand.websiteCms.type}
                  {brand.websiteCms.lastFour ? ` ••••${brand.websiteCms.lastFour}` : ''})
                </span>
              ) : (
                <span className="rounded-full bg-stone-100 px-3.5 py-1 text-xs font-bold text-slate-600">
                  Connector: {brand.websiteCms.type}
                </span>
              )}
              <button
                type="button"
                onClick={() => setCmsOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 font-bold text-slate-700 hover:bg-stone-100"
              >
                {cmsOpen ? (
                  <>
                    Collapse <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Configure <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          {cmsOpen && (
            <div className="studio-animate-in space-y-4">
              <InteractiveGuideTip prompt="Which Website CMS Connector should I pick?">
                <strong>GitHub Pages:</strong> commits markdown straight to static sites (Future Vision).{' '}
                <strong>Shopify Admin Blog:</strong> publishes to your Shopify store blog (Akruti).{' '}
                <strong>NERDIT Writer Key:</strong> sends drafts safely without writing directly to NERDIT Firestore.{' '}
                <strong>None:</strong> holds articles until a website launches (Shaurya).
              </InteractiveGuideTip>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block font-bold text-slate-700">
                  Connector Type
                  <select
                    value={cmsType}
                    onChange={(e) => setCmsType(e.target.value as WebsiteCmsType)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-normal text-slate-900"
                  >
                    <option value="github_pages">GitHub Pages (Future Vision)</option>
                    <option value="shopify_blog">Shopify Admin Blog (Akruti)</option>
                    <option value="nerdit_firestore">NERDIT Drafts-Only Import Key</option>
                    <option value="custom_webhook">Custom HTTPS Webhook</option>
                    <option value="none">None (Held / Syndication Only)</option>
                  </select>
                </label>

                {cmsType === 'github_pages' && (
                  <>
                    <label className="block font-bold text-slate-700">
                      GitHub Repo (owner/repo)
                      <input
                        placeholder="futurevision/website"
                        value={cmsRepo}
                        onChange={(e) => setCmsRepo(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <label className="block font-bold text-slate-700">
                      Branch & Posts Path
                      <div className="mt-1.5 flex gap-2.5">
                        <input
                          placeholder="main"
                          value={cmsBranch}
                          onChange={(e) => setCmsBranch(e.target.value)}
                          className="w-1/3 rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                        />
                        <input
                          placeholder="_posts"
                          value={cmsPostsDir}
                          onChange={(e) => setCmsPostsDir(e.target.value)}
                          className="w-2/3 rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                        />
                      </div>
                    </label>
                    <label className="block font-bold text-slate-700">
                      Fine-Grained GitHub PAT (Contents Write)
                      <input
                        type="password"
                        placeholder="github_pat_..."
                        value={cmsApiKey}
                        onChange={(e) => setCmsApiKey(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                  </>
                )}

                {cmsType === 'shopify_blog' && (
                  <>
                    <label className="block font-bold text-slate-700">
                      Shopify Domain
                      <input
                        placeholder="akrutiwholesale.com"
                        value={cmsShopDomain}
                        onChange={(e) => setCmsShopDomain(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <label className="block font-bold text-slate-700">
                      Blog ID or Handle (optional — defaults to first blog)
                      <input
                        placeholder="news or 123456789"
                        value={cmsBlogId}
                        onChange={(e) => setCmsBlogId(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <label className="block font-bold text-slate-700 sm:col-span-2">
                      Shopify Admin API Token (write_content)
                      <input
                        type="password"
                        placeholder="shpat_..."
                        value={cmsApiKey}
                        onChange={(e) => setCmsApiKey(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                  </>
                )}

                {cmsType === 'nerdit_firestore' && (
                  <>
                    <label className="block font-bold text-slate-700">
                      NERDIT articleAction HTTPS URL
                      <input
                        type="url"
                        placeholder="https://us-central1-nerdit-....cloudfunctions.net/articleAction"
                        value={cmsEndpoint}
                        onChange={(e) => setCmsEndpoint(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <label className="block font-bold text-slate-700 sm:col-span-2">
                      NERDIT Drafts-Only Import Key (X-Nerdit-Writer-Key — never direct DB write)
                      <input
                        type="password"
                        placeholder="Paste NERDIT drafts-only writer key..."
                        value={cmsApiKey}
                        onChange={(e) => setCmsApiKey(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                  </>
                )}

                {cmsType === 'custom_webhook' && (
                  <>
                    <label className="block font-bold text-slate-700">
                      Webhook HTTPS URL
                      <input
                        type="url"
                        placeholder="https://..."
                        value={cmsEndpoint}
                        onChange={(e) => setCmsEndpoint(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <label className="block font-bold text-slate-700">
                      Optional Bearer Secret
                      <input
                        type="password"
                        placeholder="Optional bearer token"
                        value={cmsApiKey}
                        onChange={(e) => setCmsApiKey(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal text-slate-900"
                      />
                    </label>
                  </>
                )}
              </div>

              {cmsMsg && <p className="font-semibold text-emerald-700">{cmsMsg}</p>}
              <button
                type="submit"
                disabled={cmsSaving}
                className="rounded-2xl bg-slate-900 px-5 py-2.5 font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {cmsSaving ? 'Saving…' : 'Save CMS Connector'}
              </button>
            </div>
          )}
        </form>
      )}

      {can('propose_draft', brand.id) && (
        <form onSubmit={submitDraft} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Propose Article — {brand.name}</h2>
              <p className="text-xs text-slate-500">
                Current draft length: <strong>{wordCount}</strong> words (Rulebook target:{' '}
                {brand.creative.rulebook.articles.minWords}–{brand.creative.rulebook.articles.maxWords || '∞'} words)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {cliBridgeOnline ? (
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Article CLI Provider"
                    value={cliBridgePreferredProvider}
                    onChange={(e) => setCliBridgePreferredProvider(e.target.value)}
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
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
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-teal-300 bg-teal-50 px-4 py-2 text-xs font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
                  >
                    <Wand2 className="h-4 w-4" /> {cliBusy ? 'Drafting…' : 'Draft via CLI Bridge'}
                  </button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1.5 text-xs font-bold text-slate-500">
                  <Terminal className="h-3.5 w-3.5" /> CLI Bridge Offline
                </span>
              )}
            </div>
          </div>

          {cliMsg && <p className="rounded-2xl bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-900">{cliMsg}</p>}

          <div className="grid gap-4 sm:grid-cols-3 text-xs">
            <label className="block font-bold text-slate-700 sm:col-span-2">
              Article Title *
              <input
                required
                placeholder="Article title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
              />
            </label>
            <label className="block font-bold text-slate-700">
              Article Format
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
              >
                <option value="buying guide">Buying / Product Guide</option>
                <option value="how-to guide">How-To Guide</option>
                <option value="career roadmap">Career Roadmap</option>
                <option value="lookbook story">Lookbook / Trend Story</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-bold text-slate-700">
            Target SEO Keyword
            <input
              placeholder="Target SEO keyword"
              value={targetKeyword}
              onChange={(e) => setTargetKeyword(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm font-normal"
            />
          </label>

          <label className="block text-xs font-bold text-slate-700">
            Article Body (Markdown)
            <textarea
              rows={5}
              placeholder="Markdown draft..."
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              className="mt-1.5 w-full rounded-2xl border border-stone-300 p-4 text-sm font-normal leading-relaxed"
            />
          </label>

          {title && draftEval.softWarnings.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              {draftEval.softWarnings.join(' ')}
            </div>
          )}

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <Sparkles className="h-4 w-4" /> Submit Article Proposal
          </button>
        </form>
      )}

      <div className="space-y-5">
        {scoped.map((art) => {
          const artBrand = visibleBrands.find((b) => b.id === art.brandId);
          const linkEntry = backlinkInput[art.id] ?? { target: artBrand?.articleTargets[0] ?? 'medium', url: '' };
          return (
            <div key={art.id} className="rounded-3xl border border-stone-200 bg-white p-6 lg:p-7 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-bold text-slate-800">
                      {artBrand?.name}
                    </span>
                    <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                      {art.kind}
                    </span>
                    <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-bold uppercase text-sky-800">
                      {art.status.replace('_', ' ')}
                    </span>
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900">{art.title}</h3>
                  <p className="text-xs text-slate-500">Keyword: {art.targetKeyword}</p>
                  {art.canonicalUrl && (
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                      <Globe className="h-4 w-4" /> Canonical: {art.canonicalUrl}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {can('publish_article', art.brandId) && (art.status === 'draft' || art.status === 'proposed') && (
                    <button
                      type="button"
                      onClick={() => approveArticle(art.id)}
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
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
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        <Globe className="h-4 w-4" />
                        {publishingArticleId === art.id
                          ? 'Publishing…'
                          : artBrand?.websiteCms.type === 'nerdit_firestore'
                            ? 'Send Draft via NERDIT Key'
                            : `Publish via ${artBrand?.websiteCms.type}`}
                      </button>
                    )}
                </div>
              </div>

              <div className="border-t border-stone-100 pt-4">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  External Syndication & Backlinks
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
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
                  <div className="mt-3 flex flex-wrap gap-2.5 text-xs">
                    <select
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
                      placeholder="Paste syndicated post URL..."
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
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-bold text-white"
                    >
                      <Plus className="h-4 w-4" /> Log Backlink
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
