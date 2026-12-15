import { useEffect, useState } from 'react';
import {
  type BrandProfile,
  type WhatsAppChatbotMode,
  type WhatsAppMode,
} from '@brand-studio/shared';
import { Check, Copy, MessageCircle, QrCode, ShieldCheck, Sparkles, Terminal } from 'lucide-react';
import { InfoTip } from './ui/InfoTip';
import { Field } from './ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import { HELP_TEXT } from '../help/helpText';

export default function WhatsAppSettingsPanel({ brand }: { brand: BrandProfile }) {
  const {
    showHelpIcons,
    showToast,
    saveWhatsAppConfig,
    cliBridgeUrl,
    setActiveTab,
  } = useStudio();

  const wa = brand.whatsapp;
  const [mode, setMode] = useState<WhatsAppMode>(wa?.mode ?? 'none');
  const [personalFilter, setPersonalFilter] = useState(wa?.personalFilter !== false);
  const [enquiryMarkers, setEnquiryMarkers] = useState((wa?.businessMarkers?.enquiry ?? ['enq', 'enquiry']).join(', '));
  const [studentMarkers, setStudentMarkers] = useState(
    (wa?.businessMarkers?.student ?? ['student', 'citylight', 'city light', 'vesu', 'pal']).join(', '),
  );
  const [blockedPhones, setBlockedPhones] = useState((wa?.blockedPhones ?? []).join(', '));

  const [phoneNumberId, setPhoneNumberId] = useState(wa?.phoneNumberId ?? '');
  const [wabaId, setWabaId] = useState(wa?.wabaId ?? '');
  const [displayPhone, setDisplayPhone] = useState(wa?.displayPhone ?? brand.whatsappNumber ?? '');
  const [accessToken, setAccessToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [generatedVerify, setGeneratedVerify] = useState('');

  const [chatbotMode, setChatbotMode] = useState<WhatsAppChatbotMode>(wa?.chatbotMode ?? 'draft_only');
  const [factSheet, setFactSheet] = useState(wa?.factSheet ?? '');
  const [workingStart, setWorkingStart] = useState(wa?.workingHoursStart ?? '09:00');
  const [workingEnd, setWorkingEnd] = useState(wa?.workingHoursEnd ?? '20:00');
  const [afterHoursMsg, setAfterHoursMsg] = useState(wa?.afterHoursMessage ?? '');
  const [dailyCap, setDailyCap] = useState(String(wa?.dailyCap ?? 150));

  const [mcpUrl, setMcpUrl] = useState('http://127.0.0.1:3000');
  const [mcpToken, setMcpToken] = useState('');
  const [scannerStatus, setScannerStatus] = useState<{
    reachable: boolean;
    state: string;
    linkedNumber?: string | null;
    qrDataUrl?: string | null;
    error?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copiedHook, setCopiedHook] = useState(false);

  useEffect(() => {
    setMode(brand.whatsapp?.mode ?? 'none');
    setPersonalFilter(brand.whatsapp?.personalFilter !== false);
    setEnquiryMarkers((brand.whatsapp?.businessMarkers?.enquiry ?? ['enq', 'enquiry']).join(', '));
    setStudentMarkers(
      (brand.whatsapp?.businessMarkers?.student ?? ['student', 'citylight', 'city light', 'vesu', 'pal']).join(', '),
    );
    setBlockedPhones((brand.whatsapp?.blockedPhones ?? []).join(', '));
    setPhoneNumberId(brand.whatsapp?.phoneNumberId ?? '');
    setWabaId(brand.whatsapp?.wabaId ?? '');
    setDisplayPhone(brand.whatsapp?.displayPhone ?? brand.whatsappNumber ?? '');
    setChatbotMode(brand.whatsapp?.chatbotMode ?? 'draft_only');
    setFactSheet(brand.whatsapp?.factSheet ?? '');
    setWorkingStart(brand.whatsapp?.workingHoursStart ?? '09:00');
    setWorkingEnd(brand.whatsapp?.workingHoursEnd ?? '20:00');
    setAfterHoursMsg(brand.whatsapp?.afterHoursMessage ?? '');
    setDailyCap(String(brand.whatsapp?.dailyCap ?? 150));
    setAccessToken('');
    setVerifyToken('');
    setAppSecret('');
    setGeneratedVerify('');
    setErr('');
  }, [brand.id]);

  const webhookUrl =
    typeof window !== 'undefined' && !window.location.origin.includes('localhost')
      ? `${window.location.origin}/api/whatsappWebhook`
      : 'https://fv-brand-studio.web.app/api/whatsappWebhook';

  async function refreshScannerStatus() {
    setBridgeBusy(true);
    try {
      const r = await fetch(`${cliBridgeUrl.replace(/\/+$/, '')}/whatsapp/status`);
      const j = await r.json();
      setScannerStatus(j);
      if (j.mcpUrl) setMcpUrl(String(j.mcpUrl));
    } catch {
      setScannerStatus({ reachable: false, state: 'bridge_offline', error: 'Local CLI Bridge is not running on this PC.' });
    } finally {
      setBridgeBusy(false);
    }
  }

  async function saveLocalScannerCreds() {
    setBridgeBusy(true);
    try {
      const r = await fetch(`${cliBridgeUrl.replace(/\/+$/, '')}/whatsapp/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mcpUrl, ...(mcpToken.trim() ? { mcpToken: mcpToken.trim() } : {}) }),
      });
      const j = await r.json();
      setScannerStatus(j);
      setMcpToken('');
      showToast({ message: j.reachable ? `PC WhatsApp MCP checked (${j.state}).` : j.error || 'Saved PC scanner config.' });
    } catch {
      setErr('CLI Bridge is offline — start `npm run cli-bridge` on this PC first.');
    } finally {
      setBridgeBusy(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErr('');
    try {
      const res = await saveWhatsAppConfig(brand.id, {
        mode,
        personalFilter,
        enquiryMarkers,
        studentMarkers,
        blockedPhones,
        ...(scannerStatus?.linkedNumber ? { linkedScannerPhone: scannerStatus.linkedNumber } : {}),
        phoneNumberId,
        wabaId,
        displayPhone,
        ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
        ...(verifyToken.trim() ? { verifyToken: verifyToken.trim() } : {}),
        ...(appSecret.trim() ? { appSecret: appSecret.trim() } : {}),
        chatbotMode,
        factSheet,
        workingHoursStart: workingStart,
        workingHoursEnd: workingEnd,
        afterHoursMessage: afterHoursMsg,
        dailyCap: Number(dailyCap) || 150,
      });
      if (res?.verifyToken) setGeneratedVerify(res.verifyToken);
      setAccessToken('');
      setVerifyToken('');
      setAppSecret('');
      showToast({ message: `Saved WhatsApp (${mode.replace('_', ' ')}) settings for ${brand.name}.` });
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save WhatsApp settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-6 rounded-3xl border border-stone-200 bg-white p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-5 w-5 text-emerald-700" />
          <h2 className="text-lg font-extrabold text-slate-900">WhatsApp Integration — {brand.name}</h2>
          <InfoTip helpId="whatsapp.mode" label="WhatsApp mode" visible={showHelpIcons} />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('whatsapp')}
            className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-100"
          >
            Open WhatsApp workspace
          </button>
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              mode === 'cloud_api' && wa?.configured
                ? 'bg-emerald-50 text-emerald-800'
                : mode === 'scanner_readonly'
                  ? 'bg-sky-50 text-sky-800'
                  : 'bg-stone-100 text-slate-600'
            }`}
          >
            {mode === 'cloud_api'
              ? wa?.configured
                ? `Cloud API Connected (•••${wa.lastFour || '****'})`
                : 'Cloud API (setup incomplete)'
              : mode === 'scanner_readonly'
                ? 'QR Scanner (Read-Only Reports)'
                : 'Disabled'}
          </span>
        </div>
      </div>

      {err && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{err}</div>}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          {
            id: 'scanner_readonly' as const,
            title: 'QR Scanner (Read-Only)',
            desc: 'No Cloud API number needed. Reads chats via QR and builds Work Done, Pending, Todo & Reply reports.',
            icon: QrCode,
          },
          {
            id: 'cloud_api' as const,
            title: 'WhatsApp Cloud API',
            desc: 'Official Meta API: live inbox, reply directly from Brand Studio, and auto-reply chatbot.',
            icon: ShieldCheck,
          },
          {
            id: 'none' as const,
            title: 'Disabled',
            desc: 'Turn off WhatsApp scanner reports and Cloud API automation for this brand.',
            icon: Terminal,
          },
        ].map((opt) => {
          const Icon = opt.icon;
          const selected = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMode(opt.id)}
              className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition ${
                selected
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-stone-200 bg-stone-50/70 text-slate-800 hover:bg-stone-100'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-extrabold">
                <Icon className={`h-4 w-4 ${selected ? 'text-teal-300' : 'text-teal-700'}`} />
                <span>{opt.title}</span>
              </div>
              <p className={`text-xs leading-relaxed ${selected ? 'text-slate-200' : 'text-slate-600'}`}>{opt.desc}</p>
            </button>
          );
        })}
      </div>

      {mode === 'scanner_readonly' && (
        <div className="space-y-4 rounded-2xl border border-sky-200 bg-sky-50/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-extrabold text-slate-900">PC WhatsApp MCP Scanner (Strictly Read-Only)</p>
              <InfoTip helpId="whatsapp.scanner" label="QR Scanner" visible={showHelpIcons} />
            </div>
            <button
              type="button"
              onClick={() => void refreshScannerStatus()}
              disabled={bridgeBusy}
              className="rounded-xl border border-sky-300 bg-white px-3 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-50 disabled:opacity-50"
            >
              {bridgeBusy ? 'Checking…' : 'Check PC Scanner / QR'}
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Local WhatsApp MCP URL" helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
              <input
                value={mcpUrl}
                onChange={(e) => setMcpUrl(e.target.value)}
                placeholder="http://127.0.0.1:3000"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
            <Field label="MCP Auth Token (stored only on PC)" helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={mcpToken}
                  onChange={(e) => setMcpToken(e.target.value)}
                  placeholder="Paste MCP_AUTH_TOKEN"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => void saveLocalScannerCreds()}
                  disabled={bridgeBusy}
                  className="shrink-0 rounded-xl bg-sky-800 px-3 py-2 text-xs font-bold text-white hover:bg-sky-900 disabled:opacity-50"
                >
                  Save to PC
                </button>
              </div>
            </Field>
          </div>

          {scannerStatus && (
            <div className="rounded-xl border border-sky-200 bg-white p-3 text-xs text-slate-700 space-y-2">
              <p className="font-bold">
                PC MCP Status: <span className="uppercase">{scannerStatus.state}</span>
                {scannerStatus.linkedNumber ? ` · Linked: ${scannerStatus.linkedNumber}` : ''}
              </p>
              {scannerStatus.error && <p className="text-rose-700">{scannerStatus.error}</p>}
              {scannerStatus.qrDataUrl && (
                <div className="space-y-1">
                  <p className="font-bold text-slate-900">Scan this QR with WhatsApp → Linked devices:</p>
                  <img src={scannerStatus.qrDataUrl} alt="WhatsApp link QR code" className="h-44 w-44 rounded-lg border border-stone-200" />
                </div>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <input
              type="checkbox"
              checked={personalFilter}
              onChange={(e) => setPersonalFilter(e.target.checked)}
              className="h-4 w-4 rounded border-stone-300"
            />
            Filter out personal saved contacts without business markers (never leaves PC)
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Enquiry name markers (comma-separated)" helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
              <input
                value={enquiryMarkers}
                onChange={(e) => setEnquiryMarkers(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
              />
            </Field>
            <Field label="Student / branch markers" helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
              <input
                value={studentMarkers}
                onChange={(e) => setStudentMarkers(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
              />
            </Field>
          </div>

          <Field label="Blocked phone numbers (personal chats always skipped)" helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
            <input
              value={blockedPhones}
              onChange={(e) => setBlockedPhones(e.target.value)}
              placeholder="e.g. 9198XXXXXXXX, 9199YYYYYYYY"
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
            />
          </Field>
        </div>
      )}

      {mode === 'cloud_api' && (
        <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-extrabold text-slate-900">Meta WhatsApp Cloud API Credentials</p>
            <InfoTip helpId="whatsapp.cloudApi" label="WhatsApp Cloud API" visible={showHelpIcons} />
          </div>

          <div className="rounded-xl border border-emerald-200 bg-white p-3 text-xs space-y-1.5">
            <p className="font-bold text-slate-800">Meta Callback / Webhook URL (paste into Meta Developer App → WhatsApp → Configuration):</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="rounded bg-stone-100 px-2 py-1 text-[11px] font-bold text-slate-900 break-all">{webhookUrl}</code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(webhookUrl);
                  setCopiedHook(true);
                  setTimeout(() => setCopiedHook(false), 1800);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-stone-50"
              >
                {copiedHook ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedHook ? 'Copied' : 'Copy URL'}
              </button>
            </div>
            {(generatedVerify || wa?.verifyTokenLastFour) && (
              <p className="text-emerald-900">
                Verify token: <code>{generatedVerify || `••••${wa?.verifyTokenLastFour}`}</code>
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Phone Number ID" helpId="whatsapp.cloudApi" showHelpIcons={showHelpIcons}>
              <input
                value={phoneNumberId}
                onChange={(e) => setPhoneNumberId(e.target.value)}
                placeholder="e.g. 1049000111222"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
            <Field label="WABA ID (optional)" helpId="whatsapp.cloudApi" showHelpIcons={showHelpIcons}>
              <input
                value={wabaId}
                onChange={(e) => setWabaId(e.target.value)}
                placeholder="WhatsApp Business ID"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
            <Field label="Display Phone" helpId="whatsapp.cloudApi" showHelpIcons={showHelpIcons}>
              <input
                value={displayPhone}
                onChange={(e) => setDisplayPhone(e.target.value)}
                placeholder="+91 98257 71678"
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Permanent Access Token" helpId="whatsapp.cloudApi" showHelpIcons={showHelpIcons}>
              <input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={wa?.lastFour ? `Saved (•••${wa.lastFour})` : 'Paste EAAB... token'}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
            <Field label="Webhook Verify Token" helpId="whatsapp.cloudApi" showHelpIcons={showHelpIcons}>
              <input
                type="password"
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                placeholder={wa?.verifyTokenLastFour ? `Saved (•••${wa.verifyTokenLastFour})` : 'Auto-generated if blank'}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
            <Field label="Meta App Secret (HMAC check)" helpId="whatsapp.cloudApi" showHelpIcons={showHelpIcons}>
              <input
                type="password"
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                placeholder={wa?.appSecretConfigured ? 'Configured' : 'Optional webhook HMAC secret'}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
          </div>
        </div>
      )}

      {mode !== 'none' && (
        <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50/70 p-5">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-teal-700" />
            <p className="text-sm font-extrabold text-slate-900">
              {mode === 'cloud_api' ? 'Auto-Reply Chatbot & Guardrails' : 'Reply Drafts & Fact Sheet'}
            </p>
            <InfoTip helpId="whatsapp.chatbot" label="Chatbot rules" visible={showHelpIcons} />
          </div>

          {mode === 'cloud_api' && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Chatbot Mode" helpId="whatsapp.chatbot" showHelpIcons={showHelpIcons}>
                <select
                  aria-label="Chatbot Mode"
                  value={chatbotMode}
                  onChange={(e) => setChatbotMode(e.target.value as WhatsAppChatbotMode)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="draft_only">Drafts for staff (recommended pilot)</option>
                  <option value="auto_safe">Auto-reply safe questions + draft fees</option>
                  <option value="off">Off (manual Inbox replies only)</option>
                </select>
              </Field>
              <Field label="Working Hours IST (Start — End)" helpId="whatsapp.chatbot" showHelpIcons={showHelpIcons}>
                <div className="flex gap-2">
                  <input value={workingStart} onChange={(e) => setWorkingStart(e.target.value)} className="w-full rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-sm" />
                  <input value={workingEnd} onChange={(e) => setWorkingEnd(e.target.value)} className="w-full rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-sm" />
                </div>
              </Field>
              <Field label="Daily Auto-Reply Cap" helpId="whatsapp.chatbot" showHelpIcons={showHelpIcons}>
                <input
                  type="number"
                  value={dailyCap}
                  onChange={(e) => setDailyCap(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                />
              </Field>
            </div>
          )}

          <Field label={HELP_TEXT['whatsapp.factSheet'].title} helpId="whatsapp.factSheet" showHelpIcons={showHelpIcons}>
            <textarea
              rows={4}
              value={factSheet}
              onChange={(e) => setFactSheet(e.target.value)}
              placeholder="Centres (Vesu, Citylight, Pal), batch timings (9 AM - 8 PM), course list, demo booking steps. Fees always stay drafts."
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm"
            />
          </Field>

          {mode === 'cloud_api' && (
            <Field label="After-hours auto-acknowledgment (optional)" helpId="whatsapp.chatbot" showHelpIcons={showHelpIcons}>
              <input
                value={afterHoursMsg}
                onChange={(e) => setAfterHoursMsg(e.target.value)}
                placeholder="Thank you for messaging! Our Surat counsellors will reply first thing at 9 AM IST."
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
              />
            </Field>
          )}
        </div>
      )}

      <button
        type="submit"
        disabled={saving}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save WhatsApp settings'}
      </button>
    </form>
  );
}
