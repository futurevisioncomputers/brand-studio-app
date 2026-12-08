import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let testEnv: RulesTestEnvironment;

describe('Firestore security rules (per-brand RBAC)', () => {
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
    });
  });

  it('denies ALL brand reads/writes for a poster with empty brandRoles', async () => {
    const emptyPoster = testEnv.authenticatedContext('u-empty-poster').firestore();
    await assertFails(getDoc(doc(emptyPoster, 'brands/akruti-sarees')));
    await assertFails(getDoc(doc(emptyPoster, 'brands/nerdit')));
    await assertFails(getDoc(doc(emptyPoster, 'socialPosts/post-shaurya-manual')));
  });

  it('allows global manager to read all brands and approve posts, but blocks socialSecrets', async () => {
    const manager = testEnv.authenticatedContext('u-manager').firestore();
    await assertSucceeds(getDoc(doc(manager, 'brands/nerdit')));
    await assertSucceeds(getDoc(doc(manager, 'brands/akruti-sarees')));
    await assertSucceeds(updateDoc(doc(manager, 'socialPosts/post-akruti-pending'), { status: 'scheduled' }));
    await assertFails(getDoc(doc(manager, 'brands/akruti-sarees/socialSecrets/instagram')));
  });

  it('enforces per-brand mixed roles (brand_manager on Akruti, poster on Shaurya)', async () => {
    const mixed = testEnv.authenticatedContext('u-mixed').firestore();

    // Unassigned brand blocked
    await assertFails(getDoc(doc(mixed, 'brands/nerdit')));

    // On Akruti Sarees (brand_manager): can propose pending, CANNOT approve/schedule
    await assertSucceeds(getDoc(doc(mixed, 'brands/akruti-sarees')));
    await assertSucceeds(setDoc(doc(mixed, 'socialPosts/new-akruti'), { brandId: 'akruti-sarees', status: 'pending' }));
    await assertFails(setDoc(doc(mixed, 'socialPosts/bad-akruti'), { brandId: 'akruti-sarees', status: 'scheduled' }));
    await assertFails(updateDoc(doc(mixed, 'socialPosts/post-akruti-pending'), { status: 'scheduled' }));

    // On Shaurya Creation (poster): CANNOT propose or approve, CAN mark manual_queue -> posted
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
});
