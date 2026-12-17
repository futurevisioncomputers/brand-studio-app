import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyScannerContact, extractBaileysMessageText, shouldDownloadWaMedia } from '../src/filter.mjs';
import { clearFirestoreAuthState, isAuthRegistered, useFirestoreAuthState } from '../src/firestoreAuth.mjs';
import { backfillBrandChatNames, persistScannedMessageToBrand } from '../src/scannerManager.mjs';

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
      const prev = opts?.merge ? { ...(store.get(path) || {}) } : {};
      for (const [k, v] of Object.entries(val || {})) {
        if (v && typeof v === 'object' && v.constructor?.name === 'DeleteTransform') {
          delete prev[k];
        } else {
          prev[k] = v;
        }
      }
      store.set(path, prev);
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

test('stores only number and name stub for personal contacts (zero messages or timing) and unlocks messages after relabel to other', async () => {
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
  assert.equal(saved.storedContactOnly, true);
  assert.equal(saved.label, 'personal');
  const stub = db.store.get('brands/futurevision/waChats/919800001111');
  assert.equal(stub.phone, '+919800001111');
  assert.equal(stub.customerName, 'Mom Home');
  assert.equal(stub.label, 'personal');
  assert.equal(stub.lastText, undefined);
  assert.equal(stub.lastMessageAt, undefined);
  assert.equal(db.store.has('brands/futurevision/waChats/919800001111/messages/m1'), false);

  // Staff verifies & relabels to 'other' with manualCategory: true -> next sync fetches messages cleanly!
  await db.doc('brands/futurevision/waChats/919800001111').set(
    { label: 'other', manualCategory: true, isSavedEnq: false },
    { merge: true },
  );
  const nextSync = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800001111',
    customerName: 'Mom Home',
    chatJid: '919800001111@s.whatsapp.net',
    msgId: 'm2',
    text: 'Sharing my son admission enquiry details',
    adTitle: null,
    fromMe: false,
    tsIso: '2026-12-15T09:30:00.000Z',
    isGroup: false,
  });
  assert.equal(nextSync.stored, true);
  assert.equal(nextSync.label, 'other');
  assert.equal(db.store.get('brands/futurevision/waChats/919800001111').label, 'other');
  assert.equal(db.store.has('brands/futurevision/waChats/919800001111/messages/m2'), true);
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
  assert.equal(unknownWithPush.label, 'inquiry');
  assert.equal(db.store.get('brands/futurevision/waChats/919800007777').isSavedEnq, false);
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
  assert.equal(compactEnq.label, 'inquiry');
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
  assert.equal(res.label, 'other');
  const chatDoc = db.store.get('brands/futurevision/waChats/919877766655');
  assert.equal(chatDoc.customerName, 'Rohan Sharma');
  assert.equal(chatDoc.pushName, 'Rohan Sharma');
  const msgDoc = db.store.get('brands/futurevision/waChats/919877766655/messages/m-med-1');
  assert.equal(msgDoc.mediaUrl, 'https://storage.example/waMedia/m-med-1.ogg');
  assert.equal(msgDoc.mediaType, 'audio');
});

