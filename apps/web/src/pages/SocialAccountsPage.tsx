import { useState } from 'react';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '@brand-studio/shared';
import { ChevronDown, ChevronUp, Link2, PauseCircle, PlayCircle, ShieldCheck, Unlink } from 'lucide-react';
import { SocialPlatformIcon } from '../components/SocialPlatformBadge';
import { InteractiveGuideTip, StudioPageHeader } from '../components/interactive/StudioOptionCards';
import { useStudio } from '../context/StudioContext';

const PLATFORM_GUIDES: Record<SocialPlatform, { hint: string; steps: string }> = {
  instagram: {
    hint: 'Requires an Instagram Business or Creator account linked to a Facebook Page.',
    steps: 'Find your Instagram Business Account ID in Meta Business Suite → Settings → Accounts → Instagram Accounts.',
  },
  facebook: {
    hint: 'Publishes feed posts, carousels, and Reels to your brand Facebook Page.',
    steps: 'Open your Facebook Page → About → Page Transparency to copy the numeric Page ID.',
  },
  linkedin: {
    hint: 'Supports Feed & Carousel posts. LinkedIn Company Pages require Community Management API approval; personal profiles use urn:li:person:...',
    steps: 'Copy your Member/Org URN from LinkedIn OAuth / API inspector (e.g. urn:li:person:abc123).',
  },
  youtube: {
    hint: 'Uploads 9:16 Reels as YouTube Shorts automatically when connected.',
    steps: 'Add a Refresh Token so Brand Studio can renew access automatically without asking you to reconnect every hour.',
  },
  pinterest: {
    hint: 'Creates visual Pins linked directly to your Shopify product or website URL.',
    steps: 'Copy the Board ID from your Pinterest board URL or API. Choose Trial Sandbox until Pinterest approves Standard access.',
  },
  google_business: {
    hint: 'Publishes offer updates and photos to your local Google Maps branch listings.',
    steps: 'Enter your GBP Account or Location ID(s). Multiple branch location IDs can be comma-separated.',
  },
};

