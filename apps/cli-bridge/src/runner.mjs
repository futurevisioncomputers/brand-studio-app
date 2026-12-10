import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = resolve(HERE, '..', '..', '..');
export const WORKSPACE_ROOT = resolve(APP_ROOT, '..');
const CRAFT_BRIDGE_PY = resolve(HERE, 'nerdit_craft_bridge.py');

export const SUPPORTED_PROVIDERS = ['codex', 'claude', 'gemini'];

/** Checks which local AI CLIs exist on PATH (zero paid API keys required). */
export function detectAvailableProviders() {
  const finder = process.platform === 'win32' ? 'where.exe' : 'which';
  return SUPPORTED_PROVIDERS.filter((cmd) => {
    const res = spawnSync(finder, [cmd], { stdio: 'ignore' });
    return res.status === 0;
  });
}

/** Resolves the active local CLI provider from env override or PATH order (`codex` -> `claude` -> `gemini`). */
export function resolveProvider(preferred = process.env.CLI_PROVIDER, available = detectAvailableProviders()) {
  if (preferred && preferred !== 'auto') {
    return available.includes(preferred) ? preferred : null;
  }
  return available[0] ?? null;
}

/** Extracts balanced top-level `{...}` JSON object candidates, respecting string literals and escapes. */
function extractBalancedJsonObjects(text) {
  const candidates = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        candidates.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return candidates;
}

/** Strips optional markdown code fences and parses the first valid JSON object from local CLI output. */
export function parseCliJsonResponse(rawText) {
  const source = String(rawText || '').trim();
  const fencedMatches = Array.from(source.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)).map((m) => m[1]);
  const pools = [...fencedMatches, source];

  let lastError = null;
  for (const pool of pools) {
    for (const candidate of extractBalancedJsonObjects(pool)) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed;
        }
      } catch (err) {
        lastError = err;
      }
    }
  }

  if (lastError) {
    throw lastError;
  }
  throw new Error('Local CLI did not return a JSON object.');
}

export function buildPostDraftPrompt(input) {
  const banned = Array.isArray(input.bannedPhrases) && input.bannedPhrases.length > 0
    ? input.bannedPhrases.join(', ')
    : 'none';
  const maxTags = Number(input.maxHashtags) || 12;

  return [
    'You are drafting high-converting multi-platform social copy using NerdIT Social Craft standards.',
    `Brand: ${input.brandName || 'Brand'} (${input.industry || 'General'})`,
    `Format: ${input.format || 'carousel'}`,
    `Campaign / Post Title: ${input.title || 'New Campaign'}`,
    `Primary CTA: ${input.cta || 'Learn more'}`,
    `Skill Style: ${input.interestSkill || 'clean editorial'}`,
    `Forbidden / Banned Phrases: ${banned}`,
    `Max Hashtags on Instagram: ${maxTags}`,
    '',
    'Craft & Rules:',
    '- Instagram caption: crisp Pattern-Interrupt or Curiosity hook on line 1 (<=125 chars before fold), scannable takeaways, clear CTA, <= ' + maxTags + ' relevant hashtags.',
    '- Avoid generic AI cliché words ("delve", "unlock", "elevate", "unleash", "game-changer", "testament").',
    '- Facebook text: warm conversational community post (distinct wording from Instagram).',
    '- LinkedIn text: insight-led authority post (no emoji walls).',
    '- Never include banned phrases or unverified claims.',
    '',
    'Return ONLY a single valid JSON object (no prose or markdown fences) with exact string keys:',
    '{"instagramCaption":"...","facebookText":"...","linkedinText":"..."}',
  ].join('\n');
}

export function buildArticleDraftPrompt(input) {
  const minWords = Number(input.minWords) || 500;
  const maxWords = Number(input.maxWords) || 1500;
  return [
    'You are writing an authoritative, SEO-structured article draft in Markdown.',
    `Brand: ${input.brandName || 'Brand'} (${input.industry || 'General'})`,
    `Website: ${input.website || 'N/A'}`,
    `Article Title: ${input.title || 'Guide'}`,
    `Article Type: ${input.kind || 'buying guide'}`,
    `Target SEO Keyword: ${input.targetKeyword || input.title || 'guide'}`,
    `Target Word Count: ${minWords} to ${maxWords} words`,
    '',
    'Quality Rules:',
    '- Clear H2/H3 structure, actionable checklists/comparisons, FAQ section, zero fluff or generic AI filler.',
    '',
    'Return ONLY a single valid JSON object (no prose outside JSON) with exact keys:',
    '{"markdown":"# Title\\n\\n...","secondaryKeywords":["kw1","kw2"]}',
  ].join('\n');
}

