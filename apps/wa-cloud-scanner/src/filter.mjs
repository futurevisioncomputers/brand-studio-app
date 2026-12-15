import { normalizeMessageContent } from '@whiskeysockets/baileys';

export const DEFAULT_WA_BUSINESS_MARKERS = {
  enquiry: ['enq', 'enquir', 'inquir'],
  student: ['student', 'students', 'citylight', 'city light', 'vesu', 'pal'],
};

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesMarkerWord(savedName, markers, allowSubstring = false) {
  const clean = String(savedName || '').trim();
  if (!clean) return false;
  const cleanLower = clean.toLowerCase();
  return markers.some((raw) => {
    const marker = String(raw || '').trim();
    if (!marker) return false;
    if (allowSubstring && marker.length >= 3) {
      return cleanLower.includes(marker.toLowerCase());
    }
    const rx = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(marker)}(?:$|[^a-z])`, 'i');
    return rx.test(clean);
  });
}

export function normalizePhoneDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

/**
 * Classifies a scanned WhatsApp contact per brand so personal/family/group chats never get stored in Firestore.
 * IMPORTANT: `input.savedName` / `input.name` should ONLY be the phonebook saved contact name — never `pushName`!
 */
export function classifyScannerContact(input, cfg) {
  if (input.isGroup) return { allowed: false, reason: 'group' };

  const targetDigits = normalizePhoneDigits(input.phone || '');
  const blocked = (cfg?.blockedPhones ?? []).map(normalizePhoneDigits).filter(Boolean);
  if (targetDigits && blocked.some((b) => targetDigits === b || targetDigits.endsWith(b) || b.endsWith(targetDigits))) {
    return { allowed: false, reason: 'blocked' };
  }

  const savedName = String(input.savedName !== undefined ? input.savedName : input.name || '').trim();
  const isUnknownOrPhoneOnly = !savedName || /^\+?[\d\s\-()]+$/.test(savedName);
  if (isUnknownOrPhoneOnly) {
    return { allowed: true, label: 'new' };
  }

  const hasCustomMarkers = Boolean(cfg?.businessMarkers?.student?.length);
  const markers = cfg?.businessMarkers ?? DEFAULT_WA_BUSINESS_MARKERS;
  const studentMarkers = markers.student ?? DEFAULT_WA_BUSINESS_MARKERS.student;
  if ((!hasCustomMarkers && /student/i.test(savedName)) || matchesMarkerWord(savedName, studentMarkers, false)) {
    return { allowed: true, label: 'student' };
  }
  if (matchesMarkerWord(savedName, markers.enquiry ?? DEFAULT_WA_BUSINESS_MARKERS.enquiry, true)) {
    return { allowed: true, label: 'enquiry' };
  }
  if (cfg?.personalFilter !== false) {
    return { allowed: false, reason: 'personal' };
  }
  return { allowed: true, label: 'enquiry' };
}

/**
 * Classifies an unsaved contact (`label: 'new'`) into:
 * - `'inquiry'`: brochure/address shared or brand product/course/fact-sheet enquiry
 * - `'marketing'`: received unsolicited brochure/flyer/offer/promo/hiring/sponsorship
 * - `'personal'`: informal/family casual chat
 * - `'other'`: unknown unverified message
 */
export function classifyUnsavedChatCategory(input = {}, filterCfg = null) {
  const hay = String(input.text || '').trim();
  const hayLower = hay.toLowerCase();
  const hasCatalogFromStaff = Boolean(input.fromMe) && /^\[(?:WhatsApp Catalog|Catalog Product|Catalog Order)\]/i.test(hay);
  const customEnqWords = Array.isArray(filterCfg?.enquiryKeywords)
    ? filterCfg.enquiryKeywords.map((w) => String(w || '').trim().toLowerCase()).filter((w) => w.length >= 2)
    : [];
  const customMktWords = Array.isArray(filterCfg?.marketingKeywords)
    ? filterCfg.marketingKeywords.map((w) => String(w || '').trim().toLowerCase()).filter((w) => w.length >= 2)
    : [];

  const matchesCustomEnquiry =
    customEnqWords.length > 0 && customEnqWords.some((kw) => hayLower.includes(kw));
  const matchesUniversalEnquiry =
    /maps\.app\.goo\.gl|google\.com\/maps|goo\.gl\/maps|\[location\]|\b(?:address|location|direction|directions|timing|timings|price|rate|catalog(?:ue)?|available|order|brochure|enquir(?:y|e)|inquir(?:y|e))\b/i.test(
      hay,
    );
  const matchesDefaultEduEnquiry =
    customEnqWords.length === 0 &&
    /citylight|city\s*light|\bvesu\b|\bpal\b|canal\s*road|high\s*street|navmalnagam|raj\s*victoria|agrasen\s*bhavan|future\s*vision|futurevisioncomputers|nerdit\.in|\b(?:course|courses|python|tally|gst|data\s*analy|power\s*bi|tableau|excel|sql|graphic|canva|photoshop|illustrator|figma|ui\/ux|web\s*dev|full\s*stack|ccc|ms\s*office|digital\s*marketing|seo\s*course|branch|centre|center|batch|fees|fee|admission|syllabus|curriculum|demo\s*class|certificate|placement|internship)\b/i.test(
      hay,
    );

  const hasAddressOrCourseEnq =
    Boolean(input.adTitle) ||
    hasCatalogFromStaff ||
    matchesCustomEnquiry ||
    matchesUniversalEnquiry ||
    matchesDefaultEduEnquiry;
  const isPromoOutboundAttempt =
    !input.fromMe &&
    ((customMktWords.length > 0 && customMktWords.some((kw) => hayLower.includes(kw))) ||
      /\b(?:sponsorship|hiring|we['’]?re\s*hiring|job\s*description|partner\s*program|greetings\s*from|service\s*provider|valuers|podcast|negotiable|trip\s*for|tour\s*package|adventur|monsoon\s*group|winter\s*travel)\b/i.test(
        hay,
      ));
  if (!isPromoOutboundAttempt && (hasAddressOrCourseEnq || input.prevLabel === 'inquiry' || input.prevLabel === 'enquiry')) {
    return 'inquiry';
  }

  const media = String(input.mediaType || '').toLowerCase();
  const hasMarketingOrImage =
    isPromoOutboundAttempt ||
    (!input.fromMe &&
      (media === 'image' ||
        media === 'document' ||
        media === 'video' ||
        /^\[(?:photo|image|video|document|Catalog Product|WhatsApp Catalog|Catalog Order)\b/i.test(hay))) ||
    /\b(?:brochure|catalog(?:ue)?|pamphlet|flyer|poster|leaflets?|promotional|promo\s*code|advertisement|marketing|festival\s*(?:offer|sale)|special\s*offer|limited\s*(?:period\s*)?offer|flat\s*\d+\s*%|discount\s*up\s*to|diwali\s*offer|new\s*collection|wholesale|franchise|dealership|bulk\s*sms|loan\s*offer|credit\s*card|insurance|real\s*estate|property)\b/i.test(
      hay,
    );
  if (hasMarketingOrImage || input.prevLabel === 'marketing') return 'marketing';

  if (/\b(?:ghar|mummy|papa|mom|dad|bhai|beta|didi|uncle|aunt|dinner|lunch|breakfast|khana|hahaha|hehe|birthday|anniversary|shaadi|wedding)\b/i.test(hay) || input.prevLabel === 'personal') {
    return 'personal';
  }

  return 'other';
}

function normalizeFollowUpCompare(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreFollowUpTemplateMatch(msgText, tplText) {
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
 * Checks a message against follow-up templates & address sharing:
 * returns `1` (Brochure / address only), `2`, `3`, `4`, or `null` if unmatched.
 */
export function detectFollowUpStepFromText(text, templates) {
  const msg = String(text || '').trim();
  if (!msg) return null;

  const tplCandidates = [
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

/** Extracts text, catalog/product/interactive payloads, click-to-WhatsApp ad context, and optional media descriptor. */
export function extractBaileysMessageText(message) {
  let m = normalizeMessageContent(message);
  if (m?.editedMessage?.message) {
    m = normalizeMessageContent(m.editedMessage.message) || m;
  } else if (m?.protocolMessage?.editedMessage) {
    m = normalizeMessageContent(m.protocolMessage.editedMessage) || m;
  }
  if (!m) return { text: null, adTitle: null, mediaType: null, mediaMime: null, mediaFileName: null };

  const productText = m.productMessage
    ? `[Catalog Product] ${[
        m.productMessage.product?.title,
        m.productMessage.body,
        m.productMessage.product?.description,
        m.productMessage.footer,
      ]
        .filter(Boolean)
        .join(' — ') || 'Product item'}`
    : null;
  const catalogSrc = m.catalogMessage || m.sendCatalogMessage || null;
  const catalogText = catalogSrc
    ? `[WhatsApp Catalog] ${[catalogSrc.title, catalogSrc.description].filter(Boolean).join(' — ') || 'Catalog sent'}`
    : null;
  const orderText = m.orderMessage
    ? `[Catalog Order] ${[
        m.orderMessage.orderTitle || (m.orderMessage.itemCount ? `${m.orderMessage.itemCount} item(s)` : ''),
        m.orderMessage.message,
      ]
        .filter(Boolean)
        .join(' — ') || 'Order details'}`
    : null;
  const interactiveText = m.interactiveMessage
    ? [
        m.interactiveMessage.header?.title,
        m.interactiveMessage.body?.text,
        m.interactiveMessage.footer?.text,
      ]
        .filter(Boolean)
        .join(' — ') || (m.interactiveMessage.nativeFlowMessage ? '[WhatsApp Catalog / Interactive]' : null)
    : null;
  const tplNode =
    m.templateMessage?.hydratedTemplate ||
    m.templateMessage?.hydratedFourRowTemplate ||
    m.templateMessage?.fourRowTemplate ||
    null;
  const templateText = tplNode
    ? [tplNode.hydratedTitleText, tplNode.hydratedContentText, tplNode.hydratedFooterText].filter(Boolean).join(' — ') || null
    : null;
  const buttonsText = m.buttonsMessage
    ? [m.buttonsMessage.contentText || m.buttonsMessage.text, m.buttonsMessage.footerText].filter(Boolean).join(' — ') || null
    : null;
  const listText = m.listMessage
    ? [m.listMessage.title, m.listMessage.description, m.listMessage.footerText].filter(Boolean).join(' — ') || null
    : null;

  const text =
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.documentWithCaptionMessage?.message?.documentMessage?.caption ||
    productText ||
    catalogText ||
    orderText ||
    interactiveText ||
    templateText ||
    buttonsText ||
    listText ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.templateButtonReplyMessage?.selectedDisplayText ||
    m.listResponseMessage?.title ||
    m.interactiveResponseMessage?.body?.text ||
    m.pollCreationMessage?.name ||
    m.pollCreationMessageV3?.name ||
    m.contactMessage?.displayName ||
    (m.locationMessage
      ? `[location] ${[m.locationMessage.name, m.locationMessage.address].filter(Boolean).join(', ') || 'Shared location'}`
      : null) ||
    (m.documentMessage?.fileName ? `[document] ${m.documentMessage.fileName}` : null) ||
    (m.imageMessage ? '[photo]' : null) ||
    (m.videoMessage ? '[video]' : null) ||
    (m.audioMessage ? '[voice note]' : null) ||
    (m.stickerMessage ? '[sticker]' : null) ||
    null;

  let mediaType = null;
  let mediaMime = null;
  let mediaFileName = null;
  let mediaFileSize = 0;
  if (m.imageMessage || m.productMessage?.product?.productImage || m.interactiveMessage?.header?.imageMessage) {
    const imgNode = m.imageMessage || m.productMessage?.product?.productImage || m.interactiveMessage?.header?.imageMessage;
    mediaType = 'image';
    mediaMime = imgNode?.mimetype || 'image/jpeg';
    mediaFileSize = Number(imgNode?.fileLength || 0);
  } else if (m.videoMessage) {
    mediaType = 'video';
    mediaMime = m.videoMessage.mimetype || 'video/mp4';
    mediaFileSize = Number(m.videoMessage.fileLength || 0);
  } else if (m.audioMessage) {
    mediaType = 'audio';
    mediaMime = m.audioMessage.mimetype || 'audio/ogg; codecs=opus';
    mediaFileSize = Number(m.audioMessage.fileLength || 0);
  } else if (m.documentMessage) {
    mediaType = 'document';
    mediaMime = m.documentMessage.mimetype || 'application/octet-stream';
    mediaFileName = m.documentMessage.fileName || null;
    mediaFileSize = Number(m.documentMessage.fileLength || 0);
  }

  const ctx =
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.productMessage?.contextInfo ||
    m.interactiveMessage?.contextInfo ||
    null;
  const ad = ctx?.externalAdReply;
  const adTitle = ad ? [ad.title, ad.body].filter(Boolean).join(' | ') || null : null;
  return { text, adTitle, mediaType, mediaMime, mediaFileName, mediaFileSize };
}

export const MAX_WA_VIDEO_BYTES = 1.5 * 1024 * 1024;
export const MAX_WA_DOC_OR_AUDIO_BYTES = 2 * 1024 * 1024;
export const MAX_WA_RAW_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * Decides before downloading from WhatsApp whether a media payload should be fetched & stored:
 * - Never downloads Photo/Video/Voice/Document for `personal` chats
 * - Skips heavy videos (`>1.5 MB`) and oversize docs/audio (`>2 MB`)
 * - Skips re-downloading media already stored on this message
 */
export function shouldDownloadWaMedia({
  includeMedia,
  mediaType,
  mediaFileSize = 0,
  label = 'inquiry',
  existingMediaUrl = '',
}) {
  if (!includeMedia || !mediaType) return { download: false, reason: 'disabled' };
  if (!['image', 'video', 'audio', 'document'].includes(mediaType)) {
    return { download: false, reason: 'unsupported_type' };
  }
  if (existingMediaUrl) return { download: false, reason: 'already_uploaded' };
  if (label === 'personal') return { download: false, reason: 'personal_skip' };
  const size = Number(mediaFileSize || 0);
  if (mediaType === 'video' && (size === 0 || size > MAX_WA_VIDEO_BYTES)) {
    return { download: false, reason: 'skip_heavy_video' };
  }
  if ((mediaType === 'document' || mediaType === 'audio') && size > MAX_WA_DOC_OR_AUDIO_BYTES) {
    return { download: false, reason: 'skip_oversize_file' };
  }
  if (mediaType === 'image' && size > MAX_WA_RAW_IMAGE_BYTES) {
    return { download: false, reason: 'skip_oversize_image' };
  }
  return { download: true };
}
