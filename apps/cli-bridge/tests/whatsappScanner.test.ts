import { describe, expect, it } from 'vitest';
import { getScannerStatus, scanReadOnlyChats } from '../src/whatsappScanner.mjs';

describe('whatsappScanner read-only PC scanner bridge', () => {
  it('reads QR data URL cleanly when whatsapp-mcp is waiting_for_qr', async () => {
    const fakeFetch = async (url: string) => {
      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, whatsapp: 'waiting_for_qr' }), { status: 200 });
      }
      if (url.endsWith('/mcp')) {
        return new Response(
          JSON.stringify({
            result: {
              content: [{ text: JSON.stringify({ state: 'waiting_for_qr', stored_chats: 0, sending_enabled: false }) }],
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/qr')) {
        return new Response('<img src="data:image/png;base64,ABC123==" />', { status: 200 });
      }
      return new Response('', { status: 404 });
    };

    const status = await getScannerStatus({ mcpUrl: 'http://127.0.0.1:3000', mcpToken: 'tok_123456789012' }, fakeFetch as typeof fetch);
    expect(status.reachable).toBe(true);
    expect(status.state).toBe('waiting_for_qr');
    expect(status.qrDataUrl).toBe('data:image/png;base64,ABC123==');
    expect(status.sendingEnabled).toBe(false);
  });

  it('drops personal/blocked contacts before returning scanned chats and detects last sender', async () => {
    const fakeFetch = async (url: string, init?: RequestInit) => {
      if (url.includes('/api/report')) {
        return new Response(
          JSON.stringify({
            whatsapp: { linked_number: '+919825771678' },
            people: [{ phone: '919800001111', matched_keywords: 'python, data analysis', ad_title: 'AI Batch Ad' }],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/mcp')) {
        const body = JSON.parse(String(init?.body || '{}'));
        const tool = body.params?.name;
        if (tool === 'list_chats') {
          return new Response(
            JSON.stringify({
              result: {
                content: [
                  {
                    text: JSON.stringify({
                      chats: [
                        { chat_id: '919800001111@s.whatsapp.net', phone: '919800001111', name: 'Neha Enq', is_group: false },
                        { chat_id: '919800002222@s.whatsapp.net', phone: '919800002222', name: 'Mom Home', is_group: false },
                        { chat_id: '919800003333@s.whatsapp.net', phone: '919800003333', name: 'Rohan Vesu', is_group: false },
                      ],
                    }),
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        if (tool === 'get_chat_messages') {
          const chat = body.params?.arguments?.chat;
          const msgs =
            chat === '919800001111@s.whatsapp.net'
              ? [{ from: 'Neha Enq', text: 'What is the Python fee?', time: '2026-12-15 10:00' }]
              : [{ from: 'me', text: 'Sent batch schedule PDF', time: '2026-12-15 11:00' }];
          return new Response(
            JSON.stringify({ result: { content: [{ text: JSON.stringify({ messages: msgs }) }] } }),
            { status: 200 },
          );
        }
      }
      return new Response('', { status: 404 });
    };

    const res = await scanReadOnlyChats(
      { mcpUrl: 'http://127.0.0.1:3000', mcpToken: 'tok_123456789012' },
      { personalFilter: true },
      fakeFetch as typeof fetch,
    );
    expect(res.ok).toBe(true);
    expect(res.scannedRawCount).toBe(3);
    expect(res.filteredOutCount).toBe(1);
    expect(res.chats).toHaveLength(2);
    expect(res.chats[0]).toMatchObject({
      name: 'Neha Enq',
      lastMessageBy: 'customer',
      adTitle: 'AI Batch Ad',
      matchedKeywords: ['python', 'data analysis'],
    });
    expect(res.chats[1]).toMatchObject({ name: 'Rohan Vesu', lastMessageBy: 'staff' });
  });
});
