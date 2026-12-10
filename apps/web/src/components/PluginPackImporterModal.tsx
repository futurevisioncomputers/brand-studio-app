import { useMemo, useState } from 'react';
import {
  normalizePackMediaPath,
  parsePluginSocialPack,
  type BrandProfile,
  type ParsedPluginPack,
} from '@brand-studio/shared';
import { AlertCircle, CheckCircle2, FolderOpen, PackagePlus, Terminal, Upload, X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';
import { InfoTip } from './ui/InfoTip';
import { inspectMediaFile } from '../utils/mediaInspect';
import { SocialPlatformIcon } from './SocialPlatformBadge';

function findMatchedFile(fileMap: Map<string, File>, relPath: string): File | undefined {
  const clean = normalizePackMediaPath(relPath);
  const exact = fileMap.get(clean) || fileMap.get(clean.toLowerCase());
  if (exact) return exact;
  const base = clean.split('/').pop()?.toLowerCase() ?? '';
  for (const [k, f] of fileMap.entries()) {
    if (k.toLowerCase().endsWith(`/${base}`) || k.toLowerCase() === base) {
      return f;
    }
  }
  return undefined;
}

function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read manifest file.'));
    reader.readAsText(file);
  });
}

/**
 * Dual-mode Studio Plugin JSON Pack Importer:
 * 1) Browser folder/file selection (`social-pack.json` + media)
 * 2) Local folder path loaded through CLI Bridge (`/load-pack` + `/load-pack-file`)
 * All imported posts enter strictly as `pending` for Manager approval.
 */
