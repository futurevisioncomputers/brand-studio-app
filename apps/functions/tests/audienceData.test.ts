import { describe, expect, it, vi } from 'vitest';
import { fetchAudience, fetchCommentTexts } from '../src/audienceData';

const NOW = '2026-12-14T12:00:00.000Z';
const ig = { accessToken: 'EAAig', accountId: '1784', updatedAt: NOW };
const fb = { accessToken: 'EAAfb', accountId: '1170', updatedAt: NOW };
const json = (body: unknown, ok = true, status = 200) =>
  ({ ok, status, statusText: ok ? 'OK' : 'ERR', text: async () => JSON.stringify(body) }) as unknown as Response;

describe('fetchCommentTexts', () => {
  it('keeps only text and time from Instagram comments, never names or ids', async () => {
    const f = vi.fn(async () =>
      json({ data: [{ id: 'c1', text: 'Price?', timestamp: '2026-12-10T10:00:00+0000', username: 'ravi', from: { id: '9', username: 'ravi' } }] }),
    );
    const rows = await fetchCommentTexts({ platform: 'instagram', mediaId: 'm1' }, ig, { fetch: f as never });
    expect(rows).toEqual([{ text: 'Price?', at: '2026-12-10T10:00:00.000Z' }]);
    expect(JSON.stringify(rows)).not.toMatch(/ravi|c1/);
  });

  it('reads Facebook comment messages', async () => {
    const f = vi.fn(async () => json({ data: [{ id: 'x', message: 'fees?', created_time: '2026-12-09T10:00:00+0000', from: { name: 'A B' } }] }));
    const rows = await fetchCommentTexts({ platform: 'facebook', mediaId: '1170_9' }, fb, { fetch: f as never });
    expect(rows).toEqual([{ text: 'fees?', at: '2026-12-09T10:00:00.000Z' }]);
  });
});

describe('fetchAudience', () => {
  it('reads age, gender, city and online hours from Instagram', async () => {
    const f = vi.fn(async (url: string) => {
      if (url.includes('online_followers')) return json({ data: [{ name: 'online_followers', values: [{ value: { '10': 50, '20': 120, '21': 90 } }] }] });
      const breakdown = /breakdown=(\w+)/.exec(url)?.[1];
      const results =
        breakdown === 'city'
          ? [{ dimension_values: ['Surat, Gujarat'], value: 900 }, { dimension_values: ['Mumbai, Maharashtra'], value: 100 }]
          : breakdown === 'age'
            ? [{ dimension_values: ['18-24'], value: 600 }]
            : [{ dimension_values: ['F'], value: 700 }];
      return json({ data: [{ name: 'follower_demographics', total_value: { breakdowns: [{ results }] } }] });
    });
    const out = await fetchAudience({ instagram: ig }, { fetch: f as never, nowIso: NOW });
    expect(out.cities?.[0]).toEqual({ name: 'Surat, Gujarat', value: 900 });
    expect(out.ages?.[0]).toEqual({ name: '18-24', value: 600 });
    expect(out.genders?.[0]).toEqual({ name: 'F', value: 700 });
    // Meta's hour 20 is Pacific time: 20:00 PT = 09:30 IST next day, so IST hour 9.
    expect(out.onlineHours?.[0]).toBe(9);
    expect(out.fetchedAt).toBe(NOW);
  });

  it('a small account (Meta needs 100+ followers) gives only fetchedAt, no throw', async () => {
    const f = vi.fn(async () => json({ error: { message: 'Not enough followers' } }, false, 400));
    const out = await fetchAudience({ instagram: ig }, { fetch: f as never, nowIso: NOW });
    expect(out).toEqual({ fetchedAt: NOW });
  });

  it('no Instagram secret means no calls', async () => {
    const f = vi.fn();
    expect(await fetchAudience({}, { fetch: f as never, nowIso: NOW })).toEqual({ fetchedAt: NOW });
    expect(f).not.toHaveBeenCalled();
  });
});
