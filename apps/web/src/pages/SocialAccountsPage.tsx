import { useState } from 'react';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '@brand-studio/shared';
import { CheckCircle2, ExternalLink, Link2, PauseCircle, PlayCircle, Unlink } from 'lucide-react';
import { PLATFORM_DISPLAY_META, SocialPlatformIcon } from '../components/SocialPlatformBadge';
import { InfoTip } from '../components/ui/InfoTip';
import { ConfirmDialog, Field, SlideOverDrawer } from '../components/ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

const PLATFORM_GUIDE_STEPS: Record<
  SocialPlatform,
  { idHelp: string; linkLabel: string; linkUrl: string; idPlaceholder: string }
> = {
  instagram: {
    idHelp: 'Open Meta Business Suite → Settings → Instagram Accounts and copy the numeric Business Account ID.',
    linkLabel: 'Open Meta Business Suite',
    linkUrl: 'https://business.facebook.com/settings/',
    idPlaceholder: 'Instagram Business Account ID',
  },
  facebook: {
    idHelp: 'Open your Facebook Page → About → Page Transparency to copy your numeric Page ID.',
    linkLabel: 'Open Facebook Pages',
    linkUrl: 'https://www.facebook.com/pages/',
    idPlaceholder: 'Facebook Page ID',
  },
  linkedin: {
    idHelp: 'Use your personal URN (urn:li:person:...) until Company Page Community Management approval is active.',
    linkLabel: 'Open LinkedIn Developers',
    linkUrl: 'https://www.linkedin.com/developers/',
    idPlaceholder: 'urn:li:person:... or Org URN',
  },
  youtube: {
    idHelp: 'Copy your YouTube Channel ID from YouTube Studio → Customization → Basic info. Add a Refresh Token so access renews automatically.',
    linkLabel: 'Open YouTube Studio',
    linkUrl: 'https://studio.youtube.com/',
    idPlaceholder: 'YouTube Channel ID (UC...)',
  },
  pinterest: {
    idHelp: 'Open the target Pinterest board and copy its Board ID. Use Trial Sandbox until Pinterest approves Standard mode.',
    linkLabel: 'Open Pinterest',
    linkUrl: 'https://www.pinterest.com/',
    idPlaceholder: 'Pinterest Username / Account ID',
  },
  google_business: {
    idHelp: 'Enter your Google Business Account ID or comma-separated Location IDs for your branches.',
    linkLabel: 'Open Google Business Profile',
    linkUrl: 'https://business.google.com/',
    idPlaceholder: 'accounts/... or location IDs',
  },
  threads: {
    idHelp: 'Copy your numeric Threads User ID from Meta Developer / Threads API app.',
    linkLabel: 'Open Threads API Docs',
    linkUrl: 'https://developers.facebook.com/docs/threads/',
    idPlaceholder: 'Numeric Threads User ID',
  },
  bluesky: {
    idHelp: 'Enter your Bluesky handle (e.g. nerdit.bsky.social) and paste an App Password from Bluesky Settings → Privacy & Security → App Passwords.',
    linkLabel: 'Open Bluesky App Passwords',
    linkUrl: 'https://bsky.app/settings/app-passwords',
    idPlaceholder: 'Handle (e.g. nerdit.bsky.social)',
  },
};