export default function PluginPackImporterModal({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported?: (count: number, targetBrandId: string) => void;
}) {
  const {
    visibleBrands,
    activeBrand,
    posts,
    cliBridgeOnline,
    cliBridgeUrl,
    uploadMedia,
    createPost,
    setActiveBrandId,
    setActiveTab,
  } = useStudio();

  const fallbackBrand = activeBrand ?? visibleBrands[0];
  const [mode, setMode] = useState<'files' | 'bridge'>('files');
  const [localPackDir, setLocalPackDir] = useState('');
  const [rawJson, setRawJson] = useState('');
  const [fileMap, setFileMap] = useState<Map<string, File>>(new Map());
  const [parseError, setParseError] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const targetBrandGuess: BrandProfile | undefined = useMemo(() => {
    if (!rawJson.trim()) return fallbackBrand;
    try {
      const parsed = JSON.parse(rawJson) as { brandId?: string };
      if (parsed?.brandId) {
        return visibleBrands.find((b) => b.id === parsed.brandId) ?? fallbackBrand;
      }
    } catch {
      // handled below in parsedPack
    }
    return fallbackBrand;
  }, [rawJson, visibleBrands, fallbackBrand]);

  const { parsedPack, jsonErr } = useMemo<{ parsedPack: ParsedPluginPack | null; jsonErr: string }>(() => {
    if (!rawJson.trim()) return { parsedPack: null, jsonErr: '' };
    try {
      const jsonObj = JSON.parse(rawJson) as unknown;
      const b = targetBrandGuess;
      const bPosts = b ? posts.filter((p) => p.brandId === b.id) : [];
      return {
        parsedPack: parsePluginSocialPack(jsonObj, fallbackBrand?.id || 'futurevision', b, bPosts),
        jsonErr: '',
      };
    } catch (err) {
      return {
        parsedPack: null,
        jsonErr: err instanceof Error ? err.message : 'Invalid plugin pack JSON.',
      };
    }
  }, [rawJson, targetBrandGuess, fallbackBrand, posts]);

  async function handlePickedFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setParseError('');
    setStatusMsg('');

    const nextMap = new Map<string, File>();
    let manifestFile: File | null = null;
    const files = Array.from(fileList);

    for (const f of files) {
      const relRaw = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      const parts = relRaw.replace(/\\/g, '/').split('/');
      const rel = parts.length > 1 ? parts.slice(1).join('/') : parts[0];
      nextMap.set(rel, f);
      nextMap.set(f.name, f);
      if (f.name === 'social-pack.json' || (!manifestFile && f.name.toLowerCase().endsWith('.json'))) {
        manifestFile = f;
      }
    }

    setFileMap(nextMap);
    if (!manifestFile) {
      setParseError('No social-pack.json manifest found in the selected files/folder.');
      return;
    }
    setRawJson(await readFileText(manifestFile));
    setStatusMsg(`Loaded ${manifestFile.name} with ${files.length - 1} sibling file(s).`);
  }

  async function handleLoadFromBridge() {
    if (!cliBridgeOnline || !cliBridgeUrl || !localPackDir.trim()) return;
    setBusy(true);
    setParseError('');
    setStatusMsg('');
    try {
      const base = cliBridgeUrl.replace(/\/$/, '');
      const res = await fetch(`${base}/load-pack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packDir: localPackDir.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        pack?: unknown;
        files?: { key: string; relPath: string; contentType: string }[];
      };
      if (!res.ok || !data.ok || !data.pack) {
        throw new Error(data.error || 'Could not load social-pack.json from CLI Bridge.');
      }

      const nextMap = new Map<string, File>();
      for (const fMeta of data.files ?? []) {
        const binRes = await fetch(`${base}/load-pack-file`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ packDir: localPackDir.trim(), file: fMeta.relPath }),
        });
        if (!binRes.ok) {
          throw new Error(`Failed reading "${fMeta.relPath}" from CLI Bridge.`);
        }
        const blob = await binRes.blob();
        const filename = fMeta.key.split('/').pop() || 'asset';
        const fileObj = new File([blob], filename, { type: fMeta.contentType });
        nextMap.set(fMeta.key, fileObj);
        nextMap.set(filename, fileObj);
      }

      setFileMap(nextMap);
      setRawJson(JSON.stringify(data.pack, null, 2));
      setStatusMsg(`Loaded local pack via CLI Bridge (${(data.files ?? []).length} media asset(s)).`);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'CLI Bridge pack load failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportValidPosts() {
    if (!parsedPack) return;
    const targetBrand = visibleBrands.find((b) => b.id === parsedPack.brandId);
    if (!targetBrand) {
      setParseError(`Brand "${parsedPack.brandId}" is not enabled for your account.`);
      return;
    }

    const importable = parsedPack.entries.filter((e) => e.hardErrors.length === 0);
    if (importable.length === 0) {
      setParseError('Fix hard rule violations before importing posts.');
      return;
    }

    setBusy(true);
    setParseError('');
    try {
      let createdCount = 0;
      for (const entry of importable) {
        setStatusMsg(`Uploading media & proposing "${entry.title}" (${createdCount + 1}/${importable.length})…`);
        const mediaUrls: string[] = [];
        let primaryMeta = entry.draft.mediaMeta;

        for (const rel of entry.mediaFiles) {
          const matched = findMatchedFile(fileMap, rel);
          if (!matched) {
            throw new Error(`Missing local media file "${rel}" referenced by "${entry.title}".`);
          }
          if (!primaryMeta) {
            primaryMeta = await inspectMediaFile(matched);
          }
          const url = await uploadMedia(targetBrand.id, matched);
          mediaUrls.push(url);
        }

        let coverUrl: string | undefined;
        if (entry.coverFile) {
          const coverMatched = findMatchedFile(fileMap, entry.coverFile);
          if (coverMatched) {
            coverUrl = await uploadMedia(targetBrand.id, coverMatched);
          }
        }

        createPost({
          ...entry.draft,
          brandId: targetBrand.id,
          status: 'pending',
          mediaUrls,
          ...(primaryMeta ? { mediaMeta: primaryMeta } : {}),
          ...(coverUrl ? { coverUrl } : {}),
        });
        createdCount += 1;
      }

      setActiveBrandId(targetBrand.id);
      setActiveTab('calendar');
      onImported?.(createdCount, targetBrand.id);
      onClose();
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Pack import failed.');
    } finally {
      setBusy(false);
    }
  }

  const validCount = parsedPack ? parsedPack.entries.filter((e) => e.hardErrors.length === 0).length : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Import Studio Plugin Pack"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-2xl space-y-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 font-extrabold uppercase tracking-wide text-teal-800">
              <PackagePlus className="h-4 w-4" /> Import Studio Plugin JSON Pack
            </p>
            <h2 className="text-sm font-extrabold text-slate-900">
              Auto-import templates, media & captions (enters as Pending Manager approval)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close pack importer"
            className="rounded-lg border border-stone-200 p-1.5 text-slate-500 hover:bg-stone-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2 border-b border-stone-200 pb-2">
          <button
            type="button"
            onClick={() => setMode('files')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold ${
              mode === 'files' ? 'bg-slate-900 text-white' : 'bg-stone-100 text-slate-700'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" /> 1. Pick Pack Folder / Files
          </button>
          <button
            type="button"
            onClick={() => setMode('bridge')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold ${
              mode === 'bridge' ? 'bg-slate-900 text-white' : 'bg-stone-100 text-slate-700'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" /> 2. Push via Local CLI Bridge
          </button>
        </div>

        {mode === 'files' ? (
          <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
            <label className="block cursor-pointer rounded-xl border border-dashed border-stone-300 bg-white p-3 text-center hover:border-teal-600">
              <FolderOpen className="mx-auto h-5 w-5 text-teal-700" />
              <span className="mt-1 block font-extrabold text-slate-900">Select Plugin Output Folder</span>
              <span className="text-[11px] text-slate-500">Reads social-pack.json + all PNG/MP4 assets</span>
              <input
                type="file"
                {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                onChange={(e) => void handlePickedFiles(e.target.files)}
                className="hidden"
              />
            </label>
            <label className="block cursor-pointer rounded-xl border border-dashed border-stone-300 bg-white p-3 text-center hover:border-teal-600">
              <Upload className="mx-auto h-5 w-5 text-slate-700" />
              <span className="mt-1 block font-extrabold text-slate-900">Or Pick JSON + Media Files</span>
              <span className="text-[11px] text-slate-500">Select social-pack.json alongside images/videos</span>
              <input
                type="file"
                multiple
                accept=".json,application/json,image/*,video/*"
                onChange={(e) => void handlePickedFiles(e.target.files)}
                className="hidden"
              />
            </label>
          </div>
        ) : (
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-2">
            <p className="font-semibold text-slate-700">
              CLI Bridge status:{' '}
              <strong className={cliBridgeOnline ? 'text-emerald-700' : 'text-rose-700'}>
                {cliBridgeOnline ? `Connected (${cliBridgeUrl})` : 'Offline (start npm run cli-bridge)'}
              </strong>
            </p>
            <div className="flex items-center gap-2">
              <input
                value={localPackDir}
                onChange={(e) => setLocalPackDir(e.target.value)}
                placeholder={HELP_TEXT['packImport.bridgePath'].placeholder}
                className="flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2"
              />
              <InfoTip helpId="packImport.bridgePath" label="Plugin output folder path" />
              <button
                type="button"
                disabled={!cliBridgeOnline || busy || !localPackDir.trim()}
                onClick={() => void handleLoadFromBridge()}
                className="rounded-xl bg-slate-900 px-3.5 py-2 font-bold text-white disabled:opacity-40"
              >
                Load Folder
              </button>
            </div>
          </div>
        )}

        {(parseError || jsonErr) && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 font-semibold text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{parseError || jsonErr}</span>
          </div>
        )}

        {statusMsg && !parseError && (
          <p className="rounded-xl bg-teal-50 px-3 py-2 font-semibold text-teal-900">{statusMsg}</p>
        )}

        {parsedPack && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-100 px-3 py-2">
              <span className="font-extrabold text-slate-900">
                Target Brand: {targetBrandGuess?.name || parsedPack.brandId} · Pack {parsedPack.packId}
              </span>
              {parsedPack.templateSource && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                  Template: {parsedPack.templateSource}
                </span>
              )}
            </div>

            {parsedPack.entries.map((entry) => {
              const allMediaPresent = entry.mediaFiles.every((m) => Boolean(findMatchedFile(fileMap, m)));
              return (
                <div key={entry.index} className="rounded-xl border border-stone-200 p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-slate-700">
                        {entry.format}
                      </span>
                      <span className="font-extrabold text-slate-900">{entry.title}</span>
                    </div>
                    {entry.hardErrors.length === 0 && allMediaPresent ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" /> Ready (Pending Approval)
                      </span>
                    ) : (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                        {entry.hardErrors[0] || 'Missing media file'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {entry.platforms.map((p) => (
                      <span key={p} className="inline-flex items-center gap-1 rounded bg-stone-100 px-2 py-0.5 text-[10px] font-bold capitalize text-slate-700">
                        <SocialPlatformIcon platform={p} className="h-3 w-3" />
                        {p === 'google_business' ? 'GBP' : p}
                      </span>
                    ))}
                    {entry.mediaFiles.map((m) => {
                      const matched = Boolean(findMatchedFile(fileMap, m));
                      return (
                        <span
                          key={m}
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                            matched ? 'bg-teal-50 text-teal-800' : 'bg-rose-50 text-rose-800'
                          }`}
                        >
                          {matched ? '✓' : 'Missing:'} {m}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-stone-300 px-4 py-2 font-bold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !parsedPack || validCount === 0}
            onClick={() => void handleImportValidPosts()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 font-bold text-white hover:bg-teal-800 disabled:opacity-40"
          >
            <PackagePlus className="h-4 w-4" />
            {busy ? 'Importing Pack…' : `Upload Media & Propose ${validCount} Post(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
