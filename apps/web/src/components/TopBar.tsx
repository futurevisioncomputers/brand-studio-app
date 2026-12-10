import { useState } from 'react';
import { ROLE_LABELS, describeUserRoles } from '@brand-studio/shared';
import { Building2, Database, LogOut, Plus, RefreshCw, RotateCcw, Terminal, UserCheck, X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function TopBar({ onOpenAddBrand }: { onOpenAddBrand: () => void }) {
  const {
    visibleBrands,
    activeBrand,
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
    <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-5 py-3.5 lg:px-8">
        <div className="flex flex-wrap items-center gap-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-900 text-sm font-black text-white shadow-xs">
              BS
            </div>
            <div>
              <p className="text-base font-extrabold tracking-tight text-slate-900">Brand Studio</p>
              <p className="text-xs font-medium text-slate-500">Multi-Brand Content Workspace</p>
            </div>
          </div>

          <div className="hidden h-7 w-px bg-stone-200 sm:block" />

          <label className="flex items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-stone-300">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: activeBrand?.creative.primaryColor ?? '#0f172a' }}
            />
            <Building2 className="h-4 w-4 text-slate-500" />
            <span className="sr-only">Active brand</span>
            <select
              aria-label="Active brand"
              value={activeBrandId}
              onChange={(e) => setActiveBrandId(e.target.value)}
              className="bg-transparent font-bold text-slate-900 focus:outline-none focus:shadow-none"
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
            <span className="rounded-full border border-stone-200 bg-stone-100 px-3 py-1 text-xs font-bold text-slate-700">
              {ROLE_LABELS[activeBrandRole]}
            </span>
          )}

          {can('create_brand') && (
            <button
              type="button"
              onClick={onOpenAddBrand}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Add Brand
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setBridgeDraftUrl(cliBridgeUrl);
                setBridgePanelOpen((v) => !v);
              }}
              title="Open Workspace Tools & Local AI CLI Bridge settings"
              className={`inline-flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs font-bold transition ${
                cliBridgeOnline
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-stone-200 bg-stone-50 text-slate-700 hover:bg-stone-100'
              }`}
            >
              <Terminal className="h-4 w-4" />
              <span>
                {cliBridgeOnline
                  ? `CLI Bridge: Connected (${cliBridgePreferredProvider === 'auto' ? cliBridgeProvider || 'CLI' : cliBridgePreferredProvider})`
                  : 'CLI Bridge: Offline'}
              </span>
              <span
                className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                  firebaseReady ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                }`}
              >
                {firebaseReady ? 'Cloud' : 'Local'}
              </span>
            </button>

            {bridgePanelOpen && (
              <div className="studio-animate-in absolute right-0 z-30 mt-2 w-96 max-w-[92vw] rounded-3xl border border-stone-200 bg-white p-5 shadow-xl space-y-4 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">Local LLM CLI Bridge & Workspace</p>
                    <p className="mt-0.5 text-slate-500">
                      Draft posts and articles with your local AI CLI — zero API billing.
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close bridge panel"
                    onClick={() => setBridgePanelOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-stone-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div
                  className={`flex items-center justify-between rounded-2xl border px-3.5 py-2.5 ${
                    firebaseReady
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 font-bold">
                    <Database className="h-4 w-4" />
                    {firebaseReady ? 'Firebase Connected' : 'Local Storage Mode (Demo)'}
                  </span>
                  {!firebaseReady && (
                    <button
                      type="button"
                      onClick={resetLocalDemo}
                      className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-2.5 py-1 font-bold text-amber-950 hover:bg-amber-100"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset Data
                    </button>
                  )}
                </div>

                <div className="space-y-2.5 rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">Bridge Status</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        cliBridgeOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {cliBridgeOnline
                        ? `Online (${cliBridgePreferredProvider === 'auto' ? cliBridgeProvider || 'CLI' : cliBridgePreferredProvider})`
                        : 'Offline'}
                    </span>
                  </div>
                  <p className="text-slate-600">Start the bridge in your terminal whenever you want AI drafting:</p>
                  <code className="block rounded-xl bg-white px-3 py-2 font-mono text-xs text-slate-800 border border-stone-200">
                    npm run cli-bridge
                  </code>
                </div>

                <label className="block font-bold text-slate-700">
                  Local AI CLI Provider
                  <select
                    aria-label="Local AI CLI Provider"
                    value={cliBridgePreferredProvider}
                    onChange={(e) => setCliBridgePreferredProvider(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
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

                <label className="block font-bold text-slate-700">
                  Local Bridge URL
                  <input
                    value={bridgeDraftUrl}
                    onChange={(e) => setBridgeDraftUrl(e.target.value)}
                    placeholder="http://127.0.0.1:4319"
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 text-xs font-normal"
                  />
                </label>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setBridgePanelOpen(false)}
                    className="rounded-xl px-3 py-2 text-xs font-bold text-slate-600 hover:bg-stone-100"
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
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingBridge ? 'animate-spin' : ''}`} />
                    {checkingBridge ? 'Checking…' : 'Save & Test'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {firebaseReady ? (
            <div className="flex items-center gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs">
              <UserCheck className="h-4 w-4 text-teal-700" />
              <span className="font-semibold text-slate-800">
                {currentUser.displayName} ({describeUserRoles(currentUser)})
              </span>
              <button
                type="button"
                onClick={() => void signOutCloud()}
                className="ml-1 inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-stone-100"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </div>
          ) : (
            <label className="flex items-center gap-2 rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs">
              <UserCheck className="h-4 w-4 text-teal-700" />
              <select
                aria-label="Switch active user role"
                value={currentUser.uid}
                onChange={(e) => switchDemoUser(e.target.value)}
                className="max-w-64 bg-transparent font-semibold text-slate-800 focus:outline-none focus:shadow-none"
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
      </div>
    </header>
  );
}
