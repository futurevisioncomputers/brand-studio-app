import { useEffect, useState } from 'react';
import {
  defaultFollowUpTemplatesForBrand,
  deriveWhatsAppClassificationFromFactSheet,
  type BrandProfile,
  type WhatsAppAccountSummary,
  type WhatsAppChatbotMode,
  type WhatsAppMode,
  type WhatsAppSessionState,
} from '@brand-studio/shared';
import { Check, Cloud, Copy, MessageCircle, Plus, QrCode, ShieldCheck, Sparkles, Terminal, Trash2, Unlink } from 'lucide-react';
import { InfoTip } from './ui/InfoTip';
import { Field } from './ui/StudioControls';
import { useStudio } from '../context/StudioContext';
import { isFirebaseConfigured } from '../firebase';
import { fetchWhatsAppAccountsData } from '../services/cloudStore';
import { HELP_TEXT } from '../help/helpText';

export default function WhatsAppSettingsPanel({ brand }: { brand: BrandProfile }) {
  const {
    showHelpIcons,
    showToast,
    saveWhatsAppConfig,
    startWhatsAppCloudScanner,
    getWhatsAppScannerStatus,
    logoutWhatsAppScanner,
    deleteWhatsAppAccount,
    getWhatsAppMcpToken,
    rotateWhatsAppMcpToken,
    setActiveTab,
  } = useStudio();

  const wa = brand.whatsapp;
  const derivedDefaults = deriveWhatsAppClassificationFromFactSheet({
    brandId: brand.id,
    brandName: brand.name,
    factSheet: wa?.factSheet,
    aiSummary: `${brand.industryLabel || ''} ${brand.branches || ''} ${(brand.leadKeywords ?? []).join(' ')}`,
    website: brand.website,
    cities: brand.locations,
  });
  const [mode, setMode] = useState<WhatsAppMode>(wa?.mode ?? 'none');
  const [personalFilter, setPersonalFilter] = useState(wa?.personalFilter !== false);
  const [enquiryMarkers, setEnquiryMarkers] = useState(
    (wa?.businessMarkers?.enquiry ?? derivedDefaults.businessMarkers.enquiry).join(', '),
  );
  const [studentMarkers, setStudentMarkers] = useState(
    (wa?.businessMarkers?.student ?? derivedDefaults.businessMarkers.student).join(', '),
  );
  const [inquiryLabelTitle, setInquiryLabelTitle] = useState(
    wa?.labelTitles?.inquiry ?? derivedDefaults.labelTitles.inquiry ?? 'Inquiry',
  );
  const [convertedLabelTitle, setConvertedLabelTitle] = useState(
    wa?.labelTitles?.student ?? derivedDefaults.labelTitles.student ?? 'Student',
  );
  const [enquiryKeywords, setEnquiryKeywords] = useState(
    (wa?.enquiryKeywords ?? derivedDefaults.enquiryKeywords).join(', '),
  );
  const [marketingKeywords, setMarketingKeywords] = useState(
    (wa?.marketingKeywords ?? derivedDefaults.marketingKeywords).join(', '),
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
  const [tplBrochure, setTplBrochure] = useState(wa?.followUpTemplates?.brochure ?? '');
  const [tplFollow2, setTplFollow2] = useState(wa?.followUpTemplates?.followUp2 ?? '');
  const [tplFollow3, setTplFollow3] = useState(wa?.followUpTemplates?.followUp3 ?? '');
  const [tplFollow4, setTplFollow4] = useState(wa?.followUpTemplates?.followUp4 ?? '');
  const [workingStart, setWorkingStart] = useState(wa?.workingHoursStart ?? '09:00');
  const [workingEnd, setWorkingEnd] = useState(wa?.workingHoursEnd ?? '20:00');
  const [afterHoursMsg, setAfterHoursMsg] = useState(wa?.afterHoursMessage ?? '');
  const [dailyCap, setDailyCap] = useState(String(wa?.dailyCap ?? 150));
  const [messagesPerChat, setMessagesPerChat] = useState<1 | 5 | 10 | 20>(wa?.messagesPerChat ?? 10);
  const [maxChatsPerSync, setMaxChatsPerSync] = useState(String(wa?.maxChatsPerSync ?? 250));
  const [includeMedia, setIncludeMedia] = useState(Boolean(wa?.includeMedia));

  const [pairingPhone, setPairingPhone] = useState('');
  const [accounts, setAccounts] = useState<WhatsAppAccountSummary[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('default');
  const [newAccountLabel, setNewAccountLabel] = useState('');
  const [addingAccount, setAddingAccount] = useState(false);
  const [scannerStatus, setScannerStatus] = useState<WhatsAppSessionState | null>(null);
  const [scannerBusy, setScannerBusy] = useState(false);

  const [mcpToken, setMcpToken] = useState('');
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpTestResult, setMcpTestResult] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [copiedHook, setCopiedHook] = useState(false);

  useEffect(() => {
    const nextDerived = deriveWhatsAppClassificationFromFactSheet({
      brandId: brand.id,
      brandName: brand.name,
      factSheet: brand.whatsapp?.factSheet,
      aiSummary: `${brand.industryLabel || ''} ${brand.branches || ''} ${(brand.leadKeywords ?? []).join(' ')}`,
      website: brand.website,
      cities: brand.locations,
    });
    setMode(brand.whatsapp?.mode ?? 'none');
    setPersonalFilter(brand.whatsapp?.personalFilter !== false);
    setEnquiryMarkers(
      (brand.whatsapp?.businessMarkers?.enquiry ?? nextDerived.businessMarkers.enquiry).join(', '),
    );
    setStudentMarkers(
      (brand.whatsapp?.businessMarkers?.student ?? nextDerived.businessMarkers.student).join(', '),
    );
    setInquiryLabelTitle(
      brand.whatsapp?.labelTitles?.inquiry ?? nextDerived.labelTitles.inquiry ?? 'Inquiry',
    );
    setConvertedLabelTitle(
      brand.whatsapp?.labelTitles?.student ?? nextDerived.labelTitles.student ?? 'Student',
    );
    setEnquiryKeywords(
      (brand.whatsapp?.enquiryKeywords ?? nextDerived.enquiryKeywords).join(', '),
    );
    setMarketingKeywords(
      (brand.whatsapp?.marketingKeywords ?? nextDerived.marketingKeywords).join(', '),
    );
    setBlockedPhones((brand.whatsapp?.blockedPhones ?? []).join(', '));
    setPhoneNumberId(brand.whatsapp?.phoneNumberId ?? '');
    setWabaId(brand.whatsapp?.wabaId ?? '');
    setDisplayPhone(brand.whatsapp?.displayPhone ?? brand.whatsappNumber ?? '');
    setChatbotMode(brand.whatsapp?.chatbotMode ?? 'draft_only');
    setFactSheet(brand.whatsapp?.factSheet ?? '');
    setTplBrochure(brand.whatsapp?.followUpTemplates?.brochure ?? '');
    setTplFollow2(brand.whatsapp?.followUpTemplates?.followUp2 ?? '');
    setTplFollow3(brand.whatsapp?.followUpTemplates?.followUp3 ?? '');
    setTplFollow4(brand.whatsapp?.followUpTemplates?.followUp4 ?? '');
    setWorkingStart(brand.whatsapp?.workingHoursStart ?? '09:00');
    setWorkingEnd(brand.whatsapp?.workingHoursEnd ?? '20:00');
    setAfterHoursMsg(brand.whatsapp?.afterHoursMessage ?? '');
    setDailyCap(String(brand.whatsapp?.dailyCap ?? 150));
    setMessagesPerChat(brand.whatsapp?.messagesPerChat ?? 10);
    setMaxChatsPerSync(String(brand.whatsapp?.maxChatsPerSync ?? 250));
    setIncludeMedia(Boolean(brand.whatsapp?.includeMedia));
    setAccessToken('');
    setVerifyToken('');
    setAppSecret('');
    setGeneratedVerify('');
    setMcpToken('');
    setMcpTestResult('');
    setScannerStatus(null);
    setSelectedAccountId('default');
    setAddingAccount(false);
    setNewAccountLabel('');
    setErr('');
    if (brand.whatsapp?.hasMcpToken) {
      void getWhatsAppMcpToken(brand.id)
        .then((r) => {
          if (r?.mcpToken) setMcpToken(r.mcpToken);
        })
        .catch(() => {});
    }
    if (!isFirebaseConfigured) return;
    let cancelled = false;
    void fetchWhatsAppAccountsData(brand.id)
      .then((list) => {
        if (!cancelled) setAccounts(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [brand.id]);

  const activeAccount = accounts.find((a) => a.id === selectedAccountId);
  const displayScannerStatus: WhatsAppSessionState | null = activeAccount
    ? {
        brandId: brand.id,
        accountId: activeAccount.id,
        accountLabel: activeAccount.label,
        state: activeAccount.state || 'idle',
        linkedNumber: activeAccount.linkedNumber ?? null,
        qrDataUrl: activeAccount.qrDataUrl ?? null,
        pairingCode: activeAccount.pairingCode ?? null,
        syncedChats: activeAccount.syncedChats,
        lastError: activeAccount.lastError ?? null,
        updatedAt: activeAccount.updatedAt,
      }
    : scannerStatus;

  const baseOrigin =
    typeof window !== 'undefined' && !window.location.origin.includes('localhost')
      ? window.location.origin
      : 'https://fv-brand-studio.web.app';
  const webhookUrl = `${baseOrigin}/api/whatsappWebhook`;
  const mcpBaseUrl = `${baseOrigin}/api/mcp`;

  function copyValue(key: string, text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  }

  async function handleStartCloudScanner(accountOverride?: { accountId: string; label?: string }) {
    setScannerBusy(true);
    setErr('');
    const targetAccId = accountOverride?.accountId || selectedAccountId || 'default';
    const targetLabel = accountOverride?.label || activeAccount?.label || (targetAccId === 'default' ? 'Main Number' : targetAccId);
    try {
      const s = await startWhatsAppCloudScanner(brand.id, {
        accountId: targetAccId,
        label: targetLabel,
        pairingPhone: pairingPhone.trim() || undefined,
      });
      setScannerStatus(s);
      void fetchWhatsAppAccountsData(brand.id, { force: true }).then(setAccounts).catch(() => {});
      if (s.qrDataUrl) {
        showToast({ message: `Scan QR with WhatsApp → Linked devices for ${targetLabel}.` });
      } else if (s.state === 'open') {
        showToast({ message: `${targetLabel} is connected (${s.linkedNumber || 'linked'}).` });
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to start Cloud QR Scanner.');
    } finally {
      setScannerBusy(false);
    }
  }

  async function handleAddNumberSlot() {
    const label = newAccountLabel.trim();
    if (!label) return;
    const slug = `acc_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 18) || Date.now().toString(36)}`;
    setSelectedAccountId(slug);
    setAddingAccount(false);
    setNewAccountLabel('');
    await handleStartCloudScanner({ accountId: slug, label });
  }

  async function handleRefreshCloudScanner() {
    setScannerBusy(true);
    setErr('');
    try {
      const s = await getWhatsAppScannerStatus(brand.id, selectedAccountId);
      setScannerStatus(s);
      void fetchWhatsAppAccountsData(brand.id, { force: true }).then(setAccounts).catch(() => {});
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to check Cloud QR status.');
    } finally {
      setScannerBusy(false);
    }
  }

  async function handleLogoutCloudScanner() {
    setScannerBusy(true);
    setErr('');
    try {
      const s = await logoutWhatsAppScanner(brand.id, selectedAccountId);
      setScannerStatus(s);
      void fetchWhatsAppAccountsData(brand.id, { force: true }).then(setAccounts).catch(() => {});
      showToast({ message: `Unlinked ${activeAccount?.label || 'account'} from ${brand.name}.` });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to unlink phone.');
    } finally {
      setScannerBusy(false);
    }
  }

  async function handleRemoveAccount(accId: string) {
    if (accId === 'default') return;
    setScannerBusy(true);
    setErr('');
    try {
      await deleteWhatsAppAccount(brand.id, accId);
      setSelectedAccountId('default');
      showToast({ message: 'Removed WhatsApp number slot.' });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to remove account.');
    } finally {
      setScannerBusy(false);
    }
  }

  async function handleRotateMcpToken() {
    setMcpBusy(true);
    setMcpTestResult('');
    setErr('');
    try {
      const res = await rotateWhatsAppMcpToken(brand.id);
      setMcpToken(res.mcpToken);
      showToast({ message: `Generated isolated Cloud MCP token for ${brand.name}.` });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to generate MCP token.');
    } finally {
      setMcpBusy(false);
    }
  }

  async function handleTestCloudMcp() {
    if (!mcpToken) {
      setMcpTestResult('Generate your Brand MCP Token first.');
      return;
    }
    setMcpBusy(true);
    setMcpTestResult('');
    try {
      const targetUrl = `${mcpBaseUrl}/${mcpToken}`;
      const initRes = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'brand-studio-ui', version: '1.0' } },
        }),
      });
      const initJson = await initRes.json();
      if (!initRes.ok || initJson.error) {
        setMcpTestResult(`Failed (${initRes.status}): ${initJson.error?.message || 'MCP error'}`);
        return;
      }
      const listRes = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      });
      const listJson = await listRes.json();
      const toolsCount = Array.isArray(listJson?.result?.tools) ? listJson.result.tools.length : 0;
      const reportRes = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'whatsapp_get_followup_report', arguments: { sinceDays: 30 } },
        }),
      });
      const reportJson = await reportRes.json();
      const summaryText = reportJson?.result?.content?.[0]?.text || '';
      const parsedSummary = summaryText ? JSON.parse(summaryText) : {};
      const chatTotal = parsedSummary.funnel?.totalStoredChats ?? parsedSummary.totals?.scannedChats ?? 0;
      const pendingTotal = parsedSummary.funnel?.unansweredCount ?? parsedSummary.totals?.pendingCount ?? 0;
      setMcpTestResult(
        `Connected (${initJson.result?.serverInfo?.name}) · ${toolsCount} tools active · ${chatTotal} stored · ${pendingTotal} pending`,
      );
    } catch (e) {
      setMcpTestResult(`Error: ${e instanceof Error ? e.message : 'Request failed'}`);
    } finally {
      setMcpBusy(false);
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
        labelTitles: {
          inquiry: inquiryLabelTitle.trim() || 'Inquiry',
          student: convertedLabelTitle.trim() || 'Student',
        },
        enquiryKeywords,
        marketingKeywords,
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
        followUpTemplates: {
          brochure: tplBrochure.trim(),
          followUp2: tplFollow2.trim(),
          followUp3: tplFollow3.trim(),
          followUp4: tplFollow4.trim(),
        },
        workingHoursStart: workingStart,
        workingHoursEnd: workingEnd,
        afterHoursMessage: afterHoursMsg,
        dailyCap: Number(dailyCap) || 150,
        messagesPerChat,
        maxChatsPerSync: Number(maxChatsPerSync) || 250,
        includeMedia,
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

  const codexSnippet = `[mcp_servers.brand_studio_${brand.id.replace(/[^a-z0-9]/gi, '_')}]\nurl = "${mcpBaseUrl}"\nbearer_token_env_var = "BRAND_STUDIO_MCP_TOKEN"\n# Set BRAND_STUDIO_MCP_TOKEN="${mcpToken || '<paste-token>'}"`;
  const geminiSnippet = JSON.stringify(
    {
      mcpServers: {
        [`brand_studio_${brand.id}`]: {
          httpUrl: mcpBaseUrl,
          headers: { Authorization: `Bearer ${mcpToken || '<paste-token>'}` },
        },
      },
    },
    null,
    2,
  );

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
            desc: 'Links existing WhatsApp over QR in Google Cloud — builds isolated Work Done, Pending, Follow-Up & Reply reports.',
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
              <Cloud className="h-4 w-4 text-sky-800" />
              <p className="text-sm font-extrabold text-slate-900">Cloud QR Scanner (Isolated for {brand.name})</p>
              <InfoTip helpId="whatsapp.scanner" label="QR Scanner" visible={showHelpIcons} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleStartCloudScanner()}
                disabled={scannerBusy}
                className="rounded-xl bg-sky-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-900 disabled:opacity-50"
              >
                {scannerBusy ? 'Working…' : 'Start Cloud QR Scanner'}
              </button>
              <button
                type="button"
                onClick={() => void handleRefreshCloudScanner()}
                disabled={scannerBusy}
                className="rounded-xl border border-sky-300 bg-white px-3 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-50 disabled:opacity-50"
              >
                Refresh Status
              </button>
              {(displayScannerStatus?.linkedNumber || (selectedAccountId === 'default' && wa?.linkedScannerPhone)) && (
                <button
                  type="button"
                  onClick={() => void handleLogoutCloudScanner()}
                  disabled={scannerBusy}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                >
                  <Unlink className="h-3.5 w-3.5" /> Unlink
                </button>
              )}
            </div>
          </div>

          {/* Multi-Number Account Switcher inside this brand */}
          <div className="space-y-2 rounded-xl border border-sky-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">
                WhatsApp Numbers Connected to {brand.name} (each number saves chats separately):
              </span>
              <button
                type="button"
                onClick={() => setAddingAccount((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
              >
                <Plus className="h-3 w-3" /> Add Another Number
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(accounts.length > 0
                ? accounts
                : [
                    {
                      id: 'default',
                      brandId: brand.id,
                      label: 'Main Number',
                      mode: 'scanner_readonly' as const,
                      linkedNumber: wa?.linkedScannerPhone ?? null,
                      lastLinkedNumber: wa?.displayPhone ?? null,
                      state: wa?.scannerState || 'idle',
                      updatedAt: '',
                    },
                  ]
              ).map((acc) => {
                const selected = selectedAccountId === acc.id;
                const phoneText =
                  acc.linkedNumber ||
                  acc.lastLinkedNumber ||
                  acc.displayPhone ||
                  (acc.id === 'default' ? wa?.linkedScannerPhone || wa?.displayPhone : '');
                const isConnected = acc.state === 'open';
                const isWaiting = acc.state === 'waiting_for_qr' || acc.state === 'connecting' || acc.state === 'reconnecting';
                const statusWord = isConnected ? 'Connected' : acc.state === 'waiting_for_qr' ? 'Waiting QR' : isWaiting ? 'Connecting' : 'Disconnected';
                const dotCls = isConnected ? 'bg-emerald-500' : isWaiting ? 'bg-amber-500' : 'bg-rose-500';
                const statusTextCls = selected
                  ? isConnected
                    ? 'text-emerald-300'
                    : isWaiting
                      ? 'text-amber-300'
                      : 'text-rose-300'
                  : isConnected
                    ? 'text-emerald-800'
                    : isWaiting
                      ? 'text-amber-800'
                      : 'text-rose-800';
                return (
                  <div key={acc.id} className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedAccountId(acc.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                        selected ? 'bg-slate-900 text-white' : 'bg-stone-100 text-slate-800 hover:bg-stone-200'
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${dotCls}`} />
                      <span>
                        {acc.label}
                        {phoneText ? ` (${phoneText})` : ''}
                      </span>
                      <span className={statusTextCls}>· {statusWord}</span>
                    </button>
                    {acc.id !== 'default' && (
                      <button
                        type="button"
                        aria-label={`Remove ${acc.label}`}
                        onClick={() => void handleRemoveAccount(acc.id)}
                        className="rounded-full p-1 text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {addingAccount && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  value={newAccountLabel}
                  onChange={(e) => setNewAccountLabel(e.target.value)}
                  placeholder="Account label (e.g. Citylight Desk, Pal, Helpline)"
                  className="flex-1 rounded-xl border border-stone-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={scannerBusy || !newAccountLabel.trim()}
                  onClick={() => void handleAddNumberSlot()}
                  className="rounded-xl bg-sky-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-900 disabled:opacity-50"
                >
                  Create &amp; Show QR
                </button>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-600">
            Runs in Google Cloud (<code>asia-south1</code>) with dedicated auth &amp; chat slots (<code>{selectedAccountId}</code>) inside{' '}
            <code>brands/{brand.id}/waChats</code> — zero mixing across brands or numbers.
          </p>

          <Field label="Optional Phone for 8-digit Pairing Code (leave blank for QR)" helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
            <input
              value={pairingPhone}
              onChange={(e) => setPairingPhone(e.target.value)}
              placeholder="Digits with country code, e.g. 919825771678"
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
            />
          </Field>

          {displayScannerStatus && (
            <div className="rounded-xl border border-sky-200 bg-white p-4 text-xs text-slate-700 space-y-2">
              <div className="flex flex-wrap items-center gap-2 font-bold">
                <span>
                  Cloud Scanner Status ({displayScannerStatus.accountLabel || selectedAccountId}):
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    displayScannerStatus.state === 'open'
                      ? 'bg-emerald-100 text-emerald-900'
                      : displayScannerStatus.state === 'waiting_for_qr' ||
                          displayScannerStatus.state === 'connecting' ||
                          displayScannerStatus.state === 'reconnecting'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-rose-100 text-rose-900'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      displayScannerStatus.state === 'open'
                        ? 'bg-emerald-500'
                        : displayScannerStatus.state === 'waiting_for_qr' ||
                            displayScannerStatus.state === 'connecting' ||
                            displayScannerStatus.state === 'reconnecting'
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                    }`}
                  />
                  {displayScannerStatus.state === 'open'
                    ? 'Connected'
                    : displayScannerStatus.state === 'waiting_for_qr'
                      ? 'Waiting QR'
                      : displayScannerStatus.state === 'connecting' || displayScannerStatus.state === 'reconnecting'
                        ? 'Connecting…'
                        : 'Disconnected'}
                </span>
                {displayScannerStatus.linkedNumber ? ` · Linked: ${displayScannerStatus.linkedNumber}` : ''}
                {typeof displayScannerStatus.syncedChats === 'number' ? ` · ${displayScannerStatus.syncedChats} chats` : ''}
              </div>
              {displayScannerStatus.lastError && <p className="text-rose-700">{displayScannerStatus.lastError}</p>}
              {displayScannerStatus.pairingCode && (
                <p className="rounded-lg bg-sky-50 px-3 py-2 font-mono text-sm font-black text-sky-950">
                  Pairing code: {displayScannerStatus.pairingCode}
                </p>
              )}
              {displayScannerStatus.qrDataUrl && (
                <div className="space-y-1.5">
                  <p className="font-bold text-slate-900">Scan this QR with WhatsApp → Linked devices → Link a device:</p>
                  <img src={displayScannerStatus.qrDataUrl} alt="WhatsApp Cloud QR" className="h-48 w-48 rounded-lg border border-stone-200" />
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
            Filter out personal saved contacts without business markers before saving to Firestore
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Enquiry name markers (comma-separated)" helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
              <input
                value={enquiryMarkers}
                onChange={(e) => setEnquiryMarkers(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
              />
            </Field>
            <Field label={`${convertedLabelTitle || 'Customer / Converted'} / branch markers`} helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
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

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs">
              <span className="font-bold text-slate-800">Messages to collect per chat</span>
              <select
                value={messagesPerChat}
                onChange={(e) => setMessagesPerChat(Number(e.target.value) as 1 | 5 | 10 | 20)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
              >
                <option value={1}>1 message per user (lightest)</option>
                <option value={5}>5 messages per user</option>
                <option value={10}>10 messages per user (recommended)</option>
                <option value={20}>20 messages per user (deep history)</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span className="font-bold text-slate-800">Max contacts/chats per sync batch</span>
              <select
                value={maxChatsPerSync}
                onChange={(e) => setMaxChatsPerSync(e.target.value)}
                className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
              >
                <option value="50">50 chats</option>
                <option value="100">100 chats</option>
                <option value="250">250 chats (recommended)</option>
                <option value="500">500 chats</option>
              </select>
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <input
              type="checkbox"
              checked={includeMedia}
              onChange={(e) => setIncludeMedia(e.target.checked)}
              className="h-4 w-4 rounded border-stone-300"
            />
            Optional: Download pictures, videos &amp; voice notes from WhatsApp (up to 10 MB per file)
          </label>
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
        <>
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
              <div className="space-y-2">
                <textarea
                  rows={4}
                  value={factSheet}
                  onChange={(e) => setFactSheet(e.target.value)}
                  placeholder={`Describe ${brand.name} products/courses, branch addresses, timings, pricing rules & customer keywords…`}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Each brand uses its own Fact Sheet + label titles so {brand.name} chats are categorized automatically for this business.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const d = deriveWhatsAppClassificationFromFactSheet({
                        brandId: brand.id,
                        brandName: brand.name,
                        factSheet,
                        aiSummary: `${brand.industryLabel || ''} ${brand.branches || ''} ${(brand.leadKeywords ?? []).join(' ')}`,
                        website: brand.website,
                        cities: brand.locations,
                      });
                      setInquiryLabelTitle(d.labelTitles.inquiry || 'Inquiry');
                      setConvertedLabelTitle(d.labelTitles.student || 'Customer');
                      setEnquiryMarkers(d.businessMarkers.enquiry.join(', '));
                      setStudentMarkers(d.businessMarkers.student.join(', '));
                      setEnquiryKeywords(d.enquiryKeywords.join(', '));
                      setMarketingKeywords(d.marketingKeywords.join(', '));
                      showToast({ message: `Generated WhatsApp labels & Fact-Sheet keywords for ${brand.name}. Save settings to apply.` });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-900 hover:bg-teal-100"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Auto-Fill Labels &amp; Keywords from Fact Sheet
                  </button>
                </div>
              </div>
            </Field>

            <div className="grid gap-3 sm:grid-cols-2 rounded-2xl border border-stone-200 bg-white p-4">
              <Field label={`Inquiry label name for ${brand.name}`} helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
                <input
                  value={inquiryLabelTitle}
                  onChange={(e) => setInquiryLabelTitle(e.target.value)}
                  placeholder="e.g. Product Inquiry, Course Inquiry, Lead"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
                />
              </Field>
              <Field label={`Converted / Customer label name for ${brand.name}`} helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
                <input
                  value={convertedLabelTitle}
                  onChange={(e) => setConvertedLabelTitle(e.target.value)}
                  placeholder="e.g. Customer / Buyer, Student, Active Client"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold"
                />
              </Field>
              <Field label="Fact-Sheet Inquiry Keywords (comma-separated)" helpId="whatsapp.factSheet" showHelpIcons={showHelpIcons}>
                <input
                  value={enquiryKeywords}
                  onChange={(e) => setEnquiryKeywords(e.target.value)}
                  placeholder="e.g. saree, lehenga, bridal, catalogue, price, dispatch"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
              </Field>
              <Field label="Marketing / Promo Keywords (comma-separated)" helpId="whatsapp.scanner" showHelpIcons={showHelpIcons}>
                <input
                  value={marketingKeywords}
                  onChange={(e) => setMarketingKeywords(e.target.value)}
                  placeholder="brochure, pamphlet, sponsorship, wholesale offer"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs"
                />
              </Field>
            </div>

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

            {/* 4-Step Admissions Follow-Up Templates (Unsaved = Brochure only; Saved ENQ = Steps 1-4) */}
            {(() => {
              const defTpl = defaultFollowUpTemplatesForBrand(brand.name, brand.website);
              return (
                <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-slate-900">
                        4-Step Follow-Up Templates (Unsaved → Address &amp; Brochure Only · Saved ENQ → Steps 1–4)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Leave blank to use your brand&apos;s smart default message for each step.
                      </p>
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="block space-y-1 text-xs">
                      <span className="font-bold text-slate-800">Step 1 · Address &amp; Brochure (Unsaved + New ENQ)</span>
                      <textarea
                        rows={3}
                        value={tplBrochure}
                        onChange={(e) => setTplBrochure(e.target.value)}
                        placeholder={defTpl.brochure}
                        className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="font-bold text-slate-800">Step 2 · Second Follow-Up (Saved ENQ)</span>
                      <textarea
                        rows={3}
                        value={tplFollow2}
                        onChange={(e) => setTplFollow2(e.target.value)}
                        placeholder={defTpl.followUp2}
                        className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="font-bold text-slate-800">Step 3 · Third Follow-Up (Saved ENQ)</span>
                      <textarea
                        rows={3}
                        value={tplFollow3}
                        onChange={(e) => setTplFollow3(e.target.value)}
                        placeholder={defTpl.followUp3}
                        className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
                      />
                    </label>
                    <label className="block space-y-1 text-xs">
                      <span className="font-bold text-slate-800">Step 4 · Last Follow-Up (Saved ENQ)</span>
                      <textarea
                        rows={3}
                        value={tplFollow4}
                        onChange={(e) => setTplFollow4(e.target.value)}
                        placeholder={defTpl.followUp4}
                        className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
                      />
                    </label>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Cloud MCP Server Card for Claude, Gemini, Codex & Brand Studio */}
          <div className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50/40 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Cloud className="h-4 w-4 text-teal-800" />
                <p className="text-sm font-extrabold text-slate-900">Cloud MCP Server (Claude · Gemini · Codex)</p>
                <InfoTip helpId="whatsapp.mcp" label="Cloud MCP" visible={showHelpIcons} />
              </div>
              <button
                type="button"
                disabled={mcpBusy}
                onClick={() => void handleRotateMcpToken()}
                className="rounded-xl bg-teal-800 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-teal-900 disabled:opacity-50"
              >
                {mcpBusy ? 'Generating…' : wa?.hasMcpToken ? `Rotate MCP Token (•••${wa.mcpTokenLastFour || ''})` : 'Generate Brand MCP Token'}
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Scoped strictly to <strong>{brand.name}</strong> (<code>brands/{brand.id}/waChats</code>) so chats never mix with other brands.
            </p>
            <div className="rounded-xl border border-teal-200 bg-white p-3 text-xs space-y-2.5">
              {mcpToken ? (
                <>
                  <div className="space-y-1">
                    <p className="font-extrabold text-emerald-900">
                      Claude Custom Connector URL (paste this COMPLETE URL in Claude → Connectors → Add custom connector):
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="flex-1 rounded bg-emerald-50 px-2 py-1.5 font-mono text-[11px] break-all text-emerald-950">
                        {`${mcpBaseUrl}/${mcpToken}`}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyValue('claude', `${mcpBaseUrl}/${mcpToken}`)}
                        className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white"
                      >
                        {copiedKey === 'claude' ? 'Copied Claude URL!' : 'Copy Claude Custom Connector URL'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-2">
                    <span className="font-bold text-slate-700">Codex / Gemini Base URL (uses Bearer token):</span>
                    <div className="flex items-center gap-2">
                      <code className="rounded bg-stone-100 px-2 py-1 font-bold text-slate-900">{mcpBaseUrl}</code>
                      <button type="button" onClick={() => copyValue('url', mcpBaseUrl)} className="rounded-lg border border-stone-300 px-2 py-1 text-[11px] font-bold">
                        {copiedKey === 'url' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => copyValue('tok', mcpToken)}
                      className="rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-stone-100"
                    >
                      {copiedKey === 'tok' ? 'Copied Token!' : 'Copy Bearer Token'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyValue('codex', codexSnippet)}
                      className="rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-stone-100"
                    >
                      {copiedKey === 'codex' ? 'Copied Codex TOML!' : 'Copy Codex CLI config.toml'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyValue('gemini', geminiSnippet)}
                      className="rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 hover:bg-stone-100"
                    >
                      {copiedKey === 'gemini' ? 'Copied Gemini JSON!' : 'Copy Gemini settings.json'}
                    </button>
                    <button
                      type="button"
                      disabled={mcpBusy}
                      onClick={() => void handleTestCloudMcp()}
                      className="rounded-lg bg-teal-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {mcpBusy ? 'Testing…' : 'Test Cloud MCP Live'}
                    </button>
                  </div>
                  {mcpTestResult && (
                    <p className="rounded-lg bg-teal-50 px-3 py-2 font-bold text-teal-950">{mcpTestResult}</p>
                  )}
                </>
              ) : (
                <p className="text-slate-600">
                  Click <strong>Generate Brand MCP Token</strong> above to create your private Claude Custom Connector URL and Codex/Gemini Bearer token.
                </p>
              )}
            </div>
          </div>
        </>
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
