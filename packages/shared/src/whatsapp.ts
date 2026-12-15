export type WhatsAppMode = 'none' | 'scanner_readonly' | 'cloud_api';
export type WhatsAppChatbotMode = 'off' | 'draft_only' | 'auto_safe';
export type WhatsAppCustomerType = 'new_enquiry' | 'repeat_customer' | 'student';
export type WhatsAppFollowUpStage =
  | 'unanswered'
  | 'quoted'
  | 'follow_up_due'
  | 'student_active'
  | 'converted'
  | 'closed';
export type WhatsAppChatIntent =
  | 'greeting'
  | 'course_info'
  | 'timings_location'
  | 'fees'
  | 'discount'
  | 'admission'
  | 'complaint'
  | 'other';

export interface WhatsAppBusinessMarkers {
  enquiry: string[];
  student: string[];
}

export const DEFAULT_WA_BUSINESS_MARKERS: WhatsAppBusinessMarkers = {
  enquiry: ['enq', 'enquiry'],
  student: ['student', 'citylight', 'city light', 'vesu', 'pal'],
};

export interface BrandWhatsAppConfig {
  mode: WhatsAppMode;
  personalFilter?: boolean;
  businessMarkers?: WhatsAppBusinessMarkers;
  blockedPhones?: string[];
  linkedScannerPhone?: string;
  lastScannerReportAt?: string;
  phoneNumberId?: string;
  wabaId?: string;
  displayPhone?: string;
  chatbotMode?: WhatsAppChatbotMode;
  factSheet?: string;
  workingHoursStart?: string;
  workingHoursEnd?: string;
  afterHoursMessage?: string;
  dailyCap?: number;
  autoReplyCooldownHours?: number;
  configured?: boolean;
  lastFour?: string;
  verifyTokenLastFour?: string;
  appSecretConfigured?: boolean;
  hasMcpToken?: boolean;
  mcpTokenLastFour?: string;
  scannerState?: string;
  updatedAt?: string;
}

export interface WhatsAppThread {
  id: string;
  brandId: string;
  source: 'cloud_api' | 'scanner';
  customerName: string;
  phone: string;
  chatJid: string;
  label: 'new' | 'enquiry' | 'student';
  customerType?: WhatsAppCustomerType;
  stage?: WhatsAppFollowUpStage;
  priority?: 'high' | 'normal' | 'low';
  nextFollowUpAt?: string;
  assignedToUid?: string;
  notes?: string;
  matchedKeywords?: string[];
  adTitle?: string;
  lastText: string;
  lastMessageBy?: 'customer' | 'staff' | 'ai';
  lastMessageAt: string;
  lastCustomerAt?: string;
  lastStaffAt?: string;
  unread: number;
  status: 'open' | 'done';
  draftsWaiting: number;
  aiMode?: 'default' | 'draft_only' | 'off';
  updatedAt: string;
}

export interface WhatsAppSessionState {
  brandId: string;
  state: string;
  linkedNumber?: string | null;
  qrDataUrl?: string | null;
  pairingCode?: string | null;
  syncedChats?: number;
  lastSyncAt?: string;
  lastError?: string | null;
  updatedAt: string;
}

export interface WhatsAppMessage {
  id: string;
  chatId: string;
  brandId: string;
  by: 'customer' | 'staff_app' | 'staff_phone' | 'ai';
  text: string;
  ts: string;
  waMessageId?: string;
  sentByUid?: string;
  aiReason?: string;
}

