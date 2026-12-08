import { useState } from 'react';
import { ROLE_LABELS, type UserRole } from '@brand-studio/shared';
import { UserPlus } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function TeamPage() {
  const { users, allBrands, upsertUser } = useStudio();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('brand_manager');
  const [selectedBrands, setSelectedBrands] = useState<string[]>([allBrands[0]?.id ?? 'nerdit']);

  function toggleBrand(id: string) {
    setSelectedBrands((prev) => (prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id]));
  }

  function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim() || !email.trim()) return;
    upsertUser({
      displayName: displayName.trim(),
      email: email.trim(),
      role,
      assignedBrandIds: role === 'admin' ? [] : selectedBrands,
      status: 'active',
    });
    setDisplayName('');
    setEmail('');
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Team & Roles (admin, manager, brand_manager, poster)</h1>
        <p className="text-xs text-slate-500">
          Brand Managers only propose drafts; Managers & Admins approve; Posters handle the manual queue.
        </p>
      </div>

      <form onSubmit={invite} className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3 text-xs">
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
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
          >
            {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>

        {role !== 'admin' && (
          <div>
            <p className="font-bold text-slate-700">Assigned Brands (empty on Manager/Poster = all brands):</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {allBrands.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => toggleBrand(b.id)}
                  className={`rounded-xl border px-3 py-1 font-bold ${
                    selectedBrands.includes(b.id)
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-stone-300 bg-white text-slate-700'
                  }`}
                >
                  {b.name}
                </button>
              ))}
            </div>
          </div>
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
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Brand Scope</th>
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
                <td className="px-4 py-3 font-semibold text-slate-800">{ROLE_LABELS[u.role]}</td>
                <td className="px-4 py-3 text-slate-600">
                  {u.role === 'admin' || ((u.role === 'manager' || u.role === 'poster') && u.assignedBrandIds.length === 0)
                    ? 'All Brands'
                    : u.assignedBrandIds.join(', ') || 'None'}
                </td>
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
