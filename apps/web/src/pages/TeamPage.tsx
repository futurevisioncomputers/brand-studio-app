import { useState } from 'react';
import { describeUserRoles, type BrandScopedRole, type GlobalRole, type UserProfile } from '@brand-studio/shared';
import {
  Check,
  CheckCircle2,
  Copy,
  Link2,
  Pencil,
  Shield,
  ShieldOff,
  ShieldPlus,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { InfoTip } from '../components/ui/InfoTip';
import { Field, SlideOverDrawer } from '../components/ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

type RoleExplorerKey = 'admin' | 'manager' | 'brand_manager' | 'poster';

const ROLE_CAPABILITIES: Record<
  RoleExplorerKey,
  { title: string; scope: string; summary: string; canDo: string[]; cannotDo: string[] }
> = {
  admin: {
    title: 'Admin (Full Owner)',
    scope: 'All Brands',
    summary: 'Complete workspace authority across brands, users, tokens, approvals, and publishing.',
    canDo: [
      'Create new brands & edit brand rules',
      'Invite team members & change any role',
      'Connect social accounts & website CMS keys',
      'Approve, schedule, and publish immediately',
    ],
    cannotDo: ['No restrictions — full control'],
  },
  manager: {
    title: 'Manager (Approver)',
    scope: 'All Brands or Assigned Brand',
    summary: 'Reviews drafts from writers, approves schedules, and triggers publishing.',
    canDo: [
      'Approve or skip proposed posts & articles',
      'Edit brand rules & schedule times',
      'Publish scheduled items immediately',
      'View results & manage enquiries',
    ],
    cannotDo: ['Cannot invite/disable team members (when scoped)', 'Cannot change system tools (unless Admin)'],
  },
  brand_manager: {
    title: 'Brand Manager (Client Self-Serve)',
    scope: 'Per-Brand Assigned',
    summary: 'Manages their own assigned brand: connects accounts & tokens, writes & publishes articles, approves posts, and replies to leads.',
    canDo: [
      'Connect social accounts, blog keys & WhatsApp credentials for assigned brand',
      'Create, approve, schedule & publish posts and articles',
      'Update brand colors, posting times, bio page & view results',
    ],
    cannotDo: [
      'Cannot access unassigned client brands',
      'Cannot invite team members or change system developer tools',
    ],
  },
  poster: {
    title: 'Poster (Post by hand)',
    scope: 'Per-Brand Assigned',
    summary: 'Uploads manual Instagram Music Reels, Story stickers, and weekly Google Business tasks.',
    canDo: [
      'View Post by hand queue for assigned brands',
      'Download approved media & copy captions',
      'Mark manual posts live & paste post URL',
    ],
    cannotDo: [
      'Cannot create new drafts or edit brand rules',
      'Cannot change schedules or view unassigned brands',
    ],
  },
};

export default function TeamPage() {
  const { currentUser, users, allBrands, upsertUser, generateMemberInviteLink, showHelpIcons, showToast } = useStudio();
  const [exploredRole, setExploredRole] = useState<RoleExplorerKey>('brand_manager');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [globalRole, setGlobalRole] = useState<GlobalRole | ''>('');
  const [brandRoles, setBrandRoles] = useState<Record<string, BrandScopedRole | ''>>({});
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [inviteInfo, setInviteInfo] = useState<{
    email: string;
    displayName: string;
    passwordSetupLink?: string;
    note: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  const appLoginUrl = typeof window !== 'undefined' ? window.location.origin : 'https://fv-brand-studio.web.app';

  function setBrandRole(brandId: string, role: BrandScopedRole | '') {
    setBrandRoles((prev) => ({ ...prev, [brandId]: role }));
  }

  function openInviteNew() {
    setEditingUid(null);
    setDisplayName('');
    setEmail('');
    setGlobalRole('');
    setBrandRoles({});
    setErrorMsg('');
    setDrawerOpen(true);
  }

  function startEdit(u: UserProfile) {
    setEditingUid(u.uid);
    setDisplayName(u.displayName);
    setEmail(u.email);
    setGlobalRole(u.globalRole ?? '');
    const map: Record<string, BrandScopedRole | ''> = {};
    for (const [bId, role] of Object.entries(u.brandRoles ?? {})) {
      map[bId] = role;
    }
    setBrandRoles(map);
    setErrorMsg('');
    setDrawerOpen(true);
  }

  function copyValue(key: string, value: string) {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(''), 1800);
  }

  async function inviteOrUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim() || !email.trim()) return;
    const cleanBrandRoles: Record<string, BrandScopedRole> = {};
    if (!globalRole) {
      for (const [bId, r] of Object.entries(brandRoles)) {
        if (r) cleanBrandRoles[bId] = r;
      }
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = displayName.trim();
      const existing = editingUid ? users.find((u) => u.uid === editingUid) : undefined;
      const res = await upsertUser({
        uid: editingUid ?? undefined,
        displayName: cleanName,
        email: cleanEmail,
        globalRole: globalRole || null,
        brandRoles: cleanBrandRoles,
        status: existing?.status ?? 'active',
      });
      setInviteInfo({
        email: cleanEmail,
        displayName: cleanName,
        passwordSetupLink: res.passwordSetupLink,
        note: editingUid
          ? `Updated roles for ${cleanName}.`
          : `${cleanName} (${cleanEmail}) is ready. Share the sign-in link below.`,
      });
      showToast({ message: editingUid ? `Updated roles for ${cleanName}.` : `Added ${cleanName} to the team.` });
      setDrawerOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save team member.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(u: UserProfile) {
    setBusy(true);
    setErrorMsg('');
    try {
      const nextStatus = u.status === 'active' ? 'disabled' : 'active';
      await upsertUser({
        uid: u.uid,
        displayName: u.displayName,
        email: u.email,
        globalRole: u.globalRole ?? null,
        brandRoles: u.brandRoles,
        status: nextStatus,
      });
      showToast({ message: `${u.displayName} is now ${nextStatus}.` });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update member status.');
    } finally {
      setBusy(false);
    }
  }

  async function fetchInviteLink(u: UserProfile) {
    setBusy(true);
    setErrorMsg('');
    try {
      const link = await generateMemberInviteLink(u.email);
      setInviteInfo({
        email: u.email,
        displayName: u.displayName,
        passwordSetupLink: link,
        note: `Invite link ready for ${u.displayName} (${u.email}).`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate password setup link.');
    } finally {
      setBusy(false);
    }
  }

  const activeRoleSpec = ROLE_CAPABILITIES[exploredRole];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Team &amp; roles</h2>
          <p className="text-sm text-slate-500">Click any role card to see what that person can do before inviting.</p>
        </div>

        <span className="inline-flex items-center gap-0.5">
          <button
            type="button"
            onClick={openInviteNew}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
          >
            <UserPlus className="h-4 w-4" /> Invite member
          </button>
          <InfoTip helpId="settings.teamInvite" label="Invite team member" visible={showHelpIcons} />
        </span>
      </div>

      {/* Interactive Role Guide */}
      <section className="rounded-3xl border border-stone-200 bg-white p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-teal-700" />
          <h3 className="text-base font-extrabold text-slate-900">Interactive Role Guide</h3>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(['admin', 'manager', 'brand_manager', 'poster'] as RoleExplorerKey[]).map((key) => {
            const spec = ROLE_CAPABILITIES[key];
            const selected = exploredRole === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setExploredRole(key)}
                className={`rounded-2xl border p-4 text-left transition-all ${
                  selected
                    ? 'border-teal-700 bg-teal-50/70 ring-2 ring-teal-700/15'
                    : 'border-stone-200 bg-stone-50/50 hover:border-stone-300 hover:bg-white'
                }`}
              >
                <p className="text-sm font-extrabold text-slate-900">{spec.title}</p>
                <p className="mt-1 text-xs font-semibold text-teal-800">{spec.scope}</p>
              </button>
            );
          })}
        </div>

        <div className="grid gap-5 rounded-2xl border border-stone-200 bg-stone-50/70 p-5 md:grid-cols-2">
          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">Allowed Actions</p>
            <p className="text-xs text-slate-600">{activeRoleSpec.summary}</p>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-800">
              {activeRoleSpec.canDo.map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-rose-800">Restricted / Blocked</p>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
              {activeRoleSpec.cannotDo.map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-sm font-semibold text-rose-800">
          {errorMsg}
        </div>
      )}

      {inviteInfo && (
        <div className="rounded-3xl border border-teal-200 bg-teal-50 p-5 text-xs text-teal-950 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-extrabold">{inviteInfo.note}</p>
            <button type="button" onClick={() => setInviteInfo(null)} className="text-teal-700 hover:text-teal-950">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => copyValue('login-url', appLoginUrl)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3.5 py-2 font-bold text-teal-900 hover:bg-teal-100"
            >
              {copiedKey === 'login-url' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              Copy Sign-In URL ({appLoginUrl})
            </button>
            {inviteInfo.passwordSetupLink && (
              <button
                type="button"
                onClick={() => copyValue('pw-link', inviteInfo.passwordSetupLink!)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 font-bold text-white hover:bg-teal-800"
              >
                {copiedKey === 'pw-link' ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                {copiedKey === 'pw-link' ? 'Copied Password Link!' : 'Copy Password-Setup Link'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Member List */}
      <div className="overflow-x-auto rounded-3xl border border-stone-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-stone-50 text-xs font-extrabold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-6 py-4">Member</th>
              <th className="px-6 py-4">Access &amp; Roles</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {users.map((u) => {
              const isSelf = u.uid === currentUser.uid;
              return (
                <tr key={u.uid} className="hover:bg-stone-50/60">
                  <td className="px-6 py-4">
                    <p className="font-bold text-slate-900">
                      {u.displayName} {isSelf && <span className="text-xs text-teal-700">(You)</span>}
                    </p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="px-6 py-4 text-xs font-semibold text-slate-700">{describeUserRoles(u)}</td>
                  <td className="px-6 py-4">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        u.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => startEdit(u)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-stone-100"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void fetchInviteLink(u)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-stone-100 disabled:opacity-50"
                      >
                        <Link2 className="h-3.5 w-3.5" /> Invite link
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleStatus(u)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-stone-100 disabled:opacity-50"
                        >
                          {u.status === 'active' ? (
                            <>
                              <ShieldOff className="h-3.5 w-3.5 text-rose-600" /> Disable
                            </>
                          ) : (
                            <>
                              <ShieldPlus className="h-3.5 w-3.5 text-emerald-700" /> Activate
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Invite / Edit Member Drawer */}
      <SlideOverDrawer
        open={drawerOpen}
        title={editingUid ? 'Edit team member roles' : 'Invite team member'}
        subtitle="Give global access across all brands, or pick a specific role per brand."
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={inviteOrUpdate} className="space-y-5">
          <Field label="Full name" helpId="settings.teamName" showHelpIcons={showHelpIcons}>
            <input
              required
              placeholder={HELP_TEXT['settings.teamName'].placeholder}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
            />
          </Field>

          <Field label="Email address" helpId="settings.teamEmail" showHelpIcons={showHelpIcons}>
            <input
              required
              type="email"
              disabled={Boolean(editingUid)}
              placeholder={HELP_TEXT['settings.teamEmail'].placeholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 disabled:bg-stone-100"
            />
          </Field>

          <Field label="Global access scope" helpId="settings.teamGlobalRole" showHelpIcons={showHelpIcons}>
            <select
              aria-label="Global role"
              value={globalRole}
              onChange={(e) => setGlobalRole(e.target.value as GlobalRole | '')}
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
            >
              <option value="">No Global Role (Use Per-Brand Roles)</option>
              <option value="manager">Manager (All Brands)</option>
              <option value="admin">Admin (Full System)</option>
            </select>
          </Field>

          {!globalRole && (
            <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
              <div className="flex items-center gap-1">
                <p className="text-sm font-bold text-slate-900">Per-brand roles</p>
                <InfoTip helpId="settings.teamBrandRole" label="Per-brand role access" visible={showHelpIcons} />
              </div>
              {allBrands.map((b) => (
                <label
                  key={b.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm"
                >
                  <span className="font-bold text-slate-900">{b.name}</span>
                  <select
                    aria-label={`Role for ${b.name}`}
                    value={brandRoles[b.id] ?? ''}
                    onChange={(e) => setBrandRole(b.id, e.target.value as BrandScopedRole | '')}
                    className="rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="">No Access</option>
                    <option value="brand_manager">Brand Manager (Client Self-Serve)</option>
                    <option value="poster">Poster (Post by hand)</option>
                    <option value="manager">Manager (Approver)</option>
                  </select>
                </label>
              ))}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" />
            {busy ? 'Saving…' : editingUid ? 'Save member roles' : 'Add member & prepare invite'}
          </button>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
