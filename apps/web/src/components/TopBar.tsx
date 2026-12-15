import { useEffect, useRef, useState } from 'react';
import { ROLE_LABELS, describeUserRoles } from '@brand-studio/shared';
import { ChevronDown, HelpCircle, LogOut, Plus, Settings, UserCheck } from 'lucide-react';
import { useStudio } from '../context/StudioContext';
import { BrandAvatar } from './ui/BrandAvatar';
import { InfoTip } from './ui/InfoTip';
import PcStatusPill from './PcStatusPill';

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
    firebaseReady,
    signOutCloud,
    showHelpIcons,
    setShowHelpIcons,
    setActiveTab,
    setSettingsSection,
    pcStatus,
  } = useStudio();

  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!profileOpen) return;
    function onDown(e: MouseEvent | TouchEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setProfileOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [profileOpen]);

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-4 lg:h-16 lg:px-8">
        {/* Left: Logo + Brand Switcher */}
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex shrink-0 items-center gap-2.5 text-left"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-xs font-black text-white shadow-2xs">
              BS
            </span>
            <span className="hidden font-extrabold tracking-tight text-slate-900 sm:inline text-base">
              Brand Studio
            </span>
          </button>

          <div className="hidden h-6 w-px bg-stone-200 sm:block" />

          <div className="flex min-w-0 items-center gap-1">
            <div className="flex min-w-0 items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1.5 hover:border-stone-300">
              {activeBrand && <BrandAvatar brand={activeBrand} size="sm" />}
              <select
                aria-label="Active brand"
                value={activeBrandId}
                onChange={(e) => {
                  if (e.target.value === '__add_brand__') {
                    onOpenAddBrand();
                    return;
                  }
                  setActiveBrandId(e.target.value);
                }}
                className="max-w-[150px] truncate bg-transparent text-sm font-bold text-slate-900 focus:outline-none focus:shadow-none sm:max-w-[230px]"
              >
                {visibleBrands.length === 0 && <option value="">No Brands Assigned</option>}
                {visibleBrands.length > 1 && <option value="all">All Brands ({visibleBrands.length})</option>}
                {visibleBrands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
                {can('create_brand') && <option value="__add_brand__">+ Add new brand…</option>}
              </select>
            </div>
            <InfoTip helpId="topbar.brandSwitcher" visible={showHelpIcons} className="hidden sm:inline-flex" />
          </div>

          {can('create_brand') && (
            <button
              type="button"
              onClick={onOpenAddBrand}
              className="hidden md:inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-stone-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add brand</span>
            </button>
          )}
        </div>

        {/* Right: Help (?) + Profile Menu */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Owner 2026-12-14: the PC helper's state, from the server's PC signal (works on a phone too). */}
          {firebaseReady && <PcStatusPill status={pcStatus} />}
          <button
            type="button"
            aria-label="Help & guides"
            onClick={() => setActiveTab('help')}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-stone-50"
          >
            <HelpCircle className="h-4 w-4 text-teal-700" />
            <span className="hidden sm:inline">Help</span>
          </button>

          {firebaseReady && (
            <button
              type="button"
              aria-label="Sign out of Brand Studio"
              onClick={() => void signOutCloud()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-sm font-bold text-rose-800 hover:bg-rose-100"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          )}

          <div ref={profileRef} className="relative">
            <button
              type="button"
              aria-label="Account & help preferences"
              aria-expanded={profileOpen}
              onClick={() => setProfileOpen((v) => !v)}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-bold text-slate-800 hover:bg-stone-100"
            >
              <UserCheck className="h-4 w-4 text-teal-700" />
              <span className="hidden max-w-[140px] truncate sm:inline">{currentUser.displayName}</span>
              {activeBrandRole && (
                <span className="hidden rounded-full bg-white px-2 py-0.5 text-xs font-bold text-slate-600 md:inline">
                  {ROLE_LABELS[activeBrandRole].split(' ')[0]}
                </span>
              )}
              <ChevronDown className="h-4 w-4 text-slate-500" />
            </button>

            {profileOpen && (
              <div className="studio-animate-in absolute right-0 z-50 mt-2 w-80 max-w-[92vw] rounded-2xl border border-stone-200 bg-white p-4 shadow-xl space-y-3 text-sm">
                <div className="border-b border-stone-100 pb-3">
                  <p className="font-extrabold text-slate-900">{currentUser.displayName}</p>
                  <p className="text-xs text-slate-500">{describeUserRoles(currentUser)}</p>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5">
                  <div>
                    <span className="block text-sm font-bold text-slate-900">Show (i) help icons</span>
                    <span className="block text-xs text-slate-500">Plain-English explanations on controls</span>
                  </div>
                  <input
                    type="checkbox"
                    aria-label="Show (i) help icons"
                    checked={showHelpIcons}
                    onChange={(e) => setShowHelpIcons(e.target.checked)}
                    className="h-5 w-5 accent-teal-700"
                  />
                </label>

                {!firebaseReady && (
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-slate-600">Preview role (demo mode)</span>
                    <select
                      aria-label="Switch active user role"
                      value={currentUser.uid}
                      onChange={(e) => {
                        switchDemoUser(e.target.value);
                        setProfileOpen(false);
                      }}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                    >
                      {users.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} ({describeUserRoles(u)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {can('manage_users') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsSection('system');
                      setActiveTab('settings');
                      setProfileOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl border border-stone-200 px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-stone-50"
                  >
                    <Settings className="h-4 w-4 text-slate-500" />
                    System &amp; AI bridge settings
                  </button>
                )}

                {firebaseReady && (
                  <button
                    type="button"
                    onClick={() => void signOutCloud()}
                    className="flex w-full items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-left text-xs font-bold text-rose-800 hover:bg-rose-100"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
