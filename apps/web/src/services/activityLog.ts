/**
 * Activity log reads for the Admin page (owner ask, 2026-12-17).
 *
 * The log is written only by the server; the database rules let Admins read it and nobody change it.
 * Each page is one query of 50 entries, newest first. One filter runs in the database (category, result
 * or brand); the rest, and the text search, run on the loaded page so no extra indexes are needed.
 */
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import type { AuditEntry, AuditFilter } from '@brand-studio/shared';
import { auditEntryMatches } from '@brand-studio/shared';
import { getFirebaseClients } from '../firebase';
import { callCloudFunction } from './cloudStore';

export const ACTIVITY_PAGE_SIZE = 50;
export const ACTIVITY_EXPORT_SCAN_LIMIT = 2000;

export interface ActivityPage {
  entries: Array<AuditEntry & { id: string }>;
  /** atMs of the last entry read, to load the next page; undefined when there is no more. */
  nextAfter?: number;
}

/** Which filter the database applies; the others are applied after loading. */
export function serverFilterFor(f: AuditFilter): QueryConstraint[] {
  if (f.category) return [where('category', '==', f.category)];
  if (f.brandId) return [where('brandId', '==', f.brandId)];
  if (f.result) return [where('result', '==', f.result)];
  return [];
}

export async function loadActivityPage(f: AuditFilter, after?: number): Promise<ActivityPage> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('The cloud database is not set up in this build.');
  const constraints: QueryConstraint[] = [...serverFilterFor(f), orderBy('atMs', 'desc')];
  if (after !== undefined) constraints.push(startAfter(after));
  constraints.push(limit(ACTIVITY_PAGE_SIZE));
  const snap = await getDocs(query(collection(clients.db, 'auditLogs'), ...constraints));
  const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as AuditEntry) }));
  const last = rows[rows.length - 1];
  return {
    entries: rows.filter((e) => auditEntryMatches(e, f)),
    nextAfter: rows.length === ACTIVITY_PAGE_SIZE && last ? last.atMs : undefined,
  };
}

/** Loads matching activity log pages for admin export, reusing any already-loaded pages. */
export async function loadAllActivityForDownload(
  f: AuditFilter,
  seed?: ActivityPage,
  maxScanned = ACTIVITY_EXPORT_SCAN_LIMIT,
): Promise<{ entries: Array<AuditEntry & { id: string }>; truncated: boolean }> {
  const collected: Array<AuditEntry & { id: string }> = seed ? [...seed.entries] : [];
  let after = seed ? seed.nextAfter : undefined;
  let scanned = seed ? ACTIVITY_PAGE_SIZE : 0;
  let first = !seed;
  while (first || (after !== undefined && scanned < maxScanned)) {
    first = false;
    const page = await loadActivityPage(f, after);
    collected.push(...page.entries);
    scanned += ACTIVITY_PAGE_SIZE;
    after = page.nextAfter;
  }
  return { entries: collected, truncated: after !== undefined };
}

/* ---------- Sign-in records. Best effort: a failure here never stops anyone signing in or out. ---------- */

export async function recordSignIn(): Promise<void> {
  try {
    await callCloudFunction('teamApi', { action: 'record-sign-in' });
  } catch {
    /* the log is a record, not a gate */
  }
}

/** Sent before Firebase answers with an error; only the masked address and Firebase's error code are kept. */
export async function recordSignInFailure(email: string, code: string, method: string): Promise<void> {
  try {
    await callCloudFunction('teamApi', { action: 'record-sign-in-failure', email, code, method }, false);
  } catch {
    /* ignore */
  }
}

export async function recordSignOut(): Promise<void> {
  try {
    await callCloudFunction('teamApi', { action: 'record-sign-out' });
  } catch {
    /* ignore */
  }
}

/** Firebase's error code, e.g. "auth/invalid-credential"; '' when the error has none. */
export function authErrorCode(err: unknown): string {
  const code = err && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : '';
}

/** Closing the Google window is the person changing their mind, not a failed sign-in. */
export function isRealSignInFailure(code: string): boolean {
  return code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request';
}