export interface WhatsAppOutboxItem {
  id: string;
  brandId: string;
  chatId: string;
  toPhone: string;
  customerName: string;
  text: string;
  status: 'draft' | 'sent' | 'failed' | 'discarded';
  origin: 'ai_draft' | 'staff';
  intent?: WhatsAppChatIntent;
  aiReason?: string;
  createdBy: string;
  approvedBy?: string;
  waMessageId?: string;
  sentAt?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppReportWorkItem {
  phone: string;
  name: string;
  summary: string;
  lastMessageAt: string;
}

export interface WhatsAppReportPendingItem {
  phone: string;
  name: string;
  label: 'new' | 'enquiry' | 'student';
  customerMessage: string;
  waitingSince: string;
  priority: 'high' | 'normal';
}

export interface WhatsAppReportTodoItem {
  title: string;
  detail: string;
  phone?: string;
  priority: 'high' | 'normal';
}

export interface WhatsAppReportReplySuggestion {
  phone: string;
  name: string;
  customerMessage: string;
  draftReply: string;
  needsHumanCheck: boolean;
  reason: string;
}

export interface WhatsAppActionReport {
  id: string;
  brandId: string;
  generatedAt: string;
  sourceType: 'whatsapp_mcp' | 'uploaded_chats' | 'cloud_sync';
  totals: {
    scannedChats: number;
    filteredPersonal: number;
    enquiryCount: number;
    workDoneCount: number;
    pendingCount: number;
    followUpDueCount?: number;
  };
  workDone: WhatsAppReportWorkItem[];
  pendingWork: WhatsAppReportPendingItem[];
  followUpsDue?: WhatsAppReportPendingItem[];
  whatToDo: WhatsAppReportTodoItem[];
  suggestedReplies: WhatsAppReportReplySuggestion[];
}

export interface ScannerChatInput {
  phone: string;
  name?: string;
  lastMessage?: string;
  lastMessageBy?: 'customer' | 'staff';
  lastMessageAt?: string;
  matchedKeywords?: string[];
  adTitle?: string;
  isGroup?: boolean;
  messages?: { by: 'customer' | 'staff'; text: string; ts?: string }[];
}

const SAFE_AUTO_INTENTS: ReadonlySet<WhatsAppChatIntent> = new Set([
  'greeting',
  'course_info',
  'timings_location',
]);

const FEE_OR_PROMO_RE = /(₹|\$|rs\.?\b|\binr\b|\bfee\b|\bfees\b|\bdiscount\b|\boffer\b|%|\brupee|\blakh\b|\bprice\b)/i;

/** Normalizes Devanagari and Gujarati digits into ASCII 0-9 before checking numeric claims. */
export function normalizeDigitsForGuard(text: string): string {
  return String(text || '')
    .replace(/[\u0966-\u096F]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/[\u0AE6-\u0AEF]/g, (c) => String(c.charCodeAt(0) - 0x0ae6));
}

/** Strips personal phone numbers (8+ digits) and email addresses before sending chat context to LLMs. */
export function maskPiiForLlm(text: string): string {
  return String(text || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d\s\-()]{6,}\d)/g, (match) => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 8 ? '[phone]' : match;
    });
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesMarkerWord(savedName: string, markers: readonly string[], allowSubstring = false): boolean {
  const clean = savedName.trim();
  if (!clean) return false;
  const cleanLower = clean.toLowerCase();
  return markers.some((raw) => {
    const marker = raw.trim();
    if (!marker) return false;
    if (allowSubstring && marker.length >= 3) {
      return cleanLower.includes(marker.toLowerCase());
    }
    // Matches whole words or delimiter/digit-suffixed tags ("Enq-DA", "Enq2026", "Vesu"), never "Gopal" or "Palak".
    const rx = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(marker)}(?:$|[^a-z])`, 'i');
    return rx.test(clean);
  });
}

export function normalizePhoneDigits(phone: string): string {
  return String(phone || '').replace(/\D/g, '');
}

/** Classifies a WhatsApp contact using block list + business markers so personal contacts never leave the PC. */
export function classifyScannerContact(
  input: { name?: string; phone?: string; isGroup?: boolean },
  cfg?: Pick<BrandWhatsAppConfig, 'personalFilter' | 'businessMarkers' | 'blockedPhones'>,
): { allowed: true; label: 'new' | 'enquiry' | 'student' } | { allowed: false; reason: 'blocked' | 'group' | 'personal' } {
  if (input.isGroup) return { allowed: false, reason: 'group' };

  const targetDigits = normalizePhoneDigits(input.phone || '');
  const blocked = (cfg?.blockedPhones ?? []).map(normalizePhoneDigits).filter(Boolean);
  if (targetDigits && blocked.some((b) => targetDigits === b || targetDigits.endsWith(b) || b.endsWith(targetDigits))) {
    return { allowed: false, reason: 'blocked' };
  }

  const name = String(input.name || '').trim();
  const isUnknownOrPhoneOnly = !name || /^\+?[\d\s\-()]+$/.test(name);
  if (isUnknownOrPhoneOnly) {
    return { allowed: true, label: 'new' };
  }

  const markers = cfg?.businessMarkers ?? DEFAULT_WA_BUSINESS_MARKERS;
  if (matchesMarkerWord(name, markers.enquiry, true)) {
    return { allowed: true, label: 'enquiry' };
  }
  if (matchesMarkerWord(name, markers.student, false)) {
    return { allowed: true, label: 'student' };
  }
  if (cfg?.personalFilter !== false) {
    return { allowed: false, reason: 'personal' };
  }
  return { allowed: true, label: 'enquiry' };
}

/**
 * Code guard on Cloud API auto-replies: only safe general answers containing fact-sheet numbers may auto-send.
 * Fees, discounts, admissions, complaints, or any unverified numbers always stay staff drafts.
 */
export function evaluateChatbotReplyGuard(params: {
  intent: WhatsAppChatIntent;
  safe: boolean;
  reply: string;
  factSheet: string;
}): { allowAutoSend: boolean; reason: string } {
  const reply = normalizeDigitsForGuard(params.reply).trim();
  if (!reply) return { allowAutoSend: false, reason: 'Empty reply generated.' };
  if (!params.safe) return { allowAutoSend: false, reason: 'Model flagged reply as needing staff review.' };
  if (!SAFE_AUTO_INTENTS.has(params.intent)) {
    return { allowAutoSend: false, reason: `Intent "${params.intent}" always requires staff approval.` };
  }
  if (FEE_OR_PROMO_RE.test(reply)) {
    return { allowAutoSend: false, reason: 'Pricing, fee, or discount terms require staff approval.' };
  }
  const sheetNorm = normalizeDigitsForGuard(params.factSheet || '');
  const sheetNumbers = new Set(sheetNorm.match(/\d+(?:\.\d+)?/g) ?? []);
  const replyNumbers = reply.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const num of replyNumbers) {
    if (!sheetNumbers.has(num)) {
      return { allowAutoSend: false, reason: `Number "${num}" is not present word-for-word in the fact sheet.` };
    }
  }
  return { allowAutoSend: true, reason: 'Safe intent backed by approved fact sheet.' };
}

/** Deterministic fallback for Scanner Mode action reports when no LLM key is configured or offline. */
export function buildScannerActionReportFallback(params: {
  brandId: string;
  brandName: string;
  website?: string;
  chats: readonly ScannerChatInput[];
  cfg?: Pick<BrandWhatsAppConfig, 'personalFilter' | 'businessMarkers' | 'blockedPhones'>;
  nowIso?: string;
  sourceType?: 'whatsapp_mcp' | 'uploaded_chats' | 'cloud_sync';
}): WhatsAppActionReport {
  const nowIso = params.nowIso ?? new Date().toISOString();
  let filteredPersonal = 0;
  let enquiryCount = 0;
  const workDone: WhatsAppReportWorkItem[] = [];
  const pendingWork: WhatsAppReportPendingItem[] = [];
  const followUpsDue: WhatsAppReportPendingItem[] = [];
  const whatToDo: WhatsAppReportTodoItem[] = [];
  const suggestedReplies: WhatsAppReportReplySuggestion[] = [];
  const staleCutoffMs = Date.parse(nowIso) - 24 * 3_600_000;

  for (const chat of params.chats) {
    const check = classifyScannerContact({ name: chat.name, phone: chat.phone, isGroup: chat.isGroup }, params.cfg);
    if (!check.allowed) {
      filteredPersonal += 1;
      continue;
    }
    if (check.label === 'enquiry' || check.label === 'new') enquiryCount += 1;

    const msgs = Array.isArray(chat.messages) ? chat.messages : [];
    const lastMsg = msgs[msgs.length - 1];
    const lastBy = chat.lastMessageBy ?? lastMsg?.by ?? 'customer';
    const lastText = String(chat.lastMessage ?? lastMsg?.text ?? '').trim() || 'No message preview';
    const lastAt = String(chat.lastMessageAt ?? lastMsg?.ts ?? nowIso);
    const displayName = String(chat.name || '').trim() || chat.phone;
    const parsedTs = Date.parse(lastAt);

    if (lastBy === 'staff') {
      workDone.push({
        phone: chat.phone,
        name: displayName,
        summary: `Replied: ${lastText.slice(0, 120)}`,
        lastMessageAt: lastAt,
      });
      if ((check.label === 'enquiry' || check.label === 'new') && Number.isFinite(parsedTs) && parsedTs <= staleCutoffMs) {
        followUpsDue.push({
          phone: chat.phone,
          name: displayName,
          label: check.label,
          customerMessage: lastText.slice(0, 220),
          waitingSince: lastAt,
          priority: 'normal',
        });
      }
      continue;
    }

    const asksFee = FEE_OR_PROMO_RE.test(lastText) || /fee|cost|price|join|admit|admission/i.test(lastText);
    const priority = asksFee || Boolean(chat.adTitle) || (chat.matchedKeywords?.length ?? 0) > 0 ? 'high' : 'normal';
    pendingWork.push({
      phone: chat.phone,
      name: displayName,
      label: check.label,
      customerMessage: lastText.slice(0, 220),
      waitingSince: lastAt,
      priority,
    });
    whatToDo.push({
      title: asksFee ? `Share fee & batch details with ${displayName}` : `Reply to ${displayName}`,
      detail: chat.adTitle
        ? `Inbound from ad "${chat.adTitle}". Review question and send reply from WhatsApp.`
        : `Customer waiting since ${lastAt.slice(0, 10)}. Copy suggested reply and respond on phone.`,
      phone: chat.phone,
      priority,
    });
    const kwNote = chat.matchedKeywords?.length ? ` on ${chat.matchedKeywords.slice(0, 2).join(', ')}` : '';
    const siteHint = params.website ? ` You can also check details at ${params.website}.` : '';
    suggestedReplies.push({
      phone: chat.phone,
      name: displayName,
      customerMessage: lastText.slice(0, 220),
      draftReply: asksFee
        ? `Hello ${displayName}, thank you for contacting ${params.brandName}${kwNote}! Our team is happy to share the exact batch timings and fee options — which centre or preferred timing works best for you?`
        : `Hello ${displayName}, thanks for reaching out to ${params.brandName}${kwNote}! Happy to help you get started.${siteHint} Would you like to book a quick demo or counselling slot?`,
      needsHumanCheck: asksFee,
      reason: asksFee ? 'Customer asked about fees/admission — verify before sending.' : 'General enquiry follow-up.',
    });
  }

  if (whatToDo.length === 0) {
    whatToDo.push({
      title: 'All scanned business chats are caught up',
      detail: 'No unanswered enquiry chats are waiting right now.',
      priority: 'normal',
    });
  }

  return {
    id: params.brandId,
    brandId: params.brandId,
    generatedAt: nowIso,
    sourceType: params.sourceType ?? 'whatsapp_mcp',
    totals: {
      scannedChats: params.chats.length,
      filteredPersonal,
      enquiryCount,
      workDoneCount: workDone.length,
      pendingCount: pendingWork.length,
      followUpDueCount: followUpsDue.length,
    },
    workDone,
    pendingWork,
    followUpsDue,
    whatToDo,
    suggestedReplies,
  };
}
