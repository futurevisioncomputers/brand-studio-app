import { describe, expect, it, vi } from 'vitest';
import type { HistoryPost } from '@brand-studio/shared';
import {
  fetchFbHistoryPage,
  fetchIgHistoryPage,
  runPostHistoryStep,
  type HistoryCursorState,
} from '../src/postHistory';

const NOW = '2026-12-14T12:00:00.000Z';
const igSecret = { accessToken: 'EAAtoken', accountId: '1784', updatedAt: NOW };
const fbSecret = { accessToken: 'EAApage', accountId: '1170', updatedAt: NOW };

function json(body: unknown, ok = true, status = 200) {
  return { ok, status, statusText: ok ? 'OK' : 'ERR', text: async () => JSON.stringify(body) } as unknown as Response;
}

/** Routes a fake Graph API by URL substring. */
function graph(routes: [string, unknown | (() => Response)][]) {
  return vi.fn(async (url: string) => {
    for (const [needle, reply] of routes) {
      if (String(url).includes(needle)) return typeof reply === 'function' ? (reply as () => Response)() : json(reply);
    }
    return json({ error: { message: `no route for ${url}` } }, false, 404);
  });
}

describe('fetchIgHistoryPage', () => {
  it('maps a page of media with insights and returns the next cursor', async () => {
    const f = graph([
      ['/m1/insights', { data: [{ name: 'reach', values: [{ value: 120 }] }, { name: 'saved', values: [{ value: 4 }] }, { name: 'shares', values: [{ value: 2 }] }, { name: 'ig_reels_avg_watch_time', values: [{ value: 6500 }] }] }],
      ['/m2/insights', { data: [{ name: 'reach', values: [{ value: 40 }] }] }],
      ['/1784/media', {
        data: [
          { id: 'm1', caption: 'Excel trick\nmore', media_type: 'VIDEO', media_product_type: 'REELS', timestamp: '2026-12-01T10:00:00+0000', like_count: 9, comments_count: 3, permalink: 'https://instagram.com/p/m1' },
          { id: 'm2', caption: 'x'.repeat(900), media_type: 'CAROUSEL_ALBUM', media_product_type: 'FEED', timestamp: '2026-11-01T10:00:00+0000', like_count: 1, comments_count: 0, permalink: 'https://instagram.com/p/m2' },
        ],
        paging: { cursors: { after: 'CUR2' }, next: 'https://graph/next' },
      }],
    ]);
    const page = await fetchIgHistoryPage('futurevision', igSecret, undefined, { fetch: f as never, nowIso: NOW });
    expect(page.next).toBe('CUR2');
    expect(page.items).toHaveLength(2);
    const [a, b] = page.items;
    expect(a).toMatchObject({ id: 'futurevision_instagram_m1', platform: 'instagram', type: 'reel', likes: 9, comments: 3, reach: 120, saves: 4, shares: 2, avgWatchSec: 6.5 });
    expect(b.type).toBe('carousel');
    expect(b.captionHead).toHaveLength(500);
  });

  it('keeps an item without reach when its insights call fails', async () => {
    const f = graph([
      ['/m1/insights', () => json({ error: { message: 'not business at the time' } }, false, 400)],
      ['/1784/media', { data: [{ id: 'm1', caption: 'old', media_type: 'IMAGE', timestamp: '2020-01-01T00:00:00+0000', like_count: 5, comments_count: 1, permalink: 'p' }] }],
    ]);
    const page = await fetchIgHistoryPage('futurevision', igSecret, undefined, { fetch: f as never, nowIso: NOW });
    expect(page.items[0].likes).toBe(5);
    expect(page.items[0].reach).toBeUndefined();
    expect(page.next).toBeUndefined();
  });
});

describe('fetchFbHistoryPage', () => {
  it('reads reactions and comments from the summary totals', async () => {
    const f = graph([
      ['/1170/posts', {
        data: [{
          id: '1170_9', message: 'Which course after 12th?', created_time: '2026-12-02T10:00:00+0000', permalink_url: 'https://fb.com/9',
          shares: { count: 3 }, reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 5 } },
          attachments: { data: [{ media_type: 'album' }] },
        }],
      }],
    ]);
    const page = await fetchFbHistoryPage('futurevision', fbSecret, undefined, { fetch: f as never, nowIso: NOW });
    expect(page.items[0]).toMatchObject({ id: 'futurevision_facebook_1170_9', likes: 12, comments: 5, shares: 3, type: 'carousel' });
  });
});

