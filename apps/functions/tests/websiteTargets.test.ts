import { describe, expect, it } from 'vitest';
import { checkWebsiteOwner, websiteTargetKey, type WebsiteTargetStore } from '../src/websiteTargets';

const NERDIT_URL = 'https://asia-south1-nerdit-prod.cloudfunctions.net/articleAction';

function fakeStore(owners: Record<string, string>, usedBy: Record<string, string[]> = {}) {
  const claims: Array<[string, string]> = [];
  const store: WebsiteTargetStore = {
    owner: async (key) => owners[key] ?? null,
    othersUsing: async (key, brandId) => (usedBy[key] ?? []).filter((b) => b !== brandId),
    claim: async (key, brandId) => {
      if (owners[key] && owners[key] !== brandId) return false;
      owners[key] = brandId;
      claims.push([key, brandId]);
      return true;
    },
  };
  return { store, claims, owners };
}

describe('fix 52: each brand publishes only to its own website', () => {
  it('one website target has one key, whatever the spelling', () => {
    expect(websiteTargetKey({ type: 'nerdit_firestore', endpointUrl: `${NERDIT_URL}/` })).toBe(
      websiteTargetKey({ type: 'nerdit_firestore', endpointUrl: NERDIT_URL.replace('https://asia', 'https://ASIA') }),
    );
    expect(websiteTargetKey({ type: 'github_pages', repo: 'FVC/site', postsDir: '/_posts/' })).toBe('github:fvc/site/_posts');
    expect(websiteTargetKey({ type: 'github_pages', repo: 'fvc/site', postsDir: 'blog' })).not.toBe('github:fvc/site/_posts');
  });

  it('publishing a Future Vision article to the NERDIT connection is refused', async () => {
    const key = websiteTargetKey({ type: 'nerdit_firestore', endpointUrl: NERDIT_URL });
    const { store, claims } = fakeStore({ [key]: 'nerdit' });
    await expect(checkWebsiteOwner(store, 'futurevision', key)).resolves.toEqual({ ok: false, ownerBrandIds: ['nerdit'] });
    expect(claims).toEqual([]);
    await expect(checkWebsiteOwner(store, 'nerdit', key)).resolves.toEqual({ ok: true });
  });

  it('a second brand cannot save the same website target', async () => {
    const key = websiteTargetKey({ type: 'github_pages', repo: 'fvc/site', postsDir: '_posts' });
    const { store } = fakeStore({ [key]: 'futurevision' });
    await expect(checkWebsiteOwner(store, 'akruti', key)).resolves.toEqual({ ok: false, ownerBrandIds: ['futurevision'] });
  });

  it('a connection two brands saved before this fix is refused for both until one disconnects', async () => {
    const key = websiteTargetKey({ type: 'nerdit_firestore', endpointUrl: NERDIT_URL });
    const { store, claims } = fakeStore({}, { [key]: ['nerdit', 'futurevision'] });
    await expect(checkWebsiteOwner(store, 'futurevision', key)).resolves.toEqual({ ok: false, ownerBrandIds: ['nerdit'] });
    await expect(checkWebsiteOwner(store, 'nerdit', key)).resolves.toEqual({ ok: false, ownerBrandIds: ['futurevision'] });
    expect(claims).toEqual([]);
  });

  it('a free website target is claimed by the first brand that uses it', async () => {
    const key = websiteTargetKey({ type: 'custom_webhook', endpointUrl: 'https://akruti.example/hook' });
    const { store, claims } = fakeStore({});
    await expect(checkWebsiteOwner(store, 'akruti', key)).resolves.toEqual({ ok: true });
    expect(claims).toEqual([[key, 'akruti']]);
  });
});
