import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  buildWhatsAppUrl,
  detectLeadKeywords,
  istDayAndTime,
  shopifyProductToDraft,
  type BrandProfile,
  type Enquiry,
  type EnquirySource,
  type ShopifyProductInput,
  type SocialPlatform,
  type TrackedLink,
} from '@brand-studio/shared';

export const ENQUIRY_LIMITS = {
  maxName: 100,
  maxContact: 120,
  maxMessage: 1000,
  rateWindowMs: 15 * 60_000,
  maxPerWindow: 5,
} as const;

const PREVIEW_UA_RE =
  /(whatsapp|facebookexternalhit|facebot|instagram|twitterbot|linkedinbot|slackbot|telegrambot|discordbot|pinterest|google-inspectiontool|headlesschrome|applebot|bingpreview|bot\b|crawler|spider|preview|curl\/|wget\/)/i;

/** Returns true for social link-preview crawlers & browser prefetches so they do not inflate click counts. */
export function isPreviewBot(
  userAgent: string | undefined,
  headers: Record<string, unknown> = {},
): boolean {
  const purpose = String(headers['sec-purpose'] || headers['purpose'] || '').toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('preview')) return true;
  if (!userAgent?.trim()) return true;
  return PREVIEW_UA_RE.test(userAgent);
}

/** Computes the single daily counter doc ID (`{code}_{YYYY-MM-DD}` in IST). */
export function dailyClickDocId(code: string, nowIso: string = new Date().toISOString()): string {
  const ist = istDayAndTime(nowIso);
  const date = ist?.dateKey ?? nowIso.slice(0, 10);
  return `${code}_${date}`;
}

/** Verifies Shopify `X-Shopify-Hmac-Sha256` signature using timing-safe comparison. */
export function verifyShopifyHmac(
  rawBody: Buffer | string,
  hmacHeader: string | undefined,
  secret: string | undefined,
): boolean {
  if (!hmacHeader?.trim() || !secret?.trim()) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(hmacHeader.trim(), 'base64');
  } catch {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/** Hashes client IP for privacy-safe per-brand rate limiting. */
export function hashClientIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 24);
}

/** Evaluates sliding/fixed 15-min rate limit bucket for public enquiry submissions. */
export function evaluateRateLimitBucket(
  existing: { windowStartMs: number; count: number } | undefined,
  nowMs: number,
): { allowed: boolean; next: { windowStartMs: number; count: number } } {
  if (!existing || nowMs - existing.windowStartMs >= ENQUIRY_LIMITS.rateWindowMs) {
    return { allowed: true, next: { windowStartMs: nowMs, count: 1 } };
  }
  if (existing.count >= ENQUIRY_LIMITS.maxPerWindow) {
    return { allowed: false, next: existing };
  }
  return { allowed: true, next: { windowStartMs: existing.windowStartMs, count: existing.count + 1 } };
}

export function resolveTrackedRedirect(
  link: TrackedLink,
  brand?: BrandProfile,
): { redirectUrl: string; clickEvent: { brandId: string; code: string; postId?: string; platform?: SocialPlatform } } {
  const phone = link.whatsappPhone || brand?.whatsappNumber || '';
  const redirectUrl =
    link.targetType === 'whatsapp' && phone
      ? buildWhatsAppUrl(phone, link.prefillMessage || `Hi ${brand?.name || ''}`)
      : link.destinationUrl;

  return {
    redirectUrl,
    clickEvent: {
      brandId: link.brandId,
      code: link.code,
      postId: link.postId,
      platform: link.platform,
    },
  };
}

export function prepareEnquiryDoc(
  brand: BrandProfile,
  input: {
    source: EnquirySource;
    sourcePostId?: string;
    platform?: SocialPlatform;
    customerName: string;
    contact: string;
    message: string;
    honeypot?: string;
  },
  nowIso: string = new Date().toISOString(),
): { ok: true; enquiry: Omit<Enquiry, 'id'>; highIntentAlert: boolean } | { ok: false; error: string } {
  if (input.honeypot?.trim()) {
    return { ok: false, error: 'Spam check failed.' };
  }
  const customerName = input.customerName?.trim() || '';
  const contact = input.contact?.trim() || '';
  const message = input.message?.trim() || '';

  if (!customerName || !contact) {
    return { ok: false, error: 'Customer name and contact are required.' };
  }
  if (customerName.length > ENQUIRY_LIMITS.maxName) {
    return { ok: false, error: `Customer name exceeds ${ENQUIRY_LIMITS.maxName} characters.` };
  }
  if (contact.length > ENQUIRY_LIMITS.maxContact) {
    return { ok: false, error: `Contact exceeds ${ENQUIRY_LIMITS.maxContact} characters.` };
  }
  if (message.length > ENQUIRY_LIMITS.maxMessage) {
    return { ok: false, error: `Message exceeds ${ENQUIRY_LIMITS.maxMessage} characters.` };
  }

  const matchedKeywords = detectLeadKeywords(message, brand.leadKeywords);
  return {
    ok: true,
    enquiry: {
      brandId: brand.id,
      source: input.source,
      sourcePostId: input.sourcePostId,
      platform: input.platform,
      customerName,
      contact,
      message,
      matchedKeywords,
      status: 'new',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    highIntentAlert: matchedKeywords.length > 0,
  };
}

export function prepareShopifyArrivalPost(
  product: ShopifyProductInput,
  brand: BrandProfile,
  nowIso: string = new Date().toISOString(),
) {
  return shopifyProductToDraft(product, brand, 'shopify-webhook', nowIso);
}
