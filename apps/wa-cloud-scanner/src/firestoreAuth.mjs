import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';

function safeKeyId(id) {
  return String(id).replace(/[/\\]/g, '_');
}

/**
 * Isolated per-brand Baileys auth adapter stored under `brands/{brandId}/integrationSecrets/waScannerAuth`.
 * Brand A's auth keys never overlap with Brand B's keys.
 */
export async function useFirestoreAuthState(db, brandId) {
  const docRef = db.doc(`brands/${brandId}/integrationSecrets/waScannerAuth`);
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
          const refs = ids.map((id) => keysCol.doc(`${safeKeyId(type)}__${safeKeyId(id)}`));
          const snaps = await db.getAll(...refs);
          snaps.forEach((s, idx) => {
            if (!s.exists) return;
            const raw = s.data()?.dataJson;
            if (!raw) return;
            let value = JSON.parse(String(raw), BufferJSON.reviver);
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            out[ids[idx]] = value;
          });
          return out;
        },
        set: async (data) => {
          const batch = db.batch();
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
                  dataJson: JSON.stringify(val, BufferJSON.replacer),
                  updatedAt: new Date().toISOString(),
                });
              }
              ops += 1;
            }
          }
          if (ops > 0) await batch.commit();
        },
      },
    },
    saveCreds,
  };
}

export async function clearFirestoreAuthState(db, brandId) {
  const docRef = db.doc(`brands/${brandId}/integrationSecrets/waScannerAuth`);
  const keys = await docRef.collection('keys').listDocuments();
  if (keys.length > 0) {
    const batch = db.batch();
    for (const k of keys) batch.delete(k);
    await batch.commit();
  }
  await docRef.delete().catch(() => {});
}
