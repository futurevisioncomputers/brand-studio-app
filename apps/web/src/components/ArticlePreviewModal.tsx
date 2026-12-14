import { useState, type ReactNode } from 'react';
import {
  buildArticleSyndicationKit,
  extractMarkdownImages,
  parseArticleMarkdownBlocks,
  type BrandArticle,
  type BrandProfile,
} from '@brand-studio/shared';
import { Check, ExternalLink, Globe, Image as ImageIcon, X } from 'lucide-react';
import { BrandAvatar } from './ui/BrandAvatar';

interface ArticlePreviewModalProps {
  article: BrandArticle;
  brand: BrandProfile;
  canApproveOrPublish: boolean;
  publishing?: boolean;
  onApprove?: () => void;
  onPublish?: () => void;
  onEditVisuals?: () => void;
  onClose: () => void;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={`b-${idx++}`}>{renderInlineMarkdown(token.slice(2, -2))}</strong>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code key={`c-${idx++}`} className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[12px] text-slate-900">
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
      if (linkMatch) {
        parts.push(
          <a
            key={`a-${idx++}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-teal-700 underline decoration-teal-300 underline-offset-2 hover:text-teal-900"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        parts.push(token);
      }
    }
    lastIndex = tokenRe.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export default function ArticlePreviewModal({
  article,
  brand,
  canApproveOrPublish,
  publishing = false,
  onApprove,
  onPublish,
  onEditVisuals,
  onClose,
}: ArticlePreviewModalProps) {
  const [tab, setTab] = useState<'website' | 'syndication'>('website');
  const blocks = parseArticleMarkdownBlocks(article.markdown);
  const inlineImages = extractMarkdownImages(article.markdown);
  const kit = buildArticleSyndicationKit(article, brand, 'medium');
  const teaserBlocks = parseArticleMarkdownBlocks(kit.excerptMarkdown);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Article Preview: ${article.title}`}
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <BrandAvatar brand={brand} size="sm" />
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-teal-700">Article Preview</p>
              <h2 className="text-sm font-extrabold text-slate-900 line-clamp-1">{article.title}</h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-stone-200 bg-stone-50 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setTab('website')}
                className={`rounded-lg px-3 py-1.5 transition ${tab === 'website' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Website view
              </button>
              <button
                type="button"
                onClick={() => setTab('syndication')}
                className={`rounded-lg px-3 py-1.5 transition ${tab === 'syndication' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Cross-post teaser
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="rounded-xl border border-stone-200 p-2 text-slate-600 hover:bg-stone-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-5">
          {/* Cover Banner */}
          {article.coverImageUrl ? (
            <div className="overflow-hidden rounded-2xl border border-stone-200 bg-stone-100 aspect-video">
              <img
                src={article.coverImageUrl}
                alt={`${article.title} cover`}
                className="h-full w-full object-cover"
              />
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <span className="flex items-center gap-2 font-semibold">
                <ImageIcon className="h-4 w-4 shrink-0" />
                No 16:9 cover image attached yet — add a Canva cover &amp; diagrams before publishing.
              </span>
              {onEditVisuals && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditVisuals();
                  }}
                  className="shrink-0 rounded-lg bg-amber-900 px-3 py-1.5 font-bold text-white"
                >
                  Add cover &amp; images
                </button>
              )}
            </div>
          )}

          {/* Meta Header */}
          <div className="space-y-2 border-b border-stone-100 pb-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-teal-50 px-3 py-0.5 font-bold text-teal-800">{article.kind}</span>
              <span className="rounded-full bg-stone-100 px-3 py-0.5 font-semibold text-slate-700">
                Keyword: {article.targetKeyword}
              </span>
              <span className="rounded-full bg-sky-50 px-3 py-0.5 font-semibold text-sky-900">
                {inlineImages.length} inline image{inlineImages.length === 1 ? '' : 's'}
              </span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{article.title}</h1>
            <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500">
              <Globe className="h-3.5 w-3.5 text-teal-700" />
              Canonical URL: <span className="font-semibold text-slate-800">{kit.canonicalUrl}</span>
            </p>
          </div>

