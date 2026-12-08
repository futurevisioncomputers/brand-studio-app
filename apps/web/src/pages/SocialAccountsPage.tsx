import { useState } from 'react';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '@brand-studio/shared';
import { Link2, Unlink } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function SocialAccountsPage() {
  const { visibleBrands, activeBrand, connections, connectSocial, disconnectSocial } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];
  const [inputs, setInputs] = useState<Record<string, { label: string; accountId: string; token: string }>>({});

  if (!brand) return null;
  const brandConns = connections[brand.id] ?? [];

  function save(platform: SocialPlatform) {
    const entry = inputs[platform] ?? { label: '', accountId: '', token: '' };
    if (!entry.accountId.trim() || entry.token.trim().length < 8) return;
    connectSocial(brand.id, platform, entry.label.trim(), entry.accountId.trim(), entry.token.trim());
    setInputs((prev) => ({ ...prev, [platform]: { label: '', accountId: '', token: '' } }));
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900">Social Accounts — {brand.name}</h1>
        <p className="text-xs text-slate-500">
          Each brand stores isolated OAuth tokens inside <code>brands/{brand.id}/socialSecrets</code>.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {SOCIAL_PLATFORMS.map((platform) => {
          const conn = brandConns.find((c) => c.platform === platform);
          const draft = inputs[platform] ?? { label: '', accountId: '', token: '' };
          return (
            <div key={platform} className="rounded-2xl border border-stone-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold capitalize text-slate-900">{platform}</h2>
                <span
                  className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase ${
                    conn?.connected
                      ? typeof conn.daysLeft === 'number' && conn.daysLeft <= 7
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                      : 'bg-stone-100 text-slate-500'
                  }`}
                >
                  {conn?.connected
                    ? typeof conn.daysLeft === 'number' && conn.daysLeft <= 7
                      ? `Expires in ${conn.daysLeft}d`
                      : 'Connected'
                    : 'Not connected'}
                </span>
              </div>

              {conn?.connected && (
                <p className="mt-1.5 text-xs text-slate-500">
                  {conn.accountLabel} ({conn.accountId}) · token …{conn.lastFour}
                </p>
              )}

              <div className="mt-3 grid gap-2 text-xs">
                <input
                  placeholder="Account / Page label (e.g. @akrutisarees)"
                  value={draft.label}
                  onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, label: e.target.value } }))}
                  className="rounded-xl border border-stone-300 px-3 py-2"
                />
                <input
                  placeholder="Platform ID / URN / Channel ID"
                  value={draft.accountId}
                  onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, accountId: e.target.value } }))}
                  className="rounded-xl border border-stone-300 px-3 py-2"
                />
                <input
                  type="password"
                  placeholder="Access token / OAuth credential"
                  value={draft.token}
                  onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, token: e.target.value } }))}
                  className="rounded-xl border border-stone-300 px-3 py-2"
                />
                <div className="mt-1 flex gap-2">
                  <button
                    type="button"
                    onClick={() => save(platform)}
                    className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-2 font-bold text-white hover:bg-teal-800"
                  >
                    <Link2 className="h-3.5 w-3.5" /> {conn?.connected ? 'Replace Token' : 'Connect'}
                  </button>
                  {conn?.connected && (
                    <button
                      type="button"
                      onClick={() => disconnectSocial(brand.id, platform)}
                      className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 font-bold text-slate-700"
                    >
                      <Unlink className="h-3.5 w-3.5" /> Disconnect
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
