import { createHash } from 'node:crypto';
import type { WebsiteCmsSecret } from './articleConnectors';

/**
 * Fix 52: each brand publishes only to its own website. A website target (NERDIT import endpoint, GitHub repository
 * and folder, Shopify blog, webhook URL) has one owner brand, kept in `websiteTargets/{sha256(key)}` (Admin SDK only).
 */
export type WebsiteTargetInput = Pick<WebsiteCmsSecret, 'type' | 'endpointUrl' | 'repo' | 'postsDir' | 'shopDomain' | 'blogId'>;

function normUrl(raw?: string): string {
  const text = String(raw || '').trim();
  try {
    const u = new URL(text);
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return text.toLowerCase().replace(/\/+$/, '');
  }
}

const trimSlashes = (s?: string) => String(s || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();

/** One string per website target, whatever the spelling (case, trailing slashes). '' when nothing identifies it. */
export function websiteTargetKey(secret: WebsiteTargetInput): string {
  switch (secret.type) {
    case 'nerdit_firestore':
      return secret.endpointUrl ? `nerdit:${normUrl(secret.endpointUrl)}` : '';
    case 'github_pages':
      return secret.repo ? `github:${trimSlashes(secret.repo)}/${trimSlashes(secret.postsDir || '_posts')}` : '';
    case 'shopify_blog':
      return secret.shopDomain ? `shopify:${trimSlashes(secret.shopDomain)}#${String(secret.blogId || '').trim()}` : '';
    case 'custom_webhook':
      return secret.endpointUrl ? `webhook:${normUrl(secret.endpointUrl)}` : '';
    default:
      return '';
  }
}

export const websiteTargetDocId = (key: string) => createHash('sha256').update(key).digest('hex');

export interface WebsiteTargetStore {
  /** The brand that owns this target, or null when none claimed it yet. */
  owner(key: string): Promise<string | null>;
  /** Other brands whose saved website connection is this target (connections saved before fix 52). */
  othersUsing(key: string, brandId: string): Promise<string[]>;
  /** Claims the target for the brand; false when another brand owns it. */
  claim(key: string, brandId: string): Promise<boolean>;
}

/**
 * May this brand save or publish to this website target? The owner may; another brand may not. A target nobody
 * owns yet is claimed by this brand, unless another brand's saved connection uses it too: then both are refused
 * until the wrong one disconnects, so the first to publish never wins by accident.
 */
export async function checkWebsiteOwner(
  store: WebsiteTargetStore,
  brandId: string,
  key: string,
): Promise<{ ok: true } | { ok: false; ownerBrandIds: string[] }> {
  if (!key) return { ok: true };
  const owner = await store.owner(key);
  if (owner) return owner === brandId ? { ok: true } : { ok: false, ownerBrandIds: [owner] };
  const others = await store.othersUsing(key, brandId);
  if (others.length > 0) return { ok: false, ownerBrandIds: others };
  if (await store.claim(key, brandId)) return { ok: true };
  const now = await store.owner(key);
  return { ok: false, ownerBrandIds: now ? [now] : [] };
}
