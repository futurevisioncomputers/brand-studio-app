import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildArticleDraftPrompt,
  buildArticleIllustratePrompt,
  buildPluginPackJobPrompt,
  buildPostDraftPrompt,
  buildReelVoiceScript,
  ensureEmptyMcpConfigFile,
  ensurePackReelAudio,
  findPreStagedCatalogTemplate,
  isProviderLimitError,
  pathAClaudeArgs,
  pathACodexArgs,
  PATH_A_ALLOWED_TOOLS,
  parseClaudeStreamLine,
  parseCliJsonResponse,
  resolvePathAProvider,
  resolveProvider,
  runCliWithLimitFallback,
  runNerditCraftAudit,
  validateCanvaPackManifest,
} from '../src/runner.mjs';
import { createCliBridgeServer, isAllowedBridgeOrigin, resolveSafePackPath } from '../src/server.mjs';
import { createCanvaChecker, parseCanvaMcpStatus } from '../src/canvaCheck.mjs';
import { makeActivityReporter, makeCoverRoutine, makeDesignRoutine, makePcCall, runPcJobOnce, sendHeartbeat } from '../src/pcLink.mjs';
import { cleanWriterErrorText, runAllEnabledBrands } from '../src/nightly-articles.mjs';
import { insidePcHours, nextPcWindowStart } from '../src/pcHours.mjs';
import { HAS_NERDIT_PLUGIN } from './localPlugins';

const IST = (hhmm: string, day = '2026-12-12') => new Date(`${day}T${hhmm}:00+05:30`);

