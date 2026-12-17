import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { addDoc, collection, deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let testEnv: RulesTestEnvironment;

describe('Firestore security rules (per-brand RBAC + Phase 2 collections)', () => {
  beforeAll(async () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: 'brand-studio-rules-test',
      firestore: {
        rules,
        host: '127.0.0.1',
        port: 8089,
      },
    });
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/u-admin'), { globalRole: 'admin', brandRoles: {}, status: 'active' });
      await setDoc(doc(db, 'users/u-manager'), { globalRole: 'manager', brandRoles: {}, status: 'active' });
      await setDoc(doc(db, 'users/u-empty-poster'), { globalRole: null, brandRoles: {}, status: 'active' });
      await setDoc(doc(db, 'users/u-mixed'), {
        globalRole: null,
        brandRoles: { 'akruti-sarees': 'brand_manager', 'shaurya-creation': 'poster' },
        status: 'active',
      });

      await setDoc(doc(db, 'brands/akruti-sarees'), { name: 'Akruti Sarees', active: true });
      await setDoc(doc(db, 'brands/shaurya-creation'), { name: 'Shaurya Creation', active: true });
      await setDoc(doc(db, 'brands/nerdit'), { name: 'NERDIT', active: true });

      await setDoc(doc(db, 'brands/akruti-sarees/socialSecrets/instagram'), { accessToken: 'SECRET_TOKEN' });
      await setDoc(doc(db, 'brands/akruti-sarees/integrationSecrets/shopify'), { webhookSecret: 'SHOPIFY_SECRET' });

      await setDoc(doc(db, 'socialPosts/post-akruti-pending'), {
        brandId: 'akruti-sarees',
        title: 'Pending Saree Post',
        status: 'pending',
      });
      await setDoc(doc(db, 'socialPosts/post-shaurya-manual'), {
        brandId: 'shaurya-creation',
        title: 'Manual Reel',
        status: 'manual_queue',
      });
      await setDoc(doc(db, 'socialPosts/post-shaurya-pending'), {
        brandId: 'shaurya-creation',
        title: 'Pending Shaurya Post',
        status: 'pending',
      });

      await setDoc(doc(db, 'trackedLinks/link-nerdit'), {
        code: 'link-nerdit',
        brandId: 'nerdit',
        destinationUrl: 'https://nerdit.in',
        clicks: 42,
      });
      await setDoc(doc(db, 'trackedLinks/link-akruti'), {
        code: 'link-akruti',
        brandId: 'akruti-sarees',
        destinationUrl: 'https://akrutiwholesale.com',
        clicks: 7,
      });
      await setDoc(doc(db, 'dailyLinkClicks/link-akruti_2026-12-08'), {
        brandId: 'akruti-sarees',
        code: 'link-akruti',
        date: '2026-12-08',
        clicks: 7,
      });
      await setDoc(doc(db, 'enquiries/enq-akruti'), {
        brandId: 'akruti-sarees',
        customerName: 'Kavita',
        status: 'new',
      });
      await setDoc(doc(db, 'enquiries/enq-nerdit'), {
        brandId: 'nerdit',
        customerName: 'Rohan',
        status: 'new',
      });
      await setDoc(doc(db, 'festivals/fest-akruti'), {
        brandId: 'akruti-sarees',
        name: 'Bridal Peak',
        date: '2026-12-12',
      });
      await setDoc(doc(db, 'festivals/fest-shaurya'), {
        brandId: 'shaurya-creation',
        name: 'Winter Drop',
        date: '2026-12-14',
      });
    });
  });

  it('denies ALL brand reads/writes for a poster with empty brandRoles', async () => {
    const emptyPoster = testEnv.authenticatedContext('u-empty-poster', { email_verified: true }).firestore();
    await assertFails(getDoc(doc(emptyPoster, 'brands/akruti-sarees')));
    await assertFails(getDoc(doc(emptyPoster, 'brands/nerdit')));
    await assertFails(getDoc(doc(emptyPoster, 'socialPosts/post-shaurya-manual')));
  });

  it('denies unverified email accounts even if a user document exists', async () => {
    const unverifiedAdmin = testEnv.authenticatedContext('u-admin', { email_verified: false }).firestore();
    await assertFails(getDoc(doc(unverifiedAdmin, 'brands/nerdit')));
    await assertFails(getDoc(doc(unverifiedAdmin, 'users/u-admin')));
  });

  it('allows global manager to read all brands and approve posts, but blocks secrets & rate limits', async () => {
    const manager = testEnv.authenticatedContext('u-manager', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(manager, 'brands/nerdit')));
    await assertSucceeds(getDoc(doc(manager, 'brands/akruti-sarees')));
    await assertSucceeds(updateDoc(doc(manager, 'socialPosts/post-akruti-pending'), { status: 'scheduled' }));
    await assertSucceeds(setDoc(doc(manager, 'festivals/fest-new'), { brandId: 'nerdit', name: 'Launch', date: '2026-12-20' }));

    await assertFails(getDoc(doc(manager, 'brands/akruti-sarees/socialSecrets/instagram')));
    await assertFails(getDoc(doc(manager, 'brands/akruti-sarees/integrationSecrets/shopify')));
    await assertFails(setDoc(doc(manager, 'dailyLinkClicks/fake'), { brandId: 'nerdit', clicks: 999 }));
    await assertFails(getDoc(doc(manager, 'enquiryRateLimits/rl-1')));
  });

  it('enforces per-brand mixed roles (brand_manager on Akruti, poster on Shaurya)', async () => {
    const mixed = testEnv.authenticatedContext('u-mixed', { email_verified: true }).firestore();

    await assertFails(getDoc(doc(mixed, 'brands/nerdit')));

    await assertSucceeds(getDoc(doc(mixed, 'brands/akruti-sarees')));
    await assertSucceeds(setDoc(doc(mixed, 'socialPosts/new-akruti'), { brandId: 'akruti-sarees', status: 'pending' }));
    await assertSucceeds(updateDoc(doc(mixed, 'socialPosts/post-akruti-pending'), { status: 'scheduled' }));
    await assertFails(getDoc(doc(mixed, 'brands/akruti-sarees/socialSecrets/instagram')));
    await assertFails(updateDoc(doc(mixed, 'users/u-mixed'), { globalRole: 'admin' }));

    await assertSucceeds(getDoc(doc(mixed, 'brands/shaurya-creation')));
    await assertFails(setDoc(doc(mixed, 'socialPosts/new-shaurya'), { brandId: 'shaurya-creation', status: 'pending' }));
    await assertFails(updateDoc(doc(mixed, 'socialPosts/post-shaurya-pending'), { status: 'posted' }));
    await assertFails(
      updateDoc(doc(mixed, 'socialPosts/post-shaurya-manual'), { status: 'posted', title: 'Tampered' }),
    );
    await assertSucceeds(
      updateDoc(doc(mixed, 'socialPosts/post-shaurya-manual'), {
        status: 'posted',
        manualLiveUrl: 'https://instagram.com/reel/123',
        posterNote: 'Music added',
        postedBy: 'u-mixed',
        updatedAt: '2026-12-08T14:00:00Z',
      }),
    );
  });

  it('prevents cross-brand trackedLinks hijack, click tampering, and protects enquiries & festivals', async () => {
    const mixed = testEnv.authenticatedContext('u-mixed', { email_verified: true }).firestore();

    // Akruti brand_manager CANNOT take over NERDIT's tracked link or reset its clicks
    await assertFails(
      updateDoc(doc(mixed, 'trackedLinks/link-nerdit'), {
        brandId: 'akruti-sarees',
        destinationUrl: 'https://evil.example',
        clicks: 0,
      }),
    );
    await assertFails(updateDoc(doc(mixed, 'trackedLinks/link-akruti'), { clicks: 0 }));
    await assertFails(setDoc(doc(mixed, 'trackedLinks/bad-clicks'), { code: 'bad-clicks', brandId: 'akruti-sarees', clicks: 50 }));

    // Akruti brand_manager CAN create own link with clicks: 0 and update destinationUrl
    await assertSucceeds(
      setDoc(doc(mixed, 'trackedLinks/ak-new'), {
        code: 'ak-new',
        brandId: 'akruti-sarees',
        destinationUrl: 'https://akrutiwholesale.com',
        clicks: 0,
      }),
    );
    await assertSucceeds(updateDoc(doc(mixed, 'trackedLinks/link-akruti'), { destinationUrl: 'https://akrutiwholesale.com/bridal' }));

    // Enquiries & Festivals isolation
    await assertSucceeds(getDoc(doc(mixed, 'enquiries/enq-akruti')));
    await assertSucceeds(updateDoc(doc(mixed, 'enquiries/enq-akruti'), { status: 'contacted' }));
    await assertFails(getDoc(doc(mixed, 'enquiries/enq-nerdit')));

    // brand_manager CAN mutate festivals for assigned brand, but CANNOT touch unassigned brands; poster CANNOT mutate festivals
    await assertSucceeds(getDoc(doc(mixed, 'festivals/fest-akruti')));
    await assertSucceeds(getDoc(doc(mixed, 'festivals/fest-shaurya')));
    await assertSucceeds(setDoc(doc(mixed, 'festivals/fest-new'), { brandId: 'akruti-sarees', name: 'Test', date: '2026-12-20' }));
    await assertFails(setDoc(doc(mixed, 'festivals/fest-nerdit-new'), { brandId: 'nerdit', name: 'Test', date: '2026-12-20' }));

    const poster = testEnv.authenticatedContext('u-mixed', { email_verified: true }).firestore();
    await assertFails(setDoc(doc(poster, 'festivals/fest-shaurya-new'), { brandId: 'shaurya-creation', name: 'Test', date: '2026-12-20' }));
  });

  it('lets only Admins read the free-plan usage report, and nobody write it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'platformUsage/latest'), { worstLevel: 'ok', statuses: [] });
      await setDoc(doc(db, 'platformUsage/settings'), { recipients: [{ email: 'a@example.com', brandId: 'nerdit' }] });
      await setDoc(doc(db, 'platformUsage/latest/days/2026-12-15'), { worstLevel: 'ok' });
    });
    const admin = testEnv.authenticatedContext('u-admin', { email_verified: true }).firestore();
    const manager = testEnv.authenticatedContext('u-manager', { email_verified: true }).firestore();
    const mixed = testEnv.authenticatedContext('u-mixed', { email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(admin, 'platformUsage/latest')));
    await assertSucceeds(getDoc(doc(admin, 'platformUsage/latest/days/2026-12-15')));
    await assertFails(setDoc(doc(admin, 'platformUsage/settings'), { recipients: [] }));
    await assertFails(getDoc(doc(manager, 'platformUsage/latest')));
    await assertFails(getDoc(doc(manager, 'platformUsage/settings')));
    await assertFails(getDoc(doc(mixed, 'platformUsage/latest')));
  });

  it('lets only Admins read the activity log, and nobody add, change or delete entries from the app', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'auditLogs/e1'), { event: 'post.posted', result: 'ok', atMs: 1 });
      await setDoc(doc(db, 'auditState/devices-u-admin'), { devices: {} });
    });
    const admin = testEnv.authenticatedContext('u-admin', { email_verified: true }).firestore();
    const manager = testEnv.authenticatedContext('u-manager', { email_verified: true }).firestore();
    const mixed = testEnv.authenticatedContext('u-mixed', { email_verified: true }).firestore();
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(admin, 'auditLogs/e1')));
    await assertFails(updateDoc(doc(admin, 'auditLogs/e1'), { result: 'failed' }));
    await assertFails(deleteDoc(doc(admin, 'auditLogs/e1')));
    await assertFails(addDoc(collection(admin, 'auditLogs'), { event: 'fake' }));
    await assertFails(getDoc(doc(manager, 'auditLogs/e1')));
    await assertFails(getDoc(doc(mixed, 'auditLogs/e1')));
    await assertFails(getDoc(doc(anon, 'auditLogs/e1')));
    await assertFails(addDoc(collection(anon, 'auditLogs'), { event: 'fake' }));
    await assertFails(getDoc(doc(admin, 'auditState/devices-u-admin')));
    await assertFails(setDoc(doc(admin, 'auditState/x'), { a: 1 }));
  });
});