test('packs Signal auth keys into <=16 shard docs per category, serves reads from cache, and clears cleanly', async () => {
  const keysMap = new Map();
  const commitSizes = [];
  const opsLog = [];
  let getCalls = 0;
  const fakeDoc = (path) => ({
    path,
    async get() {
      getCalls += 1;
      const data = keysMap.get(path);
      return { exists: data !== undefined, data: () => data };
    },
    async set() {},
    async delete() {},
    collection(sub) {
      return {
        doc: (id) => fakeDoc(`${path}/${sub}/${id}`),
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
        set(ref, val) {
          ops.push(['set', ref.path, val]);
        },
        delete(ref) {
          ops.push(['delete', ref.path]);
        },
        async commit() {
          assert.ok(ops.length <= 400, `Batch exceeded 400 ops: ${ops.length}`);
          commitSizes.push(ops.length);
          for (const [kind, p, val] of ops) {
            opsLog.push(kind);
            if (kind === 'set') keysMap.set(p, val);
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
  assert.ok(keysMap.size <= 16, `Expected <=16 shard docs, got ${keysMap.size}`);
  assert.equal(commitSizes.length, 1);

  // Reading back all 900 keys hits the in-memory shard cache (0 extra Firestore reads).
  const readsBefore = getCalls;
  const loaded = await auth.state.keys.get('pre-key', ['1', '450', '900']);
  assert.equal(getCalls, readsBefore);
  assert.deepEqual(loaded['1'], { pub: 'k1' });
  assert.deepEqual(loaded['450'], { pub: 'k450' });
  assert.deepEqual(loaded['900'], { pub: 'k900' });

  // Deleting individual keys updates the shard doc without per-key Firestore deletes.
  opsLog.length = 0;
  await auth.state.keys.set({ 'pre-key': { '1': null, '2': null } });
  assert.equal(opsLog.includes('delete'), false);

  commitSizes.length = 0;
  await clearFirestoreAuthState(fakeDb, 'futurevision', 'default');
  assert.equal(keysMap.size, 0);
  assert.equal(commitSizes.length, 1);
  assert.ok(commitSizes[0] <= 16);
});

test('backfills all placeholder and @lid chat names in bulk batches while preserving existing names and account isolation', async () => {
  const docs = new Map([
    ['brands/futurevision/waChats/919725686649', { id: '919725686649', accountId: 'default', phone: '+919725686649', customerName: '+919725686649', label: 'new' }],
    ['brands/futurevision/waChats/lid_44556677', { id: 'lid_44556677', accountId: 'default', chatJid: '44556677@lid', phone: '44556677', customerName: 'WhatsApp User 6677', label: 'new' }],
    ['brands/futurevision/waChats/919879526957', { id: '919879526957', accountId: 'default', phone: '+919879526957', customerName: 'Subin Vijayan-Citylight-Graphic Student Faculty', label: 'student' }],
    ['brands/futurevision/waChats/acc_yash__919725686649', { id: 'acc_yash__919725686649', accountId: 'acc_yash', phone: '+919725686649', customerName: '+919725686649', label: 'new' }],
  ]);

  const batchUpdates = [];
  const db = {
    doc: (p) => ({ path: p }),
    collection: (colPath) => ({
      async get() {
        const prefix = `${colPath}/`;
        return {
          docs: [...docs.entries()]
            .filter(([k]) => k.startsWith(prefix))
            .map(([k, v]) => ({
              id: k.slice(prefix.length),
              ref: { path: k },
              data: () => v,
            })),
        };
      },
    }),
    batch() {
      const ops = [];
      return {
        update(ref, patch) {
          ops.push({ path: ref.path, patch });
        },
        async commit() {
          for (const op of ops) {
            docs.set(op.path, { ...docs.get(op.path), ...op.patch });
            batchUpdates.push(op.path);
          }
        },
      };
    },
  };

  const count = await backfillBrandChatNames({
    db,
    brandId: 'futurevision',
    accountId: 'default',
    savedNames: new Map([['919725686649@s.whatsapp.net', 'Kiran Enq Python']]),
    displayNames: new Map([['919900112233@s.whatsapp.net', 'Meera Shah']]),
    lidMap: new Map([['44556677@lid', '919900112233@s.whatsapp.net']]),
  });

  assert.equal(count, 2);
  assert.deepEqual(batchUpdates, [
    'brands/futurevision/waChats/919725686649',
    'brands/futurevision/waChats/lid_44556677',
  ]);
  assert.equal(docs.get('brands/futurevision/waChats/919725686649').customerName, 'Kiran Enq Python');
  assert.equal(docs.get('brands/futurevision/waChats/919725686649').label, 'enquiry');
  assert.equal(docs.get('brands/futurevision/waChats/919725686649').isSavedEnq, true);
  assert.equal(docs.get('brands/futurevision/waChats/lid_44556677').customerName, 'Meera Shah');
  assert.equal(docs.get('brands/futurevision/waChats/lid_44556677').pushName, 'Meera Shah');
  // Existing Future Vision name untouched
  assert.equal(
    docs.get('brands/futurevision/waChats/919879526957').customerName,
    'Subin Vijayan-Citylight-Graphic Student Faculty',
  );
  // Secondary mobile account untouched by default account backfill
  assert.equal(docs.get('brands/futurevision/waChats/acc_yash__919725686649').customerName, '+919725686649');
});

test('segregates unsaved contacts into enquiry (address shared), marketing (brochure/image), or other', async () => {
  const db = makeMockDb();
  const sharedAddr = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009001',
    displayName: 'Amit',
    chatJid: '919800009001@s.whatsapp.net',
    msgId: 'm-addr-1',
    text: 'Citylight Center https://maps.app.goo.gl/NUjcmjKggwXyGqnL9',
    fromMe: true,
    tsIso: '2026-12-15T11:00:00.000Z',
    isGroup: false,
  });
  assert.equal(sharedAddr.label, 'inquiry');
  assert.equal(db.store.get('brands/futurevision/waChats/919800009001').isSavedEnq, false);

  const marketingImg = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009002',
    displayName: 'Vendor',
    chatJid: '919800009002@s.whatsapp.net',
    msgId: 'm-mkt-1',
    text: '[photo]',
    mediaType: 'image',
    fromMe: false,
    tsIso: '2026-12-15T11:05:00.000Z',
    isGroup: false,
  });
  assert.equal(marketingImg.label, 'marketing');

  const otherChat = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009003',
    displayName: 'Ravi',
    chatJid: '919800009003@s.whatsapp.net',
    msgId: 'm-oth-1',
    text: 'Parcel at gate please collect',
    fromMe: false,
    tsIso: '2026-12-15T11:10:00.000Z',
    isGroup: false,
  });
  assert.equal(otherChat.label, 'other');
});

