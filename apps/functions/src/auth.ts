import * as admin from 'firebase-admin';
import { canPerformAction, describeUserRoles, type BrandAction, type UserProfile } from '@brand-studio/shared';

export interface AuthContext {
  user: UserProfile;
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Extracts and verifies Firebase Bearer token and checks RBAC for the requested action & brand. */
export async function requireAction(
  authHeader: string | undefined,
  action: BrandAction,
  brandId?: string,
): Promise<AuthContext> {
  if (!authHeader?.startsWith('Bearer ')) {
    throw new HttpError(401, 'Missing Authorization Bearer token.');
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const decoded = await admin.auth().verifyIdToken(token);
  const snap = await admin.firestore().doc(`users/${decoded.uid}`).get();
  if (!snap.exists) {
    throw new HttpError(403, 'User profile is not provisioned in Brand Studio.');
  }
  const user = { uid: decoded.uid, ...(snap.data() as Omit<UserProfile, 'uid'>) };
  if (!canPerformAction(user, action, brandId)) {
    throw new HttpError(403, `User (${describeUserRoles(user)}) cannot perform "${action}"${brandId ? ` on brand "${brandId}"` : ''}.`);
  }
  return { user };
}