export function buildAutoCampaignPrompt(input) {
  const count = Math.min(Math.max(Number(input.postCount) || 3, 1), 10);
  const banned = Array.isArray(input.bannedPhrases) && input.bannedPhrases.length > 0
    ? input.bannedPhrases.join(', ')
    : 'none';
  const maxTags = Number(input.maxHashtags) || 12;
  const includeArticle = input.includeArticle !== false;
  const minWords = Number(input.minWords) || 600;

  return [
    'You are Brand Studio Campaign Engine running locally. Generate a complete, approval-ready multi-format campaign.',
    `Brand: ${input.brandName || 'Brand'} (${input.industry || 'General'})`,
    `Website: ${input.website || 'N/A'} | Primary CTA: ${input.cta || 'Learn more'}`,
    `Brief / Topic: ${input.topicPrompt || 'Weekly brand highlights'}`,
    `Count: ${count} distinct social posts (mix carousel, reel, feed), ${includeArticle ? `plus 1 SEO article (${minWords}+ words)` : 'no article'}.`,
    `Reels Audio Mode: ${input.reelAudioMode || 'manual_instagram_music'}`,
    `Forbidden / Banned Phrases: ${banned}`,
    `Max Instagram hashtags: ${maxTags}`,
    '',
    'Rules:',
    '- Each post must have distinct angles across Instagram (<=125-char line-1 hook), Facebook, and LinkedIn.',
    '- For Reel posts when audio mode is manual_instagram_music, include a concrete "manualMusicCue" describing the trending audio style.',
    '- Avoid AI cliché words ("delve", "unlock", "elevate", "unleash", "game-changer").',
    '',
    'Return ONLY a single valid JSON object (no markdown fences) with exact keys:',
    '{"posts":[{"title":"...","format":"carousel|reel|feed","instagramCaption":"...","facebookText":"...","linkedinText":"...","manualMusicCue":"..."}],' +
      (includeArticle
        ? '"article":{"title":"...","kind":"buying guide","targetKeyword":"...","secondaryKeywords":["..."],"markdown":"# ..."}'
        : '"article":null') +
      '}',
  ].join('\n');
}