describe('Local CLI Bridge', () => {
  const servers: ReturnType<typeof createCliBridgeServer>[] = [];

  afterEach(async () => {
    for (const s of servers) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    servers.length = 0;
  });

  it('parses fenced or surrounding text around CLI JSON, stream-json events, and resolves available providers', () => {
    const streamEvt = parseClaudeStreamLine(
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Design 2 of 5\nApplying Future Vision colours' }] },
      }),
    );
    expect(streamEvt?.progressStep).toBe('Design 2 of 5');

    const toolEvt = parseClaudeStreamLine(
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'mcp__claude_ai_Canva__export-design' }] },
      }),
    );
    expect(toolEvt?.progressStep).toContain('Running Canva__export-design');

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

  it('accepts a cover-only pack that names its Canva template in cover.templateId', () => {
    const tmpMeta = mkdtempSync(join(tmpdir(), 'bs-cover-meta-'));
    const catalogPath = join(tmpMeta, 'canva-template-catalog.md');
    const usedPath = join(tmpMeta, 'used-canva-templates.json');
    try {
      writeFileSync(
        catalogPath,
        [
          '6. **`DAHdCOVER01`** (16:9 Cover, opened 2026-12-14). **USED** for the FV Blog Cover (job fv-job-1, retired).',
          '| 2026-12-10 | DAHdOLD0001 | RETIRED template |',
        ].join('\n'),
      );
      const cover = { posts: [], cover: { file: './media/article-cover.png', templateId: 'DAHdCOVER01' } };
      const ok = validateCanvaPackManifest(cover, catalogPath, usedPath);
      expect(ok).toMatchObject({ ok: true, templateId: 'DAHdCOVER01' });
      const old = { posts: [], cover: { file: './media/article-cover.png', templateId: 'DAHdOLD0001' } };
      expect(validateCanvaPackManifest(old, catalogPath, usedPath).ok).toBe(false);
      expect(validateCanvaPackManifest({ posts: [], cover: { file: './media/a.png' } }, catalogPath, usedPath).ok).toBe(false);
    } finally {
      rmSync(tmpMeta, { recursive: true, force: true });
    }
  });

  it('loads local Studio plugin pack folders safely while blocking path traversal and old/reused Canva templates', async () => {
    const tmpPack = mkdtempSync(join(tmpdir(), 'bs-pack-'));
    const tmpMeta = mkdtempSync(join(tmpdir(), 'bs-meta-'));
    const catalogPath = join(tmpMeta, 'canva-template-catalog.md');
    const usedPath = join(tmpMeta, 'used-canva-templates.json');
    try {
      writeFileSync(
        catalogPath,
        [
          '| Date | ID | Notes |',
          '| 2026-12-10 | DAHdFRESH01 | fresh layout |',
          '| 2026-12-10 | DAHdFRESH02 | second fresh layout |',
          '| 2026-12-10 | DAHdOLD0001 | RETIRED template |',
          '| undated | DAFF0SZaqck | legacy row |',
        ].join('\n'),
      );
      mkdirSync(join(tmpPack, 'media'), { recursive: true });
      writeFileSync(
        join(tmpPack, 'social-pack.json'),
        JSON.stringify({
          brandId: 'futurevision',
          templateSource: 'canva:DAHdFRESH01',
          posts: [
            {
              title: 'Pilot From Pack',
              format: 'feed',
              templateId: 'DAHdFRESH01',
              platforms: ['instagram'],
              instagramCaption: 'Learn Python',
              mediaFiles: ['./media/card.png'],
            },
          ],
        }),
      );
      writeFileSync(join(tmpPack, 'media', 'card.png'), Buffer.from([137, 80, 78, 71]));

      expect(() => resolveSafePackPath(tmpPack, '../outside.txt')).toThrow(/Blocked path outside pack/i);
      expect(validateCanvaPackManifest({ templateSource: 'local:futurevision-brand-kit' }, catalogPath, usedPath).ok).toBe(false);
      expect(validateCanvaPackManifest({ templateSource: 'canva:DAFF0SZaqck' }, catalogPath, usedPath).ok).toBe(false);
      expect(validateCanvaPackManifest({ templateSource: 'canva:DAHdOLD0001' }, catalogPath, usedPath).ok).toBe(false);

      const badPack = mkdtempSync(join(tmpdir(), 'bs-bad-pack-'));
      writeFileSync(
        join(badPack, 'social-pack.json'),
        JSON.stringify({ brandId: 'futurevision', templateSource: 'local:futurevision-brand-kit', posts: [] }),
      );

      const server = createCliBridgeServer({
        detectAvailableProviders: () => ['codex'],
        resolveProvider: () => 'codex',
        canvaCatalogPath: catalogPath,
        usedTemplatesPath: usedPath,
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

      // Second pack trying to reuse the already consumed template ID must be rejected
      const reusedPack = mkdtempSync(join(tmpdir(), 'bs-reuse-pack-'));
      writeFileSync(
        join(reusedPack, 'social-pack.json'),
        JSON.stringify({
          brandId: 'futurevision',
          templateSource: 'canva:DAHdFRESH01',
          posts: [],
        }),
      );
      const reusedRes = await fetch(`${base}/load-pack`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({ packDir: reusedPack }),
      });
      expect(reusedRes.status).toBe(400);
      rmSync(reusedPack, { recursive: true, force: true });

      const binRes = await fetch(`${base}/load-pack-file`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({ packDir: tmpPack, file: './media/card.png' }),
      });
      expect(binRes.status).toBe(200);
      expect(binRes.headers.get('content-type')).toBe('image/png');
    } finally {
      rmSync(tmpPack, { recursive: true, force: true });
      rmSync(tmpMeta, { recursive: true, force: true });
    }
  });

  it.skipIf(!HAS_NERDIT_PLUGIN)('runs NERDIT social-craft hook & caption checks', async () => {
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
  });

  it('orchestrates full plugin pack jobs via /generate-plugin-pack', async () => {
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
      expect(resolvePathAProvider(['other'])).toBeNull();
      expect(resolvePathAProvider(['codex'])).toBe('codex');
      expect(resolvePathAProvider(['codex', 'claude'])).toBe('claude');

      const jobsDir = join(tmpPacksRoot, '.jobs');
      const catalogPath = join(tmpPacksRoot, 'canva-template-catalog.md');
      writeFileSync(catalogPath, '| 2026-12-10 | DAHdFRESH02 | fresh template |\n');
      const server = createCliBridgeServer({
        detectAvailableProviders: () => ['claude'],
        resolveProvider: () => 'claude',
        resolvePathAProvider: () => 'claude',
        checkCanvaConnected: async () => true,
        packsRoot: tmpPacksRoot,
        jobsDir,
        canvaCatalogPath: catalogPath,
        usedTemplatesPath: join(jobsDir, 'used-canva-templates.json'),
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
              templateSource: 'canva:DAHdFRESH02',
              posts: [
                {
                  title: 'Build 3 Python AI Projects in Surat',
                  format: 'reel',
                  templateId: 'DAHdFRESH02',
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

      expect(buildPluginPackJobPrompt({ brandId: 'nerdit', packDir: tmpPacksRoot, includeArticle: true })).toContain(
        'article-cover.png',
      );
      expect(
        buildArticleIllustratePrompt({
          brandId: 'nerdit',
          brandName: 'NERDIT',
          title: 'FastAPI Guide',
          markdown: '# FastAPI Guide\n\n## Routing Flow\n\nStep details.',
        }),
      ).toContain('nerdit-article-illustrator');
    } finally {
      rmSync(tmpPacksRoot, { recursive: true, force: true });
    }
  });

  it('Make pictures (/illustrate-article) asks for animated specs, retries once when fewer than 2 pass, and never invents a chart (fix 53)', async () => {
    const tmpPacks = mkdtempSync(join(tmpdir(), 'bs-illus-'));
    try {
      const motionFile = (n: number, style: string) => ({
        file: `motion-${n}.gif`,
        relPath: `./motion/motion-${n}.gif`,
        still: `./motion/motion-${n}.png`,
        style,
        caption: 'A caption.',
        anchorHeading: '## Routing Flow',
        position: 'after',
      });
      const renderMock = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, visualFiles: [motionFile(1, 'journey')], refused: [{ id: 'motion-2', reason: "not in the article text: '42'" }] })
        .mockResolvedValueOnce({ ok: true, visualFiles: [motionFile(1, 'journey'), motionFile(2, 'chart')], refused: [] });
      const prompts: string[] = [];
      const server = createCliBridgeServer({
        packsRoot: tmpPacks,
        detectAvailableProviders: () => ['codex'],
        resolveProvider: () => 'codex',
        executeLocalCliPrompt: async (_p: string, prompt: string) => {
          prompts.push(prompt);
          return JSON.stringify({ motions: [{ v: 1, style: 'journey' }, { v: 1, style: 'chart' }] });
        },
        renderArticleMotions: renderMock,
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const body = JSON.stringify({
        brandId: 'nerdit',
        brandName: 'NERDIT',
        title: 'FastAPI Guide',
        markdown: '# FastAPI Guide\n\n## Routing Flow\n\nTyped requests\n\n## Benchmarks\n\nMetrics',
      });
      const res = await fetch(`${base}/illustrate-article`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      const json = (await res.json()) as { ok: boolean; visualFiles: Array<{ style: string }> };
      expect(res.status).toBe(200);
      expect(json.ok).toBe(true);
      expect(json.visualFiles.map((v) => v.style)).toEqual(['journey', 'chart']);
      expect(renderMock).toHaveBeenCalledTimes(2);
      expect(prompts).toHaveLength(2);
      expect(prompts[0]).toMatch(/"motions"/);
      expect(prompts[1]).toMatch(/not in the article text: '42'/);

      // The CLI answers with no usable specs twice: no made-up chart, a plain error instead.
      const emptyServer = createCliBridgeServer({
        packsRoot: tmpPacks,
        detectAvailableProviders: () => ['codex'],
        resolveProvider: () => 'codex',
        executeLocalCliPrompt: async () => 'not json',
        renderArticleMotions: vi.fn().mockResolvedValue({ ok: false, visualFiles: [], refused: [] }),
      });
      servers.push(emptyServer);
      await new Promise<void>((resolve) => emptyServer.listen(0, '127.0.0.1', () => resolve()));
      const base2 = `http://127.0.0.1:${(emptyServer.address() as AddressInfo).port}`;
      const res2 = await fetch(`${base2}/illustrate-article`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      const json2 = (await res2.json()) as { ok: boolean; error?: string; visualFiles: unknown[] };
      expect(res2.status).toBe(422);
      expect(json2.ok).toBe(false);
      expect(json2.visualFiles).toEqual([]);
      expect(json2.error).toMatch(/at least 2/);
    } finally {
      rmSync(tmpPacks, { recursive: true, force: true });
    }
  });

  it('Write with AI (/draft-article) records the writer\'s animated specs with the article and passes the brand colours (fix 53)', async () => {
    const tmpPacks = mkdtempSync(join(tmpdir(), 'bs-draft-'));
    try {
      const renderMock = vi.fn().mockResolvedValue({
        ok: true,
        visualFiles: [
          { file: 'motion-1.gif', relPath: './motion/motion-1.gif', still: './motion/motion-1.png', style: 'journey' },
          { file: 'motion-2.gif', relPath: './motion/motion-2.gif', still: './motion/motion-2.png', style: 'data' },
        ],
        refused: [],
      });
      const server = createCliBridgeServer({
        packsRoot: tmpPacks,
        detectAvailableProviders: () => ['claude'],
        resolveProvider: () => 'claude',
        executeLocalCliPrompt: async () =>
          JSON.stringify({ markdown: '# T\n\n## A\n\nText', secondaryKeywords: [], motions: [{ v: 1, style: 'journey' }, { v: 1, style: 'data' }] }),
        renderArticleMotions: renderMock,
        runNerditCraftAudit: async () => ({ ok: true }),
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const res = await fetch(`${base}/draft-article`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId: 'nerdit', brandName: 'NERDIT', title: 'T', colors: { primary: '#003b6c', accent: '#0f766e' } }),
      });
      const json = (await res.json()) as { ok: boolean; markdown: string; visualFiles: unknown[] };
      expect(json.ok).toBe(true);
      expect(json.visualFiles).toHaveLength(2);
      expect(renderMock).toHaveBeenCalledTimes(1);
      expect(renderMock.mock.calls[0][1]).toContain('## A');
      expect(renderMock.mock.calls[0][3]).toEqual({ primary: '#003b6c', accent: '#0f766e' });
    } finally {
      rmSync(tmpPacks, { recursive: true, force: true });
    }
  });

  it('the article prompts ask for animated specs in the motion.md styles with traceable numbers (fix 53)', () => {
    const draft = buildArticleDraftPrompt({ brandId: 'futurevision', brandName: 'Future Vision', title: 'Python Guide' });
    const illus = buildArticleIllustratePrompt({ brandId: 'nerdit', brandName: 'NERDIT', title: 'FastAPI', markdown: '# FastAPI\n\n## A\n\nB' });
    for (const p of [draft, illus]) {
      expect(p).toMatch(/"motions"/);
      for (const style of ['journey', 'data', 'story', 'bands', 'chart']) expect(p).toContain(style);
      expect(p).toMatch(/must appear in the article/i);
      expect(p).not.toMatch(/<svg/);
    }
  });

  it('dispatches local_poster with article slug and canonical URL via /crosspost-article', async () => {
    const captured: Array<{ prompt: string; slug: string; canonicalUrl: string }> = [];
    const server = createCliBridgeServer({
      runLocalPoster: (info: { prompt: string; slug: string; canonicalUrl: string }) => {
        captured.push(info);
      },
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const res = await fetch(`${base}/crosspost-article`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'local_poster',
        websiteCmsType: 'nerdit_firestore',
        slug: 'fastapi-pydantic-guide',
        title: 'Python Backend Architecture with FastAPI & Pydantic',
        canonicalUrl: 'https://nerdit.in/blog/fastapi-pydantic-guide',
      }),
    });
    const json = (await res.json()) as { ok: boolean; mode: string; slug?: string };
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.mode).toBe('local_poster');
    expect(json.slug).toBe('fastapi-pydantic-guide');
    expect(captured).toHaveLength(1);
    expect(captured[0].prompt).toContain('post article fastapi-pydantic-guide');
    expect(captured[0].prompt).toContain('https://nerdit.in/blog/fastapi-pydantic-guide');
  });

  it('refuses local_poster for brands whose website is not NERDIT (fix 47: it posts NerdIT articles only)', async () => {
    const captured: unknown[] = [];
    const server = createCliBridgeServer({ runLocalPoster: (info: unknown) => void captured.push(info) });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const websiteCmsType of ['shopify_blog', undefined]) {
      const res = await fetch(`${base}/crosspost-article`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'local_poster', websiteCmsType, slug: 'fv-guide', canonicalUrl: 'https://fv.example/blog/fv-guide' }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      expect(res.status).toBe(409);
      expect(json.ok).toBe(false);
      expect(json.error).toMatch(/NerdIT/);
    }
    expect(captured).toHaveLength(0);
  });
});