export default function SocialAccountsPage() {
  const { visibleBrands, activeBrand, connections, can, showHelpIcons, showToast, updateBrand, connectSocial, disconnectSocial } =
    useStudio();
  const brand = activeBrand ?? visibleBrands[0];

  const [drawerPlatform, setDrawerPlatform] = useState<SocialPlatform | null>(null);
  const [confirmPauseOpen, setConfirmPauseOpen] = useState(false);

  const [label, setLabel] = useState('');
  const [accountId, setAccountId] = useState('');
  const [token, setToken] = useState('');
  const [boardId, setBoardId] = useState('');
  const [mode, setMode] = useState<'standard' | 'trial'>('standard');
  const [refreshToken, setRefreshToken] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [showAdvancedOAuth, setShowAdvancedOAuth] = useState(false);

  if (!brand) return null;
  const brandConns = connections[brand.id] ?? [];
  const paused = Boolean(brand.publishingPaused);

  function openDrawer(platform: SocialPlatform) {
    const existing = brandConns.find((c) => c.platform === platform);
    setLabel(existing?.accountLabel ?? '');
    setAccountId(existing?.accountId ?? '');
    setBoardId(existing?.boardId ?? '');
    setMode(existing?.mode === 'trial' ? 'trial' : 'standard');
    setToken('');
    setRefreshToken('');
    setClientId('');
    setClientSecret('');
    setShowAdvancedOAuth(false);
    setDrawerPlatform(platform);
  }

  function saveConnection(e: React.FormEvent) {
    e.preventDefault();
    if (!drawerPlatform) return;
    if (!accountId.trim() || token.trim().length < 16) return;
    if (drawerPlatform === 'pinterest' && !boardId.trim()) return;
    const isGoogle = drawerPlatform === 'youtube' || drawerPlatform === 'google_business';
    connectSocial(brand.id, drawerPlatform, label.trim(), accountId.trim(), token.trim(), {
      ...(drawerPlatform === 'pinterest' ? { boardId: boardId.trim(), mode } : {}),
      ...(isGoogle && refreshToken.trim() ? { refreshToken: refreshToken.trim() } : {}),
      ...(isGoogle && clientId.trim() ? { clientId: clientId.trim() } : {}),
      ...(isGoogle && clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
    });
    showToast({ message: `Connected ${PLATFORM_DISPLAY_META[drawerPlatform].label} for ${brand.name}.` });
    setDrawerPlatform(null);
  }

  const drawerMeta = drawerPlatform ? PLATFORM_DISPLAY_META[drawerPlatform] : null;
  const drawerGuide = drawerPlatform ? PLATFORM_GUIDE_STEPS[drawerPlatform] : null;
  const drawerConn = drawerPlatform ? brandConns.find((c) => c.platform === drawerPlatform) : undefined;
  const isGoogleDrawer = drawerPlatform === 'youtube' || drawerPlatform === 'google_business';

  return (
    <div className="space-y-6">
      {/* Auto-posting pause bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-stone-200 bg-white p-6">
        <div>
          <div className="flex items-center gap-1">
            <h2 className="text-lg font-extrabold text-slate-900">
              Posting for {brand.name}: {paused ? 'Paused' : 'On'}
            </h2>
            <InfoTip helpId="settings.pausePosting" label="Pause posting" visible={showHelpIcons} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {paused
              ? 'Safe mode is on — nothing publishes automatically while you test accounts.'
              : 'Approved scheduled posts publish automatically at their set times.'}
          </p>
        </div>

        {can('manage_connections', brand.id) && (
          <button
            type="button"
            onClick={() => {
              if (!paused) {
                setConfirmPauseOpen(true);
              } else {
                updateBrand(brand.id, { publishingPaused: false });
                showToast({ message: `Auto-posting turned back on for ${brand.name}.` });
              }
            }}
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition ${
              paused
                ? 'border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100'
                : 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100'
            }`}
          >
            {paused ? <PauseCircle className="h-4 w-4 text-amber-700" /> : <PlayCircle className="h-4 w-4 text-emerald-700" />}
            {paused ? 'Auto-Publishing: PAUSED (Resume)' : 'Auto-Publishing: ACTIVE (Pause)'}
          </button>
        )}
      </div>

      {/* 1-Row-Per-Platform Clean List */}
      <div className="divide-y divide-stone-100 overflow-hidden rounded-3xl border border-stone-200 bg-white">
        {SOCIAL_PLATFORMS.map((platform) => {
          const meta = PLATFORM_DISPLAY_META[platform];
          const conn = brandConns.find((c) => c.platform === platform);
          const needsReconnect = Boolean(conn?.connected && typeof conn.daysLeft === 'number' && conn.daysLeft <= 7);

          return (
            <div key={platform} className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
              <div className="flex items-center gap-4">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-stone-50 border border-stone-200">
                  <SocialPlatformIcon platform={platform} className={`h-5 w-5 ${meta.iconBgClass}`} />
                </span>
                <div>
                  <p className="text-base font-extrabold text-slate-900">{meta.label}</p>
                  <p className="text-sm text-slate-500">
                    {conn?.connected
                      ? `${conn.accountLabel || conn.accountId} · token ••••${conn.lastFour}`
                      : 'Not connected yet'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-bold ${
                    needsReconnect
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : conn?.connected
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-stone-200 bg-stone-100 text-slate-600'
                  }`}
                >
                  {needsReconnect
                    ? `Needs reconnect (${conn?.daysLeft}d)`
                    : conn?.connected
                      ? 'Connected'
                      : 'Not connected'}
                </span>

                <span className="inline-flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => openDrawer(platform)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
                  >
                    <Link2 className="h-4 w-4 text-teal-700" />
                    {conn?.connected ? 'Manage' : 'Connect'}
                  </button>
                  <InfoTip helpId="settings.connectAccount" label={`Connect ${meta.label}`} visible={showHelpIcons} />
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 3-Step Guided Connection Drawer */}
      <SlideOverDrawer
        open={Boolean(drawerPlatform)}
        title={drawerMeta ? `${drawerConn?.connected ? 'Manage' : 'Connect'} ${drawerMeta.label}` : 'Connect account'}
        subtitle={`Tokens are stored securely for ${brand.name} only and never displayed after saving.`}
        onClose={() => setDrawerPlatform(null)}
      >
        {drawerPlatform && drawerGuide && (
          <form onSubmit={saveConnection} className="space-y-6">
            <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4 space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-teal-800">Step 1 · Find your account ID</p>
              <p className="text-sm text-slate-700">{drawerGuide.idHelp}</p>
              <a
                href={drawerGuide.linkUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-teal-800 hover:underline"
              >
                {drawerGuide.linkLabel} <ExternalLink className="h-4 w-4" />
              </a>
            </div>

            <div className="space-y-4">
              <p className="text-xs font-extrabold uppercase tracking-wider text-teal-800">Step 2 · Paste credentials</p>

              <Field label="Account / Page name" helpId="accounts.name" showHelpIcons={showHelpIcons}>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={`Type display name — e.g. ${brand.handle || brand.name}`}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>

              <Field label="Account / Channel ID" helpId="accounts.id" showHelpIcons={showHelpIcons}>
                <input
                  required
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  placeholder={`Paste ${drawerGuide.idPlaceholder}`}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>

              {drawerPlatform === 'pinterest' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Pinterest Board ID" helpId="accounts.boardId" showHelpIcons={showHelpIcons}>
                    <input
                      required
                      value={boardId}
                      onChange={(e) => setBoardId(e.target.value)}
                      placeholder={HELP_TEXT['accounts.boardId'].placeholder}
                      className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                    />
                  </Field>
                  <Field label="Pinterest API Mode" helpId="accounts.pinterestMode" showHelpIcons={showHelpIcons}>
                    <select
                      aria-label="Pinterest API mode"
                      value={mode}
                      onChange={(e) => setMode(e.target.value as 'standard' | 'trial')}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
                    >
                      <option value="standard">Standard</option>
                      <option value="trial">Trial Sandbox</option>
                    </select>
                  </Field>
                </div>
              )}

              {isGoogleDrawer && (
                <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50 p-4">
                  <Field label="Refresh Token (optional — keeps login active)" helpId="accounts.refreshToken" showHelpIcons={showHelpIcons}>
                    <input
                      type="password"
                      value={refreshToken}
                      onChange={(e) => setRefreshToken(e.target.value)}
                      placeholder={HELP_TEXT['accounts.refreshToken'].placeholder}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5"
                    />
                  </Field>
                  <div className="pt-1">
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedOAuth((v) => !v)}
                        className="text-xs font-bold text-teal-800 hover:underline"
                      >
                        {showAdvancedOAuth
                          ? '▾ Hide optional OAuth App ID / Secret'
                          : '▸ Using your own Google OAuth App? Add Client ID / Secret'}
                      </button>
                      <InfoTip helpId="accounts.advancedFields" label="Optional OAuth app fields" visible={showHelpIcons} />
                    </span>
                    {showAdvancedOAuth && (
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <Field label="OAuth Client ID (optional)" helpId="accounts.clientId" showHelpIcons={showHelpIcons}>
                          <input
                            placeholder={HELP_TEXT['accounts.clientId'].placeholder}
                            value={clientId}
                            onChange={(e) => setClientId(e.target.value)}
                            className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
                          />
                        </Field>
                        <Field label="OAuth Client Secret (optional)" helpId="accounts.clientSecret" showHelpIcons={showHelpIcons}>
                          <input
                            type="password"
                            placeholder={HELP_TEXT['accounts.clientSecret'].placeholder}
                            value={clientSecret}
                            onChange={(e) => setClientSecret(e.target.value)}
                            className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2"
                          />
                        </Field>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <Field
                label="Access token (at least 16 characters)"
                helpId="accounts.accessToken"
                showHelpIcons={showHelpIcons}
              >
                <input
                  required
                  type="password"
                  minLength={16}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={HELP_TEXT['accounts.accessToken'].placeholder}
                  className="w-full rounded-xl border border-stone-300 px-3.5 py-2.5"
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-4">
              {drawerConn?.connected ? (
                <button
                  type="button"
                  onClick={() => {
                    disconnectSocial(brand.id, drawerPlatform);
                    showToast({ message: `Disconnected ${drawerMeta?.label} for ${brand.name}.` });
                    setDrawerPlatform(null);
                  }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800 hover:bg-rose-100"
                >
                  <Unlink className="h-4 w-4" /> Disconnect
                </button>
              ) : (
                <span />
              )}

              <button
                type="submit"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800"
              >
                <CheckCircle2 className="h-4 w-4" /> Save &amp; Connect
              </button>
            </div>
          </form>
        )}
      </SlideOverDrawer>

      {/* Confirmation before pausing auto-posting */}
      <ConfirmDialog
        open={confirmPauseOpen}
        tone="amber"
        title={`Pause auto-posting for ${brand.name}?`}
        message="Scheduled posts will not go out automatically while paused. Nothing is deleted, and you can switch posting back on anytime."
        confirmLabel="Yes, pause posting"
        onCancel={() => setConfirmPauseOpen(false)}
        onConfirm={() => {
          updateBrand(brand.id, { publishingPaused: true });
          setConfirmPauseOpen(false);
          showToast({ message: `Auto-posting paused for ${brand.name}.` });
        }}
      />
    </div>
  );
}
