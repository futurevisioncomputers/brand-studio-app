import { describe, expect, it, vi } from 'vitest';
import { SEED_BRANDS, type BrandProfile, type MailCampaign, type MailSubscriber } from '@brand-studio/shared';
import { dispatchNewsletterToSubscribers, subscriberConsentFields } from '../src/insights';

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
