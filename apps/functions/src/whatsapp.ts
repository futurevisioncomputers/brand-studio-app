import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  buildAdvancedWhatsAppReport,
  buildScannerActionReportFallback,
  classifyScannerContact,
  classifyUnsavedChatCategory,
  detectLeadKeywords,
  evaluateChatbotReplyGuard,
  isPersonalContactNameHidden,
  istDayAndTime,
  maskPiiForLlm,
  normalizePhoneDigits,
  resolveThreadFollowUpInfo,
  type BrandProfile,
  type BrandWhatsAppConfig,
  type Enquiry,
  type ScannerChatInput,
  type WhatsAppActionReport,
  type WhatsAppAdvancedReport,
  type WhatsAppChatIntent,
  type WhatsAppChatbotMode,
  type WhatsAppFollowUpStep,
  type WhatsAppFollowUpTemplates,
  type WhatsAppMode,
  type WhatsAppThread,
} from '@brand-studio/shared';
import { HttpError, requireAction } from './auth';
import { generateStructuredJsonWithCloudFallback } from './llmProviders';
import type { FetchLike } from './livePublisher';

export interface WhatsAppSecretDoc {
  accessToken?: string;
  verifyToken?: string;
  appSecret?: string;
  updatedAt: string;
}

export interface ParsedInboundCloudMessage {
  phoneNumberId: string;
  fromPhone: string;
  customerName: string;
  waMessageId: string;
  text: string;
  tsIso: string;
  referral?: {
    sourceType?: string;
    sourceId?: string;
    sourceUrl?: string;
    headline?: string;
  };
}

const VALID_MODES: readonly WhatsAppMode[] = ['none', 'scanner_readonly', 'cloud_api'];
const VALID_CHATBOT_MODES: readonly WhatsAppChatbotMode[] = ['off', 'draft_only', 'auto_safe'];
const VALID_INTENTS: readonly WhatsAppChatIntent[] = [
  'greeting',
  'course_info',
  'timings_location',
  'fees',
  'discount',
  'admission',
  'complaint',
  'other',
];

const db = () => getFirestore();

/** Strict per-brand isolated Firestore references (zero cross-brand mixing, multi-account aware). */
export const brandWaChatRef = (brandId: string, chatIdOrPhone: string) => {
  const raw = String(chatIdOrPhone || '').trim();
  const docId = raw.includes('__') || raw.startsWith('lid_') ? raw : normalizePhoneDigits(raw) || raw;
  return db().doc(`brands/${brandId}/waChats/${docId}`);
};

export const brandWaChatsCol = (brandId: string) => db().collection(`brands/${brandId}/waChats`);

export const brandWaOutboxRef = (brandId: string, outboxId: string) =>
  db().doc(`brands/${brandId}/waOutbox/${outboxId}`);

export const brandWaReportRef = (brandId: string, key = 'latest') =>
  db().doc(`brands/${brandId}/waReports/${key}`);

function cloudScannerConfig() {
  const url = String(process.env.WA_SCANNER_URL || '').trim().replace(/\/+$/, '');
  const secret = String(process.env.WA_SCANNER_SECRET || '').trim();
  return { url, secret };
}

async function callCloudScanner(
  path: string,
  opts: { method: 'GET' | 'POST'; body?: Record<string, unknown> },
): Promise<Record<string, unknown>> {
  const { url, secret } = cloudScannerConfig();
  if (!url || !secret) {
    throw new HttpError(
      503,
      'Cloud QR Scanner service is not configured yet (missing WA_SCANNER_URL / WA_SCANNER_SECRET).',
    );
  }
  const res = await fetch(`${url}${path}`, {
    method: opts.method,
    headers: {
      'X-Scanner-Secret': secret,
      'Content-Type': 'application/json',
    },
    ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new HttpError(res.status, String(json.error || `Cloud QR Scanner error (${res.status}).`));
  }
  return json;
}

/** Timing-safe check of Meta Cloud API `X-Hub-Signature-256: sha256=<hex>`. */
export function verifyMetaWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string | undefined,
): boolean {
  if (!appSecret?.trim()) return true;
  if (!signatureHeader?.trim()) return false;
  const trimmed = signatureHeader.trim();
  const actualHex = trimmed.startsWith('sha256=') ? trimmed.slice('sha256='.length) : trimmed;
  if (!/^[0-9a-f]{64}$/i.test(actualHex)) return false;
  const expectedHex = createHmac('sha256', appSecret.trim()).update(rawBody).digest('hex');
  return timingSafeEqual(Buffer.from(actualHex.toLowerCase(), 'hex'), Buffer.from(expectedHex, 'hex'));
}

