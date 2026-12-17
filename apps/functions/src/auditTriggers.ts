/**
 * Activity log database watchers (owner ask, 2026-12-17). Posts, articles, team members, brands, WhatsApp
 * logins, PC jobs (Canva and AI tools) and design requests are partly written straight from the app, so
 * these watchers are the only tamper-proof way to record who changed them.
 *
 * They must run in the database's own region. AUDIT_TRIGGER_REGION is asia-south1, matching the functions;
 * check the Firestore location before the first deploy and change it here if the database is elsewhere.
 */
import { getAuth } from 'firebase-admin/auth';
import { onDocumentWrittenWithAuthContext, type FirestoreAuthEvent, type Change, type DocumentSnapshot } from 'firebase-functions/v2/firestore';
import {
  detectArticleChanges,
  detectBrandChanges,
  detectDesignRequestChanges,
  detectPcJobChanges,
  detectPostChanges,
  detectUserChanges,
  detectWaAccountChanges,
  type AuditDraft,
} from '@brand-studio/shared';
import { writeAudit, type AuditActor } from './audit';

export const AUDIT_TRIGGER_REGION = 'asia-south1';

const OPTS = { region: AUDIT_TRIGGER_REGION, memory: '256MiB' as const, maxInstances: 3, retry: false };

const emailCache = new Map<string, string>();

async function emailFor(uid: string): Promise<string | undefined> {
  if (emailCache.has(uid)) return emailCache.get(uid) || undefined;
  try {
    const u = await getAuth().getUser(uid);
    if (emailCache.size > 500) emailCache.clear();
    emailCache.set(uid, u.email || '');
    return u.email || undefined;
  } catch {
    emailCache.set(uid, '');
    return undefined;
  }
}

/** Who made the change, as Firestore reports it. Service accounts (and Admin SDK writes arriving as "unknown" without authId) are the server, the PC, or the WhatsApp scanner. */
export async function actorFromEvent(authType: string, authId: string | undefined, serverLabel = 'Server'): Promise<{ actor: AuditActor; byServer: boolean }> {
  const cleanId = typeof authId === 'string' ? authId.trim() : '';
  if (authType === 'service_account' || authType === 'system' || (authType === 'unknown' && !cleanId)) {
    return { actor: { actorKind: 'server', actorLabel: authType === 'system' ? 'Google Cloud (automatic)' : serverLabel }, byServer: true };
  }
  if (cleanId && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanId)) {
    return { actor: { actorKind: 'user', actorEmail: cleanId.toLowerCase() }, byServer: false };
  }
  // Firebase Auth users arrive as "app_user" (newer runtimes) or "unknown" with the uid as authId.
  if (cleanId && /^[A-Za-z0-9_-]{20,128}$/.test(cleanId)) {
    const email = await emailFor(cleanId);
    return { actor: { actorKind: 'user', actorUid: cleanId, ...(email ? { actorEmail: email } : {}) }, byServer: false };
  }
  return { actor: { actorKind: 'anonymous', actorLabel: authType === 'api_key' ? 'App key without sign-in' : 'Unknown' }, byServer: false };
}

type Ev = FirestoreAuthEvent<Change<DocumentSnapshot> | undefined, Record<string, string>>;

async function logChange(event: Ev, detect: (before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined, byServer: boolean) => AuditDraft[], serverLabel?: string) {
  const before = event.data?.before?.exists ? (event.data.before.data() as Record<string, unknown>) : undefined;
  const after = event.data?.after?.exists ? (event.data.after.data() as Record<string, unknown>) : undefined;
  const { actor, byServer } = await actorFromEvent(String(event.authType || 'unknown'), event.authId, serverLabel);
  const drafts = detect(before, after, byServer);
  // Event id + index makes a retried delivery land on the same entries.
  await Promise.all(drafts.map((d, i) => writeAudit(d, actor, {}, 'trigger', { id: `t-${event.id}-${i}`, now: new Date(event.time || Date.now()) })));
}

export const auditSocialPosts = onDocumentWrittenWithAuthContext({ ...OPTS, document: 'socialPosts/{postId}' }, (event) =>
  logChange(event as Ev, (b, a, byServer) => detectPostChanges(event.params.postId, b, a, { byServer })),
);

export const auditArticles = onDocumentWrittenWithAuthContext({ ...OPTS, document: 'articles/{articleId}' }, (event) =>
  logChange(event as Ev, (b, a, byServer) => detectArticleChanges(event.params.articleId, b, a, { byServer })),
);

export const auditUsers = onDocumentWrittenWithAuthContext({ ...OPTS, document: 'users/{uid}' }, (event) =>
  logChange(event as Ev, (b, a) => detectUserChanges(event.params.uid, b, a)),
);

export const auditBrands = onDocumentWrittenWithAuthContext({ ...OPTS, document: 'brands/{brandId}' }, (event) =>
  logChange(event as Ev, (b, a, byServer) => detectBrandChanges(event.params.brandId, b, a, { byServer })),
);

export const auditWhatsAppAccounts = onDocumentWrittenWithAuthContext({ ...OPTS, document: 'brands/{brandId}/waAccounts/{accountId}' }, (event) =>
  logChange(event as Ev, (b, a) => detectWaAccountChanges(event.params.brandId, event.params.accountId, b, a), 'WhatsApp scanner'),
);

export const auditPcJobs = onDocumentWrittenWithAuthContext({ ...OPTS, document: 'pcJobs/{jobId}' }, (event) =>
  logChange(event as Ev, (b, a) => detectPcJobChanges(event.params.jobId, b, a), 'The PC (through the server)'),
);

export const auditDesignRequests = onDocumentWrittenWithAuthContext({ ...OPTS, document: 'designRequests/{requestId}' }, (event) =>
  logChange(event as Ev, (b, a) => detectDesignRequestChanges(event.params.requestId, b, a)),
);
