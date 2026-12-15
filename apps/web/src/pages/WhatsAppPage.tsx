import { useEffect, useState } from 'react';
import {
  type ScannerChatInput,
  type WhatsAppActionReport,
  type WhatsAppFollowUpStage,
  type WhatsAppMessage,
  type WhatsAppOutboxItem,
  type WhatsAppSessionState,
  type WhatsAppThread,
} from '@brand-studio/shared';
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  MessageCircle,
  QrCode,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { EmptyStateCard } from '../components/ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import {
  subscribeToWhatsAppBrandData,
  subscribeToWhatsAppMessages,
} from '../services/cloudStore';
import { isFirebaseConfigured } from '../firebase';

export default function WhatsAppPage() {
  const {
    visibleBrands,
    activeBrand,
    can,
    showToast,
    setActiveTab,
    setSettingsSection,
    saveWhatsAppConfig,
    generateWhatsAppScannerReport,
    startWhatsAppCloudScanner,
    getWhatsAppScannerStatus,
    syncWhatsAppScannerReport,
    updateWhatsAppThread,
    sendWhatsAppReply,
    approveWhatsAppDraft,
    discardWhatsAppDraft,
    markWhatsAppDone,
    clearWhatsAppData,
  } = useStudio();

  const brand = activeBrand ?? visibleBrands[0];
  const mode = brand?.whatsapp?.mode ?? 'none';

  const [threads, setThreads] = useState<WhatsAppThread[]>([]);
  const [outbox, setOutbox] = useState<WhatsAppOutboxItem[]>([]);
  const [report, setReport] = useState<WhatsAppActionReport | null>(null);
  const [session, setSession] = useState<WhatsAppSessionState | null>(null);
  const [selectedChatId, setSelectedChatId] = useState<string>('');
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [threadFilter, setThreadFilter] = useState<'all' | 'drafts' | 'open' | 'done'>('all');
  const [searchText, setSearchText] = useState('');
  const [replyText, setReplyText] = useState('');
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [copiedPhone, setCopiedPhone] = useState<string>('');

  const [scanning, setScanning] = useState(false);
  const [syncEnquiries, setSyncEnquiries] = useState(true);
  const [scannerQr, setScannerQr] = useState<string | null>(null);
  const [scannerInfo, setScannerInfo] = useState<string>('');
  const [manualPasteOpen, setManualPasteOpen] = useState(false);
  const [manualJsonText, setManualJsonText] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  useEffect(() => {
    if (!brand || !isFirebaseConfigured) {
      setThreads([]);
      setOutbox([]);
      setReport(null);
      setSession(null);
      return;
    }
    return subscribeToWhatsAppBrandData(
      brand.id,
      {
        onThreads: setThreads,
        onOutbox: setOutbox,
        onReport: setReport,
        onSession: (s) => {
          setSession(s);
          if (s?.qrDataUrl) setScannerQr(s.qrDataUrl);
          else if (s?.state === 'open') setScannerQr(null);
        },
      },
      (err) => showToast({ message: err }),
    );
  }, [brand?.id]);

  useEffect(() => {
    if (!brand || !selectedChatId || !isFirebaseConfigured) {
      setMessages([]);
      return;
    }
    return subscribeToWhatsAppMessages(
      brand.id,
      selectedChatId,
      setMessages,
      (err) => showToast({ message: err }),
    );
  }, [brand?.id, selectedChatId]);

  if (!brand) return null;

  const canReply = can('wa_reply', brand.id);
  const canManage = can('wa_manage', brand.id);
  const selectedThread = threads.find((t) => t.id === selectedChatId) ?? threads[0];
  const activeDrafts = outbox.filter((o) => o.status === 'draft' && (!selectedThread || o.chatId === selectedThread.id));

  const visibleThreads = threads.filter((t) => {
    if (threadFilter === 'drafts' && !(t.draftsWaiting > 0)) return false;
    if (threadFilter === 'open' && t.status !== 'open') return false;
    if (threadFilter === 'done' && t.status !== 'done') return false;
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      return `${t.customerName} ${t.phone} ${t.lastText}`.toLowerCase().includes(q);
    }
    return true;
  });

  function openSettings() {
    setActiveTab('settings');
    setSettingsSection('whatsapp');
  }

  async function selectQuickMode(nextMode: 'scanner_readonly' | 'cloud_api') {
    if (!brand) return;
    if (nextMode === 'cloud_api') {
      openSettings();
      showToast({ message: 'Enter your Meta Phone Number ID and Access Token to enable WhatsApp Cloud API.' });
      return;
    }
    setBusyAction(true);
    try {
      await saveWhatsAppConfig(brand.id, { mode: 'scanner_readonly', personalFilter: true });
      showToast({ message: `Switched ${brand.name} to QR Scanner (Read-Only Reports).` });
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Failed to switch mode.' });
    } finally {
      setBusyAction(false);
    }
  }

  async function linkQrInCloud() {
    if (!brand) return;
    setScanning(true);
    setScannerInfo('');
    try {
      const st = await startWhatsAppCloudScanner(brand.id);
      setSession(st);
      setScannerQr(st.qrDataUrl || null);
      if (st.state === 'open') {
        setScannerInfo(`Cloud QR Scanner linked as ${st.linkedNumber || 'your WhatsApp number'}. Syncing chats into brands/${brand.id}/waChats.`);
      } else if (st.qrDataUrl) {
        setScannerInfo('Scan this QR code with WhatsApp → Linked devices → Link a device.');
      } else {
        const latest = await getWhatsAppScannerStatus(brand.id).catch(() => st);
        setSession(latest);
        setScannerQr(latest.qrDataUrl || null);
        setScannerInfo(`Cloud scanner state: ${latest.state}${latest.lastError ? ` — ${latest.lastError}` : ''}`);
      }
    } catch (err) {
      setScannerInfo(err instanceof Error ? err.message : 'Failed to start Cloud QR Scanner.');
    } finally {
      setScanning(false);
    }
  }

  async function runCloudSyncReport() {
    if (!brand) return;
    setScanning(true);
    setScannerInfo('');
    try {
      const saved = await syncWhatsAppScannerReport(brand.id, { sinceDays: 30, syncEnquiries });
      setReport(saved.report);
      setScannerInfo(
        `Built report from ${saved.report.totals.scannedChats} isolated ${brand.name} chats (${saved.report.totals.pendingCount} unanswered, ${saved.report.totals.followUpDueCount ?? 0} follow-ups due).`,
      );
      showToast({ message: `WhatsApp follow-up report updated (${saved.report.totals.pendingCount} pending replies).` });
    } catch (err) {
      setScannerInfo(err instanceof Error ? err.message : 'Failed to refresh Cloud report.');
    } finally {
      setScanning(false);
    }
  }

  async function runManualChatsReport() {
    if (!brand || !manualJsonText.trim()) return;
    setScanning(true);
    try {
      const parsed = JSON.parse(manualJsonText) as ScannerChatInput[];
      if (!Array.isArray(parsed)) throw new Error('Expected a JSON array of chats.');
      const saved = await generateWhatsAppScannerReport(brand.id, {
        chats: parsed,
        sourceType: 'uploaded_chats',
        syncEnquiries,
      });
      setReport(saved.report);
      setManualPasteOpen(false);
      showToast({ message: `Built 4-part report from ${parsed.length} chats.` });
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Invalid chat JSON.' });
    } finally {
      setScanning(false);
    }
  }

  async function handleSendCloudReply(e: React.FormEvent) {
    e.preventDefault();
    if (!brand || !selectedThread || !replyText.trim()) return;
    setBusyAction(true);
    try {
      await sendWhatsAppReply(brand.id, selectedThread.id, replyText.trim());
      setReplyText('');
      showToast({ message: `Sent WhatsApp reply to ${selectedThread.customerName}.` });
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Failed to send reply.' });
    } finally {
      setBusyAction(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="flex items-center gap-3.5">
          <BrandAvatar brand={brand} size="lg" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">WhatsApp</h1>
              <span
                className={`rounded-full px-3 py-0.5 text-xs font-extrabold ${
                  mode === 'cloud_api'
                    ? 'bg-emerald-100 text-emerald-900'
                    : mode === 'scanner_readonly'
                      ? 'bg-sky-100 text-sky-900'
                      : 'bg-stone-200 text-slate-700'
                }`}
              >
                {mode === 'cloud_api'
                  ? 'Cloud API · Read, Reply & Chatbot'
                  : mode === 'scanner_readonly'
                    ? 'QR Scanner · Read-Only Reports'
                    : 'Not Configured'}
              </span>
            </div>
            <p className="mt-0.5 text-sm text-slate-600">
              {mode === 'cloud_api'
                ? 'Live Meta Cloud API inbox, AI-draft approvals, and safe auto-replies backed by your Fact Sheet.'
                : 'Read-only chat scanner builds Work Done, Pending Work, What To Do, and What To Reply without auto-sending.'}
            </p>
          </div>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openSettings}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-stone-50"
          >
            <Settings className="h-4 w-4" />
            Switch Mode / Settings
          </button>
        )}
      </div>

      {/* Mode Selection Gate when Disabled */}
      {mode === 'none' && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="rounded-3xl border border-sky-200 bg-white p-6 space-y-4 shadow-xs">
            <div className="flex items-center gap-2 text-sky-900">
              <QrCode className="h-5 w-5" />
              <h2 className="text-lg font-extrabold">1. QR Scanner (No Cloud API Needed)</h2>
            </div>
            <p className="text-sm text-slate-600">
              Link an existing WhatsApp Business number locally over QR, retrieve chats read-only, filter personal contacts,
              and generate <strong>Work Done</strong>, <strong>Pending Work</strong>, <strong>What To Do</strong>, and{' '}
              <strong>What To Reply</strong> reports.
            </p>
            <button
              type="button"
              disabled={busyAction || !canManage}
              onClick={() => void selectQuickMode('scanner_readonly')}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-sky-800 px-4 py-2 text-sm font-bold text-white hover:bg-sky-900 disabled:opacity-50"
            >
              <QrCode className="h-4 w-4" />
              Use QR Scanner (Read-Only)
            </button>
          </div>

          <div className="rounded-3xl border border-emerald-200 bg-white p-6 space-y-4 shadow-xs">
            <div className="flex items-center gap-2 text-emerald-900">
              <ShieldCheck className="h-5 w-5" />
              <h2 className="text-lg font-extrabold">2. WhatsApp Cloud API (Official Auto-Chatbot)</h2>
            </div>
            <p className="text-sm text-slate-600">
              Connect Meta Graph API Phone Number ID &amp; Access Token to receive live chats in Brand Studio, reply directly,
              and enable an auto-reply chatbot with strict price/fee safety guards.
            </p>
            <button
              type="button"
              disabled={!canManage}
              onClick={() => void selectQuickMode('cloud_api')}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              <MessageCircle className="h-4 w-4" />
              Configure Cloud API
            </button>
          </div>
        </div>
      )}

      {/* Mode 1: QR Scanner (Read-Only Report) */}
      {mode === 'scanner_readonly' && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  Cloud QR Scanner &amp; Follow-Up Report ({brand.name})
                </h2>
                <p className="text-xs text-slate-500">
                  Isolated per brand in <code>brands/{brand.id}/waChats</code>. Reads chats only — never auto-sends WhatsApp messages.
                  {session?.linkedNumber || brand.whatsapp?.linkedScannerPhone
                    ? ` Linked: ${session?.linkedNumber || brand.whatsapp?.linkedScannerPhone}`
                    : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mr-2">
                  <input type="checkbox" checked={syncEnquiries} onChange={(e) => setSyncEnquiries(e.target.checked)} />
                  Save new leads to Enquiries
                </label>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => void linkQrInCloud()}
                    disabled={scanning}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-sky-800 px-4 py-2 text-xs font-bold text-white hover:bg-sky-900 disabled:opacity-50"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    {session?.state === 'open' ? 'Cloud QR Linked' : 'Link QR in Cloud'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void runCloudSyncReport()}
                  disabled={scanning}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
                  {scanning ? 'Syncing…' : 'Sync Chats & Refresh Report'}
                </button>
                <button
                  type="button"
                  onClick={() => setManualPasteOpen((v) => !v)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
                >
                  Paste Chats JSON
                </button>
                {report && canManage && (
                  <button
                    type="button"
                    onClick={() => void clearWhatsAppData(brand.id)}
                    className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </button>
                )}
              </div>
            </div>

            {scannerInfo && <p className="rounded-xl bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-950">{scannerInfo}</p>}
            {scannerQr && (
              <div className="flex items-center gap-4 rounded-2xl border border-sky-200 bg-sky-50/40 p-4">
                <img src={scannerQr} alt="WhatsApp Web QR" className="h-36 w-36 rounded-xl border border-stone-200 bg-white" />
                <div className="text-xs text-slate-700 space-y-1">
                  <p className="font-extrabold text-slate-900">Link your WhatsApp mobile app</p>
                  <p>Open WhatsApp on phone → Linked devices → Link a device → point camera at this QR, then click Scan Chats.</p>
                </div>
              </div>
            )}

            {manualPasteOpen && (
              <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-4">
                <p className="text-xs font-bold text-slate-700">
                  Paste JSON array (<code>[{`{ phone, name, lastMessage, lastMessageBy }`}]</code>):
                </p>
                <textarea
                  rows={4}
                  value={manualJsonText}
                  onChange={(e) => setManualJsonText(e.target.value)}
                  placeholder='[{"phone":"919800001111","name":"Neha Enq","lastMessage":"Python batch fee?","lastMessageBy":"customer"}]'
                  className="w-full rounded-xl border border-stone-300 bg-white p-3 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => void runManualChatsReport()}
                  disabled={scanning || !manualJsonText.trim()}
                  className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  Build Report from Pasted Chats
                </button>
              </div>
            )}
          </div>

          {!report ? (
            <EmptyStateCard
              icon={<ClipboardList className="h-5 w-5 text-slate-600" />}
              title="No scanner report yet"
              description="Click Scan Chats & Refresh Report (or paste chats JSON) to build your Work Done, Pending Work, What To Do, and What To Reply breakdown."
            />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                {[
                  ['Scanned Chats', report.totals.scannedChats],
                  ['Personal Filtered', report.totals.filteredPersonal],
                  ['Enquiries', report.totals.enquiryCount],
                  ['Work Done', report.totals.workDoneCount],
                  ['Pending Replies', report.totals.pendingCount],
                  ['Follow-Ups Due', report.totals.followUpDueCount ?? report.followUpsDue?.length ?? 0],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-2xl border border-stone-200 bg-white p-4">
                    <p className="text-xs font-bold text-slate-500">{label}</p>
                    <p className="mt-1 text-2xl font-black text-slate-900">{val}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-5 lg:grid-cols-2">
                {/* Work Done */}
                <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-800">
                    <CheckCircle2 className="h-5 w-5" />
                    <h3 className="font-extrabold">Work Done ({report.workDone.length})</h3>
                  </div>
                  {report.workDone.length === 0 ? (
                    <p className="text-xs text-slate-500">No replied/completed threads in this scan.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {report.workDone.map((w, i) => (
                        <li key={`${w.phone}-${i}`} className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-3 text-xs">
                          <div className="flex justify-between font-bold text-slate-900">
                            <span>{w.name} ({w.phone})</span>
                            <span className="text-slate-500">{w.lastMessageAt.slice(0, 16)}</span>
                          </div>
                          <p className="mt-1 text-slate-700">{w.summary}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Pending Work */}
                <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-amber-800">
                    <Clock className="h-5 w-5" />
                    <h3 className="font-extrabold">Pending Work ({report.pendingWork.length})</h3>
                  </div>
                  {report.pendingWork.length === 0 ? (
                    <p className="text-xs text-slate-500">All scanned customer chats have already been answered.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {report.pendingWork.map((p, i) => (
                        <li key={`${p.phone}-${i}`} className="rounded-2xl border border-amber-200 bg-amber-50/40 p-3 text-xs">
                          <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                            <span>{p.name} ({p.phone})</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${
                                p.priority === 'high' ? 'bg-rose-100 text-rose-800' : 'bg-stone-200 text-slate-700'
                              }`}
                            >
                              {p.priority} · {p.label}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-700">&ldquo;{p.customerMessage}&rdquo;</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* What To Do */}
                <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-slate-900">
                    <ClipboardList className="h-5 w-5 text-teal-700" />
                    <h3 className="font-extrabold">What To Do ({report.whatToDo.length})</h3>
                  </div>
                  <ul className="space-y-2.5">
                    {report.whatToDo.map((t, i) => (
                      <li key={i} className="rounded-2xl border border-stone-200 bg-stone-50/70 p-3 text-xs">
                        <p className="font-extrabold text-slate-900">{t.title}</p>
                        <p className="mt-1 text-slate-600">{t.detail}</p>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* What To Reply */}
                <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-teal-800">
                    <Sparkles className="h-5 w-5" />
                    <h3 className="font-extrabold">What To Reply ({report.suggestedReplies.length})</h3>
                  </div>
                  {report.suggestedReplies.length === 0 ? (
                    <p className="text-xs text-slate-500">No reply drafts needed right now.</p>
                  ) : (
                    <div className="space-y-3">
                      {report.suggestedReplies.map((r, i) => (
                        <div key={`${r.phone}-${i}`} className="rounded-2xl border border-teal-200 bg-teal-50/30 p-3.5 text-xs space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold text-slate-900">{r.name} ({r.phone})</span>
                            {r.needsHumanCheck && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                Check fee/details before sending
                              </span>
                            )}
                          </div>
                          <p className="text-slate-500 italic">&ldquo;{r.customerMessage}&rdquo;</p>
                          <p className="rounded-xl border border-teal-100 bg-white p-2.5 font-medium text-slate-900">{r.draftReply}</p>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500">{r.reason}</span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(r.draftReply);
                                setCopiedPhone(r.phone);
                                setTimeout(() => setCopiedPhone(''), 1800);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                            >
                              {copiedPhone === r.phone ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              {copiedPhone === r.phone ? 'Copied' : 'Copy Reply'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {(report.followUpsDue?.length ?? 0) > 0 && (
                <div className="rounded-3xl border border-amber-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-amber-900">
                    <Clock className="h-5 w-5" />
                    <h3 className="font-extrabold">Follow-Ups Due (24h+ Since Last Staff Reply · {report.followUpsDue!.length})</h3>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {report.followUpsDue!.map((f, i) => (
                      <div key={`${f.phone}-${i}`} className="rounded-2xl border border-amber-200 bg-amber-50/40 p-3 text-xs space-y-1">
                        <div className="flex justify-between font-bold text-slate-900">
                          <span>{f.name} ({f.phone})</span>
                          <span className="text-slate-500">{f.waitingSince.slice(0, 10)}</span>
                        </div>
                        <p className="text-slate-600">{f.customerMessage}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {threads.length > 0 && (
                <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-extrabold text-slate-900">
                      Isolated Brand Chats ({threads.length} saved in <code>brands/{brand.id}/waChats</code>)
                    </h3>
                  </div>
                  <div className="divide-y divide-stone-100">
                    {threads.slice(0, 20).map((t) => (
                      <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900">
                            {t.customerName} <span className="font-normal text-slate-500">({t.phone})</span>
                          </p>
                          <p className="truncate text-slate-600 max-w-xl">{t.lastText}</p>
                        </div>
                        {canReply && (
                          <select
                            aria-label={`Follow-up stage for ${t.customerName}`}
                            value={t.stage || 'unanswered'}
                            onChange={(e) =>
                              void updateWhatsAppThread(brand.id, t.id, { stage: e.target.value as WhatsAppFollowUpStage })
                            }
                            className="rounded-xl border border-stone-300 bg-stone-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
                          >
                            <option value="unanswered">Unanswered</option>
                            <option value="quoted">Quoted</option>
                            <option value="follow_up_due">Follow-Up Due</option>
                            <option value="student_active">Student / Customer</option>
                            <option value="converted">Converted</option>
                            <option value="closed">Closed</option>
                          </select>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Official WhatsApp Cloud API Inbox & Chatbot */}
      {mode === 'cloud_api' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Thread List */}
          <div className="lg:col-span-4 rounded-3xl border border-stone-200 bg-white p-4 space-y-3">
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search name, phone, or message…"
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
            />
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'drafts', 'open', 'done'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setThreadFilter(f)}
                  className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${
                    threadFilter === f ? 'bg-slate-900 text-white' : 'bg-stone-100 text-slate-700 hover:bg-stone-200'
                  }`}
                >
                  {f === 'drafts' ? `Drafts (${outbox.filter((o) => o.status === 'draft').length})` : f}
                </button>
              ))}
            </div>

            {visibleThreads.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No WhatsApp Cloud API messages yet. Incoming Meta webhook messages will appear here live.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[540px] overflow-y-auto">
                {visibleThreads.map((t) => {
                  const active = selectedThread?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedChatId(t.id)}
                      className={`w-full rounded-2xl border p-3 text-left transition ${
                        active ? 'border-slate-900 bg-slate-900 text-white' : 'border-stone-200 bg-stone-50/70 hover:bg-stone-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                        <span className="truncate">{t.customerName || t.phone}</span>
                        <div className="flex items-center gap-1">
                          {t.draftsWaiting > 0 && (
                            <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black text-slate-950">
                              {t.draftsWaiting} draft
                            </span>
                          )}
                          {t.unread > 0 && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
                        </div>
                      </div>
                      <p className={`mt-1 truncate text-xs ${active ? 'text-slate-300' : 'text-slate-600'}`}>{t.lastText}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Thread Detail + AI Drafts + Live Send */}
          <div className="lg:col-span-8 rounded-3xl border border-stone-200 bg-white p-5 flex flex-col justify-between min-h-[560px]">
            {!selectedThread ? (
              <EmptyStateCard
                icon={<MessageCircle className="h-5 w-5 text-slate-600" />}
                title="Select or wait for a customer chat"
                description="Your Cloud API chatbot responds automatically to safe general queries and holds fee/discount answers here as staff drafts."
              />
            ) : (
              <>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3">
                    <div>
                      <h3 className="font-extrabold text-slate-900">{selectedThread.customerName}</h3>
                      <p className="text-xs text-slate-500">{selectedThread.phone}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canReply && (
                        <button
                          type="button"
                          onClick={() =>
                            void markWhatsAppDone(brand.id, selectedThread.id, selectedThread.status === 'done' ? 'open' : 'done')
                          }
                          className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-50"
                        >
                          {selectedThread.status === 'done' ? 'Reopen' : 'Mark Done'}
                        </button>
                      )}
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => void clearWhatsAppData(brand.id, selectedThread.id)}
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100"
                        >
                          Delete Chat
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Message Bubbles */}
                  <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                    {messages.map((m) => {
                      const isCust = m.by === 'customer';
                      return (
                        <div key={m.id} className={`flex ${isCust ? 'justify-start' : 'justify-end'}`}>
                          <div
                            className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-xs space-y-1 ${
                              isCust
                                ? 'bg-stone-100 text-slate-900'
                                : m.by === 'ai'
                                  ? 'bg-teal-900 text-white'
                                  : 'bg-slate-900 text-white'
                            }`}
                          >
                            <p className="text-[10px] font-bold opacity-75">
                              {isCust ? selectedThread.customerName : m.by === 'ai' ? 'AI Chatbot' : 'Staff'} · {m.ts.slice(11, 16)}
                            </p>
                            <p className="whitespace-pre-wrap">{m.text}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Pending AI Drafts */}
                  {activeDrafts.length > 0 && (
                    <div className="space-y-2.5 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                      <p className="text-xs font-extrabold text-amber-950">Pending Chatbot Drafts (needs staff approval)</p>
                      {activeDrafts.map((d) => {
                        const val = draftEdits[d.id] ?? d.text;
                        return (
                          <div key={d.id} className="space-y-2 rounded-xl bg-white p-3 border border-amber-200">
                            {d.aiReason && <p className="text-[11px] font-semibold text-amber-800">{d.aiReason}</p>}
                            <textarea
                              rows={2}
                              value={val}
                              onChange={(e) => setDraftEdits((prev) => ({ ...prev, [d.id]: e.target.value }))}
                              className="w-full rounded-lg border border-stone-300 p-2 text-xs"
                            />
                            {canReply && (
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void approveWhatsAppDraft(brand.id, d.id, val)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                                >
                                  <Send className="h-3 w-3" /> Approve &amp; Send
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void discardWhatsAppDraft(brand.id, d.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-stone-50"
                                >
                                  <X className="h-3 w-3" /> Discard
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live Reply Composer */}
                {canReply && (
                  <form onSubmit={handleSendCloudReply} className="mt-4 flex gap-2 border-t border-stone-200 pt-3">
                    <input
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write a reply to send via WhatsApp Cloud API…"
                      className="flex-1 rounded-xl border border-stone-300 px-3.5 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={busyAction || !replyText.trim()}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Send className="h-4 w-4" /> Send
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