export default function SocialAccountsPage() {
  const { visibleBrands, activeBrand, connections, can, updateBrand, connectSocial, disconnectSocial } = useStudio();
  const brand = activeBrand ?? visibleBrands[0];
  const [openPlatform, setOpenPlatform] = useState<SocialPlatform | null>(null);
  const [inputs, setInputs] = useState<
    Record<
      string,
      {
        label: string;
        accountId: string;
        token: string;
        boardId: string;
        mode: 'standard' | 'trial';
        refreshToken: string;
        clientId: string;
        clientSecret: string;
      }
    >
  >({});

  if (!brand) return null;
  const brandConns = connections[brand.id] ?? [];
  const paused = Boolean(brand.publishingPaused);

  function save(platform: SocialPlatform) {
    const entry = inputs[platform] ?? {
      label: '',
      accountId: '',
      token: '',
      boardId: '',
      mode: 'standard' as const,
      refreshToken: '',
      clientId: '',
      clientSecret: '',
    };
    if (!entry.accountId.trim() || entry.token.trim().length < 16) return;
    if (platform === 'pinterest' && !entry.boardId.trim()) return;
    const isGoogle = platform === 'youtube' || platform === 'google_business';
    connectSocial(brand.id, platform, entry.label.trim(), entry.accountId.trim(), entry.token.trim(), {
      ...(platform === 'pinterest' ? { boardId: entry.boardId.trim(), mode: entry.mode } : {}),
      ...(isGoogle && entry.refreshToken.trim() ? { refreshToken: entry.refreshToken.trim() } : {}),
      ...(isGoogle && entry.clientId.trim() ? { clientId: entry.clientId.trim() } : {}),
      ...(isGoogle && entry.clientSecret.trim() ? { clientSecret: entry.clientSecret.trim() } : {}),
    });
    setInputs((prev) => ({
      ...prev,
      [platform]: {
        label: '',
        accountId: '',
        token: '',
        boardId: '',
        mode: entry.mode,
        refreshToken: '',
        clientId: '',
        clientSecret: '',
      },
    }));
    setOpenPlatform(null);
  }

  return (
    <div className="space-y-8">
      <StudioPageHeader
        title={`Social Accounts — ${brand.name}`}
        subtitle={`Each brand keeps its own isolated OAuth tokens inside server-only storage (brands/${brand.id}/socialSecrets). Open any channel below to configure or rotate tokens.`}
        brandColor={brand.creative.primaryColor}
        actions={
          can('manage_connections', brand.id) ? (
            <button
              type="button"
              onClick={() => updateBrand(brand.id, { publishingPaused: !paused })}
              className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-extrabold transition ${
                paused
                  ? 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
              }`}
            >
              {paused ? <PauseCircle className="h-4 w-4 text-amber-700" /> : <PlayCircle className="h-4 w-4 text-emerald-700" />}
              {paused ? 'Auto-Publishing: PAUSED (Safe Mode)' : 'Auto-Publishing: ACTIVE'}
            </button>
          ) : undefined
        }
      />

      {paused ? (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
          <div>
            <strong>Safe Lock Active for {brand.name}:</strong> You can safely connect or test OAuth tokens below without any risk of double-posting — both the scheduler and <strong>Publish Now</strong> stay paused until you click Auto-Publishing: ACTIVE.
          </div>
        </div>
      ) : (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs text-emerald-950">
          <strong>Auto-Publishing is ACTIVE:</strong> Approved non-manual posts for {brand.name} will publish automatically at their scheduled IST slots. Click the toggle button top-right to pause safely anytime.
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        {SOCIAL_PLATFORMS.map((platform) => {
          const conn = brandConns.find((c) => c.platform === platform);
          const draft = inputs[platform] ?? {
            label: '',
            accountId: '',
            token: '',
            boardId: '',
            mode: 'standard' as const,
            refreshToken: '',
            clientId: '',
            clientSecret: '',
          };
          const platformTitle = platform === 'google_business' ? 'Google Business Profile' : platform;
          const isGoogle = platform === 'youtube' || platform === 'google_business';
          const isExpanded = openPlatform === platform || !conn?.connected;
          const guide = PLATFORM_GUIDES[platform];

          return (
            <div key={platform} className="rounded-3xl border border-stone-200 bg-white p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-stone-100 text-slate-800">
                    <SocialPlatformIcon platform={platform} className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-extrabold capitalize text-slate-900">{platformTitle}</h2>
                    <p className="text-xs text-slate-500">{guide.hint}</p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold uppercase ${
                    conn?.connected
                      ? typeof conn.daysLeft === 'number' && conn.daysLeft <= 7
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-emerald-100 text-emerald-800'
                      : 'bg-stone-100 text-slate-600'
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
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/60 px-4 py-3 text-xs text-emerald-950">
                  <div>
                    <p className="font-bold">
                      {conn.accountLabel || 'Connected Account'} ({conn.accountId})
                    </p>
                    <p className="text-emerald-800">
                      Token ending ••••{conn.lastFour}
                      {conn.boardId ? ` · Board ${conn.boardId}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpenPlatform(openPlatform === platform ? null : platform)}
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    {openPlatform === platform ? (
                      <>
                        Hide Form <ChevronUp className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        Update / Disconnect <ChevronDown className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>
              )}

              {isExpanded && (
                <div className="studio-animate-in space-y-3 pt-1 text-xs">
                  <InteractiveGuideTip prompt={`Where do I get ${platformTitle} credentials?`}>
                    {guide.steps}
                  </InteractiveGuideTip>

                  <input
                    placeholder="Account / Page label (e.g. @akrutisarees)"
                    value={draft.label}
                    onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, label: e.target.value } }))}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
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
                              : platform === 'google_business'
                                ? 'GBP Account or Location ID(s) (accounts/... or comma-separated locations)'
                                : 'Pinterest Username / Account ID'
                    }
                    value={draft.accountId}
                    onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, accountId: e.target.value } }))}
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
                  />

                  {isGoogle && (
                    <div className="space-y-2.5 rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
                      <p className="font-bold text-slate-700">Google Long-Lived Refresh Credentials (Optional)</p>
                      <input
                        type="password"
                        placeholder="Refresh Token (recommended for auto-refresh)"
                        value={draft.refreshToken}
                        onChange={(e) =>
                          setInputs((p) => ({ ...p, [platform]: { ...draft, refreshToken: e.target.value } }))
                        }
                        className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2"
                      />
                      <div className="grid grid-cols-2 gap-2.5">
                        <input
                          placeholder="OAuth Client ID (optional)"
                          value={draft.clientId}
                          onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, clientId: e.target.value } }))}
                          className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                        />
                        <input
                          type="password"
                          placeholder="OAuth Client Secret (optional)"
                          value={draft.clientSecret}
                          onChange={(e) =>
                            setInputs((p) => ({ ...p, [platform]: { ...draft, clientSecret: e.target.value } }))
                          }
                          className="rounded-xl border border-stone-300 bg-white px-3 py-2"
                        />
                      </div>
                    </div>
                  )}

                  {platform === 'pinterest' && (
                    <div className="grid grid-cols-3 gap-2.5">
                      <input
                        required
                        placeholder="Pinterest Board ID (required)"
                        value={draft.boardId}
                        onChange={(e) => setInputs((p) => ({ ...p, [platform]: { ...draft, boardId: e.target.value } }))}
                        className="col-span-2 rounded-xl border border-stone-300 px-3.5 py-2.5"
                      />
                      <select
                        aria-label="Pinterest API mode"
                        value={draft.mode}
                        onChange={(e) =>
                          setInputs((p) => ({ ...p, [platform]: { ...draft, mode: e.target.value as 'standard' | 'trial' } }))
                        }
                        className="rounded-xl border border-stone-300 bg-white px-2.5 py-2.5"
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
                    className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm"
                  />

                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => save(platform)}
                      className="inline-flex items-center gap-1.5 rounded-2xl bg-teal-700 px-4 py-2.5 font-bold text-white hover:bg-teal-800"
                    >
                      <Link2 className="h-4 w-4" /> {conn?.connected ? 'Replace Token' : 'Connect'}
                    </button>
                    {conn?.connected && (
                      <button
                        type="button"
                        onClick={() => disconnectSocial(brand.id, platform)}
                        className="inline-flex items-center gap-1.5 rounded-2xl border border-stone-300 px-4 py-2.5 font-bold text-slate-700 hover:bg-stone-50"
                      >
                        <Unlink className="h-4 w-4" /> Disconnect
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
