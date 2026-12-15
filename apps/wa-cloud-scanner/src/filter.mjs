import { normalizeMessageContent } from '@whiskeysockets/baileys';

export const DEFAULT_WA_BUSINESS_MARKERS = {
  enquiry: ['enq', 'enquiry'],
  student: ['student', 'citylight', 'city light', 'vesu', 'pal'],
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

  const markers = cfg?.businessMarkers ?? DEFAULT_WA_BUSINESS_MARKERS;
  if (matchesMarkerWord(savedName, markers.enquiry ?? DEFAULT_WA_BUSINESS_MARKERS.enquiry, true)) {
    return { allowed: true, label: 'enquiry' };
  }
  if (matchesMarkerWord(savedName, markers.student ?? DEFAULT_WA_BUSINESS_MARKERS.student, false)) {
    return { allowed: true, label: 'student' };
  }
  if (cfg?.personalFilter !== false) {
    return { allowed: false, reason: 'personal' };
  }
  return { allowed: true, label: 'enquiry' };
}

/** Extracts text, click-to-WhatsApp ad context, and optional media descriptor from a Baileys message payload. */
export function extractBaileysMessageText(message) {
  const m = normalizeMessageContent(message);
  if (!m) return { text: null, adTitle: null, mediaType: null, mediaMime: null, mediaFileName: null };
  const text =
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.documentWithCaptionMessage?.message?.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.templateButtonReplyMessage?.selectedDisplayText ||
    m.listResponseMessage?.title ||
    m.interactiveResponseMessage?.body?.text ||
    m.pollCreationMessage?.name ||
    m.pollCreationMessageV3?.name ||
    m.contactMessage?.displayName ||
    m.locationMessage?.name ||
    (m.documentMessage?.fileName ? `[document] ${m.documentMessage.fileName}` : null) ||
    (m.imageMessage ? '[photo]' : null) ||
    (m.videoMessage ? '[video]' : null) ||
    (m.audioMessage ? '[voice note]' : null) ||
    (m.stickerMessage ? '[sticker]' : null) ||
    null;

  let mediaType = null;
  let mediaMime = null;
  let mediaFileName = null;
  if (m.imageMessage) {
    mediaType = 'image';
    mediaMime = m.imageMessage.mimetype || 'image/jpeg';
  } else if (m.videoMessage) {
    mediaType = 'video';
    mediaMime = m.videoMessage.mimetype || 'video/mp4';
  } else if (m.audioMessage) {
    mediaType = 'audio';
    mediaMime = m.audioMessage.mimetype || 'audio/ogg; codecs=opus';
  } else if (m.documentMessage) {
    mediaType = 'document';
    mediaMime = m.documentMessage.mimetype || 'application/octet-stream';
    mediaFileName = m.documentMessage.fileName || null;
  }

  const ctx =
    m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.videoMessage?.contextInfo || null;
  const ad = ctx?.externalAdReply;
  const adTitle = ad ? [ad.title, ad.body].filter(Boolean).join(' | ') || null : null;
  return { text, adTitle, mediaType, mediaMime, mediaFileName };
}
