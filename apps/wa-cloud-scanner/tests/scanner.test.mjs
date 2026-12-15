import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyScannerContact, extractBaileysMessageText } from '../src/filter.mjs';
import { clearFirestoreAuthState, useFirestoreAuthState } from '../src/firestoreAuth.mjs';
import { persistScannedMessageToBrand } from '../src/scannerManager.mjs';

function makeMockDb() {
  const store = new Map();
  const makeDoc = (path) => ({
    id: path.split('/').pop(),
    path,
    async get() {
      const data = store.get(path);
      return { exists: data !== undefined, data: () => data };
    },
    async set(val, opts) {
      const prev = opts?.merge ? store.get(path) || {} : {};
      store.set(path, { ...prev, ...val });
    },
    collection(sub) {
      return {
        doc: (id) => makeDoc(`${path}/${sub}/${id}`),
      };
    },
  });
  return {
    store,
    doc: (p) => makeDoc(p),
  };
}

test('drops personal saved contacts before writing to Firestore', async () => {
  const res = classifyScannerContact({ name: 'Mom Home', phone: '919800001111', isGroup: false });
  assert.equal(res.allowed, false);

  const db = makeMockDb();
  const saved = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800001111',
    customerName: 'Mom Home',
    chatJid: '919800001111@s.whatsapp.net',
    msgId: 'm1',
    text: 'Dinner ready?',
    adTitle: null,
    fromMe: false,
    tsIso: '2026-12-15T08:00:00.000Z',
    isGroup: false,
  });
  assert.equal(saved.stored, false);
  assert.equal(db.store.size, 0);
});

test('allows unknown numbers with public pushName and contacts with enq in saved name', async () => {
  const db = makeMockDb();
  const unknownWithPush = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800007777',
    savedName: '',
    displayName: 'Rohan Patel',
    chatJid: '919800007777@s.whatsapp.net',
    msgId: 'm-u-1',
    text: 'Python course details?',
    adTitle: null,
    fromMe: false,
    tsIso: '2026-12-15T09:00:00.000Z',
    isGroup: false,
  });
  assert.equal(unknownWithPush.stored, true);
  assert.equal(unknownWithPush.label, 'new');
  assert.equal(db.store.get('brands/futurevision/waChats/919800007777').customerName, 'Rohan Patel');

  const compactEnq = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800008888',
    savedName: 'PriyaEnq',
    displayName: 'PriyaEnq',
    chatJid: '919800008888@s.whatsapp.net',
    msgId: 'm-e-1',
    text: 'Timing for weekend batch?',
    adTitle: null,
    fromMe: false,
    tsIso: '2026-12-15T09:05:00.000Z',
    isGroup: false,
  });
  assert.equal(compactEnq.stored, true);
  assert.equal(compactEnq.label, 'enquiry');
});

test('keeps chats from multiple numbers connected to the same brand strictly separate', async () => {
  const db = makeMockDb();
  const a1 = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    accountId: 'vesu',
    accountLabel: 'Vesu Desk',
    accountPhone: '+919825771678',
    phone: '919800001234',
    savedName: 'Kiran Enq',
    displayName: 'Kiran Enq',
    chatJid: '919800001234@s.whatsapp.net',
    msgId: 'm-v-1',
    text: 'Vesu Python batch?',
    adTitle: null,
    fromMe: false,
    tsIso: '2026-12-15T09:10:00.000Z',
    isGroup: false,
  });
  const a2 = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    accountId: 'citylight',
    accountLabel: 'Citylight Desk',
    accountPhone: '+919825700000',
    phone: '919800001234',
    savedName: 'Kiran Enq',
    displayName: 'Kiran Enq',
    chatJid: '919800001234@s.whatsapp.net',
    msgId: 'm-c-1',
    text: 'Citylight Tally batch?',
    adTitle: null,
    fromMe: false,
    tsIso: '2026-12-15T09:12:00.000Z',
    isGroup: false,
  });
  assert.equal(a1.docId, 'vesu__919800001234');
  assert.equal(a2.docId, 'citylight__919800001234');
  assert.equal(db.store.get('brands/futurevision/waChats/vesu__919800001234').lastText, 'Vesu Python batch?');
  assert.equal(db.store.get('brands/futurevision/waChats/citylight__919800001234').lastText, 'Citylight Tally batch?');
});