describe('PC daily writer (fix 53)', () => {
  const servers: ReturnType<typeof createCliBridgeServer>[] = [];
  afterEach(async () => {
    for (const s of servers) await new Promise<void>((resolve) => s.close(() => resolve()));
    servers.length = 0;
  });

  it('/writer-token saves a valid token from the app and refuses anything else', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bs-writer-'));
    const tokenPath = join(dir, '.writer-token');
    try {
      const server = createCliBridgeServer({ writerTokenPath: tokenPath });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const good = `bsw_${'a'.repeat(64)}`;
      const ok = await fetch(`${base}/writer-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://fv-brand-studio.web.app' },
        body: JSON.stringify({ token: good }),
      });
      expect(ok.status).toBe(200);
      expect(readFileSync(tokenPath, 'utf8').trim()).toBe(good);
      const bad = await fetch(`${base}/writer-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'not-a-token' }),
      });
      expect(bad.status).toBe(400);
      const foreign = await fetch(`${base}/writer-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
        body: JSON.stringify({ token: `bsw_${'b'.repeat(64)}` }),
      });
      expect(foreign.status).toBe(403);
      expect(readFileSync(tokenPath, 'utf8').trim()).toBe(good);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the daily writer uploads each animated visual and its still, places it, and saves the article with them (fix 53)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bs-dvis-'));
    try {
      mkdirSync(join(dir, 'motion'), { recursive: true });
      writeFileSync(join(dir, 'motion', 'motion-1.gif'), 'GIF89a-one');
      writeFileSync(join(dir, 'motion', 'motion-1.png'), 'png-one');
      writeFileSync(join(dir, 'motion', 'motion-2.gif'), 'GIF89a-two');
      writeFileSync(join(dir, 'motion', 'motion-2.png'), 'png-two');
      const calls: Array<Record<string, unknown>> = [];
      const f = vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        calls.push(body);
        if (body.action === 'bridge-daily-plan') {
          return new Response(JSON.stringify({ ok: true, istDate: '2026-12-12', briefs: [{ brandId: 'nerdit', brandName: 'NERDIT', title: 'T', kind: 'k', targetKeyword: 't' }] }), { status: 200 });
        }
        if (body.action === 'bridge-upload-visual') {
          return new Response(JSON.stringify({ ok: true, url: `https://store.test/${String(body.name)}` }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });
      const out = await runAllEnabledBrands({
        apiUrl: 'https://api.test/brandApi',
        token: `bsw_${'c'.repeat(64)}`,
        fetch: f as never,
        now: new Date('2026-12-12T06:00:00Z'),
        writeArticle: async () => ({
          provider: 'claude',
          markdown: '# T\n\nIntro.\n\n## A\n\nText.\n\n## B\n\nMore.',
          secondaryKeywords: [],
          packDir: dir,
          visualFiles: [
            { relPath: './motion/motion-1.gif', still: './motion/motion-1.png', style: 'journey', caption: 'Flow.', anchorHeading: '## A', position: 'after' },
            { relPath: './motion/motion-2.gif', still: './motion/motion-2.png', style: 'chart', caption: 'Numbers.', anchorHeading: '## B', position: 'after' },
          ],
        }),
        saveFiles: () => undefined,
      });
      expect(out.saved).toEqual(['nerdit']);
      const uploads = calls.filter((c) => c.action === 'bridge-upload-visual');
      expect(uploads.map((u) => [u.name, u.contentType])).toEqual([
        ['nerdit-2026-12-12-motion-1.gif', 'image/gif'],
        ['nerdit-2026-12-12-motion-1.png', 'image/png'],
        ['nerdit-2026-12-12-motion-2.gif', 'image/gif'],
        ['nerdit-2026-12-12-motion-2.png', 'image/png'],
      ]);
      expect(Buffer.from(String(uploads[0].dataBase64), 'base64').toString()).toBe('GIF89a-one');
      const save = calls.find((c) => c.action === 'bridge-save-article') as Record<string, unknown>;
      // Owner 2026-12-14: the article records which PC tool wrote it.
      expect(save.generatedBy).toBe('claude');
      expect(String(save.markdown)).toContain('## A\n\n![Flow.](https://store.test/nerdit-2026-12-12-motion-1.gif)');
      expect(save.motionVisuals).toEqual([
        { gif: 'https://store.test/nerdit-2026-12-12-motion-1.gif', png: 'https://store.test/nerdit-2026-12-12-motion-1.png', style: 'journey', caption: 'Flow.' },
        { gif: 'https://store.test/nerdit-2026-12-12-motion-2.gif', png: 'https://store.test/nerdit-2026-12-12-motion-2.png', style: 'chart', caption: 'Numbers.' },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('--all-enabled writes every planned brand and saves each to Brand Studio with the token', async () => {
    const calls: Array<{ action: string; token: string | null; body: Record<string, unknown> }> = [];
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      const token = new Headers(init.headers).get('X-Brand-Bridge-Token');
      calls.push({ action: String(body.action), token, body });
      if (body.action === 'bridge-daily-plan') {
        return new Response(JSON.stringify({
          ok: true,
          istDate: '2026-12-12',
          briefs: [
            { brandId: 'futurevision', brandName: 'FV', industry: 'IT', title: 'Power BI Roadmap', kind: 'career roadmap', targetKeyword: 'power bi', minWords: 600, maxWords: 1400 },
            { brandId: 'nerdit', brandName: 'NERDIT', industry: 'Tech', title: 'FastAPI Guide', kind: 'career roadmap', targetKeyword: 'fastapi', minWords: 600, maxWords: 1400 },
          ],
        }), { status: 200 });
      }
      if (body.brandId === 'nerdit') return new Response(JSON.stringify({ ok: false, error: 'Too short' }), { status: 422 });
      return new Response(JSON.stringify({ ok: true, articleId: 'art-daily-futurevision-20261212' }), { status: 200 });
    });
    const out = await runAllEnabledBrands({
      apiUrl: 'https://example.test/brandApi',
      token: 'bsw_x',
      fetch: f as never,
      writeArticle: async (brief: { title: string }) => ({ markdown: `# ${brief.title}\n\nbody`, secondaryKeywords: ['a'], provider: 'claude' }),
      saveFiles: () => undefined,
      now: IST('11:05'),
    });
    // Activity log (2026-12-17): the AI writer's call and return for each brand, with no article text.
    const activity = calls.filter((c) => c.action === 'bridge-activity');
    expect(activity.map((c) => [c.body.brandId, (c.body.items as Array<{ step: string }>)[0].step])).toEqual([
      ['futurevision', 'call'],
      ['futurevision', 'return'],
      ['nerdit', 'call'],
      ['nerdit', 'return'],
    ]);
    expect(JSON.stringify(activity)).not.toContain('Power BI Roadmap');
    const main = calls.filter((c) => c.action !== 'bridge-activity');
    // Fix 53: a brand that fails is reported, so the 13:00 offline mail can count it.
    expect(main.map((c) => c.action)).toEqual(['bridge-daily-plan', 'bridge-save-article', 'bridge-save-article', 'bridge-writer-failed']);
    expect(main[3].body).toMatchObject({ brandId: 'nerdit', error: 'Too short' });
    expect(calls.every((c) => c.token === 'bsw_x')).toBe(true);
    expect(main[1].body).toMatchObject({ brandId: 'futurevision', title: 'Power BI Roadmap', markdown: '# Power BI Roadmap\n\nbody' });
    expect(out.saved).toEqual(['futurevision']);
    expect(main[3].body).toMatchObject({ stage: 'save', tool: 'claude' });
    expect(out.failed).toEqual([{ brandId: 'nerdit', error: 'Too short', stage: 'save', tool: 'claude' }]);
  });

  it('the AI tool that failed last is named on the error', async () => {
    const runCli = vi.fn(async (p: string) => {
      throw new Error(p === 'gemini' ? 'Error authenticating: IneligibleTierError: This client is no longer supported for Gemini Code Assist for individuals.' : 'quota exceeded');
    });
    const err = await runCliWithLimitFallback({ provider: 'claude', availableProviders: ['claude', 'gemini'], prompt: 'x', runCli }).catch((e: unknown) => e);
    expect(runCli).toHaveBeenCalledTimes(2);
    expect((err as { provider?: string }).provider).toBe('gemini');
  });

  it('a failed AI tool is reported with its name, without the colour warning, cut at a word', async () => {
    const calls: Array<{ action: string; body: Record<string, unknown> }> = [];
    const f = vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      calls.push({ action: body.action, body });
      if (body.action === 'bridge-daily-plan') {
        return new Response(
          JSON.stringify({
            ok: true,
            istDate: '2026-12-17',
            briefs: [{ brandId: 'nerdit', brandName: 'NERDIT', industry: 'Tech', title: 'FastAPI Guide', kind: 'career roadmap', targetKeyword: 'fastapi', minWords: 600, maxWords: 1400 }],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const geminiErr = Object.assign(
      new Error(
        'Warning: 256-color support not detected. Using a terminal with at least 256-color support is recommended for a better visual experience.\nError authenticating: IneligibleTierError: This client is no longer supported for Gemini Code Assist for individuals.',
      ),
      { provider: 'gemini' },
    );
    await runAllEnabledBrands({
      apiUrl: 'https://example.test/brandApi',
      token: 'bsw_x',
      fetch: f as never,
      writeArticle: async () => {
        throw geminiErr;
      },
      saveFiles: () => undefined,
      now: IST('11:05'),
    });
    const report = calls.find((c) => c.action === 'bridge-writer-failed');
    expect(report?.body).toMatchObject({
      brandId: 'nerdit',
      stage: 'write',
      tool: 'gemini',
      error: 'Error authenticating: IneligibleTierError: This client is no longer supported for Gemini Code Assist for individuals.',
    });
    expect(cleanWriterErrorText(`x ${'word '.repeat(300)}`, 50)).toMatch(/^x word( word)*…$/);
  });

  it('--all-enabled without a token says how to connect, and writes nothing', async () => {
    await expect(
      runAllEnabledBrands({ apiUrl: 'https://example.test/brandApi', token: '', fetch: vi.fn() as never, writeArticle: vi.fn(), saveFiles: vi.fn(), now: IST('12:00') }),
    ).rejects.toThrow(/Connect PC daily writer/);
  });
});

describe('PC hours (fix 55)', () => {
  const servers: ReturnType<typeof createCliBridgeServer>[] = [];
  afterEach(async () => {
    for (const s of servers) await new Promise<void>((resolve) => s.close(() => resolve()));
    servers.length = 0;
  });

  it('insidePcHours is false at 10:59 and 20:00, true at 11:00 and 19:59 IST', () => {
    expect(insidePcHours(IST('10:59'))).toBe(false);
    expect(insidePcHours(IST('11:00'))).toBe(true);
    expect(insidePcHours(IST('19:59'))).toBe(true);
    expect(insidePcHours(IST('20:00'))).toBe(false);
  });

  it('the article prompt names only the brand\'s own courses from the brief (fix 53)', async () => {
    const { buildArticleDraftPrompt } = await import('../src/runner.mjs');
    expect(buildArticleDraftPrompt({ brandName: 'FV', courses: ['Python Pro', 'Power BI'] })).toMatch(/Courses to link[^\n]*Python Pro, Power BI/);
  });

  it('a job queued at 22:00 IST starts at 11:00 IST the next morning', () => {
    expect(nextPcWindowStart(IST('22:00')).toISOString()).toBe(IST('11:00', '2026-12-13').toISOString());
    expect(nextPcWindowStart(IST('09:30')).toISOString()).toBe(IST('11:00').toISOString());
    expect(nextPcWindowStart(IST('12:00')).toISOString()).toBe(IST('12:00').toISOString());
  });

  it('the daily writer skips itself outside PC hours unless started by hand', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, istDate: '2026-12-12', briefs: [] }), { status: 200 }));
    const base = { apiUrl: 'https://example.test/brandApi', token: 'bsw_x', fetch: f as never, writeArticle: vi.fn(), saveFiles: vi.fn() };
    await expect(runAllEnabledBrands({ ...base, now: IST('21:00') })).resolves.toMatchObject({ skipped: expect.stringMatching(/Outside PC hours/) });
    expect(f).not.toHaveBeenCalled();
    await expect(runAllEnabledBrands({ ...base, now: IST('21:00'), manual: true })).resolves.toMatchObject({ saved: [], failed: [] });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('an automatic Local Poster start outside PC hours stays queued; started by hand at 21:00 it runs', async () => {
    const runLocalPoster = vi.fn();
    const server = createCliBridgeServer({ runLocalPoster, now: () => IST('21:00') });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (body: Record<string, unknown>) =>
      fetch(`${base}/crosspost-article`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const auto = await post({ mode: 'local_poster', websiteCmsType: 'nerdit_firestore', slug: 'a', trigger: 'auto' });
    expect(auto.status).toBe(409);
    expect(await auto.json()).toMatchObject({ queued: true, error: expect.stringMatching(/11:00/) });
    expect(runLocalPoster).not.toHaveBeenCalled();
    const byHand = await post({ mode: 'local_poster', websiteCmsType: 'nerdit_firestore', slug: 'a' });
    expect(byHand.status).toBe(200);
    expect(runLocalPoster).toHaveBeenCalledTimes(1);
  });
});

describe('Path A Canva job prompt (fixes 41, 42)', () => {
  const base = { brandId: 'futurevision', brandName: 'FV', industry: 'IT', packDir: 'C:/packs/x', topicPrompt: 'Python' };

  it('sends Claude to a fresh gallery template in Chrome, never to the owner\'s own designs (fix 41)', async () => {
    const { buildPluginPackJobPrompt } = await import('../src/runner.mjs');
    const prompt = buildPluginPackJobPrompt({ ...base, postCount: 2 });
    expect(prompt).toContain('canva.com/templates');
    expect(prompt).toMatch(/Customize this template/);
    expect(prompt).toMatch(/one fresh gallery template per design/i);
    expect(prompt).toMatch(/Never `copy-design` one of the owner's own designs/);
    expect(prompt).not.toMatch(/search-designs` -> `copy-design`/);
    expect(prompt).not.toMatch(/Do NOT open Chrome/i);
  });

  it('a cover-only job asks for one 16:9 1600x900 cover and no social posts (fix 42)', async () => {
    const { buildPluginPackJobPrompt } = await import('../src/runner.mjs');
    const prompt = buildPluginPackJobPrompt({ ...base, coverOnly: true, postCount: 1, articleTitle: 'Power BI Roadmap' });
    expect(prompt).toMatch(/ONE 16:9 blog cover/);
    expect(prompt).toMatch(/1600x900/);
    expect(prompt).toMatch(/No social posts/);
    expect(prompt).toContain('"cover":{"file":"./media/article-cover.png"');
    expect(prompt).toContain('"templateSource":"canva:DA..."');
    expect(prompt).not.toMatch(/Requested Count: \d+ posts/);
  });
});

describe('wait for Canva (fix 53 part 5)', () => {
  it('reads the Canva connector state from `claude mcp list`', () => {
    const ok = 'claude.ai Canva: https://mcp.canva.com/mcp - \u2714 Connected\nplugin:canva:canva: https://mcp.canva.com/mcp (HTTP) - ! Needs authentication';
    expect(parseCanvaMcpStatus(ok)).toBe(true);
    expect(parseCanvaMcpStatus('claude.ai Canva: https://mcp.canva.com/mcp - ! Needs authentication')).toBe(false);
    expect(parseCanvaMcpStatus('claude.ai Gmail: https://x - \u2714 Connected')).toBe(false);
    expect(parseCanvaMcpStatus('')).toBe(false);
  });

  it('a Canva job with Canva not connected stops before any work and answers waitingForCanva', async () => {
    const tmpPacksRoot = mkdtempSync(join(tmpdir(), 'bs-canva-wait-'));
    const runJob = vi.fn(async () => '{"ok":true}');
    const server = createCliBridgeServer({
      detectAvailableProviders: () => ['claude'],
      resolveProvider: () => 'claude',
      resolvePathAProvider: () => 'claude',
      checkCanvaConnected: async () => false,
      packsRoot: tmpPacksRoot,
      jobsDir: join(tmpPacksRoot, '.jobs'),
      executeWorkspaceCliJob: runJob,
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const res = await fetch(`${base}/generate-plugin-pack`, {
        method: 'POST',
        headers: { Origin: 'https://fv-brand-studio.web.app', 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId: 'futurevision', topicPrompt: 'Cover', postCount: 1, coverOnly: true }),
      });
      const data = (await res.json()) as { ok: boolean; waitingForCanva?: boolean; error?: string };
      expect(res.status).toBe(409);
      expect(data.ok).toBe(false);
      expect(data.waitingForCanva).toBe(true);
      expect(data.error).toMatch(/Canva is not connected on the PC/);
      expect(runJob).not.toHaveBeenCalled();
      expect(readdirSync(tmpPacksRoot).filter((f) => f !== '.jobs')).toEqual([]);

      const st = await fetch(`${base}/canva-status`, { headers: { Origin: 'https://fv-brand-studio.web.app' } });
      expect(await st.json()).toMatchObject({ ok: true, canvaConnected: false });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(tmpPacksRoot, { recursive: true, force: true });
    }
  });
});

describe('PC-on signal and job queue (fix 53 part 6)', () => {
  const fakeCall = (answers: Record<string, unknown>) => {
    const calls: Record<string, unknown>[] = [];
    const call = async (body: Record<string, unknown>) => {
      calls.push(body);
      return { res: { ok: true, status: 200 }, json: answers[String(body.action)] ?? { ok: true } };
    };
    return { call, calls };
  };

  it('the heartbeat sends the version, the providers and the Canva state, and nothing else', async () => {
    const { call, calls } = fakeCall({});
    await sendHeartbeat({ call, providers: () => ['claude', 'codex'], canvaConnected: async () => true, version: '0.1.0' });
    expect(calls).toEqual([{ action: 'bridge-heartbeat', bridgeVersion: '0.1.0', providers: ['claude', 'codex'], canvaConnected: true }]);
  });

  it('the PC key is read on every call, so a key saved after start works at once (owner 2026-12-14)', async () => {
    let key = 'bsw_old';
    const seen: string[] = [];
    const f = vi.fn(async (_url: string, init: { headers: Record<string, string> }) => {
      seen.push(init.headers['X-Brand-Bridge-Token']);
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response;
    });
    const call = makePcCall({ apiUrl: 'https://api.test', token: () => key, fetch: f as unknown as typeof fetch });
    await call({ action: 'bridge-heartbeat' });
    key = 'bsw_new';
    await call({ action: 'bridge-heartbeat' });
    expect(seen).toEqual(['bsw_old', 'bsw_new']);
    // a plain string still works
    const fixed = makePcCall({ apiUrl: 'https://api.test', token: 'bsw_fixed', fetch: f as unknown as typeof fetch });
    await fixed({ action: 'x' });
    expect(seen.at(-1)).toBe('bsw_fixed');
  });

  it('a refused heartbeat or job poll throws its reason, so startPcLink logs it (owner 2026-12-14)', async () => {
    const call = async () => ({ res: { ok: false, status: 403 }, json: { ok: false, error: 'PC writer token is not valid.' } });
    await expect(sendHeartbeat({ call, providers: () => [], canvaConnected: async () => true, version: '0.1.0' })).rejects.toThrow(
      'PC writer token is not valid.',
    );
    await expect(runPcJobOnce({ call, routines: {} })).rejects.toThrow('PC writer token is not valid.');
  });

  it('a claimed job runs its own routine once and is reported done with its result', async () => {
    const { call, calls } = fakeCall({ 'pc-jobs-next': { ok: true, job: { id: 'pcj-cover-art-1', type: 'cover', brandId: 'futurevision', input: { articleId: 'art-1' } } } });
    const cover = vi.fn(async () => ({ coverUrl: 'https://x/c.png' }));
    const ran = await runPcJobOnce({ call, routines: { cover } });
    expect(ran).toBe('pcj-cover-art-1');
    expect(cover).toHaveBeenCalledTimes(1);
    expect(cover.mock.calls[0][0]).toMatchObject({ brandId: 'futurevision', input: { articleId: 'art-1' } });
    expect(calls.at(-1)).toEqual({ action: 'pc-job-done', jobId: 'pcj-cover-art-1', result: { coverUrl: 'https://x/c.png' } });
  });

  it('a type with no routine, or a failing routine, is reported as failed; no job means no call', async () => {
    const unknown = fakeCall({ 'pc-jobs-next': { ok: true, job: { id: 'pcj-x', type: 'write_post', brandId: 'b', input: {} } } });
    await runPcJobOnce({ call: unknown.call, routines: {} });
    expect(unknown.calls.at(-1)).toMatchObject({ action: 'pc-job-done', jobId: 'pcj-x', error: expect.stringMatching(/write_post/) });

    const failing = fakeCall({ 'pc-jobs-next': { ok: true, job: { id: 'pcj-y', type: 'cover', brandId: 'b', input: {} } } });
    await runPcJobOnce({ call: failing.call, routines: { cover: async () => { throw new Error('Canva is not connected'); } } });
    expect(failing.calls.at(-1)).toMatchObject({ action: 'pc-job-done', jobId: 'pcj-y', error: 'Canva is not connected' });

    const empty = fakeCall({ 'pc-jobs-next': { ok: true, job: null } });
    expect(await runPcJobOnce({ call: empty.call, routines: {} })).toBeNull();
    expect(empty.calls).toHaveLength(1);
  });
});

describe('AI cover routine (owner 2026-12-14)', () => {
  const fakeCall = () => {
    const calls: Record<string, unknown>[] = [];
    const call = async (body: Record<string, unknown>) => {
      calls.push(body);
      const json = body.action === 'bridge-upload-visual' ? { ok: true, url: 'https://x/cover.png' } : { ok: true };
      return { res: { ok: true, status: 200 }, json };
    };
    return { call, calls };
  };

  it('maker ai: makes the cover with makeAiCover, never the Canva pack job, and attaches it with maker ai', async () => {
    const packsRoot = mkdtempSync(join(tmpdir(), 'bs-aicov-'));
    try {
      const { call, calls } = fakeCall();
      const f = vi.fn();
      const makeAiCover = vi.fn(async ({ packDir }: { packDir: string }) => {
        mkdirSync(join(packDir, 'media'), { recursive: true });
        writeFileSync(join(packDir, 'media', 'article-cover.png'), 'png');
        writeFileSync(join(packDir, 'social-pack.json'), JSON.stringify({ maker: 'ai', posts: [], cover: { file: './media/article-cover.png' } }));
        return { file: './media/article-cover.png' };
      });
      const routine = makeCoverRoutine({ call, localBase: 'http://127.0.0.1:1', fetch: f as unknown as typeof fetch, makeAiCover, packsRoot });
      const out = await routine({ brandId: 'futurevision', input: { articleId: 'art-1', title: 'Python basics', maker: 'ai' } });
      expect(f).not.toHaveBeenCalled();
      expect(makeAiCover).toHaveBeenCalledTimes(1);
      expect(makeAiCover.mock.calls[0][0]).toMatchObject({ title: 'Python basics', brandId: 'futurevision' });
      expect(calls.map((c) => c.action)).toEqual(['bridge-upload-visual', 'bridge-attach-cover']);
      expect(calls[1]).toEqual({ action: 'bridge-attach-cover', articleId: 'art-1', url: 'https://x/cover.png', maker: 'ai' });
      expect(out).toEqual({ coverUrl: 'https://x/cover.png', maker: 'ai' });
    } finally {
      rmSync(packsRoot, { recursive: true, force: true });
    }
  });

  it('maker canva (or none): the Canva pack job runs as before and makeAiCover is never called', async () => {
    const packDir = mkdtempSync(join(tmpdir(), 'bs-cvcov-'));
    try {
      mkdirSync(join(packDir, 'media'), { recursive: true });
      writeFileSync(join(packDir, 'media', 'article-cover.png'), 'png');
      writeFileSync(join(packDir, 'social-pack.json'), JSON.stringify({ cover: { file: './media/article-cover.png' } }));
      const { call, calls } = fakeCall();
      const f = vi.fn(async (url: string) => {
        const body = url.endsWith('/generate-plugin-pack') ? { ok: true, jobId: 'j1', packDir } : { job: { status: 'completed', packDir } };
        return { ok: true, json: async () => body } as unknown as Response;
      });
      const makeAiCover = vi.fn();
      const routine = makeCoverRoutine({ call, localBase: 'http://b', fetch: f as unknown as typeof fetch, sleep: async () => {}, makeAiCover });
      await routine({ brandId: 'nerdit', input: { articleId: 'art-2', title: 'Hello' } });
      expect(makeAiCover).not.toHaveBeenCalled();
      expect(f.mock.calls[0][0]).toBe('http://b/generate-plugin-pack');
      expect(calls.at(-1)).toEqual({ action: 'bridge-attach-cover', articleId: 'art-2', url: 'https://x/cover.png', maker: 'canva' });
    } finally {
      rmSync(packDir, { recursive: true, force: true });
    }
  });
});

describe('daily post design routine (owner 2026-12-14)', () => {
  const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const writePack = (dir: string) => {
    mkdirSync(join(dir, 'media'), { recursive: true });
    writeFileSync(join(dir, 'media', 'slide-1.png'), PNG_BYTES);
    writeFileSync(join(dir, 'media', 'reel.mp4'), Buffer.from('....ftypisom'));
    writeFileSync(
      join(dir, 'social-pack.json'),
      JSON.stringify({ posts: [{ mediaFiles: ['./media/slide-1.png', './media/reel.mp4'], instagramCaption: 'IG', facebookText: 'FB', linkedinText: 'LI' }] }),
    );
  };
  const fakeCall = () => {
    const calls: Record<string, unknown>[] = [];
    let n = 0;
    const call = async (body: Record<string, unknown>) => {
      calls.push(body);
      const json =
        body.action === 'bridge-upload-visual'
          ? { ok: true, url: `https://x/m${++n}` }
          : body.action === 'bridge-save-post'
            ? { ok: true, postId: 'post-9' }
            : { ok: true };
      return { res: { ok: true, status: 200 }, json };
    };
    return { call, calls };
  };
  const input = { requestId: 'dr-a', topic: 'Python tips', format: 'carousel', source: 'daily_post' };

  it('fresh request: one Canva pack job, then record-pack, uploads, save-post', async () => {
    const packDir = mkdtempSync(join(tmpdir(), 'bs-dp-'));
    try {
      writePack(packDir);
      const { call, calls } = fakeCall();
      const f = vi.fn(async (url: string, _init?: { body?: string }) => {
        const body = url.endsWith('/generate-plugin-pack') ? { ok: true, jobId: 'j1', packDir } : { job: { status: 'completed', packDir } };
        return { ok: true, json: async () => body } as unknown as Response;
      });
      const routine = makeDesignRoutine({ call, localBase: 'http://b', fetch: f as unknown as typeof fetch, sleep: async () => {} });
      const out = await routine({ brandId: 'futurevision', input, jobId: 'pcj-1' });
      const packCalls = f.mock.calls.filter((c) => String(c[0]).endsWith('/generate-plugin-pack'));
      expect(packCalls).toHaveLength(1);
      expect(JSON.parse(String(packCalls[0][1]?.body))).toEqual({ brandId: 'futurevision', topicPrompt: 'Python tips', postCount: 1, format: 'carousel' });
      expect(calls.map((c) => c.action)).toEqual(['bridge-record-pack', 'bridge-upload-visual', 'bridge-upload-visual', 'bridge-save-post']);
      expect(calls[0]).toMatchObject({ requestId: 'dr-a', jobId: 'pcj-1', packDir, files: ['./media/slide-1.png', './media/reel.mp4'] });
      expect(calls[1]).toMatchObject({ purpose: 'post', contentType: 'image/png' });
      expect(calls[2]).toMatchObject({ purpose: 'post', contentType: 'video/mp4' });
      expect(calls[3]).toEqual({
        action: 'bridge-save-post',
        requestId: 'dr-a',
        jobId: 'pcj-1',
        mediaUrls: ['https://x/m1', 'https://x/m2'],
        captions: { instagramCaption: 'IG', facebookText: 'FB', linkedinText: 'LI' },
        provider: 'gemini',
      });
      expect(out).toEqual({ postId: 'post-9' });
    } finally {
      rmSync(packDir, { recursive: true, force: true });
    }
  });

  it('rerun with a recorded pack: never makes it again, only uploads and saves', async () => {
    const packDir = mkdtempSync(join(tmpdir(), 'bs-dp-'));
    try {
      writePack(packDir);
      const { call, calls } = fakeCall();
      const f = vi.fn();
      const routine = makeDesignRoutine({ call, localBase: 'http://b', fetch: f as unknown as typeof fetch, sleep: async () => {} });
      await routine({ brandId: 'futurevision', input: { ...input, packDir }, jobId: 'pcj-2' });
      expect(f).not.toHaveBeenCalled();
      expect(calls.map((c) => c.action)).toEqual(['bridge-upload-visual', 'bridge-upload-visual', 'bridge-save-post']);
    } finally {
      rmSync(packDir, { recursive: true, force: true });
    }
  });

  it('a recorded pack that is gone throws and is never re-made', async () => {
    const { call, calls } = fakeCall();
    const f = vi.fn();
    const routine = makeDesignRoutine({ call, localBase: 'http://b', fetch: f as unknown as typeof fetch, sleep: async () => {} });
    await expect(routine({ brandId: 'futurevision', input: { ...input, packDir: join(tmpdir(), 'no-such-pack-xyz') }, jobId: 'pcj-3' })).rejects.toThrow(
      'The recorded pack is gone',
    );
    expect(f).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
});

describe('Path A claude args on Windows (owner 2026-12-14)', () => {
  it('the tool list stays ONE argument through the Windows shell (quoted), as-is elsewhere', () => {
    const win = pathAClaudeArgs(true);
    const i = win.indexOf('--allowedTools');
    expect(win[i + 1]).toBe('"Write,Edit,Read,Bash(python *),Bash(ffmpeg *),mcp__claude_ai_Canva__*,mcp__claude-in-chrome__*,mcp__plugin_browser-use_browser-use__*"');
    // what cmd.exe gets: args joined by spaces; the quoted value must not split at "python *)"
    expect(win.join(' ')).toContain('--allowedTools "Write,Edit,Read,Bash(python *),Bash(ffmpeg *)');
    const nix = pathAClaudeArgs(false);
    expect(nix[nix.indexOf('--allowedTools') + 1]).toBe('Write,Edit,Read,Bash(python *),Bash(ffmpeg *),mcp__claude_ai_Canva__*,mcp__claude-in-chrome__*,mcp__plugin_browser-use_browser-use__*');
  });
});

describe('Chrome control in background Canva jobs (owner 2026-12-14)', () => {
  it('lets the background Claude drive the signed-in Chrome with browser-use (Claude in Chrome is not there in -p runs)', () => {
    expect(PATH_A_ALLOWED_TOOLS).toContain('mcp__plugin_browser-use_browser-use__*');
  });
});

describe('Canva check in the background helper (owner 2026-12-14)', () => {
  it('reads Connected whatever check mark the console prints (headless prints "√", mangled "âˆš")', () => {
    expect(parseCanvaMcpStatus('claude.ai Canva: https://mcp.canva.com/mcp - \u221a Connected')).toBe(true);
    expect(parseCanvaMcpStatus('claude.ai Canva: https://mcp.canva.com/mcp - âˆš Connected')).toBe(true);
    expect(parseCanvaMcpStatus('claude.ai Canva: https://mcp.canva.com/mcp - ✗ Failed to connect')).toBe(false);
    expect(parseCanvaMcpStatus('plugin:canva:canva: https://mcp.canva.com/mcp (HTTP) - ! Needs authentication')).toBe(false);
    expect(parseCanvaMcpStatus('claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - √ Connected')).toBe(false);
    expect(parseCanvaMcpStatus('✓ canva: https://mcp.canva.com/mcp (http) - Connected')).toBe(true);
    expect(parseCanvaMcpStatus('✗ canva: https://mcp.canva.com/mcp (http) - Disconnected')).toBe(false);
    expect(resolvePathAProvider(['codex', 'claude', 'gemini'])).toBe('gemini');
    expect(resolvePathAProvider(['codex', 'claude', 'gemini'], 'claude')).toBe('claude');
  });
});

describe('Token-saving optimizations (#1-#3)', () => {
  it('omits browser-use from allowedTools and defaults model to sonnet when allowBrowserUse is false', () => {
    const win = pathAClaudeArgs(true, { allowBrowserUse: false });
    const toolsIdx = win.indexOf('--allowedTools');
    expect(win[toolsIdx + 1]).not.toContain('browser-use');
    expect(win[toolsIdx + 1]).toContain('mcp__claude_ai_Canva__*');
    const modelIdx = win.indexOf('--model');
    expect(modelIdx).toBeGreaterThan(-1);
    expect(win[modelIdx + 1]).toBe('sonnet');
    expect(pathACodexArgs({ allowBrowserUse: false })).toContain('mcp_servers.browser-use.enabled=false');
    expect(pathACodexArgs({ allowBrowserUse: true })).not.toContain('mcp_servers.browser-use.enabled=false');
  });

  it('creates an empty strict MCP config file for plain-text Claude prompts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'empty-mcp-'));
    try {
      const cfgPath = join(dir, 'nested', 'empty-mcp.json');
      const written = ensureEmptyMcpConfigFile(cfgPath);
      expect(written).toBe(cfgPath);
      expect(JSON.parse(readFileSync(cfgPath, 'utf8'))).toEqual({ mcpServers: {} });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('finds an unused pre-staged DA... template in catalog and skips already-used IDs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'canva-cat-'));
    try {
      const cat = join(dir, 'catalog.md');
      const used = join(dir, 'used.json');
      writeFileSync(
        cat,
        [
          '- `DAHdHistoric00` — Older completed campaign design',
          '- `DAHdUnused11` — Story template **9:16** (reserved for the next post)',
          '- `DAHdUnused22` — Feed poster **4:5** (opened and not used)',
        ].join('\n'),
      );
      writeFileSync(used, JSON.stringify({ DAHdUnused11: { usedAt: '2026-12-15T10:00:00Z' } }));
      expect(findPreStagedCatalogTemplate('4:5', cat, used)).toBe('DAHdUnused22');
      expect(findPreStagedCatalogTemplate('9:16', cat, used)).toBeNull();
      writeFileSync(
        used,
        JSON.stringify({
          DAHdUnused11: { usedAt: '2026-12-15T10:00:00Z' },
          DAHdUnused22: { usedAt: '2026-12-15T10:05:00Z' },
        }),
      );
      expect(findPreStagedCatalogTemplate('4:5', cat, used)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('embeds low-token Canva MCP rules (limit: 5, single edit-design) into plugin pack prompts', () => {
    const prompt = buildPluginPackJobPrompt({
      brandId: 'futurevision',
      brandName: 'Future Vision',
      postCount: 1,
      format: 'reel',
      topicPrompt: 'AI shortcut tip',
    });
    expect(prompt).toContain('limit: 5');
    expect(prompt).toContain('read-design');
    expect(prompt).toContain('edit-design');
  });

  it('detects Canva signed in on Codex or Claude when Gemini Canva MCP is disconnected (auto fallback)', async () => {
    expect(parseCanvaMcpStatus(JSON.stringify([{ name: 'canva', enabled: true, disabled_reason: null, auth_status: 'o_auth' }]))).toBe(true);
    expect(parseCanvaMcpStatus(JSON.stringify([{ name: 'canva', enabled: true, disabled_reason: null, auth_status: 'unsupported' }]))).toBe(false);
    expect(parseCanvaMcpStatus('canva  https://mcp.canva.com/mcp  -  enabled  OAuth')).toBe(true);

    const checker = createCanvaChecker(async (_ms, prov) => prov === 'claude');
    expect(await checker()).toBe(true);
    expect(await checker({ provider: 'gemini' })).toBe(false);
    expect(await checker({ provider: 'claude' })).toBe(true);

    const server = createCliBridgeServer({
      detectAvailableProviders: () => ['gemini', 'codex', 'claude'],
      checkCanvaConnected: async (_ms, prov) => prov === 'codex' || prov === 'claude',
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const port = (server.address() as AddressInfo).port;
      const autoRes = await fetch(`http://127.0.0.1:${port}/canva-status`);
      expect(await autoRes.json()).toMatchObject({ ok: true, canvaConnected: true, provider: 'claude' });
      const gemRes = await fetch(`http://127.0.0.1:${port}/canva-status?provider=gemini`);
      expect(await gemRes.json()).toMatchObject({ ok: true, canvaConnected: false, provider: 'gemini' });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('enforces Hindi voiceover + crisp English slides prompt rules and muxes audio onto exported Reels', async () => {
    const prompt = buildPluginPackJobPrompt({
      brandId: 'futurevision',
      brandName: 'Future Vision',
      postCount: 1,
      format: 'reel',
      topicPrompt: '3 Tally Prime GST Mistakes',
    });
    expect(prompt).toContain('Reels Audio Mode: voiceover');
    expect(prompt).toContain('Hindi Voiceover + Crisp English Slides');
    expect(prompt).toContain('voiceoverScript');

    expect(buildReelVoiceScript({ hook: 'Stop failing GST', voiceoverScript: 'आज टैली की तीन गलतियाँ सीखते हैं।' })).toBe(
      'आज टैली की तीन गलतियाँ सीखते हैं।',
    );
    expect(
      buildReelVoiceScript({
        hook: 'Clean Excel rows',
        instagramCaption: 'Use XLOOKUP cleanly. https://futurevisioncomputers.com #Excel #Surat Link in bio.',
      }),
    ).toBe('Clean Excel rows. Use XLOOKUP cleanly.');

    const packDir = mkdtempSync(join(tmpdir(), 'bs-vox-'));
    try {
      mkdirSync(join(packDir, 'media'), { recursive: true });
      writeFileSync(join(packDir, 'media', 'reel-01.mp4'), 'dummy-mp4');
      const manifest = {
        posts: [
          {
            title: '3 Tally GST Mistakes',
            format: 'reel',
            mediaFiles: ['./media/reel-01.mp4'],
            voiceoverScript: 'टैली प्राइम में तीन बड़ी जीएसटी गलतियाँ।',
          },
        ],
      };
      writeFileSync(join(packDir, 'social-pack.json'), JSON.stringify(manifest));
      const mux = vi.fn(async () => ({ ok: true, voice: 'hi-IN-SwaraNeural', duration: 22, maxVolumeDb: -14.2 }));
      const changed = await ensurePackReelAudio(manifest, packDir, 'futurevision', { mux });
      expect(changed).toBe(true);
      expect(mux).toHaveBeenCalledTimes(1);
      const saved = JSON.parse(readFileSync(join(packDir, 'social-pack.json'), 'utf8'));
      expect(saved.posts[0].audio).toMatchObject({ mode: 'voiceover', lang: 'hi-IN', voice: 'hi-IN-SwaraNeural', hasAudio: true });
    } finally {
      rmSync(packDir, { recursive: true, force: true });
    }
  });

  it('falls back from Claude to Gemini or Codex when Claude hits a token/weekly limit', async () => {
    expect(isProviderLimitError("claude exited with status 1: You've hit your weekly limit · resets Dec 19, 6:30am (Asia/Kolkata)")).toBe(true);
    expect(isProviderLimitError('429 Too Many Requests: quota exceeded')).toBe(true);
    expect(isProviderLimitError('SyntaxError: invalid JSON')).toBe(false);

    const tmpRoot = mkdtempSync(join(tmpdir(), 'bs-limit-'));
    const catalogPath = join(tmpRoot, 'canva-template-catalog.md');
    writeFileSync(catalogPath, '| 2026-12-16 | DAHdFRESH01 | fresh template |\n');
    const seenDraftProviders: string[] = [];
    const seenPackProviders: string[] = [];

    const limiter = (await import('../src/runner.mjs')).createProviderLimiter();
    const health = (await import('../src/providerHealth.mjs')).createProviderHealth();
    const server = createCliBridgeServer({
      detectAvailableProviders: () => ['gemini', 'codex', 'claude'],
      checkCanvaConnected: async (_ms, prov) => prov === 'claude' || prov === 'gemini' || prov === 'codex',
      resolveProvider: () => 'claude',
      resolvePathAProvider: () => 'claude',
      providerLimiter: limiter,
      providerHealth: health,
      packsRoot: tmpRoot,
      jobsDir: join(tmpRoot, '.jobs'),
      canvaCatalogPath: catalogPath,
      usedTemplatesPath: join(tmpRoot, 'used-canva-templates.json'),
      executeLocalCliPrompt: async (provider) => {
        seenDraftProviders.push(provider);
        if (provider === 'claude') {
          throw new Error("claude exited with status 1: You've hit your weekly limit · resets Dec 19");
        }
        return JSON.stringify({
          instagramCaption: 'Hook line',
          facebookText: 'FB copy',
          linkedinText: 'LI copy',
        });
      },
      executeWorkspaceCliJob: async (provider, prompt) => {
        seenPackProviders.push(provider);
        if (provider === 'claude') {
          throw new Error("claude exited with status 1: You've hit your weekly limit · resets Dec 19");
        }
        const m = prompt.match(/Target Output Directory:\s*(.+)/);
        const packDir = m?.[1]?.trim() || '';
        mkdirSync(join(packDir, 'media'), { recursive: true });
        writeFileSync(join(packDir, 'media', 'post-01.png'), 'png');
        writeFileSync(
          join(packDir, 'social-pack.json'),
          JSON.stringify({
            templateSource: 'canva:DAHdFRESH01',
            posts: [
              {
                title: 'Fallback post',
                format: 'feed',
                templateId: 'DAHdFRESH01',
                mediaFiles: ['./media/post-01.png'],
                instagramCaption: 'Hook',
                facebookText: 'FB',
                linkedinText: 'LI',
              },
            ],
          }),
        );
        return '{"ok":true}';
      },
    });

    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const port = (server.address() as AddressInfo).port;

      // 1. Plain-text draft falls back from limited Claude to Gemini
      const draftRes = await fetch(`http://127.0.0.1:${port}/draft-post`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId: 'akruti-sarees', title: 'Test', format: 'feed' }),
      });
      const draftJson = (await draftRes.json()) as { ok: boolean; provider: string };
      expect(draftJson.ok).toBe(true);
      expect(draftJson.provider).toBe('gemini');
      expect(seenDraftProviders).toEqual(['claude', 'gemini']);

      // 2. Canva status skips cooled-down Claude and selects Gemini
      const statusRes = await fetch(`http://127.0.0.1:${port}/canva-status`);
      expect(await statusRes.json()).toMatchObject({ ok: true, canvaConnected: true, provider: 'gemini' });

      // 3. Reset cooldown so /generate-plugin-pack starts on Claude and tests runtime fallback to Gemini
      limiter.reset();
      health.reset();
      const packRes = await fetch(`http://127.0.0.1:${port}/generate-plugin-pack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brandId: 'akruti-sarees', topicPrompt: 'Test fallback', postCount: 1 }),
      });
      const packStart = (await packRes.json()) as { ok: boolean; jobId: string };
      expect(packStart.ok).toBe(true);

      let job: { status: string; provider?: string; error?: string } | undefined;
      for (let i = 0; i < 30; i += 1) {
        await new Promise((r) => setTimeout(r, 30));
        const jr = await fetch(`http://127.0.0.1:${port}/jobs/${encodeURIComponent(packStart.jobId)}`);
        job = ((await jr.json()) as { job: { status: string; provider?: string; error?: string } }).job;
        if (job?.status === 'completed' || job?.status === 'failed') break;
      }
      expect(job?.status).toBe('completed');
      expect(job?.provider).toBe('gemini');
      expect(seenPackProviders).toEqual(['claude', 'gemini']);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('activity log from the PC (owner 2026-12-17)', () => {
  it('reports the Canva call and return for a cover, with ids and time only', async () => {
    const packDir = mkdtempSync(join(tmpdir(), 'bs-act-'));
    try {
      mkdirSync(join(packDir, 'media'), { recursive: true });
      writeFileSync(join(packDir, 'media', 'article-cover.png'), 'png');
      writeFileSync(join(packDir, 'social-pack.json'), JSON.stringify({ cover: { file: './media/article-cover.png' } }));
      const call = async (body: Record<string, unknown>) => ({
        res: { ok: true, status: 200 },
        json: body.action === 'bridge-upload-visual' ? { ok: true, url: 'https://x/c.png' } : { ok: true },
      });
      const f = vi.fn(async (url: string) => {
        const body = url.endsWith('/generate-plugin-pack') ? { ok: true, jobId: 'j1', packDir } : { job: { status: 'completed', packDir } };
        return { ok: true, json: async () => body } as unknown as Response;
      });
      const report = vi.fn();
      const routine = makeCoverRoutine({ call, localBase: 'http://b', fetch: f as unknown as typeof fetch, sleep: async () => {}, report });
      await routine({ brandId: 'nerdit', input: { articleId: 'art-2', title: 'Secret title' }, jobId: 'job-7' });
      expect(report.mock.calls.map((c) => [c[0], c[1].tool, c[1].step, c[1].purpose, c[1].jobId, c[1].articleId])).toEqual([
        ['nerdit', 'canva', 'call', 'cover', 'job-7', 'art-2'],
        ['nerdit', 'canva', 'return', 'cover', 'job-7', 'art-2'],
      ]);
      expect(JSON.stringify(report.mock.calls)).not.toContain('Secret title');
    } finally {
      rmSync(packDir, { recursive: true, force: true });
    }
  });

  it('reports an AI cover failure with the error, and the job still fails', async () => {
    const report = vi.fn();
    const makeAiCover = vi.fn(async () => {
      throw new Error('Gemini quota used up');
    });
    const routine = makeCoverRoutine({ call: vi.fn() as never, localBase: 'http://b', makeAiCover, packsRoot: tmpdir(), report });
    await expect(routine({ brandId: 'futurevision', input: { articleId: 'a1', title: 'T', maker: 'ai' }, jobId: 'j2' })).rejects.toThrow(/quota/);
    expect(report.mock.calls.map((c) => c[1].step)).toEqual(['call', 'fail']);
    expect(report.mock.calls[1][1]).toMatchObject({ tool: 'ai_image', error: 'Gemini quota used up' });
  });

  it('sends one bridge-activity call per step and never throws when the server refuses', async () => {
    const sent: Record<string, unknown>[] = [];
    const warn = vi.fn();
    const report = makeActivityReporter({
      call: async (body: Record<string, unknown>) => {
        sent.push(body);
        return { res: { ok: false, status: 401 }, json: {} };
      },
      log: { warn } as never,
      now: () => Date.parse('2026-12-17T00:00:00Z'),
    });
    report('nerdit', { tool: 'canva', step: 'fail', error: 'x'.repeat(500) });
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ action: 'bridge-activity', brandId: 'nerdit' });
    const item = (sent[0].items as Array<Record<string, unknown>>)[0];
    expect(item).toMatchObject({ tool: 'canva', step: 'fail', at: '2026-12-17T00:00:00.000Z' });
    expect(String(item.error)).toHaveLength(300);
    expect(warn).toHaveBeenCalled();
  });
});

describe('provider health & failure-backoff loop', () => {
  it('tracks failures with exponential cooldowns, demotes unhealthy CLIs, and recovers on success', async () => {
    const { computeProviderBackoffMs, createProviderHealth } = await import('../src/providerHealth.mjs');
    let t = 1_000_000;
    const tmpDir = mkdtempSync(join(tmpdir(), 'bs-health-'));
    const filePath = join(tmpDir, 'provider-health.json');
    try {
      expect(computeProviderBackoffMs(1, true)).toBe(30 * 60_000);
      expect(computeProviderBackoffMs(2, true)).toBe(60 * 60_000);
      expect(computeProviderBackoffMs(1, false)).toBe(0);
      expect(computeProviderBackoffMs(2, false)).toBe(2 * 60_000);

      const h = createProviderHealth({ filePath, now: () => t });
      h.recordSuccess('gemini', 400);
      h.recordFailure('claude', '429 rate limit exceeded', 250);
      expect(h.isCoolingDown('claude')).toBe(true);
      expect(h.orderProviders(['claude', 'gemini', 'codex'])).toEqual(['gemini', 'codex', 'claude']);

      // Persistence check across restarts
      const reloaded = createProviderHealth({ filePath, now: () => t });
      expect(reloaded.isCoolingDown('claude')).toBe(true);
      expect(reloaded.snapshot().gemini).toMatchObject({ status: 'healthy', successes: 1, avgMs: 400 });

      // After cooldown expires and succeeds, claude recovers
      t += 31 * 60_000;
      expect(reloaded.isCoolingDown('claude')).toBe(false);
      reloaded.recordSuccess('claude', 300);
      expect(reloaded.snapshot().claude).toMatchObject({ status: 'healthy', consecutiveFailures: 0, successRatePct: 50 });
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('includes providerHealth in sendHeartbeat payload', async () => {
    const sent: Record<string, unknown>[] = [];
    await sendHeartbeat({
      call: async (body: Record<string, unknown>) => {
        sent.push(body);
        return { res: { ok: true, status: 200 }, json: { ok: true } };
      },
      providers: () => ['gemini', 'claude'],
      canvaConnected: async () => true,
      version: '1.0.0',
      providerHealth: () => ({ gemini: { status: 'healthy', calls: 2, successes: 2, failures: 0, consecutiveFailures: 0, backoffRemainingSec: 0, successRatePct: 100 } }),
    });
    expect(sent[0].action).toBe('bridge-heartbeat');
    expect((sent[0].providerHealth as Record<string, unknown>).gemini).toMatchObject({ status: 'healthy', successRatePct: 100 });
  });
});