test('marks step 1 brochure when only address was sent and step 2/3/4 when follow-up template matches', async () => {
  const db = makeMockDb();
  const filterCfg = {
    personalFilter: true,
    followUpTemplates: {
      brochure: 'Future Vision Computer Institute Citylight Center G-40 Navmalnagam complex',
      followUp2: 'Hello, We wanted to follow up and check if you have any update regarding joining the skill based courses.',
      followUp3: 'Hello, We just wanted to check if you are facing any difficulty in joining the course.',
      followUp4: 'Hello, this is a friendly reminder from Future Vision Computers about the course you had enquired about.',
    },
  };

  await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009111',
    savedName: 'Riya Enq Python',
    chatJid: '919800009111@s.whatsapp.net',
    msgId: 'm-f1',
    text: 'Citylight Center https://maps.app.goo.gl/NUjcmjKggwXyGqnL9',
    fromMe: true,
    tsIso: '2026-12-15T10:00:00.000Z',
    isGroup: false,
    filterCfg,
  });
  await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009111',
    savedName: 'Riya Enq Python',
    chatJid: '919800009111@s.whatsapp.net',
    msgId: 'm-f1b',
    text: 'Pal Adajan Center Raj Victoria',
    fromMe: true,
    tsIso: '2026-12-15T10:01:00.000Z',
    isGroup: false,
    filterCfg,
  });
  // Even after 2 address bubbles, stage stays followup_1 (Brochure) rather than jumping to step 3!
  assert.equal(db.store.get('brands/futurevision/waChats/919800009111').followUpStep, 1);
  assert.equal(db.store.get('brands/futurevision/waChats/919800009111').stage, 'followup_1');

  await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009111',
    savedName: 'Riya Enq Python',
    chatJid: '919800009111@s.whatsapp.net',
    msgId: 'm-f2',
    text: 'Hello, We wanted to follow up and check if you have any update regarding joining the skill based courses. Please let us know if you need any information or assistance.',
    fromMe: true,
    tsIso: '2026-12-15T10:03:00.000Z',
    isGroup: false,
    filterCfg,
  });
  assert.equal(db.store.get('brands/futurevision/waChats/919800009111').followUpStep, 2);
  assert.equal(db.store.get('brands/futurevision/waChats/919800009111').stage, 'followup_2');

  await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009111',
    savedName: 'Riya Enq Python',
    chatJid: '919800009111@s.whatsapp.net',
    msgId: 'm-f3',
    text: 'Hello, We just wanted to check if you are facing any difficulty in joining the course.',
    fromMe: true,
    tsIso: '2026-12-15T10:05:00.000Z',
    isGroup: false,
    filterCfg,
  });
  assert.equal(db.store.get('brands/futurevision/waChats/919800009111').followUpStep, 3);
  assert.equal(db.store.get('brands/futurevision/waChats/919800009111').label, 'follow_up_2');
  assert.equal(db.store.get('brands/futurevision/waChats/919800009111').stage, 'followup_3');
});

