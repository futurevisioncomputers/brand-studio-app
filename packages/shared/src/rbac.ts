import type { UserProfile, UserRole } from './types';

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
  | 'view_reports';

const GLOBAL_ROLES: readonly UserRole[] = ['admin', 'manager'];

/**
 * Strict role rules:
 * - admin: everything across all brands
 * - manager: creates brands, edits rulebooks, approves & schedules or routes to poster queue, publishes articles
 * - brand_manager: ONLY proposes drafts (cannot approve, schedule, or publish live)
 * - poster: executes the manual posting queue (e.g., Instagram music Reels/Stories) and marks items posted
 */
const ROLE_ACTIONS: Record<UserRole, readonly BrandAction[]> = {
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
  ],
  brand_manager: ['propose_draft', 'view_reports'],
  poster: ['manual_post', 'view_reports'],
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  brand_manager: 'Brand Manager (Propose Only)',
  poster: 'Poster (Manual Queue)',
};

/** Whether the user is active and allowed to view/operate within `brandId`. */
export function canAccessBrand(user: UserProfile | null | undefined, brandId: string): boolean {
  if (!user || user.status !== 'active' || !brandId) return false;
  if (user.role === 'admin') return true;
  if ((user.role === 'manager' || user.role === 'poster') && user.assignedBrandIds.length === 0) return true;
  return user.assignedBrandIds.includes(brandId);
}

/** Whether the user can run `action` (and optionally on a specific `brandId`). */
export function canPerformAction(
  user: UserProfile | null | undefined,
  action: BrandAction,
  brandId?: string,
): boolean {
  if (!user || user.status !== 'active') return false;
  if (!ROLE_ACTIONS[user.role].includes(action)) return false;
  if (brandId && !canAccessBrand(user, brandId)) return false;
  if ((action === 'manage_users' || action === 'create_brand') && !GLOBAL_ROLES.includes(user.role)) {
    return false;
  }
  return true;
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
