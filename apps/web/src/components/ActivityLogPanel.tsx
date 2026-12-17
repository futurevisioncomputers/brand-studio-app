import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Download, KeyRound, RefreshCw, ScrollText, Search } from 'lucide-react';
import {
  AUDIT_CATEGORIES,
  AUDIT_CATEGORY_LABELS,
  AUDIT_RETENTION_DAYS,
  auditActorText,
  auditEntriesToCsv,
  auditLogFilename,
  formatIst,
  type AuditCategory,
  type AuditEntry,
  type AuditFilter,
  type AuditResult,
} from '@brand-studio/shared';
import { loadActivityPage, loadAllActivityForDownload } from '../services/activityLog';
import { cloudGetAdminMcpToken, cloudRotateAdminMcpToken } from '../services/cloudStore';
import { useStudio } from '../context/StudioContext';

type Row = AuditEntry & { id: string };

const RESULT_STYLE: Record<AuditResult, { text: string; chip: string }> = {
  ok: { text: 'Done', chip: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  failed: { text: 'Failed', chip: 'bg-amber-50 text-amber-900 border-amber-200' },
  denied: { text: 'Refused', chip: 'bg-rose-50 text-rose-800 border-rose-200' },
};

function DetailsLine({ e }: { e: Row }) {
  const parts = Object.entries(e.details ?? {})
    .filter(([, v]) => v !== '' && v !== undefined && v !== null)
    .map(([k, v]) => `${k}: ${String(v)}`);
  return (
    <div className="space-y-1 text-[11px] text-slate-600">
      {parts.length > 0 && <p className="break-words">{parts.join(' · ')}</p>}
      {e.error && <p className="break-words font-semibold text-amber-900">Error: {e.error}</p>}
      <p className="break-words text-slate-400">
        {[e.targetType && e.targetId ? `${e.targetType} ${e.targetId}` : '', e.ip ? `IP ${e.ip}` : '', e.deviceId ? `device ${e.deviceId}` : '', e.source]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  );
}

/** Admin-only page: search and filter the activity log (owner ask, 2026-12-17). */
export default function ActivityLogPanel() {
  const { allBrands: brands } = useStudio();
  const [category, setCategory] = useState<AuditCategory | ''>('');
  const [result, setResult] = useState<AuditResult | ''>('');
  const [brandId, setBrandId] = useState('');
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [nextAfter, setNextAfter] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<'csv' | 'json' | null>(null);
  const [downloadNote, setDownloadNote] = useState('');
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [adminMcpToken, setAdminMcpToken] = useState<string | null>(null);
  const [adminMcpBusy, setAdminMcpBusy] = useState(false);
  const [mcpCopied, setMcpCopied] = useState(false);

  const mcpBaseUrl = typeof window !== 'undefined' ? `${window.location.origin}/api/mcp` : 'https://fv-brand-studio.web.app/api/mcp';

  useEffect(() => {
    if (!mcpOpen || adminMcpToken !== null) return;
    setAdminMcpBusy(true);
    void cloudGetAdminMcpToken()
      .then((r) => setAdminMcpToken(r.mcpToken || ''))
      .catch(() => setAdminMcpToken(''))
      .finally(() => setAdminMcpBusy(false));
  }, [mcpOpen, adminMcpToken]);

  const handleRotateAdminMcp = async () => {
    setAdminMcpBusy(true);
    try {
      const r = await cloudRotateAdminMcpToken();
      setAdminMcpToken(r.mcpToken);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not rotate Admin MCP token.');
    } finally {
      setAdminMcpBusy(false);
    }
  };

  const filter: AuditFilter = useMemo(() => ({ category, result, brandId, text }), [category, result, brandId, text]);
  const brandName = useCallback((id?: string) => (id ? brands.find((b) => b.id === id)?.name || id : ''), [brands]);

  const load = useCallback(
    async (more: boolean) => {
      setBusy(true);
      setErr('');
      try {
        const page = await loadActivityPage(filter, more ? nextAfter : undefined);
        setRows((prev) => (more ? [...prev, ...page.entries] : page.entries));
        setNextAfter(page.nextAfter);
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Could not load the activity log.');
      } finally {
        setBusy(false);
      }
    },
    [filter, nextAfter],
  );

  // Reload when a filter changes; the text search waits until the person stops typing.
  useEffect(() => {
    const t = setTimeout(() => void load(false), text ? 400 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, result, brandId, text]);

  const downloadLog = useCallback(
    async (format: 'csv' | 'json') => {
      setDownloading(format);
      setDownloadNote('');
      setErr('');
      try {
        const all =
          nextAfter === undefined
            ? { entries: rows, truncated: false }
            : await loadAllActivityForDownload(filter, { entries: rows, nextAfter });
        const content =
          format === 'csv'
            ? `\uFEFF${auditEntriesToCsv(all.entries, brandName)}`
            : JSON.stringify(all.entries, null, 2);
        const mime = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = auditLogFilename(format);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setDownloadNote(
          all.truncated
            ? `Downloaded ${all.entries.length} matching entries (capped at first 2,000 scanned).`
            : `Downloaded ${all.entries.length} matching entr${all.entries.length === 1 ? 'y' : 'ies'}.`,
        );
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Could not download the activity log.');
      } finally {
        setDownloading(null);
      }
    },
    [brandName, filter, nextAfter, rows],
  );

  return (
    <div className="max-w-4xl rounded-3xl border border-stone-200 bg-white p-6 lg:p-8 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
            <ScrollText className="h-5 w-5" /> Activity log
          </h2>
          <p className="text-xs text-slate-500">
            Sign-ins, posts, articles, publishing, WhatsApp, Canva and AI tools, team and settings changes, and refused access.
            Times are India time. Entries are kept {AUDIT_RETENTION_DAYS} days and nobody can change or delete them from the app.
            Passwords, keys, codes, QR codes and message text are never stored.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="#download-activity-csv"
            onClick={(ev) => {
              ev.preventDefault();
              if (!busy && !downloading) void downloadLog('csv');
            }}
            aria-disabled={busy || downloading !== null}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-100 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {downloading === 'csv' ? 'Preparing CSV…' : 'Download log (CSV)'}
          </a>
          <a
            href="#download-activity-json"
            onClick={(ev) => {
              ev.preventDefault();
              if (!busy && !downloading) void downloadLog('json');
            }}
            aria-disabled={busy || downloading !== null}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:bg-stone-100 aria-disabled:pointer-events-none aria-disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            {downloading === 'json' ? 'Preparing…' : 'JSON'}
          </a>
          <button
            type="button"
            onClick={() => void load(false)}
            disabled={busy || downloading !== null}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-4">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as AuditCategory | '')}
          aria-label="Kind of activity"
          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All kinds</option>
          {AUDIT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {AUDIT_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        <select
          value={result}
          onChange={(e) => setResult(e.target.value as AuditResult | '')}
          aria-label="Result"
          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">Any result</option>
          <option value="ok">Done</option>
          <option value="failed">Failed</option>
          <option value="denied">Refused</option>
        </select>
        <select
          value={brandId}
          onChange={(e) => setBrandId(e.target.value)}
          aria-label="Brand"
          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All brands</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm">
          <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search who, what, IP"
            aria-label="Search the activity log"
            className="min-w-0 flex-1 bg-transparent outline-none"
          />
        </label>
      </div>
      <p className="text-[11px] text-slate-400">
        The search looks through the entries loaded so far. Press Load older to search further back.
      </p>

      {downloadNote && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">{downloadNote}</p>
      )}
      {err && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">{err}</p>}

      {!busy && !err && rows.length === 0 && (
        <p className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-700">No entries match.</p>
      )}

      {rows.length > 0 && (
        <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200">
          {rows.map((e) => {
            const style = RESULT_STYLE[e.result] ?? RESULT_STYLE.ok;
            const isOpen = open === e.id;
            return (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : e.id)}
                  aria-expanded={isOpen}
                  className="grid w-full grid-cols-[7.5rem_1fr_auto] items-start gap-3 px-4 py-3 text-left hover:bg-stone-50"
                >
                  <span className="text-[11px] font-semibold text-slate-500">{formatIst(e.at)}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-slate-900">{e.label}</span>
                    <span className="block truncate text-xs text-slate-600">
                      {auditActorText(e)}
                      {e.brandId ? ` · ${brandName(e.brandId)}` : ''}
                      {` · ${AUDIT_CATEGORY_LABELS[e.category] ?? e.category}`}
                      {e.details?.fields ? ` · ${String(e.details.fields)}` : e.details?.title ? ` · ${String(e.details.title)}` : ''}
                    </span>
                  </span>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${style.chip}`}>{style.text}</span>
                </button>
                {isOpen && (
                  <div className="px-4 pb-3 sm:pl-[9.25rem]">
                    <DetailsLine e={e} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {nextAfter !== undefined && (
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={busy}
          className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-stone-100 disabled:opacity-50"
        >
          {busy ? 'Loading…' : 'Load older'}
        </button>
      )}

      <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
              <KeyRound className="h-4 w-4 text-indigo-600" /> Admin MCP (Logs &amp; Server Usage)
            </p>
            <p className="text-xs text-slate-500">
              Connect Claude, Codex, or Gemini to read system-wide error reports, PC provider health, and server usage history via{' '}
              <code>admin_usage_and_error_report</code> &amp; <code>brand_activity_report</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMcpOpen((v) => !v)}
            className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-100"
          >
            {mcpOpen ? 'Hide MCP key' : 'Show MCP setup'}
          </button>
        </div>

        {mcpOpen && (
          <div className="space-y-2 border-t border-stone-200 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRotateAdminMcp()}
                disabled={adminMcpBusy}
                className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {adminMcpBusy ? 'Working…' : adminMcpToken ? 'Rotate Admin MCP key' : 'Generate Admin MCP key'}
              </button>
              {adminMcpToken && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${mcpBaseUrl}/${adminMcpToken}`);
                    setMcpCopied(true);
                    setTimeout(() => setMcpCopied(false), 1800);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-100"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {mcpCopied ? 'Copied URL' : 'Copy MCP URL'}
                </button>
              )}
            </div>
            {adminMcpToken ? (
              <p className="break-all rounded-xl border border-stone-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-700">
                {`${mcpBaseUrl}/${adminMcpToken}`}
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                {adminMcpBusy ? 'Checking Admin MCP key…' : 'No Admin MCP key generated yet. Brand MCP tokens also support brand_activity_report for their own brand.'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
