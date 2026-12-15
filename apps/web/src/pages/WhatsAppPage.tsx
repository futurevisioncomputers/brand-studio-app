import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildAdvancedWhatsAppReport,
  formatIstDateTime,
  getBrandSimpleLabelTitle,
  isPersonalContactNameHidden,
  resolveSimpleWhatsAppLabel,
  suggestedFollowUpMessageForThread,
  type ScannerChatInput,
  type WhatsAppAccountSummary,
  type WhatsAppAdvancedReport,
  type WhatsAppFollowUpStage,
  type WhatsAppFollowUpStep,
  type WhatsAppMessage,
  type WhatsAppOutboxItem,
  type WhatsAppSessionState,
  type WhatsAppSimpleLabel,
  type WhatsAppThread,
} from '@brand-studio/shared';
import {
  BarChart3,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Download,
  LogOut,
  MessageCircle,
  Phone,
  QrCode,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { BrandAvatar } from '../components/ui/BrandAvatar';
import { EmptyStateCard } from '../components/ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import {
  fetchWhatsAppBrandData,
  subscribeToWhatsAppBrandData,
  subscribeToWhatsAppMessages,
} from '../services/cloudStore';
import { isFirebaseConfigured } from '../firebase';

const LOCAL_LABEL_STYLES: Record<
  WhatsAppSimpleLabel,
  { badge: string; active: string }
> = {
  inquiry: { badge: 'bg-amber-100 text-amber-900', active: 'bg-amber-700 text-white' },
  follow_up_1: { badge: 'bg-sky-100 text-sky-900', active: 'bg-sky-800 text-white' },
  follow_up_2: { badge: 'bg-indigo-100 text-indigo-900', active: 'bg-indigo-800 text-white' },
  follow_up_3: { badge: 'bg-violet-100 text-violet-900', active: 'bg-violet-800 text-white' },
  student: { badge: 'bg-teal-100 text-teal-900', active: 'bg-teal-800 text-white' },
  marketing: { badge: 'bg-purple-100 text-purple-900', active: 'bg-purple-800 text-white' },
  personal: { badge: 'bg-rose-100 text-rose-900', active: 'bg-rose-800 text-white' },
  other: { badge: 'bg-slate-200 text-slate-800', active: 'bg-slate-800 text-white' },
};

function formatNameAndPhone(name: string | undefined, phone: string | undefined) {
  const cleanPhone = String(phone || '').trim();
  const cleanName = String(name || '').trim();
  if (!cleanName || cleanName === cleanPhone) return { primary: cleanPhone || 'Unknown', secondary: '' };
  return { primary: cleanName, secondary: cleanPhone };
}

