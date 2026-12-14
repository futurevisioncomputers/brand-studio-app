// Article cover backup (owner 2026-12-14): after 2 failed Canva tries the PC makes the cover itself.
// The CLI image AI (Codex CLI image_generation, no API key) draws the picture only, with no words;
// cover_compose.py then adds the exact article title, the brand logo once and the brand footer.
// Social posts, Reels, Stories and carousels never come here: they stay Canva-only.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const COVER_COMPOSE_PY = resolve(HERE, 'cover_compose.py');
const CODEX_TIMEOUT_MS = 5 * 60 * 1000;
const COMPOSE_TIMEOUT_MS = 60 * 1000;

// Words that would read as an order to the image AI are dropped: the title only names a subject.
const NOT_SUBJECT = new Set([
  'ignore', 'write', 'writes', 'say', 'print', 'type', 'add', 'text', 'letters', 'words', 'word',
  'rules', 'rule', 'instructions', 'instruction', 'prompt', 'system', 'logo', 'logos',
]);

/** Up to 8 lowercase subject words from the title: [a-z0-9 +#.] only. */
export function coverSubjectWords(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9 +#.]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter((w) => w && !NOT_SUBJECT.has(w))
    .slice(0, 8);
}

/** @param {{ title: string, brandId: 'futurevision' | 'nerdit' }} a */
export function buildCoverImagePrompt({ title, brandId }) {
  const words = coverSubjectWords(title).join(' ') || 'learning computer skills';
  const people = brandId === 'futurevision' ? 'Indian students in a bright computer classroom' : 'a young Indian learner at a laptop';
  return [
    'Make one wide 16:9 picture with your image generation tool.',
    `Show a bright photo-style scene about: ${words}.`,
    `If people fit the subject, show ${people}.`,
    'Light, airy background with soft daylight and clean modern colours. Nothing dark.',
    'No text, no letters, no logos, no numbers, no watermarks, no screens with readable writing.',
  ].join(' ');
}

/** Default picture maker: Codex CLI in a fresh folder; the prompt goes in on stdin. */
export function runCodexPicture(prompt, outFile) {
  return new Promise((resolveRun, rejectRun) => {
    const work = mkdtempSync(join(tmpdir(), 'bs-aicover-'));
    const finish = (err) => {
      try {
        const made = join(work, 'picture.png');
        if (!err && existsSync(made)) {
          mkdirSync(dirname(outFile), { recursive: true });
          copyFileSync(made, outFile);
        }
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
      if (err) rejectRun(err);
      else resolveRun();
    };
    const child = spawn('codex', ['exec', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-'], {
      cwd: work,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
      windowsHide: true,
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-2000)));
    child.stdout.on('data', () => undefined);
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error('Codex picture timed out after 300s.'));
    }, CODEX_TIMEOUT_MS);
    child.on('error', (e) => {
      clearTimeout(timer);
      finish(new Error(`Codex CLI could not start: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish(code === 0 ? null : new Error(`Codex CLI exited ${code}: ${stderr.trim().slice(-300)}`));
    });
    child.stdin.end(`${prompt} Save it in the current folder as picture.png and reply with only the file path.`);
  });
}

/** Default layout: cover_compose.py (PIL). */
export function runCoverCompose({ picture, title, brand, out }) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn('python', [COVER_COMPOSE_PY, '--picture', picture, '--title', title, '--brand', brand, '--out', out], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-2000)));
    const timer = setTimeout(() => {
      child.kill();
      rejectRun(new Error('Cover layout timed out.'));
    }, COMPOSE_TIMEOUT_MS);
    child.on('error', (e) => {
      clearTimeout(timer);
      rejectRun(new Error(`python could not start: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolveRun();
      else rejectRun(new Error(`Cover layout failed: ${stderr.trim().slice(-300)}`));
    });
  });
}

/**
 * Makes ./media/article-cover.png in packDir and writes the cover-only pack the runner checks.
 * @returns {Promise<{ file: './media/article-cover.png' }>}
 */
export async function makeAiCover({ title, brandId, packDir, runCodex = runCodexPicture, runCompose = runCoverCompose }) {
  const media = join(packDir, 'media');
  mkdirSync(media, { recursive: true });
  const picture = join(media, 'picture.png');
  await runCodex(buildCoverImagePrompt({ title, brandId }), picture);
  if (!existsSync(picture)) throw new Error('Codex made no picture (media/picture.png is missing).');
  const out = join(media, 'article-cover.png');
  await runCompose({ picture, title: String(title || ''), brand: brandId, out });
  if (!existsSync(out)) throw new Error('The cover layout made no file.');
  const file = './media/article-cover.png';
  writeFileSync(join(packDir, 'social-pack.json'), JSON.stringify({ maker: 'ai', posts: [], cover: { file, width: 1600, height: 900 } }, null, 2));
  return { file };
}
