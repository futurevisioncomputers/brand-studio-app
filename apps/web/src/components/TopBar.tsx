import { useState } from 'react';
import { ROLE_LABELS, describeUserRoles } from '@brand-studio/shared';
import { Building2, Database, LogOut, Plus, RefreshCw, RotateCcw, Terminal, UserCheck } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function TopBar({ onOpenAddBrand }: { onOpenAddBrand: () => void }) {
  const {
    visibleBrands,
    activeBrandId,
    setActiveBrandId,
    activeBrandRole,
    currentUser,
    users,
    switchDemoUser,
    can,
    cliBridgeOnline,
    cliBridgeUrl,
    cliBridgeProvider,
    cliBridgeAvailableProviders,
    cliBridgePreferredProvider,
    setCliBridgeUrl,
    setCliBridgePreferredProvider,
    checkCliBridge,
    firebaseReady,
    signOutCloud,
    resetLocalDemo,
  } = useStudio();
  const [bridgePanelOpen, setBridgePanelOpen] = useState(false);
  const [bridgeDraftUrl, setBridgeDraftUrl] = useState(cliBridgeUrl);
  const [checkingBridge, setCheckingBridge] = useState(false);

  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-5 py-3 backdrop-blur">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-sm font-black text-white">
            BS
          </div>
          <div>
            <p className="text-sm font-extrabold tracking-tight text-slate-900">Brand Studio</p>
            <p className="text-[11px] font-medium text-slate-500">Multi-Brand Social & Article Hub</p>
          </div>
        </div>

        <div className="hidden h-6 w-px bg-stone-200 sm:block" />

        <label className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
          <Building2 className="h-4 w-4 text-slate-500" />
          <span className="sr-only">Active brand</span>
          <select
            aria-label="Active brand"
            value={activeBrandId}
            onChange={(e) => setActiveBrandId(e.target.value)}
            className="bg-transparent font-bold text-slate-900 focus:outline-none"
          >
            {visibleBrands.length === 0 && <option value="">No Brands Assigned</option>}
            {visibleBrands.length > 1 && <option value="all">All Allowed Brands ({visibleBrands.length})</option>}
            {visibleBrands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>

        {activeBrandRole && (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700">
            Role: {ROLE_LABELS[activeBrandRole]}
          </span>
        )}

        {can('create_brand') && (
          <button
            type="button"
            onClick={onOpenAddBrand}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Brand
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <span
          title={
            firebaseReady
              ? 'Connected to Firebase project'
              : 'Firebase env not configured — edits persist locally in browser storage'
          }
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
            firebaseReady
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          <Database className="h-3.5 w-3.5" />
          {firebaseReady ? 'Firebase Connected' : 'Local Storage (No Firebase)'}
        </span>

        {!firebaseReady && (
          <button
            type="button"
            onClick={resetLocalDemo}
            title="Reset browser localStorage back to initial sample state"
            className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-stone-100"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setBridgeDraftUrl(cliBridgeUrl);
              setBridgePanelOpen((v) => !v);
            }}
            title="Configure or test your local LLM CLI Bridge (zero paid API keys)"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
              cliBridgeOnline
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-stone-200 bg-stone-100 text-slate-600 hover:bg-stone-200'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            {cliBridgeOnline
              ? `CLI Bridge: Connected (${cliBridgePreferredProvider === 'auto' ? cliBridgeProvider || 'CLI' : cliBridgePreferredProvider})`
              : 'CLI Bridge: Offline'}
          </button>

          {bridgePanelOpen && (
            <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-stone-200 bg-white p-4 shadow-lg z-30 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <p className="font-extrabold text-slate-900">Local LLM CLI Bridge</p>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    cliBridgeOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {cliBridgeOnline
                    ? `Online (${cliBridgePreferredProvider === 'auto' ? cliBridgeProvider || 'CLI' : cliBridgePreferredProvider})`
                    : 'Offline'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                Runs Codex, Claude Code, or Gemini CLI locally on your computer with zero cloud API keys:
              </p>
              <code className="block rounded-lg bg-stone-100 px-2.5 py-1.5 font-mono text-[11px] text-slate-800">
                npm run cli-bridge
              </code>
              <label className="block text-[11px] font-bold text-slate-700">
                Local AI CLI Provider
                <select
                  aria-label="Local AI CLI Provider"
                  value={cliBridgePreferredProvider}
                  onChange={(e) => setCliBridgePreferredProvider(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <option value="auto">
                    Auto {cliBridgeProvider ? `(default: ${cliBridgeProvider})` : '(codex -> claude -> gemini)'}
                  </option>
                  {(['codex', 'claude', 'gemini'] as const).map((p) => {
                    const detected = cliBridgeAvailableProviders.includes(p);
                    return (
                      <option key={p} value={p}>
                        {p} {cliBridgeOnline ? (detected ? '(detected)' : '(not on PATH)') : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label className="block text-[11px] font-bold text-slate-700">
                Local Bridge URL
                <input
                  value={bridgeDraftUrl}
                  onChange={(e) => setBridgeDraftUrl(e.target.value)}
                  placeholder="http://127.0.0.1:4319"
                  className="mt-1 w-full rounded-xl border border-stone-300 px-2.5 py-1.5 text-xs font-normal"
                />
              </label>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBridgePanelOpen(false)}
                  className="rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-stone-100"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={checkingBridge}
                  onClick={async () => {
                    setCheckingBridge(true);
                    setCliBridgeUrl(bridgeDraftUrl);
                    await checkCliBridge(bridgeDraftUrl);
                    setCheckingBridge(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${checkingBridge ? 'animate-spin' : ''}`} />
                  {checkingBridge ? 'Checking…' : 'Save & Test'}
                </button>
              </div>
            </div>
          )}
        </div>

        {firebaseReady ? (
          <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs">
            <UserCheck className="h-4 w-4 text-teal-700" />
            <span className="font-semibold text-slate-800">
              {currentUser.displayName} ({describeUserRoles(currentUser)})
            </span>
            <button
              type="button"
              onClick={() => void signOutCloud()}
              className="ml-1 inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-stone-100"
            >
              <LogOut className="h-3 w-3" /> Sign Out
            </button>
          </div>
        ) : (
          <label className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs">
            <UserCheck className="h-4 w-4 text-teal-700" />
            <select
              aria-label="Switch active user role"
              value={currentUser.uid}
              onChange={(e) => switchDemoUser(e.target.value)}
              className="max-w-64 bg-transparent font-semibold text-slate-800 focus:outline-none"
            >
              {users.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.displayName} ({describeUserRoles(u)})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </header>
  );
}
