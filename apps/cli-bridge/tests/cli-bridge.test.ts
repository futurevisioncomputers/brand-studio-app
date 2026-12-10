import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildArticleDraftPrompt,
  buildPostDraftPrompt,
  parseCliJsonResponse,
  resolveProvider,
} from '../src/runner.mjs';
import { createCliBridgeServer, isAllowedBridgeOrigin, resolveSafePackPath } from '../src/server.mjs';

describe('Local CLI Bridge', () => {
  const servers: ReturnType<typeof createCliBridgeServer>[] = [];

  afterEach(async () => {
    for (const s of servers) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    servers.length = 0;
  });

  it('parses fenced or surrounding text around CLI JSON and resolves available providers', () => {
    const parsed = parseCliJsonResponse(
      'Here is your draft:\n```json\n{"instagramCaption":"Hook line","facebookText":"FB body","linkedinText":"LI body"}\n```',
    );
    expect(parsed.instagramCaption).toBe('Hook line');
    expect(resolveProvider('auto', ['claude', 'gemini'])).toBe('claude');
    expect(resolveProvider('codex', ['claude'])).toBeNull();
    expect(buildPostDraftPrompt({ brandName: 'NERDIT', bannedPhrases: ['FREE'] })).toContain('FREE');
    expect(buildArticleDraftPrompt({ brandName: 'Future Vision', targetKeyword: 'python surat' })).toContain(
      'python surat',
    );
  });

  it('allows Firebase Hosting + localhost origins and sets Private Network Access headers', async () => {
    expect(isAllowedBridgeOrigin('https://fv-brand-studio.web.app')).toBe(true);
    expect(isAllowedBridgeOrigin('http://localhost:5175')).toBe(true);
    expect(isAllowedBridgeOrigin('https://evil.example.com')).toBe(false);

    const runMock = vi.fn().mockResolvedValue(
      JSON.stringify({
        instagramCaption: 'Master Python in Surat.\nJoin our new batch.',
        facebookText: 'New Python & AI batch starting this week in Vesu, Citylight & Pal.',
        linkedinText: 'Why hands-on coding beats passive tutorials for IT freshers.',
      }),
    );

    const server = createCliBridgeServer({
      detectAvailableProviders: () => ['codex'],
      resolveProvider: () => 'codex',
      executeLocalCliPrompt: runMock,
    });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    const preflight = await fetch(`${base}/draft-post`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://fv-brand-studio.web.app',
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://fv-brand-studio.web.app');
    expect(preflight.headers.get('access-control-allow-private-network')).toBe('true');

    const healthRes = await fetch(`${base}/health`);
    const health = (await healthRes.json()) as { ok: boolean; provider: string; zeroApiKeys: boolean };
    expect(health).toMatchObject({ ok: true, provider: 'codex', zeroApiKeys: true });

    const draftRes = await fetch(`${base}/draft-post`, {
      method: 'POST',
      headers: {
        Origin: 'https://fv-brand-studio.web.app',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ brandName: 'Future Vision', title: 'Python Batch' }),
    });
    const draft = (await draftRes.json()) as { ok: boolean; provider: string; instagramCaption: string };
    expect(draftRes.status).toBe(200);
    expect(draft.ok).toBe(true);
    expect(draft.provider).toBe('codex');
    expect(draft.instagramCaption).toContain('Master Python in Surat');
    expect(runMock).toHaveBeenCalledTimes(1);
  });

  it('loads local Studio plugin pack folders safely while blocking path traversal', async () => {
    const tmpPack = mkdtempSync(join(tmpdir(), 'bs-pack-'));
    try {
      mkdirSync(join(tmpPack, 'media'), { recursive: true });
      writeFileSync(
        join(tmpPack, 'social-pack.json'),
        JSON.stringify({
          brandId: 'futurevision',
          posts: [
            {
              title: 'Pilot From Pack',
              format: 'feed',
              platforms: ['instagram'],
              instagramCaption: 'Learn Python',
              mediaFiles: ['./media/card.png'],
            },
          ],
        }),
      );
      writeFileSync(join(tmpPack, 'media', 'card.png'), Buffer.from([137, 80, 78, 71]));

      expect(() => resolveSafePackPath(tmpPack, '../outside.txt')).toThrow(/Blocked path outside pack/i);

      const server = createCliBridgeServer({
        detectAvailableProviders: () => ['codex'],
        resolveProvider: () => 'codex',
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      const loadRes = await fetch(`${base}/load-pack`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({ packDir: tmpPack }),
      });
      const loaded = (await loadRes.json()) as {
        ok: boolean;
        files: { key: string; contentType: string }[];
      };
      expect(loadRes.status).toBe(200);
      expect(loaded.ok).toBe(true);
      expect(loaded.files[0]).toMatchObject({ key: 'media/card.png', contentType: 'image/png' });

      const binRes = await fetch(`${base}/load-pack-file`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({ packDir: tmpPack, file: './media/card.png' }),
      });
      expect(binRes.status).toBe(200);
      expect(binRes.headers.get('content-type')).toBe('image/png');
    } finally {
      rmSync(tmpPack, { recursive: true, force: true });
    }
  });
});
