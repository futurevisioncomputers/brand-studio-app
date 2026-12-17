import {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestWaWebVersion,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isJidStatusBroadcast,
  isLidUser,
  isPnUser,
  jidNormalizedUser,
  makeWASocket,
  proto,
} from '@whiskeysockets/baileys';
import { FieldValue } from 'firebase-admin/firestore';
import { getDownloadURL, getStorage } from 'firebase-admin/storage';
import pino from 'pino';
import QRCode from 'qrcode';
import {
  classifyScannerContact,
  classifyUnsavedChatCategory,
  detectFollowUpStepFromText,
  extractBaileysMessageText,
  MAX_WA_DOC_OR_AUDIO_BYTES,
  MAX_WA_VIDEO_BYTES,
  normalizePhoneDigits,
  shouldDownloadWaMedia,
} from './filter.mjs';
import { clearFirestoreAuthState, isAuthRegistered, useFirestoreAuthState } from './firestoreAuth.mjs';

const skipJid = (jid) => !jid || isJidBroadcast(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid);

export function chatDocIdFor(accountId, customerDocId) {
  const cleanAcc = String(accountId || 'default').trim() || 'default';
  return cleanAcc === 'default' ? customerDocId : `${cleanAcc}__${customerDocId}`;
}

function isPlaceholderContactName(name, digits = '') {
  const clean = String(name || '').trim();
  if (!clean) return true;
  if (clean.startsWith('WhatsApp User ')) return true;
  if (digits && (clean === digits || clean === `+${digits}`)) return true;
  return /^\+?[\d\s\-()]{5,}$/.test(clean);
}

function isReasonableContactName(name) {
  return !isPlaceholderContactName(name);
}

/**
 * Updates placeholder customer names (`+91...` / `WhatsApp User ...`) and saved ENQ classifications
 * across all matching `brands/{brandId}/waChats` docs for `accountId` using a single collection read
 * plus chunked Firestore batches (`<=400` ops) instead of per-document round-trips.
 */
export async function backfillBrandChatNames({
  db,
  brandId,
  accountId = 'default',
  savedNames = new Map(),
  displayNames = new Map(),
  lidMap = new Map(),
  filterCfg,
  targetJids = null,
}) {
  const byJid = new Map();
  const byDigits = new Map();
  const recordEntry = (jid, name, isSaved) => {
    const clean = String(name || '').trim();
    if (!isReasonableContactName(clean) || !jid || isJidGroup(jid) || skipJid(jid)) return;
    const norm = jidNormalizedUser(jid);
    const resolved = isLidUser(norm) ? lidMap.get(norm) || norm : norm;
    for (const candidate of new Set([norm, resolved])) {
      const prev = byJid.get(candidate) || { saved: '', disp: '' };
      if (isSaved && !prev.saved) prev.saved = clean;
      if (!isSaved && !prev.disp) prev.disp = clean;
      byJid.set(candidate, prev);
      const digits = normalizePhoneDigits(candidate.split('@')[0] || '');
      if (digits) {
        const prevD = byDigits.get(digits) || { saved: '', disp: '' };
        if (isSaved && !prevD.saved) prevD.saved = clean;
        if (!isSaved && !prevD.disp) prevD.disp = clean;
        byDigits.set(digits, prevD);
      }
    }
  };
  for (const [jid, name] of savedNames.entries()) recordEntry(jid, name, true);
  for (const [jid, name] of displayNames.entries()) recordEntry(jid, name, false);
  if (byJid.size === 0 && byDigits.size === 0) return 0;

  const cleanAcc = String(accountId || 'default').trim() || 'default';
  const buildUpdatePatch = (data) => {
    const digits = normalizePhoneDigits(data?.phone || '');
    const chatJid = data?.chatJid ? jidNormalizedUser(String(data.chatJid)) : '';
    const mappedJid = chatJid && isLidUser(chatJid) ? lidMap.get(chatJid) || chatJid : chatJid;
    const hit =
      (chatJid ? byJid.get(chatJid) : null) ||
      (mappedJid ? byJid.get(mappedJid) : null) ||
      (digits ? byJid.get(`${digits}@s.whatsapp.net`) : null) ||
      (digits ? byDigits.get(digits) : null);
    if (!hit) return null;

    const saved = hit.saved;
    const disp = hit.disp;
    const curName = String(data?.customerName || '').trim();
    const curPush = String(data?.pushName || '').trim();
    const curIsPlaceholder = isPlaceholderContactName(curName, digits);

    const patch = {};
    if (saved) {
      if (data?.isSavedContact !== true) patch.isSavedContact = true;
      const cls = classifyScannerContact({ savedName: saved, phone: digits, isGroup: false }, filterCfg);
      const needsStudentFix =
        cls.allowed &&
        cls.label === 'student' &&
        (data?.label !== 'student' || data?.customerType !== 'student' || data?.isSavedEnq === true);
      if (curIsPlaceholder || needsStudentFix || (!data?.manualCategory && cls.allowed && (!data?.isSavedEnq || curName !== saved))) {
        if (curName !== saved) patch.customerName = saved;
        if (cls.allowed && !data?.manualCategory) {
          patch.label = cls.label;
          patch.isSavedEnq = cls.label === 'enquiry';
          if (cls.label === 'student') {
            patch.customerType = 'student';
            if (data?.stage !== 'converted' && data?.stage !== 'closed') {
              patch.stage = 'student_active';
            }
          }
        }
      }
    } else if (disp) {
      if (data?.isSavedContact !== false) patch.isSavedContact = false;
      if (curIsPlaceholder) patch.customerName = disp;
    }

    if (disp && curPush !== disp) {
      patch.pushName = disp.slice(0, 100);
    }

    if (Object.keys(patch).length === 0) return null;
    patch.updatedAt = new Date().toISOString();
    return patch;
  };

  // Targeted fast path for small incremental `contacts.upsert` / `chats.upsert` bursts.
  if (Array.isArray(targetJids) && targetJids.length > 0 && targetJids.length <= 40) {
    const seenDocs = new Set();
    let updated = 0;
    for (const jid of targetJids) {
      if (!jid || isJidGroup(jid) || skipJid(jid)) continue;
      const norm = jidNormalizedUser(jid);
      const resolved = isLidUser(norm) ? lidMap.get(norm) || norm : norm;
      const digits = normalizePhoneDigits(resolved.split('@')[0] || '');
      if (!digits) continue;
      const key = isLidUser(resolved) ? `lid_${digits}` : digits;
      const storedId = chatDocIdFor(cleanAcc, key);
      if (seenDocs.has(storedId)) continue;
      seenDocs.add(storedId);
      const ref = db.doc(`brands/${brandId}/waChats/${storedId}`);
      const snap = await ref.get().catch(() => null);
      if (!snap?.exists) continue;
      const patch = buildUpdatePatch(snap.data());
      if (!patch) continue;
      if (typeof ref.update === 'function') {
        await ref.update(patch).catch(() => {});
      } else {
        await ref.set(patch, { merge: true }).catch(() => {});
      }
      updated += 1;
    }
    return updated;
  }

  // Full backfill path: 1 collection read + chunked batches (<=400 writes) for all threads of `accountId`.
  const col = db.collection(`brands/${brandId}/waChats`);
  const snap = await col.get();
  const pending = [];
  for (const docSnap of snap.docs || []) {
    const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap.data;
    if (!data) continue;
    const docAcc = String(data.accountId || (String(docSnap.id).includes('__') ? String(docSnap.id).split('__')[0] : 'default')).trim() || 'default';
    if (docAcc !== cleanAcc) continue;
    const patch = buildUpdatePatch({
      ...data,
      phone: data.phone || String(docSnap.id).replace(/^[^_]+__/, '').replace(/^lid_/, ''),
    });
    if (patch) {
      pending.push({ ref: docSnap.ref || db.doc(`brands/${brandId}/waChats/${docSnap.id}`), patch });
    }
  }
  if (pending.length === 0) return 0;

  if (typeof db.batch === 'function') {
    for (let i = 0; i < pending.length; i += 400) {
      const batch = db.batch();
      for (const item of pending.slice(i, i + 400)) {
        batch.update(item.ref, item.patch);
      }
      await batch.commit();
    }
  } else {
    for (const item of pending) {
      await item.ref.set(item.patch, { merge: true }).catch(() => {});
    }
  }
  return pending.length;
}

