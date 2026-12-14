import { describe, expect, it, vi } from 'vitest';
import { SEED_BRANDS, type BrandProfile, type MailCampaign, type MailSubscriber } from '@brand-studio/shared';
import {
  DEFAULT_DAILY_MAIL_CAP,
  dispatchNewsletterToSubscribers,
  mailUsageStep,
  parseDailyMailCap,
  sendConfiguredEmail,
  subscriberConsentFields,
  type MailQuota,
} from '../src/insights';

function mockRes() {
  const r = {
    statusCode: 200,
    headers: {} as Record<string, unknown>,
    body: undefined as unknown,
    setHeader(k: string, v: unknown) { r.headers[k.toLowerCase()] = v; return r; },
    getHeader(k: string) { return r.headers[k.toLowerCase()]; },
    status(c: number) { r.statusCode = c; return r; },
    type() { return r; },
    json(b: unknown) { r.body = b; return r; },
    send(b: unknown) { r.body = b; return r; },
    end() { return r; },
    on() { return r; },
    once() { return r; },
    removeListener() { return r; },
  };
  return r;
}

describe('unsubscribe link (fix 29)', () => {
  it('opening the link (GET) shows an Unsubscribe button and changes nothing', async () => {
    const { unsubscribeMail } = await import('../src/index');
    const res = mockRes();
    const query = { brandId: 'futurevision', subId: 'sub-abc', token: 'tok"<x>' };
    await (unsubscribeMail as unknown as (req: unknown, res: unknown) => Promise<void>)(
      { method: 'GET', query, body: {}, headers: {}, get: () => undefined },
      res,
    );
    expect(res.statusCode).toBe(200);
    const html = String(res.body);
    expect(html).toMatch(/<form method="post"/i);
    expect(html).toMatch(/<button[^>]*>Unsubscribe<\/button>/i);
    expect(html).toContain('List-Unsubscribe');
    expect(html).not.toContain('tok"<x>');
    expect(html).not.toMatch(/You have been removed/i);
  }, 5000);
});

describe('newsletter sends (fix 28)', () => {
  const brand = SEED_BRANDS.find((b) => b.id === 'futurevision') as BrandProfile;
  const campaign = { id: 'camp-1', brandId: brand.id, subject: 'Hi', htmlBody: '<p>Hi</p>' } as MailCampaign;
  const subs: MailSubscriber[] = Array.from({ length: 120 }, (_, i) => ({
    id: `sub-${i}`,
    brandId: brand.id,
    email: `p${i}@example.com`,
    tags: [],
    source: 'manual',
    status: 'subscribed',
    unsubscribeToken: `t${i}`,
    subscribedAt: '2026-12-01T00:00:00.000Z',
  }));
  const smtp = { mode: 'godaddy_smtp', smtpUser: 'info@x.com', smtpPass: 'secret-pass', fromEmail: 'info@x.com' } as never;

  it('sends one chunk through one pooled transport, skips those already sent and records each send', async () => {
    const transport = { sendMail: vi.fn(async () => ({})) };
    const recorded: string[] = [];
    const out = await dispatchNewsletterToSubscribers(brand, campaign, subs, smtp, 'https://u.test/unsub', fetch, {
      alreadySent: new Set(subs.slice(0, 10).map((s) => s.id)),
      recordSent: async (id) => { recorded.push(id); },
      chunkSize: 50,
      transport,
      quota: null,
    });
    expect(transport.sendMail).toHaveBeenCalledTimes(50);
    expect(recorded).toEqual(subs.slice(10, 60).map((s) => s.id));
    expect(out).toMatchObject({ sentCount: 50, failedCount: 0, remaining: 60 });
  });

  it('a resend after a stop mails nobody twice', async () => {
    const transport = { sendMail: vi.fn(async () => ({})) };
    const out = await dispatchNewsletterToSubscribers(brand, campaign, subs.slice(0, 5), smtp, 'https://u.test/unsub', fetch, {
      alreadySent: new Set(subs.slice(0, 5).map((s) => s.id)),
      recordSent: async () => undefined,
      transport,
      quota: null,
    });
    expect(transport.sendMail).not.toHaveBeenCalled();
    expect(out).toMatchObject({ sentCount: 0, remaining: 0 });
  });
});

