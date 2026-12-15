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

/**
 * Persists a filtered business message strictly inside `brands/{brandId}/waChats/{docId}`.
 * Unknown numbers (`savedName` empty) and contacts containing `enq`/business markers pass;
 * saved personal contacts without business markers stay out of Firestore.
 */
export async function persistScannedMessageToBrand({
  db,
  brandId,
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
  const stableId = String(docId || digits || '').trim();
  if (!stableId) return { stored: false, reason: 'invalid_phone' };

  const effectiveSavedName = savedName !== undefined ? String(savedName || '') : String(customerName || '');
  const check = classifyScannerContact(
    { savedName: effectiveSavedName, phone: digits || stableId, isGroup: Boolean(isGroup) },
    filterCfg,
  );
  if (!check.allowed) {
    return { stored: false, reason: check.reason };
  }

  const chatRef = db.doc(`brands/${brandId}/waChats/${stableId}`);
  const msgRef = chatRef.collection('messages').doc(String(msgId || `wa-${Date.now()}`));
  const by = fromMe ? 'staff_phone' : 'customer';

  await msgRef.set(
    {
      id: msgRef.id,
      chatId: stableId,
      brandId,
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

  const formattedPhone = digits ? `+${digits}` : stableId;
  const shownName =
    String(effectiveSavedName || displayName || customerName || '').trim() ||
    (prev?.customerName && prev.customerName !== formattedPhone ? prev.customerName : formattedPhone);

  const customerType =
    prev?.customerType ||
    (check.label === 'student' ? 'student' : 'new_enquiry');

  const patch = {
    id: stableId,
    brandId,
    source: 'scanner',
    phone: formattedPhone,
    chatJid: chatJid || `${stableId}@s.whatsapp.net`,
    customerName:
      prev?.customerName && prev.customerName !== formattedPhone && shownName === formattedPhone
        ? prev.customerName
        : shownName,
    label: check.label,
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
  return { stored: true, label: check.label, phone: digits || stableId };
}

class BrandScannerSession {
  constructor(db, brandId) {
    this.db = db;
    this.brandId = brandId;
    this.sock = null;
    this.state = 'idle';
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.linkedNumber = null;
    this.lastError = null;
    this.retries = 0;
    this.lidMap = new Map();
    /** Phonebook-saved contact names ONLY (used to decide unknown vs saved personal contact). */
    this.savedNames = new Map();
    /** Public profile / push names (shown for readability, never treated as saved personal contacts). */
    this.displayNames = new Map();
    this.filterCfg = undefined;
    this.syncedCount = 0;
    this.syncedChatsSet = new Set();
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
      // Only treat chat.name as a saved marker when it explicitly carries an enq/student tag;
      // otherwise hold it as displayName so unknown numbers are not dropped as personal contacts.
      if (/enq/i.test(String(c.name))) {
        this.savedNames.set(jid, String(c.name));
      } else {
        this.displayNames.set(jid, String(c.name));
      }
    }
  }

  async refreshBrandFilter() {
    const snap = await this.db.doc(`brands/${this.brandId}`).get();
    if (!snap.exists) throw new Error(`Brand "${this.brandId}" not found.`);
    const wa = snap.data()?.whatsapp || {};
    this.filterCfg = {
      personalFilter: wa.personalFilter !== false,
      businessMarkers: wa.businessMarkers,
      blockedPhones: wa.blockedPhones ?? [],
    };
    return wa;
  }

  async writeSessionDoc() {
    const now = new Date().toISOString();
    await this.db.doc(`brands/${this.brandId}/waSession/state`).set(
      {
        brandId: this.brandId,
        state: this.state,
        linkedNumber: this.linkedNumber,
        qrDataUrl: this.state === 'waiting_for_qr' ? this.qrDataUrl : null,
        pairingCode: this.pairingCode,
        syncedChats: this.syncedChatsSet.size || this.syncedCount,
        lastSyncAt: now,
        lastError: this.lastError,
        updatedAt: now,
      },
      { merge: true },
    );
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

  getPublicStatus() {
    return {
      brandId: this.brandId,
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
      this.syncedChatsSet.add(docId);
    }
    return res;
  }

  async syncNow() {
    await this.refreshBrandFilter().catch(() => {});
    if (this.sock && this.state === 'open') {
      await this.sock
        .resyncAppState(['critical_block', 'critical_unblock_low', 'regular_high', 'regular_low', 'regular'], false)
        .catch(() => {});
    }
    await this.writeSessionDoc().catch(() => {});
    return this.getPublicStatus();
  }

  async start(pairingPhone = '', isRetry = false) {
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

    const { state, saveCreds } = await useFirestoreAuthState(this.db, this.brandId);
    let version;
    try {
      const res = await fetchLatestWaWebVersion();
      if (res?.version) version = res.version;
    } catch {
      // use bundled Baileys WA Web version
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
      for (const c of contacts || []) this.absorbContact(c);
    });

    sock.ev.on('contacts.update', (contacts) => {
      for (const c of contacts || []) this.absorbContact(c);
    });

    sock.ev.on('chats.upsert', (chats) => {
      for (const c of chats || []) this.absorbChat(c);
    });

    sock.ev.on('messaging-history.set', async ({ contacts, chats, messages, lidPnMappings }) => {
      for (const m of lidPnMappings || []) this.rememberLid(m?.lid, m?.pn);
      for (const c of contacts || []) this.absorbContact(c);
      for (const c of chats || []) this.absorbChat(c);
      await this.refreshBrandFilter().catch(() => {});

      const sortedMsgs = [...(messages || [])].sort(
        (a, b) => Number(b?.messageTimestamp || 0) - Number(a?.messageTimestamp || 0),
      );
      const perChatCounts = new Map();
      let stored = 0;
      let filteredPersonal = 0;

      for (const m of sortedMsgs) {
        const rk = String(m?.key?.remoteJid || '');
        const cCount = perChatCounts.get(rk) || 0;
        if (cCount >= 10) continue;
        perChatCounts.set(rk, cCount + 1);
        if (stored >= 600) break;

        const r = await this.ingestBaileysMessage(m).catch(() => ({ stored: false, reason: 'error' }));
        if (r?.stored) stored += 1;
        else if (r?.reason === 'personal' || r?.reason === 'blocked') filteredPersonal += 1;
      }

      // Also save inline chat.messages from history chats list if not already seen
      for (const c of chats || []) {
        if (!Array.isArray(c?.messages)) continue;
        for (const entry of c.messages.slice(-5)) {
          const inner = entry?.message || entry;
          if (inner?.key) {
            const r = await this.ingestBaileysMessage(inner).catch(() => ({ stored: false }));
            if (r?.stored) stored += 1;
          }
        }
      }

      console.log(
        `[wa-cloud-scanner:${this.brandId}] history contacts=${contacts?.length || 0} chats=${chats?.length || 0} msgs=${messages?.length || 0} stored=${stored} filteredPersonal=${filteredPersonal}`,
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
        console.log(`[wa-cloud-scanner:${this.brandId}] live upsert stored=${stored}`);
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
        await this.writeSessionDoc().catch(() => {});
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
        await this.writeSessionDoc().catch(() => {});
      }
      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const errMsg = lastDisconnect?.error?.message || 'Disconnected from WhatsApp Web.';
        console.error(`[wa-cloud-scanner:${this.brandId}] close status=${statusCode} msg=${errMsg}`);
        this.sock = null;
        if (statusCode === DisconnectReason.loggedOut) {
          this.state = 'logged_out';
          this.qrDataUrl = null;
          this.lastError = 'Device was logged out from WhatsApp on phone. Re-scan QR to link again.';
          await clearFirestoreAuthState(this.db, this.brandId).catch(() => {});
          await this.writeSessionDoc().catch(() => {});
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
    await clearFirestoreAuthState(this.db, this.brandId);
    await this.writeSessionDoc();
    return this.getPublicStatus();
  }
}

export class CloudScannerManager {
  constructor(db) {
    this.db = db;
    this.sessions = new Map();
  }

  sessionFor(brandId) {
    const clean = String(brandId || '').trim();
    if (!clean) throw new Error('brandId is required.');
    let s = this.sessions.get(clean);
    if (!s) {
      s = new BrandScannerSession(this.db, clean);
      this.sessions.set(clean, s);
    }
    return s;
  }

  async bootExistingSessions() {
    const brandsSnap = await this.db.collection('brands').where('whatsapp.mode', '==', 'scanner_readonly').get();
    for (const doc of brandsSnap.docs) {
      const authSnap = await this.db.doc(`brands/${doc.id}/integrationSecrets/waScannerAuth`).get();
      if (authSnap.exists) {
        const s = this.sessionFor(doc.id);
        void s.start().catch(() => {});
      }
    }
  }
}
