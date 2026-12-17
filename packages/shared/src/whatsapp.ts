export type WhatsAppMode = 'none' | 'scanner_readonly' | 'cloud_api';
export type WhatsAppChatbotMode = 'off' | 'draft_only' | 'auto_safe';
export type WhatsAppCustomerType = 'new_enquiry' | 'repeat_customer' | 'student' | 'personal';
export type WhatsAppFollowUpStep = 1 | 2 | 3 | 4;
export type WhatsAppFollowUpStage =
  | 'unanswered'
  | 'followup_1'
  | 'followup_2'
  | 'followup_3'
  | 'followup_4'
  | 'quoted'
  | 'follow_up_due'
  | 'student_active'
  | 'converted'
  | 'closed';

export interface WhatsAppFollowUpTemplates {
  brochure?: string;
  followUp2?: string;
  followUp3?: string;
  followUp4?: string;
}
export type WhatsAppUnsavedCategory = 'enquiry' | 'marketing' | 'other';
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

export type WhatsAppSimpleLabel =
  | 'inquiry'
  | 'follow_up_1'
  | 'follow_up_2'
  | 'follow_up_3'
  | 'student'
  | 'marketing'
  | 'personal'
  | 'other';

export const WHATSAPP_SIMPLE_LABEL_META: Record<
  WhatsAppSimpleLabel,
  { title: string; badgeClass: string; activePillClass: string }
> = {
  inquiry: { title: 'Inquiry', badgeClass: 'bg-amber-100 text-amber-900', activePillClass: 'bg-amber-700 text-white' },
  follow_up_1: { title: 'Follow-up 1', badgeClass: 'bg-sky-100 text-sky-900', activePillClass: 'bg-sky-800 text-white' },
  follow_up_2: { title: 'Follow-up 2', badgeClass: 'bg-indigo-100 text-indigo-900', activePillClass: 'bg-indigo-800 text-white' },
  follow_up_3: { title: 'Follow-up 3', badgeClass: 'bg-violet-100 text-violet-900', activePillClass: 'bg-violet-800 text-white' },
  student: { title: 'Student', badgeClass: 'bg-teal-100 text-teal-900', activePillClass: 'bg-teal-800 text-white' },
  marketing: { title: 'Marketing', badgeClass: 'bg-purple-100 text-purple-900', activePillClass: 'bg-purple-800 text-white' },
  personal: { title: 'Personal', badgeClass: 'bg-rose-100 text-rose-900', activePillClass: 'bg-rose-800 text-white' },
  other: { title: 'Others', badgeClass: 'bg-slate-200 text-slate-800', activePillClass: 'bg-slate-700 text-white' },
};

export const DEFAULT_WA_BUSINESS_MARKERS: WhatsAppBusinessMarkers = {
  enquiry: ['enq', 'enquir', 'inquir'],
  student: ['student', 'students', 'citylight', 'city light', 'vesu', 'pal'],
};

/**
 * Returns `true` when a thread is Personal (`label === 'personal'` OR an already-saved phonebook contact
 * lacking business/student words: `inquiry`, `enq`, `enquiry`, `Vesu`, `Citylight`, `Pal`, `student`, `students`).
 */
export function isPersonalContactNameHidden(
  target?:
    | string
    | null
    | {
        customerName?: string | null;
        name?: string | null;
        pushName?: string | null;
        isSavedContact?: boolean;
        isSavedEnq?: boolean;
        label?: string | null;
        manualCategory?: boolean;
      },
  businessMarkers?: Partial<WhatsAppBusinessMarkers>,
): boolean {
  const obj = target && typeof target === 'object' ? target : null;
  if (obj?.label === 'personal') return true;
  if (obj?.manualCategory === true && obj?.label && obj.label !== 'personal') return false;
  const clean = String(obj ? obj.customerName ?? obj.name ?? '' : target ?? '').trim();
  if (!clean) return false;
  if (/^\+?[\d\s\-()]+$/.test(clean) || clean.startsWith('WhatsApp User ')) return false;

  if (obj) {
    if (obj.isSavedContact === false) return false;
    const cleanPush = String(obj.pushName || '').trim();
    if (
      obj.isSavedContact === undefined &&
      obj.isSavedEnq !== true &&
      obj.label !== 'student' &&
      cleanPush &&
      cleanPush === clean
    ) {
      return false;
    }
  }

  if (!businessMarkers) {
    if (/enq|enquir|inquir|vesu|city\s*light|students?/i.test(clean)) return false;
  } else if (/enq|enquir|inquir/i.test(clean)) {
    return false;
  }
  const enqMarkers = businessMarkers?.enquiry ?? DEFAULT_WA_BUSINESS_MARKERS.enquiry;
  const studentMarkers = businessMarkers?.student ?? DEFAULT_WA_BUSINESS_MARKERS.student;
  if (matchesMarkerWord(clean, enqMarkers, true)) return false;
  if (matchesMarkerWord(clean, studentMarkers, false)) return false;
  return true;
}

export interface BrandWhatsAppConfig {
  mode: WhatsAppMode;
  personalFilter?: boolean;
  businessMarkers?: WhatsAppBusinessMarkers;
  labelTitles?: Partial<Record<WhatsAppSimpleLabel, string>>;
  enquiryKeywords?: string[];
  marketingKeywords?: string[];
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
  messagesPerChat?: 1 | 5 | 10 | 20;
  maxChatsPerSync?: number;
  includeMedia?: boolean;
  followUpTemplates?: WhatsAppFollowUpTemplates;
  updatedAt?: string;
}

export interface WhatsAppThread {
  id: string;
  brandId: string;
  source: 'cloud_api' | 'scanner';
  customerName: string;
  pushName?: string;
  isSavedContact?: boolean;
  phone: string;
  chatJid: string;
  label:
    | 'new'
    | 'enquiry'
    | 'inquiry'
    | 'follow_up_1'
    | 'follow_up_2'
    | 'follow_up_3'
    | 'marketing'
    | 'personal'
    | 'other'
    | 'student';
  isSavedEnq?: boolean;
  manualCategory?: boolean;
  matchedFollowUpStep?: WhatsAppFollowUpStep;
  followUpStep?: WhatsAppFollowUpStep;
  staffReplyCount?: number;
  customerType?: WhatsAppCustomerType;
  stage?: WhatsAppFollowUpStage;
  priority?: 'high' | 'normal' | 'low';
  nextFollowUpAt?: string;
  assignedToUid?: string;
  notes?: string;
  matchedKeywords?: string[];
  adId?: string;
  adTitle?: string;
  referralSourceType?: string;
  referralUrl?: string;
  lastText: string;
  lastMessageBy?: 'customer' | 'staff' | 'ai';
  lastMessageAt: string;
  lastCustomerAt?: string;
  lastStaffAt?: string;
  unread: number;
  status: 'open' | 'done';
  draftsWaiting: number;
  aiMode?: 'default' | 'draft_only' | 'off';
  accountId?: string;
  accountLabel?: string;
  accountPhone?: string;
  updatedAt: string;
}

export interface WhatsAppAccountSummary {
  id: string;
  brandId: string;
  label: string;
  mode: WhatsAppMode;
  state?: string;
  linkedNumber?: string | null;
  lastLinkedNumber?: string | null;
  displayPhone?: string;
  phoneNumberId?: string;
  wabaId?: string;
  qrDataUrl?: string | null;
  pairingCode?: string | null;
  syncedChats?: number;
  lastSyncAt?: string;
  lastError?: string | null;
  configured?: boolean;
  lastFour?: string;
  updatedAt: string;
}

export interface WhatsAppSessionState {
  brandId: string;
  accountId?: string;
  accountLabel?: string;
  state: string;
  linkedNumber?: string | null;
  lastLinkedNumber?: string | null;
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
  accountId?: string;
  accountLabel?: string;
  accountPhone?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio' | 'document';
  mediaMime?: string;
  mediaFileName?: string;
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
  accountId?: string;
  accountLabel?: string;
  accountPhone?: string;
}

