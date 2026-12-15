import {
  Browsers,
  DisconnectReason,
  fetchLatestWaWebVersion,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isJidStatusBroadcast,
  isLidUser,
  isPnUser,
  jidNormalizedUser,
  makeWASocket,
} from '@whiskeysockets/baileys';
import { FieldValue } from 'firebase-admin/firestore';
import pino from 'pino';
import QRCode from 'qrcode';
import { classifyScannerContact, extractBaileysMessageText, normalizePhoneDigits } from './filter.mjs';
import { clearFirestoreAuthState, useFirestoreAuthState } from './firestoreAuth.mjs';

const skipJid = (jid) => !jid || isJidBroadcast(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid);

export function chatDocIdFor(accountId, customerDocId) {
  const cleanAcc = String(accountId || 'default').trim() || 'default';
  return cleanAcc === 'default' ? customerDocId : `${cleanAcc}__${customerDocId}`;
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
  customerName,
  chatJid,
  docId,
  msgId,
  text,
  adTitle,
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
  if (!check.allowed) {
    return { stored: false, reason: check.reason };
  }

  const cleanAcc = String(accountId || 'default').trim() || 'default';
  const storedDocId = chatDocIdFor(cleanAcc, customerKey);
  const chatRef = db.doc(`brands/${brandId}/waChats/${storedDocId}`);
  const msgRef = chatRef.collection('messages').doc(String(msgId || `wa-${Date.now()}`));
  const by = fromMe ? 'staff_phone' : 'customer';

  const msgExists = (await msgRef.get()).exists;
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
      ts: tsIso,
      waMessageId: msgRef.id,
    },
    { merge: true },
  );

  const existing = await chatRef.get();
  const prev = existing.exists ? existing.data() : null;
  const prevLatest = prev?.lastMessageAt ? String(prev.lastMessageAt) : '';
  const isNewer = !prevLatest || tsIso >= prevLatest;

  const formattedPhone = digits ? `+${digits}` : customerKey;
  const candidateName = String(effectiveSavedName || displayName || customerName || '').trim();
  const prevNameIsJustPhone = !prev?.customerName || prev.customerName === formattedPhone;
  const resolvedName =
    candidateName && candidateName !== formattedPhone
      ? candidateName
      : !prevNameIsJustPhone
        ? String(prev.customerName)
        : formattedPhone;

  const isSavedEnq = check.label === 'enquiry' || Boolean(prev?.isSavedEnq && check.label !== 'student');
  const customerType =
    prev?.customerType ||
    (check.label === 'student' ? 'student' : 'new_enquiry');

  const curStaffReplies = Number(prev?.staffReplyCount || 0) + (!msgExists && fromMe ? 1 : 0);
  const derivedStep =
    check.label === 'new' && !isSavedEnq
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
    label: check.label,
    isSavedEnq,
    followUpStep: derivedStep,
    ...(!msgExists && fromMe ? { staffReplyCount: FieldValue.increment(1) } : prev?.staffReplyCount === undefined ? { staffReplyCount: 0 } : {}),
    ...(mergedKeywords.length > 0 ? { matchedKeywords: mergedKeywords } : {}),
    customerType,
    ...(adTitle && !prev?.adTitle ? { adTitle: String(adTitle).slice(0, 200) } : {}),
    updatedAt: new Date().toISOString(),
  };

  if (isNewer) {
    patch.lastText = String(text || '').slice(0, 200);
    patch.lastMessageBy = fromMe ? 'staff' : 'customer';
    patch.lastMessageAt = tsIso;
    if (fromMe) {
      patch.lastStaffAt = tsIso;
      if (!prev?.stage || prev.stage === 'unanswered') patch.stage = 'quoted';
    } else {
      patch.lastCustomerAt = tsIso;
      patch.stage = prev?.customerType === 'student' ? 'student_active' : 'unanswered';
      patch.unread = FieldValue.increment(1);
    }
    patch.status = 'open';
  }

  await chatRef.set(patch, { merge: true });
  return { stored: true, label: check.label, phone: digits || customerKey, docId: storedDocId };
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
    this.lastError = null;
    this.retries = 0;
    this.lidMap = new Map();
    this.savedNames = new Map();
    this.displayNames = new Map();
    this.filterCfg = undefined;
    this.syncedCount = 0;
    this.syncedChatsSet = new Set();
    this.lastFilterRefreshAt = 0;
    this.lastSessionWriteAt = 0;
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

  absorbContact(c) {
    if (!c?.id) return;
    const lid = c.lid || (isLidUser(c.id) ? c.id : null);
    const pn = c.phoneNumber || (isPnUser(c.id) ? c.id : null);
    if (lid && pn) this.rememberLid(lid, pn);
    const jid = pn ? jidNormalizedUser(pn) : jidNormalizedUser(c.id);
    if (!jid) return;
    if (c.name) this.savedNames.set(jid, String(c.name));
    const pub = c.verifiedName || c.notify || '';
    if (pub) this.displayNames.set(jid, String(pub));
  }

  absorbChat(c) {
    if (!c?.id || skipJid(c.id)) return;
    if (c.lidJid && isPnUser(c.id)) this.rememberLid(c.lidJid, c.id);
    const jid = isLidUser(c.id)
      ? (c.pnJid && isPnUser(c.pnJid) ? jidNormalizedUser(c.pnJid) : this.lidMap.get(jidNormalizedUser(c.id)) || jidNormalizedUser(c.id))
      : jidNormalizedUser(c.id);
    if (!jid) return;
    if (c.name) {
      if (/enq/i.test(String(c.name))) {
        this.savedNames.set(jid, String(c.name));
      } else {
        this.displayNames.set(jid, String(c.name));
      }
    }
  }

  async backfillChatNamesFromMap(jids) {
    for (const jid of jids) {
      if (!jid || isJidGroup(jid) || skipJid(jid)) continue;
      const name = this.savedNames.get(jid) || this.displayNames.get(jid);
      if (!name) continue;
      const digits = normalizePhoneDigits(jid.split('@')[0] || '');
      if (!digits) continue;
      const key = isLidUser(jid) ? `lid_${digits}` : digits;
      const storedId = chatDocIdFor(this.accountId, key);
      const ref = this.db.doc(`brands/${this.brandId}/waChats/${storedId}`);
      const snap = await ref.get().catch(() => null);
      if (snap?.exists) {
        const formatted = `+${digits}`;
        if (!snap.data()?.customerName || snap.data()?.customerName === formatted) {
          await ref.update({ customerName: name }).catch(() => {});
        }
      }
    }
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
    };
    const accSnap = await this.db.doc(`brands/${this.brandId}/waAccounts/${this.accountId}`).get().catch(() => null);
    if (accSnap?.exists && accSnap.data()?.label) {
      this.accountLabel = String(accSnap.data().label);
    }
    this.lastFilterRefreshAt = Date.now();
    return wa;
  }

  async writeSessionDoc(force = false) {
    if (!force && Date.now() - this.lastSessionWriteAt < 15_000) {
      return;
    }
    this.lastSessionWriteAt = Date.now();
    const now = new Date().toISOString();
    const payload = {
      brandId: this.brandId,
      accountId: this.accountId,
      accountLabel: this.accountLabel,
      state: this.state,
      linkedNumber: this.linkedNumber,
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

    const { text, adTitle } = extractBaileysMessageText(msg.message);
    if (!text && !adTitle) return { stored: false, reason: 'empty_text' };

    const normLid = isLidUser(key.remoteJid) ? jidNormalizedUser(key.remoteJid) : '';
    const savedName =
      this.savedNames.get(chatJid) ??
      (normLid ? this.savedNames.get(normLid) : undefined) ??
      '';
    if (!key.fromMe && msg.pushName) {
      this.displayNames.set(chatJid, String(msg.pushName));
    }
    const displayName =
      this.displayNames.get(chatJid) ||
      (normLid ? this.displayNames.get(normLid) : '') ||
      (!key.fromMe ? msg.pushName : '') ||
      (isLid ? `WhatsApp User ${phoneDigits.slice(-4)}` : `+${phoneDigits}`);

    const unixSec = Number(msg.messageTimestamp);
    const tsIso =
      Number.isFinite(unixSec) && unixSec > 0 ? new Date(unixSec * 1000).toISOString() : new Date().toISOString();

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
      chatJid,
      msgId: key.id || `scan-${Date.now().toString(36)}`,
      text: text || `[Ad enquiry] ${adTitle}`,
      adTitle,
      fromMe: Boolean(key.fromMe),
      tsIso,
      isGroup: false,
      filterCfg: this.filterCfg,
    });
    if (res.stored) {
      this.syncedCount += 1;
      this.syncedChatsSet.add(res.docId || docId);
    }
    return res;
  }

  async syncNow() {
    await this.refreshBrandFilter().catch(() => {});
    if (!this.sock && (this.state === 'idle' || this.state === 'disconnected')) {
      await this.start().catch(() => {});
    }
    if (this.sock && this.state === 'open') {
      await this.sock
        .resyncAppState(['critical_block', 'critical_unblock_low', 'regular_high', 'regular_low', 'regular'], false)
        .catch(() => {});
    }
    await this.backfillChatNamesFromMap([...this.savedNames.keys(), ...this.displayNames.keys()].slice(0, 100)).catch(
      () => {},
    );
    await this.writeSessionDoc().catch(() => {});
    return this.getPublicStatus();
  }

  async start(pairingPhone = '', isRetry = false, customLabel = '') {
    if (customLabel) this.accountLabel = customLabel;
    if (this.sock && (this.state === 'open' || this.state === 'waiting_for_qr' || this.state === 'connecting')) {
      return this.getPublicStatus();
    }
    if (!isRetry) {
      this.retries = 0;
    }

    await this.refreshBrandFilter();
    this.state = 'starting';
    this.lastError = null;
    await this.writeSessionDoc();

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
      syncFullHistory: true,
      markOnlineOnConnect: false,
      shouldSyncHistoryMessage: () => true,
      getMessage: async () => undefined,
    });
    this.sock = sock;
    let pairingRequested = false;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('lid-mapping.update', (m) => {
      if (m?.lid && m?.pn) this.rememberLid(m.lid, m.pn);
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      const updated = [];
      for (const c of contacts || []) {
        this.absorbContact(c);
        if (c?.id) updated.push(c.id);
      }
      if (updated.length > 0) void this.backfillChatNamesFromMap(updated.slice(0, 40)).catch(() => {});
    });

    sock.ev.on('contacts.update', (contacts) => {
      const updated = [];
      for (const c of contacts || []) {
        this.absorbContact(c);
        if (c?.id) updated.push(c.id);
      }
      if (updated.length > 0) void this.backfillChatNamesFromMap(updated.slice(0, 40)).catch(() => {});
    });

    sock.ev.on('chats.upsert', (chats) => {
      const updated = [];
      for (const c of chats || []) {
        this.absorbChat(c);
        if (c?.id) updated.push(c.id);
      }
      if (updated.length > 0) void this.backfillChatNamesFromMap(updated.slice(0, 40)).catch(() => {});
    });

    sock.ev.on('messaging-history.set', async ({ contacts, chats, messages, lidPnMappings }) => {
      for (const m of lidPnMappings || []) this.rememberLid(m?.lid, m?.pn);
      for (const c of contacts || []) this.absorbContact(c);
      for (const c of chats || []) this.absorbChat(c);
      await this.refreshBrandFilter().catch(() => {});

      // Bound memory cleanly in Cloud Run: pick at most 6 newest messages per chat, up to 250 total messages per sync batch.
      const sortedMsgs = [...(messages || [])].sort(
        (a, b) => Number(b?.messageTimestamp || 0) - Number(a?.messageTimestamp || 0),
      );
      const perChatCounts = new Map();
      let stored = 0;
      let filteredPersonal = 0;

      for (const m of sortedMsgs) {
        const rk = String(m?.key?.remoteJid || '');
        const cCount = perChatCounts.get(rk) || 0;
        if (cCount >= 6) continue;
        perChatCounts.set(rk, cCount + 1);
        if (stored >= 250) break;

        const r = await this.ingestBaileysMessage(m).catch(() => ({ stored: false, reason: 'error' }));
        if (r?.stored) stored += 1;
        else if (r?.reason === 'personal' || r?.reason === 'blocked') filteredPersonal += 1;
      }

      for (const c of chats || []) {
        if (!Array.isArray(c?.messages)) continue;
        for (const entry of c.messages.slice(-4)) {
          const inner = entry?.message || entry;
          if (inner?.key) {
            const r = await this.ingestBaileysMessage(inner).catch(() => ({ stored: false }));
            if (r?.stored) stored += 1;
          }
        }
      }

      console.log(
        `[wa-cloud-scanner:${this.brandId}:${this.accountId}] history contacts=${contacts?.length || 0} chats=${chats?.length || 0} msgs=${messages?.length || 0} stored=${stored} filtered=${filteredPersonal}`,
      );
      await this.writeSessionDoc().catch(() => {});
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
        const cleanPhone = normalizePhoneDigits(pairingPhone);
        if (cleanPhone && !pairingRequested) {
          pairingRequested = true;
          try {
            this.pairingCode = await sock.requestPairingCode(cleanPhone);
          } catch {
            // fallback to QR image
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
        await this.writeSessionDoc(true).catch(() => {});
      }
      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const errMsg = lastDisconnect?.error?.message || 'Disconnected from WhatsApp Web.';
        console.error(`[wa-cloud-scanner:${this.brandId}:${this.accountId}] close status=${statusCode} msg=${errMsg}`);
        this.sock = null;
        if (statusCode === DisconnectReason.loggedOut) {
          this.state = 'logged_out';
          this.qrDataUrl = null;
          this.lastError = 'Device was logged out from WhatsApp on phone. Re-scan QR to link again.';
          await clearFirestoreAuthState(this.db, this.brandId, this.accountId).catch(() => {});
          await this.writeSessionDoc(true).catch(() => {});
        } else if (statusCode === DisconnectReason.connectionReplaced) {
          this.state = 'replaced';
          this.lastError = 'Session was replaced by another connection.';
          await this.writeSessionDoc().catch(() => {});
        } else if (statusCode === DisconnectReason.restartRequired) {
          this.state = 'reconnecting';
          await this.writeSessionDoc().catch(() => {});
          setTimeout(() => {
            void this.start(pairingPhone, true);
          }, 200);
        } else if (this.retries < 5) {
          this.retries += 1;
          this.state = 'reconnecting';
          this.lastError = `Status ${statusCode || '?'}: ${errMsg}`;
          await this.writeSessionDoc().catch(() => {});
          setTimeout(() => {
            void this.start(pairingPhone, true);
          }, 2000 * this.retries);
        } else {
          this.state = 'disconnected';
          this.lastError = `Status ${statusCode || '?'}: ${errMsg}`;
          await this.writeSessionDoc().catch(() => {});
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
    this.lastError = null;
    this.syncedCount = 0;
    this.syncedChatsSet.clear();
    await clearFirestoreAuthState(this.db, this.brandId, this.accountId);
    await this.writeSessionDoc();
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
          const s = this.sessionFor(doc.id, acc.id, String(acc.data()?.label || ''));
          void s.start().catch(() => {});
        }
      } else if (doc.data()?.whatsapp?.mode === 'scanner_readonly') {
        const authSnap = await this.db.doc(`brands/${doc.id}/integrationSecrets/waScannerAuth`).get();
        if (authSnap.exists) {
          const s = this.sessionFor(doc.id, 'default');
          void s.start().catch(() => {});
        }
      }
    }
  }
}
