import { useState } from 'react';
import { describeUserRoles, type BrandScopedRole, type GlobalRole, type UserProfile } from '@brand-studio/shared';
import { Check, Copy, Link2, Pencil, ShieldOff, ShieldPlus, UserPlus, X } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function TeamPage() {
  const { currentUser, users, allBrands, upsertUser, generateMemberInviteLink } = useStudio();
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

  function resetForm() {
    setEditingUid(null);
    setDisplayName('');
    setEmail('');
    setGlobalRole('');
    setBrandRoles({});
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
          : `${cleanName} (${cleanEmail}) is provisioned. They can sign in with Google immediately, or set a password using the setup link.`,
      });
      resetForm();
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
      await upsertUser({
        uid: u.uid,
        displayName: u.displayName,
        email: u.email,
        globalRole: u.globalRole ?? null,
        brandRoles: u.brandRoles,
        status: u.status === 'active' ? 'disabled' : 'active',
      });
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Team & Per-Brand Roles</h1>
        <p className="text-xs text-slate-500">
          Choose a Global Role (Admin / Manager across all brands) OR choose &ldquo;No Global Role&rdquo; to assign different roles per brand. Empty assignments grant zero brands.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-800">
          {errorMsg}
        </div>
      )}

      {inviteInfo && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50 p-4 text-xs text-teal-950 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="font-extrabold">{inviteInfo.note}</p>
            <button type="button" onClick={() => setInviteInfo(null)} className="text-teal-700 hover:text-teal-950">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => copyValue('login-url', appLoginUrl)}
              className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-white px-2.5 py-1.5 font-bold text-teal-900 hover:bg-teal-100"
            >
              {copiedKey === 'login-url' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              Copy Sign-In URL ({appLoginUrl})
            </button>
            {inviteInfo.passwordSetupLink && (
              <button
                type="button"
                onClick={() => copyValue('pw-link', inviteInfo.passwordSetupLink!)}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 font-bold text-white hover:bg-teal-800"
              >
                {copiedKey === 'pw-link' ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                {copiedKey === 'pw-link' ? 'Copied Password Link!' : 'Copy Password-Setup Link'}
              </button>
            )}
          </div>
        </div>
      )}

      <form onSubmit={inviteOrUpdate} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-slate-900">
            {editingUid ? 'Edit Team Member Roles' : 'Invite / Add Team Member'}
          </h2>
          {editingUid && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1 font-bold text-slate-600 hover:bg-stone-50"
            >
              <X className="h-3 w-3" /> Cancel Edit
            </button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            required
            placeholder="Full Name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="email"
            disabled={Boolean(editingUid)}
            placeholder="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm disabled:bg-stone-100"
          />
          <select
            aria-label="Global role"
            value={globalRole}
            onChange={(e) => setGlobalRole(e.target.value as GlobalRole | '')}
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="">No Global Role (Use Per-Brand Roles)</option>
            <option value="manager">Manager (All Brands)</option>
            <option value="admin">Admin (Full System)</option>
          </select>
        </div>

        {!globalRole ? (
          <div className="space-y-2">
            <p className="font-bold text-slate-700">Per-Brand Role Matrix:</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {allBrands.map((b) => (
                <label key={b.id} className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
                  <span className="font-bold text-slate-800">{b.name}</span>
                  <select
                    aria-label={`Role for ${b.name}`}
                    value={brandRoles[b.id] ?? ''}
                    onChange={(e) => setBrandRole(b.id, e.target.value as BrandScopedRole | '')}
                    className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-semibold"
                  >
                    <option value="">No Access</option>
                    <option value="brand_manager">Brand Manager (Propose)</option>
                    <option value="poster">Poster (Manual Queue)</option>
                    <option value="manager">Manager (Approve)</option>
                  </select>
                </label>
              ))}
            </div>
          </div>
        ) : (
          <p className="rounded-xl bg-stone-50 px-3 py-2 font-semibold text-slate-600">
            Global <strong>{globalRole}</strong> automatically applies across all brands (no per-brand restriction).
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 font-bold text-white hover:bg-teal-800 disabled:opacity-50"
        >
          <UserPlus className="h-3.5 w-3.5" />
          {busy ? 'Saving…' : editingUid ? 'Save Member Roles' : 'Add Member & Prepare Invite'}
        </button>
      </form>

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-stone-50 text-[11px] font-extrabold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Global & Per-Brand Roles</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {users.map((u) => {
              const isSelf = u.uid === currentUser.uid;
              return (
                <tr key={u.uid}>
                  <td className="px-4 py-3">
                    <p className="font-bold text-slate-900">
                      {u.displayName} {isSelf && <span className="text-[10px] text-teal-700">(You)</span>}
                    </p>
                    <p className="text-slate-500">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-700">{describeUserRoles(u)}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-bold ${
                        u.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEdit(u)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 font-bold text-slate-700 hover:bg-stone-50"
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void fetchInviteLink(u)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 font-bold text-slate-700 hover:bg-stone-50 disabled:opacity-50"
                      >
                        <Link2 className="h-3 w-3" /> Invite Link
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleStatus(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 font-bold text-slate-700 hover:bg-stone-50 disabled:opacity-50"
                        >
                          {u.status === 'active' ? (
                            <>
                              <ShieldOff className="h-3 w-3 text-rose-600" /> Disable
                            </>
                          ) : (
                            <>
                              <ShieldPlus className="h-3 w-3 text-emerald-700" /> Activate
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
    </div>
  );
}
