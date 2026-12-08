import { ROLE_LABELS, describeUserRoles } from '@brand-studio/shared';
import { Building2, Database, LogOut, Plus, RotateCcw, Terminal, UserCheck } from 'lucide-react';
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
    firebaseReady,
    signOutCloud,
    resetLocalDemo,
  } = useStudio();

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

        <span
          title="Checks VITE_CLI_BRIDGE_URL/health for a running local CLI bridge"
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
            cliBridgeOnline
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-stone-200 bg-stone-100 text-slate-600'
          }`}
        >
          <Terminal className="h-3.5 w-3.5" />
          {cliBridgeOnline ? 'CLI Bridge: Connected' : 'CLI Bridge: Offline'}
        </span>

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
