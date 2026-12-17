/**
 * Activity log writer (owner ask, 2026-12-17). Every entry goes to `auditLogs`, written only here with the
 * Admin SDK; the rules let admins read it and nobody write it from the app. Writing an entry never stops or
 * fails the step it describes.
 *
 * What goes in an entry is decided by the pure helpers in `@brand-studio/shared` (activityLog.ts), which keep
 * passwords, tokens, keys, QR and pairing codes and message text out.
 */
import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import {
  AUDIT_RETENTION_DAYS,
  SECURITY_ALERT_TEXT,
  auditActorText,
  auditCatalogItem,
  bumpWindowCounter,
  cleanAuditError,
  cleanAuditText,
  cleanSignInFailureCode,
  cleanSignInMethod,
  counterJustCrossed,
  deviceLabel,
  formatIst,
  maskEmail,
  sanitizeAuditDetails,
  type AuditActorKind,
  type AuditDraft,
  type AuditEntry,
  type AuditSource,
  type SecurityCounterKind,
  type WindowCounter,
} from '@brand-studio/shared';

const db = () => getFirestore();

export interface AuditRequestMeta {
  ip?: string;
  userAgent?: string;
  deviceId?: string;
}

export interface AuditActor {
  actorKind: AuditActorKind;
  actorUid?: string;
  actorEmail?: string;
  actorLabel?: string;
}

type HeaderBag = Record<string, unknown>;

function header(headersIn: object | undefined, name: string): string {
  const headers = headersIn as HeaderBag | undefined;
  const v = headers?.[name] ?? headers?.[name.toLowerCase()];
  return Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '');
}

export function shortHash(value: string, len = 12): string {
  return createHash('sha256').update(value).digest('hex').slice(0, len);
}

/** Internet address (first in X-Forwarded-For), browser and a short device hash. */
export function requestMeta(headers: object | undefined, fallbackIp?: string): AuditRequestMeta {
  const forwarded = header(headers, 'x-forwarded-for').split(',')[0]?.trim() || '';
  const ipRaw = forwarded || String(fallbackIp || '');
  const ip = /^[0-9a-fA-F:.]{3,45}$/.test(ipRaw) ? ipRaw : undefined;
  const ua = header(headers, 'user-agent').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 200);
  return {
    ...(ip ? { ip } : {}),
    ...(ua ? { userAgent: ua, deviceId: shortHash(ua) } : {}),
  };
}

function dropUndefined<T extends Record<string, unknown>>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}

/** Builds the stored entry from a draft; pure apart from the clock. */
export function buildAuditEntry(draft: AuditDraft, actor: AuditActor, meta: AuditRequestMeta, source: AuditSource, now = new Date()): AuditEntry {
  const brandId = draft.brandId && /^[A-Za-z0-9_-]{1,120}$/.test(draft.brandId) ? draft.brandId : undefined;
  const targetId = draft.targetId && /^[A-Za-z0-9_.:-]{1,160}$/.test(draft.targetId) ? draft.targetId : undefined;
  return dropUndefined({
    at: now.toISOString(),
    atMs: now.getTime(),
    category: draft.category,
    event: draft.event,
    label: cleanAuditText(draft.label, 120),
    result: draft.result,
    actorKind: actor.actorKind,
    actorUid: actor.actorUid,
    actorEmail: actor.actorEmail ? actor.actorEmail.toLowerCase().slice(0, 254) : undefined,
    actorLabel: actor.actorLabel ? cleanAuditText(actor.actorLabel, 80) : undefined,
    brandId,
    targetType: draft.targetType,
    targetId,
    details: sanitizeAuditDetails(draft.details),
    error: cleanAuditError(draft.error),
    ip: meta.ip,
    userAgent: meta.userAgent,
    deviceId: meta.deviceId,
    source,
  } as AuditEntry & Record<string, unknown>);
}

// ---------- Security warning mails ----------

export type SecurityAlertSender = (alert: { subject: string; lines: string[] }) => Promise<number>;
let alertSender: SecurityAlertSender | null = null;

