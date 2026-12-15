import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyScannerContact } from '../src/filter.mjs';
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