/**
 * Persists a filtered business message strictly inside `brands/{brandId}/waChats/{chatId}`
 * tagged by `{ accountId, accountLabel, accountPhone }` so connecting multiple WhatsApp numbers
 * under one brand keeps every account's chats separated without overwriting.
 */
export async function persistScannedMessageToBrand({
  db,
  brandId,
  accountId = 'default',
  accountLabel = '',
  accountPhone = '',
  phone,
  savedName,
  displayName,
  pushName,
  customerName,
  chatJid,
  docId,
  msgId,
  text,
  adTitle,
  mediaUrl,
  mediaType,
  mediaMime,
  mediaFileName,
  mediaFileSize,
  resolveMediaUpload,
  fromMe,
  tsIso,
  isGroup,
  filterCfg,
}) {
  const digits = normalizePhoneDigits(phone);
  const customerKey = String(docId || digits || '').trim();
  if (!customerKey) return { stored: false, reason: 'invalid_phone' };

  const effectiveSavedName = savedName !== undefined ? String(savedName || '') : String(customerName || '');
  const check = classifyScannerContact(
    { savedName: effectiveSavedName, phone: digits || customerKey, isGroup: Boolean(isGroup) },
    filterCfg,
  );
  if (!check.allowed && check.reason !== 'personal') {
    return { stored: false, reason: check.reason };
  }

  const cleanAcc = String(accountId || 'default').trim() || 'default';
  const storedDocId = chatDocIdFor(cleanAcc, customerKey);
  const chatRef = db.doc(`brands/${brandId}/waChats/${storedDocId}`);
  const existing = await chatRef.get();
  const prev = existing.exists ? existing.data() : null;

  const ALLOWED_MANUAL = new Set([
    'inquiry',
    'enquiry',
    'follow_up_1',
    'follow_up_2',
    'follow_up_3',
    'student',
    'marketing',
    'personal',
    'other',
  ]);
  const manualOverrideNonPersonal = Boolean(
    prev?.manualCategory && prev?.label && prev.label !== 'personal' && ALLOWED_MANUAL.has(String(prev.label)),
  );

  const formattedPhone = digits ? `+${digits}` : customerKey;
  const cleanPush = String(pushName || displayName || '').trim();
  const candidateName = String(effectiveSavedName || displayName || pushName || customerName || '').trim();
  const prevName = String(prev?.customerName || '').trim();
  const prevNameIsPlaceholder = isPlaceholderContactName(prevName, digits);
  const candidateIsPlaceholder = isPlaceholderContactName(candidateName, digits);
  const resolvedName =
    effectiveSavedName
      ? effectiveSavedName
      : !candidateIsPlaceholder && prevNameIsPlaceholder
        ? candidateName
        : !prevNameIsPlaceholder
          ? prevName
          : candidateName || formattedPhone;

  const isSavedPersonalOnly = !check.allowed && check.reason === 'personal' && !manualOverrideNonPersonal;
  const by = fromMe ? 'staff_phone' : 'customer';
  const prevMatchedStep = Number(prev?.matchedFollowUpStep || 0);
  const msgMatchedStep = isSavedPersonalOnly ? null : detectFollowUpStepFromText(text, filterCfg?.followUpTemplates);
  const bestMatchedStep =
    msgMatchedStep && msgMatchedStep > prevMatchedStep ? msgMatchedStep : prevMatchedStep > 0 ? prevMatchedStep : null;

  const baseCategoryLabel = manualOverrideNonPersonal
    ? String(prev.label)
    : check.label === 'student'
      ? 'student'
      : check.label === 'enquiry'
        ? 'inquiry'
        : prev?.manualCategory && ALLOWED_MANUAL.has(String(prev.label || ''))
          ? String(prev.label)
          : isSavedPersonalOnly
            ? 'personal'
            : classifyUnsavedChatCategory(
                {
                  text,
                  mediaType,
                  adTitle,
                  fromMe,
                  prevLabel: prev?.label,
                },
                filterCfg,
              );
  const effectiveLabel =
    prev?.manualCategory
      ? baseCategoryLabel
      : baseCategoryLabel === 'student' || baseCategoryLabel === 'personal'
        ? baseCategoryLabel
        : bestMatchedStep === 4
          ? 'follow_up_3'
          : bestMatchedStep === 3
            ? 'follow_up_2'
            : bestMatchedStep === 2
              ? 'follow_up_1'
              : baseCategoryLabel;

  // NEVER fetch/store messages, timestamps, or media for Personal contacts — store only number + name + label.
  if (effectiveLabel === 'personal') {
    const hasStaleFields = Boolean(
      prev &&
        (prev.lastText !== undefined ||
          prev.lastMessageAt !== undefined ||
          prev.lastCustomerAt !== undefined ||
          prev.lastStaffAt !== undefined ||
          prev.lastMessageBy !== undefined ||
          prev.followUpStep !== undefined ||
          prev.unread !== undefined ||
          prev.stage !== undefined ||
          prev.adTitle !== undefined ||
          prev.matchedKeywords !== undefined),
    );
    const prevUpdatedMs = prev?.updatedAt ? Date.parse(String(prev.updatedAt)) : 0;
    const recentlySyncedStub =
      prev?.label === 'personal' &&
      !hasStaleFields &&
      prev.customerName === resolvedName &&
      Number.isFinite(prevUpdatedMs) &&
      Date.now() - prevUpdatedMs < 6 * 3600_000;
    if (!recentlySyncedStub) {
      const personalStub = {
        id: storedDocId,
        brandId,
        accountId: cleanAcc,
        ...(accountLabel ? { accountLabel } : {}),
        ...(accountPhone ? { accountPhone } : {}),
        source: 'scanner',
        phone: formattedPhone,
        chatJid: chatJid || `${customerKey}@s.whatsapp.net`,
        customerName: resolvedName,
        ...(cleanPush && cleanPush !== formattedPhone && !cleanPush.startsWith('WhatsApp User ')
          ? { pushName: cleanPush.slice(0, 100) }
          : {}),
        label: 'personal',
        isSavedContact: Boolean(effectiveSavedName) || prev?.isSavedContact === true,
        isSavedEnq: false,
        customerType: 'personal',
        updatedAt: new Date().toISOString(),
      };
      if (prev) {
        if (prev.lastText !== undefined) personalStub.lastText = FieldValue.delete();
        if (prev.lastMessageAt !== undefined) personalStub.lastMessageAt = FieldValue.delete();
        if (prev.lastCustomerAt !== undefined) personalStub.lastCustomerAt = FieldValue.delete();
        if (prev.lastStaffAt !== undefined) personalStub.lastStaffAt = FieldValue.delete();
        if (prev.lastMessageBy !== undefined) personalStub.lastMessageBy = FieldValue.delete();
        if (prev.followUpStep !== undefined) personalStub.followUpStep = FieldValue.delete();
        if (prev.unread !== undefined) personalStub.unread = FieldValue.delete();
        if (prev.stage !== undefined) personalStub.stage = FieldValue.delete();
        if (prev.adTitle !== undefined) personalStub.adTitle = FieldValue.delete();
        if (prev.matchedKeywords !== undefined) personalStub.matchedKeywords = FieldValue.delete();
      }
      await chatRef.set(personalStub, { merge: true });
    }
    return { stored: false, storedContactOnly: true, reason: 'personal', label: 'personal', phone: digits || customerKey, docId: storedDocId };
  }

  const msgRef = chatRef.collection('messages').doc(String(msgId || `wa-${Date.now()}`));
  // Skip message read when the chat doc itself is brand-new (saves 1 Firestore read per new chat).
  const existingMsgSnap = prev ? await msgRef.get() : null;
  const msgExists = Boolean(existingMsgSnap?.exists);
  const existingMediaUrl = msgExists ? String(existingMsgSnap.data()?.mediaUrl || '') : '';
  const prevLatest = prev?.lastMessageAt ? String(prev.lastMessageAt) : '';
  const isNewer = !prevLatest || tsIso >= prevLatest;
  if (msgExists && prevLatest && tsIso < prevLatest && (!mediaUrl || existingMediaUrl)) {
    return { stored: false, reason: 'duplicate', label: effectiveLabel, phone: digits || customerKey, docId: storedDocId };
  }

  const isSavedEnq = check.label === 'student' ? false : check.label === 'enquiry' || Boolean(prev?.isSavedEnq);
  const curStaffReplies = Number(prev?.staffReplyCount || 0) + (!msgExists && fromMe ? 1 : 0);
  const customerType =
    check.label === 'student'
      ? 'student'
      : prev?.customerType || 'new_enquiry';

  let finalMediaUrl = mediaUrl || '';
  let finalMediaType = mediaType || '';
  let finalMediaMime = mediaMime || '';
  let finalMediaFileName = mediaFileName || '';
  if (!finalMediaUrl && typeof resolveMediaUpload === 'function' && effectiveLabel !== 'personal') {
    const decision = shouldDownloadWaMedia({
      includeMedia: Boolean(filterCfg?.includeMedia),
      mediaType,
      mediaFileSize,
      label: effectiveLabel,
      existingMediaUrl,
    });
    if (decision.download) {
      const uploaded = await resolveMediaUpload().catch(() => null);
      if (uploaded?.mediaUrl) {
        finalMediaUrl = uploaded.mediaUrl;
        finalMediaType = uploaded.mediaType || finalMediaType;
        finalMediaMime = uploaded.mediaMime || finalMediaMime;
        finalMediaFileName = uploaded.mediaFileName || finalMediaFileName;
      }
    }
  }

  await msgRef.set(
    {
      id: msgRef.id,
      chatId: storedDocId,
      brandId,
      accountId: cleanAcc,
      ...(accountLabel ? { accountLabel } : {}),
      ...(accountPhone ? { accountPhone } : {}),
      by,
      text: String(text || '').slice(0, 4000),
      ...(adTitle ? { adTitle: String(adTitle).slice(0, 200) } : {}),
      ...(finalMediaUrl ? { mediaUrl: String(finalMediaUrl), mediaType: String(finalMediaType || 'image') } : {}),
      ...(finalMediaMime ? { mediaMime: String(finalMediaMime).slice(0, 120) } : {}),
      ...(finalMediaFileName ? { mediaFileName: String(finalMediaFileName).slice(0, 160) } : {}),
      ts: tsIso,
      waMessageId: msgRef.id,
    },
    { merge: true },
  );

  const derivedStep =
    bestMatchedStep !== null
      ? bestMatchedStep
      : !isSavedEnq && effectiveLabel !== 'student'
        ? 1
        : prev?.followUpStep && [1, 2, 3, 4].includes(Number(prev.followUpStep))
          ? Number(prev.followUpStep)
          : curStaffReplies <= 0
            ? 1
            : curStaffReplies === 1
              ? 2
              : curStaffReplies === 2
                ? 3
                : 4;

  const topicHay = `${text || ''} ${adTitle || ''}`.toLowerCase();
  const topicHits = [];
  if (/\b(data\s*analy|power\s*bi|tableau)\b/i.test(topicHay)) topicHits.push('Data Analysis');
  if (/\b(python|django|flask)\b/i.test(topicHay)) topicHits.push('Python');
  if (/\b(ai|machine\s*learning|chatgpt|gemini)\b/i.test(topicHay)) topicHits.push('AI / ML');
  if (/\b(full\s*stack|web\s*dev|react|node|mern)\b/i.test(topicHay)) topicHits.push('Full Stack / Web');
  if (/\b(tally|gst|accounting)\b/i.test(topicHay)) topicHits.push('Tally & GST');
  if (/\b(digital\s*market|seo|meta\s*ads|google\s*ads)\b/i.test(topicHay)) topicHits.push('Digital Marketing');
  if (/\b(excel|sql|mysql)\b/i.test(topicHay)) topicHits.push('Excel & SQL');
  const mergedKeywords = Array.from(new Set([...(Array.isArray(prev?.matchedKeywords) ? prev.matchedKeywords : []), ...topicHits])).slice(0, 8);

  const patch = {
    id: storedDocId,
    brandId,
    accountId: cleanAcc,
    ...(accountLabel ? { accountLabel } : {}),
    ...(accountPhone ? { accountPhone } : {}),
    source: 'scanner',
    phone: formattedPhone,
    chatJid: chatJid || `${customerKey}@s.whatsapp.net`,
    customerName: resolvedName,
    ...(cleanPush && cleanPush !== formattedPhone && !cleanPush.startsWith('WhatsApp User ')
      ? { pushName: cleanPush.slice(0, 100) }
      : {}),
    label: effectiveLabel,
    isSavedContact: Boolean(effectiveSavedName) || prev?.isSavedContact === true,
    isSavedEnq,
    followUpStep: derivedStep,
    ...(bestMatchedStep !== null ? { matchedFollowUpStep: bestMatchedStep } : {}),
    ...(!msgExists && fromMe ? { staffReplyCount: FieldValue.increment(1) } : prev?.staffReplyCount === undefined ? { staffReplyCount: 0 } : {}),
    ...(mergedKeywords.length > 0 ? { matchedKeywords: mergedKeywords } : {}),
    customerType,
    ...(adTitle && !prev?.adTitle ? { adTitle: String(adTitle).slice(0, 200) } : {}),
    updatedAt: new Date().toISOString(),
  };

  if (bestMatchedStep !== null && prev?.stage !== 'converted' && prev?.stage !== 'closed') {
    patch.stage = `followup_${bestMatchedStep}`;
  }

  if (isNewer) {
    patch.lastText = String(text || '').slice(0, 200);
    patch.lastMessageBy = fromMe ? 'staff' : 'customer';
    patch.lastMessageAt = tsIso;
    if (fromMe) {
      patch.lastStaffAt = tsIso;
      if (bestMatchedStep !== null && prev?.stage !== 'converted' && prev?.stage !== 'closed') {
        patch.stage = `followup_${bestMatchedStep}`;
      } else if (!prev?.stage || prev.stage === 'unanswered') {
        patch.stage = 'quoted';
      }
    } else {
      patch.lastCustomerAt = tsIso;
      if (bestMatchedStep === null && !prev?.stage?.startsWith('followup_')) {
        patch.stage = prev?.customerType === 'student' ? 'student_active' : 'unanswered';
      }
      patch.unread = FieldValue.increment(1);
    }
    patch.status = 'open';
  }

  await chatRef.set(patch, { merge: true });
  return { stored: true, label: effectiveLabel, phone: digits || customerKey, docId: storedDocId };
}