/** index.ts plugs in the same mailboxes and mail path the server-usage alerts use. */
export function setSecurityAlertSender(fn: SecurityAlertSender): void {
  alertSender = fn;
}

const ALERT_REPEAT_MS = 3600_000;

/** Sends one warning mail per kind and key per hour. Never throws. */
export async function sendSecurityAlert(kind: keyof typeof SECURITY_ALERT_TEXT, key: string, entry: AuditEntry): Promise<void> {
  if (!alertSender) return;
  try {
    const ref = db().doc(`auditState/alert-${kind}-${shortHash(key)}`);
    const nowMs = Date.now();
    const go = await db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const last = Number(snap.data()?.lastSentMs || 0);
      if (nowMs - last < ALERT_REPEAT_MS) return false;
      tx.set(ref, { lastSentMs: nowMs, kind });
      return true;
    });
    if (!go) return;
    const lines = [
      SECURITY_ALERT_TEXT[kind],
      `What happened: ${entry.label}.`,
      `When: ${formatIst(entry.at)} (India time).`,
      `Who: ${auditActorText(entry)}.`,
      ...(entry.brandId ? [`Brand: ${entry.brandId}.`] : []),
      ...(entry.ip ? [`Internet address: ${entry.ip}.`] : []),
      ...(entry.userAgent ? [`Device: ${deviceLabel(entry.userAgent)}.`] : []),
      'If this was you or your team, nothing needs doing. If not, change the password or key involved and check Settings > Activity log in Brand Studio: https://fv-brand-studio.web.app',
    ];
    await alertSender({ subject: `Brand Studio security warning: ${entry.label}`, lines });
  } catch (err) {
    console.warn('Security alert failed:', err instanceof Error ? err.message : err);
  }
}

// ---------- Writing entries ----------

/** A few kinds of entry anyone can cause (refused requests, failed sign-ins) are capped per server copy. */
const noisy = new Map<string, { hour: number; count: number }>();
export function allowNoisy(key: string, max = 40, nowMs = Date.now()): boolean {
  const hour = Math.floor(nowMs / 3600_000);
  const cur = noisy.get(key);
  if (!cur || cur.hour !== hour) {
    if (noisy.size > 2000) noisy.clear();
    noisy.set(key, { hour, count: 1 });
    return true;
  }
  cur.count += 1;
  return cur.count <= max;
}

export interface WriteAuditOptions {
  /** Fixed id, so the same step is never logged twice (e.g. one sign-in). */
  id?: string;
  now?: Date;
  /** Warning kind to mail about when the draft asks for an alert. */
  alertKind?: keyof typeof SECURITY_ALERT_TEXT;
}

