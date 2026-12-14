import { describe, expect, it } from 'vitest';
import { accountSourceFor, effectiveSecretsMap, sharedAccountPatch } from '../src/articleAccounts';
import type { BrandSyndicationSecretsMap } from '../src/articleSyndication';

const T = '2026-12-12T10:00:00.000Z';
const shared: BrandSyndicationSecretsMap = {
  hashnode: { target: 'hashnode', enabled: true, apiKey: 'shared-hashnode-key', publicationId: 'pub-shared', accountLabel: 'nerditin', updatedAt: T },
  blogger: { target: 'blogger', enabled: true, refreshToken: 'shared-refresh', clientId: 'cid', clientSecret: 'csec', blogId: '42', updatedAt: T },
};

describe('fix 52: one shared account per article site, or the brand\'s own', () => {
  it('a brand without its own key posts with the shared account', () => {
    const brandMap: BrandSyndicationSecretsMap = {
      hashnode: { target: 'hashnode', enabled: true, autoPostOnPublish: true, updatedAt: T },
    };
    const { map, sources } = effectiveSecretsMap(brandMap, shared);
    expect(sources.hashnode).toBe('shared');
    expect(map.hashnode?.apiKey).toBe('shared-hashnode-key');
    expect(map.hashnode?.publicationId).toBe('pub-shared');
    expect(map.hashnode?.enabled).toBe(true);
    expect(map.hashnode?.autoPostOnPublish).toBe(true);
  });

  it('a brand with its own key uses that key', () => {
    const brandMap: BrandSyndicationSecretsMap = {
      hashnode: { target: 'hashnode', enabled: true, useOwnAccount: true, apiKey: 'akruti-own-key', publicationId: 'pub-akruti', updatedAt: T },
    };
    const { map, sources } = effectiveSecretsMap(brandMap, shared);
    expect(sources.hashnode).toBe('own');
    expect(map.hashnode?.apiKey).toBe('akruti-own-key');
    expect(map.hashnode?.publicationId).toBe('pub-akruti');
  });

  it('keys saved before this fix (no choice made yet) stay the brand\'s own', () => {
    const legacy = { target: 'blogger' as const, enabled: true, refreshToken: 'old-own-refresh', updatedAt: T };
    expect(accountSourceFor(legacy)).toBe('own');
    expect(accountSourceFor({ ...legacy, useOwnAccount: false })).toBe('shared');
    expect(accountSourceFor(undefined)).toBe('shared');
  });

  it('the shared account is used only on sites the brand has turned on', () => {
    const { map } = effectiveSecretsMap({ blogger: { target: 'blogger', enabled: false, updatedAt: T } }, shared);
    expect(map.blogger?.enabled).toBe(false);
    expect(effectiveSecretsMap({}, shared).map.hashnode).toBeUndefined();
  });

  it('a refreshed token goes back to the account it came from', () => {
    expect(sharedAccountPatch({ accessToken: 'new', enabled: true, autoPostOnPublish: false, updatedAt: T })).toEqual({
      accessToken: 'new',
      updatedAt: T,
    });
  });
});
