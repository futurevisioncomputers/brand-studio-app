import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  isWithinWorkingHoursIst,
  parseWhatsAppCloudWebhook,
  sendWhatsAppCloudTextMessage,
  timingSafeTokenEqual,
  verifyMetaWebhookSignature,
} from '../src/whatsapp';

describe('WhatsApp Cloud API helpers', () => {
  it('verifies Meta X-Hub-Signature-256 timing-safely', () => {
    const body = '{"object":"whatsapp_business_account"}';
    const secret = 'meta-app-secret-123';
    const sig = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
    expect(verifyMetaWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyMetaWebhookSignature(body, 'sha256=' + '0'.repeat(64), secret)).toBe(false);
    expect(verifyMetaWebhookSignature(body, '', secret)).toBe(false);
    expect(verifyMetaWebhookSignature(body, '', '')).toBe(true);
    expect(timingSafeTokenEqual('verify-abc', 'verify-abc')).toBe(true);
    expect(timingSafeTokenEqual('verify-abc', 'verify-xyz')).toBe(false);
  });

  it('parses Meta WhatsApp Cloud API inbound text and interactive messages', () => {
    const msgs = parseWhatsAppCloudWebhook({
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '1049000111222' },
                contacts: [{ wa_id: '919825771678', profile: { name: 'Riya Shah' } }],
                messages: [
                  { id: 'wamid.1', from: '919825771678', timestamp: '1797320000', type: 'text', text: { body: 'Python timings?' } },
                  { id: 'wamid.2', from: '919800009999', timestamp: '1797320060', type: 'image', image: { caption: 'Fee brochure' } },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatchObject({
      phoneNumberId: '1049000111222',
      fromPhone: '919825771678',
      customerName: 'Riya Shah',
      waMessageId: 'wamid.1',
      text: 'Python timings?',
    });
    expect(msgs[1]?.customerName).toBe('+919800009999');
    expect(msgs[1]?.text).toBe('Fee brochure');
  });

  it('checks IST working hours window accurately', () => {
    // 10:00 UTC = 15:30 IST (inside 09:00..20:00)
    expect(isWithinWorkingHoursIst('2026-12-15T10:00:00.000Z', '09:00', '20:00')).toBe(true);
    // 17:00 UTC = 22:30 IST (outside 09:00..20:00)
    expect(isWithinWorkingHoursIst('2026-12-15T17:00:00.000Z', '09:00', '20:00')).toBe(false);
  });

  it('sends text messages via Meta Graph v21.0 endpoint', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const mockFetch = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.sent.99' }] }), { status: 200 });
    };
    const res = await sendWhatsAppCloudTextMessage({
      phoneNumberId: '1049000111222',
      accessToken: 'EAAB-test-token',
      toPhone: '+91 98257-71678',
      text: 'Morning batch is 9 AM.',
      fetch: mockFetch,
    });
    expect(res.waMessageId).toBe('wamid.sent.99');
    expect(calls[0]?.url).toBe('https://graph.facebook.com/v21.0/1049000111222/messages');
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({
      messaging_product: 'whatsapp',
      to: '919825771678',
      type: 'text',
      text: { body: 'Morning batch is 9 AM.' },
    });
  });
});
