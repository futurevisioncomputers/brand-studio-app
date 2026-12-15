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
 * Persists a filtered business message strictly inside `brands/{brandId}/waChats/{phoneDigits}`.
 * Exported directly for unit-testing strict per-brand isolation without requiring a live socket.
 */
export async function persistScannedMessageToBrand({
  db,
  brandId,
  phone,
  customerName,
  chatJid,
  msgId,
  text,
  adTitle,
  fromMe,
  tsIso,
  isGroup,
  filterCfg,
}) {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return { stored: false, reason: 'invalid_phone' };

  const check = classifyScannerContact({ name: customerName, phone: digits, isGroup: Boolean(isGroup) }, filterCfg);
  if (!check.allowed) {
    return { stored: false, reason: check.reason };
  }

  const chatRef = db.doc(`brands/${brandId}/waChats/${digits}`);
  const msgRef = chatRef.collection('messages').doc(String(msgId || `wa-${Date.now()}`));
  const by = fromMe ? 'staff_phone' : 'customer';

  await msgRef.set(
    {
      id: msgRef.id,
      chatId: digits,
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

  const customerType =
    prev?.customerType ||
    (check.label === 'student' ? 'student' : check.label === 'new' ? 'new_enquiry' : 'new_enquiry');

  const patch = {
    id: digits,
    brandId,
    source: 'scanner',
    phone: `+${digits}`,
    chatJid: chatJid || `${digits}@s.whatsapp.net`,
    customerName: prev?.customerName && prev.customerName !== `+${digits}` ? prev.customerName : customerName || `+${digits}`,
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
  return { stored: true, label: check.label, phone: digits };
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
    this.contactNames = new Map();
    this.filterCfg = undefined;
    this.syncedCount = 0;
    this.logger = pino({ level: process.env.LOG_LEVEL || 'warn' });
  }

  canonicalChat(jid, alt) {
    if (!jid) return '';
    if (isLidUser(jid)) {
      if (alt && isPnUser(alt)) {
        const lid = jidNormalizedUser(jid);
        const pn = jidNormalizedUser(alt);
        this.lidMap.set(lid, pn);
        return pn;
      }
      return this.lidMap.get(jidNormalizedUser(jid)) || jidNormalizedUser(jid);
    }
    return isJidGroup(jid) ? jid : jidNormalizedUser(jid);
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
        syncedChats: this.syncedCount,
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
      syncedChats: this.syncedCount,
      lastError: this.lastError,
      sendingEnabled: false,
    };
  }

  async ingestBaileysMessage(msg) {
    const key = msg?.key || {};
    if (skipJid(key.remoteJid) || !msg?.message) return;
    if (isJidGroup(key.remoteJid)) return;

    const chatJid = this.canonicalChat(key.remoteJid, key.remoteJidAlt);
    if (!chatJid || isLidUser(chatJid)) return;
    const phone = normalizePhoneDigits(chatJid.split('@')[0] || '');
    if (!phone) return;

    const { text, adTitle } = extractBaileysMessageText(msg.message);
    if (!text && !adTitle) return;

    const contactName =
      this.contactNames.get(chatJid) ||
      (!key.fromMe ? msg.pushName : '') ||
      `+${phone}`;
    const unixSec = Number(msg.messageTimestamp);
    const tsIso =
      Number.isFinite(unixSec) && unixSec > 0 ? new Date(unixSec * 1000).toISOString() : new Date().toISOString();

    const res = await persistScannedMessageToBrand({
      db: this.db,
      brandId: this.brandId,
      phone,
      customerName: contactName,
      chatJid,
      msgId: key.id || `scan-${Date.now().toString(36)}`,
      text: text || `[Ad enquiry] ${adTitle}`,
      adTitle,
      fromMe: Boolean(key.fromMe),
      tsIso,
      isGroup: false,
      filterCfg: this.filterCfg,
    });
    if (res.stored) this.syncedCount += 1;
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

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const c of contacts || []) {
        const lid = c.lid || (isLidUser(c.id) ? c.id : null);
        const pn = c.phoneNumber || (isPnUser(c.id) ? c.id : null);
        if (lid && pn) this.lidMap.set(jidNormalizedUser(lid), jidNormalizedUser(pn));
        const jid = pn ? jidNormalizedUser(pn) : c.id ? jidNormalizedUser(c.id) : '';
        const name = c.name || c.verifiedName || c.notify || '';
        if (jid && name) this.contactNames.set(jid, name);
      }
    });

    sock.ev.on('chats.upsert', (chats) => {
      for (const c of chats || []) {
        if (!c?.id || skipJid(c.id)) continue;
        if (c.lidJid && isPnUser(c.id)) this.lidMap.set(jidNormalizedUser(c.lidJid), jidNormalizedUser(c.id));
        const jid = this.canonicalChat(c.id, c.pnJid || null);
        if (jid && c.name) this.contactNames.set(jid, c.name);
      }
    });

    sock.ev.on('messaging-history.set', async ({ contacts, chats, messages }) => {
      for (const c of contacts || []) {
        const lid = c.lid || (isLidUser(c.id) ? c.id : null);
        const pn = c.phoneNumber || (isPnUser(c.id) ? c.id : null);
        if (lid && pn) this.lidMap.set(jidNormalizedUser(lid), jidNormalizedUser(pn));
        const jid = pn ? jidNormalizedUser(pn) : c.id ? jidNormalizedUser(c.id) : '';
        const name = c.name || c.verifiedName || c.notify || '';
        if (jid && name) this.contactNames.set(jid, name);
      }
      for (const c of chats || []) {
        if (c?.id && !skipJid(c.id) && c.name) {
          this.contactNames.set(this.canonicalChat(c.id, c.pnJid || null), c.name);
        }
      }
      await this.refreshBrandFilter().catch(() => {});
      for (const m of (messages || []).slice(-300)) {
        await this.ingestBaileysMessage(m).catch(() => {});
      }
      await this.writeSessionDoc().catch(() => {});
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
      await this.refreshBrandFilter().catch(() => {});
      for (const m of messages || []) {
        await this.ingestBaileysMessage(m).catch(() => {});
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

    // Briefly wait for initial QR or immediate open before returning response to Brand Studio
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
      // ignore if socket already closed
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
