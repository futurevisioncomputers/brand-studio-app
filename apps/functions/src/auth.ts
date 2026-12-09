import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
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

/** Verifies Firebase ID token from Authorization header and enforces verified email ownership. */
export async function verifyBearerToken(authHeader: string | undefined): Promise<DecodedIdToken> {
  if (!authHeader?.startsWith('Bearer ')) {
    throw new HttpError(401, 'Missing Authorization Bearer token.');
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const decoded = await getAuth().verifyIdToken(token);
  if (decoded.email_verified !== true) {
    throw new HttpError(403, 'Verified email ownership is required before accessing Brand Studio.');
  }
  return decoded;
}

/** Extracts and verifies Firebase Bearer token and checks RBAC for the requested action & brand. */
export async function requireAction(
  authHeader: string | undefined,
  action: BrandAction,
  brandId?: string,
): Promise<AuthContext> {
  const decoded = await verifyBearerToken(authHeader);
  const snap = await getFirestore().doc(`users/${decoded.uid}`).get();
  if (!snap.exists) {
    throw new HttpError(403, 'User profile is not provisioned in Brand Studio.');
  }
  const user = { uid: decoded.uid, ...(snap.data() as Omit<UserProfile, 'uid'>) };
  if (!canPerformAction(user, action, brandId)) {
    throw new HttpError(403, `User (${describeUserRoles(user)}) cannot perform "${action}"${brandId ? ` on brand "${brandId}"` : ''}.`);
  }
  return { user };
}
