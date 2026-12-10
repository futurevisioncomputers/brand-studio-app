import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildArticleDraftPrompt,
  buildPluginPackJobPrompt,
  buildPostDraftPrompt,
  parseCliJsonResponse,
  resolvePathAProvider,
  resolveProvider,
  runNerditCraftAudit,
  validateCanvaPackManifest,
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

    // Multiple objects or trailing commentary containing braces after the main JSON payload must not throw
    const withTrailingBraces = parseCliJsonResponse(
      '{"posts":[{"title":"Agentic AI"}],"article":null}\nNotes: avoided `{banned}` placeholder tokens.',
    );
    expect(Array.isArray(withTrailingBraces.posts)).toBe(true);
    expect(withTrailingBraces.posts[0].title).toBe('Agentic AI');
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
          templateSource: 'canva:DAFF0SZaqck',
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
      expect(validateCanvaPackManifest({ templateSource: 'local:futurevision-brand-kit' }).ok).toBe(false);

      const badPack = mkdtempSync(join(tmpdir(), 'bs-bad-pack-'));
      writeFileSync(
        join(badPack, 'social-pack.json'),
        JSON.stringify({ brandId: 'futurevision', templateSource: 'local:futurevision-brand-kit', posts: [] }),
      );

      const server = createCliBridgeServer({
        detectAvailableProviders: () => ['codex'],
        resolveProvider: () => 'codex',
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      const rejectedRes = await fetch(`${base}/load-pack`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({ packDir: badPack }),
      });
      expect(rejectedRes.status).toBe(400);
      rmSync(badPack, { recursive: true, force: true });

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

  it('runs NERDIT social-craft hook & caption checks and orchestrates full plugin pack jobs via /generate-plugin-pack', async () => {
    const audit = await runNerditCraftAudit({
      posts: [
        {
          title: 'Python Hook Test',
          instagramCaption: 'Build 3 Python apps before you graduate in Surat.\nJoin Future Vision this week!',
          facebookText: 'Hands-on coding classes at Vesu, Citylight & Pal.',
        },
      ],
    });
    expect(audit.ok).toBe(true);
    expect(audit.skipped).toBe(false);
    expect(audit.results[0].hookScore).toBeGreaterThanOrEqual(50);

    const tmpPacksRoot = mkdtempSync(join(tmpdir(), 'bs-packs-root-'));
    try {
      const prompt = buildPluginPackJobPrompt({
        brandId: 'futurevision',
        brandName: 'Future Vision',
        topicPrompt: 'Agentic AI Batch',
        packDir: join(tmpPacksRoot, 'demo'),
        postCount: 2,
      });
      expect(prompt).toContain('<brief>');
      expect(prompt).toContain('canva-template-catalog.md');
      expect(prompt).not.toContain('Canva CLI');
      expect(resolvePathAProvider(['codex'])).toBeNull();
      expect(resolvePathAProvider(['codex', 'claude'])).toBe('claude');

      const jobsDir = join(tmpPacksRoot, '.jobs');
      const server = createCliBridgeServer({
        detectAvailableProviders: () => ['claude'],
        resolveProvider: () => 'claude',
        resolvePathAProvider: () => 'claude',
        packsRoot: tmpPacksRoot,
        jobsDir,
        executeWorkspaceCliJob: async (_provider, jobPrompt, _timeoutMs, onProgress) => {
          onProgress?.('Design 1 of 1');
          const match = jobPrompt.match(/Target Output Directory:\s*(.+)/);
          const dir = match ? match[1].trim() : tmpPacksRoot;
          mkdirSync(join(dir, 'media'), { recursive: true });
          writeFileSync(join(dir, 'media', 'cover.png'), Buffer.from([137, 80, 78, 71]));
          writeFileSync(
            join(dir, 'social-pack.json'),
            JSON.stringify({
              brandId: 'futurevision',
              templateSource: 'canva:DAFF0SZaqck',
              posts: [
                {
                  title: 'Build 3 Python AI Projects in Surat',
                  format: 'feed',
                  templateId: 'DAFF0SZaqck',
                  platforms: ['instagram', 'facebook'],
                  instagramCaption: 'Build 3 Python AI apps in Surat.\nDetails at futurevisioncomputers.com',
                  mediaFiles: ['./media/cover.png'],
                },
              ],
            }),
          );
          return '{"ok":true}';
        },
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      const startRes = await fetch(`${base}/generate-plugin-pack`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId: 'futurevision', topicPrompt: 'Agentic AI Batch', postCount: 1 }),
      });
      const started = (await startRes.json()) as { ok: boolean; jobId: string; status: string };
      expect(startRes.status).toBe(202);
      expect(started.ok).toBe(true);

      let completedJob: { status: string; craftAudit?: { ok?: boolean } } | undefined;
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => setTimeout(r, 40));
        const jRes = await fetch(`${base}/jobs/${started.jobId}`);
        const jData = (await jRes.json()) as { job: { status: string; craftAudit?: { ok?: boolean } } };
        if (jData.job.status === 'completed' || jData.job.status === 'failed') {
          completedJob = jData.job;
          break;
        }
      }
      expect(completedJob?.status).toBe('completed');
      expect(completedJob?.craftAudit?.ok).toBe(true);

      const badCrosspost = await fetch(`${base}/crosspost-article`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'github_actions',
          repo: '../invalid-repo!',
          workflow: '../hack.yml',
        }),
      });
      expect(badCrosspost.status).toBe(400);
      const badJson = (await badCrosspost.json()) as { ok: boolean; error?: string };
      expect(badJson.ok).toBe(false);
    } finally {
      rmSync(tmpPacksRoot, { recursive: true, force: true });
    }
  });
});