export interface WhatsAppReportPendingItem {
  phone: string;
  name: string;
  label: 'new' | 'enquiry' | 'student';
  customerMessage: string;
  waitingSince: string;
  priority: 'high' | 'normal';
  accountId?: string;
  accountLabel?: string;
  accountPhone?: string;
}

export interface WhatsAppReportTodoItem {
  title: string;
  detail: string;
  phone?: string;
  priority: 'high' | 'normal';
  accountId?: string;
  accountPhone?: string;
}

export interface WhatsAppReportReplySuggestion {
  phone: string;
  name: string;
  customerMessage: string;
  draftReply: string;
  needsHumanCheck: boolean;
  reason: string;
  lastMessageAt?: string;
  accountId?: string;
  accountLabel?: string;
  accountPhone?: string;
}

export interface WhatsAppReportCompactLead {
  chatId: string;
  phone: string;
  name: string;
  accountId?: string;
  accountLabel?: string;
  accountPhone?: string;
  isUnsaved?: boolean;
  step: WhatsAppFollowUpStep;
  stage: WhatsAppFollowUpStage;
  lastBy: 'customer' | 'staff' | 'ai';
  lastText: string;
  lastMessageAt: string;
  lastMessageIst: string;
  hoursWaiting?: number;
  adTitle?: string;
  topics?: string[];
}

export interface WhatsAppAdvancedReport extends WhatsAppActionReport {
  funnel?: {
    totalStoredChats: number;
    unsavedCount: number;
    unsavedEnquiryCount?: number;
    marketingCount?: number;
    otherCount?: number;
    savedEnqCount: number;
    studentCount: number;
    convertedCount: number;
    steps: { step1: number; step2: number; step3: number; step4: number };
    unansweredCount: number;
    urgent24hCount: number;
    waiting2to24hCount: number;
    freshUnder2hCount: number;
    followUpDueCount: number;
    repliedRatePct: number;
  };
  sla?: {
    avgFirstResponseMinutes: number | null;
    medianFirstResponseMinutes: number | null;
    sameHourReplyPct: number;
  };
  breakdowns?: {
    byAccount: {
      accountId: string;
      label: string;
      phone?: string;
      total: number;
      unsaved: number;
      savedEnq: number;
      unanswered: number;
      converted: number;
    }[];
    byTopic: { topic: string; count: number; unanswered: number; converted: number }[];
    byAd: { adTitle: string; count: number; unanswered: number; converted: number }[];
    byDay: { day: string; inbound: number; staffReplied: number; unsaved: number; savedEnq: number }[];
    byHourIst: { hour: string; count: number }[];
  };
  queues?: {
    unsavedTop: WhatsAppReportCompactLead[];
    step1Top: WhatsAppReportCompactLead[];
    step2Top: WhatsAppReportCompactLead[];
    step3Top: WhatsAppReportCompactLead[];
    step4Top: WhatsAppReportCompactLead[];
    urgentTop: WhatsAppReportCompactLead[];
  };
}
export interface WhatsAppActionReport {
  id: string;
  brandId: string;
  accountId?: string;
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
  pushName?: string;
  isSavedContact?: boolean;
  isSavedEnq?: boolean;
  label?: string;
  manualCategory?: boolean;
  lastMessage?: string;
  lastMessageBy?: 'customer' | 'staff';
  lastMessageAt?: string;
  matchedKeywords?: string[];
  adTitle?: string;
  isGroup?: boolean;
  accountId?: string;
  accountLabel?: string;
  accountPhone?: string;
  messages?: { by: 'customer' | 'staff'; text: string; ts?: string }[];
}

/** Formats an ISO timestamp cleanly in IST (`15 Dec 2026, 3:19 PM IST`) for WhatsApp inbox & reports. */
export function formatIstDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return `${new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d)} IST`;
  } catch {
    return String(iso).slice(0, 16).replace('T', ' ');
  }
}

export const FOLLOW_UP_STEP_LABELS: Record<WhatsAppFollowUpStep, string> = {
  1: '1 · Send Address & Brochure',
  2: '2 · Second Follow-Up',
  3: '3 · Third Follow-Up',
  4: '4 · Last Follow-Up',
};

export function defaultFollowUpTemplatesForBrand(brandName: string, website?: string): Required<WhatsAppFollowUpTemplates> {
  const siteNote = website ? ` Details: ${website}` : '';
  return {
    brochure: `Hello! Thank you for messaging ${brandName}. Please find our centre addresses & course brochure/catalog attached below.${siteNote} Let us know which course or branch you prefer!`,
    followUp2: `Hello! Just following up from ${brandName} — did you get a chance to check our brochure & batch details? Would you like to book a free demo class or visit?`,
    followUp3: `Hi from ${brandName}! Our upcoming batch seats are filling fast. Let us know your preferred timing (morning/evening) so our counsellor can guide you on fees & enrollment.`,
    followUp4: `Hello! This is our final follow-up from ${brandName}. Reply anytime if you would still like batch timings, fee structure, or counselling. Wishing you the best!`,
  };
}

/**
 * Segregates unsaved (no contact saved) WhatsApp threads into Enquiry (address / course shared),
 * Marketing (brochure / promotional image sent), or Other.
 */
