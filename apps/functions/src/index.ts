import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from 'firebase-admin';
import {
  SOCIAL_PLATFORMS,
  toSlug,
  type BrandProfile,
  type ShopifyProductInput,
  type SocialPlatform,
  type SocialPost,
  type TrackedLink,
} from '@brand-studio/shared';
import { HttpError, requireAction } from './auth';
import { markManualPostComplete, maskSecretSummary, preparePostApproval, type SecretPayload } from './brandService';
import { prepareEnquiryDoc, prepareShopifyArrivalPost, resolveTrackedRedirect } from './phase2';
import { processDuePosts, type PublishAdapter } from './scheduler';

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = () => admin.firestore();

function sendError(res: { status: (code: number) => { json: (body: unknown) => void } }, err: unknown) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ ok: false, error: err.message });
    return;
  }
  res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Internal server error' });
}

/** Brand CRUD + creative rulebook endpoint (multi-tenant by brandId). */
export const brandApi = onRequest({ cors: true }, async (req, res) => {
  try {
    if (req.method === 'POST' && req.body?.action === 'create') {
      await requireAction(req.headers.authorization, 'create_brand');
      const name = String(req.body?.name || '').trim();
      if (!name) throw new HttpError(400, 'Brand name is required.');
      const id = toSlug(String(req.body?.slug || name));
      const now = new Date().toISOString();
      const profile: BrandProfile = {
        ...(req.body.brand as BrandProfile),
        id,
        slug: id,
        name,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      await db().doc(`brands/${id}`).set(profile);
      res.status(200).json({ ok: true, brand: profile });
      return;
    }

    const brandId = String(req.body?.brandId || '');
    if (!brandId) throw new HttpError(400, 'brandId is required.');
    await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
    await db().doc(`brands/${brandId}`).set({ ...req.body.patch, updatedAt: new Date().toISOString() }, { merge: true });
    res.status(200).json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
});

/** Per-brand social connection, manager approval, and poster manual-queue completion API. */
export const socialApi = onRequest({ cors: true }, async (req, res) => {
  try {
    const brandId = String(req.body?.brandId || '');
    const action = String(req.body?.action || '');
    if (!brandId) throw new HttpError(400, 'brandId is required.');

    if (action === 'set-connection') {
      const { user } = await requireAction(req.headers.authorization, 'manage_connections', brandId);
      const platform = String(req.body?.platform || '') as SocialPlatform;
      if (!SOCIAL_PLATFORMS.includes(platform)) throw new HttpError(400, 'Invalid social platform.');
      const accessToken = String(req.body?.accessToken || '').trim();
      const accountId = String(req.body?.accountId || '').trim();
      if (accessToken.length < 16 || !accountId) {
        throw new HttpError(400, 'Account ID and full access token are required.');
      }

      const secret: SecretPayload = {
        accessToken,
        accountId,
        accountLabel: String(req.body?.accountLabel || accountId),
        expiresAt: req.body?.expiresAt ? String(req.body.expiresAt) : undefined,
        mode: req.body?.mode,
        updatedAt: new Date().toISOString(),
      };
      await db().doc(`brands/${brandId}/socialSecrets/${platform}`).set({ ...secret, updatedBy: user.uid });
      await db().doc(`brands/${brandId}/socialConnectionStatus/${platform}`).set(maskSecretSummary(platform, secret));
      res.status(200).json({ ok: true, summary: maskSecretSummary(platform, secret) });
      return;
    }

    if (action === 'approve-post') {
      const { user } = await requireAction(req.headers.authorization, 'approve_schedule', brandId);
      const postId = String(req.body?.postId || '');
      const [brandSnap, postSnap] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().doc(`socialPosts/${postId}`).get(),
      ]);
      if (!brandSnap.exists || !postSnap.exists) throw new HttpError(404, 'Brand or post not found.');
      const post = { id: postSnap.id, ...(postSnap.data() as Omit<SocialPost, 'id'>) };
      if (post.brandId !== brandId) throw new HttpError(403, 'Post does not belong to this brand.');

      const outcome = preparePostApproval(
        post,
        brandSnap.data() as BrandProfile,
        user.uid,
        req.body?.scheduledAt,
        req.body?.platforms,
        req.body?.forceManualQueue,
      );
      if (!outcome.ok) throw new HttpError(400, outcome.errors.join(' '));
      await postSnap.ref.update(outcome.patch);
      res.status(200).json({ ok: true, patch: outcome.patch });
      return;
    }

    if (action === 'mark-manual-posted') {
      const { user } = await requireAction(req.headers.authorization, 'manual_post', brandId);
      const postId = String(req.body?.postId || '');
      const postSnap = await db().doc(`socialPosts/${postId}`).get();
      if (!postSnap.exists) throw new HttpError(404, 'Post not found.');
      const post = { id: postSnap.id, ...(postSnap.data() as Omit<SocialPost, 'id'>) };
      if (post.brandId !== brandId) throw new HttpError(403, 'Post does not belong to this brand.');

      const outcome = markManualPostComplete(post, user.uid, req.body?.liveUrl, req.body?.note);
      if (!outcome.ok) throw new HttpError(400, outcome.error);
      await postSnap.ref.update(outcome.patch);
      res.status(200).json({ ok: true, patch: outcome.patch });
      return;
    }

    throw new HttpError(400, `Unsupported action: ${action}`);
  } catch (err) {
    sendError(res, err);
  }
});

