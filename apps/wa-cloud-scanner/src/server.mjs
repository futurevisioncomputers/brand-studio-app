import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { CloudScannerManager } from './scannerManager.mjs';

if (getApps().length === 0) {
  initializeApp();
}

const db = getFirestore();
const manager = new CloudScannerManager(db);
const SCANNER_SECRET = String(process.env.WA_SCANNER_SECRET || '').trim();

function secretMatches(headerVal) {
  if (!SCANNER_SECRET) return false;
  const given = String(headerVal || '').trim();
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(SCANNER_SECRET, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'wa-cloud-scanner',
    activeSessions: manager.sessions.size,
    sendingEnabled: false,
  });
});

app.use('/scanner', (req, res, next) => {
  if (!secretMatches(req.headers['x-scanner-secret'])) {
    res.status(401).json({ error: 'Unauthorized scanner request.' });
    return;
  }
  next();
});

app.post('/scanner/:brandId/start', async (req, res) => {
  try {
    const session = manager.sessionFor(req.params.brandId);
    const status = await session.start(String(req.body?.pairingPhone || ''));
    res.json({ ok: true, ...status });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to start QR scanner.' });
  }
});

app.get('/scanner/:brandId/status', async (req, res) => {
  try {
    const session = manager.sessionFor(req.params.brandId);
    if (session.state === 'idle') {
      const snap = await db.doc(`brands/${req.params.brandId}/waSession/state`).get();
      if (snap.exists) {
        res.json({ ok: true, ...snap.data(), sendingEnabled: false });
        return;
      }
    }
    res.json({ ok: true, ...session.getPublicStatus() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to read status.' });
  }
});

app.post('/scanner/:brandId/sync', async (req, res) => {
  try {
    const session = manager.sessionFor(req.params.brandId);
    const status = await session.syncNow();
    res.json({ ok: true, ...status });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to sync chats.' });
  }
});

app.post('/scanner/:brandId/logout', async (req, res) => {
  try {
    const session = manager.sessionFor(req.params.brandId);
    const status = await session.logout();
    res.json({ ok: true, ...status });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to disconnect scanner.' });
  }
});

const PORT = Number(process.env.PORT || 8080);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`[wa-cloud-scanner] listening on 0.0.0.0:${PORT} (read-only, per-brand isolated)`);
  void manager.bootExistingSessions().catch((err) => {
    console.error('[wa-cloud-scanner] bootExistingSessions failed:', err);
  });
});