test('stores chats strictly under brands/{brandId}/waChats with zero cross-brand mix', async () => {
  const db = makeMockDb();
  const fv = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919825700001',
    customerName: 'Neha Enq DA',
    chatJid: '919825700001@s.whatsapp.net',
    msgId: 'm-fv-1',
    text: 'What is Python batch fee at Vesu?',
    adTitle: 'Python Course Ad',
    fromMe: false,
    tsIso: '2026-12-15T08:05:00.000Z',
    isGroup: false,
  });
  assert.equal(fv.stored, true);
  assert.ok(db.store.has('brands/futurevision/waChats/919825700001'));
  assert.ok(db.store.has('brands/futurevision/waChats/919825700001/messages/m-fv-1'));
  assert.equal(db.store.has('brands/nerdit/waChats/919825700001'), false);
});

test('captures contact displayName and optional image/video/audio media fields cleanly', async () => {
  const imgMeta = extractBaileysMessageText({
    imageMessage: { caption: 'Brochure?', mimetype: 'image/jpeg' },
  });
  assert.equal(imgMeta.text, 'Brochure?');
  assert.equal(imgMeta.mediaType, 'image');

  const voiceMeta = extractBaileysMessageText({
    audioMessage: { mimetype: 'audio/ogg; codecs=opus' },
  });
  assert.equal(voiceMeta.text, '[voice note]');
  assert.equal(voiceMeta.mediaType, 'audio');

  const db = makeMockDb();
  const res = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919877766655',
    savedName: '',
    displayName: 'Rohan Sharma',
    pushName: 'Rohan Sharma',
    chatJid: '919877766655@s.whatsapp.net',
    msgId: 'm-med-1',
    text: '[voice note]',
    mediaUrl: 'https://storage.example/waMedia/m-med-1.ogg',
    mediaType: 'audio',
    mediaMime: 'audio/ogg',
    adTitle: null,
    fromMe: false,
    tsIso: '2026-12-15T10:15:00.000Z',
    isGroup: false,
  });
  assert.equal(res.stored, true);
  assert.equal(res.label, 'new');
  const chatDoc = db.store.get('brands/futurevision/waChats/919877766655');
  assert.equal(chatDoc.customerName, 'Rohan Sharma');
  assert.equal(chatDoc.pushName, 'Rohan Sharma');
  const msgDoc = db.store.get('brands/futurevision/waChats/919877766655/messages/m-med-1');
  assert.equal(msgDoc.mediaUrl, 'https://storage.example/waMedia/m-med-1.ogg');
  assert.equal(msgDoc.mediaType, 'audio');
});

test('chunks Signal auth key writes and clears at <=400 ops per Firestore batch', async () => {
  const keysMap = new Map();
  const commitSizes = [];
  const fakeDoc = (path) => ({
    path,
    async get() {
      return { exists: false, data: () => undefined };
    },
    async set() {},
    async delete() {},
    collection(sub) {
      return {
        doc: (id) => ({ path: `${path}/${sub}/${id}` }),
        async listDocuments() {
          return [...keysMap.keys()].map((k) => ({ path: k }));
        },
      };
    },
  });
  const fakeDb = {
    doc: (p) => fakeDoc(p),
    batch() {
      let ops = [];
      return {
        set(ref) {
          ops.push(['set', ref.path]);
        },
        delete(ref) {
          ops.push(['delete', ref.path]);
        },
        async commit() {
          assert.ok(ops.length <= 400, `Batch exceeded 400 ops: ${ops.length}`);
          commitSizes.push(ops.length);
          for (const [kind, p] of ops) {
            if (kind === 'set') keysMap.set(p, true);
            else keysMap.delete(p);
          }
          ops = [];
        },
      };
    },
  };

  const auth = await useFirestoreAuthState(fakeDb, 'futurevision', 'default');
  const bulk = {};
  for (let i = 1; i <= 900; i += 1) {
    bulk[String(i)] = { pub: `k${i}` };
  }
  await auth.state.keys.set({ 'pre-key': bulk });
  assert.equal(keysMap.size, 900);
  assert.deepEqual(commitSizes, [400, 400, 100]);

  commitSizes.length = 0;
  await clearFirestoreAuthState(fakeDb, 'futurevision', 'default');
  assert.equal(keysMap.size, 0);
  assert.deepEqual(commitSizes, [400, 400, 100]);
});