/** Writes one entry. Never throws; returns the entry, or null when it was a repeat or failed. */
export async function writeAudit(
  draft: AuditDraft,
  actor: AuditActor,
  meta: AuditRequestMeta,
  source: AuditSource,
  opts: WriteAuditOptions = {},
): Promise<AuditEntry | null> {
  try {
    const entry = buildAuditEntry(draft, actor, meta, source, opts.now);
    const data = { ...entry, expireAt: Timestamp.fromMillis(entry.atMs + AUDIT_RETENTION_DAYS * 86_400_000) };
    if (opts.id) {
      try {
        await db().collection('auditLogs').doc(opts.id).create(data);
      } catch (err) {
        if ((err as { code?: number }).code === 6) return null; // ALREADY_EXISTS: logged before
        throw err;
      }
    } else {
      await db().collection('auditLogs').add(data);
    }
    if (draft.alert) {
      const kind = opts.alertKind ?? alertKindFor(draft.event);
      if (kind) await sendSecurityAlert(kind, `${draft.event}:${draft.targetId || ''}`, entry);
    }
    return entry;
  } catch (err) {
    console.warn('Activity log write failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

function alertKindFor(event: string): keyof typeof SECURITY_ALERT_TEXT | undefined {
  if (event === 'team.made_admin' || event === 'team.member_added') return 'made_admin';
  if (event === 'whatsapp.replaced') return 'whatsapp_replaced';
  if (event === 'auth.sign_in_new_device') return 'new_device';
  return undefined;
}

/** Adds one to a 15-minute counter and says whether it just reached its warning level. Never throws. */
export async function bumpSecurityCounter(kind: SecurityCounterKind, key: string, nowMs = Date.now()): Promise<boolean> {
  try {
    const ref = db().doc(`auditState/count-${kind}-${shortHash(key)}`);
    return await db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const prev = snap.exists ? (snap.data() as WindowCounter) : undefined;
      const next = bumpWindowCounter(prev, nowMs);
      tx.set(ref, next);
      return counterJustCrossed(kind, next);
    });
  } catch {
    return false;
  }
}

// ---------- Who made a request ----------

export async function actorFromRequest(headers: object | undefined): Promise<AuditActor> {
  if (header(headers, 'x-brand-bridge-token')) return { actorKind: 'pc_bridge', actorLabel: 'The PC' };
  const auth = header(headers, 'authorization');
  if (auth.startsWith('Bearer ')) {
    try {
      const decoded = await getAuth().verifyIdToken(auth.slice(7).trim());
      return { actorKind: 'user', actorUid: decoded.uid, ...(decoded.email ? { actorEmail: decoded.email } : {}) };
    } catch {
      return { actorKind: 'anonymous', actorLabel: 'Sign-in not valid or expired' };
    }
  }
  return { actorKind: 'anonymous' };
}

const BODY_DETAIL_KEYS = [
  'brandId',
  'postId',
  'articleId',
  'jobId',
  'requestId',
  'accountId',
  'threadId',
  'platform',
  'platforms',
  'target',
  'targets',
  'mode',
  'type',
  'maker',
  'provider',
  'uid',
  'role',
  'globalRole',
  'status',
  'format',
] as const;

/** The few request fields an entry may show; text, captions, messages and keys never. */
export function pickBodyDetails(action: string, body: unknown): Record<string, unknown> {
  const src = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const k of BODY_DETAIL_KEYS) {
    const v = src[k];
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || Array.isArray(v)) out[k] = v;
  }
  if (action === 'upsert-user' && typeof src.email === 'string') out.member = src.email;
  if (action === 'pc-job-create' && src.input && typeof src.input === 'object') {
    const input = src.input as Record<string, unknown>;
    for (const k of ['articleId', 'requestId', 'maker'] as const) if (typeof input[k] === 'string') out[k] = input[k];
  }
  return out;
}

function safeActionName(action: string): string {
  return /^[a-z0-9-]{1,60}$/.test(action) ? action : 'other';
}

/** Logs one API call after its answer is ready. Never throws. */
export async function recordApiCall(
  api: string,
  action: string,
  req: { headers?: object; body?: unknown; ip?: string },
  status: number,
  errorText: string | undefined,
): Promise<void> {
  try {
    const item = auditCatalogItem(action);
    const meta = requestMeta(req.headers, req.ip);
    const actor = await actorFromRequest(req.headers);
    const denied = status === 401 || status === 403;
    const result = status < 400 ? 'ok' : denied ? 'denied' : 'failed';
    const source: AuditSource = actor.actorKind === 'pc_bridge' ? 'pc' : 'api';
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const ipKey = meta.ip || 'no-ip';

    if (denied) {
      if (!allowNoisy(`denied:${ipKey}`)) return;
      const pcKeyWrong = actor.actorKind === 'pc_bridge' && status === 401;
      const draft: AuditDraft = pcKeyWrong
        ? { category: 'access', event: 'access.pc_key_rejected', label: 'Wrong PC link key turned away', result: 'denied' }
        : actor.actorKind === 'pc_bridge'
          ? { category: 'access', event: 'access.pc_key_not_allowed', label: 'PC key tried a step it may not do', result: 'denied' }
          : { category: 'access', event: 'access.denied', label: item ? `Refused: ${item.label}` : 'Request refused', result: 'denied' };
      const entry = await writeAudit(
        { ...draft, brandId: typeof body.brandId === 'string' ? body.brandId : undefined, details: { api, action: safeActionName(action), httpStatus: status }, error: errorText },
        actor,
        meta,
        source,
      );
      if (!entry) return;
      if (pcKeyWrong && (await bumpSecurityCounter('pc_key_rejected', ipKey))) await sendSecurityAlert('pc_key_rejected', ipKey, entry);
      if (await bumpSecurityCounter('api_denied_ip', ipKey)) await sendSecurityAlert('api_denied_ip', ipKey, entry);
      return;
    }
    if (!item) return;
    await writeAudit(
      {
        ...item,
        result,
        brandId: typeof body.brandId === 'string' ? body.brandId : undefined,
        details: { ...pickBodyDetails(action, body), api, action, httpStatus: status },
        error: result === 'failed' ? errorText : undefined,
      },
      actor,
      meta,
      source,
    );
  } catch (err) {
    console.warn('Activity log (API) failed:', err instanceof Error ? err.message : err);
  }
}

