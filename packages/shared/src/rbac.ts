import type { BrandScopedRole, GlobalRole, UserProfile, UserRole } from './types';

export type BrandAction =
  | 'manage_users'
  | 'create_brand'
  | 'edit_brand_settings'
  | 'manage_connections'
  | 'propose_draft'
  | 'approve_schedule'
  | 'publish_now'
  | 'manual_post'
  | 'publish_article'
  | 'view_reports'
  | 'view_paid_analytics'
  | 'wa_view'
  | 'wa_reply'
  | 'wa_manage'
  | 'wa_unlock_personal';

const GLOBAL_ACTIONS: Record<GlobalRole, readonly BrandAction[]> = {
  admin: [
    'manage_users',
    'create_brand',
    'edit_brand_settings',
    'manage_connections',
    'propose_draft',
    'approve_schedule',
    'publish_now',
    'manual_post',
    'publish_article',
    'view_reports',
    'view_paid_analytics',
    'wa_view',
    'wa_reply',
    'wa_manage',
    'wa_unlock_personal',
  ],
  manager: [
    'create_brand',
    'edit_brand_settings',
    'manage_connections',
    'propose_draft',
    'approve_schedule',
    'publish_now',
    'manual_post',
    'publish_article',
    'view_reports',
    'view_paid_analytics',
    'wa_view',
    'wa_reply',
    'wa_manage',
  ],
};

const BRAND_ROLE_ACTIONS: Record<BrandScopedRole, readonly BrandAction[]> = {
  manager: [
    'edit_brand_settings',
    'manage_connections',
    'propose_draft',
    'approve_schedule',
    'publish_now',
    'manual_post',
    'publish_article',
    'view_reports',
    'view_paid_analytics',
    'wa_view',
    'wa_reply',
    'wa_manage',
  ],
  brand_manager: [
    'edit_brand_settings',
    'manage_connections',
    'propose_draft',
    'approve_schedule',
    'publish_now',
    'manual_post',
    'publish_article',
    'view_reports',
    'view_paid_analytics',
    'wa_view',
    'wa_reply',
    'wa_manage',
  ],
  poster: ['manual_post', 'view_reports'],
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  brand_manager: 'Brand Manager (Self-Serve Brand)',
  poster: 'Poster (Manual Queue)',
};

/**
 * Resolves the effective role a user holds for a specific brand.
 * - Global 'admin' or 'manager' applies across all brands cleanly (never accidentally downgraded).
 * - Users with globalRole == null receive per-brand roles from `brandRoles[brandId]`.
 * - Empty `brandRoles` with no globalRole returns null (zero brands).
 */
export function getRoleForBrand(
  user: UserProfile | null | undefined,
  brandId: string,
): UserRole | null {
  if (!user || user.status !== 'active' || !brandId) return null;
  if (user.globalRole === 'admin') return 'admin';
  if (user.globalRole === 'manager') return 'manager';
  return user.brandRoles?.[brandId] ?? null;
}

/** Whether the user is active and allowed to view/operate within `brandId`. */
export function canAccessBrand(user: UserProfile | null | undefined, brandId: string): boolean {
  return getRoleForBrand(user, brandId) !== null;
}

/** Whether the user can run `action` (globally when brandId is omitted, or within `brandId`). */
export function canPerformAction(
  user: UserProfile | null | undefined,
  action: BrandAction,
  brandId?: string,
): boolean {
  if (!user || user.status !== 'active') return false;

  if (action === 'manage_users' || action === 'create_brand') {
    if (!user.globalRole) return false;
    return GLOBAL_ACTIONS[user.globalRole].includes(action);
  }

  if (brandId) {
    const role = getRoleForBrand(user, brandId);
    if (!role) return false;
    if (role === 'admin') return GLOBAL_ACTIONS.admin.includes(action);
    return BRAND_ROLE_ACTIONS[role].includes(action);
  }

  if (user.globalRole && GLOBAL_ACTIONS[user.globalRole].includes(action)) {
    return true;
  }
  return Object.values(user.brandRoles ?? {}).some((role) => BRAND_ROLE_ACTIONS[role].includes(action));
}

/** Filter a list of items down to those belonging to brands this user may access. */
export function filterByUserBrands<T extends { id?: string; brandId?: string }>(
  items: readonly T[],
  user: UserProfile | null | undefined,
): T[] {
  if (!user || user.status !== 'active') return [];
  return items.filter((item) => {
    const id = item.brandId ?? item.id ?? '';
    return canAccessBrand(user, id);
  });
}

/** Readable summary of a user's roles across global & per-brand assignments. */
export function describeUserRoles(user: UserProfile): string {
  if (user.globalRole) return `${ROLE_LABELS[user.globalRole]} (All Brands)`;
  const entries = Object.entries(user.brandRoles ?? {});
  if (entries.length) {
    return entries.map(([b, r]) => `${b}: ${r}`).join(' · ');
  }
  return 'No brand access';
}
