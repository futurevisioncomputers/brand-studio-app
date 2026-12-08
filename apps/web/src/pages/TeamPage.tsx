import { useState } from 'react';
import { describeUserRoles, type BrandScopedRole, type GlobalRole } from '@brand-studio/shared';
import { UserPlus } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function TeamPage() {
  const { users, allBrands, upsertUser } = useStudio();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [globalRole, setGlobalRole] = useState<GlobalRole | ''>('');
  const [brandRoles, setBrandRoles] = useState<Record<string, BrandScopedRole | ''>>({});

  function setBrandRole(brandId: string, role: BrandScopedRole | '') {
    setBrandRoles((prev) => ({ ...prev, [brandId]: role }));
  }

  function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim() || !email.trim()) return;
    const cleanBrandRoles: Record<string, BrandScopedRole> = {};
    if (!globalRole) {
      for (const [bId, r] of Object.entries(brandRoles)) {
        if (r) cleanBrandRoles[bId] = r;
      }
    }
    upsertUser({
      displayName: displayName.trim(),
      email: email.trim(),
      globalRole: globalRole || null,
      brandRoles: cleanBrandRoles,
      status: 'active',
    });
    setDisplayName('');
    setEmail('');
    setGlobalRole('');
    setBrandRoles({});
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Team & Per-Brand Roles</h1>
        <p className="text-xs text-slate-500">
          Choose a Global Role (Admin / Manager across all brands) OR choose &ldquo;No Global Role&rdquo; to assign different roles per brand. Empty assignments grant zero brands.
        </p>
      </div>

      <form onSubmit={invite} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4 text-xs">
        <h2 className="text-sm font-extrabold text-slate-900">Add Team Member</h2>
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
            placeholder="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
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

        <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 font-bold text-white hover:bg-teal-800">
          <UserPlus className="h-3.5 w-3.5" /> Add Member
        </button>
      </form>

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-stone-50 text-[11px] font-extrabold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Global & Per-Brand Roles</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {users.map((u) => (
              <tr key={u.uid}>
                <td className="px-4 py-3">
                  <p className="font-bold text-slate-900">{u.displayName}</p>
                  <p className="text-slate-500">{u.email}</p>
                </td>
                <td className="px-4 py-3 font-semibold text-slate-700">{describeUserRoles(u)}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-700">{u.status}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
