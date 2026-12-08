import {
  buildWhatsAppUrl,
  detectLeadKeywords,
  shopifyProductToDraft,
  type BrandProfile,
  type Enquiry,
  type EnquirySource,
  type ShopifyProductInput,
  type SocialPlatform,
  type TrackedLink,
} from '@brand-studio/shared';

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
  },
  nowIso: string = new Date().toISOString(),
): { ok: true; enquiry: Omit<Enquiry, 'id'>; highIntentAlert: boolean } | { ok: false; error: string } {
  if (!input.customerName?.trim() || !input.contact?.trim()) {
    return { ok: false, error: 'Customer name and contact are required.' };
  }
  const message = input.message?.trim() || '';
  const matchedKeywords = detectLeadKeywords(message, brand.leadKeywords);
  return {
    ok: true,
    enquiry: {
      brandId: brand.id,
      source: input.source,
      sourcePostId: input.sourcePostId,
      platform: input.platform,
      customerName: input.customerName.trim(),
      contact: input.contact.trim(),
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
