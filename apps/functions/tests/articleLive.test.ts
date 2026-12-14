import { describe, expect, it, vi } from 'vitest';
import {
  LIVE_CHECK_EVERY_MS,
  canonicalPathOf,
  checkArticleLive,
  claimMetaSite,
  crossPostOnce,
  nerditCopyClient,
  pickLiveChecks,
  picturesRefusal,
  syndicateAllowed,
  updatableTargets,
  crossPostSite,
  apiPostTargets,
} from '../src/articleLive';

// Fixes 43, 44, 47 (path-A fix list, owner 2026-12-12): publishing ends in `waiting_live`; only a live check sets
// `published_site`; nothing uses the URL before that; each article goes to each site once.
const NOW = '2026-12-12T09:00:00.000Z';
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const URL_ = 'https://nerdit.in/blog/learn-sql';

const page = (canonical: string) =>
  `<!doctype html><html><head><title>x</title><link rel="canonical" href="${canonical}"></head><body>hi</body></html>`;
const resp = (status: number, body = '', headers: Record<string, string> = {}) =>
  new Response(body, { status, headers });

describe('canonicalPathOf', () => {
  it('reads the canonical link, else og:url, as a path', () => {
    expect(canonicalPathOf(page('https://nerdit.in/blog/learn-sql/'))).toBe('/blog/learn-sql');
    expect(canonicalPathOf('<meta property="og:url" content="https://nerdit.in/blog/a">')).toBe('/blog/a');
    expect(canonicalPathOf('<p>none</p>')).toBeNull();
  });
});