interface AuditableReq {
  method: string;
  body?: unknown;
  headers: object;
  ip?: string;
}
interface AuditableRes {
  statusCode: number;
  // Express's own signatures; kept loose so the wrapper fits firebase-functions' Request/Response.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  end: (...args: any[]) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: (body: any) => any;
}

/**
 * Wraps an onRequest handler: after the handler has its answer, logs the call when its action is in the
 * catalog, or when it was refused (401/403). The answer is sent once the entry is saved, so the server
 * never cuts the write short.
 */
export function withAudit<Q extends AuditableReq, S extends AuditableRes>(api: string, handler: (req: Q, res: S) => unknown): (req: Q, res: S) => Promise<void> {
  return async (req: Q, res: S) => {
    if (req.method === 'OPTIONS') {
      await handler(req, res);
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';
    let errorText: string | undefined;
    const r = res as AuditableRes;
    const origJson = r.json.bind(res);
    r.json = (payload: unknown) => {
      if (payload && typeof payload === 'object' && (payload as { ok?: unknown }).ok === false) {
        const e = (payload as { error?: unknown }).error;
        if (typeof e === 'string') errorText = e;
      }
      return origJson(payload);
    };
    const origEnd = r.end.bind(res);
    let done = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.end = (...args: any[]) => {
      if (done) return origEnd(...args);
      done = true;
      const status = res.statusCode;
      if (!auditCatalogItem(action) && status !== 401 && status !== 403) return origEnd(...args);
      void recordApiCall(api, action, req, status, errorText).finally(() => origEnd(...args));
      return res;
    };
    await handler(req, res);
  };
}

// ---------- Sign-ins (called from the web app) ----------

export interface AuditActionReq {
  headers?: object;
  body?: unknown;
  ip?: string;
}

export interface AuditActionResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * teamApi actions for sign-ins:
 * - record-sign-in (signed in): one entry per sign-in, a warning mail when a known member uses a new device.
 * - record-sign-in-failure (no sign-in needed): the browser reports a wrong password or blocked sign-in.
 * - record-sign-out (signed in).
 * Returns null for any other action.
 */
export async function handleSignInAuditAction(action: string, req: AuditActionReq): Promise<AuditActionResult | null> {
  if (action !== 'record-sign-in' && action !== 'record-sign-in-failure' && action !== 'record-sign-out') return null;
  const meta = requestMeta(req.headers, req.ip);
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const device = deviceLabel(meta.userAgent);

  if (action === 'record-sign-in-failure') {
    const ipKey = meta.ip || 'no-ip';
    if (!allowNoisy(`signin-fail:${ipKey}`, 30)) return { status: 200, body: { ok: true } };
    const emailRaw = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : '';
    const code = cleanSignInFailureCode(body.code);
    const notOnTeam = code === 'not-on-team';
    const entry = await writeAudit(
      {
        category: 'auth',
        event: notOnTeam ? 'auth.sign_in_not_on_team' : 'auth.sign_in_failed',
        label: notOnTeam ? 'Sign-in by someone not on the team' : 'Sign-in failed',
        result: notOnTeam ? 'denied' : 'failed',
        details: { email: email || undefined, code, method: cleanSignInMethod(body.method), device },
      },
      { actorKind: 'anonymous', actorLabel: email ? maskEmail(email) : 'Unknown account' },
      meta,
      'web',
    );
    if (entry) {
      if (email && (await bumpSecurityCounter('sign_in_failed_email', email))) await sendSecurityAlert('sign_in_failed_email', email, entry);
      if (await bumpSecurityCounter('sign_in_failed_ip', ipKey)) await sendSecurityAlert('sign_in_failed_ip', ipKey, entry);
    }
    return { status: 200, body: { ok: true } };
  }

  // Both other actions need a real sign-in.
  const auth = header(req.headers, 'authorization');
  if (!auth.startsWith('Bearer ')) return { status: 401, body: { ok: false, error: 'Missing Authorization Bearer token.' } };
  let decoded: Awaited<ReturnType<ReturnType<typeof getAuth>['verifyIdToken']>>;
  try {
    decoded = await getAuth().verifyIdToken(auth.slice(7).trim());
  } catch {
    return { status: 401, body: { ok: false, error: 'Sign-in not valid.' } };
  }
  const actor: AuditActor = { actorKind: 'user', actorUid: decoded.uid, ...(decoded.email ? { actorEmail: decoded.email } : {}) };
  const method = String((decoded.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider || '');

  if (action === 'record-sign-out') {
    if (!allowNoisy(`signout:${decoded.uid}`, 20)) return { status: 200, body: { ok: true } };
    await writeAudit({ category: 'auth', event: 'auth.sign_out', label: 'Signed out', result: 'ok', details: { device } }, actor, meta, 'web');
    return { status: 200, body: { ok: true } };
  }

  // record-sign-in: auth_time is when the person actually signed in, so page reloads add nothing.
  const authTime = Number(decoded.auth_time || 0);
  const id = `signin-${decoded.uid}-${authTime}`;
  const already = await db().doc(`auditLogs/${id}`).get();
  if (already.exists) return { status: 200, body: { ok: true, logged: false } };

  const userSnap = await db().doc(`users/${decoded.uid}`).get();
  const onTeam = userSnap.exists && String(userSnap.data()?.status || '') !== 'disabled';
  let newDevice = false;
  if (onTeam && meta.deviceId) {
    try {
      const ref = db().doc(`auditState/devices-${decoded.uid}`);
      newDevice = await db().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const devices = (snap.exists ? (snap.data()?.devices as Record<string, { firstSeen: string; lastSeen: string; label: string }>) : {}) ?? {};
        const known = Object.prototype.hasOwnProperty.call(devices, meta.deviceId!);
        const nowIso = new Date().toISOString();
        const next = { ...devices, [meta.deviceId!]: { firstSeen: known ? devices[meta.deviceId!].firstSeen : nowIso, lastSeen: nowIso, label: device } };
        // Keep the 20 most recently used devices.
        const trimmed = Object.fromEntries(Object.entries(next).sort((a, b) => b[1].lastSeen.localeCompare(a[1].lastSeen)).slice(0, 20));
        tx.set(ref, { devices: trimmed });
        return !known && Object.keys(devices).length > 0;
      });
    } catch {
      newDevice = false;
    }
  }
  await writeAudit(
    {
      category: 'auth',
      event: !onTeam ? 'auth.sign_in_not_on_team' : newDevice ? 'auth.sign_in_new_device' : 'auth.sign_in',
      label: !onTeam ? 'Signed in but not on the team (or blocked)' : newDevice ? 'Signed in from a new device' : 'Signed in',
      result: onTeam ? 'ok' : 'denied',
      targetType: 'user',
      targetId: decoded.uid,
      details: { method: method === 'password' ? 'password' : method === 'google.com' ? 'google' : 'other', device, newDevice },
      alert: newDevice,
    },
    actor,
    meta,
    'web',
    { id, alertKind: 'new_device' },
  );
  return { status: 200, body: { ok: true, logged: true } };
}