export function timingSafeTokenEqual(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/** Extracts normalized inbound messages from a Meta WhatsApp Cloud API webhook payload. */
export function parseWhatsAppCloudWebhook(payload: unknown): ParsedInboundCloudMessage[] {
  const out: ParsedInboundCloudMessage[] = [];
  const root = payload as { entry?: unknown[] } | null;
  if (!root || !Array.isArray(root.entry)) return out;

  for (const rawEntry of root.entry) {
    const entry = rawEntry as { changes?: unknown[] };
    if (!Array.isArray(entry?.changes)) continue;
    for (const rawChange of entry.changes) {
      const change = rawChange as {
        field?: string;
        value?: {
          metadata?: { phone_number_id?: string };
          contacts?: { wa_id?: string; profile?: { name?: string } }[];
          messages?: {
            id?: string;
            from?: string;
            timestamp?: string;
            type?: string;
            text?: { body?: string };
            button?: { text?: string };
            interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
            image?: { caption?: string };
            document?: { caption?: string; filename?: string };
            video?: { caption?: string };
            referral?: {
              source_type?: string;
              source_id?: string;
              source_url?: string;
              headline?: string;
            };
          }[];
        };
      };
      if (change?.field && change.field !== 'messages') continue;
      const val = change?.value;
      const phoneNumberId = String(val?.metadata?.phone_number_id || '').trim();
      if (!phoneNumberId || !Array.isArray(val?.messages)) continue;

      const nameByWaId = new Map<string, string>();
      for (const c of val.contacts ?? []) {
        const waId = normalizePhoneDigits(c.wa_id || '');
        const cname = String(c.profile?.name || '').trim();
        if (waId && cname) nameByWaId.set(waId, cname);
      }

      for (const msg of val.messages) {
        const fromPhone = normalizePhoneDigits(msg.from || '');
        const waMessageId = String(msg.id || '').trim();
        if (!fromPhone || !waMessageId) continue;
        const type = String(msg.type || 'text');
        const text =
          msg.text?.body ||
          msg.button?.text ||
          msg.interactive?.button_reply?.title ||
          msg.interactive?.list_reply?.title ||
          msg.image?.caption ||
          msg.video?.caption ||
          msg.document?.caption ||
          (msg.document?.filename ? `[document] ${msg.document.filename}` : '') ||
          (type !== 'text' ? `[${type}]` : '');
        if (!String(text).trim()) continue;
        const unixSec = Number(msg.timestamp);
        const tsIso = Number.isFinite(unixSec) && unixSec > 0
          ? new Date(unixSec * 1000).toISOString()
          : new Date().toISOString();

        const ref = msg.referral;
        const referral =
          ref && (ref.source_id || ref.source_url || ref.headline || ref.source_type)
            ? {
                ...(ref.source_type ? { sourceType: String(ref.source_type).slice(0, 40) } : {}),
                ...(ref.source_id ? { sourceId: String(ref.source_id).slice(0, 120) } : {}),
                ...(ref.source_url ? { sourceUrl: String(ref.source_url).slice(0, 500) } : {}),
                ...(ref.headline ? { headline: String(ref.headline).slice(0, 200) } : {}),
              }
            : undefined;

        out.push({
          phoneNumberId,
          fromPhone,
          customerName: nameByWaId.get(fromPhone) || `+${fromPhone}`,
          waMessageId,
          text: String(text).slice(0, 4000),
          tsIso,
          ...(referral ? { referral } : {}),
        });
      }
    }
  }
  return out;
}

/** Checks whether current IST HH:mm lies inside configured working hours (`09:00`..`20:00` default). */
export function isWithinWorkingHoursIst(
  nowIso: string,
  startHHmm = '09:00',
  endHHmm = '20:00',
): boolean {
  const ist = istDayAndTime(nowIso);
  if (!ist) return true;
  const toMin = (hhmm: string, fallback: number) => {
    const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
    if (!m) return fallback;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const nowMin = toMin(ist.hhmm, 12 * 60);
  const start = toMin(startHHmm, 9 * 60);
  const end = toMin(endHHmm, 20 * 60);
  if (start <= end) return nowMin >= start && nowMin <= end;
  return nowMin >= start || nowMin <= end;
}

/** Sends a WhatsApp text reply via Meta Graph API v21.0 (`/{phoneNumberId}/messages`). */
export async function sendWhatsAppCloudTextMessage(params: {
  phoneNumberId: string;
  accessToken: string;
  toPhone: string;
  text: string;
  fetch?: FetchLike;
}): Promise<{ waMessageId: string }> {
  const f = params.fetch ?? fetch;
  const phoneId = encodeURIComponent(params.phoneNumberId.trim());
  const to = normalizePhoneDigits(params.toPhone);
  if (!phoneId || !to || !params.accessToken.trim()) {
    throw new Error('WhatsApp Cloud API phoneNumberId, accessToken, and recipient phone are required.');
  }
  const res = await f(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { preview_url: false, body: params.text.slice(0, 4096) },
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    messages?: { id?: string }[];
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(`WhatsApp Cloud API ${res.status}: ${body.error?.message || res.statusText}`);
  }
  return { waMessageId: String(body.messages?.[0]?.id || `wa-${Date.now()}`) };
}

async function loadCloudLlmKeys(brandId: string): Promise<{ geminiApiKey?: string; nvidiaApiKey?: string }> {
  const wsSnap = await db().doc(`brands/${brandId}/integrationSecrets/googleWorkspace`).get();
  const geminiApiKey = String(wsSnap.data()?.geminiApiKey || process.env.GEMINI_API_KEY || '').trim() || undefined;
  const nvidiaApiKey = String(process.env.NVIDIA_API_KEY || '').trim() || undefined;
  return { geminiApiKey, nvidiaApiKey };
}

async function generateScannerReportWithAi(
  brand: BrandProfile,
  chats: readonly ScannerChatInput[],
  cfg: BrandWhatsAppConfig,
  sourceType: 'whatsapp_mcp' | 'uploaded_chats' | 'cloud_sync',
): Promise<WhatsAppActionReport> {
  const base = buildScannerActionReportFallback({
    brandId: brand.id,
    brandName: brand.name,
    website: brand.website,
    chats,
    cfg,
    sourceType,
  });
  if (base.totals.pendingCount === 0 && base.totals.workDoneCount === 0) return base;

  const { geminiApiKey, nvidiaApiKey } = await loadCloudLlmKeys(brand.id);
  if (!geminiApiKey && !nvidiaApiKey) return base;

  const anonymizedPending = base.pendingWork.slice(0, 20).map((p, idx) => ({
    idx,
    label: p.label,
    priority: p.priority,
    customerMessage: maskPiiForLlm(p.customerMessage),
  }));
  const prompt = [
    `You are a CRM operations assistant for "${brand.name}" (${brand.industryLabel}, ${brand.website || 'website N/A'}).`,
    `Approved Fact Sheet:\n${(cfg.factSheet || 'No numeric fees approved in fact sheet — instruct staff to verify fees manually.').slice(0, 2500)}`,
    'Analyze the anonymized pending WhatsApp enquiries below and produce concise, practical suggestions.',
    'NEVER invent fees, discounts, or numbers not present in the fact sheet. Match the customer language (English/Hinglish/Hindi/Gujarati).',
    `Work Done count: ${base.totals.workDoneCount}. Pending chats:\n${JSON.stringify(anonymizedPending)}`,
    'Return ONLY raw JSON: {"whatToDo":[{"title":"...","detail":"...","priority":"high|normal"}],"replies":[{"idx":0,"draftReply":"...","needsHumanCheck":true,"reason":"..."}]}',
  ].join('\n\n');

  const ai = await generateStructuredJsonWithCloudFallback<{
    whatToDo?: { title?: string; detail?: string; priority?: 'high' | 'normal' }[];
    replies?: { idx?: number; draftReply?: string; needsHumanCheck?: boolean; reason?: string }[];
  }>(prompt, { geminiApiKey, nvidiaApiKey, temperature: 0.35, maxTokens: 2048 }).catch(() => null);

  if (!ai?.data) return base;
  const aiTodos = Array.isArray(ai.data.whatToDo)
    ? ai.data.whatToDo
        .filter((t) => t?.title && t?.detail)
        .slice(0, 10)
        .map((t) => ({
          title: String(t.title).slice(0, 120),
          detail: String(t.detail).slice(0, 300),
          priority: (t.priority === 'high' ? 'high' : 'normal') as 'high' | 'normal',
        }))
    : [];
  const nextReplies = base.suggestedReplies.map((item, idx) => {
    const match = ai.data.replies?.find((r) => Number(r?.idx) === idx);
    if (!match?.draftReply) return item;
    return {
      ...item,
      draftReply: String(match.draftReply).slice(0, 600),
      needsHumanCheck: item.needsHumanCheck || Boolean(match.needsHumanCheck),
      reason: String(match.reason || item.reason).slice(0, 160),
    };
  });
  return {
    ...base,
    ...(aiTodos.length > 0 ? { whatToDo: aiTodos } : {}),
    suggestedReplies: nextReplies,
  };
}

/** Aggregates stored per-brand waChats and saves the precomputed Advanced Report in `brands/{brandId}/waReports/*`. */
export async function rebuildAndSaveBrandWaReport(
  brand: BrandProfile,
  accountFilter = 'all',
  aiReport?: WhatsAppActionReport,
): Promise<WhatsAppAdvancedReport> {
  const [snap, personalSnap] = await Promise.all([
    brandWaChatsCol(brand.id).orderBy('lastMessageAt', 'desc').limit(300).get(),
    brandWaChatsCol(brand.id).where('label', '==', 'personal').limit(300).get(),
  ]);
  const byId = new Map<string, Partial<WhatsAppThread>>();
  for (const d of snap.docs) {
    byId.set(d.id, { id: d.id, ...(d.data() as Record<string, unknown>) } as Partial<WhatsAppThread>);
  }
  for (const d of personalSnap.docs) {
    if (!byId.has(d.id)) {
      byId.set(d.id, { id: d.id, ...(d.data() as Record<string, unknown>) } as Partial<WhatsAppThread>);
    }
  }
  const threads = [...byId.values()].filter((t) =>
    matchesAccountFilter(t as unknown as Record<string, unknown>, accountFilter),
  );

  const adv = buildAdvancedWhatsAppReport({
    brandId: brand.id,
    brandName: brand.name,
    website: brand.website,
    accountFilter,
    threads,
    cfg: brand.whatsapp,
    sourceType: 'cloud_sync',
  });

  if (aiReport) {
    if (aiReport.whatToDo?.length) adv.whatToDo = aiReport.whatToDo;
    if (aiReport.suggestedReplies?.length) adv.suggestedReplies = aiReport.suggestedReplies;
  }

  const key = accountFilter && accountFilter !== 'all' ? `account_${accountFilter}` : 'latest';
  const istDate = istDayAndTime(adv.generatedAt)?.dateKey || adv.generatedAt.slice(0, 10);
  await Promise.all([
    brandWaReportRef(brand.id, key).set(adv),
    ...(accountFilter === 'all' ? [brandWaReportRef(brand.id, istDate).set(adv)] : []),
  ]);
  return adv;
}

/** Rebuilds cached DB report ONLY if missing or older than 5 minutes (prevents read spikes on per-thread edits). */
export async function rebuildBrandWaReportIfStale(
  brand: BrandProfile,
  accountFilter = 'all',
): Promise<WhatsAppAdvancedReport> {
  return getOrBuildCachedBrandWaReport(brand, accountFilter, false);
}

/** Reads the cached DB report (1 Firestore read) unless missing, stale (>5 min), or explicitly refreshed. */
export async function getOrBuildCachedBrandWaReport(
  brand: BrandProfile,
  accountFilter = 'all',
  forceRefresh = false,
): Promise<WhatsAppAdvancedReport> {
  const key = accountFilter && accountFilter !== 'all' ? `account_${accountFilter}` : 'latest';
  if (!forceRefresh) {
    const snap = await brandWaReportRef(brand.id, key).get();
    if (snap.exists) {
      const data = snap.data() as WhatsAppAdvancedReport;
      const ageMs = Date.now() - Date.parse(String(data.generatedAt || ''));
      if (data.funnel && data.queues && Number.isFinite(ageMs) && ageMs < 5 * 60_000) {
        return data;
      }
    }
  }
  return rebuildAndSaveBrandWaReport(brand, accountFilter);
}

/** Creates/dedupes (30d) a Brand Studio CRM Enquiry for a qualifying WhatsApp lead. */
async function upsertWhatsAppEnquiry(
  brand: BrandProfile,
  opts: {
    customerName: string;
    phone: string;
    message: string;
    source: 'whatsapp_cloud' | 'whatsapp_scanner';
    adTitle?: string;
    referral?: ParsedInboundCloudMessage['referral'];
  },
): Promise<string | undefined> {
  const digits = normalizePhoneDigits(opts.phone);
  if (!digits) return undefined;
  const cutoffIso = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const snap = await db().collection('enquiries').where('brandId', '==', brand.id).get();
  const existing = snap.docs.find((d) => {
    const data = d.data() as Enquiry;
    return normalizePhoneDigits(data.contact || '') === digits && String(data.createdAt || '') >= cutoffIso;
  });
  const adHeadline = opts.referral?.headline || opts.adTitle;
  const isPostRef = opts.referral?.sourceType === 'post';
  const sourceAdId = !isPostRef ? opts.referral?.sourceId : undefined;
  const sourcePostId = isPostRef ? opts.referral?.sourceId : undefined;
  const referralUrl = opts.referral?.sourceUrl;

  if (existing) {
    const prev = existing.data() as Enquiry;
    const patch: Partial<Enquiry> = {};
    if (sourceAdId && !prev.sourceAdId) patch.sourceAdId = sourceAdId;
    if (adHeadline && !prev.sourceAdName) patch.sourceAdName = adHeadline;
    if (sourcePostId && !prev.sourcePostId) patch.sourcePostId = sourcePostId;
    if (referralUrl && !prev.referralUrl) patch.referralUrl = referralUrl;
    if (Object.keys(patch).length > 0) {
      await existing.ref.update({ ...patch, updatedAt: new Date().toISOString() }).catch(() => undefined);
    }
    return existing.id;
  }

  const matchedKeywords = detectLeadKeywords(`${opts.message} ${adHeadline || ''}`, brand.leadKeywords);
  const now = new Date().toISOString();
  const enqId = `enq-wa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const enq: Enquiry = {
    id: enqId,
    brandId: brand.id,
    source: opts.source,
    ...(sourcePostId ? { sourcePostId } : {}),
    ...(sourceAdId ? { sourceAdId } : {}),
    ...(adHeadline ? { sourceAdName: adHeadline } : {}),
    ...(referralUrl ? { referralUrl } : {}),
    customerName: opts.customerName.slice(0, 100) || `+${digits}`,
    contact: `+${digits}`,
    message: opts.message.slice(0, 1000),
    matchedKeywords,
    status: 'new',
    createdAt: now,
    updatedAt: now,
  };
  await db().doc(`enquiries/${enqId}`).set(enq);
  return enqId;
}

export function matchesAccountFilter(docData: Record<string, unknown>, accountFilter = 'all'): boolean {
  const f = String(accountFilter || 'all').trim();
  if (!f || f === 'all') return true;
  const docAcc = String(docData.accountId || 'default').trim() || 'default';
  if (docAcc === f) return true;
  const filterDigits = normalizePhoneDigits(f);
  const phoneDigits = normalizePhoneDigits(String(docData.accountPhone || ''));
  return Boolean(filterDigits && phoneDigits && filterDigits === phoneDigits);
}

/** Converts persisted per-brand `brands/{brandId}/waChats` threads into ScannerChatInput rows for unified reporting. */
export async function loadPersistedBrandChatsAsInput(
  brandId: string,
  sinceDays = 30,
  accountFilter = 'all',
): Promise<ScannerChatInput[]> {
  const cutoffIso = new Date(Date.now() - Math.max(1, sinceDays) * 86_400_000).toISOString();
  const snap = await brandWaChatsCol(brandId).orderBy('lastMessageAt', 'desc').limit(200).get();
  const rows: ScannerChatInput[] = [];
  for (const doc of snap.docs) {
    const d = doc.data() as Record<string, unknown>;
    if (d.label === 'personal') continue;
    if (!matchesAccountFilter(d, accountFilter)) continue;
    const lastAt = String(d.lastMessageAt || d.updatedAt || '');
    if (lastAt && lastAt < cutoffIso) continue;
    const phoneDigits = normalizePhoneDigits(String(d.phone || doc.id.split('__').pop() || doc.id));
    const displayPhone = String(d.phone || (phoneDigits ? `+${phoneDigits}` : doc.id));
    if (!displayPhone) continue;
    const lastByRaw = String(d.lastMessageBy || '');
    const lastBy: 'customer' | 'staff' =
      lastByRaw === 'staff' || lastByRaw === 'ai'
        ? 'staff'
        : String(d.lastStaffAt || '') > String(d.lastCustomerAt || '')
          ? 'staff'
          : 'customer';
    rows.push({
      phone: displayPhone,
      name: String(d.customerName || displayPhone),
      ...(typeof d.pushName === 'string' && d.pushName ? { pushName: d.pushName } : {}),
      ...(typeof d.isSavedContact === 'boolean' ? { isSavedContact: d.isSavedContact } : {}),
      ...(typeof d.isSavedEnq === 'boolean' ? { isSavedEnq: d.isSavedEnq } : {}),
      ...(typeof d.label === 'string' && d.label ? { label: d.label } : {}),
      ...(typeof d.manualCategory === 'boolean' ? { manualCategory: d.manualCategory } : {}),
      lastMessage: String(d.lastText || ''),
      lastMessageBy: lastBy,
      lastMessageAt: lastAt || new Date().toISOString(),
      matchedKeywords: Array.isArray(d.matchedKeywords) ? d.matchedKeywords.map(String) : undefined,
      adTitle: typeof d.adTitle === 'string' ? d.adTitle : undefined,
      accountId: String(d.accountId || 'default'),
      ...(typeof d.accountLabel === 'string' && d.accountLabel ? { accountLabel: d.accountLabel } : {}),
      ...(typeof d.accountPhone === 'string' && d.accountPhone ? { accountPhone: d.accountPhone } : {}),
      isGroup: false,
    });
  }
  return rows;
}

/** Saves qualifying uploaded/scanned chats strictly into `brands/{brandId}/waChats/{phone}` so history persists per brand. */
async function persistUploadedChatsToBrand(
  brand: BrandProfile,
  chats: readonly ScannerChatInput[],
  cfg: BrandWhatsAppConfig,
  _sourceType: 'whatsapp_mcp' | 'uploaded_chats' | 'cloud_sync',
): Promise<void> {
  const nowIso = new Date().toISOString();
  for (const c of chats.slice(0, 120)) {
    const digits = normalizePhoneDigits(c.phone || '');
    if (!digits) continue;
    const check = classifyScannerContact({ name: c.name, phone: digits, isGroup: c.isGroup }, cfg);
    if (!check.allowed) continue;

    const msgs = Array.isArray(c.messages) ? c.messages : [];
    const lastMsg = msgs[msgs.length - 1];
    const lastBy: 'customer' | 'staff' = c.lastMessageBy ?? lastMsg?.by ?? 'customer';
    const lastText = String(c.lastMessage ?? lastMsg?.text ?? '').trim() || 'No message preview';
    const lastAt = String(c.lastMessageAt ?? lastMsg?.ts ?? nowIso);
    const chatRef = brandWaChatRef(brand.id, digits);

    const existingSnap = await chatRef.get();
    const prevData = existingSnap.exists ? (existingSnap.data() as Record<string, unknown>) : null;
    const effectiveLabel =
      check.label !== 'new'
        ? check.label
        : prevData?.manualCategory && ['enquiry', 'marketing', 'other'].includes(String(prevData.label || ''))
          ? String(prevData.label)
          : classifyUnsavedChatCategory({
              text: lastText,
              adTitle: c.adTitle,
              prevLabel: typeof prevData?.label === 'string' ? prevData.label : undefined,
            });
    await chatRef.set(
      {
        id: digits,
        brandId: brand.id,
        source: 'scanner',
        customerName: String(c.name || '').trim() || `+${digits}`,
        phone: `+${digits}`,
        chatJid: `${digits}@s.whatsapp.net`,
        label: effectiveLabel,
        isSavedEnq: check.label === 'enquiry' || Boolean(prevData?.isSavedEnq),
        customerType: check.label === 'student' ? 'student' : 'new_enquiry',
        stage: lastBy === 'staff' ? 'quoted' : 'unanswered',
        lastText: lastText.slice(0, 200),
        lastMessageBy: lastBy,
        lastMessageAt: lastAt,
        ...(lastBy === 'customer' ? { lastCustomerAt: lastAt } : { lastStaffAt: lastAt }),
        ...(c.adTitle ? { adTitle: c.adTitle } : {}),
        ...(c.matchedKeywords?.length ? { matchedKeywords: c.matchedKeywords } : {}),
        unread: lastBy === 'customer' ? 1 : 0,
        status: 'open',
        updatedAt: nowIso,
      },
      { merge: true },
    );

    if (lastText) {
      const msgId = `scan-${Buffer.from(`${digits}:${lastAt}:${lastText.slice(0, 24)}`).toString('hex').slice(0, 20)}`;
      await chatRef
        .collection('messages')
        .doc(msgId)
        .set(
          {
            id: msgId,
            chatId: digits,
            brandId: brand.id,
            by: lastBy === 'staff' ? 'staff_phone' : 'customer',
            text: lastText.slice(0, 4000),
            ts: lastAt,
            waMessageId: msgId,
          },
          { merge: true },
        );
    }
  }
}

/** Handles authenticated WhatsApp actions routed through `brandApi`. */
export async function handleWhatsAppBrandAction(
  action: string,
  brandId: string,
  body: Record<string, unknown>,
  authHeader: string | undefined,
): Promise<{ status: number; json: Record<string, unknown> } | null> {
  if (action === 'set-whatsapp-config') {
    await requireAction(authHeader, 'wa_manage', brandId);
    const brandSnap = await db().doc(`brands/${brandId}`).get();
    if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
    const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };

    const mode = String(body.mode || 'none') as WhatsAppMode;
    if (!VALID_MODES.includes(mode)) throw new HttpError(400, 'Invalid WhatsApp mode.');

    const now = new Date().toISOString();
    const secretRef = db().doc(`brands/${brandId}/integrationSecrets/whatsapp`);
    const prevSecret = ((await secretRef.get()).data() ?? {}) as Partial<WhatsAppSecretDoc>;
    const prevCfg: Partial<BrandWhatsAppConfig> = brand.whatsapp ?? {};

    const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';
    const verifyTokenInput = typeof body.verifyToken === 'string' ? body.verifyToken.trim() : '';
    const appSecretInput = typeof body.appSecret === 'string' ? body.appSecret.trim() : '';
    const clearAccessToken = Boolean(body.clearAccessToken);
    const clearAppSecret = Boolean(body.clearAppSecret);

    const secretPatch: Record<string, unknown> = { updatedAt: now };
    let effectiveToken = clearAccessToken ? '' : accessToken || String(prevSecret.accessToken || '');
    let effectiveVerify = verifyTokenInput || String(prevSecret.verifyToken || '');
    if (mode === 'cloud_api' && !effectiveVerify) {
      effectiveVerify = `wa_${randomBytes(16).toString('hex')}`;
    }
    const effectiveAppSecret = clearAppSecret ? '' : appSecretInput || String(prevSecret.appSecret || '');

    if (clearAccessToken) secretPatch.accessToken = FieldValue.delete();
    else if (accessToken) secretPatch.accessToken = accessToken;

    if (effectiveVerify) secretPatch.verifyToken = effectiveVerify;
    if (clearAppSecret) secretPatch.appSecret = FieldValue.delete();
    else if (appSecretInput) secretPatch.appSecret = appSecretInput;

    await secretRef.set(secretPatch, { merge: true });

    const phoneNumberId =
      typeof body.phoneNumberId === 'string' ? body.phoneNumberId.trim() : String(prevCfg.phoneNumberId || '');
    const wabaId = typeof body.wabaId === 'string' ? body.wabaId.trim() : String(prevCfg.wabaId || '');
    const displayPhone =
      typeof body.displayPhone === 'string' ? body.displayPhone.trim() : String(prevCfg.displayPhone || '');

    if (mode === 'cloud_api' && (!phoneNumberId || !effectiveToken)) {
      throw new HttpError(400, 'WhatsApp Cloud API requires Phone Number ID and Access Token.');
    }

    const rawChatbot = String(body.chatbotMode || prevCfg.chatbotMode || 'draft_only') as WhatsAppChatbotMode;
    const chatbotMode = VALID_CHATBOT_MODES.includes(rawChatbot) ? rawChatbot : 'draft_only';
    const parseMarkers = (raw: unknown, fallback: string[]) =>
      Array.isArray(raw)
        ? raw.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 20)
        : typeof raw === 'string'
          ? raw.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20)
          : fallback;

    const rawTpl =
      body.followUpTemplates && typeof body.followUpTemplates === 'object'
        ? (body.followUpTemplates as Record<string, unknown>)
        : undefined;
    const prevTpl = prevCfg.followUpTemplates ?? {};
    const followUpTemplates: WhatsAppFollowUpTemplates = {
      brochure:
        typeof rawTpl?.brochure === 'string'
          ? rawTpl.brochure.trim().slice(0, 800)
          : prevTpl.brochure || '',
      followUp2:
        typeof rawTpl?.followUp2 === 'string'
          ? rawTpl.followUp2.trim().slice(0, 800)
          : prevTpl.followUp2 || '',
      followUp3:
        typeof rawTpl?.followUp3 === 'string'
          ? rawTpl.followUp3.trim().slice(0, 800)
          : prevTpl.followUp3 || '',
      followUp4:
        typeof rawTpl?.followUp4 === 'string'
          ? rawTpl.followUp4.trim().slice(0, 800)
          : prevTpl.followUp4 || '',
    };

    const parseLabelTitles = (raw: unknown, fallback?: BrandWhatsAppConfig['labelTitles']) => {
      if (!raw || typeof raw !== 'object') return fallback;
      const out: Record<string, string> = {};
      for (const k of ['inquiry', 'follow_up_1', 'follow_up_2', 'follow_up_3', 'student', 'marketing', 'personal', 'other'] as const) {
        const v = (raw as Record<string, unknown>)[k];
        if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 40);
      }
      return Object.keys(out).length > 0 ? out : fallback;
    };
    const nextLabelTitles = parseLabelTitles(body.labelTitles, prevCfg.labelTitles);
    const nextEnquiryKeywords = parseMarkers(body.enquiryKeywords, prevCfg.enquiryKeywords ?? []);
    const nextMarketingKeywords = parseMarkers(body.marketingKeywords, prevCfg.marketingKeywords ?? []);

    const nextCfg: BrandWhatsAppConfig = {
      mode,
      personalFilter: body.personalFilter !== undefined ? Boolean(body.personalFilter) : prevCfg.personalFilter !== false,
      businessMarkers: {
        enquiry: parseMarkers(body.enquiryMarkers, prevCfg.businessMarkers?.enquiry ?? ['enq', 'enquiry']),
        student: parseMarkers(
          body.studentMarkers,
          prevCfg.businessMarkers?.student ?? ['student', 'citylight', 'city light', 'vesu', 'pal'],
        ),
      },
      ...(nextLabelTitles ? { labelTitles: nextLabelTitles } : {}),
      ...(nextEnquiryKeywords.length > 0 ? { enquiryKeywords: nextEnquiryKeywords } : {}),
      ...(nextMarketingKeywords.length > 0 ? { marketingKeywords: nextMarketingKeywords } : {}),
      blockedPhones: parseMarkers(body.blockedPhones, prevCfg.blockedPhones ?? []),
      ...(typeof body.linkedScannerPhone === 'string'
        ? { linkedScannerPhone: body.linkedScannerPhone.trim() }
        : prevCfg.linkedScannerPhone
          ? { linkedScannerPhone: prevCfg.linkedScannerPhone }
          : {}),
      ...(prevCfg.lastScannerReportAt ? { lastScannerReportAt: prevCfg.lastScannerReportAt } : {}),
      ...(phoneNumberId ? { phoneNumberId } : {}),
      ...(wabaId ? { wabaId } : {}),
      ...(displayPhone ? { displayPhone } : {}),
      chatbotMode,
      factSheet: typeof body.factSheet === 'string' ? body.factSheet.slice(0, 8000) : String(prevCfg.factSheet || ''),
      followUpTemplates,
      workingHoursStart:
        typeof body.workingHoursStart === 'string' && /^\d{2}:\d{2}$/.test(body.workingHoursStart.trim())
          ? body.workingHoursStart.trim()
          : prevCfg.workingHoursStart || '09:00',
      workingHoursEnd:
        typeof body.workingHoursEnd === 'string' && /^\d{2}:\d{2}$/.test(body.workingHoursEnd.trim())
          ? body.workingHoursEnd.trim()
          : prevCfg.workingHoursEnd || '20:00',
      afterHoursMessage:
        typeof body.afterHoursMessage === 'string'
          ? body.afterHoursMessage.slice(0, 500)
          : String(prevCfg.afterHoursMessage || ''),
      dailyCap: Math.min(Math.max(Number(body.dailyCap ?? prevCfg.dailyCap ?? 150) || 150, 1), 1000),
      autoReplyCooldownHours: Math.min(
        Math.max(Number(body.autoReplyCooldownHours ?? prevCfg.autoReplyCooldownHours ?? 4) || 4, 1),
        48,
      ),
      messagesPerChat: [1, 5, 10, 20].includes(Number(body.messagesPerChat))
        ? (Number(body.messagesPerChat) as 1 | 5 | 10 | 20)
        : prevCfg.messagesPerChat ?? 10,
      maxChatsPerSync: Math.min(Math.max(Number(body.maxChatsPerSync ?? prevCfg.maxChatsPerSync ?? 250) || 250, 20), 500),
      includeMedia: body.includeMedia !== undefined ? Boolean(body.includeMedia) : Boolean(prevCfg.includeMedia),
      configured: mode === 'cloud_api' ? Boolean(phoneNumberId && effectiveToken) : mode === 'scanner_readonly',
      ...(effectiveToken ? { lastFour: effectiveToken.slice(-4) } : {}),
      ...(effectiveVerify ? { verifyTokenLastFour: effectiveVerify.slice(-4) } : {}),
      appSecretConfigured: Boolean(effectiveAppSecret),
      updatedAt: now,
    };
    await brandSnap.ref.update({ whatsapp: nextCfg, updatedAt: now });
    return {
      status: 200,
      json: {
        ok: true,
        whatsapp: nextCfg,
        ...(verifyTokenInput || (mode === 'cloud_api' && !prevSecret.verifyToken)
          ? { verifyToken: effectiveVerify }
          : {}),
      },
    };
  }

  if (action === 'wa-generate-scanner-report' || action === 'wa-scanner-sync-report') {
    await requireAction(authHeader, 'wa_view', brandId);
    const brandSnap = await db().doc(`brands/${brandId}`).get();
    if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
    const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
    const cfg = brand.whatsapp ?? { mode: 'scanner_readonly' as const };
    const incomingChats = Array.isArray(body.chats) ? (body.chats as ScannerChatInput[]).slice(0, 200) : [];
    const sourceType: 'whatsapp_mcp' | 'uploaded_chats' | 'cloud_sync' =
      body.sourceType === 'uploaded_chats'
        ? 'uploaded_chats'
        : action === 'wa-scanner-sync-report' || incomingChats.length === 0
          ? 'cloud_sync'
          : 'whatsapp_mcp';

    const accountFilter = typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : 'all';
    const reportKey = accountFilter !== 'all' ? `account_${accountFilter}` : 'latest';
    if (incomingChats.length === 0 && body.force !== true) {
      const cachedSnap = await brandWaReportRef(brandId, reportKey).get();
      if (cachedSnap.exists) {
        const cached = cachedSnap.data() as WhatsAppAdvancedReport;
        const ageMs = Date.now() - Date.parse(String(cached.generatedAt || ''));
        if (cached.funnel && cached.queues && Number.isFinite(ageMs) && ageMs < 5 * 60_000) {
          return { status: 200, json: { ok: true, report: cached, syncedEnquiries: 0, cached: true } };
        }
      }
    }

    let scannerLinked = brand.whatsapp?.mode === 'cloud_api';
    if (incomingChats.length > 0) {
      await persistUploadedChatsToBrand(brand, incomingChats, cfg, sourceType);
    } else if (brand.whatsapp?.mode === 'scanner_readonly') {
      const accSnap = await db().collection(`brands/${brandId}/waAccounts`).get();
      const targetIds =
        accountFilter !== 'all'
          ? [accountFilter]
          : accSnap.docs
              .filter((d) => d.data()?.mode === 'scanner_readonly')
              .map((d) => d.id);
      if (targetIds.length === 0) targetIds.push('default');
      const reqMpc = [1, 5, 10, 20].includes(Number(body.messagesPerChat))
        ? Number(body.messagesPerChat)
        : cfg.messagesPerChat ?? 10;
      const reqMaxChats = Math.min(Math.max(Number(body.maxChatsPerSync ?? cfg.maxChatsPerSync ?? 250) || 250, 20), 500);
      const reqMedia = body.includeMedia !== undefined ? Boolean(body.includeMedia) : Boolean(cfg.includeMedia);
      for (const accId of targetIds) {
        const syncOut = await callCloudScanner(`/scanner/${encodeURIComponent(brandId)}/${encodeURIComponent(accId)}/sync`, {
          method: 'POST',
          body: {
            messagesPerChat: reqMpc,
            maxChatsPerSync: reqMaxChats,
            includeMedia: reqMedia,
          },
        }).catch(() => undefined);
        if (syncOut?.linked || syncOut?.state === 'open') scannerLinked = true;
      }
    }

    const chatsForReport =
      incomingChats.length > 0
        ? incomingChats
        : await loadPersistedBrandChatsAsInput(brandId, Number(body.sinceDays || 30), accountFilter);

    const aiReport = await generateScannerReportWithAi(brand, chatsForReport, cfg, sourceType);
    const report = await rebuildAndSaveBrandWaReport(brand, accountFilter, aiReport);

    const scannerMetaPatch: Record<string, unknown> = {
      'whatsapp.lastScannerReportAt': report.generatedAt,
      updatedAt: report.generatedAt,
    };
    if ([1, 5, 10, 20].includes(Number(body.messagesPerChat))) {
      scannerMetaPatch['whatsapp.messagesPerChat'] = Number(body.messagesPerChat);
    }
    if (body.includeMedia !== undefined) {
      scannerMetaPatch['whatsapp.includeMedia'] = Boolean(body.includeMedia);
    }
    if (typeof body.linkedPhone === 'string' && body.linkedPhone.trim()) {
      scannerMetaPatch['whatsapp.linkedScannerPhone'] = body.linkedPhone.trim();
    }
    await brandSnap.ref.update(scannerMetaPatch);

    let syncedEnquiries = 0;
    if (body.syncEnquiries) {
      for (const item of report.pendingWork.slice(0, 30)) {
        if (item.label === 'enquiry' || item.label === 'new') {
          const created = await upsertWhatsAppEnquiry(brand, {
            customerName: item.name,
            phone: item.phone,
            message: item.customerMessage,
            source: 'whatsapp_scanner',
          });
          if (created) syncedEnquiries += 1;
        }
      }
    }
    return { status: 200, json: { ok: true, report, syncedEnquiries, scannerLinked } };
  }

  if (action === 'wa-scanner-start') {
    await requireAction(authHeader, 'wa_manage', brandId);
    const brandSnap = await db().doc(`brands/${brandId}`).get();
    if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
    const accountId =
      typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : 'default';
    const label = typeof body.label === 'string' ? body.label.trim().slice(0, 60) : '';
    const pairingPhone = typeof body.pairingPhone === 'string' ? body.pairingPhone.trim() : '';
    const out = await callCloudScanner(`/scanner/${encodeURIComponent(brandId)}/${encodeURIComponent(accountId)}/start`, {
      method: 'POST',
      body: {
        ...(pairingPhone ? { pairingPhone } : {}),
        ...(label ? { label } : {}),
      },
    });
    const now = new Date().toISOString();
    await brandSnap.ref.update({
      'whatsapp.mode': 'scanner_readonly',
      'whatsapp.configured': true,
      ...(accountId === 'default' ? { 'whatsapp.scannerState': String(out.state || 'waiting_for_qr') } : {}),
      ...(accountId === 'default' && out.linkedNumber ? { 'whatsapp.linkedScannerPhone': String(out.linkedNumber) } : {}),
      updatedAt: now,
    });
    return { status: 200, json: out };
  }

  if (action === 'wa-scanner-status') {
    await requireAction(authHeader, 'wa_view', brandId);
    const accountId =
      typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : 'default';
    const out = await callCloudScanner(
      `/scanner/${encodeURIComponent(brandId)}/${encodeURIComponent(accountId)}/status`,
      { method: 'GET' },
    );
    return { status: 200, json: out };
  }

  if (action === 'wa-scanner-logout') {
    await requireAction(authHeader, 'wa_manage', brandId);
    const accountId =
      typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : 'default';
    const out = await callCloudScanner(
      `/scanner/${encodeURIComponent(brandId)}/${encodeURIComponent(accountId)}/logout`,
      { method: 'POST', body: {} },
    );
    if (accountId === 'default') {
      await db()
        .doc(`brands/${brandId}`)
        .update({
          'whatsapp.scannerState': 'idle',
          'whatsapp.linkedScannerPhone': FieldValue.delete(),
          updatedAt: new Date().toISOString(),
        })
        .catch(() => {});
    }
    return { status: 200, json: out };
  }

  if (action === 'wa-delete-account') {
    await requireAction(authHeader, 'wa_manage', brandId);
    const accountId = String(body.accountId || '').trim();
    if (!accountId || accountId === 'default') {
      throw new HttpError(400, 'Specify a secondary accountId to remove.');
    }
    await callCloudScanner(`/scanner/${encodeURIComponent(brandId)}/${encodeURIComponent(accountId)}/logout`, {
      method: 'POST',
      body: {},
    }).catch(() => {});
    await db().doc(`brands/${brandId}/waAccounts/${accountId}`).delete().catch(() => {});
    return { status: 200, json: { ok: true, deletedAccountId: accountId } };
  }

  if (action === 'wa-get-mcp-token') {
    await requireAction(authHeader, 'wa_manage', brandId);
    const secSnap = await db().doc(`brands/${brandId}/integrationSecrets/mcp`).get();
    const mcpToken = String(secSnap.data()?.mcpToken || '').trim();
    return {
      status: 200,
      json: {
        ok: true,
        hasMcpToken: Boolean(mcpToken),
        mcpToken: mcpToken || null,
        mcpTokenLastFour: mcpToken ? mcpToken.slice(-4) : null,
      },
    };
  }

  if (action === 'wa-rotate-mcp-token') {
    await requireAction(authHeader, 'wa_manage', brandId);
    const brandSnap = await db().doc(`brands/${brandId}`).get();
    if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
    const mcpToken = `bs_mcp_${randomBytes(20).toString('hex')}`;
    const now = new Date().toISOString();
    await db().doc(`brands/${brandId}/integrationSecrets/mcp`).set(
      {
        brandId,
        mcpToken,
        updatedAt: now,
      },
      { merge: true },
    );
    await brandSnap.ref.update({
      'whatsapp.hasMcpToken': true,
      'whatsapp.mcpTokenLastFour': mcpToken.slice(-4),
      updatedAt: now,
    });
    return { status: 200, json: { ok: true, mcpToken, mcpTokenLastFour: mcpToken.slice(-4) } };
  }

  if (action === 'wa-update-thread') {
    await requireAction(authHeader, 'wa_reply', brandId);
    const chatId = String(body.chatId || '').trim();
    if (!chatId) throw new HttpError(400, 'chatId is required.');
    const chatRef = brandWaChatRef(brandId, chatId);
    const snap = await chatRef.get();
    if (!snap.exists) throw new HttpError(404, 'Chat not found inside this brand.');
    const prevData = snap.data() as Record<string, unknown> | undefined;
    const requestedNewLabel =
      typeof body.label === 'string'
        ? body.label
        : typeof body.isSavedEnq === 'boolean' && !body.isSavedEnq
          ? 'other'
          : '';
    if (requestedNewLabel && requestedNewLabel !== 'personal') {
      let prevWasPersonal = prevData?.label === 'personal';
      if (!prevWasPersonal && !prevData?.manualCategory) {
        const bSnap = await db().doc(`brands/${brandId}`).get();
        const bMarkers = (bSnap.data() as { whatsapp?: BrandWhatsAppConfig } | undefined)?.whatsapp?.businessMarkers;
        prevWasPersonal = isPersonalContactNameHidden(prevData as unknown as Partial<WhatsAppThread>, bMarkers);
      }
      if (prevWasPersonal) {
        await requireAction(authHeader, 'wa_unlock_personal', brandId);
      }
    }
    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = { updatedAt: nowIso };
    if (typeof body.stage === 'string' && body.stage) patch.stage = body.stage;
    if (typeof body.customerType === 'string' && body.customerType) patch.customerType = body.customerType;
    if (typeof body.nextFollowUpAt === 'string') patch.nextFollowUpAt = body.nextFollowUpAt.trim();
    if (typeof body.notes === 'string') patch.notes = body.notes.slice(0, 1000);
    if (body.status === 'open' || body.status === 'done') patch.status = body.status;
    const ALLOWED_LABELS = new Set([
      'inquiry',
      'enquiry',
      'follow_up_1',
      'follow_up_2',
      'follow_up_3',
      'student',
      'marketing',
      'personal',
      'other',
      'new',
    ]);
    if (typeof body.isSavedEnq === 'boolean') {
      patch.isSavedEnq = body.isSavedEnq;
      if (body.isSavedEnq) patch.label = 'inquiry';
      else if (typeof body.label === 'string' && ALLOWED_LABELS.has(body.label)) {
        patch.label = body.label;
      } else {
        patch.label = 'other';
      }
    } else if (typeof body.label === 'string' && ALLOWED_LABELS.has(body.label)) {
      patch.label = body.label;
      patch.manualCategory = true;
      if (body.label === 'student') {
        patch.isSavedEnq = false;
        patch.customerType = 'student';
        if (!patch.stage) patch.stage = 'student_active';
      } else if (body.label === 'inquiry' || body.label === 'enquiry') {
        patch.followUpStep = 1;
        if (!patch.stage) patch.stage = 'followup_1';
      } else if (body.label === 'follow_up_1') {
        patch.followUpStep = 2;
        patch.matchedFollowUpStep = 2;
        if (!patch.stage) patch.stage = 'followup_2';
      } else if (body.label === 'follow_up_2') {
        patch.followUpStep = 3;
        patch.matchedFollowUpStep = 3;
        if (!patch.stage) patch.stage = 'followup_3';
      } else if (body.label === 'follow_up_3') {
        patch.followUpStep = 4;
        patch.matchedFollowUpStep = 4;
        if (!patch.stage) patch.stage = 'followup_4';
      } else if (body.label === 'personal') {
        patch.isSavedEnq = false;
        patch.customerType = 'personal';
        patch.lastText = FieldValue.delete();
        patch.lastMessageAt = FieldValue.delete();
        patch.lastCustomerAt = FieldValue.delete();
        patch.lastStaffAt = FieldValue.delete();
        patch.lastMessageBy = FieldValue.delete();
        patch.followUpStep = FieldValue.delete();
        patch.unread = FieldValue.delete();
        patch.stage = FieldValue.delete();
        patch.adTitle = FieldValue.delete();
        patch.matchedKeywords = FieldValue.delete();
      } else if (body.label === 'marketing' || body.label === 'other') {
        patch.isSavedEnq = false;
        if (prevData?.customerType === 'personal') patch.customerType = 'new_enquiry';
      }
      if (prevData?.label === 'personal' && body.label !== 'personal') {
        if (!prevData.lastMessageAt) patch.lastMessageAt = nowIso;
        if (!prevData.lastText) patch.lastText = 'Moved from Personal — next sync will fetch messages.';
      }
    }
    if (typeof body.manualCategory === 'boolean') {
      patch.manualCategory = body.manualCategory;
    }
    const rawStep = Number(body.followUpStep);
    if (body.label !== 'personal' && [1, 2, 3, 4].includes(rawStep)) {
      patch.followUpStep = rawStep as WhatsAppFollowUpStep;
      if (!patch.stage) patch.stage = `followup_${rawStep}`;
    }
    await chatRef.update(patch);
    if (body.label === 'personal') {
      const oldMsgs = await chatRef.collection('messages').limit(200).get().catch(() => null);
      if (oldMsgs && !oldMsgs.empty) {
        const b = db().batch();
        for (const mDoc of oldMsgs.docs) b.delete(mDoc.ref);
        await b.commit().catch(() => {});
      }
    }
    const brandSnap = await db().doc(`brands/${brandId}`).get();
    if (brandSnap.exists) {
      await rebuildBrandWaReportIfStale({ id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) }).catch(() => undefined);
    }
    return { status: 200, json: { ok: true, chatId: chatRef.id } };
  }

  if (action === 'wa-send-reply') {
    const { user } = await requireAction(authHeader, 'wa_reply', brandId);
    const chatId = String(body.chatId || '').trim();
    const text = String(body.text || '').trim();
    if (!chatId || !text) throw new HttpError(400, 'chatId and text are required.');

    const [brandSnap, secretSnap, chatSnap] = await Promise.all([
      db().doc(`brands/${brandId}`).get(),
      db().doc(`brands/${brandId}/integrationSecrets/whatsapp`).get(),
      brandWaChatRef(brandId, chatId).get(),
    ]);
    if (!brandSnap.exists || !chatSnap.exists) throw new HttpError(404, 'Brand or WhatsApp chat not found.');
    const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
    if (brand.whatsapp?.mode !== 'cloud_api') {
      throw new HttpError(400, 'Sending messages requires WhatsApp Cloud API mode. Scanner mode is strictly read-only.');
    }
    const chat = chatSnap.data() as { brandId: string; phone: string; customerName: string };
    if (chat.brandId !== brandId) throw new HttpError(403, 'Chat belongs to another brand.');
    const secret = (secretSnap.data() ?? {}) as Partial<WhatsAppSecretDoc>;
    const phoneNumberId = String(brand.whatsapp?.phoneNumberId || '').trim();
    const accessToken = String(secret.accessToken || '').trim();
    if (!phoneNumberId || !accessToken) {
      throw new HttpError(400, 'WhatsApp Cloud API credentials are missing.');
    }

    const { waMessageId } = await sendWhatsAppCloudTextMessage({
      phoneNumberId,
      accessToken,
      toPhone: chat.phone,
      text,
    });
    const now = new Date().toISOString();
    await chatSnap.ref.collection('messages').doc(waMessageId).set({
      id: waMessageId,
      chatId: chatSnap.id,
      brandId,
      by: 'staff_app',
      text,
      ts: now,
      waMessageId,
      sentByUid: user.uid,
    });
    const chatData = chatSnap.data() as Partial<WhatsAppThread>;
    const info = resolveThreadFollowUpInfo(chatData);
    const nextStep = info.isSavedEnq ? (Math.min(4, info.step + 1) as WhatsAppFollowUpStep) : 1;
    await chatSnap.ref.update({
      lastText: text.slice(0, 200),
      lastMessageBy: 'staff',
      lastMessageAt: now,
      lastStaffAt: now,
      staffReplyCount: FieldValue.increment(1),
      followUpStep: nextStep,
      stage: info.isSavedEnq ? `followup_${nextStep}` : 'quoted',
      unread: 0,
      updatedAt: now,
    });
    await rebuildBrandWaReportIfStale(brand).catch(() => undefined);
    return { status: 200, json: { ok: true, waMessageId } };
  }

  if (action === 'wa-approve-draft' || action === 'wa-discard-draft') {
    const { user } = await requireAction(authHeader, 'wa_reply', brandId);
    const outboxId = String(body.outboxId || '').trim();
    if (!outboxId) throw new HttpError(400, 'outboxId is required.');

    const outSnap = await brandWaOutboxRef(brandId, outboxId).get();
    if (!outSnap.exists) throw new HttpError(404, 'Draft not found.');
    const draft = outSnap.data() as {
      brandId: string;
      chatId: string;
      toPhone: string;
      text: string;
      status: string;
    };
    if (draft.brandId !== brandId) throw new HttpError(403, 'Draft belongs to another brand.');
    if (draft.status !== 'draft') throw new HttpError(400, 'Draft is already processed.');

    const now = new Date().toISOString();
    if (action === 'wa-discard-draft') {
      await outSnap.ref.update({ status: 'discarded', approvedBy: user.uid, updatedAt: now });
      await brandWaChatRef(brandId, draft.chatId).set({ draftsWaiting: FieldValue.increment(-1), updatedAt: now }, { merge: true });
      return { status: 200, json: { ok: true, status: 'discarded' } };
    }

    const [brandSnap, secretSnap] = await Promise.all([
      db().doc(`brands/${brandId}`).get(),
      db().doc(`brands/${brandId}/integrationSecrets/whatsapp`).get(),
    ]);
    const brand = brandSnap.data() as BrandProfile;
    if (brand?.whatsapp?.mode !== 'cloud_api') {
      throw new HttpError(400, 'Approving and sending drafts requires WhatsApp Cloud API mode.');
    }
    const secret = (secretSnap.data() ?? {}) as Partial<WhatsAppSecretDoc>;
    const text = typeof body.text === 'string' && body.text.trim() ? body.text.trim() : draft.text;
    const { waMessageId } = await sendWhatsAppCloudTextMessage({
      phoneNumberId: String(brand.whatsapp?.phoneNumberId || ''),
      accessToken: String(secret.accessToken || ''),
      toPhone: draft.toPhone,
      text,
    });
    const chatRef = brandWaChatRef(brandId, draft.chatId);
    await outSnap.ref.update({ status: 'sent', text, approvedBy: user.uid, waMessageId, sentAt: now, updatedAt: now });
    await chatRef.collection('messages').doc(waMessageId).set({
      id: waMessageId,
      chatId: chatRef.id,
      brandId,
      by: 'staff_app',
      text,
      ts: now,
      waMessageId,
      sentByUid: user.uid,
    });
    await chatRef.set(
      {
        lastText: text.slice(0, 200),
        lastMessageBy: 'staff',
        lastMessageAt: now,
        lastStaffAt: now,
        stage: 'quoted',
        unread: 0,
        draftsWaiting: FieldValue.increment(-1),
        updatedAt: now,
      },
      { merge: true },
    );
    return { status: 200, json: { ok: true, waMessageId, status: 'sent' } };
  }

  if (action === 'wa-mark-done') {
    await requireAction(authHeader, 'wa_reply', brandId);
    const chatId = String(body.chatId || '').trim();
    const status = body.status === 'open' ? 'open' : 'done';
    if (!chatId) throw new HttpError(400, 'chatId is required.');
    const chatRef = brandWaChatRef(brandId, chatId);
    const snap = await chatRef.get();
    if (!snap.exists) throw new HttpError(404, 'Chat not found.');
    if (snap.data()?.brandId !== brandId) throw new HttpError(403, 'Chat belongs to another brand.');
    await chatRef.update({
      status,
      stage: status === 'done' ? 'closed' : 'unanswered',
      unread: 0,
      updatedAt: new Date().toISOString(),
    });
    return { status: 200, json: { ok: true, status } };
  }

  if (action === 'wa-clear-data') {
    await requireAction(authHeader, 'wa_manage', brandId);
    const chatId = typeof body.chatId === 'string' ? body.chatId.trim() : '';
    if (chatId) {
      const chatRef = brandWaChatRef(brandId, chatId);
      const snap = await chatRef.get();
      if (snap.exists && snap.data()?.brandId !== brandId) throw new HttpError(403, 'Chat belongs to another brand.');
      const msgs = await chatRef.collection('messages').get();
      for (const m of msgs.docs) await m.ref.delete();
      await chatRef.delete().catch(() => {});
      return { status: 200, json: { ok: true, deletedChatId: chatRef.id } };
    }
    await brandWaReportRef(brandId, 'latest').delete().catch(() => {});
    return { status: 200, json: { ok: true, clearedReport: true } };
  }

  return null;
}

/** Handles inbound WhatsApp Cloud API verification (GET) and webhook events + auto-chatbot (POST). */
export async function handleWhatsAppWebhookRequest(req: {
  method: string;
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  body: unknown;
  rawBody?: Buffer | string;
}): Promise<{ status: number; body: unknown; rawText?: string }> {
  if (req.method === 'GET') {
    const mode = String(req.query['hub.mode'] || '');
    const token = String(req.query['hub.verify_token'] || '');
    const challenge = String(req.query['hub.challenge'] || '');
    if (mode !== 'subscribe' || !token || !challenge) {
      return { status: 400, body: { error: 'Invalid webhook verification query.' } };
    }
    const brands = await db().collection('brands').where('whatsapp.mode', '==', 'cloud_api').get();
    for (const b of brands.docs) {
      const sec = (await db().doc(`brands/${b.id}/integrationSecrets/whatsapp`).get()).data() as
        | Partial<WhatsAppSecretDoc>
        | undefined;
      if (timingSafeTokenEqual(token, sec?.verifyToken)) {
        return { status: 200, body: challenge, rawText: challenge };
      }
    }
    return { status: 403, body: { error: 'Verification token mismatch.' } };
  }

  if (req.method !== 'POST') {
    return { status: 405, body: { error: 'Method not allowed.' } };
  }

  const parsed = parseWhatsAppCloudWebhook(req.body);
  if (parsed.length === 0) {
    return { status: 200, body: { ok: true, processed: 0 } };
  }

  const phoneNumberId = parsed[0].phoneNumberId;
  const brandSnap = (await db().collection('brands').where('whatsapp.phoneNumberId', '==', phoneNumberId).limit(1).get()).docs[0];
  if (!brandSnap) {
    return { status: 200, body: { ok: true, ignored: 'unknown_phone_number_id' } };
  }
  const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
  if (brand.whatsapp?.mode !== 'cloud_api') {
    return { status: 200, body: { ok: true, ignored: 'cloud_api_disabled' } };
  }

  const secretDoc = ((await db().doc(`brands/${brand.id}/integrationSecrets/whatsapp`).get()).data() ??
    {}) as Partial<WhatsAppSecretDoc>;
  const sigHeader = String(req.headers['x-hub-signature-256'] || '');
  const rawPayload = req.rawBody ?? JSON.stringify(req.body || {});
  if (secretDoc.appSecret && !verifyMetaWebhookSignature(rawPayload, sigHeader, secretDoc.appSecret)) {
    return { status: 403, body: { error: 'Invalid X-Hub-Signature-256.' } };
  }

  let processed = 0;
  for (const msg of parsed) {
    const chatRef = brandWaChatRef(brand.id, msg.fromPhone);
    const chatId = chatRef.id;
    const msgRef = chatRef.collection('messages').doc(msg.waMessageId);
    if ((await msgRef.get()).exists) continue;
    processed += 1;

    await msgRef.set({
      id: msg.waMessageId,
      chatId,
      brandId: brand.id,
      by: 'customer',
      text: msg.text,
      ts: msg.tsIso,
      waMessageId: msg.waMessageId,
    });

    const prevChat = (await chatRef.get()).data() as
      | { lastStaffAt?: string; status?: string; aiMode?: string; lastAfterHoursDay?: string; customerType?: string }
      | undefined;

    await chatRef.set(
      {
        id: chatId,
        brandId: brand.id,
        source: 'cloud_api',
        customerName: msg.customerName,
        phone: `+${msg.fromPhone}`,
        chatJid: `${msg.fromPhone}@s.whatsapp.net`,
        label: 'enquiry',
        customerType: prevChat?.customerType || 'new_enquiry',
        stage: prevChat?.customerType === 'student' ? 'student_active' : 'unanswered',
        lastText: msg.text.slice(0, 200),
        lastMessageBy: 'customer',
        lastMessageAt: msg.tsIso,
        lastCustomerAt: msg.tsIso,
        ...(msg.referral?.sourceId ? { adId: msg.referral.sourceId } : {}),
        ...(msg.referral?.headline ? { adTitle: msg.referral.headline } : {}),
        ...(msg.referral?.sourceType ? { referralSourceType: msg.referral.sourceType } : {}),
        ...(msg.referral?.sourceUrl ? { referralUrl: msg.referral.sourceUrl } : {}),
        unread: FieldValue.increment(1),
        status: 'open',
        updatedAt: msg.tsIso,
      },
      { merge: true },
    );

    await upsertWhatsAppEnquiry(brand, {
      customerName: msg.customerName,
      phone: msg.fromPhone,
      message: msg.text,
      source: 'whatsapp_cloud',
      referral: msg.referral,
    }).catch(() => undefined);

    const cfg = brand.whatsapp;
    const chatbotMode = cfg?.chatbotMode ?? 'draft_only';
    if (chatbotMode === 'off' || prevChat?.aiMode === 'off') continue;

    const cooldownHours = cfg?.autoReplyCooldownHours ?? 4;
    if (prevChat?.lastStaffAt && Date.now() - Date.parse(prevChat.lastStaffAt) < cooldownHours * 3_600_000) {
      continue;
    }

    const nowIso = new Date().toISOString();
    const todayKey = istDayAndTime(nowIso)?.dateKey || nowIso.slice(0, 10);
    const inHours = isWithinWorkingHoursIst(nowIso, cfg?.workingHoursStart, cfg?.workingHoursEnd);

    if (!inHours && cfg?.afterHoursMessage?.trim() && prevChat?.lastAfterHoursDay !== todayKey && secretDoc.accessToken) {
      try {
        const sent = await sendWhatsAppCloudTextMessage({
          phoneNumberId,
          accessToken: secretDoc.accessToken,
          toPhone: msg.fromPhone,
          text: cfg.afterHoursMessage.trim(),
        });
        await chatRef.collection('messages').doc(sent.waMessageId).set({
          id: sent.waMessageId,
          chatId,
          brandId: brand.id,
          by: 'ai',
          text: cfg.afterHoursMessage.trim(),
          ts: nowIso,
          waMessageId: sent.waMessageId,
          aiReason: 'After-hours auto acknowledgment',
        });
        await chatRef.update({ lastAfterHoursDay: todayKey, lastText: cfg.afterHoursMessage.trim().slice(0, 200) });
      } catch {
        // Non-fatal: still queue draft below.
      }
    }

    const recentSnap = await chatRef.collection('messages').orderBy('ts', 'desc').limit(10).get();
    const history = recentSnap.docs
      .reverse()
      .map((d) => `${d.data().by === 'customer' ? 'Customer' : 'Staff'}: ${maskPiiForLlm(String(d.data().text || ''))}`);

    const { geminiApiKey, nvidiaApiKey } = await loadCloudLlmKeys(brand.id);
    let intent: WhatsAppChatIntent = 'other';
    let safe = false;
    let reply = '';
    let reason = 'Queued for staff review.';

    if (geminiApiKey || nvidiaApiKey) {
      const prompt = [
        `You reply to customers on WhatsApp for "${brand.name}" (${brand.industryLabel}, ${brand.website || 'no website'}).`,
        `Approved Fact Sheet (ONLY use facts & numbers listed here):\n${(cfg?.factSheet || 'No verified numbers provided.').slice(0, 3500)}`,
        'Rules: match the customer language/script; be warm and brief (1-3 sentences); if unsure or asked about fees/discounts/admissions/complaints, set safe=false and draft a helpful reply referencing staff confirmation.',
        `Conversation:\n${history.join('\n')}`,
        'Return ONLY raw JSON: {"intent":"greeting|course_info|timings_location|fees|discount|admission|complaint|other","safe":true,"reply":"...","reason":"..."}',
      ].join('\n\n');

      const ai = await generateStructuredJsonWithCloudFallback<{
        intent?: string;
        safe?: boolean;
        reply?: string;
        reason?: string;
      }>(prompt, { geminiApiKey, nvidiaApiKey, temperature: 0.25, maxTokens: 700 }).catch(() => null);

      if (ai?.data?.reply) {
        intent = VALID_INTENTS.includes(ai.data.intent as WhatsAppChatIntent)
          ? (ai.data.intent as WhatsAppChatIntent)
          : 'other';
        safe = Boolean(ai.data.safe);
        reply = String(ai.data.reply).trim().slice(0, 1000);
        reason = String(ai.data.reason || 'AI suggested reply').slice(0, 200);
      }
    }

    if (!reply) {
      reply = `Hello ${msg.customerName}, thank you for contacting ${brand.name}! Our counsellor will review your message and reply shortly.`;
      intent = 'other';
      safe = false;
      reason = 'Default draft awaiting staff confirmation.';
    }

    const guard = evaluateChatbotReplyGuard({
      intent,
      safe,
      reply,
      factSheet: cfg?.factSheet || '',
    });

    const canAutoSend =
      chatbotMode === 'auto_safe' &&
      prevChat?.aiMode !== 'draft_only' &&
      inHours &&
      guard.allowAutoSend &&
      Boolean(secretDoc.accessToken);

    if (canAutoSend && secretDoc.accessToken) {
      try {
        const sent = await sendWhatsAppCloudTextMessage({
          phoneNumberId,
          accessToken: secretDoc.accessToken,
          toPhone: msg.fromPhone,
          text: reply,
        });
        await chatRef.collection('messages').doc(sent.waMessageId).set({
          id: sent.waMessageId,
          chatId,
          brandId: brand.id,
          by: 'ai',
          text: reply,
          ts: nowIso,
          waMessageId: sent.waMessageId,
          aiReason: guard.reason,
        });
        await chatRef.update({ lastText: reply.slice(0, 200), lastMessageBy: 'ai', lastMessageAt: nowIso, updatedAt: nowIso });
        continue;
      } catch (err) {
        reason = `Auto-send failed (${err instanceof Error ? err.message.slice(0, 80) : 'network'}); saved as draft.`;
      }
    }

    const outboxId = `wa-draft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await brandWaOutboxRef(brand.id, outboxId).set({
      id: outboxId,
      brandId: brand.id,
      chatId,
      toPhone: `+${msg.fromPhone}`,
      customerName: msg.customerName,
      text: reply,
      status: 'draft',
      origin: 'ai_draft',
      intent,
      aiReason: guard.allowAutoSend ? reason : guard.reason,
      createdBy: 'ai_chatbot',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await chatRef.update({ draftsWaiting: FieldValue.increment(1), updatedAt: nowIso });
  }

  return { status: 200, body: { ok: true, processed } };
}