class BrandScannerSession {
  constructor(db, brandId, accountId = 'default', label = '') {
    this.db = db;
    this.brandId = brandId;
    this.accountId = String(accountId || 'default').trim() || 'default';
    this.accountLabel = label || (this.accountId === 'default' ? 'Main Number' : this.accountId);
    this.sock = null;
    this.state = 'idle';
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.linkedNumber = null;
    this.lastLinkedNumber = null;
    this.lastError = null;
    this.retries = 0;
    this.lidMap = new Map();
    this.savedNames = new Map();
    this.displayNames = new Map();
    this.chatAnchors = new Map();
    this.filterCfg = undefined;
    this.messagesPerChat = 10;
    this.maxChatsPerSync = 150;
    this.includeMedia = false;
    this.syncedCount = 0;
    this.syncedChatsSet = new Set();
    this.personalJidsSeen = new Set();
    this.lastFilterRefreshAt = 0;
    this.lastFullBackfillAt = 0;
    this.backfillTimer = null;
    this.lastSessionWriteAt = 0;
    this.lastEventAt = 0;
    this.credsSaveQueue = Promise.resolve();
    this.logger = pino({ level: process.env.LOG_LEVEL || 'warn' });
  }

  rememberLid(lid, pn) {
    if (!lid || !pn) return;
    if (isLidUser(lid) && isPnUser(pn)) {
      this.lidMap.set(jidNormalizedUser(lid), jidNormalizedUser(pn));
    }
  }