describe('checkArticleLive', () => {
  it('a NERDIT draft (404) stays waiting', async () => {
    const f = vi.fn(async () => resp(404, 'not found'));
    expect(await checkArticleLive(URL_, f)).toMatchObject({ live: false });
  });
  it('200 with a matching canonical is live', async () => {
    const f = vi.fn(async () => resp(200, page(URL_)));
    expect(await checkArticleLive(URL_, f)).toEqual({ live: true, reason: 'HTTP 200, canonical matches.' });
  });
  it('200 with the blog index canonical (/blog) stays waiting', async () => {
    const f = vi.fn(async () => resp(200, page('https://nerdit.in/blog')));
    expect(await checkArticleLive(URL_, f)).toMatchObject({ live: false });
  });
  it('follows at most 3 redirects, then gives up', async () => {
    const hop = vi.fn(async () => resp(301, '', { location: 'https://nerdit.in/blog/learn-sql' }));
    expect(await checkArticleLive(URL_, hop)).toMatchObject({ live: false });
    expect(hop).toHaveBeenCalledTimes(4);
    const once = vi.fn()
      .mockResolvedValueOnce(resp(301, '', { location: '/blog/learn-sql/' }))
      .mockResolvedValueOnce(resp(200, page(URL_)));
    expect(await checkArticleLive(URL_, once)).toMatchObject({ live: true });
    expect(once.mock.calls[1][0]).toBe('https://nerdit.in/blog/learn-sql/');
    expect(once.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });
  it('a network error stays waiting with the reason', async () => {
    const f = vi.fn(async () => { throw new Error('ECONNRESET'); });
    expect(await checkArticleLive(URL_, f)).toEqual({ live: false, reason: 'ECONNRESET' });
  });
});

describe('pickLiveChecks', () => {
  const w = (id: string, checked?: string) => ({ id, status: 'waiting_live' as const, canonicalUrl: URL_, liveCheckedAt: checked });
  it('checks each waiting article at most once an hour, at most 10 per run', () => {
    const many = Array.from({ length: 12 }, (_, i) => w(`a${i}`));
    expect(pickLiveChecks(many, NOW)).toHaveLength(10);
    expect(pickLiveChecks([w('recent', ago(LIVE_CHECK_EVERY_MS - 1000)), w('old', ago(LIVE_CHECK_EVERY_MS + 1000))], NOW)
      .map((a) => a.id)).toEqual(['old']);
  });
  it('skips anything that is not waiting_live or has no URL', () => {
    expect(pickLiveChecks([{ id: 'p', status: 'published_site' as const, canonicalUrl: URL_ },
      { id: 'n', status: 'waiting_live' as const }], NOW)).toEqual([]);
  });
});

describe('syndicateAllowed', () => {
  it('only a live article may be cross-posted', () => {
    expect(syndicateAllowed('waiting_live')).toBe(false);
    expect(syndicateAllowed('approved')).toBe(false);
    expect(syndicateAllowed('published_site')).toBe(true);
    expect(syndicateAllowed('syndicated')).toBe(true);
  });
});

describe('picturesRefusal (fix 53)', () => {
  const visuals = [
    { gif: 'https://x/1.gif', png: 'https://x/1.png', style: 'journey' as const, caption: 'a' },
    { gif: 'https://x/2.gif', png: 'https://x/2.png', style: 'chart' as const, caption: 'b' },
  ];
  const ready = {
    markdown: '# T\n\n![a](https://x/1.gif)\n\n![b](https://x/2.gif)',
    motionVisuals: visuals,
    coverImageUrl: 'https://x/cover.png',
  };
  it('publishing, the scheduler and new copies are refused without the cover and 2 animated pictures', () => {
    expect(picturesRefusal(ready)).toBeNull();
    expect(picturesRefusal({ ...ready, coverImageUrl: undefined })).toBe('Add the cover and at least 2 pictures first');
    expect(picturesRefusal({ ...ready, markdown: '# T\n\n![a](https://x/1.gif)' })).toBe('Add the cover and at least 2 pictures first');
  });
});

describe('claimMetaSite (brands other than NerdIT)', () => {
  it('claims an empty or failed site', () => {
    expect(claimMetaSite(undefined, NOW)).toEqual({ claim: { status: 'posting', claimedAt: NOW, updatedAt: NOW } });
    expect(claimMetaSite({ status: 'failed', error: 'x' }, NOW)).toMatchObject({ claim: { status: 'posting' } });
  });
  it('skips a posted site, or one claimed in the last 15 minutes', () => {
    expect(claimMetaSite({ status: 'posted', url: 'https://a' }, NOW)).toEqual({ skip: 'posted', url: 'https://a' });
    expect(claimMetaSite({ status: 'posting', claimedAt: ago(60_000) }, NOW)).toEqual({ skip: 'posting' });
    expect(claimMetaSite({ status: 'posting', claimedAt: ago(16 * 60_000) }, NOW)).toMatchObject({ claim: { status: 'posting' } });
  });
  it('Update all copies (force) claims a posted site to edit it in place, keeping its link', () => {
    expect(claimMetaSite({ status: 'posted', url: 'https://a', externalId: '9' }, NOW, { force: true }))
      .toEqual({ claim: { status: 'posting', url: 'https://a', externalId: '9', claimedAt: NOW, updatedAt: NOW } });
  });
});

describe('crossPostOnce', () => {
  /** An atomic in-memory claim store: what a Firestore transaction or NERDIT's claim-copy gives. */
  function store() {
    const sites = new Map<string, { posting?: boolean; url?: string }>();
    return {
      sites,
      claim: async (t: string) => {
        const s = sites.get(t);
        if (s?.url) return { ok: false as const, reason: 'posted' as const, url: s.url };
        if (s?.posting) return { ok: false as const, reason: 'posting' as const };
        sites.set(t, { posting: true });
        return { ok: true as const };
      },
      record: async (t: string, url: string) => { sites.set(t, { url }); },
      release: async (t: string) => { sites.delete(t); },
    };
  }
  it('two parallel runs make one post per site', async () => {
    const s = store();
    const post = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return { target: 'wordpress' as const, ok: true, url: 'https://wp/p' };
    });
    const run = () => crossPostOnce('wordpress', {
      claim: () => s.claim('wordpress'), post, record: (r) => s.record('wordpress', r.url!), release: () => s.release('wordpress'),
    });
    const [a, b] = await Promise.all([run(), run()]);
    expect(post).toHaveBeenCalledTimes(1);
    expect([a, b].filter((r) => r.skipped)).toHaveLength(1);
    expect(s.sites.get('wordpress')).toEqual({ url: 'https://wp/p' });
  });
  it('a failed post releases the claim so a later run may try again', async () => {
    const s = store();
    const out = await crossPostOnce('blogger', {
      claim: () => s.claim('blogger'),
      post: async () => { throw new Error('Blogger 500'); },
      record: async () => undefined,
      release: () => s.release('blogger'),
    });
    expect(out).toMatchObject({ target: 'blogger', ok: false, message: 'Blogger 500' });
    expect(s.sites.has('blogger')).toBe(false);
  });
  it('a site already posted elsewhere is skipped with its link', async () => {
    const s = store();
    s.sites.set('devto', { url: 'https://dev.to/x' });
    const post = vi.fn();
    const out = await crossPostOnce('devto', { claim: () => s.claim('devto'), post, record: vi.fn(), release: vi.fn() });
    expect(post).not.toHaveBeenCalled();
    expect(out).toMatchObject({ ok: true, skipped: true, url: 'https://dev.to/x' });
  });
});