function getConnectionBadge(state?: string | null, accountMode?: string, configured?: boolean) {
  if (accountMode === 'cloud_api') {
    return configured
      ? {
          isConnected: true,
          label: 'Connected',
          dot: 'bg-emerald-500',
          chip: 'border-emerald-300 bg-emerald-50 text-emerald-900',
          chipActive: 'border-emerald-300/60 bg-emerald-500/25 text-emerald-100',
        }
      : {
          isConnected: false,
          label: 'Disconnected',
          dot: 'bg-rose-500',
          chip: 'border-rose-200 bg-rose-50 text-rose-900',
          chipActive: 'border-rose-300/60 bg-rose-500/25 text-rose-100',
        };
  }
  const s = String(state || '').toLowerCase();
  if (s === 'open') {
    return {
      isConnected: true,
      label: 'Connected',
      dot: 'bg-emerald-500',
      chip: 'border-emerald-300 bg-emerald-50 text-emerald-900',
      chipActive: 'border-emerald-300/60 bg-emerald-500/25 text-emerald-100',
    };
  }
  if (s === 'waiting_for_qr') {
    return {
      isConnected: false,
      label: 'Waiting QR',
      dot: 'bg-amber-500',
      chip: 'border-amber-300 bg-amber-50 text-amber-900',
      chipActive: 'border-amber-300/60 bg-amber-500/25 text-amber-100',
    };
  }
  if (s === 'connecting' || s === 'reconnecting' || s === 'starting') {
    return {
      isConnected: false,
      label: 'Connecting…',
      dot: 'bg-sky-500',
      chip: 'border-sky-300 bg-sky-50 text-sky-900',
      chipActive: 'border-sky-300/60 bg-sky-500/25 text-sky-100',
    };
  }
  return {
    isConnected: false,
    label: 'Disconnected',
    dot: 'bg-rose-500',
    chip: 'border-rose-200 bg-rose-50 text-rose-900',
    chipActive: 'border-rose-300/60 bg-rose-500/25 text-rose-100',
  };
}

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
    logoutWhatsAppScanner,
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
  const [report, setReport] = useState<WhatsAppAdvancedReport | null>(null);
  const [session, setSession] = useState<WhatsAppSessionState | null>(null);
  const [accounts, setAccounts] = useState<WhatsAppAccountSummary[]>([]);
  const [accountFilter, setAccountFilter] = useState<string>('all');

  const [selectedChatId, setSelectedChatId] = useState<string>('');
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [threadFilter, setThreadFilter] = useState<'all' | WhatsAppSimpleLabel>('all');
  const [searchText, setSearchText] = useState('');
  const [replyText, setReplyText] = useState('');
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [copiedPhone, setCopiedPhone] = useState<string>('');

  const [scanning, setScanning] = useState(false);
  const [syncEnquiries, setSyncEnquiries] = useState(true);
  const [messagesPerChatOpt, setMessagesPerChatOpt] = useState<1 | 5 | 10 | 20>(brand?.whatsapp?.messagesPerChat ?? 10);
  const [includeMediaOpt, setIncludeMediaOpt] = useState<boolean>(Boolean(brand?.whatsapp?.includeMedia));
  const [pairingPhoneInput, setPairingPhoneInput] = useState('');
  const [mobileLabelInput, setMobileLabelInput] = useState('');
  const [scannerQr, setScannerQr] = useState<string | null>(null);
  const [scannerInfo, setScannerInfo] = useState<string>('');
  const [manualPasteOpen, setManualPasteOpen] = useState(false);
  const [manualJsonText, setManualJsonText] = useState('');
  const [showWorkDoneList, setShowWorkDoneList] = useState(false);
  const [showPendingWorkList, setShowPendingWorkList] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const lastForcedMsgSeqRef = useRef(0);
  const chatViewerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (brand?.whatsapp?.messagesPerChat && [1, 5, 10, 20].includes(Number(brand.whatsapp.messagesPerChat))) {
      setMessagesPerChatOpt(brand.whatsapp.messagesPerChat);
    }
    if (typeof brand?.whatsapp?.includeMedia === 'boolean') {
      setIncludeMediaOpt(brand.whatsapp.includeMedia);
    }
  }, [brand?.id, brand?.whatsapp?.messagesPerChat, brand?.whatsapp?.includeMedia]);

  useEffect(() => {
    setAccountFilter('all');
    setSelectedChatId('');
    setScannerInfo('');
    if (!brand || !isFirebaseConfigured) {
      setThreads([]);
      setOutbox([]);
      setReport(null);
      setSession(null);
      setAccounts([]);
      setLastFetchedAt(null);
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
        onAccounts: setAccounts,
        onFetchedAt: setLastFetchedAt,
      },
      (err) => showToast({ message: err }),
    );
  }, [brand?.id]);

  async function patchThreadAndSync(
    chatId: string,
    patch: Parameters<typeof updateWhatsAppThread>[2],
  ) {
    if (!brand) return;
    const nowIso = new Date().toISOString();
    setThreads((prev) =>
      prev.map((t) =>
        t.id === chatId
          ? {
              ...t,
              ...(patch.stage ? { stage: patch.stage as WhatsAppFollowUpStage } : {}),
              ...(patch.customerType ? { customerType: patch.customerType as WhatsAppThread['customerType'] } : {}),
              ...(patch.status ? { status: patch.status } : {}),
              ...(typeof patch.isSavedEnq === 'boolean'
                ? { isSavedEnq: patch.isSavedEnq, label: patch.isSavedEnq ? 'inquiry' : patch.label || 'other' }
                : patch.label
                  ? { label: patch.label, manualCategory: true }
                  : {}),
              ...(patch.label === 'personal'
                ? { lastText: '', lastMessageAt: '', customerType: 'personal' as const }
                : t.label === 'personal' && patch.label
                  ? {
                      lastMessageAt: t.lastMessageAt || nowIso,
                      lastText: t.lastText || 'Moved from Personal — next sync will fetch messages.',
                      customerType: (patch.label === 'student' ? 'student' : 'new_enquiry') as WhatsAppThread['customerType'],
                    }
                  : {}),
              ...(patch.followUpStep ? { followUpStep: patch.followUpStep } : {}),
            }
          : t,
      ),
    );
    await updateWhatsAppThread(brand.id, chatId, patch);
  }

  async function refreshStoredReportNow() {
    if (!brand || !isFirebaseConfigured) return;
    setScanning(true);
    try {
      const data = await fetchWhatsAppBrandData(brand.id, { force: true });
      setThreads(data.threads);
      setOutbox(data.outbox);
      setReport(data.report);
      setSession(data.session);
      setAccounts(data.accounts);
      setLastFetchedAt(data.fetchedAt);
      setRefreshSeq((n) => n + 1);
      showToast({ message: `Refreshed ${brand.name} WhatsApp data (${data.threads.length} chats).` });
    } catch (err) {
      showToast({ message: err instanceof Error ? err.message : 'Failed to refresh WhatsApp data.' });
    } finally {
      setScanning(false);
    }
  }

  useEffect(() => {
    const activeTh = threads.find((t) => t.id === selectedChatId);
    const hideMsgs = Boolean(
      activeTh && isPersonalContactNameHidden(activeTh, brand?.whatsapp?.businessMarkers),
    );
    if (!brand || !selectedChatId || !isFirebaseConfigured || hideMsgs) {
      setMessages([]);
      return;
    }
    const forceMsgRead = refreshSeq !== lastForcedMsgSeqRef.current;
    lastForcedMsgSeqRef.current = refreshSeq;
    return subscribeToWhatsAppMessages(
      brand.id,
      selectedChatId,
      setMessages,
      (err) => showToast({ message: err }),
      { force: forceMsgRead },
    );
  }, [brand?.id, selectedChatId, refreshSeq, threads, brand?.whatsapp?.businessMarkers]);

  const hasLinkedScanner =
    mode === 'scanner_readonly' &&
    (session?.state === 'open' || accounts.some((a) => a.state === 'open'));

  // Auto-sync live messages & refresh report every 5 minutes ONLY while a WhatsApp scanner number is linked.
  useEffect(() => {
    if (!brand || !isFirebaseConfigured || !hasLinkedScanner) return;
    const t = window.setInterval(() => {
      void syncWhatsAppScannerReport(brand.id, {
        sinceDays: 30,
        syncEnquiries,
        accountId: accountFilter,
        force: true,
        messagesPerChat: messagesPerChatOpt,
        maxChatsPerSync: brand.whatsapp?.maxChatsPerSync ?? 250,
        includeMedia: includeMediaOpt,
      })
        .then(async (saved) => {
          if (accountFilter === 'all') setReport(saved.report);
          const refreshed = await fetchWhatsAppBrandData(brand.id, { force: true }).catch(() => null);
          if (refreshed) {
            setThreads(refreshed.threads);
            setOutbox(refreshed.outbox);
            setReport(refreshed.report ?? saved.report);
            setSession(refreshed.session);
            setAccounts(refreshed.accounts);
            setLastFetchedAt(refreshed.fetchedAt);
          }
          setRefreshSeq((n) => n + 1);
        })
        .catch(() => undefined);
    }, 5 * 60_000);
    return () => window.clearInterval(t);
  }, [brand?.id, hasLinkedScanner, accountFilter, messagesPerChatOpt, includeMediaOpt, syncEnquiries]);

  const accountScopedThreads = useMemo(() => {
    if (accountFilter === 'all') return threads;
    return threads.filter((t) => (t.accountId || 'default') === accountFilter);
  }, [threads, accountFilter]);

  const displayedReport = useMemo<WhatsAppAdvancedReport | null>(() => {
    if (!brand) return null;
    if (accountFilter === 'all' && report) {
      if (report.funnel && report.breakdowns) return report;
      const computed = buildAdvancedWhatsAppReport({
        brandId: brand.id,
        brandName: brand.name,
        website: brand.website,
        threads: accountScopedThreads,
        cfg: brand.whatsapp,
        sourceType: report.sourceType,
      });
      return {
        ...computed,
        totals: report.totals ?? computed.totals,
        workDone: report.workDone?.length ? report.workDone : computed.workDone,
        pendingWork: report.pendingWork?.length ? report.pendingWork : computed.pendingWork,
        whatToDo: report.whatToDo?.length ? report.whatToDo : computed.whatToDo,
        suggestedReplies: report.suggestedReplies?.length ? report.suggestedReplies : computed.suggestedReplies,
      };
    }
    if (accountScopedThreads.length === 0) return report;
    return buildAdvancedWhatsAppReport({
      brandId: brand.id,
      brandName: brand.name,
      website: brand.website,
      accountFilter,
      threads: accountScopedThreads,
      cfg: brand.whatsapp,
      sourceType: 'cloud_sync',
    });
  }, [brand, report, accountFilter, accountScopedThreads]);

  if (!brand) return null;

  const canReply = can('wa_reply', brand.id);
  const canManage = can('wa_manage', brand.id);
  const canUnlockPersonal = can('wa_unlock_personal', brand.id);

  const visibleThreads = accountScopedThreads.filter((t) => {
    const simpleLabel = resolveSimpleWhatsAppLabel(t, brand.whatsapp?.businessMarkers);
    if (threadFilter !== 'all' && simpleLabel !== threadFilter) return false;
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      const searchTextSafe = isPersonalContactNameHidden(t, brand.whatsapp?.businessMarkers) ? '' : t.lastText;
      return `${t.customerName} ${t.phone} ${searchTextSafe} ${t.accountLabel || ''} ${t.accountPhone || ''} ${(t.matchedKeywords || []).join(' ')}`
        .toLowerCase()
        .includes(q);
    }
    return true;
  });

  const labelCounts: Record<WhatsAppSimpleLabel, number> = {
    inquiry: 0,
    follow_up_1: 0,
    follow_up_2: 0,
    follow_up_3: 0,
    student: 0,
    marketing: 0,
    personal: 0,
    other: 0,
  };
  for (const t of accountScopedThreads) {
    const sl = resolveSimpleWhatsAppLabel(t, brand.whatsapp?.businessMarkers);
    labelCounts[sl] += 1;
  }

  function exportFilteredCsv() {
    const headers = ['Name', 'Phone', 'Label', 'LastMessageIST', 'Account', 'LastMessage'];
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = visibleThreads.map((t) => {
      const sl = resolveSimpleWhatsAppLabel(t, brand.whatsapp?.businessMarkers);
      return [
        t.customerName,
        t.phone,
        getBrandSimpleLabelTitle(sl, brand.whatsapp),
        sl === 'personal' ? '—' : formatIstDateTime(t.lastMessageAt),
        t.accountLabel || t.accountPhone || t.accountId || 'Main',
        sl === 'personal' ? 'Personal contact — no messages fetched' : t.lastText,
      ]
        .map(esc)
        .join(',');
    });
    const csv = `\uFEFF${[headers.join(','), ...rows].join('\r\n')}\r\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${brand.id}-whatsapp-${threadFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast({ message: `Exported ${visibleThreads.length} contacts CSV.` });
  }

  const selectedThread = visibleThreads.find((t) => t.id === selectedChatId) ?? accountScopedThreads.find((t) => t.id === selectedChatId) ?? visibleThreads[0];
  const activeDrafts = outbox.filter((o) => o.status === 'draft' && (!selectedThread || o.chatId === selectedThread.id));
  const selectedIsPersonalHidden = Boolean(
    selectedThread && isPersonalContactNameHidden(selectedThread, brand?.whatsapp?.businessMarkers),
  );

  const threadPhoneByAccount = new Map<string, string>();
  for (const t of threads) {
    const accId = t.accountId || 'default';
    if (!threadPhoneByAccount.has(accId) && t.accountPhone) {
      threadPhoneByAccount.set(accId, t.accountPhone);
    }
  }

  const accountOptions: {
    id: string;
    label: string;
    phone?: string | null;
    state?: string;
    mode?: string;
    configured?: boolean;
    lastError?: string | null;
  }[] =
    accounts.length > 0
      ? accounts.map((a) => {
          const isDefault = a.id === 'default';
          const effectiveState =
            isDefault && session?.updatedAt && (!a.updatedAt || session.updatedAt >= a.updatedAt)
              ? session.state
              : a.state || (isDefault ? session?.state || brand.whatsapp?.scannerState : 'idle');
          return {
            id: a.id,
            label: a.label,
            phone:
              a.linkedNumber ||
              a.lastLinkedNumber ||
              a.displayPhone ||
              threadPhoneByAccount.get(a.id) ||
              (isDefault ? session?.linkedNumber || brand.whatsapp?.linkedScannerPhone || brand.whatsapp?.displayPhone : undefined),
            state: effectiveState,
            mode: a.mode || mode,
            configured: a.configured ?? brand.whatsapp?.configured,
            lastError: a.lastError ?? (isDefault ? session?.lastError : null),
          };
        })
      : [
          {
            id: 'default',
            label: 'Main Number',
            phone:
              session?.linkedNumber ||
              session?.lastLinkedNumber ||
              threadPhoneByAccount.get('default') ||
              brand.whatsapp?.linkedScannerPhone ||
              brand.whatsapp?.displayPhone,
            state: mode === 'cloud_api' ? (brand.whatsapp?.configured ? 'open' : 'idle') : session?.state || brand.whatsapp?.scannerState || 'idle',
            mode,
            configured: brand.whatsapp?.configured,
            lastError: session?.lastError ?? null,
          },
        ];

  const targetAccountId = accountFilter === 'all' ? 'default' : accountFilter;
  const targetAccount = accountOptions.find((a) => a.id === targetAccountId) ?? accountOptions[0];
  const targetConn = getConnectionBadge(targetAccount?.state, targetAccount?.mode ?? mode, targetAccount?.configured ?? brand.whatsapp?.configured);
  const connectedAccountCount = accountOptions.filter((a) =>
    getConnectionBadge(a.state, a.mode ?? mode, a.configured ?? brand.whatsapp?.configured).isConnected,
  ).length;
  const disconnectedAccountCount = accountOptions.length - connectedAccountCount;

  function openChatByPhoneOrId(phoneOrId: string, preferredAccId?: string) {
    const cleanPhone = String(phoneOrId || '').replace(/\D/g, '');
    const hit =
      accountScopedThreads.find(
        (t) =>
          t.id === phoneOrId ||
          (cleanPhone &&
            t.phone.replace(/\D/g, '') === cleanPhone &&
            (!preferredAccId || (t.accountId || 'default') === preferredAccId)),
      ) ?? threads.find((t) => t.id === phoneOrId || (cleanPhone && t.phone.replace(/\D/g, '') === cleanPhone));
    if (hit) {
      setSelectedChatId(hit.id);
      setTimeout(() => chatViewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
    } else {
      showToast({ message: `Chat history for ${phoneOrId} opens as soon as synced.` });
    }
  }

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

  function syncAccountStateFromSession(accId: string, st: WhatsAppSessionState) {
    setAccounts((prev) => {
      const idx = prev.findIndex((a) => a.id === accId);
      const patch: Partial<WhatsAppAccountSummary> = {
        state: st.state,
        linkedNumber: st.linkedNumber ?? null,
        ...(st.lastLinkedNumber !== undefined ? { lastLinkedNumber: st.lastLinkedNumber } : {}),
        qrDataUrl: st.qrDataUrl ?? null,
        pairingCode: st.pairingCode ?? null,
        lastError: st.lastError ?? null,
        updatedAt: st.updatedAt || new Date().toISOString(),
      };
      if (idx >= 0) {
        return prev.map((a, i) => (i === idx ? { ...a, ...patch } : a));
      }
      return [
        ...prev,
        {
          id: accId,
          brandId: brand?.id || '',
          label: st.accountLabel || (accId === 'default' ? 'Main Number' : accId),
          mode: 'scanner_readonly',
          configured: true,
          updatedAt: st.updatedAt || new Date().toISOString(),
          ...patch,
        },
      ];
    });
  }

  async function logoutQrInCloud() {
    if (!brand) return;
    if (!window.confirm(`Unlink WhatsApp Cloud Scanner (${targetAccount?.label || targetAccountId}) for ${brand.name}? Stored chats stay saved.`)) {
      return;
    }
    setScanning(true);
    try {
      const st = await logoutWhatsAppScanner(brand.id, targetAccountId);
      if (targetAccountId === 'default') setSession(st);
      syncAccountStateFromSession(targetAccountId, st);
      setScannerQr(null);
      setScannerInfo('WhatsApp device unlinked cleanly. Click Link QR in Cloud whenever you want to link again.');
    } catch (err) {
      setScannerInfo(err instanceof Error ? err.message : 'Failed to unlink WhatsApp scanner.');
    } finally {
      setScanning(false);
    }
  }

  async function linkQrInCloud(usePairingPhone = false) {
    if (!brand) return;
    setScanning(true);
    setScannerInfo('');
    const pairingPhone = usePairingPhone && pairingPhoneInput.trim() ? pairingPhoneInput.trim() : undefined;
    const label = mobileLabelInput.trim() || undefined;
    try {
      const st = await startWhatsAppCloudScanner(brand.id, {
        accountId: targetAccountId,
        ...(label ? { label } : {}),
        ...(pairingPhone ? { pairingPhone } : {}),
      });
      if (targetAccountId === 'default') setSession(st);
      syncAccountStateFromSession(targetAccountId, st);
      setScannerQr(st.qrDataUrl || null);
      if (st.state === 'open') {
        setScannerInfo(`Cloud QR Scanner linked as ${st.linkedNumber || 'your WhatsApp number'}. Syncing chats into brands/${brand.id}/waChats.`);
      } else if (st.pairingCode) {
        setScannerInfo(`8-digit Pairing Code ready: ${st.pairingCode}. In WhatsApp → Linked devices → Link a device → Link with phone number instead.`);
      } else if (st.qrDataUrl) {
        setScannerInfo('Fresh QR ready — scan with WhatsApp → Linked devices → Link a device (max 4 linked devices on phone).');
      } else {
        let latest = st;
        for (let i = 0; i < 6; i += 1) {
          await new Promise((r) => setTimeout(r, 1500));
          latest = await getWhatsAppScannerStatus(brand.id, targetAccountId).catch(() => latest);
          if (targetAccountId === 'default') setSession(latest);
          syncAccountStateFromSession(targetAccountId, latest);
          setScannerQr(latest.qrDataUrl || null);
          if (latest.qrDataUrl || latest.pairingCode || latest.state === 'open' || latest.state === 'disconnected' || latest.state === 'logged_out') {
            break;
          }
        }
        if (latest.state === 'open') {
          setScannerInfo(`Cloud QR Scanner linked as ${latest.linkedNumber || 'your WhatsApp number'}.`);
        } else if (latest.pairingCode) {
          setScannerInfo(`8-digit Pairing Code ready: ${latest.pairingCode}.`);
        } else if (latest.qrDataUrl) {
          setScannerInfo('Fresh QR ready — scan with WhatsApp → Linked devices → Link a device.');
        } else {
          setScannerInfo(`Cloud scanner state: ${latest.state}${latest.lastError ? ` — ${latest.lastError}` : ''}`);
        }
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
      const saved = await syncWhatsAppScannerReport(brand.id, {
        sinceDays: 30,
        syncEnquiries,
        accountId: accountFilter,
        force: true,
        messagesPerChat: messagesPerChatOpt,
        maxChatsPerSync: brand.whatsapp?.maxChatsPerSync ?? 250,
        includeMedia: includeMediaOpt,
      });
      if (accountFilter === 'all') setReport(saved.report);
      if (isFirebaseConfigured) {
        const refreshed = await fetchWhatsAppBrandData(brand.id, { force: true }).catch(() => null);
        if (refreshed) {
          setThreads(refreshed.threads);
          setOutbox(refreshed.outbox);
          setReport(refreshed.report ?? saved.report);
          setSession(refreshed.session);
          setAccounts(refreshed.accounts);
          setLastFetchedAt(refreshed.fetchedAt);
        }
        setRefreshSeq((n) => n + 1);
      }
      if (saved.scannerLinked === false && mode === 'scanner_readonly') {
        setScannerInfo(
          `Report updated from ${saved.report.totals.scannedChats} stored DB chats, but no WhatsApp device is linked yet — click Link QR in Cloud (or 8-digit code) first to pull new live messages.`,
        );
      } else {
        setScannerInfo(
          `Built report from ${saved.report.totals.scannedChats} ${brand.name} chats (${saved.report.totals.pendingCount} unanswered, ${saved.report.totals.followUpDueCount ?? 0} follow-ups due).`,
        );
      }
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

  const activeQr =
    (accountFilter !== 'all'
      ? accounts.find((a) => a.id === accountFilter)?.qrDataUrl
      : accounts.find((a) => a.qrDataUrl)?.qrDataUrl) ||
    scannerQr ||
    session?.qrDataUrl ||
    null;

  function renderWhatsAppSplitViewer(allowLiveSend: boolean) {
    return (
      <div ref={chatViewerRef} className="grid gap-4 lg:grid-cols-12 rounded-3xl border border-stone-200 bg-white p-4">
        {/* Left: WhatsApp Chat List */}
        <div className="lg:col-span-5 flex flex-col gap-3 border-b lg:border-b-0 lg:border-r border-stone-200 pb-4 lg:pb-0 lg:pr-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900">
              WhatsApp Chats ({visibleThreads.length})
            </h3>
            <span className="text-[11px] font-semibold text-slate-500">Click any contact to open</span>
          </div>
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search contact name, phone number, or text…"
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setThreadFilter('all')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                threadFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-stone-100 text-slate-700 hover:bg-stone-200'
              }`}
            >
              All ({accountScopedThreads.length})
            </button>
            {(
              ['inquiry', 'follow_up_1', 'follow_up_2', 'follow_up_3', 'student', 'marketing', 'personal', 'other'] as const
            ).map((key) => {
              const title = getBrandSimpleLabelTitle(key, brand.whatsapp);
              const style = LOCAL_LABEL_STYLES[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setThreadFilter(key)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                    threadFilter === key ? style.active : 'bg-stone-100 text-slate-700 hover:bg-stone-200'
                  }`}
                >
                  {title} ({labelCounts[key]})
                </button>
              );
            })}
            <button
              type="button"
              onClick={exportFilteredCsv}
              className="ml-auto inline-flex items-center gap-1 rounded-full border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-stone-50"
              title="Download CSV for Google Contacts / Excel"
            >
              <Download className="h-3 w-3" /> CSV
            </button>
          </div>

          {visibleThreads.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No chats synced for this filter yet.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
              {visibleThreads.map((t) => {
                const active = selectedThread?.id === t.id;
                const { primary, secondary } = formatNameAndPhone(t.customerName, t.phone);
                const sl = resolveSimpleWhatsAppLabel(t, brand.whatsapp?.businessMarkers);
                const isPersonalRow = sl === 'personal';
                const labelTitle = getBrandSimpleLabelTitle(sl, brand.whatsapp);
                const style = LOCAL_LABEL_STYLES[sl];
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedChatId(t.id)}
                    className={`w-full rounded-2xl border p-3 text-left transition ${
                      active ? 'border-[#075e54] bg-[#075e54] text-white' : 'border-stone-200 bg-stone-50/70 hover:bg-stone-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-xs font-extrabold">{primary}</p>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${
                              active ? 'bg-white/20 text-white' : style.badge
                            }`}
                          >
                            {labelTitle}
                          </span>
                        </div>
                        {secondary && (
                          <p className={`text-[11px] font-semibold ${active ? 'text-emerald-100' : 'text-slate-600'}`}>
                            {secondary}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        {!isPersonalRow && (
                          <p className={`text-[10px] font-semibold ${active ? 'text-emerald-100' : 'text-slate-500'}`}>
                            {formatIstDateTime(t.lastMessageAt)}
                          </p>
                        )}
                        {(t.accountPhone || t.accountLabel) && (
                          <span
                            className={`mt-0.5 inline-block rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                              active ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-900'
                            }`}
                          >
                            {t.accountLabel || 'Mobile'}
                            {t.accountPhone ? ` · ${t.accountPhone}` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <p className={`truncate text-xs ${active ? 'text-white/90' : 'text-slate-600'}`}>
                        {isPersonalRow ? 'Personal contact · verify name & number (no messages fetched)' : t.lastText}
                      </p>
                      {!isPersonalRow && (
                        <div className="flex items-center gap-1 shrink-0">
                          {t.draftsWaiting > 0 && (
                            <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                              {t.draftsWaiting} draft
                            </span>
                          )}
                          {t.lastMessageBy === 'customer' && (
                            <span className="h-2 w-2 rounded-full bg-emerald-400" title="Customer waiting" />
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Authentic WhatsApp-Style Chat Thread */}
        <div className="lg:col-span-7 flex flex-col justify-between min-h-[540px] overflow-hidden rounded-2xl border border-stone-200">
          {!selectedThread ? (
            <div className="p-8 my-auto">
              <EmptyStateCard
                icon={<MessageCircle className="h-5 w-5 text-slate-600" />}
                title="Select a chat or phone number"
                description="Click any contact row to view full WhatsApp-style messages with exact date & time and follow-up controls."
              />
            </div>
          ) : (
            <>
              {/* WhatsApp Green Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#075e54] px-4 py-3 text-white">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-extrabold text-sm truncate">
                      {formatNameAndPhone(selectedThread.customerName, selectedThread.phone).primary}
                    </h3>
                    <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold">
                      {selectedThread.phone}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-100">
                    {selectedIsPersonalHidden
                      ? `Personal contact · No messages or timing fetched${
                          selectedThread.accountPhone || selectedThread.accountLabel
                            ? ` · Account: ${selectedThread.accountLabel || ''} ${selectedThread.accountPhone || ''}`
                            : ''
                        }`
                      : `Last active: ${formatIstDateTime(selectedThread.lastMessageAt)}${
                          selectedThread.accountPhone || selectedThread.accountLabel
                            ? ` · Account: ${selectedThread.accountLabel || ''} ${selectedThread.accountPhone || ''}`
                            : ''
                        }`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canReply && (!selectedIsPersonalHidden || canUnlockPersonal) ? (() => {
                    const simpleLabel = resolveSimpleWhatsAppLabel(selectedThread, brand.whatsapp?.businessMarkers);
                    return (
                      <select
                        aria-label={`Category label for ${selectedThread.customerName}`}
                        value={simpleLabel}
                        onChange={(e) => {
                          const nextLbl = e.target.value as WhatsAppSimpleLabel;
                          const stepForLbl =
                            nextLbl === 'follow_up_1' ? 2 : nextLbl === 'follow_up_2' ? 3 : nextLbl === 'follow_up_3' ? 4 : 1;
                          void patchThreadAndSync(selectedThread.id, {
                            label: nextLbl,
                            manualCategory: true,
                            followUpStep: stepForLbl as WhatsAppFollowUpStep,
                            stage: nextLbl === 'student' ? 'student_active' : `followup_${stepForLbl}`,
                            ...(nextLbl === 'student' ? { customerType: 'student', isSavedEnq: false } : {}),
                          });
                        }}
                        className="rounded-lg bg-white/95 px-2.5 py-1 text-xs font-extrabold text-slate-900"
                      >
                        <option value="inquiry">{getBrandSimpleLabelTitle('inquiry', brand.whatsapp)}</option>
                        <option value="follow_up_1">{getBrandSimpleLabelTitle('follow_up_1', brand.whatsapp)}</option>
                        <option value="follow_up_2">{getBrandSimpleLabelTitle('follow_up_2', brand.whatsapp)}</option>
                        <option value="follow_up_3">{getBrandSimpleLabelTitle('follow_up_3', brand.whatsapp)}</option>
                        <option value="student">{getBrandSimpleLabelTitle('student', brand.whatsapp)}</option>
                        <option value="marketing">{getBrandSimpleLabelTitle('marketing', brand.whatsapp)}</option>
                        <option value="personal">{getBrandSimpleLabelTitle('personal', brand.whatsapp)} (Hide Chats)</option>
                        <option value="other">{getBrandSimpleLabelTitle('other', brand.whatsapp)}</option>
                      </select>
                    );
                  })() : selectedIsPersonalHidden ? (
                    <span className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-extrabold text-rose-100">
                      Locked (Personal · Admin only)
                    </span>
                  ) : null}
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => void clearWhatsAppData(brand.id, selectedThread.id)}
                      className="rounded-lg bg-rose-600/90 px-2.5 py-1 text-xs font-bold text-white hover:bg-rose-700"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>

              {/* WhatsApp Warm Chat Canvas */}
              <div className="flex-1 space-y-2.5 bg-[#efeae2] p-4 max-h-[380px] overflow-y-auto">
                {selectedIsPersonalHidden ? (
                  <div className="mx-auto my-8 max-w-md rounded-2xl border border-stone-200 bg-white/95 p-5 text-center text-xs text-slate-700 shadow-xs space-y-3">
                    <ShieldCheck className="mx-auto h-6 w-6 text-rose-600" />
                    <div>
                      <p className="font-extrabold text-sm text-slate-900">
                        {formatNameAndPhone(selectedThread.customerName, selectedThread.phone).primary}
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-bold text-slate-600">{selectedThread.phone}</p>
                    </div>
                    <p className="text-slate-600">
                      Marked as <strong>Personal</strong>. No messages, timing, or media are fetched or stored for this number.
                    </p>
                    {canUnlockPersonal ? (
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            void patchThreadAndSync(selectedThread.id, {
                              label: 'other',
                              manualCategory: true,
                              followUpStep: 1,
                              stage: 'followup_1',
                              isSavedEnq: false,
                            })
                          }
                          className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                        >
                          Not Personal → Move to {getBrandSimpleLabelTitle('other', brand.whatsapp)}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void patchThreadAndSync(selectedThread.id, {
                              label: 'inquiry',
                              manualCategory: true,
                              followUpStep: 1,
                              stage: 'followup_1',
                            })
                          }
                          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-stone-50"
                        >
                          Move to {getBrandSimpleLabelTitle('inquiry', brand.whatsapp)}
                        </button>
                      </div>
                    ) : (
                      <p className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800">
                        Only the Brand Admin can change a Personal contact to {getBrandSimpleLabelTitle('other', brand.whatsapp)} — staff cannot unlock personal chats.
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      If this is a business/other contact, changing to <strong>Others</strong> keeps that label permanently and fetches messages on the next sync.
                    </p>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="mx-auto max-w-md rounded-xl bg-white/95 px-4 py-3 text-center text-xs text-slate-700 shadow-xs">
                    <p className="font-bold text-slate-900">Latest Preview ({formatIstDateTime(selectedThread.lastMessageAt)})</p>
                    <p className="mt-1">{selectedThread.lastText}</p>
                  </div>
                ) : (
                  messages.map((m) => {
                    const isCust = m.by === 'customer';
                    return (
                      <div key={m.id} className={`flex ${isCust ? 'justify-start' : 'justify-end'}`}>
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-xs shadow-xs ${
                            isCust
                              ? 'rounded-tl-none bg-white text-slate-900'
                              : m.by === 'ai'
                                ? 'rounded-tr-none bg-[#d9fdd3] text-slate-900 border border-teal-300'
                                : 'rounded-tr-none bg-[#d9fdd3] text-slate-900'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-bold text-slate-500">
                            <span>
                              {isCust
                                ? `${selectedThread.customerName} (${selectedThread.phone})`
                                : m.by === 'ai'
                                  ? 'AI Chatbot'
                                  : 'Staff'}
                            </span>
                            {(m.accountLabel || m.accountPhone || selectedThread.accountLabel || selectedThread.accountPhone) && (
                              <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9px] font-extrabold text-sky-900">
                                Mobile: {m.accountLabel || selectedThread.accountLabel || 'Main Number'}
                                {(m.accountPhone || selectedThread.accountPhone)
                                  ? ` (${m.accountPhone || selectedThread.accountPhone})`
                                  : ''}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-[13px]">{m.text}</p>
                          {m.mediaUrl && m.mediaType === 'image' && (
                            <a href={m.mediaUrl} target="_blank" rel="noreferrer" className="mt-2 block">
                              <img
                                src={m.mediaUrl}
                                alt={m.mediaFileName || 'WhatsApp photo'}
                                className="max-h-56 rounded-xl border border-stone-200 object-cover"
                              />
                            </a>
                          )}
                          {m.mediaUrl && m.mediaType === 'video' && (
                            <video
                              src={m.mediaUrl}
                              controls
                              preload="metadata"
                              className="mt-2 max-h-56 w-full rounded-xl border border-stone-200"
                            />
                          )}
                          {m.mediaUrl && m.mediaType === 'audio' && (
                            <audio src={m.mediaUrl} controls preload="metadata" className="mt-2 w-full max-w-[260px]" />
                          )}
                          {m.mediaUrl && m.mediaType === 'document' && (
                            <a
                              href={m.mediaUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-[11px] font-bold text-teal-800 hover:underline"
                            >
                              Download {m.mediaFileName || 'Attachment'}
                            </a>
                          )}
                          <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                            <span>{formatIstDateTime(m.ts)}</span>
                            {!isCust && <CheckCheck className="h-3.5 w-3.5 text-sky-600" />}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Pending AI Drafts */}
              {activeDrafts.length > 0 && (
                <div className="space-y-2 border-t border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs font-extrabold text-amber-950">Pending Chatbot Drafts (needs staff approval)</p>
                  {activeDrafts.map((d) => {
                    const val = draftEdits[d.id] ?? d.text;
                    return (
                      <div key={d.id} className="space-y-2 rounded-xl bg-white p-2.5 border border-amber-200">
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

              {/* Footer: Simple Template Copy (Brochure/Inquiry, Follow-up 1/2/3) — hidden for Personal */}
              {!selectedIsPersonalHidden && (() => {
                const sl = resolveSimpleWhatsAppLabel(selectedThread, brand.whatsapp?.businessMarkers);
                const stepSuggestion = suggestedFollowUpMessageForThread(
                  brand.name,
                  brand.website,
                  brand.whatsapp,
                  selectedThread,
                );
                const tplTitle =
                  sl === 'follow_up_3'
                    ? 'Follow-up 3 (Settings Template)'
                    : sl === 'follow_up_2'
                      ? 'Follow-up 2 (Settings Template)'
                      : sl === 'follow_up_1'
                        ? 'Follow-up 1 (Settings Template)'
                        : 'Inquiry · Address & Brochure';
                return (
                  <div className="border-t border-stone-200 bg-[#f0f2f5] p-3 space-y-2.5">
                    <div className="rounded-xl border border-teal-200 bg-white p-2.5 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-[#075e54]">{tplTitle}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(selectedThread.phone);
                              showToast({ message: `Copied ${selectedThread.phone}` });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-stone-50"
                          >
                            <Copy className="h-3 w-3" /> Copy Number
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(stepSuggestion.text);
                              showToast({ message: `Copied ${tplTitle}` });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#075e54] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-900"
                          >
                            <Copy className="h-3 w-3" /> Copy Template
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-700 leading-relaxed">{stepSuggestion.text}</p>
                    </div>

                    {allowLiveSend && canReply ? (
                      <form onSubmit={handleSendCloudReply} className="flex gap-2">
                        <input
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Type or insert step follow-up to send via WhatsApp Cloud API…"
                          className="flex-1 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setReplyText(stepSuggestion.text)}
                          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-stone-50"
                        >
                          Use Step {stepSuggestion.step}
                        </button>
                        <button
                          type="submit"
                          disabled={busyAction || !replyText.trim()}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#075e54] px-4 py-2 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-50"
                        >
                          <Send className="h-4 w-4" /> Send
                        </button>
                      </form>
                    ) : (
                      <p className="text-[11px] text-slate-600">
                        QR Scanner is read-only — copy the number / message above and send directly from WhatsApp on your linked phone.
                      </p>
                    )}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </div>
    );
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
                : 'Read-only multi-number chat scanner isolated per brand — click any contact to read WhatsApp chats & copy follow-ups.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode !== 'none' && (
            <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs text-slate-600">
              <span>
                5-min auto-refresh · {lastFetchedAt ? `Fetched ${formatIstDateTime(new Date(lastFetchedAt).toISOString())}` : 'Ready'}
              </span>
              <button
                type="button"
                disabled={scanning}
                onClick={() => void refreshStoredReportNow()}
                className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1 font-bold text-slate-800 hover:bg-stone-200 disabled:opacity-50"
                title="Fetch latest DB report & chats now (otherwise refreshes every 5 minutes)"
              >
                <RefreshCw className={`h-3 w-3 ${scanning ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          )}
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
              Link one or more existing WhatsApp Business numbers over QR, keep personal contacts filtered, and build{' '}
              <strong>Work Done</strong> and <strong>Pending Work</strong> reports.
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

      {/* Per-Number Filter Bar & Live Connection Status */}
      {mode !== 'none' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-bold text-slate-700 mr-1">
              <Phone className="h-3.5 w-3.5 text-teal-700" /> WhatsApp Numbers:
            </span>
            <button
              type="button"
              onClick={() => setAccountFilter('all')}
              className={`rounded-full px-3 py-1 font-bold ${
                accountFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-stone-100 text-slate-700 hover:bg-stone-200'
              }`}
            >
              All Numbers ({threads.length})
            </button>
            {accountOptions.map((acc) => {
              const count = threads.filter((t) => (t.accountId || 'default') === acc.id).length;
              const badge = getConnectionBadge(acc.state, acc.mode ?? mode, acc.configured ?? brand.whatsapp?.configured);
              const selected = accountFilter === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setAccountFilter(acc.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-bold transition ${
                    selected
                      ? 'border-teal-800 bg-teal-800 text-white'
                      : 'border-stone-200 bg-stone-50 text-slate-800 hover:bg-stone-100'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${badge.dot}`} />
                  <span>
                    {acc.label}
                    {acc.phone ? ` (${acc.phone})` : ''}
                  </span>
                  <span
                    className={`rounded-full border px-1.5 py-0.5 text-[10px] font-extrabold ${
                      selected ? badge.chipActive : badge.chip
                    }`}
                  >
                    {badge.label}
                  </span>
                  <span className={selected ? 'text-white/80' : 'text-slate-500'}>· {count}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600">
              <span className="inline-flex items-center gap-1 text-emerald-800">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {connectedAccountCount} Connected
              </span>
              <span className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1 text-rose-800">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                {disconnectedAccountCount} Disconnected
              </span>
            </span>
            {canManage && (
              <button
                type="button"
                onClick={openSettings}
                className="text-xs font-bold text-teal-800 hover:underline"
              >
                + Add / Manage Numbers
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mode 1: QR Scanner (Read-Only Report + WhatsApp Chat View) */}
      {mode === 'scanner_readonly' && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-extrabold text-slate-900">
                    Cloud QR Scanner &amp; Follow-Up Report ({brand.name})
                  </h2>
                  {targetAccount && (
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${targetConn.chip}`}>
                      <span className={`h-2 w-2 rounded-full ${targetConn.dot}`} />
                      {targetAccount.label}
                      {targetAccount.phone ? ` (${targetAccount.phone})` : ''} · {targetConn.label}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Isolated per brand in <code>brands/{brand.id}/waChats</code>. Reads chats only — never auto-sends WhatsApp messages.
                  {targetAccount?.lastError ? ` Status note: ${targetAccount.lastError}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1 text-xs font-bold text-slate-700">
                  <span>Msgs/chat:</span>
                  <select
                    aria-label="Messages per chat"
                    value={messagesPerChatOpt}
                    onChange={(e) => setMessagesPerChatOpt(Number(e.target.value) as 1 | 5 | 10 | 20)}
                    className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-bold"
                  >
                    <option value={1}>1</option>
                    <option value={5}>5</option>
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                  </select>
                </label>
                <label className="flex items-center gap-1 text-xs font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeMediaOpt}
                    onChange={(e) => setIncludeMediaOpt(e.target.checked)}
                  />
                  Save Photo/Video/Voice
                </label>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 mr-1">
                  <input type="checkbox" checked={syncEnquiries} onChange={(e) => setSyncEnquiries(e.target.checked)} />
                  Save leads
                </label>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => void linkQrInCloud()}
                    disabled={scanning}
                    className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
                      targetConn.isConnected ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-sky-800 hover:bg-sky-900'
                    }`}
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    {targetConn.isConnected ? `Connected (${targetAccount?.label || 'QR'})` : `Link QR (${targetAccount?.label || 'Cloud'})`}
                  </button>
                )}
                {canManage && (targetConn.isConnected || hasLinkedScanner) && (
                  <button
                    type="button"
                    onClick={() => void logoutQrInCloud()}
                    disabled={scanning}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                    title="Unlink / Logout WhatsApp session"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Logout WhatsApp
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
                {displayedReport && canManage && (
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
            {(activeQr || session?.pairingCode || !targetConn.isConnected) && (
              <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/40 p-4">
                {(activeQr || session?.pairingCode) && (
                  <div className="flex flex-wrap items-center gap-4">
                    {activeQr && (
                      <img src={activeQr} alt="WhatsApp Web QR" className="h-36 w-36 rounded-xl border border-stone-200 bg-white" />
                    )}
                    <div className="text-xs text-slate-700 space-y-1.5 flex-1 min-w-[220px]">
                      {session?.pairingCode && (
                        <div className="rounded-xl border border-teal-300 bg-white px-3.5 py-2">
                          <p className="text-[11px] font-bold text-teal-800">8-Digit Pairing Code:</p>
                          <p className="font-mono text-lg font-black tracking-widest text-slate-950">{session.pairingCode}</p>
                        </div>
                      )}
                      <p className="font-extrabold text-slate-900">Link your WhatsApp mobile app</p>
                      <p>Open WhatsApp → Linked devices → Link a device → scan QR or choose &ldquo;Link with phone number instead&rdquo;.</p>
                      <p className="text-[11px] text-slate-500">
                        Tip: If WhatsApp says &ldquo;Can&apos;t link new devices right now&rdquo;, remove an unused linked device (max 4), wait 2–3 min, or use the 8-digit phone code below.
                      </p>
                    </div>
                  </div>
                )}
                {canManage && !targetConn.isConnected && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-sky-200/70">
                    <input
                      value={mobileLabelInput}
                      onChange={(e) => setMobileLabelInput(e.target.value)}
                      placeholder="Mobile Name (e.g. Vesu Mobile, Citylight)"
                      className="w-52 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold"
                    />
                    <input
                      value={pairingPhoneInput}
                      onChange={(e) => setPairingPhoneInput(e.target.value)}
                      placeholder="Optional phone with country code (e.g. 919825771678) for 8-digit code"
                      className="flex-1 min-w-[200px] rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={scanning || !pairingPhoneInput.trim()}
                      onClick={() => void linkQrInCloud(true)}
                      className="rounded-xl bg-teal-800 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-teal-900 disabled:opacity-50"
                    >
                      Get 8-Digit Phone Code
                    </button>
                  </div>
                )}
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

          {accountScopedThreads.length > 0 && renderWhatsAppSplitViewer(false)}

          {!displayedReport ? (
            <EmptyStateCard
              icon={<ClipboardList className="h-5 w-5 text-slate-600" />}
              title="No scanner report yet"
              description="Click Sync Chats & Refresh Report (or paste chats JSON) to build your Work Done and Pending Work summary."
            />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  ['Scanned Chats', displayedReport.totals.scannedChats],
                  ['Personal Filtered', displayedReport.totals.filteredPersonal],
                  ['Enquiries', displayedReport.totals.enquiryCount],
                  ['Work Done', displayedReport.totals.workDoneCount],
                  ['Pending Replies', displayedReport.totals.pendingCount],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-2xl border border-stone-200 bg-white p-4">
                    <p className="text-xs font-semibold text-slate-500">{label}</p>
                    <p className="mt-1 text-2xl font-extrabold text-slate-900">{val}</p>
                  </div>
                ))}
              </div>

              {/* Advanced Pre-Aggregated Analytics (DB-cached funnel, SLA speed, course demand, ads & multi-number breakdown) */}
              {displayedReport.funnel && (
                <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-900">
                      <BarChart3 className="h-5 w-5 text-teal-700" />
                      <h3 className="font-extrabold">Advanced Admissions Funnel &amp; Response Analytics (Stored in DB)</h3>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      Reply Rate: {displayedReport.funnel.repliedRatePct}% · Avg First Response:{' '}
                      {displayedReport.sla?.avgFirstResponseMinutes ?? '—'} min · &le;1h SLA:{' '}
                      {displayedReport.sla?.sameHourReplyPct ?? 0}%
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8 text-xs">
                    {(
                      ['inquiry', 'follow_up_1', 'follow_up_2', 'follow_up_3', 'student', 'marketing', 'personal', 'other'] as const
                    ).map((key) => {
                      const title = getBrandSimpleLabelTitle(key, brand.whatsapp);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setThreadFilter(key)}
                          className="rounded-2xl border border-stone-200 bg-stone-50 p-3 text-left hover:bg-stone-100"
                        >
                          <p className="font-semibold text-slate-700">{title}</p>
                          <p className="mt-0.5 text-xl font-black text-slate-900">{labelCounts[key]}</p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid gap-4 md:grid-cols-3 text-xs">
                    <div className="rounded-2xl border border-stone-200 bg-stone-50/50 p-3.5 space-y-1.5">
                      <p className="font-extrabold text-slate-900">Top Course / Topic Demand</p>
                      {(displayedReport.breakdowns?.byTopic?.length ?? 0) === 0 ? (
                        <p className="text-slate-500">Sync chats to auto-detect Python, AI, Data, Tally topics.</p>
                      ) : (
                        <ul className="space-y-1">
                          {displayedReport.breakdowns!.byTopic.slice(0, 5).map((tp) => (
                            <li key={tp.topic} className="flex justify-between">
                              <span className="font-semibold text-slate-800">{tp.topic}</span>
                              <span className="text-slate-600">{tp.count} ({tp.unanswered} open)</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-2xl border border-stone-200 bg-stone-50/50 p-3.5 space-y-1.5">
                      <p className="font-extrabold text-slate-900">Waiting SLA Buckets</p>
                      <ul className="space-y-1 text-slate-700">
                        <li className="flex justify-between"><span className="text-rose-700 font-bold">&gt;24h Urgent</span><span>{displayedReport.funnel.urgent24hCount}</span></li>
                        <li className="flex justify-between"><span className="text-amber-800 font-bold">2–24h Waiting</span><span>{displayedReport.funnel.waiting2to24hCount}</span></li>
                        <li className="flex justify-between"><span className="text-emerald-800 font-bold">&lt;2h Fresh</span><span>{displayedReport.funnel.freshUnder2hCount}</span></li>
                      </ul>
                    </div>
                    <div className="rounded-2xl border border-stone-200 bg-stone-50/50 p-3.5 space-y-1.5">
                      <p className="font-extrabold text-slate-900">Per-Number &amp; Ad Leads</p>
                      <ul className="space-y-1 text-slate-700">
                        {(displayedReport.breakdowns?.byAccount ?? []).slice(0, 4).map((a) => (
                          <li key={a.accountId} className="flex justify-between">
                            <span className="font-semibold">{a.label}</span>
                            <span>{a.total} ({a.unsaved} unsaved)</span>
                          </li>
                        ))}
                        {(displayedReport.breakdowns?.byAd ?? []).slice(0, 2).map((ad) => (
                          <li key={ad.adTitle} className="flex justify-between text-[11px] text-teal-800">
                            <span className="truncate">Ad: {ad.adTitle}</span>
                            <span>{ad.count}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid gap-5 lg:grid-cols-2">
                {/* Work Done (compact summary — click button to view contact details) */}
                <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-800">
                      <CheckCircle2 className="h-5 w-5" />
                      <h3 className="font-extrabold">Work Done ({displayedReport.workDone.length})</h3>
                    </div>
                    {displayedReport.workDone.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowWorkDoneList((v) => !v)}
                        className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                      >
                        {showWorkDoneList ? 'Hide Contacts' : `Show Contacts (${displayedReport.workDone.length})`}
                      </button>
                    )}
                  </div>
                  {displayedReport.workDone.length === 0 ? (
                    <p className="text-xs text-slate-500">No replied/completed threads in this scan.</p>
                  ) : !showWorkDoneList ? (
                    <p className="text-xs text-slate-600">
                      {displayedReport.workDone.length} replied contacts recorded. Click{' '}
                      <strong>Show Contacts ({displayedReport.workDone.length})</strong> above to view details.
                    </p>
                  ) : (
                    <ul className="space-y-2 max-h-96 overflow-y-auto pr-1">
                      {displayedReport.workDone.map((w, i) => {
                        const { primary, secondary } = formatNameAndPhone(w.name, w.phone);
                        const wDigits = String(w.phone || '').replace(/\D/g, '');
                        const wThread = accountScopedThreads.find(
                          (t) =>
                            t.phone.replace(/\D/g, '') === wDigits &&
                            (!w.accountId || (t.accountId || 'default') === w.accountId),
                        );
                        const hideMsg = isPersonalContactNameHidden(
                          wThread || { customerName: w.name },
                          brand.whatsapp?.businessMarkers,
                        );
                        return (
                          <li key={`${w.phone}-${i}`}>
                            <button
                              type="button"
                              onClick={() => openChatByPhoneOrId(w.phone, w.accountId)}
                              className="w-full rounded-2xl border border-emerald-100 bg-emerald-50/40 p-3 text-left text-xs hover:bg-emerald-50"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-900">
                                <span>{secondary ? `${primary} (${secondary})` : primary}</span>
                                <span className="text-[11px] font-semibold text-slate-500">{formatIstDateTime(w.lastMessageAt)}</span>
                              </div>
                              {!hideMsg && <p className="mt-1 text-slate-700">{w.summary}</p>}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {/* Pending Work (compact summary — click button to view contact details) */}
                <div className="rounded-3xl border border-stone-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-amber-800">
                      <Clock className="h-5 w-5" />
                      <h3 className="font-extrabold">Pending Work ({displayedReport.pendingWork.length})</h3>
                    </div>
                    {displayedReport.pendingWork.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowPendingWorkList((v) => !v)}
                        className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                      >
                        {showPendingWorkList ? 'Hide Contacts' : `Show Contacts (${displayedReport.pendingWork.length})`}
                      </button>
                    )}
                  </div>
                  {displayedReport.pendingWork.length === 0 ? (
                    <p className="text-xs text-slate-500">All scanned customer chats have already been answered.</p>
                  ) : !showPendingWorkList ? (
                    <p className="text-xs text-slate-600">
                      {displayedReport.pendingWork.length} contacts awaiting reply. Click{' '}
                      <strong>Show Contacts ({displayedReport.pendingWork.length})</strong> above to view details.
                    </p>
                  ) : (
                    <ul className="space-y-2 max-h-96 overflow-y-auto pr-1">
                      {displayedReport.pendingWork.map((p, i) => {
                        const { primary, secondary } = formatNameAndPhone(p.name, p.phone);
                        const pDigits = String(p.phone || '').replace(/\D/g, '');
                        const pThread = accountScopedThreads.find(
                          (t) =>
                            t.phone.replace(/\D/g, '') === pDigits &&
                            (!p.accountId || (t.accountId || 'default') === p.accountId),
                        );
                        const hideMsg = isPersonalContactNameHidden(
                          pThread || { customerName: p.name },
                          brand.whatsapp?.businessMarkers,
                        );
                        return (
                          <li key={`${p.phone}-${i}`}>
                            <button
                              type="button"
                              onClick={() => openChatByPhoneOrId(p.phone, p.accountId)}
                              className="w-full rounded-2xl border border-amber-200 bg-amber-50/40 p-3 text-left text-xs hover:bg-amber-50"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-900">
                                <span>{secondary ? `${primary} (${secondary})` : primary}</span>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-semibold text-slate-500">{formatIstDateTime(p.waitingSince)}</span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${
                                      p.priority === 'high' ? 'bg-rose-100 text-rose-800' : 'bg-stone-200 text-slate-700'
                                    }`}
                                  >
                                    {p.priority} · {p.label}
                                  </span>
                                </div>
                              </div>
                              {!hideMsg && <p className="mt-1 text-slate-700">&ldquo;{p.customerMessage}&rdquo;</p>}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Official WhatsApp Cloud API Inbox & Chatbot */}
      {mode === 'cloud_api' && renderWhatsAppSplitViewer(true)}
    </div>
  );
}