  async resolveCanonicalJid(jid, alt) {
    if (!jid) return '';
    if (isLidUser(jid)) {
      const normLid = jidNormalizedUser(jid);
      if (alt && isPnUser(alt)) {
        const normPn = jidNormalizedUser(alt);
        this.lidMap.set(normLid, normPn);
        return normPn;
      }
      const mapped = this.lidMap.get(normLid);
      if (mapped) return mapped;
      const fromRepo = await this.sock?.signalRepository?.lidMapping?.getPNForLID?.(normLid).catch(() => null);
      if (fromRepo && isPnUser(fromRepo)) {
        const normPn = jidNormalizedUser(fromRepo);
        this.lidMap.set(normLid, normPn);
        return normPn;
      }
      return normLid;
    }
    return isJidGroup(jid) ? jid : jidNormalizedUser(jid);
  }

  absorbPushNameFromKey(key, pushName) {
    const clean = String(pushName || '').trim();
    if (!isReasonableContactName(clean)) return;
    const rawJid = key?.remoteJid ? jidNormalizedUser(key.remoteJid) : '';
    const alt = key?.remoteJidAlt || key?.senderPn || '';
    const altJid = alt && isPnUser(alt) ? jidNormalizedUser(alt) : '';
    if (rawJid && isLidUser(rawJid) && altJid) {
      this.rememberLid(rawJid, altJid);
    }
    if (altJid) this.displayNames.set(altJid, clean);
    if (rawJid) {
      const mapped = isLidUser(rawJid) ? this.lidMap.get(rawJid) || rawJid : rawJid;
      this.displayNames.set(mapped, clean);
      this.displayNames.set(rawJid, clean);
    }
  }

  absorbContact(c) {
    if (!c?.id) return;
    const lid = c.lid ? jidNormalizedUser(c.lid) : isLidUser(c.id) ? jidNormalizedUser(c.id) : null;
    const pn = c.phoneNumber ? jidNormalizedUser(c.phoneNumber) : isPnUser(c.id) ? jidNormalizedUser(c.id) : null;
    if (lid && pn) this.rememberLid(lid, pn);
    const jids = Array.from(new Set([jidNormalizedUser(c.id), pn, lid].filter(Boolean)));
    const pub = c.verifiedName || c.notify || c.pushName || '';
    for (const jid of jids) {
      if (c.name && isReasonableContactName(c.name)) this.savedNames.set(jid, String(c.name).trim());
      if (pub && isReasonableContactName(pub)) this.displayNames.set(jid, String(pub).trim());
    }
  }

  absorbChat(c) {
    if (!c?.id || skipJid(c.id)) return;
    if (c.lidJid && isPnUser(c.id)) this.rememberLid(c.lidJid, c.id);
    const primaryJid = isLidUser(c.id)
      ? (c.pnJid && isPnUser(c.pnJid) ? jidNormalizedUser(c.pnJid) : this.lidMap.get(jidNormalizedUser(c.id)) || jidNormalizedUser(c.id))
      : jidNormalizedUser(c.id);
    const jids = Array.from(new Set([jidNormalizedUser(c.id), primaryJid, c.pnJid ? jidNormalizedUser(c.pnJid) : null, c.lidJid ? jidNormalizedUser(c.lidJid) : null].filter(Boolean)));
    const chatTitle = String(c.name || c.conversationName || '').trim();
    if (isReasonableContactName(chatTitle)) {
      for (const jid of jids) {
        if (/enq/i.test(chatTitle)) {
          this.savedNames.set(jid, chatTitle);
        } else {
          this.displayNames.set(jid, chatTitle);
        }
      }
    }
  }

  async backfillChatNamesFromMap(jids = null) {
    if (!jids) {
      this.lastFullBackfillAt = Date.now();
    }
    return backfillBrandChatNames({
      db: this.db,
      brandId: this.brandId,
      accountId: this.accountId,
      savedNames: this.savedNames,
      displayNames: this.displayNames,
      lidMap: this.lidMap,
      filterCfg: this.filterCfg,
      targetJids: jids,
    });
  }

  /** Debounces full-collection backfills across rapid contact/chat burst events (free-tier read guard). */
  scheduleFullBackfill() {
    if (Date.now() - this.lastFullBackfillAt < 60_000) return;
    if (this.backfillTimer) return;
    this.backfillTimer = setTimeout(() => {
      this.backfillTimer = null;
      if (Date.now() - this.lastFullBackfillAt < 60_000) return;
      void this.backfillChatNamesFromMap(null).catch(() => {});
    }, 4000);
  }