test('extracts WhatsApp catalog, product, order, and interactive messages cleanly so catalog sends appear in chat', () => {
  const prod = extractBaileysMessageText({
    productMessage: {
      product: { title: 'Python & Data Analytics Diploma', description: 'Live offline batches in Surat' },
      body: 'Full syllabus inside catalog',
    },
  });
  assert.match(prod.text || '', /Catalog Product/);
  assert.match(prod.text || '', /Python & Data Analytics Diploma/);

  const cat = extractBaileysMessageText({
    catalogMessage: { title: 'Future Vision Course Catalog', description: 'All IT & Design courses' },
  });
  assert.match(cat.text || '', /WhatsApp Catalog/);
  assert.match(cat.text || '', /Future Vision Course Catalog/);

  const ord = extractBaileysMessageText({
    orderMessage: { orderTitle: 'Brochure Request', itemCount: 2 },
  });
  assert.match(ord.text || '', /Catalog Order/);

  const inter = extractBaileysMessageText({
    interactiveMessage: {
      header: { title: 'View Catalog' },
      body: { text: 'Tap below to explore batches' },
    },
  });
  assert.match(inter.text || '', /View Catalog/);
});

test('treats contact containing student anywhere in name as student and detects paired Baileys creds even when registered flag is false', async () => {
  assert.equal(classifyScannerContact({ name: 'RahulStudent', phone: '919800001234' }).label, 'student');
  assert.equal(classifyScannerContact({ name: 'Raj Enq Student', phone: '919800001235' }).label, 'student');

  const db = makeMockDb();
  const saved = await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800001235',
    savedName: 'Raj Enq Student',
    chatJid: '919800001235@s.whatsapp.net',
    msgId: 'm-st-1',
    text: 'Today batch timing?',
    fromMe: false,
    tsIso: '2026-12-15T12:00:00.000Z',
    isGroup: false,
  });
  assert.equal(saved.label, 'student');
  assert.equal(db.store.get('brands/futurevision/waChats/919800001235').customerType, 'student');
  assert.equal(db.store.get('brands/futurevision/waChats/919800001235').isSavedEnq, false);

  await db.doc('brands/futurevision/integrationSecrets/waScannerAuth').set({
    credsJson: JSON.stringify({
      registered: false,
      me: { id: '919825771678:41@s.whatsapp.net' },
      account: { details: 'ok' },
    }),
  });
  assert.equal(await isAuthRegistered(db, 'futurevision', 'default'), true);

  await db.doc('brands/otherbrand/integrationSecrets/waScannerAuth').set({
    credsJson: JSON.stringify({ registered: false }),
  });
  assert.equal(await isAuthRegistered(db, 'otherbrand', 'default'), false);
});

test('skips all media for personal contacts, skips heavy videos >1.5MB, and allows inquiry images/voice notes', () => {
  assert.equal(
    shouldDownloadWaMedia({ includeMedia: true, mediaType: 'image', mediaFileSize: 500_000, label: 'personal' }).download,
    false,
  );
  assert.equal(
    shouldDownloadWaMedia({ includeMedia: true, mediaType: 'audio', mediaFileSize: 40_000, label: 'personal' }).download,
    false,
  );
  assert.equal(
    shouldDownloadWaMedia({ includeMedia: true, mediaType: 'video', mediaFileSize: 4_000_000, label: 'inquiry' }).download,
    false,
  );
  assert.equal(
    shouldDownloadWaMedia({
      includeMedia: true,
      mediaType: 'image',
      mediaFileSize: 500_000,
      label: 'inquiry',
      existingMediaUrl: 'https://storage.example/already.webp',
    }).download,
    false,
  );
  assert.equal(
    shouldDownloadWaMedia({ includeMedia: true, mediaType: 'image', mediaFileSize: 500_000, label: 'inquiry' }).download,
    true,
  );
  assert.equal(
    shouldDownloadWaMedia({ includeMedia: true, mediaType: 'audio', mediaFileSize: 40_000, label: 'inquiry' }).download,
    true,
  );
});