          {tab === 'website' ? (
            <article className="space-y-4 text-sm leading-relaxed text-slate-800">
              {blocks.map((block, i) => {
                if (block.type === 'h1') {
                  return <h2 key={i} className="pt-2 text-xl font-extrabold text-slate-900">{renderInlineMarkdown(block.text)}</h2>;
                }
                if (block.type === 'h2') {
                  return <h3 key={i} className="pt-2 text-lg font-extrabold text-slate-900">{renderInlineMarkdown(block.text)}</h3>;
                }
                if (block.type === 'h3') {
                  return <h4 key={i} className="pt-1 text-base font-bold text-slate-900">{renderInlineMarkdown(block.text)}</h4>;
                }
                if (block.type === 'ul') {
                  return (
                    <ul key={i} className="list-disc space-y-1.5 pl-5 text-slate-700">
                      {block.items.map((item, j) => (
                        <li key={j}>{renderInlineMarkdown(item)}</li>
                      ))}
                    </ul>
                  );
                }
                if (block.type === 'ol') {
                  return (
                    <ol key={i} className="list-decimal space-y-1.5 pl-5 text-slate-700">
                      {block.items.map((item, j) => (
                        <li key={j}>{renderInlineMarkdown(item)}</li>
                      ))}
                    </ol>
                  );
                }
                if (block.type === 'blockquote') {
                  return (
                    <blockquote key={i} className="rounded-xl border-l-4 border-teal-600 bg-teal-50/70 px-4 py-2.5 text-slate-700">
                      {renderInlineMarkdown(block.text)}
                    </blockquote>
                  );
                }
                if (block.type === 'code') {
                  return (
                    <div key={i} className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-slate-100">
                      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <span>{block.lang || 'code'}</span>
                      </div>
                      <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed">
                        <code>{block.code}</code>
                      </pre>
                    </div>
                  );
                }
                if (block.type === 'table') {
                  return (
                    <div key={i} className="overflow-x-auto rounded-xl border border-stone-200">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="bg-stone-100 text-slate-900">
                          <tr>
                            {block.headers.map((h, j) => (
                              <th key={j} className="border-b border-stone-200 px-3 py-2 font-bold">{renderInlineMarkdown(h)}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {block.rows.map((row, r) => (
                            <tr key={r} className="border-b border-stone-100 last:border-b-0">
                              {row.map((cell, c) => (
                                <td key={c} className="px-3 py-2">{renderInlineMarkdown(cell)}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }
                if (block.type === 'image') {
                  return (
                    <figure key={i} className="my-3 overflow-hidden rounded-2xl border border-stone-200 bg-stone-50 p-2">
                      <img src={block.url} alt={block.alt} className="max-h-96 w-full rounded-xl object-contain" />
                      {block.alt && <figcaption className="mt-1.5 text-center text-xs font-medium text-slate-600">{block.alt}</figcaption>}
                    </figure>
                  );
                }
                return <p key={i}>{renderInlineMarkdown(block.text)}</p>;
              })}
            </article>
          ) : (
            <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50 p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Cross-post teaser sent to WordPress, Blogger, Tumblr, Telegraph &amp; Medium Importer
              </p>
              <div className="space-y-3 text-sm leading-relaxed text-slate-800">
                {teaserBlocks.map((block, i) => {
                  if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') {
                    return <h3 key={i} className="text-base font-extrabold text-slate-900">{renderInlineMarkdown(block.text)}</h3>;
                  }
                  if (block.type === 'ul') {
                    return (
                      <ul key={i} className="list-disc space-y-1 pl-5">
                        {block.items.map((item, j) => <li key={j}>{renderInlineMarkdown(item)}</li>)}
                      </ul>
                    );
                  }
                  if (block.type === 'ol') {
                    return (
                      <ol key={i} className="list-decimal space-y-1 pl-5">
                        {block.items.map((item, j) => <li key={j}>{renderInlineMarkdown(item)}</li>)}
                      </ol>
                    );
                  }
                  if (block.type === 'blockquote') {
                    return (
                      <blockquote key={i} className="border-l-4 border-teal-600 pl-3 italic text-slate-700">
                        {renderInlineMarkdown(block.text)}
                      </blockquote>
                    );
                  }
                  if (block.type === 'code') {
                    return (
                      <pre key={i} className="overflow-x-auto rounded-xl bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                        <code>{block.code}</code>
                      </pre>
                    );
                  }
                  if (block.type === 'table') {
                    return (
                      <div key={i} className="overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead><tr>{block.headers.map((h, j) => <th key={j} className="border-b border-stone-200 px-2 py-1 text-left font-bold">{renderInlineMarkdown(h)}</th>)}</tr></thead>
                          <tbody>{block.rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => <td key={ci} className="border-b border-stone-100 px-2 py-1">{renderInlineMarkdown(c)}</td>)}</tr>)}</tbody>
                        </table>
                      </div>
                    );
                  }
                  if (block.type === 'image') {
                    return <img key={i} src={block.url} alt={block.alt} className="max-h-72 rounded-xl border border-stone-200 object-contain" />;
                  }
                  return <p key={i}>{renderInlineMarkdown(block.text)}</p>;
                })}
              </div>
              <a
                href={kit.trackedUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 hover:underline"
              >
                Tracked backlink: {kit.trackedUrl} <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-stone-50 px-6 py-4">
          <div className="flex flex-wrap gap-2">
            {onEditVisuals && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditVisuals();
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-stone-100"
              >
                Edit text &amp; images
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {canApproveOrPublish && (article.status === 'draft' || article.status === 'proposed') && onApprove && (
              <button
                type="button"
                onClick={() => {
                  onApprove();
                  onClose();
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
              >
                <Check className="h-3.5 w-3.5" /> Approve article
              </button>
            )}
            {canApproveOrPublish &&
              brand.websiteCms.type !== 'none' &&
              article.status !== 'waiting_live' &&
              article.status !== 'published_site' &&
              article.status !== 'syndicated' &&
              onPublish && (
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => {
                    onPublish();
                    onClose();
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Globe className="h-3.5 w-3.5" />
                  {publishing ? 'Publishing…' : 'Publish to website'}
                </button>
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
