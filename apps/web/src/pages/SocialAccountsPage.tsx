import { useState } from 'react';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '@brand-studio/shared';
import { Link2, PauseCircle, PlayCircle, Unlink } from 'lucide-react';
import { useStudio } from '../context/StudioContext';

export default function SocialAccountsPage() {
  const { visibleBrands, activeBrand, connections, can, updateBrand, connectSocial, disconnectSocial } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];
  const [inputs, setInputs] = useState<
    Record<string, { label: string; accountId: string; token: string; boardId: string; mode: 'standard' | 'trial' }>
  >({});

  if (!brand) return null;
  const brandConns = connections[brand.id] ?? [];
  const paused = Boolean(brand.publishingPaused);

  function save(platform: SocialPlatform) {
    const entry = inputs[platform] ?? { label: '', accountId: '', token: '', boardId: '', mode: 'standard' as const };
    if (!entry.accountId.trim() || entry.token.trim().length < 8) return;
    if (platform === 'pinterest' && !entry.boardId.trim()) return;
    connectSocial(brand.id, platform, entry.label.trim(), entry.accountId.trim(), entry.token.trim(), {
      ...(platform === 'pinterest' ? { boardId: entry.boardId.trim(), mode: entry.mode } : {}),
    });
    setInputs((prev) => ({
      ...prev,
      [platform]: { label: '', accountId: '', token: '', boardId: '', mode: entry.mode },
    }));
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Social Accounts — {brand.name}</h1>
          <p className="text-xs text-slate-500">
            Each brand stores isolated OAuth tokens inside <code>brands/{brand.id}/socialSecrets</code>.
          </p>
        </div>

        {can('manage_connections', brand.id) && (
          <button
            type="button"
            onClick={() => updateBrand(brand.id, { publishingPaused: !paused })}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition ${
              paused
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
            }`}
          >
            {paused ? <PauseCircle className="h-4 w-4 text-amber-700" /> : <PlayCircle className="h-4 w-4 text-emerald-700" />}
            {paused ? 'Auto-Publishing: PAUSED (Safe Mode)' : 'Auto-Publishing: ACTIVE'}
          </button>
        )}
      </div>

      {paused && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <strong>Safe Lock Active for {brand.name}:</strong> You can connect OAuth tokens below without any risk of double-posting—both the 15-minute scheduler and <strong>Publish Now</strong> are blocked until you switch Auto-Publishing back to <strong>ACTIVE</strong>.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {SOCIAL_PLATFORMS.map((platform) => {
          const conn = brandConns.find((c) => c.platform === platform);
          const draft = inputs[platform] ?? {
            label: '',
            accountId: '',
            token: '',
            boardId: '',
            mode: 'standard' as const,
          };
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
                  {conn.boardId ? ` · Board ${conn.boardId}` : ''}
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
                  placeholder={
                    platform === 'linkedin'
                      ? 'Personal Profile URN (urn:li:person:...) or Org URN'
                      : platform === 'instagram'
                        ? 'Instagram Business Account ID'
                        : platform === 'facebook'
                          ? 'Facebook Page ID'
                          : platform === 'youtube'
                            ? 'YouTube Channel ID'
                            : 'Pinterest Username / Account ID'
                  }
                  value={draft.accountId}
                  onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, accountId: e.target.value } }))}
                  className="rounded-xl border border-stone-300 px-3 py-2"
                />
                {platform === 'pinterest' && (
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      required
                      placeholder="Pinterest Board ID (required)"
                      value={draft.boardId}
                      onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, boardId: e.target.value } }))}
                      className="col-span-2 rounded-xl border border-stone-300 px-3 py-2"
                    />
                    <select
                      aria-label="Pinterest API mode"
                      value={draft.mode}
                      onChange={(e) =>
                        setInputs((p) => ({ ...p, [platform]: { ...draft, mode: e.target.value as 'standard' | 'trial' } }))
                      }
                      className="rounded-xl border border-stone-300 bg-white px-2 py-2"
                    >
                      <option value="standard">Standard</option>
                      <option value="trial">Trial Sandbox</option>
                    </select>
                  </div>
                )}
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
