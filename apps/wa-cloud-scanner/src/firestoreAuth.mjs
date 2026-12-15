import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';

function safeKeyId(id) {
  return String(id).replace(/[/\\]/g, '_');
}

export function authDocPathFor(brandId, accountId = 'default') {
  const cleanAcc = String(accountId || 'default').trim() || 'default';
  const docName = cleanAcc === 'default' ? 'waScannerAuth' : `waScannerAuth__${safeKeyId(cleanAcc)}`;
  return `brands/${brandId}/integrationSecrets/${docName}`;
}

export async function isAuthRegistered(db, brandId, accountId = 'default') {
  const snap = await db.doc(authDocPathFor(brandId, accountId)).get().catch(() => null);
  if (!snap?.exists || !snap.data()?.credsJson) return false;
  try {
    const parsed = JSON.parse(String(snap.data().credsJson), BufferJSON.reviver);
    return Boolean(
      parsed?.me?.id && (parsed?.registered || parsed?.account || parsed?.lastAccountSyncTimestamp),
    );
  } catch {
    return false;
  }
}

/**
 * Isolated per-brand + per-account Baileys auth adapter stored under `brands/{brandId}/integrationSecrets/`.
 * Connecting multiple WhatsApp numbers under the same brand never overwrites another number's keys.
 */
export async function useFirestoreAuthState(db, brandId, accountId = 'default') {
  const docRef = db.doc(authDocPathFor(brandId, accountId));
  const keysCol = docRef.collection('keys');

  const snap = await docRef.get();
  let creds;
  if (snap.exists && snap.data()?.credsJson) {
    creds = JSON.parse(String(snap.data().credsJson), BufferJSON.reviver);
  } else {
    creds = initAuthCreds();
  }

  async function saveCreds() {
    await docRef.set(
      {
        brandId,
        accountId,
        credsJson: JSON.stringify(creds, BufferJSON.replacer),
        updatedAt: new Date().toISOString(),
      },
      { merge: true },
    );
  }

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const out = {};
          if (!ids.length) return out;
          for (let i = 0; i < ids.length; i += 200) {
            const slice = ids.slice(i, i + 200);
            const refs = slice.map((id) => keysCol.doc(`${safeKeyId(type)}__${safeKeyId(id)}`));
            const snaps = await db.getAll(...refs);
            snaps.forEach((s, idx) => {
              if (!s.exists) return;
              const raw = s.data()?.dataJson;
              if (!raw) return;
              let value = JSON.parse(String(raw), BufferJSON.reviver);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              out[slice[idx]] = value;
            });
          }
          return out;
        },
        set: async (data) => {
          const MAX_OPS = 400;
          let batch = db.batch();
          let ops = 0;
          for (const category of Object.keys(data)) {
            const entries = data[category] || {};
            for (const id of Object.keys(entries)) {
              const val = entries[id];
              const ref = keysCol.doc(`${safeKeyId(category)}__${safeKeyId(id)}`);
              if (val === null || val === undefined) {
                batch.delete(ref);
              } else {
                batch.set(ref, {
                  brandId,
                  accountId,
                  dataJson: JSON.stringify(val, BufferJSON.replacer),
                  updatedAt: new Date().toISOString(),
                });
              }
              ops += 1;
              if (ops >= MAX_OPS) {
                await batch.commit();
                batch = db.batch();
                ops = 0;
              }
            }
          }
          if (ops > 0) await batch.commit();
        },
      },
    },
    saveCreds,
  };
}

export async function clearFirestoreAuthState(db, brandId, accountId = 'default') {
  const docRef = db.doc(authDocPathFor(brandId, accountId));
  const keys = await docRef.collection('keys').listDocuments();
  const MAX_OPS = 400;
  for (let i = 0; i < keys.length; i += MAX_OPS) {
    const batch = db.batch();
    for (const k of keys.slice(i, i + MAX_OPS)) batch.delete(k);
    await batch.commit();
  }
  await docRef.delete().catch(() => {});
}