  async refreshBrandFilter(force = false) {
    if (!force && this.filterCfg && Date.now() - this.lastFilterRefreshAt < 5 * 60_000) {
      return;
    }
    const snap = await this.db.doc(`brands/${this.brandId}`).get();
    if (!snap.exists) throw new Error(`Brand "${this.brandId}" not found.`);
    const wa = snap.data()?.whatsapp || {};
    this.filterCfg = {
      personalFilter: wa.personalFilter !== false,
      businessMarkers: wa.businessMarkers,
      blockedPhones: wa.blockedPhones ?? [],
      followUpTemplates: wa.followUpTemplates || {},
      includeMedia: Boolean(wa.includeMedia),
    };
    const mpc = Number(wa.messagesPerChat || 10);
    this.messagesPerChat = [1, 5, 10, 20].includes(mpc) ? mpc : 10;
    this.maxChatsPerSync = Math.min(Math.max(Number(wa.maxChatsPerSync || 250) || 250, 20), 500);
    this.includeMedia = Boolean(wa.includeMedia);
    const accSnap = await this.db.doc(`brands/${this.brandId}/waAccounts/${this.accountId}`).get().catch(() => null);
    if (accSnap?.exists && accSnap.data()?.label) {
      this.accountLabel = String(accSnap.data().label);
    }
    this.lastFilterRefreshAt = Date.now();
    return wa;
  }

  async writeSessionDoc(force = false, clearLastLinked = false) {
    if (!force && Date.now() - this.lastSessionWriteAt < 15_000) {
      return;
    }
    this.lastSessionWriteAt = Date.now();
    const now = new Date().toISOString();
    const effectiveLastLinked = clearLastLinked ? null : this.linkedNumber || this.lastLinkedNumber;
    const payload = {
      brandId: this.brandId,
      accountId: this.accountId,
      accountLabel: this.accountLabel,
      state: this.state,
      linkedNumber: this.linkedNumber,
      ...(clearLastLinked
        ? { lastLinkedNumber: null }
        : effectiveLastLinked
          ? { lastLinkedNumber: effectiveLastLinked }
          : {}),
      qrDataUrl: this.state === 'waiting_for_qr' ? this.qrDataUrl : null,
      pairingCode: this.pairingCode,
      syncedChats: this.syncedChatsSet.size || this.syncedCount,
      lastSyncAt: now,
      lastError: this.lastError,
      updatedAt: now,
    };

    await this.db
      .doc(`brands/${this.brandId}/waAccounts/${this.accountId}`)
      .set(
        {
          id: this.accountId,
          brandId: this.brandId,
          label: this.accountLabel,
          mode: 'scanner_readonly',
          configured: true,
          ...payload,
        },
        { merge: true },
      );

    if (this.accountId === 'default') {
      await this.db.doc(`brands/${this.brandId}/waSession/state`).set(payload, { merge: true });
      await this.db
        .doc(`brands/${this.brandId}`)
        .set(
          {
            whatsapp: {
              scannerState: this.state,
              ...(this.linkedNumber ? { linkedScannerPhone: this.linkedNumber } : {}),
            },
          },
          { merge: true },
        )
        .catch(() => {});
    }
  }

  getPublicStatus() {
    return {
      brandId: this.brandId,
      accountId: this.accountId,
      accountLabel: this.accountLabel,
      state: this.state,
      linkedNumber: this.linkedNumber,
      qrDataUrl: this.state === 'waiting_for_qr' ? this.qrDataUrl : null,
      pairingCode: this.pairingCode,
      syncedChats: this.syncedChatsSet.size || this.syncedCount,
      lastError: this.lastError,
      sendingEnabled: false,
    };
  }