describe('runPostHistoryStep', () => {
  function memory(initial: HistoryCursorState = {}) {
    let state: HistoryCursorState = JSON.parse(JSON.stringify(initial));
    const saved = new Map<string, HistoryPost>();
    return {
      saved,
      get state() {
        return state;
      },
      deps: {
        getState: async () => state,
        setState: async (s: HistoryCursorState) => {
          state = JSON.parse(JSON.stringify(s));
        },
        saveItems: async (items: HistoryPost[]) => {
          for (const i of items) saved.set(i.id, i);
        },
      },
    };
  }

  it('a brand with no secrets writes nothing and makes no calls', async () => {
    const m = memory();
    const f = vi.fn();
    const out = await runPostHistoryStep('akruti-sarees', { ...m.deps, loadSecret: async () => null, fetch: f as never, nowIso: NOW, deadlineMs: Date.now() + 60_000 });
    expect(out).toEqual({ written: 0, done: true });
    expect(f).not.toHaveBeenCalled();
  });

  it('keeps the cursor when the budget ends, resumes from it, and writes no duplicate', async () => {
    const m = memory();
    const pages: Record<string, unknown> = {
      first: { data: [{ id: 'a', caption: 'A', media_type: 'IMAGE', timestamp: '2026-12-10T00:00:00+0000', like_count: 1, comments_count: 0, permalink: 'p' }], paging: { cursors: { after: 'C1' }, next: 'n' } },
      second: { data: [{ id: 'b', caption: 'B', media_type: 'IMAGE', timestamp: '2026-12-09T00:00:00+0000', like_count: 2, comments_count: 0, permalink: 'p' }] },
    };
    const f = vi.fn(async (url: string) => {
      if (url.includes('/insights')) return json({ data: [] });
      return json(url.includes('after=C1') ? pages.second : pages.first);
    });
    const loadSecret = async (_b: string, p: string) => (p === 'instagram' ? igSecret : null);
    const run1 = await runPostHistoryStep('futurevision', { ...m.deps, loadSecret, fetch: f as never, nowIso: NOW, deadlineMs: Date.now() + 60_000, maxPagesPerPlatform: 1 });
    expect(run1).toEqual({ written: 1, done: false });
    expect(m.state.instagram?.after).toBe('C1');
    const run2 = await runPostHistoryStep('futurevision', { ...m.deps, loadSecret, fetch: f as never, nowIso: NOW, deadlineMs: Date.now() + 60_000, maxPagesPerPlatform: 1 });
    expect(run2).toEqual({ written: 1, done: true });
    expect([...m.saved.keys()].sort()).toEqual(['futurevision_instagram_a', 'futurevision_instagram_b']);
  });

  it('stops before fetching when the budget is already spent', async () => {
    const m = memory();
    const f = vi.fn();
    const out = await runPostHistoryStep('futurevision', { ...m.deps, loadSecret: async () => igSecret, fetch: f as never, nowIso: NOW, deadlineMs: Date.now() - 1 });
    expect(out.done).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it('after the backfill it refreshes only posts from the last 60 days, once per IST day', async () => {
    const m = memory({ instagram: { done: true } });
    const f = vi.fn(async (url: string) => {
      if (url.includes('/insights')) return json({ data: [] });
      return json({
        data: [
          { id: 'new', caption: 'N', media_type: 'IMAGE', timestamp: '2026-12-01T00:00:00+0000', like_count: 1, comments_count: 0, permalink: 'p' },
          { id: 'old', caption: 'O', media_type: 'IMAGE', timestamp: '2026-09-01T00:00:00+0000', like_count: 1, comments_count: 0, permalink: 'p' },
        ],
        paging: { cursors: { after: 'X' }, next: 'n' },
      });
    });
    const loadSecret = async (_b: string, p: string) => (p === 'instagram' ? igSecret : null);
    const deps = { ...m.deps, loadSecret, fetch: f as never, nowIso: NOW, deadlineMs: Date.now() + 60_000 };
    const out = await runPostHistoryStep('futurevision', deps);
    expect(out).toEqual({ written: 1, done: true });
    expect(m.saved.has('futurevision_instagram_new')).toBe(true);
    expect(m.saved.has('futurevision_instagram_old')).toBe(false);
    f.mockClear();
    await runPostHistoryStep('futurevision', deps);
    expect(f).not.toHaveBeenCalled();
  });
});