export function buildPluginPackJobPrompt(input) {
  const count = Math.min(Math.max(Number(input.postCount) || 3, 1), 10);
  const banned = Array.isArray(input.bannedPhrases) && input.bannedPhrases.length > 0
    ? input.bannedPhrases.join(', ')
    : 'none';
  const maxTags = Number(input.maxHashtags) || 12;

  return [
    'You are executing a complete Brand Studio Plugin + NERDIT Social Craft production job.',
    `Brand ID: ${input.brandId || 'futurevision'} (${input.brandName || 'Brand'}, ${input.industry || 'General'})`,
    `Website: ${input.website || 'N/A'} | CTA: ${input.cta || 'Learn more'}`,
    `Campaign Brief: ${input.topicPrompt || 'Weekly brand showcase'}`,
    `Target Output Directory: ${input.packDir}`,
    input.referencePhotosDir ? `Reference Product Photos Folder: ${input.referencePhotosDir}` : '',
    `Requested Count: ${count} posts (mix carousel, reel, feed)`,
    `Reels Audio Mode: ${input.reelAudioMode || 'manual_instagram_music'}`,
    `Forbidden / Banned Phrases: ${banned} | Max IG Hashtags: ${maxTags}`,
    '',
    'Instructions:',
    '1. Follow `brand-studio-plugin/skills/brand-studio/SKILL.md` and `brand-studio-plugin/brands/' + (input.brandId || 'futurevision') + '/` rules.',
    '2. Generate visuals using Canva CLI / fresh Canva templates (or local brand-kit PNG + FFmpeg 1080x1920 MP4 rendering into `./media/` inside the output directory).',
    '3. Validate all hooks and captions with `nerdit-plugin-json-generator/skills/nerdit-social-craft/scripts/` (`hookscore.py`, `fold.py`, `humanize.py`) so hooks pass >=50 and have 0 AI-slop errors.',
    '4. Write valid `social-pack.json` in Target Output Directory with `./media/<file>` paths matching every file saved in `./media/`.',
    'Return JSON summary: {"ok":true,"packDir":"' + String(input.packDir || '').replace(/\\/g, '\\\\') + '","postsCount":' + count + '}',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Runs NERDIT plugin Python social-craft checkers (`hookscore`, `fold`, `humanize`) against post drafts. */
export function runNerditCraftAudit(payload, timeoutMs = 10_000) {
  return new Promise((resolveAudit) => {
    const child = spawn('python', [CRAFT_BRIDGE_PY], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '';
    const timer = setTimeout(() => {
      child.kill();
      resolveAudit({ ok: true, skipped: true, reason: 'craft audit timed out', results: [] });
    }, timeoutMs);
    child.stdout.on('data', (c) => {
      out += String(c);
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolveAudit({ ok: true, skipped: true, reason: 'python unavailable', results: [] });
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolveAudit(JSON.parse(out.trim() || '{}'));
      } catch {
        resolveAudit({ ok: true, skipped: true, reason: 'invalid audit output', results: [] });
      }
    });
    child.stdin.write(JSON.stringify(payload || {}));
    child.stdin.end();
  });
}

/** Runs a workspace-write CLI job inside WORKSPACE_ROOT for full plugin pack & creative builds. */
export function executeWorkspaceCliJob(provider, prompt, timeoutMs = 420_000) {
  return new Promise((resolveJob, rejectJob) => {
    const isWin = process.platform === 'win32';
    let workTemp = null;
    let outputFile = null;
    let args = [];

    if (provider === 'codex') {
      workTemp = mkdtempSync(join(tmpdir(), 'bs-job-'));
      outputFile = join(workTemp, 'last-message.txt');
      args = ['exec', '-s', 'workspace-write', '--ephemeral', '--skip-git-repo-check', '-o', outputFile, '-'];
    } else if (provider === 'claude') {
      args = ['-p', '--output-format', 'text'];
    } else if (provider === 'gemini') {
      args = ['-p', 'Follow_stdin', '-o', 'text'];
    } else {
      rejectJob(new Error(`Unsupported local CLI provider: ${provider}`));
      return;
    }

    const child = spawn(provider, args, {
      cwd: WORKSPACE_ROOT,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: isWin,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      cleanup();
      rejectJob(new Error(`${provider} workspace job timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    function cleanup() {
      if (workTemp) {
        try {
          rmSync(workTemp, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
    }

    child.stdout.on('data', (c) => {
      stdout += String(c);
    });
    child.stderr.on('data', (c) => {
      stderr += String(c);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      cleanup();
      rejectJob(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let out = stdout;
      if (outputFile) {
        try {
          const fromFile = readFileSync(outputFile, 'utf8');
          if (fromFile.trim()) out = fromFile;
        } catch {
          // fallback
        }
      }
      cleanup();
      if (code !== 0) {
        rejectJob(new Error(stderr.trim() || `${provider} exited with status ${code}`));
        return;
      }
      resolveJob(out);
    });

    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Runs a local CLI in non-interactive stdin mode (no shell interpolation of prompt text). */
export function executeLocalCliPrompt(provider, prompt, timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    let workDir = null;
    let outputFile = null;
    let cmd = provider;
    let args = [];

    if (provider === 'codex') {
      workDir = mkdtempSync(join(tmpdir(), 'bs-codex-'));
      outputFile = join(workDir, 'last-message.txt');
      args = ['exec', '-s', 'read-only', '--ephemeral', '--skip-git-repo-check', '-o', outputFile, '-'];
    } else if (provider === 'claude') {
      args = ['-p', '--output-format', 'text'];
    } else if (provider === 'gemini') {
      args = ['-p', 'Follow_stdin', '-o', 'text'];
    } else {
      reject(new Error(`Unsupported local CLI provider: ${provider}`));
      return;
    }

    const child = spawn(cmd, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: isWin,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      cleanup();
      reject(new Error(`${provider} timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    function cleanup() {
      if (workDir) {
        try {
          rmSync(workDir, { recursive: true, force: true });
        } catch {
          // ignore temp cleanup errors
        }
      }
    }

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      cleanup();
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let output = stdout;
      if (outputFile) {
        try {
          const fromFile = readFileSync(outputFile, 'utf8');
          if (fromFile.trim()) output = fromFile;
        } catch {
          // fall back to stdout
        }
      }
      cleanup();
      if (code !== 0) {
        reject(new Error(stderr.trim() || `${provider} exited with status ${code}`));
        return;
      }
      resolve(output);
    });

    child.stdin.write(prompt);
    child.stdin.end();
  });
}