  async maybeUploadMedia(msg, mediaInfo, storedDocId, msgId) {
    if (!this.includeMedia || !mediaInfo?.mediaType) return null;
    const preCheck = shouldDownloadWaMedia({
      includeMedia: this.includeMedia,
      mediaType: mediaInfo.mediaType,
      mediaFileSize: mediaInfo.mediaFileSize,
      label: 'inquiry',
    });
    if (!preCheck.download) return null;
    try {
      const buf = await downloadMediaMessage(
        msg,
        'buffer',
        {},
        { logger: this.logger, reuploadRequest: this.sock?.updateMediaMessage },
      );
      if (!Buffer.isBuffer(buf) || buf.length === 0) return null;
      if (mediaInfo.mediaType === 'video' && buf.length > MAX_WA_VIDEO_BYTES) return null;
      if ((mediaInfo.mediaType === 'audio' || mediaInfo.mediaType === 'document') && buf.length > MAX_WA_DOC_OR_AUDIO_BYTES) {
        return null;
      }

      let uploadBuf = buf;
      let cleanMime = String(mediaInfo.mediaMime || '').split(';')[0].trim();
      const extMap = { image: 'jpg', video: 'mp4', audio: 'ogg', document: 'bin' };
      let guessedExt = cleanMime.includes('/') ? cleanMime.split('/')[1].replace(/[^a-z0-9]/gi, '') : '';
      let ext = guessedExt || extMap[mediaInfo.mediaType] || 'bin';

      if (mediaInfo.mediaType === 'image' && buf.length > 40 * 1024) {
        try {
          const { default: sharp } = await import('sharp');
          const compressed = await sharp(buf)
            .rotate()
            .resize(1080, 1080, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 72, effort: 3 })
            .toBuffer();
          if (compressed.length > 0 && compressed.length < buf.length) {
            uploadBuf = compressed;
            cleanMime = 'image/webp';
            ext = 'webp';
          }
        } catch {
          // Fallback to original image buffer if sharp is unavailable or image format unsupported
        }
      }
      if (uploadBuf.length > 3 * 1024 * 1024) return null;

      const bucketName = process.env.FIREBASE_STORAGE_BUCKET || 'fv-brand-studio.firebasestorage.app';
      const file = getStorage().bucket(bucketName).file(`brands/${this.brandId}/waMedia/${storedDocId}/${msgId}.${ext}`);
      await file.save(uploadBuf, { contentType: cleanMime || 'application/octet-stream', resumable: false });
      const mediaUrl = await getDownloadURL(file);
      return {
        mediaUrl,
        mediaType: mediaInfo.mediaType,
        mediaMime: cleanMime || undefined,
        ...(mediaInfo.mediaFileName ? { mediaFileName: mediaInfo.mediaFileName } : {}),
      };
    } catch {
      return null;
    }
  }

  async ingestBaileysMessage(msg) {
    const key = msg?.key || {};
    if (skipJid(key.remoteJid) || !msg?.message) return { stored: false, reason: 'skip_jid' };
    if (isJidGroup(key.remoteJid)) return { stored: false, reason: 'group' };

    const chatJid = await this.resolveCanonicalJid(key.remoteJid, key.remoteJidAlt || key.senderPn);
    if (!chatJid) return { stored: false, reason: 'no_jid' };

    const isLid = isLidUser(chatJid);
    const rawUser = chatJid.split('@')[0] || '';
    const phoneDigits = normalizePhoneDigits(rawUser);
    if (!phoneDigits) return { stored: false, reason: 'invalid_phone' };
    const docId = isLid ? `lid_${phoneDigits}` : phoneDigits;

    const { text, adTitle, mediaType, mediaMime, mediaFileName, mediaFileSize } = extractBaileysMessageText(msg.message);
    if (!text && !adTitle) return { stored: false, reason: 'empty_text' };

    const unixSec = Number(msg.messageTimestamp);
    const tsMs = Number.isFinite(unixSec) && unixSec > 0 ? unixSec * 1000 : Date.now();

    const normLid = isLidUser(key.remoteJid) ? jidNormalizedUser(key.remoteJid) : '';
    const savedName =
      this.savedNames.get(chatJid) ??
      (normLid ? this.savedNames.get(normLid) : undefined) ??
      '';
    if (!key.fromMe && msg.pushName) {
      this.absorbPushNameFromKey(key, msg.pushName);
    }
    const pushOrDisplay =
      this.displayNames.get(chatJid) ||
      (normLid ? this.displayNames.get(normLid) : '') ||
      (!key.fromMe ? msg.pushName : '') ||
      '';
    const displayName =
      pushOrDisplay || (isLid ? `WhatsApp User ${phoneDigits.slice(-4)}` : `+${phoneDigits}`);

    const tsIso = new Date(tsMs).toISOString();
    const storedDocId = chatDocIdFor(this.accountId, docId);
    const msgId = key.id || `scan-${Date.now().toString(36)}`;

    const res = await persistScannedMessageToBrand({
      db: this.db,
      brandId: this.brandId,
      accountId: this.accountId,
      accountLabel: this.accountLabel,
      accountPhone: this.linkedNumber || '',
      phone: isLid ? '' : phoneDigits,
      docId,
      savedName,
      displayName,
      pushName: pushOrDisplay,
      chatJid,
      msgId,
      text: text || `[Ad enquiry] ${adTitle}`,
      adTitle,
      mediaType,
      mediaMime,
      mediaFileName,
      mediaFileSize,
      resolveMediaUpload: () =>
        this.maybeUploadMedia(msg, { mediaType, mediaMime, mediaFileName, mediaFileSize }, storedDocId, msgId),
      fromMe: Boolean(key.fromMe),
      tsIso,
      isGroup: false,
      filterCfg: { ...this.filterCfg, includeMedia: this.includeMedia },
    });
    if (res.stored) {
      this.syncedCount += 1;
      this.syncedChatsSet.add(res.docId || docId);
      const prevAnchor = this.chatAnchors.get(chatJid);
      const nextLatest = prevAnchor ? Math.max(prevAnchor.latestTsMs || 0, tsMs) : tsMs;
      if (!prevAnchor || tsMs < prevAnchor.tsMs) {
        this.chatAnchors.set(chatJid, { key, tsMs, latestTsMs: nextLatest });
      } else if (nextLatest > (prevAnchor.latestTsMs || 0)) {
        this.chatAnchors.set(chatJid, { ...prevAnchor, latestTsMs: nextLatest });
      }
    } else if (res.reason === 'personal') {
      this.chatAnchors.delete(chatJid);
    }
    return res;
  }

  async syncNow(opts = {}) {
    await this.refreshBrandFilter(true).catch(() => {});
    const mpc = Number(opts.messagesPerChat || 0);
    if ([1, 5, 10, 20].includes(mpc)) this.messagesPerChat = mpc;
    if (typeof opts.includeMedia === 'boolean') this.includeMedia = opts.includeMedia;
    if (Number(opts.maxChatsPerSync || 0) >= 20) {
      this.maxChatsPerSync = Math.min(Number(opts.maxChatsPerSync), 500);
    }

    const beforeCount = this.syncedCount;
    if (this.state === 'starting' || this.state === 'connecting' || this.state === 'reconnecting') {
      for (let i = 0; i < 20; i += 1) {
        if (this.state !== 'starting' && this.state !== 'connecting' && this.state !== 'reconnecting') break;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    let isLinked = this.state === 'open';
    if (!this.sock && (this.state === 'idle' || this.state === 'disconnected')) {
      const registered = await isAuthRegistered(this.db, this.brandId, this.accountId);
      if (registered) {
        await this.start('', false, '', false).catch(() => {});
        isLinked = this.state === 'open';
      }
    }
    if (this.sock && this.state === 'open') {
      let resyncFailed = false;
      try {
        await Promise.race([
          this.sock.resyncAppState(['critical_block', 'critical_unblock_low', 'regular_high', 'regular_low', 'regular'], false),
          new Promise((_, reject) => setTimeout(() => reject(new Error('resync timeout')), 8000)),
        ]);
      } catch (err) {
        if (/closed|end|timeout/i.test(err instanceof Error ? err.message : '')) {
          resyncFailed = true;
        }
      }
      if (resyncFailed && (await isAuthRegistered(this.db, this.brandId, this.accountId))) {
        await this.start('', false, '', true).catch(() => {});
      }
      isLinked = this.state === 'open';
      if (this.sock && this.state === 'open' && this.messagesPerChat > 1 && this.chatAnchors.size === 0) {
        const recentChats = await this.db
          .collection(`brands/${this.brandId}/waChats`)
          .orderBy('lastMessageAt', 'desc')
          .limit(40)
          .get()
          .catch(() => null);
        if (recentChats && !recentChats.empty) {
          for (const cDoc of recentChats.docs) {
            const cData = cDoc.data() || {};
            const acc = String(cData.accountId || (cDoc.id.includes('__') ? cDoc.id.split('__')[0] : 'default')).trim() || 'default';
            if (acc !== this.accountId || !cData.chatJid) continue;
            const oldestSnap = await cDoc.ref.collection('messages').orderBy('ts', 'asc').limit(1).get().catch(() => null);
            const mData = oldestSnap?.docs?.[0]?.data?.() || {};
            const msgId = String(mData.waMessageId || mData.id || '');
            const tsMs = Date.parse(String(mData.ts || cData.lastMessageAt || ''));
            if (!msgId || msgId.startsWith('scan-') || !Number.isFinite(tsMs)) continue;
            this.chatAnchors.set(String(cData.chatJid), {
              key: {
                remoteJid: String(cData.chatJid),
                id: msgId,
                fromMe: mData.by !== 'customer',
              },
              tsMs,
              latestTsMs: Date.parse(String(cData.lastMessageAt || '')) || tsMs,
            });
          }
        }
      }
      let requestedHistoryCount = 0;
      if (this.sock && this.state === 'open' && this.messagesPerChat > 1 && this.chatAnchors.size > 0 && typeof this.sock.fetchMessageHistory === 'function') {
        const sortedAnchors = [...this.chatAnchors.entries()]
          .sort((a, b) => (b[1].latestTsMs || b[1].tsMs || 0) - (a[1].latestTsMs || a[1].tsMs || 0))
          .slice(0, 60);
        for (const [, anchor] of sortedAnchors) {
          requestedHistoryCount += 1;
          await this.sock.fetchMessageHistory(this.messagesPerChat, anchor.key, anchor.tsMs).catch(() => {});
        }
      }
      // Give Baileys enough time to receive ON_DEMAND history batches + contacts before returning to UI.
      const maxWaitSteps = requestedHistoryCount > 0 ? 18 : 12;
      for (let i = 0; i < maxWaitSteps; i += 1) {
        await new Promise((r) => setTimeout(r, 500));
        const quietMs = Date.now() - (this.lastEventAt || 0);
        if (i >= (requestedHistoryCount > 0 ? 7 : 4) && this.syncedCount === beforeCount && quietMs > 2500) break;
      }
    }
    const backfilled = await this.backfillChatNamesFromMap().catch(() => 0);
    await this.writeSessionDoc(true).catch(() => {});
    return { ...this.getPublicStatus(), linked: isLinked, newSynced: this.syncedCount - beforeCount, backfilled };
  }

  async start(pairingPhone = '', isRetry = false, customLabel = '', forceFreshUnlinked = false) {
    if (customLabel) this.accountLabel = customLabel;
    // Let any in-flight `515 restartRequired` reconnection finish before starting a new QR socket.
    if (this.state === 'reconnecting' && !isRetry) {
      for (let i = 0; i < 15; i += 1) {
        if (this.state !== 'reconnecting') break;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    if (this.sock && this.state === 'open') {
      return this.getPublicStatus();
    }
    if (this.sock && (this.state === 'waiting_for_qr' || this.state === 'connecting') && !forceFreshUnlinked) {
      return this.getPublicStatus();
    }
    if (this.sock) {
      try {
        this.sock.end?.(undefined);
      } catch {
        // ignore old unlinked socket
      }
      this.sock = null;
    }
    if (!isRetry) {
      this.retries = 0;
    }

    await this.refreshBrandFilter(true);
    this.state = 'starting';
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.lastError = null;
    await this.writeSessionDoc(true);

    // Flush any pending creds write before reading auth state from Firestore (critical on 515 restart).
    await this.credsSaveQueue.catch(() => {});

    // If previous attempt failed before registration completed, clear partial keys so WhatsApp gets a clean pairing handshake.
    const registered = await isAuthRegistered(this.db, this.brandId, this.accountId);
    if (!registered && !isRetry) {
      await clearFirestoreAuthState(this.db, this.brandId, this.accountId).catch(() => {});
    }

    const { state, saveCreds } = await useFirestoreAuthState(this.db, this.brandId, this.accountId);
    let version;
    try {
      const res = await fetchLatestWaWebVersion();
      if (res?.version) version = res.version;
    } catch {
      // fallback to bundled version
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: this.logger,
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      shouldSyncHistoryMessage: (msg) => {
        const t = msg?.syncType;
        return (
          t === proto.HistorySync.HistorySyncType.INITIAL_BOOTSTRAP ||
          t === proto.HistorySync.HistorySyncType.RECENT ||
          t === proto.HistorySync.HistorySyncType.PUSH_NAME ||
          t === proto.HistorySync.HistorySyncType.ON_DEMAND ||
          t === proto.HistorySync.HistorySyncType.RECENT_CONVERSATIONS_ON_DEMAND
        );
      },
      getMessage: async () => undefined,
    });
    this.sock = sock;
    let pairingRequested = false;
    const cleanPhone = normalizePhoneDigits(pairingPhone);

    sock.ev.on('creds.update', () => {
      this.credsSaveQueue = this.credsSaveQueue
        .then(() => saveCreds())
        .catch(() => {});
    });

    sock.ev.on('lid-mapping.update', (m) => {
      this.lastEventAt = Date.now();
      if (m?.lid && m?.pn) this.rememberLid(m.lid, m.pn);
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      this.lastEventAt = Date.now();
      const updated = [];
      for (const c of contacts || []) {
        this.absorbContact(c);
        if (c?.id) updated.push(c.id);
      }
      if (updated.length > 0 && updated.length <= 40) {
        void this.backfillChatNamesFromMap(updated).catch(() => {});
      } else if (updated.length > 40) {
        this.scheduleFullBackfill();
      }
    });

    sock.ev.on('contacts.update', (contacts) => {
      this.lastEventAt = Date.now();
      const updated = [];
      for (const c of contacts || []) {
        this.absorbContact(c);
        if (c?.id) updated.push(c.id);
      }
      if (updated.length > 0 && updated.length <= 40) {
        void this.backfillChatNamesFromMap(updated).catch(() => {});
      } else if (updated.length > 40) {
        this.scheduleFullBackfill();
      }
    });

    sock.ev.on('chats.upsert', (chats) => {
      this.lastEventAt = Date.now();
      const updated = [];
      for (const c of chats || []) {
        this.absorbChat(c);
        if (c?.id) updated.push(c.id);
      }
      if (updated.length > 0 && updated.length <= 40) {
        void this.backfillChatNamesFromMap(updated).catch(() => {});
      } else if (updated.length > 40) {
        this.scheduleFullBackfill();
      }
    });

    sock.ev.on('messaging-history.set', async ({ contacts, chats, messages, lidPnMappings }) => {
      this.lastEventAt = Date.now();
      for (const m of lidPnMappings || []) this.rememberLid(m?.lid, m?.pn);
      for (const c of contacts || []) this.absorbContact(c);
      for (const c of chats || []) {
        this.absorbChat(c);
        if (Array.isArray(c?.messages)) {
          for (const entry of c.messages) {
            const inner = entry?.message || entry;
            if (inner?.key && !inner.key.fromMe && inner.pushName && !skipJid(inner.key.remoteJid) && !isJidGroup(inner.key.remoteJid)) {
              this.absorbPushNameFromKey(inner.key, inner.pushName);
            }
          }
        }
      }
      for (const m of messages || []) {
        const key = m?.key || {};
        if (!key.fromMe && m?.pushName && key.remoteJid && !skipJid(key.remoteJid) && !isJidGroup(key.remoteJid)) {
          this.absorbPushNameFromKey(key, m.pushName);
        }
      }
      await this.refreshBrandFilter().catch(() => {});

      // Respect brand config `messagesPerChat` (1 | 5 | 10 | 20) & `maxChatsPerSync` safely within Firestore free tier.
      const perChatLimit = [1, 5, 10, 20].includes(Number(this.messagesPerChat)) ? Number(this.messagesPerChat) : 10;
      const totalBatchLimit = Math.min(1000, Math.max(100, (this.maxChatsPerSync || 150) * perChatLimit));
      const sortedMsgs = [...(messages || [])].sort(
        (a, b) => Number(b?.messageTimestamp || 0) - Number(a?.messageTimestamp || 0),
      );
      const perChatCounts = new Map();
      let stored = 0;
      let filteredPersonal = 0;

      for (const m of sortedMsgs) {
        const rk = String(m?.key?.remoteJid || '');
        if (!rk || skipJid(rk) || isJidGroup(rk) || this.personalJidsSeen.has(rk)) continue;
        const cCount = perChatCounts.get(rk) || 0;
        if (cCount >= perChatLimit) continue;
        if (stored >= totalBatchLimit) break;

        const r = await this.ingestBaileysMessage(m).catch(() => ({ stored: false, reason: 'error' }));
        if (r?.stored) {
          perChatCounts.set(rk, cCount + 1);
          stored += 1;
        } else if (r?.reason === 'personal' || r?.reason === 'blocked') {
          this.personalJidsSeen.add(rk);
          perChatCounts.set(rk, perChatLimit);
          filteredPersonal += 1;
        }
      }

      for (const c of (chats || []).slice(0, this.maxChatsPerSync || 150)) {
        if (!Array.isArray(c?.messages)) continue;
        for (const entry of c.messages.slice(-perChatLimit)) {
          if (stored >= totalBatchLimit) break;
          const inner = entry?.message || entry;
          const rk = String(inner?.key?.remoteJid || '');
          if (!rk || skipJid(rk) || isJidGroup(rk) || this.personalJidsSeen.has(rk)) continue;
          const cCount = perChatCounts.get(rk) || 0;
          if (cCount >= perChatLimit) continue;
          const r = await this.ingestBaileysMessage(inner).catch(() => ({ stored: false }));
          if (r?.stored) {
            perChatCounts.set(rk, cCount + 1);
            stored += 1;
          } else if (r?.reason === 'personal' || r?.reason === 'blocked') {
            this.personalJidsSeen.add(rk);
            perChatCounts.set(rk, perChatLimit);
          }
        }
      }

      const backfilled = Date.now() - this.lastFullBackfillAt >= 60_000
        ? await this.backfillChatNamesFromMap().catch(() => 0)
        : 0;
      console.log(
        `[wa-cloud-scanner:${this.brandId}:${this.accountId}] history contacts=${contacts?.length || 0} saved=${this.savedNames.size} display=${this.displayNames.size} chats=${chats?.length || 0} msgs=${messages?.length || 0} perChat=${perChatLimit} stored=${stored} filtered=${filteredPersonal} backfilled=${backfilled}`,
      );
      await this.writeSessionDoc(true).catch(() => {});
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
      await this.refreshBrandFilter().catch(() => {});
      let stored = 0;
      for (const m of messages || []) {
        const r = await this.ingestBaileysMessage(m).catch(() => ({ stored: false }));
        if (r?.stored) stored += 1;
      }
      if (stored > 0) {
        console.log(`[wa-cloud-scanner:${this.brandId}:${this.accountId}] live upsert stored=${stored}`);
      }
      await this.writeSessionDoc().catch(() => {});
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        this.state = 'waiting_for_qr';
        this.qrDataUrl = await QRCode.toDataURL(qr, { width: 320 }).catch(() => null);
        if (cleanPhone && !pairingRequested) {
          pairingRequested = true;
          try {
            await new Promise((r) => setTimeout(r, 800));
            this.pairingCode = await sock.requestPairingCode(cleanPhone);
          } catch (pairErr) {
            this.lastError = `Pairing code error: ${pairErr instanceof Error ? pairErr.message : 'retry in a moment'}`;
          }
        }
        await this.writeSessionDoc(true).catch(() => {});
      }
      if (connection === 'connecting' && this.state !== 'waiting_for_qr') {
        this.state = 'connecting';
        await this.writeSessionDoc().catch(() => {});
      }
      if (connection === 'open') {
        this.state = 'open';
        this.qrDataUrl = null;
        this.pairingCode = null;
        this.retries = 0;
        this.lastError = null;
        this.linkedNumber = sock.user?.id ? `+${jidNormalizedUser(sock.user.id).split('@')[0]}` : null;
        if (this.linkedNumber) this.lastLinkedNumber = this.linkedNumber;
        if (state?.creds?.me?.id && !state.creds.registered) {
          state.creds.registered = true;
          this.credsSaveQueue = this.credsSaveQueue.then(() => saveCreds()).catch(() => {});
        }
        await this.writeSessionDoc(true).catch(() => {});
      }
      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const errMsg = lastDisconnect?.error?.message || 'Disconnected from WhatsApp Web.';
        console.error(`[wa-cloud-scanner:${this.brandId}:${this.accountId}] close status=${statusCode} msg=${errMsg}`);
        const wasWaitingQr = this.state === 'waiting_for_qr' || /QR refs attempts ended/i.test(errMsg);
        const isRestartRequired =
          statusCode === DisconnectReason.restartRequired ||
          statusCode === 515 ||
          /restart required/i.test(errMsg);
        this.sock = null;
        if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
          this.state = 'logged_out';
          this.qrDataUrl = null;
          this.pairingCode = null;
          this.lastError =
            statusCode === 401
              ? 'WhatsApp disconnected this link (conflict or logged out). Click Link QR in Cloud to re-link.'
              : 'Device was logged out from WhatsApp on phone. Re-scan QR to link again.';
          await clearFirestoreAuthState(this.db, this.brandId, this.accountId).catch(() => {});
          await this.writeSessionDoc(true).catch(() => {});
        } else if (isRestartRequired) {
          // 515 restartRequired arrives right after QR scan / pairing code to complete link — must run BEFORE `wasWaitingQr`!
          this.state = 'reconnecting';
          this.qrDataUrl = null;
          this.pairingCode = null;
          this.lastError = null;
          await this.writeSessionDoc(true).catch(() => {});
          setTimeout(() => {
            void this.start(pairingPhone, true);
          }, 300);
        } else if (wasWaitingQr) {
          // NEVER loop-retry QR handshakes in background — avoids WhatsApp "Can't link new devices right now" rate limits!
          this.state = 'idle';
          this.qrDataUrl = null;
          this.pairingCode = null;
          this.lastError = 'QR timed out. Click Link QR in Cloud when ready to scan (or enter phone number for 8-digit code).';
          await this.writeSessionDoc(true).catch(() => {});
        } else if (statusCode === DisconnectReason.connectionReplaced) {
          this.state = 'replaced';
          this.lastError = 'Session was replaced by another connection.';
          await this.writeSessionDoc(true).catch(() => {});
        } else if (this.retries < 3) {
          this.retries += 1;
          this.state = 'reconnecting';
          this.lastError = `Status ${statusCode || '?'}: ${errMsg}`;
          await this.writeSessionDoc().catch(() => {});
          setTimeout(() => {
            void this.start(pairingPhone, true);
          }, 3000 * this.retries);
        } else {
          this.state = 'disconnected';
          this.lastError = `Status ${statusCode || '?'}: ${errMsg}`;
          await this.writeSessionDoc(true).catch(() => {});
        }
      }
    });

    for (let i = 0; i < 16; i += 1) {
      if (this.state === 'waiting_for_qr' || this.state === 'open' || this.state === 'logged_out') break;
      await new Promise((r) => setTimeout(r, 400));
    }
    return this.getPublicStatus();
  }

  async logout() {
    try {
      await this.sock?.logout?.();
    } catch {
      // ignore
    }
    try {
      this.sock?.end?.(undefined);
    } catch {
      // ignore
    }
    this.sock = null;
    this.state = 'idle';
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.linkedNumber = null;
    this.lastLinkedNumber = null;
    this.lastError = null;
    this.syncedCount = 0;
    this.syncedChatsSet.clear();
    await clearFirestoreAuthState(this.db, this.brandId, this.accountId);
    await this.writeSessionDoc(true, true);
    return this.getPublicStatus();
  }
}