/**
 * Fail-closed publisher guard: NEVER mark a scheduled post as `posted` without calling real
 * platform APIs (port Meta/LinkedIn/Pinterest/YouTube calls from nerdit/functions/src/socialPublish.ts).
 */
export const unwiredPublishAdapter: PublishAdapter = {
  async publish(_brand, _post, platform) {
    throw new Error(
      `Live publisher for "${platform}" is not wired yet — refusing to falsely mark post as posted.`,
    );
  },
};

/** 15-minute multi-brand scheduler: posts due scheduled items across all active brands. */
export const runScheduledSocialPosts = onSchedule('every 15 minutes', async () => {
  const nowIso = new Date().toISOString();
  const snap = await db()
    .collection('socialPosts')
    .where('status', '==', 'scheduled')
    .where('scheduledAt', '<=', nowIso)
    .limit(50)
    .get();

  const due = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }));
  await processDuePosts(
    due,
    async (brandId) => (await db().doc(`brands/${brandId}`).get()).data() as BrandProfile | undefined,
    async (brandId, platform) => (await db().doc(`brands/${brandId}/socialSecrets/${platform}`).get()).data() as SecretPayload | undefined,
    async (postId, patch) => {
      await db().doc(`socialPosts/${postId}`).update(patch);
    },
    unwiredPublishAdapter,
    nowIso,
  );
});


/** Public tracked-link & WhatsApp click-to-chat redirector (`/l/:code`). */
export const trackRedirect = onRequest(async (req, res) => {
  const code = String(req.query.code || req.path.split('/').pop() || '').trim();
  if (!code) {
    res.status(400).send('Missing link code.');
    return;
  }
  const linkSnap = await db().doc(`trackedLinks/${code}`).get();
  if (!linkSnap.exists) {
    res.status(404).send('Tracked link not found.');
    return;
  }
  const link = linkSnap.data() as TrackedLink;
  const brand = (await db().doc(`brands/${link.brandId}`).get()).data() as BrandProfile | undefined;
  const { redirectUrl, clickEvent } = resolveTrackedRedirect(link, brand);
  const nowIso = new Date().toISOString();

  await Promise.all([
    linkSnap.ref.update({ clicks: admin.firestore.FieldValue.increment(1) }),
    db().collection('linkClicks').add({ ...clickEvent, at: nowIso }),
  ]);

  res.redirect(302, redirectUrl);
});

/** Public Link-in-Bio / website enquiry intake with Speed-to-Lead keyword matching. */
export const submitEnquiry = onRequest({ cors: true }, async (req, res) => {
  try {
    const brandId = String(req.body?.brandId || '').trim();
    if (!brandId) throw new HttpError(400, 'brandId is required.');
    const brandSnap = await db().doc(`brands/${brandId}`).get();
    if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
    const brand = brandSnap.data() as BrandProfile;

    const prepared = prepareEnquiryDoc(brand, {
      source: req.body?.source || 'link_in_bio',
      sourcePostId: req.body?.sourcePostId,
      platform: req.body?.platform,
      customerName: String(req.body?.customerName || ''),
      contact: String(req.body?.contact || ''),
      message: String(req.body?.message || ''),
    });
    if (!prepared.ok) throw new HttpError(400, prepared.error);

    const docRef = await db().collection('enquiries').add(prepared.enquiry);
    res.status(200).json({
      ok: true,
      id: docRef.id,
      highIntentAlert: prepared.highIntentAlert,
      matchedKeywords: prepared.enquiry.matchedKeywords,
    });
  } catch (err) {
    sendError(res, err);
  }
});

/** Shopify new-arrival webhook -> creates pending draft post (or flags sold-out). */
export const shopifyWebhook = onRequest(async (req, res) => {
  try {
    const brandId = String(req.query.brandId || '').trim();
    if (!brandId) throw new HttpError(400, 'brandId is required.');
    const brandSnap = await db().doc(`brands/${brandId}`).get();
    if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');

    const product = req.body as ShopifyProductInput;
    if (!product?.id || !product?.title) throw new HttpError(400, 'Invalid Shopify product payload.');

    const draft = prepareShopifyArrivalPost(product, brandSnap.data() as BrandProfile);
    const ref = await db().collection('socialPosts').add(draft);
    res.status(200).json({ ok: true, postId: ref.id, status: draft.status });
  } catch (err) {
    sendError(res, err);
  }
});
