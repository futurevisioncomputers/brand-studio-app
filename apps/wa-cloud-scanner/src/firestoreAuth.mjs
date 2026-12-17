import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';

const SHARD_COUNT = 16;

function safeKeyId(id) {
  return String(id).replace(/[/\\]/g, '_');
}

function shardIndexFor(id) {
  const s = String(id || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % SHARD_COUNT;
}

function packedDocId(category, id) {
  return `packed__${safeKeyId(category)}__b${shardIndexFor(id)}`;
}

async function fetchRefs(db, refs) {
  if (!refs.length) return [];
  if (typeof db.getAll === 'function') {
    const out = [];
    for (let i = 0; i < refs.length; i += 200) {
      const snaps = await db.getAll(...refs.slice(i, i + 200));
      out.push(...snaps);
    }
    return out;
  }
  return Promise.all(refs.map((r) => r.get()));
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
 * Keys are packed into at most 16 shard docs per category and cached in memory, cutting Firestore
 * reads/writes/deletes by ~50x compared with 1 document per Signal key.
 */
export async function useFirestoreAuthState(db, brandId, accountId = 'default') {
  const docRef = db.doc(authDocPathFor(brandId, accountId));
  const keysCol = docRef.collection('keys');

  const snap = await docRef.get();
  let creds;
  const packedAuthVersion = snap.exists ? Number(snap.data()?.packedAuthVersion || 0) : 0;
  if (snap.exists && snap.data()?.credsJson) {
    creds = JSON.parse(String(snap.data().credsJson), BufferJSON.reviver);
  } else {
    creds = initAuthCreds();
  }

  // shardId -> { existsInDb: boolean, entries: Record<string, string> }
  const shardCache = new Map();

  async function ensureShardsLoaded(shardIds) {
    const missing = shardIds.filter((id) => !shardCache.has(id));
    if (missing.length === 0) return;
    const refs = missing.map((id) => keysCol.doc(id));
    const snaps = await fetchRefs(db, refs);
    snaps.forEach((s, idx) => {
      const shardId = missing[idx];
      if (s?.exists && s.data()?.entries && typeof s.data().entries === 'object') {
        shardCache.set(shardId, { existsInDb: true, entries: { ...s.data().entries } });
      } else {
        shardCache.set(shardId, { existsInDb: false, entries: {} });
      }
    });
  }

  async function saveCreds() {
    await docRef.set(
      {
        brandId,
        accountId,
        packedAuthVersion: 2,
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
          const shardIds = Array.from(new Set(ids.map((id) => packedDocId(type, id))));
          await ensureShardsLoaded(shardIds);

          const missingLegacy = [];
          for (const id of ids) {
            const shard = shardCache.get(packedDocId(type, id));
            const raw = shard?.entries?.[id];
            if (raw) {
              let value = JSON.parse(String(raw), BufferJSON.reviver);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              out[id] = value;
            } else if (packedAuthVersion < 2) {
              missingLegacy.push(id);
            }
          }

          // One-time fallback for sessions created before packed auth shards existed.
          if (missingLegacy.length > 0) {
            const legacyRefs = missingLegacy.map((id) => keysCol.doc(`${safeKeyId(type)}__${safeKeyId(id)}`));
            const legacySnaps = await fetchRefs(db, legacyRefs);
            legacySnaps.forEach((s, idx) => {
              if (!s?.exists) return;
              const raw = s.data()?.dataJson;
              if (!raw) return;
              const id = missingLegacy[idx];
              const shard = shardCache.get(packedDocId(type, id));
              if (shard) shard.entries[id] = String(raw);
              let value = JSON.parse(String(raw), BufferJSON.reviver);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              out[id] = value;
            });
          }

          return out;
        },
        set: async (data) => {
          const touchedShards = new Map();
          for (const category of Object.keys(data || {})) {
            const entries = data[category] || {};
            for (const id of Object.keys(entries)) {
              const sid = packedDocId(category, id);
              if (!touchedShards.has(sid)) touchedShards.set(sid, { category, updates: [] });
              touchedShards.get(sid).updates.push([id, entries[id]]);
            }
          }
          if (touchedShards.size === 0) return;

          await ensureShardsLoaded([...touchedShards.keys()]);

          const MAX_OPS = 400;
          let batch = db.batch();
          let ops = 0;
          const now = new Date().toISOString();

          for (const [sid, { category, updates }] of touchedShards.entries()) {
            const shard = shardCache.get(sid);
            let changed = false;
            for (const [id, val] of updates) {
              if (val === null || val === undefined) {
                if (Object.prototype.hasOwnProperty.call(shard.entries, id)) {
                  delete shard.entries[id];
                  changed = true;
                }
              } else {
                const encoded = JSON.stringify(val, BufferJSON.replacer);
                if (shard.entries[id] !== encoded) {
                  shard.entries[id] = encoded;
                  changed = true;
                }
              }
            }
            if (!changed) continue;

            const ref = keysCol.doc(sid);
            if (Object.keys(shard.entries).length === 0) {
              if (shard.existsInDb) {
                batch.delete(ref);
                shard.existsInDb = false;
                ops += 1;
              }
            } else {
              batch.set(ref, {
                brandId,
                accountId,
                category,
                entries: shard.entries,
                updatedAt: now,
              });
              shard.existsInDb = true;
              ops += 1;
            }
            if (ops >= MAX_OPS) {
              await batch.commit();
              batch = db.batch();
              ops = 0;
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
