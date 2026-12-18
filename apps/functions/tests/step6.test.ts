import { describe, expect, it, vi } from 'vitest';
import { SEED_ARTICLES, SEED_BRANDS, SEED_POSTS, type BrandProfile } from '@brand-studio/shared';
import { offeredSecretsMap } from '../src/articleAccounts';
import { HASHNODE_PRO_REQUIRED_MESSAGE, isHashnodeProRequiredError, syndicateArticleToTarget } from '../src/articleSyndication';
import { siteFailureStatus } from '../src/articleLive';
import { isPinterestAccessInactiveError, publishToPinterest } from '../src/livePublisher';
import { callNvidiaWithFallback } from '../src/llmProviders';
import { buildDailyScheduledPost } from '../src/googleWorkspace';

const T = '2026-12-12T10:00:00.000Z';
const brand = (id: string) => ({ ...(SEED_BRANDS.find((b) => b.id === 'futurevision') as BrandProfile), id });

describe('fix 26: article sites per brand', () => {
  it('a non-tech brand never posts to Dev.to, Hashnode or Gist, and no brand posts to Telegraph or Medium', () => {
    const map = {
      hashnode: { target: 'hashnode' as const, enabled: true, apiKey: 'k', updatedAt: T },
      telegraph: { target: 'telegraph' as const, enabled: true, accessToken: 'k', updatedAt: T },
      blogger: { target: 'blogger' as const, enabled: true, refreshToken: 'k', updatedAt: T },
    };
    expect(Object.keys(offeredSecretsMap(brand('akruti-sarees'), map))).toEqual(['blogger']);
    expect(Object.keys(offeredSecretsMap(brand('nerdit'), map)).sort()).toEqual(['blogger', 'hashnode']);
  });
});

describe('fix 27: the NVIDIA fallback stays inside the time budget', () => {
  it('tries at most 2 models', async () => {
    const f = vi.fn(async () => new Response('{"error":{"message":"busy"}}', { status: 503 }));
    const out = await callNvidiaWithFallback('key', [{ role: 'user', content: 'hi' }], { fetch: f as never });
    expect(out.ok).toBe(false);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('makes no call when less than 2 minutes of budget remain', async () => {
    const f = vi.fn();
    const out = await callNvidiaWithFallback('key', [{ role: 'user', content: 'hi' }], {
      fetch: f as never,
      deadlineMs: Date.now() + 60_000,
    });
    expect(out).toMatchObject({ ok: false, error: expect.stringMatching(/budget/i) });
    expect(f).not.toHaveBeenCalled();
  });

  it('the daily post is a brief waiting for the PC: no cloud AI call, no cloud captions (fix 53)', async () => {
    const f = vi.fn(async (url: string) => {
      if (/nvidia|googleapis\.com\/v1beta/.test(String(url))) throw new Error('AI must not be called');
      return new Response('<rss></rss>', { status: 200 });
    });
    const nerdit = SEED_BRANDS.find((b) => b.id === 'nerdit') as BrandProfile;
    const out = await buildDailyScheduledPost(nerdit, SEED_POSTS.filter((p) => p.brandId === 'nerdit'), {
      nowIso: '2026-12-10T03:00:00Z',
      nvidiaApiKey: 'k',
      geminiApiKey: 'g',
      fetch: f as never,
    });
    expect(out.designRequest).toMatchObject({ status: 'waiting_for_pc', source: 'daily_post' });
    expect(out.designRequest?.captions).toBeUndefined();
    expect(out.post).toBeUndefined();
  });
});

describe('fix 45: Hashnode answering with a web page', () => {
  it('shows "Hashnode refused the request (HTTP 403)", never the raw page', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = vi.fn(async () => new Response('<!DOCTYPE html><html>Just a moment...</html>', { status: 403, headers: { 'content-type': 'text/html' } }));
    const art = { ...SEED_ARTICLES[0], canonicalUrl: 'https://nerdit.in/blog/x' };
    const r = await syndicateArticleToTarget(brand('nerdit'), art, 'hashnode', { target: 'hashnode', enabled: true, apiKey: 'tok-123456', publicationId: 'p', updatedAt: T }, { fetchImpl: f as never }).catch((e: Error) => ({ ok: false, message: e.message }));
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Hashnode refused the request \(HTTP 403\)/);
    expect(r.message).not.toMatch(/DOCTYPE/);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('owner 2026-12-19: API refusals that no retry fixes', () => {
  it('Hashnode redirecting to its upgrade page says Pro is needed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = vi.fn(async () => {
      const res = new Response('<!DOCTYPE html><html>Hashnode Pro</html>', { status: 200, headers: { 'content-type': 'text/html' } });
      Object.defineProperty(res, 'redirected', { value: true });
      Object.defineProperty(res, 'url', { value: 'https://hashnode.com/pro' });
      return res;
    });
    const art = { ...SEED_ARTICLES[0], canonicalUrl: 'https://nerdit.in/blog/x' };
    const r = await syndicateArticleToTarget(brand('nerdit'), art, 'hashnode', { target: 'hashnode', enabled: true, apiKey: 'tok-123456', publicationId: 'p', updatedAt: T }, { fetchImpl: f as never }).catch((e: Error) => ({ ok: false, message: e.message }));
    expect(r.ok).toBe(false);
    expect(r.message).toBe(HASHNODE_PRO_REQUIRED_MESSAGE);
    expect(isHashnodeProRequiredError(r.message)).toBe(true);
    warn.mockRestore();
  });

  it('a Hashnode web page without a redirect keeps the old message', () => {
    expect(isHashnodeProRequiredError('Hashnode refused the request (HTTP 403). Try again later, or post it from the PC.')).toBe(false);
  });

  it('Pinterest "consumer type is not supported" names the real cause, not a new token', async () => {
    const f = vi.fn(async () =>
      new Response(JSON.stringify({ code: 3, message: 'Your application consumer type is not supported, please contact support.' }), { status: 401 }),
    );
    const post = { ...SEED_POSTS[0], format: 'feed' as const, mediaUrls: ['https://example.com/a.png'], results: {} };
    const err = await publishToPinterest(brand('futurevision'), post, { accessToken: 'tok-abcdef', boardId: 'b1', mode: 'standard' } as never, { fetch: f as never }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('Pinterest has not switched on API access');
    expect((err as Error).message).not.toMatch(/regenerate/i);
    expect(isPinterestAccessInactiveError((err as Error).message)).toBe(true);
  });

  it('those two refusals send the copy to the PC; other errors stay Failed', () => {
    expect(siteFailureStatus('pinterest', 'Pinterest 401: Your application consumer type is not supported, please contact support.')).toBe('pending_local_chrome');
    expect(siteFailureStatus('hashnode', HASHNODE_PRO_REQUIRED_MESSAGE)).toBe('pending_local_chrome');
    expect(siteFailureStatus('pinterest', 'Pinterest 500: server error')).toBe('failed');
    expect(siteFailureStatus('tumblr', 'Tumblr OAuth refresh 400: Invalid refresh token')).toBe('failed');
  });
});
