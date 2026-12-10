/**
 * Stage 2 Nightly Article Writer (`brand-studio-app/apps/cli-bridge/src/nightly-articles.mjs`).
 *
 * Runs locally on your PC via Task Scheduler / cron (`npm run nightly-articles`) or manually:
 * 1) Drafts long-form SEO Markdown articles using Codex/Claude/Gemini CLI (`zero API keys`)
 * 2) Audits output against NERDIT social-craft slop checks (`nerdit_craft_bridge.py`)
 * 3) Saves output under `brand-studio-app/packs/nightly-articles/` ready for Articles review & publishing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildArticleDraftPrompt,
  detectAvailableProviders,
  executeLocalCliPrompt,
  parseCliJsonResponse,
  resolveProvider,
  runNerditCraftAudit,
} from './runner.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..', '..', '..');

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key.startsWith('--') && i + 1 < argv.length) {
      args[key.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

const NERDIT_ROTATING_TOPICS = [
  'Python Backend Architecture with FastAPI & Pydantic',
  'SQL Query Tuning & Indexing for Real-World Apps',
  'Agentic AI Tool Calling & Multi-Agent Workflows',
  'Building Production RAG Systems with Hybrid Search',
  'Automated Pytest & CI/CD Pipelines for Python APIs',
  'Dockerizing Python & React Full-Stack Projects',
];

export async function runNightlyArticlesJob(options = {}) {
  const available = detectAvailableProviders();
  const provider = resolveProvider(options.provider || process.env.CLI_PROVIDER, available);
  if (!provider) {
    throw new Error('No local AI CLI found on PATH (install/sign in to codex, claude, or gemini).');
  }

  const requestedBrand = String(options.brand || 'nerdit').toLowerCase();
  const isNerdit = requestedBrand === 'nerdit';
  const defaultTopic = isNerdit
    ? NERDIT_ROTATING_TOPICS[new Date().getUTCDate() % NERDIT_ROTATING_TOPICS.length]
    : 'Complete Python & Agentic AI Roadmap for Students in Surat';

  const briefsPath = options.briefs ? resolve(APP_ROOT, options.briefs) : null;
  const briefs =
    briefsPath && existsSync(briefsPath)
      ? JSON.parse(readFileSync(briefsPath, 'utf8'))
      : [
          {
            brandId: requestedBrand,
            brandName: options.brandName || (isNerdit ? 'NERDIT' : 'Future Vision Computers Institute'),
            industry: options.industry || (isNerdit ? 'Online Tech Learning Platform' : 'IT & AI Career Training'),
            website: options.website || (isNerdit ? 'https://nerdit.in' : 'https://futurevisioncomputers.com'),
            title: options.topic || defaultTopic,
            kind: options.kind || 'career roadmap',
            targetKeyword: options.keyword || (isNerdit ? defaultTopic : 'python agentic ai course surat'),
            minWords: Number(options.minWords) || 650,
            maxWords: Number(options.maxWords) || 1400,
          },
        ];

  const outDir = resolve(APP_ROOT, options.out || 'packs/nightly-articles');
  mkdirSync(outDir, { recursive: true });
  const dateStamp = new Date().toISOString().slice(0, 10);
  const writtenFiles = [];

  for (let i = 0; i < briefs.length; i += 1) {
    const brief = briefs[i];
    const prompt = buildArticleDraftPrompt(brief);
    const raw = await executeLocalCliPrompt(provider, prompt, 180_000);
    const parsed = parseCliJsonResponse(raw);
    const markdown = String(parsed.markdown || '');
    const craft = await runNerditCraftAudit({ articleMarkdown: markdown });

    const slug = String(brief.brandId || 'brand')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-');
    const outFile = resolve(outDir, `${dateStamp}-${slug}-${i + 1}.json`);
    const mdFile = resolve(outDir, `${dateStamp}-${slug}-${i + 1}.md`);

    const record = {
      generatedAt: new Date().toISOString(),
      provider,
      brandId: brief.brandId,
      title: brief.title,
      kind: brief.kind || 'buying guide',
      targetKeyword: brief.targetKeyword || brief.title,
      secondaryKeywords: Array.isArray(parsed.secondaryKeywords) ? parsed.secondaryKeywords : [],
      markdown,
      status: 'proposed',
      scheduledPublishAt: `${dateStamp}T10:00:00+05:30`,
      craftAudit: craft,
    };

    writeFileSync(outFile, JSON.stringify(record, null, 2), 'utf8');
    writeFileSync(mdFile, markdown, 'utf8');
    writtenFiles.push({ outFile, mdFile, title: brief.title, issuesCount: craft?.summary?.totalIssues ?? 0 });
  }

  return { provider, outDir, writtenFiles };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseCliArgs(process.argv.slice(2));
  runNightlyArticlesJob(args)
    .then((summary) => {
      console.log(JSON.stringify({ ok: true, ...summary }, null, 2));
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