test('uses per-brand Fact Sheet enquiryKeywords & custom customer markers in scanner classification', async () => {
  const db = makeMockDb();
  const akrutiCfg = {
    personalFilter: true,
    businessMarkers: { enquiry: ['enq', 'order', 'bride'], student: ['customer', 'buyer', 'vip'] },
    enquiryKeywords: ['banarasi', 'lehenga', 'blouse', 'silk'],
    marketingKeywords: ['brochure', 'sponsorship'],
  };
  const buyerSaved = await persistScannedMessageToBrand({
    db,
    brandId: 'akruti-sarees',
    phone: '919800005555',
    savedName: 'Ritu VIP',
    displayName: 'Ritu VIP',
    chatJid: '919800005555@s.whatsapp.net',
    msgId: 'm-ak-1',
    text: 'Is my blouse stitching ready?',
    fromMe: false,
    tsIso: '2026-12-15T13:00:00.000Z',
    isGroup: false,
    filterCfg: akrutiCfg,
  });
  assert.equal(buyerSaved.stored, true);
  assert.equal(buyerSaved.label, 'student');

  const unsavedSareeEnq = await persistScannedMessageToBrand({
    db,
    brandId: 'akruti-sarees',
    phone: '919800006666',
    savedName: '',
    displayName: 'Kavya',
    chatJid: '919800006666@s.whatsapp.net',
    msgId: 'm-ak-2',
    text: 'Do you have royal blue Banarasi silk?',
    fromMe: false,
    tsIso: '2026-12-15T13:05:00.000Z',
    isGroup: false,
    filterCfg: akrutiCfg,
  });
  assert.equal(unsavedSareeEnq.stored, true);
  assert.equal(unsavedSareeEnq.label, 'inquiry');
});

test('skips redundant message read on new chats and skips rewriting unchanged personal stubs', async () => {
  const store = new Map();
  let msgGetCount = 0;
  let stubWriteCount = 0;
  const makeDoc = (path) => ({
    id: path.split('/').pop(),
    path,
    async get() {
      if (path.includes('/messages/')) msgGetCount += 1;
      const data = store.get(path);
      return { exists: data !== undefined, data: () => data };
    },
    async set(val, opts) {
      if (path.endsWith('/waChats/919800009999')) stubWriteCount += 1;
      const prev = opts?.merge ? { ...(store.get(path) || {}) } : {};
      store.set(path, { ...prev, ...val });
    },
    collection(sub) {
      return { doc: (id) => makeDoc(`${path}/${sub}/${id}`) };
    },
  });
  const db = { store, doc: (p) => makeDoc(p) };

  await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800001112',
    savedName: 'Rohan Enq',
    displayName: 'Rohan Enq',
    chatJid: '919800001112@s.whatsapp.net',
    msgId: 'm-new-1',
    text: 'Fee details?',
    fromMe: false,
    tsIso: '2026-12-16T10:00:00.000Z',
    isGroup: false,
  });
  assert.equal(msgGetCount, 0);

  await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009999',
    customerName: 'Mom Home',
    chatJid: '919800009999@s.whatsapp.net',
    msgId: 'm-p-1',
    text: 'Lunch?',
    fromMe: false,
    tsIso: '2026-12-16T10:00:00.000Z',
    isGroup: false,
  });
  await persistScannedMessageToBrand({
    db,
    brandId: 'futurevision',
    phone: '919800009999',
    customerName: 'Mom Home',
    chatJid: '919800009999@s.whatsapp.net',
    msgId: 'm-p-2',
    text: 'Call me',
    fromMe: false,
    tsIso: '2026-12-16T10:05:00.000Z',
    isGroup: false,
  });
  assert.equal(stubWriteCount, 1);
});