export class CloudScannerManager {
  constructor(db) {
    this.db = db;
    this.sessions = new Map();
  }

  sessionFor(brandId, accountId = 'default', label = '') {
    const cleanBrand = String(brandId || '').trim();
    const cleanAcc = String(accountId || 'default').trim() || 'default';
    if (!cleanBrand) throw new Error('brandId is required.');
    const key = `${cleanBrand}::${cleanAcc}`;
    let s = this.sessions.get(key);
    if (!s) {
      s = new BrandScannerSession(this.db, cleanBrand, cleanAcc, label);
      this.sessions.set(key, s);
    } else if (label) {
      s.accountLabel = label;
    }
    return s;
  }

  async bootExistingSessions() {
    const brandsSnap = await this.db.collection('brands').get();
    for (const doc of brandsSnap.docs) {
      const accSnap = await this.db.collection(`brands/${doc.id}/waAccounts`).get();
      if (!accSnap.empty) {
        for (const acc of accSnap.docs) {
          if (acc.data()?.mode !== 'scanner_readonly') continue;
          const registered = await isAuthRegistered(this.db, doc.id, acc.id);
          if (!registered) continue;
          const s = this.sessionFor(doc.id, acc.id, String(acc.data()?.label || ''));
          void s.start().catch(() => {});
        }
      } else if (doc.data()?.whatsapp?.mode === 'scanner_readonly') {
        const registered = await isAuthRegistered(this.db, doc.id, 'default');
        if (registered) {
          const s = this.sessionFor(doc.id, 'default');
          void s.start().catch(() => {});
        }
      }
    }
  }
}