describe('nerditCopyClient (NerdIT articles: NERDIT keeps the one list)', () => {
  it('claims and records through NERDIT with the same writer key, never Firestore', async () => {
    const f = vi.fn(async (_u: string, _i: RequestInit) => resp(200, JSON.stringify({ ok: true })));
    const c = nerditCopyClient('https://nerdit.example/articleAction', 'key-123456789012', f);
    expect(await c.claim('learn-sql', 'wordpress')).toEqual({ ok: true });
    await c.record('learn-sql', 'wordpress', 'https://wp/p', '42');
    const [, claimInit] = f.mock.calls[0];
    expect((claimInit.headers as Record<string, string>)['X-Nerdit-Writer-Key']).toBe('key-123456789012');
    expect(JSON.parse(String(claimInit.body))).toEqual({ action: 'claim-copy', slug: 'learn-sql', site: 'wordpress' });
    expect(JSON.parse(String(f.mock.calls[1][1].body))).toEqual(
      { action: 'record-copy', slug: 'learn-sql', site: 'wordpress', url: 'https://wp/p', id: '42' });
  });
  it('a taken site comes back as posted (with its link) or posting', async () => {
    const posted = nerditCopyClient('https://n/a', 'key-123456789012',
      async () => resp(200, JSON.stringify({ ok: false, taken: true, url: 'https://dev.to/x' })));
    expect(await posted.claim('s', 'devto')).toEqual({ ok: false, reason: 'posted', url: 'https://dev.to/x' });
    const posting = nerditCopyClient('https://n/a', 'key-123456789012', async () => resp(200, JSON.stringify({ ok: false, taken: true })));
    expect(await posting.claim('s', 'devto')).toEqual({ ok: false, reason: 'posting' });
  });
  it('a refused claim (403, not live yet) throws, so nothing is posted', async () => {
    const c = nerditCopyClient('https://n/a', 'key-123456789012', async () => resp(403, JSON.stringify({ error: 'That article is not live yet.' })));
    await expect(c.claim('s', 'devto')).rejects.toThrow(/not live yet/);
  });
});

describe('updatableTargets (Update all copies)', () => {
  it('lists posted sites whose copy can be edited in place; LinkedIn and Pinterest cannot', () => {
    expect(updatableTargets({
      devto: { status: 'posted', url: 'https://dev.to/x', externalId: '1' },
      wordpress: { status: 'posted', url: 'https://wp/p', externalId: '2' },
      linkedin: { status: 'posted', url: 'https://li/p' },
      blogger: { status: 'failed' },
      gist: { status: 'posted', url: 'https://gist/x' },
    })).toEqual(['devto', 'wordpress']);
  });
});