export function classifyUnsavedChatCategory(input: {
  text?: string | null;
  mediaType?: string | null;
  adTitle?: string | null;
  prevLabel?: string | null;
}): WhatsAppUnsavedCategory {
  const hay = String(input.text || '').trim();
  const hasAddressOrCourseEnq =
    Boolean(input.adTitle) ||
    /maps\.app\.goo\.gl|google\.com\/maps|goo\.gl\/maps|\[location\]|citylight|city\s*light|\bvesu\b|\bpal\b|canal\s*road|high\s*street|navmalnagam|raj\s*victoria|agrasen\s*bhavan|futurevisioncomputers|nerdit\.in|\b(?:address|location|branch|centre|center|direction|directions|timing|timings|batch|course|courses|fees|fee|admission|syllabus|curriculum|demo\s*class|certificate|placement|internship|enquir(?:y|e))\b/i.test(
      hay,
    );
  if (hasAddressOrCourseEnq || input.prevLabel === 'enquiry') return 'enquiry';

  const media = String(input.mediaType || '').toLowerCase();
  const hasMarketingOrImage =
    media === 'image' ||
    media === 'document' ||
    media === 'video' ||
    /^\[(?:photo|image|video|document)\b/i.test(hay) ||
    /\b(?:brochure|catalog(?:ue)?|pamphlet|flyer|poster|leaflets?|promotional|promo\s*code|advertisement|marketing|festival\s*(?:offer|sale)|special\s*offer|limited\s*(?:period\s*)?offer|flat\s*\d+\s*%|discount\s*up\s*to|diwali\s*offer|new\s*collection|wholesale|franchise|dealership|bulk\s*sms|loan\s*offer|credit\s*card|insurance|real\s*estate|property)\b/i.test(
      hay,
    );
  if (hasMarketingOrImage || input.prevLabel === 'marketing') return 'marketing';

  return 'other';
}

function normalizeFollowUpCompare(text?: string | null): string {
  return String(text || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreFollowUpTemplateMatch(msgText: string, tplText?: string | null): number {
  const normTpl = normalizeFollowUpCompare(tplText);
  if (normTpl.length < 18) return 0;
  const normMsg = normalizeFollowUpCompare(msgText);
  if (!normMsg) return 0;
  const coreA = normTpl.slice(0, 56).trim();
  const coreB = normTpl.length > 75 ? normTpl.slice(24, 76).trim() : '';
  if (coreA.length >= 22 && normMsg.includes(coreA)) return 1.0;
  if (coreB.length >= 22 && normMsg.includes(coreB)) return 0.95;
  const tplWords = Array.from(new Set(normTpl.split(' ').filter((w) => w.length >= 4)));
  const msgSet = new Set(normMsg.split(' ').filter((w) => w.length >= 4));
  if (tplWords.length >= 6 && msgSet.size > 0) {
    let hits = 0;
    for (const w of tplWords) if (msgSet.has(w)) hits += 1;
    const union = new Set([...tplWords, ...msgSet]).size;
    const jaccard = union > 0 ? hits / union : 0;
    const recall = hits / tplWords.length;
    if (recall >= 0.78 && jaccard >= 0.55) return recall * 0.9;
  }
  return 0;
}

/**
 * Checks message text against brand follow-up / brochure templates:
 * - Step 1: only address / brochure / maps link shared
 * - Step 2 / 3 / 4: matches the respective follow-up template
 */
export function detectFollowUpStepFromText(
  text?: string | null,
  templates?: Partial<WhatsAppFollowUpTemplates>,
): WhatsAppFollowUpStep | null {
  const msg = String(text || '').trim();
  if (!msg) return null;

  const tplCandidates: [WhatsAppFollowUpStep, number][] = [
    [4, scoreFollowUpTemplateMatch(msg, templates?.followUp4)],
    [3, scoreFollowUpTemplateMatch(msg, templates?.followUp3)],
    [2, scoreFollowUpTemplateMatch(msg, templates?.followUp2)],
    [1, scoreFollowUpTemplateMatch(msg, templates?.brochure)],
  ];
  tplCandidates.sort((a, b) => b[1] - a[1]);
  if (tplCandidates[0][1] >= 0.7) {
    return tplCandidates[0][0];
  }

  if (
    /\b(?:final\s*follow[\s-]*up|last\s*follow[\s-]*up|decided\s*to\s*join\s*the\s*course|still\s*like\s*batch\s*timings)\b/i.test(
      msg,
    ) ||
    (/\bfriendly\s*reminder\b/i.test(msg) && /\b(?:course|enquir)\b/i.test(msg))
  ) {
    return 4;
  }

  if (
    /\b(?:facing\s*any\s*difficulty\s*in\s*joining|3rd\s*follow[\s-]*up|third\s*follow[\s-]*up|seats\s*are\s*filling\s*fast|help\s*with\s*the\s*enrollment)\b/i.test(
      msg,
    )
  ) {
    return 3;
  }

  if (
    /\b(?:update\s*regarding\s*joining|2nd\s*follow[\s-]*up|second\s*follow[\s-]*up|did\s*you\s*get\s*a\s*chance\s*to\s*check\s*our\s*brochure)\b/i.test(
      msg,
    ) ||
    (/\bjust\s*following\s*up\b/i.test(msg) && /\b(?:brochure|batch|course)\b/i.test(msg))
  ) {
    return 2;
  }

  if (
    /maps\.app\.goo\.gl|google\.com\/maps|goo\.gl\/maps|\[location\]|citylight\s*center|pal\s*adajan\s*center|vesu\s*center|navmalnagam|raj\s*victoria|high\s*street\s*,?\s*canal\s*road|\b(?:centre\s*addresses?|course\s*brochure)\b/i.test(
      msg,
    )
  ) {
    return 1;
  }

  return null;
}

export function getBrandSimpleLabelTitle(
  label: WhatsAppSimpleLabel,
  cfg?: Pick<BrandWhatsAppConfig, 'labelTitles'> | null,
): string {
  const custom = cfg?.labelTitles?.[label];
  if (typeof custom === 'string' && custom.trim()) return custom.trim();
  return WHATSAPP_SIMPLE_LABEL_META[label].title;
}

const FACT_SHEET_STOPWORDS = new Set([
  'about', 'after', 'also', 'and', 'any', 'are', 'available', 'batch', 'best', 'brand', 'call',
  'centre', 'centres', 'center', 'centers', 'check', 'contact', 'details', 'for', 'from', 'have',
  'help', 'here', 'hours', 'into', 'just', 'like', 'location', 'more', 'near', 'need', 'our',
  'please', 'price', 'send', 'share', 'store', 'surat', 'that', 'their', 'them', 'then', 'there',
  'these', 'this', 'time', 'timings', 'today', 'visit', 'want', 'whatsapp', 'when', 'where', 'which',
  'will', 'with', 'work', 'working', 'your', 'monday', 'saturday', 'sunday',
]);

/**
 * Derives per-brand label titles, phonebook contact markers, and inquiry keywords
 * directly from a brand's own Fact Sheet + metadata so non-institute brands
 * (sarees, apparel, retail, SaaS, etc.) never inherit Future Vision's labels.
 */
export function deriveWhatsAppClassificationFromFactSheet(input: {
  brandId?: string;
  brandName: string;
  factSheet?: string;
  aiSummary?: string;
  website?: string;
  cities?: readonly string[];
}): {
  labelTitles: Partial<Record<WhatsAppSimpleLabel, string>>;
  businessMarkers: WhatsAppBusinessMarkers;
  enquiryKeywords: string[];
  marketingKeywords: string[];
} {
  const corpus = [
    input.brandId || '',
    input.brandName || '',
    input.factSheet || '',
    input.aiSummary || '',
    ...(input.cities ?? []),
  ]
    .join(' ')
    .toLowerCase();

  const isEdu =
    /\b(?:future\s*vision|nerdit|course|courses|student|students|coaching|institute|academy|syllabus|curriculum|admission|python|tally|gst|data\s*analy|classroom)\b/i.test(
      corpus,
    );
  const isApparelRetail =
    /\b(?:akruti|shaurya|saree|sarees|lehenga|bridal|kurti|kurtis|dress|suit|fabric|textile|boutique|apparel|garment|ethnic|wedding|trouser|wholesale|showroom|store|cloth)\b/i.test(
      corpus,
    );

  const cityTokens = (input.cities ?? [])
    .map((c) => c.trim().toLowerCase())
    .filter((c) => c.length >= 3);

  const rawWords = `${input.factSheet || ''} ${input.aiSummary || ''}`
    .replace(/https?:\/\/\S+/gi, ' ')
    .toLowerCase()
    .split(/[^a-z0-9+]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !FACT_SHEET_STOPWORDS.has(w));

  const extractedFreq = new Map<string, number>();
  for (const w of rawWords) extractedFreq.set(w, (extractedFreq.get(w) ?? 0) + 1);
  const factKeywords = [...extractedFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 18)
    .map(([w]) => w);

  const marketingKeywords = [
    'brochure', 'pamphlet', 'flyer', 'sponsorship', 'hiring', 'job', 'dealership',
    'franchise', 'loan', 'insurance', 'real estate', 'bulk sms', 'promotion',
  ];

  if (isEdu) {
    return {
      labelTitles: {
        inquiry: 'Inquiry',
        follow_up_1: 'Follow-up 1',
        follow_up_2: 'Follow-up 2',
        follow_up_3: 'Follow-up 3',
        student: 'Student',
        marketing: 'Marketing',
        personal: 'Personal',
        other: 'Others',
      },
      businessMarkers: {
        enquiry: ['enq', 'enquir', 'inquir'],
        student: Array.from(new Set(['student', 'students', 'citylight', 'city light', 'vesu', 'pal', ...cityTokens])).slice(0, 12),
      },
      enquiryKeywords: Array.from(
        new Set(['course', 'fees', 'batch', 'admission', 'address', 'location', 'demo', ...factKeywords]),
      ).slice(0, 24),
      marketingKeywords,
    };
  }

  if (isApparelRetail) {
    return {
      labelTitles: {
        inquiry: 'Product Inquiry',
        follow_up_1: 'Follow-up 1',
        follow_up_2: 'Follow-up 2',
        follow_up_3: 'Follow-up 3',
        student: 'Customer / Buyer',
        marketing: 'Marketing',
        personal: 'Personal',
        other: 'Others',
      },
      businessMarkers: {
        enquiry: ['enq', 'inquiry', 'order', 'bride', 'bridal'],
        student: Array.from(new Set(['customer', 'buyer', 'client', 'vip', 'regular', 'retailer', ...cityTokens])).slice(0, 12),
      },
      enquiryKeywords: Array.from(
        new Set(['saree', 'sarees', 'lehenga', 'kurti', 'bridal', 'price', 'rate', 'catalog', 'catalogue', 'available', 'order', 'delivery', 'shipping', 'address', 'location', ...factKeywords]),
      ).slice(0, 24),
      marketingKeywords,
    };
  }

  return {
    labelTitles: {
      inquiry: 'Lead / Inquiry',
      follow_up_1: 'Follow-up 1',
      follow_up_2: 'Follow-up 2',
      follow_up_3: 'Follow-up 3',
      student: 'Active Client',
      marketing: 'Marketing',
      personal: 'Personal',
      other: 'Others',
    },
    businessMarkers: {
      enquiry: ['enq', 'inquiry', 'lead', 'demo'],
      student: Array.from(new Set(['client', 'customer', 'member', 'paid', ...cityTokens])).slice(0, 12),
    },
    enquiryKeywords: Array.from(
      new Set(['price', 'pricing', 'details', 'demo', 'address', 'location', 'available', ...factKeywords]),
    ).slice(0, 24),
    marketingKeywords,
  };
}

export function resolveSimpleWhatsAppLabel(
  thread: Partial<WhatsAppThread>,
  businessMarkers?: Partial<WhatsAppBusinessMarkers>,
): WhatsAppSimpleLabel {
  if (isPersonalContactNameHidden(thread, businessMarkers)) return 'personal';
  if (thread.manualCategory === true && thread.label) {
    if (thread.label === 'inquiry' || thread.label === 'enquiry') return 'inquiry';
    if (thread.label === 'follow_up_1') return 'follow_up_1';
    if (thread.label === 'follow_up_2') return 'follow_up_2';
    if (thread.label === 'follow_up_3') return 'follow_up_3';
    if (thread.label === 'student') return 'student';
    if (thread.label === 'marketing') return 'marketing';
    if (thread.label === 'personal') return 'personal';
    if (thread.label === 'other') return 'other';
  }
  const name = String(thread.customerName || '').trim();
  if (
    /student/i.test(name) ||
    thread.label === 'student' ||
    thread.customerType === 'student' ||
    thread.customerType === 'repeat_customer'
  ) {
    return 'student';
  }
  if (
    thread.label === 'follow_up_3' ||
    thread.matchedFollowUpStep === 4 ||
    thread.followUpStep === 4 ||
    thread.stage === 'followup_4'
  ) {
    return 'follow_up_3';
  }
  if (
    thread.label === 'follow_up_2' ||
    thread.matchedFollowUpStep === 3 ||
    thread.followUpStep === 3 ||
    thread.stage === 'followup_3'
  ) {
    return 'follow_up_2';
  }
  if (
    thread.label === 'follow_up_1' ||
    thread.matchedFollowUpStep === 2 ||
    thread.followUpStep === 2 ||
    thread.stage === 'followup_2'
  ) {
    return 'follow_up_1';
  }
  if (thread.label === 'marketing') return 'marketing';
  if (thread.label === 'other') return 'other';
  return 'inquiry';
}

/**
 * Classifies a full WhatsApp conversation intelligently into the 8 clean labels:
 * `inquiry` (includes brochure), `follow_up_1`, `follow_up_2`, `follow_up_3`,
 * `student`, `marketing`, `personal`, or `other`.
 */
export function classifyConversationIntelligently(input: {
  customerName?: string | null;
  pushName?: string | null;
  isSavedContact?: boolean;
  customerType?: string | null;
  stage?: string | null;
  adTitle?: string | null;
  businessMarkers?: Partial<WhatsAppBusinessMarkers>;
  templates?: Partial<WhatsAppFollowUpTemplates>;
  messages?: readonly { by?: string; text?: string | null; mediaType?: string | null }[];
}): { label: WhatsAppSimpleLabel; matchedStep: WhatsAppFollowUpStep | null } {
  const name = String(input.customerName || '').trim();
  const isSaved = input.isSavedContact === true;

  // 1. Saved Student -> always converted student
  if (/student/i.test(name) || input.customerType === 'student' || input.stage === 'converted') {
    return { label: 'student', matchedStep: null };
  }
  const studentBoundaryMarkers = input.businessMarkers?.student ?? DEFAULT_WA_BUSINESS_MARKERS.student;
  const hasEnqInName = /enq|enquir|inquir/i.test(name);
  if (isSaved && !hasEnqInName && matchesMarkerWord(name, studentBoundaryMarkers, false)) {
    return { label: 'student', matchedStep: null };
  }

  const msgs = Array.isArray(input.messages) ? input.messages : [];
  let bestStep: WhatsAppFollowUpStep | null = null;
  let hasAddressOrBrochureSent = Boolean(input.adTitle);
  let hasInstituteCourseContext = hasEnqInName || Boolean(input.adTitle);
  let hasReceivedMarketing = false;
  let hasInformalChat = false;

  const COURSE_ENQ_RE =
    /maps\.app\.goo\.gl|google\.com\/maps|goo\.gl\/maps|\[location\]|\[WhatsApp Catalog|\[Catalog Product|citylight|city\s*light|\bvesu\b|\bpal\b|future\s*vision|futurevisioncomputers|nerdit\.in|\b(?:course|courses|python|tally|gst|data\s*analy|power\s*bi|tableau|excel|sql|graphic|canva|photoshop|illustrator|figma|ui\/ux|web\s*dev|full\s*stack|ccc|ms\s*office|ai\b|machine\s*learning|digital\s*marketing|seo\s*course|fees|fee\s*structure|batch|timings?|admission|demo\s*class|syllabus|curriculum|certificate|internship|address|location|brochure|enquir(?:y|e)|inquir(?:y|e))\b/i;

  const INBOUND_MARKETING_RE =
    /\b(?:brochure|catalog(?:ue)?|pamphlet|flyer|poster|leaflets?|promotional|promo\s*code|advertisement|marketing|sponsorship|hiring|we['’]?re\s*hiring|job\s*description|job\s*opening|partner\s*program|greetings\s*from|service\s*provider|valuers|podcast|negotiable|festival\s*(?:offer|sale)|special\s*offer|limited\s*(?:period\s*)?offer|flat\s*\d+\s*%|discount\s*up\s*to|new\s*collection|wholesale|franchise|dealership|bulk\s*sms|loan\s*offer|credit\s*card|insurance|real\s*estate|property|trip\s*for|tour\s*package|adventur)\b/i;

  const INFORMAL_PERSONAL_RE =
    /\b(?:ghar|mummy|papa|mom|dad|bhai|beta|didi|uncle|aunt|dinner|lunch|breakfast|khana|hahaha|hehe|aud\b|birthday|happy\s*birthday|anniversary|shaadi|wedding|party|picnic)\b/i;

  for (const m of msgs) {
    const text = String(m.text || '').trim();
    const byStaff = m.by === 'staff_phone' || m.by === 'staff' || m.by === 'ai';
    const media = String(m.mediaType || '').toLowerCase();

    const step = detectFollowUpStepFromText(text, input.templates);
    if (step && (bestStep === null || step > bestStep)) {
      bestStep = step;
    }
    if (step === 1 || (byStaff && /maps\.app\.goo\.gl|citylight|vesu|pal|future\s*vision|\[WhatsApp Catalog|\[Catalog Product|\baddress\b|\blocation\b/i.test(text))) {
      hasAddressOrBrochureSent = true;
    }
    if (COURSE_ENQ_RE.test(text)) {
      hasInstituteCourseContext = true;
    }
    if (!byStaff) {
      if (
        INBOUND_MARKETING_RE.test(text) ||
        (!hasInstituteCourseContext &&
          !hasAddressOrBrochureSent &&
          (media === 'image' || media === 'document' || media === 'video' || /^\[(?:photo|image|video|document)\b/i.test(text)))
      ) {
        hasReceivedMarketing = true;
      }
    }
    if (INFORMAL_PERSONAL_RE.test(text)) {
      hasInformalChat = true;
    }
  }

  // 2. Settings Follow-Up Templates -> Follow-up 3 / 2 / 1
  if (bestStep === 4) return { label: 'follow_up_3', matchedStep: 4 };
  if (bestStep === 3) return { label: 'follow_up_2', matchedStep: 3 };
  if (bestStep === 2) return { label: 'follow_up_1', matchedStep: 2 };

  // 3. Staff sent Brochure / Address OR customer asked about courses -> Inquiry (Brochure = Inquiry)
  if (hasAddressOrBrochureSent || bestStep === 1 || hasInstituteCourseContext) {
    return { label: 'inquiry', matchedStep: bestStep };
  }

  // 4. Saved contact without business marker words -> Personal (messages hidden!)
  if (isPersonalContactNameHidden({ customerName: name, pushName: input.pushName, isSavedContact: input.isSavedContact }, input.businessMarkers)) {
    return { label: 'personal', matchedStep: null };
  }

  // 5. Received marketing brochure / poster / offer without institute enquiry
  if (hasReceivedMarketing) {
    return { label: 'marketing', matchedStep: null };
  }

  // 6. Informal / family / long casual chat with zero institute context -> Personal
  if (hasInformalChat || msgs.length >= 6) {
    return { label: 'personal', matchedStep: null };
  }

  // 7. Unknown unverified contact / short unverified chat -> Others
  return { label: 'other', matchedStep: null };
}

/**
 * Resolves whether a WhatsApp thread is an Unsaved number (segregated into simple labels)
 * or a Saved ENQ inquiry, along with its active 4-step follow-up stage.
 */
export function resolveThreadFollowUpInfo(thread: Partial<WhatsAppThread>): {
  isUnsaved: boolean;
  isSavedEnq: boolean;
  category: 'enquiry' | 'marketing' | 'other' | 'student';
  step: WhatsAppFollowUpStep;
  stepLabel: string;
} {
  const name = String(thread.customerName || '').trim();
  const phoneDigits = String(thread.phone || '').replace(/\D/g, '');
  const nameDigits = name.replace(/\D/g, '');
  const nameIsPhoneOnly = !name || (phoneDigits.length >= 6 && nameDigits === phoneDigits) || /^\+?[\d\s\-()]+$/.test(name);
  const nameHasStudent = /student/i.test(name);
  const nameHasEnq = /enq/i.test(name);

  let isUnsaved = false;
  let isSavedEnq = false;
  let category: 'enquiry' | 'marketing' | 'other' | 'student' = 'enquiry';

  if (nameHasStudent || thread.label === 'student' || thread.customerType === 'student' || thread.customerType === 'repeat_customer') {
    isSavedEnq = false;
    isUnsaved = false;
    category = 'student';
  } else if (thread.label === 'marketing') {
    isSavedEnq = false;
    isUnsaved = thread.isSavedContact !== true;
    category = 'marketing';
  } else if (thread.label === 'other' || thread.label === 'personal') {
    isSavedEnq = false;
    isUnsaved = thread.isSavedContact !== true;
    category = 'other';
  } else if (thread.isSavedEnq === true || nameHasEnq) {
    isSavedEnq = true;
    isUnsaved = false;
    category = 'enquiry';
  } else if ((thread.label === 'enquiry' || thread.label === 'inquiry') && thread.isSavedEnq !== false && !nameIsPhoneOnly && thread.isSavedContact === true) {
    isSavedEnq = true;
    isUnsaved = false;
    category = 'enquiry';
  } else {
    isUnsaved = true;
    isSavedEnq = false;
    category = 'enquiry';
  }

  let step: WhatsAppFollowUpStep = 1;
  if (thread.label === 'follow_up_3') step = 4;
  else if (thread.label === 'follow_up_2') step = 3;
  else if (thread.label === 'follow_up_1') step = 2;
  else if (thread.followUpStep && [1, 2, 3, 4].includes(thread.followUpStep)) {
    step = thread.followUpStep;
  } else if (thread.stage === 'followup_1') step = 1;
  else if (thread.stage === 'followup_2') step = 2;
  else if (thread.stage === 'followup_3') step = 3;
  else if (thread.stage === 'followup_4') step = 4;
  else if (isUnsaved) {
    step = 1;
  } else {
    const replies = Number(thread.staffReplyCount ?? (thread.lastStaffAt ? 1 : 0));
    if (replies <= 0) step = 1;
    else if (replies === 1) step = 2;
    else if (replies === 2) step = 3;
    else step = 4;
  }

  return {
    isUnsaved,
    isSavedEnq,
    category,
    step,
    stepLabel: FOLLOW_UP_STEP_LABELS[step],
  };
}

/** Returns the right message template for a student: unsaved numbers ONLY get Step 1 Address + Brochure. */
export function suggestedFollowUpMessageForThread(
  brandName: string,
  website: string | undefined,
  cfg: Pick<BrandWhatsAppConfig, 'followUpTemplates'> | undefined,
  thread: Partial<WhatsAppThread>,
): { step: WhatsAppFollowUpStep; stepLabel: string; text: string } {
  const defaults = defaultFollowUpTemplatesForBrand(brandName, website);
  const custom = cfg?.followUpTemplates;
  const info = resolveThreadFollowUpInfo(thread);
  const effectiveStep: WhatsAppFollowUpStep = info.isUnsaved ? 1 : info.step;
  const text =
    effectiveStep === 1
      ? custom?.brochure?.trim() || defaults.brochure
      : effectiveStep === 2
        ? custom?.followUp2?.trim() || defaults.followUp2
        : effectiveStep === 3
          ? custom?.followUp3?.trim() || defaults.followUp3
          : custom?.followUp4?.trim() || defaults.followUp4;
  return {
    step: effectiveStep,
    stepLabel: FOLLOW_UP_STEP_LABELS[effectiveStep],
    text,
  };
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
  if (/student/i.test(name) || matchesMarkerWord(name, markers.student, false)) {
    return { allowed: true, label: 'student' };
  }
  if (matchesMarkerWord(name, markers.enquiry, true)) {
    return { allowed: true, label: 'enquiry' };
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
    if (chat.label === 'personal') {
      filteredPersonal += 1;
      continue;
    }
    const manualNonPersonal = Boolean(chat.manualCategory && chat.label && chat.label !== 'personal');
    const isUnsavedPushOnly =
      chat.isSavedContact === false ||
      (chat.isSavedContact === undefined &&
        chat.isSavedEnq !== true &&
        chat.label !== 'student' &&
        Boolean(chat.pushName) &&
        String(chat.pushName).trim() === String(chat.name || '').trim());
    const check = classifyScannerContact(
      { name: isUnsavedPushOnly ? '' : chat.name, phone: chat.phone, isGroup: chat.isGroup },
      params.cfg,
    );
    if (!check.allowed && !manualNonPersonal) {
      filteredPersonal += 1;
      continue;
    }
    const safeCheckLabel: 'new' | 'enquiry' | 'student' = check.allowed
      ? check.label
      : manualNonPersonal && chat.label === 'student'
        ? 'student'
        : 'new';
    if (safeCheckLabel === 'enquiry' || safeCheckLabel === 'new') enquiryCount += 1;

    const msgs = Array.isArray(chat.messages) ? chat.messages : [];
    const lastMsg = msgs[msgs.length - 1];
    const lastBy = chat.lastMessageBy ?? lastMsg?.by ?? 'customer';
    const lastTextRaw = String(chat.lastMessage ?? lastMsg?.text ?? '').trim() || 'No message preview';
    const hidePersonalMsgs = isPersonalContactNameHidden(chat, params.cfg?.businessMarkers);
    const lastText = hidePersonalMsgs ? 'Personal contact — messages hidden' : lastTextRaw;
    const lastAt = String(chat.lastMessageAt ?? lastMsg?.ts ?? nowIso);
    const displayName = String(chat.name || '').trim() || chat.phone;
    const parsedTs = Date.parse(lastAt);

    if (lastBy === 'staff') {
      workDone.push({
        phone: chat.phone,
        name: displayName,
        summary: hidePersonalMsgs ? 'Personal contact — messages hidden' : `Replied: ${lastText.slice(0, 120)}`,
        lastMessageAt: lastAt,
        ...(chat.accountId ? { accountId: chat.accountId } : {}),
        ...(chat.accountLabel ? { accountLabel: chat.accountLabel } : {}),
        ...(chat.accountPhone ? { accountPhone: chat.accountPhone } : {}),
      });
      if ((safeCheckLabel === 'enquiry' || safeCheckLabel === 'new') && Number.isFinite(parsedTs) && parsedTs <= staleCutoffMs) {
        followUpsDue.push({
          phone: chat.phone,
          name: displayName,
          label: safeCheckLabel,
          customerMessage: lastText.slice(0, 220),
          waitingSince: lastAt,
          priority: 'normal',
          ...(chat.accountId ? { accountId: chat.accountId } : {}),
          ...(chat.accountLabel ? { accountLabel: chat.accountLabel } : {}),
          ...(chat.accountPhone ? { accountPhone: chat.accountPhone } : {}),
        });
      }
      continue;
    }

    const asksFee = FEE_OR_PROMO_RE.test(lastText) || /fee|cost|price|join|admit|admission/i.test(lastText);
    const priority = asksFee || Boolean(chat.adTitle) || (chat.matchedKeywords?.length ?? 0) > 0 ? 'high' : 'normal';
    pendingWork.push({
      phone: chat.phone,
      name: displayName,
      label: safeCheckLabel,
      customerMessage: lastText.slice(0, 220),
      waitingSince: lastAt,
      priority,
      ...(chat.accountId ? { accountId: chat.accountId } : {}),
      ...(chat.accountLabel ? { accountLabel: chat.accountLabel } : {}),
      ...(chat.accountPhone ? { accountPhone: chat.accountPhone } : {}),
    });
    whatToDo.push({
      title: asksFee ? `Share fee & batch details with ${displayName}` : `Reply to ${displayName}`,
      detail: chat.adTitle
        ? `Inbound from ad "${chat.adTitle}". Review question and send reply from WhatsApp.`
        : `Customer waiting since ${formatIstDateTime(lastAt)}. Copy suggested reply and respond on phone.`,
      phone: chat.phone,
      priority,
      ...(chat.accountId ? { accountId: chat.accountId } : {}),
      ...(chat.accountPhone ? { accountPhone: chat.accountPhone } : {}),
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
      lastMessageAt: lastAt,
      ...(chat.accountId ? { accountId: chat.accountId } : {}),
      ...(chat.accountLabel ? { accountLabel: chat.accountLabel } : {}),
      ...(chat.accountPhone ? { accountPhone: chat.accountPhone } : {}),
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

const TOPIC_RULES: readonly { topic: string; pattern: RegExp }[] = [
  { topic: 'Data Analysis', pattern: /\b(data\s*analy|power\s*bi|tableau|looker|mis|dashboard)\b/i },
  { topic: 'Python', pattern: /\b(python|django|flask|fastapi|pandas|numpy)\b/i },
  { topic: 'AI / ML', pattern: /\b(ai|artificial\s*intel|machine\s*learning|ml|chatgpt|gemini|prompt|agent|automation)\b/i },
  { topic: 'Full Stack / Web', pattern: /\b(full\s*stack|web\s*dev|react|node|javascript|html|css|mern|frontend|backend)\b/i },
  { topic: 'Excel & SQL', pattern: /\b(excel|vlookup|sql|mysql|postgres|database)\b/i },
  { topic: 'Tally & GST', pattern: /\b(tally|gst|accounting|tds|payroll)\b/i },
  { topic: 'Digital Marketing', pattern: /\b(digital\s*market|seo|meta\s*ads|google\s*ads|social\s*media|reels)\b/i },
  { topic: 'Graphic / UI Design', pattern: /\b(graphic|photoshop|illustrator|figma|ui\/ux|canva|coreldraw)\b/i },
  { topic: 'CCC / Basic IT', pattern: /\b(ccc|basic\s*computer|ms\s*office|typing)\b/i },
  { topic: 'Fees / Discount', pattern: /\b(fee|fees|cost|price|charges|discount|installment|emi)\b|₹/i },
  { topic: 'Demo / Timings', pattern: /\b(demo|trial|timing|batch|morning|evening|weekend|syllabus|brochure|address|location)\b/i },
];

/** Extracts standardized course/intent tags from WhatsApp message text & ad title with zero LLM tokens. */
export function detectThreadTopics(text?: string, adTitle?: string): string[] {
  const hay = `${text || ''}\n${adTitle || ''}`.trim();
  if (!hay) return [];
  const hits: string[] = [];
  for (const rule of TOPIC_RULES) {
    if (rule.pattern.test(hay)) hits.push(rule.topic);
  }
  return hits;
}

/** Builds a persistent, pre-aggregated WhatsApp CRM report stored in Firestore to eliminate repeat full-chat scans & save LLM tokens. */
export function buildAdvancedWhatsAppReport(params: {
  brandId: string;
  brandName: string;
  website?: string;
  accountFilter?: string;
  threads: readonly Partial<WhatsAppThread>[];
  cfg?: Pick<BrandWhatsAppConfig, 'personalFilter' | 'businessMarkers' | 'blockedPhones' | 'followUpTemplates'>;
  nowIso?: string;
  sourceType?: 'whatsapp_mcp' | 'uploaded_chats' | 'cloud_sync';
}): WhatsAppAdvancedReport {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const sorted = [...params.threads].sort((a, b) =>
    String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')),
  );

  const base = buildScannerActionReportFallback({
    brandId: params.brandId,
    brandName: params.brandName,
    website: params.website,
    cfg: params.cfg,
    nowIso,
    sourceType: params.sourceType ?? 'cloud_sync',
    chats: sorted.map((t) => ({
      phone: String(t.phone || ''),
      name: t.customerName ? String(t.customerName) : undefined,
      ...(t.pushName ? { pushName: String(t.pushName) } : {}),
      ...(typeof t.isSavedContact === 'boolean' ? { isSavedContact: t.isSavedContact } : {}),
      ...(typeof t.isSavedEnq === 'boolean' ? { isSavedEnq: t.isSavedEnq } : {}),
      ...(t.label ? { label: t.label } : {}),
      ...(typeof t.manualCategory === 'boolean' ? { manualCategory: t.manualCategory } : {}),
      lastMessage: t.lastText ? String(t.lastText) : undefined,
      lastMessageBy: t.lastMessageBy === 'customer' ? 'customer' : 'staff',
      lastMessageAt: t.lastMessageAt ? String(t.lastMessageAt) : undefined,
      adTitle: t.adTitle ? String(t.adTitle) : undefined,
      matchedKeywords: Array.isArray(t.matchedKeywords) ? t.matchedKeywords : undefined,
      accountId: t.accountId ? String(t.accountId) : undefined,
      accountLabel: t.accountLabel ? String(t.accountLabel) : undefined,
      accountPhone: t.accountPhone ? String(t.accountPhone) : undefined,
    })),
  });

  let unsavedCount = 0;
  let unsavedEnquiryCount = 0;
  let marketingCount = 0;
  let otherCount = 0;
  let savedEnqCount = 0;
  let studentCount = 0;
  let convertedCount = 0;
  let unansweredCount = 0;
  let urgent24hCount = 0;
  let waiting2to24hCount = 0;
  let freshUnder2hCount = 0;
  let followUpDueCount = 0;
  let repliedCount = 0;
  const steps = { step1: 0, step2: 0, step3: 0, step4: 0 };

  const frtMinutes: number[] = [];
  const accountMap = new Map<string, { accountId: string; label: string; phone?: string; total: number; unsaved: number; savedEnq: number; unanswered: number; converted: number }>();
  const topicMap = new Map<string, { topic: string; count: number; unanswered: number; converted: number }>();
  const adMap = new Map<string, { adTitle: string; count: number; unanswered: number; converted: number }>();
  const dayMap = new Map<string, { day: string; inbound: number; staffReplied: number; unsaved: number; savedEnq: number }>();
  const hourMap = new Map<string, number>();

  const unsavedTop: WhatsAppReportCompactLead[] = [];
  const step1Top: WhatsAppReportCompactLead[] = [];
  const step2Top: WhatsAppReportCompactLead[] = [];
  const step3Top: WhatsAppReportCompactLead[] = [];
  const step4Top: WhatsAppReportCompactLead[] = [];
  const urgentTop: WhatsAppReportCompactLead[] = [];

  for (const t of sorted) {
    const info = resolveThreadFollowUpInfo(t);
    const stage = (t.stage || (info.isUnsaved ? 'unanswered' : `followup_${info.step}`)) as WhatsAppFollowUpStage;
    const isConverted = stage === 'converted';
    const isClosed = stage === 'closed';
    const isWaitingCustomer = t.lastMessageBy === 'customer' && t.status !== 'done' && !isConverted && !isClosed;
    const custAt = String(t.lastCustomerAt || t.lastMessageAt || '');
    const custMs = Date.parse(custAt);
    const hoursWaiting = isWaitingCustomer && Number.isFinite(custMs) ? Math.max(0, Math.round((nowMs - custMs) / 3_600_000)) : 0;

    if (info.isUnsaved) {
      unsavedCount += 1;
      if (info.category === 'marketing') marketingCount += 1;
      else if (info.category === 'other') otherCount += 1;
      else unsavedEnquiryCount += 1;
    } else if (info.isSavedEnq) savedEnqCount += 1;
    else studentCount += 1;
    if (isConverted) convertedCount += 1;

    if (t.lastStaffAt) repliedCount += 1;
    if (t.lastCustomerAt && t.lastStaffAt) {
      const cMs = Date.parse(String(t.lastCustomerAt));
      const sMs = Date.parse(String(t.lastStaffAt));
      if (Number.isFinite(cMs) && Number.isFinite(sMs) && sMs >= cMs && sMs - cMs <= 14 * 86_400_000) {
        frtMinutes.push(Math.round((sMs - cMs) / 60_000));
      }
    }

    if (isWaitingCustomer) {
      unansweredCount += 1;
      if (hoursWaiting >= 24) urgent24hCount += 1;
      else if (hoursWaiting >= 2) waiting2to24hCount += 1;
      else freshUnder2hCount += 1;
    }

    const isFollowUpDue =
      stage === 'follow_up_due' ||
      ((t.lastMessageBy === 'staff' || stage === 'quoted') &&
        Boolean(t.lastStaffAt) &&
        nowMs - Date.parse(String(t.lastStaffAt)) >= 24 * 3_600_000 &&
        !isConverted &&
        !isClosed);
    if (isFollowUpDue) followUpDueCount += 1;

    if (!isConverted && !isClosed) {
      if (info.step === 1) steps.step1 += 1;
      else if (info.step === 2) steps.step2 += 1;
      else if (info.step === 3) steps.step3 += 1;
      else steps.step4 += 1;
    }

    const accId = String(t.accountId || 'default');
    const accEntry = accountMap.get(accId) ?? {
      accountId: accId,
      label: String(t.accountLabel || t.accountPhone || (accId === 'default' ? 'Primary Number' : accId)),
      phone: t.accountPhone ? String(t.accountPhone) : undefined,
      total: 0,
      unsaved: 0,
      savedEnq: 0,
      unanswered: 0,
      converted: 0,
    };
    accEntry.total += 1;
    if (info.isUnsaved) accEntry.unsaved += 1;
    if (info.isSavedEnq) accEntry.savedEnq += 1;
    if (isWaitingCustomer) accEntry.unanswered += 1;
    if (isConverted) accEntry.converted += 1;
    accountMap.set(accId, accEntry);

    const topics = Array.from(
      new Set([
        ...(Array.isArray(t.matchedKeywords) ? t.matchedKeywords : []),
        ...detectThreadTopics(t.lastText, t.adTitle),
      ]),
    );
    for (const tp of topics) {
      const cur = topicMap.get(tp) ?? { topic: tp, count: 0, unanswered: 0, converted: 0 };
      cur.count += 1;
      if (isWaitingCustomer) cur.unanswered += 1;
      if (isConverted) cur.converted += 1;
      topicMap.set(tp, cur);
    }

    if (t.adTitle) {
      const adKey = String(t.adTitle).trim().slice(0, 100);
      const cur = adMap.get(adKey) ?? { adTitle: adKey, count: 0, unanswered: 0, converted: 0 };
      cur.count += 1;
      if (isWaitingCustomer) cur.unanswered += 1;
      if (isConverted) cur.converted += 1;
      adMap.set(adKey, cur);
    }

    const dMs = Date.parse(String(t.lastMessageAt || ''));
    if (Number.isFinite(dMs)) {
      const istDate = new Date(dMs + 330 * 60_000);
      const dateKey = istDate.toISOString().slice(0, 10);
      const dEntry = dayMap.get(dateKey) ?? { day: dateKey, inbound: 0, staffReplied: 0, unsaved: 0, savedEnq: 0 };
      if (t.lastMessageBy === 'customer') dEntry.inbound += 1;
      else dEntry.staffReplied += 1;
      if (info.isUnsaved) dEntry.unsaved += 1;
      if (info.isSavedEnq) dEntry.savedEnq += 1;
      dayMap.set(dateKey, dEntry);

      const hKey = `${String(istDate.getUTCHours()).padStart(2, '0')}:00`;
      hourMap.set(hKey, (hourMap.get(hKey) ?? 0) + 1);
    }

    const compact: WhatsAppReportCompactLead = {
      chatId: String(t.id || t.phone || ''),
      phone: String(t.phone || ''),
      name: String(t.customerName || t.phone || ''),
      ...(t.accountId ? { accountId: String(t.accountId) } : {}),
      ...(t.accountLabel ? { accountLabel: String(t.accountLabel) } : {}),
      ...(t.accountPhone ? { accountPhone: String(t.accountPhone) } : {}),
      isUnsaved: info.isUnsaved,
      step: info.step,
      stage,
      lastBy: t.lastMessageBy === 'customer' ? 'customer' : t.lastMessageBy === 'ai' ? 'ai' : 'staff',
      lastText: String(t.lastText || '').slice(0, 120),
      lastMessageAt: String(t.lastMessageAt || ''),
      lastMessageIst: formatIstDateTime(String(t.lastMessageAt || '')),
      ...(isWaitingCustomer ? { hoursWaiting } : {}),
      ...(t.adTitle ? { adTitle: String(t.adTitle).slice(0, 80) } : {}),
      ...(topics.length > 0 ? { topics: topics.slice(0, 4) } : {}),
    };

    if (info.isUnsaved && !isConverted && !isClosed && unsavedTop.length < 50) unsavedTop.push(compact);
    if (!isConverted && !isClosed) {
      if (info.isSavedEnq && info.step === 1 && step1Top.length < 30) step1Top.push(compact);
      if (info.isSavedEnq && info.step === 2 && step2Top.length < 30) step2Top.push(compact);
      if (info.isSavedEnq && info.step === 3 && step3Top.length < 30) step3Top.push(compact);
      if (info.isSavedEnq && info.step === 4 && step4Top.length < 30) step4Top.push(compact);
    }
    if (isWaitingCustomer && urgentTop.length < 30) urgentTop.push(compact);
  }

  frtMinutes.sort((a, b) => a - b);
  const avgFrt = frtMinutes.length > 0 ? Math.round(frtMinutes.reduce((s, n) => s + n, 0) / frtMinutes.length) : null;
  const medianFrt = frtMinutes.length > 0 ? frtMinutes[Math.floor(frtMinutes.length / 2)] : null;
  const sameHourPct =
    frtMinutes.length > 0 ? Math.round((frtMinutes.filter((m) => m <= 60).length / frtMinutes.length) * 100) : 0;

  return {
    ...base,
    id: params.accountFilter && params.accountFilter !== 'all' ? `latest__${params.accountFilter}` : 'latest',
    accountId: params.accountFilter,
    totals: {
      ...base.totals,
      followUpDueCount: Math.max(base.totals.followUpDueCount ?? 0, followUpDueCount),
    },
    funnel: {
      totalStoredChats: sorted.length,
      unsavedCount,
      unsavedEnquiryCount,
      marketingCount,
      otherCount,
      savedEnqCount,
      studentCount,
      convertedCount,
      steps,
      unansweredCount,
      urgent24hCount,
      waiting2to24hCount,
      freshUnder2hCount,
      followUpDueCount,
      repliedRatePct: sorted.length > 0 ? Math.round((repliedCount / sorted.length) * 100) : 0,
    },
    sla: {
      avgFirstResponseMinutes: avgFrt,
      medianFirstResponseMinutes: medianFrt,
      sameHourReplyPct: sameHourPct,
    },
    breakdowns: {
      byAccount: [...accountMap.values()].sort((a, b) => b.total - a.total),
      byTopic: [...topicMap.values()].sort((a, b) => b.count - a.count).slice(0, 12),
      byAd: [...adMap.values()].sort((a, b) => b.count - a.count).slice(0, 12),
      byDay: [...dayMap.values()].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 14),
      byHourIst: [...hourMap.entries()]
        .map(([hour, count]) => ({ hour, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    },
    queues: {
      unsavedTop,
      step1Top,
      step2Top,
      step3Top,
      step4Top,
      urgentTop,
    },
  };
}

/** Answers specific user/AI questions directly from the cached DB report with tiny token usage. */
export function answerWhatsAppReportQuestion(
  report: WhatsAppAdvancedReport,
  params: {
    question?: string;
    intent?:
      | 'overview'
      | 'unsaved_to_save'
      | 'step_queue'
      | 'urgent_unanswered'
      | 'by_topic'
      | 'by_ad'
      | 'by_account'
      | 'response_sla';
    step?: WhatsAppFollowUpStep;
    limit?: number;
  } = {},
): { headline: string; summaryText: string; items: WhatsAppReportCompactLead[]; metrics?: Record<string, unknown> } {
  const limit = Math.min(Math.max(Number(params.limit || 12), 1), 30);
  const q = String(params.question || '').toLowerCase();
  const f = report.funnel;
  const qs = report.queues;

  let intent = params.intent;
  if (!intent) {
    if (/unsaved|not saved|unknown|save as enq|brochure only/.test(q)) intent = 'unsaved_to_save';
    else if (/step\s*[1-4]|follow[\s-]*up|2nd|3rd|last follow/.test(q)) intent = 'step_queue';
    else if (/urgent|unanswered|pending|waiting|reply/.test(q)) intent = 'urgent_unanswered';
    else if (/course|topic|keyword|python|data|tally|ai|fee/.test(q)) intent = 'by_topic';
    else if (/ad|campaign|meta|facebook|instagram/.test(q)) intent = 'by_ad';
    else if (/number|branch|vesu|citylight|pal|account/.test(q)) intent = 'by_account';
    else if (/sla|response time|speed|fast|hour/.test(q)) intent = 'response_sla';
    else intent = 'overview';
  }

  const formatRow = (r: WhatsAppReportCompactLead) =>
    `${r.phone} | ${r.name}${r.isUnsaved ? ' [UNSAVED]' : ` [S${r.step}]`} | ${r.lastMessageIst} | ${r.lastText.slice(0, 65)}`;

  if (intent === 'unsaved_to_save') {
    const items = (qs?.unsavedTop ?? []).slice(0, limit);
    return {
      headline: `Unsaved numbers to save as ENQ (send Address & Brochure only): ${f?.unsavedCount ?? items.length} total, showing ${items.length}`,
      summaryText: items.length ? items.map(formatRow).join('\n') : 'No unsaved numbers pending.',
      items,
      metrics: { unsavedCount: f?.unsavedCount ?? items.length },
    };
  }

  if (intent === 'step_queue') {
    const s: WhatsAppFollowUpStep =
      params.step ??
      (/4|last|final/.test(q) ? 4 : /3|third/.test(q) ? 3 : /2|second/.test(q) ? 2 : 1);
    const pool =
      s === 1 ? qs?.step1Top : s === 2 ? qs?.step2Top : s === 3 ? qs?.step3Top : qs?.step4Top;
    const items = (pool ?? []).slice(0, limit);
    return {
      headline: `${FOLLOW_UP_STEP_LABELS[s]} (${items.length} shown)`,
      summaryText: items.length ? items.map(formatRow).join('\n') : `No Saved ENQ students in Step ${s}.`,
      items,
      metrics: f?.steps,
    };
  }

  if (intent === 'urgent_unanswered') {
    const items = (qs?.urgentTop ?? []).slice(0, limit);
    return {
      headline: `Unanswered leads: ${f?.unansweredCount ?? report.totals.pendingCount} (${f?.urgent24hCount ?? 0} >24h urgent)`,
      summaryText: items.length ? items.map(formatRow).join('\n') : 'All leads answered!',
      items,
      metrics: { unanswered: f?.unansweredCount ?? report.totals.pendingCount, urgent24h: f?.urgent24hCount ?? 0 },
    };
  }

  if (intent === 'by_topic') {
    const rows = (report.breakdowns?.byTopic ?? []).slice(0, limit);
    return {
      headline: `Top enquiry topics (${rows.length})`,
      summaryText: rows.map((r) => `${r.topic}: ${r.count} total (${r.unanswered} unanswered, ${r.converted} converted)`).join('\n') || 'No topic tags yet.',
      items: [],
      metrics: { byTopic: rows },
    };
  }

  if (intent === 'by_ad') {
    const rows = (report.breakdowns?.byAd ?? []).slice(0, limit);
    return {
      headline: `Click-to-WhatsApp Ad performance (${rows.length})`,
      summaryText: rows.map((r) => `${r.adTitle}: ${r.count} leads (${r.unanswered} unanswered, ${r.converted} converted)`).join('\n') || 'No ad attribution tagged yet.',
      items: [],
      metrics: { byAd: rows },
    };
  }

  if (intent === 'by_account') {
    const rows = report.breakdowns?.byAccount ?? [];
    return {
      headline: `Per-number breakdown (${rows.length} connected numbers)`,
      summaryText: rows.map((a) => `${a.label}${a.phone ? ` (${a.phone})` : ''}: ${a.total} total | ${a.unsaved} unsaved | ${a.savedEnq} ENQ | ${a.unanswered} unanswered`).join('\n') || 'Single primary account.',
      items: [],
      metrics: { byAccount: rows },
    };
  }

  if (intent === 'response_sla') {
    return {
      headline: `Response SLA (cached report @ ${formatIstDateTime(report.generatedAt)})`,
      summaryText: [
        `Avg FRT: ${report.sla?.avgFirstResponseMinutes ?? '—'} min | Median FRT: ${report.sla?.medianFirstResponseMinutes ?? '—'} min | <=1h reply: ${report.sla?.sameHourReplyPct ?? 0}%`,
        `Unanswered: ${f?.unansweredCount ?? 0} (>24h: ${f?.urgent24hCount ?? 0}, 2-24h: ${f?.waiting2to24hCount ?? 0}, <2h: ${f?.freshUnder2hCount ?? 0})`,
      ].join('\n'),
      items: (qs?.urgentTop ?? []).slice(0, 5),
      metrics: { sla: report.sla, unanswered: f?.unansweredCount ?? 0 },
    };
  }

  return {
    headline: `${report.brandId} WhatsApp Summary (${formatIstDateTime(report.generatedAt)})`,
    summaryText: [
      `Stored: ${f?.totalStoredChats ?? report.totals.scannedChats} | Unsaved (Save as ENQ): ${f?.unsavedCount ?? 0} | Saved ENQ: ${f?.savedEnqCount ?? 0} | Students: ${f?.studentCount ?? 0} | Converted: ${f?.convertedCount ?? 0}`,
      `4-Step Queue: S1 Brochure=${f?.steps.step1 ?? 0}, S2=${f?.steps.step2 ?? 0}, S3=${f?.steps.step3 ?? 0}, S4=${f?.steps.step4 ?? 0}`,
      `Unanswered: ${f?.unansweredCount ?? report.totals.pendingCount} (>24h urgent: ${f?.urgent24hCount ?? 0}) | Reply Rate: ${f?.repliedRatePct ?? 0}%`,
    ].join('\n'),
    items: (qs?.urgentTop ?? []).slice(0, 5),
    metrics: { funnel: f, sla: report.sla },
  };
}
