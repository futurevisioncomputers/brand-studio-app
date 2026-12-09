import type { BrandScopedRole, GlobalRole, UserProfile, UserStatus } from '@brand-studio/shared';

const VALID_GLOBAL_ROLES = new Set<GlobalRole>(['admin', 'manager']);
const VALID_BRAND_ROLES = new Set<BrandScopedRole>(['manager', 'brand_manager', 'poster']);
const VALID_STATUSES = new Set<UserStatus>(['active', 'invited', 'disabled']);

export interface UpsertUserInput {
  uid: string;
  email: string;
  displayName?: string;
  globalRole?: GlobalRole | null;
  brandRoles?: Record<string, BrandScopedRole>;
  status?: UserStatus;
}

/** Builds a validated, normalized UserProfile document from a Firebase Auth user + admin assignment. */
export function buildUserProfileDoc(
  input: UpsertUserInput,
  nowIso = new Date().toISOString(),
  existingCreatedAt?: string,
): { ok: true; user: UserProfile } | { ok: false; error: string } {
  const uid = String(input.uid || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const displayName = String(input.displayName || email.split('@')[0] || 'Team Member').trim();

  if (!uid) return { ok: false, error: 'User uid is required.' };
  if (!email || !email.includes('@')) return { ok: false, error: 'Valid email address is required.' };

  let globalRole: GlobalRole | null = null;
  if (input.globalRole !== undefined && input.globalRole !== null) {
    if (!VALID_GLOBAL_ROLES.has(input.globalRole)) {
      return { ok: false, error: `Invalid globalRole: ${String(input.globalRole)}` };
    }
    globalRole = input.globalRole;
  }

  const brandRoles: Record<string, BrandScopedRole> = {};
  if (input.brandRoles && typeof input.brandRoles === 'object') {
    for (const [brandId, role] of Object.entries(input.brandRoles)) {
      const cleanBrand = brandId.trim();
      if (!cleanBrand) continue;
      if (!VALID_BRAND_ROLES.has(role)) {
        return { ok: false, error: `Invalid brand role "${String(role)}" for brand "${cleanBrand}".` };
      }
      brandRoles[cleanBrand] = role;
    }
  }

  const status: UserStatus = input.status ?? 'active';
  if (!VALID_STATUSES.has(status)) {
    return { ok: false, error: `Invalid user status: ${String(status)}` };
  }

  return {
    ok: true,
    user: {
      uid,
      email,
      displayName: displayName.slice(0, 80),
      globalRole,
      brandRoles,
      status,
      createdAt: existingCreatedAt || nowIso,
    },
  };
}

/** Prevents an Admin from accidentally demoting or disabling their own Admin access. */
export function assertNotAdminSelfLockout(
  actingUid: string,
  nextUser: UserProfile,
): { ok: true } | { ok: false; error: string } {
  if (actingUid !== nextUser.uid) return { ok: true };
  if (nextUser.globalRole !== 'admin' || nextUser.status !== 'active') {
    return {
      ok: false,
      error: 'You cannot demote or disable your own active Admin account.',
    };
  }
  return { ok: true };
}

/**
 * Anti-squatting guard: if an Auth user exists for `email` with `emailVerified === false` and
 * no provisioned Firestore `users/{uid}` doc yet, replace the unverified squatter Auth account
 * before provisioning roles + generating a fresh Password-Setup link for the real owner.
 */
export function resolveAuthActionForExistingUser(
  emailVerified: boolean,
  hasProfileDoc: boolean,
): 'keep_existing' | 'replace_unverified' {
  if (!emailVerified && !hasProfileDoc) {
    return 'replace_unverified';
  }
  return 'keep_existing';
}

/** Builds the initial first-Admin profile when bootstrapping an empty workspace. */
export function buildFirstAdminProfile(
  uid: string,
  email: string,
  displayName?: string,
  nowIso = new Date().toISOString(),
): UserProfile {
  return {
    uid,
    email: email.trim().toLowerCase(),
    displayName: (displayName || email.split('@')[0] || 'Workspace Admin').trim().slice(0, 80),
    globalRole: 'admin',
    brandRoles: {},
    status: 'active',
    createdAt: nowIso,
  };
}
