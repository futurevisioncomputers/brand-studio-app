# Growth creative kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every weekly post is made as a named series with its own approved Canva template, beats and checks.

**Architecture:** `brands/<id>/series.json` in brand-studio-plugin holds the data. `apps/cli-bridge/src/seriesKit.mjs` reads it, writes the series part of the job prompt, and checks the finished pack. `validateCanvaPackManifest` calls that check for posts with a `seriesId`; every other post keeps the fresh-template check.

**Tech Stack:** Node ESM, Vitest, Canva MCP connector.

**Spec:** `docs/superpowers/specs/2026-12-15-growth-creative-kit-design.md`

## Global Constraints

- A series post uses only its series' approved template. A series with no approved template cannot be made.
- One-off posts and article covers keep the fresh-gallery rule, and their template is never reused.
- Reel safe zone: top 150, bottom 280, sides 108 px; hook text at least 45 px. Carousel 1080×1350, 7–10 slides.
- Headline words: Future Vision 3–6, NERDIT 2–3 on Reel and course covers, Shaurya 2–4. Carousel covers are a numbered promise of at most 10 words.
- Exactly one call to action per post. No file is promised unless it exists in the pack and `dmActive` is true.
- No AI-made people or garments. No deploy, push or publish without the owner's OK.

## Review Focus

- A one-off post reusing a series template: refused.
- A pack mixing one series post and one fresh post: each is checked by its own rule.
- A series template used every week: never written to the used-templates list.
- A broken or missing `series.json`: a clear error for series posts, no effect on other posts.

### Task 1: Brand files

**Files:** create `brand-studio-plugin/brands/{futurevision,nerdit,shaurya-creation}/{growth-plan.md,series.json}`, `brands/shaurya-creation/brand.json`; modify the three `playbook.md` files.

- [ ] Copy the owner's growth plans unchanged; write `series.json`; point the playbooks to them.
- [ ] Commit `feat(brands): growth plans and weekly series`.

### Task 2: `seriesKit.mjs`

**Files:** create `apps/cli-bridge/src/seriesKit.mjs`, `apps/cli-bridge/tests/seriesKit.test.ts`.

**Interfaces, produces:**
- `loadSeriesKit(brandId, brandsDir?) → kit | null`
- `seriesKitErrors(kit) → string[]`
- `seriesForDay(kit, 'mon'…'sun') → series[]`
- `checkSeriesPost(post, kit, { packDir, banned }) → { errors: string[], warnings: string[] }`
- `seriesPromptBlock(kit, seriesId) → string` (throws for an unknown series or one with no approved template)

- [ ] Failing tests, run, implement, pass. Commit `feat(cli-bridge): weekly series kit and post checks`.

### Task 3: Pack check and job prompt use the series

**Files:** modify `apps/cli-bridge/src/runner.mjs`, `apps/cli-bridge/src/server.mjs`, `apps/cli-bridge/tests/cli-bridge.test.ts`.

- [ ] `validateCanvaPackManifest` returns `warnings`; series templates are left out of `templateIds`; `buildPluginPackJobPrompt` takes `seriesId`.
- [ ] Full gate. Commit `feat(cli-bridge): series posts use their approved Canva template`.

### Task 4: Written rules

**Files:** modify `AGENTS.md` (workspace root, not in git), `brand-studio-app/AGENTS.md`, `brand-studio-plugin/skills/brand-studio/SKILL.md`, `brand-studio-plugin/skills/brand-playbook/SKILL.md`, `nerdit-plugin-json-generator/skills/nerdit-social-posts/references/canva-template-catalog.md`.

- [ ] Add the weekly-series exception everywhere the fresh-template rule is stated. Commit in each repo.

### Task 5: Pilot, then stop

- [ ] Future Vision cheat-sheet carousel, NERDIT quiz Reel, Shaurya guide carousel, in Canva. **Stop for the owner's OK.** Only then publish each as a brand template and write its ID and `approvedAt` in `series.json`.

After the OK: the other 9 templates, then Task 8 onward of the 14 Dec plan, with series in place of angles.

## Update, 15 December 2026: rule books

- [x] Rule books copied in; `series.json` version 2 (Reels first, openers, interactive parts, AI topics); playbooks, skills and rule files updated.
- [x] `seriesKit.mjs` checks the rule books; new jobs for the three brands are refused when they return a carousel or feed poster.
- [x] NERDIT course Reels (`nerdit-social-posts`) are navy, inside the safe lines, with cover words and VISIT NERDIT.IN.
- [ ] New pilots, one per brand: Future Vision AI Plugin Tuesday cover, NERDIT commands cheat-sheet Reel, Shaurya Creation cover. **Stop for the owner's OK**, then publish the templates and write `templateId` and `approvedAt`.