describe('consent on import (fix 30)', () => {
  it('an import without the consent tick is refused; with it, consentSource and consentAt are stored', () => {
    expect(() => subscriberConsentFields({}, 'uid-1', '2026-12-12T10:00:00.000Z')).toThrow(/agreed to get email/);
    expect(subscriberConsentFields({ consent: true }, 'uid-1', '2026-12-12T10:00:00.000Z')).toEqual({
      consentSource: 'import_confirmed',
      consentAt: '2026-12-12T10:00:00.000Z',
      consentBy: 'uid-1',
    });
  });
});

describe('daily mail cap per brand (fix 31)', () => {
  const brand = SEED_BRANDS.find((b) => b.id === 'futurevision') as BrandProfile;
  const smtp = { mode: 'godaddy_smtp', smtpUser: 'info@x.com', smtpPass: 'secret-pass', fromEmail: 'info@x.com' } as never;
  /** A day's count kept in memory, run through the same step the Firestore transaction uses. */
  function memoryQuota(cap: number, used = 0): MailQuota & { used: () => number } {
    let state: { day: string; count: number } | undefined = { day: '2026-12-12', count: used };
    const q = (async (n: number, allOrNothing: boolean) => {
      const step = mailUsageStep(state, '2026-12-12', n, cap, allOrNothing);
      state = step.next;
      return step.granted;
    }) as MailQuota & { used: () => number };
    q.used = () => state?.count ?? 0;
    return q;
  }

  it('counts each day afresh, grants what is left, and grants nothing to an all-or-nothing ask that does not fit', () => {
    expect(DEFAULT_DAILY_MAIL_CAP).toBeGreaterThan(0);
    expect(mailUsageStep({ day: '2026-12-11', count: 200 }, '2026-12-12', 3, 200, true)).toEqual({ granted: 3, next: { day: '2026-12-12', count: 3 } });
    expect(mailUsageStep({ day: '2026-12-12', count: 195 }, '2026-12-12', 10, 200, false)).toEqual({ granted: 5, next: { day: '2026-12-12', count: 200 } });
    expect(mailUsageStep({ day: '2026-12-12', count: 195 }, '2026-12-12', 10, 200, true)).toEqual({ granted: 0, next: { day: '2026-12-12', count: 195 } });
  });

  it('the setting takes a whole number from 1 to 5000 and keeps the saved one otherwise', () => {
    expect(parseDailyMailCap('150', undefined)).toBe(150);
    expect(parseDailyMailCap(99999, undefined)).toBe(5000);
    expect(parseDailyMailCap('abc', 180)).toBe(180);
    expect(parseDailyMailCap(0, undefined)).toBeUndefined();
    expect(parseDailyMailCap(undefined, 180)).toBe(180);
  });

  it('a report over the cap is not sent and says why', async () => {
    const transport = { sendMail: vi.fn(async () => ({})) };
    const out = await sendConfiguredEmail(
      { brandId: brand.id, brandName: brand.name, to: ['a@example.com', 'b@example.com'], subject: 'Report', html: '<p>x</p>' },
      smtp,
      fetch,
      { transport, quota: memoryQuota(200, 199) },
    );
    expect(out.status).toBe('capped');
    expect(out.error).toMatch(/daily mail limit/i);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('a newsletter chunk sends only what is left today; the rest stay unsent for the next day', async () => {
    const campaign = { id: 'camp-2', brandId: brand.id, subject: 'Hi', htmlBody: '<p>Hi</p>' } as MailCampaign;
    const subs = Array.from({ length: 5 }, (_, i) => ({
      id: `s-${i}`, brandId: brand.id, email: `q${i}@example.com`, tags: [], source: 'manual', status: 'subscribed',
      unsubscribeToken: `t${i}`, subscribedAt: '2026-12-01T00:00:00.000Z',
    })) as MailSubscriber[];
    const transport = { sendMail: vi.fn(async () => ({})) };
    const recorded: string[] = [];
    const quota = memoryQuota(200, 197);
    const out = await dispatchNewsletterToSubscribers(brand, campaign, subs, smtp, 'https://u.test/unsub', fetch, {
      recordSent: async (id) => { recorded.push(id); },
      transport,
      quota,
    });
    expect(transport.sendMail).toHaveBeenCalledTimes(3);
    expect(recorded).toEqual(['s-0', 's-1', 's-2']);
    expect(out).toMatchObject({ sentCount: 3, failedCount: 0, remaining: 2, capped: true });
    expect(quota.used()).toBe(200);
  });
});