describe('crossPostSite (one site, both lists)', () => {
  type R = { target: 'devto'; ok: boolean; url?: string; externalId?: string; message: string };
  function harness(o: {
    nerditClaim?: () => Promise<{ ok: true } | { ok: false; reason: 'posted' | 'posting'; url?: string }>;
    nerditRecord?: (url: string) => Promise<void>;
    noNerdit?: boolean;
    post?: () => Promise<R>;
    localClaim?: { ok: true } | { ok: false; reason: 'posted' | 'posting'; url?: string };
  } = {}) {
    const calls: string[] = [];
    const nerdit = o.noNerdit
      ? null
      : {
          claim: async () => {
            calls.push('nerdit.claim');
            return o.nerditClaim ? o.nerditClaim() : { ok: true as const };
          },
          record: async (_slug: string, _site: string, url: string) => {
            calls.push(`nerdit.record:${url}`);
            if (o.nerditRecord) await o.nerditRecord(url);
          },
        };
    const local = {
      claim: async (edit: boolean) => {
        calls.push(`local.claim:${edit}`);
        return o.localClaim ?? { ok: true as const };
      },
      restore: async () => void calls.push('local.restore'),
      posted: async (r: R) => void calls.push(`local.posted:${r.url}`),
      failed: async (msg: string, keepPosted: boolean) => void calls.push(`local.failed:${keepPosted}:${msg}`),
      note: async (msg: string) => void calls.push(`local.note:${msg}`),
    };
    const post = async () => {
      calls.push('post');
      return o.post ? o.post() : { target: 'devto' as const, ok: true, url: 'https://dev.to/new', externalId: '9', message: 'ok' };
    };
    return { calls, nerdit, local, post };
  }
  const base = { target: 'devto' as const, slug: 'my-article', edit: false };

  it('claims on the article, then on NERDIT, posts once and records in both lists', async () => {
    const h = harness();
    const r = await crossPostSite({ ...base, nerdit: h.nerdit, local: h.local, post: h.post });
    expect(r.ok).toBe(true);
    expect(h.calls).toEqual(['local.claim:false', 'nerdit.claim', 'post', 'local.posted:https://dev.to/new', 'nerdit.record:https://dev.to/new']);
  });

  it('NERDIT already has the copy: gives back the article claim and posts nothing', async () => {
    const h = harness({ nerditClaim: async () => ({ ok: false, reason: 'posted', url: 'https://dev.to/theirs' }) });
    const r = await crossPostSite({ ...base, nerdit: h.nerdit, local: h.local, post: h.post });
    expect(r).toMatchObject({ ok: true, skipped: true, url: 'https://dev.to/theirs' });
    expect(h.calls).toEqual(['local.claim:false', 'nerdit.claim', 'local.restore']);
  });

  it('the article claim is taken: NERDIT is not asked', async () => {
    const h = harness({ localClaim: { ok: false, reason: 'posting' } });
    const r = await crossPostSite({ ...base, nerdit: h.nerdit, local: h.local, post: h.post });
    expect(r).toMatchObject({ ok: true, skipped: true });
    expect(h.calls).toEqual(['local.claim:false']);
  });

  it('an old link with no list entry counts as posted (no claim, no post)', async () => {
    const h = harness();
    const r = await crossPostSite({ ...base, legacyUrl: 'https://dev.to/old', nerdit: h.nerdit, local: h.local, post: h.post });
    expect(r).toMatchObject({ ok: true, skipped: true, url: 'https://dev.to/old' });
    expect(h.calls).toEqual([]);
  });

  it('edit in place: no NERDIT claim, and no NERDIT record when the link did not change', async () => {
    const h = harness({ post: async () => ({ target: 'devto', ok: true, url: 'https://dev.to/same', externalId: '9', message: 'Updated' }) });
    await crossPostSite({ ...base, edit: true, prevUrl: 'https://dev.to/same', legacyUrl: 'https://dev.to/same', nerdit: h.nerdit, local: h.local, post: h.post });
    expect(h.calls).toEqual(['local.claim:true', 'post', 'local.posted:https://dev.to/same']);
  });

  it('NERDIT record fails twice: the copy stays posted and the row says the list was not updated', async () => {
    const h = harness({ nerditRecord: async () => { throw new Error('NERDIT record-copy 500: down'); } });
    const r = await crossPostSite({ ...base, nerdit: h.nerdit, local: h.local, post: h.post });
    expect(r.ok).toBe(true);
    expect(h.calls.filter((c) => c.startsWith('nerdit.record'))).toHaveLength(2);
    expect(h.calls).not.toContain('local.restore');
    expect(h.calls.at(-1)).toMatch(/^local\.note:Posted, but NERDIT's copy list was not updated/);
  });

  it('post fails: gives back both claims and marks the site failed', async () => {
    const h = harness({ post: async () => ({ target: 'devto', ok: false, message: 'Dev.to 422' }) });
    const r = await crossPostSite({ ...base, nerdit: h.nerdit, local: h.local, post: h.post });
    expect(r.ok).toBe(false);
    expect(h.calls).toEqual(['local.claim:false', 'nerdit.claim', 'post', 'local.restore', 'nerdit.record:', 'local.failed:false:Dev.to 422']);
  });

  it('a failed edit keeps the row posted (the old copy is still online)', async () => {
    const h = harness({ post: async () => { throw new Error('Dev.to 500'); } });
    await crossPostSite({ ...base, edit: true, prevUrl: 'https://dev.to/x', nerdit: h.nerdit, local: h.local, post: h.post });
    expect(h.calls).toEqual(['local.claim:true', 'post', 'local.restore', 'local.failed:true:Dev.to 500']);
  });

  it('NERDIT claim throws: the article claim is given back and the site marked failed', async () => {
    const h = harness({ nerditClaim: async () => { throw new Error('NERDIT claim-copy 409: Publish the article first'); } });
    const r = await crossPostSite({ ...base, nerdit: h.nerdit, local: h.local, post: h.post });
    expect(r).toMatchObject({ ok: false, message: 'NERDIT claim-copy 409: Publish the article first' });
    expect(h.calls).toEqual(['local.claim:false', 'nerdit.claim', 'local.restore', 'local.failed:false:NERDIT claim-copy 409: Publish the article first']);
  });

  it('Telegraph is skipped for NerdIT articles; other brands may use it', async () => {
    const h = harness();
    const r = await crossPostSite({ ...base, target: 'telegraph' as never, nerdit: h.nerdit, local: h.local, post: h.post });
    expect(r).toMatchObject({ ok: true, skipped: true });
    expect(h.calls).toEqual([]);
    const h2 = harness({ noNerdit: true });
    await crossPostSite({ ...base, target: 'telegraph' as never, nerdit: h2.nerdit, local: h2.local, post: h2.post });
    expect(h2.calls[0]).toBe('local.claim:false');
  });
});

describe('Medium has no API key: never tried by API, never "Failed" (owner 2026-12-14)', () => {
  const at = '2026-12-14T00:00:00.000Z';
  it('Cross-post all and auto-post skip Medium without a key; other sites and Medium with a legacy key stay', () => {
    const map = {
      medium: { target: 'medium' as const, enabled: true, autoPostOnPublish: true, updatedAt: at },
      devto: { target: 'devto' as const, enabled: true, autoPostOnPublish: true, apiKey: 'k', updatedAt: at },
      tumblr: { target: 'tumblr' as const, enabled: false, updatedAt: at },
    };
    expect(apiPostTargets(map)).toEqual(['devto']);
    expect(apiPostTargets({ ...map, medium: { ...map.medium, accessToken: 'legacy' } })).toEqual(['medium', 'devto']);
    expect(apiPostTargets({ ...map, devto: { ...map.devto, autoPostOnPublish: false } }, { onPublish: true })).toEqual([]);
  });
});
