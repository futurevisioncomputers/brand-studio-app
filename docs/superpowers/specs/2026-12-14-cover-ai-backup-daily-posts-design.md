# Cover AI backup + daily posts from each brand's own news (design)

Date: 2026-12-14. Owner decisions taken in chat on this date.

## Why

Article covers kept getting stuck when Canva failed. An article went out without a cover, or waited for days. The owner wants a cover to never wait more than a couple of hours.

Daily posts were planned by the scheduler but never made. No PC routine runs `daily_post` design requests, so 12 piled up; they were deleted on 2026-12-14 with the owner's OK. Their topics also repeated: one headline ("SGCCI signs two Morocco MoUs…") was picked 5 times across 3 days and 2 brands.

The owner wants one fresh post a day for each brand. The post should be about something real for that brand:
- a new course (Future Vision, NerdIT);
- a new product (Akruti);
- news that fits the brand: tech for FV and NerdIT, sarees and clothing for Akruti and Shaurya.

## Goals

1. **Cover backup.** An article cover tries Canva first. After 2 failed Canva tries, or while Canva is signed out, the PC makes the cover itself:
   - Codex CLI `image_generation` draws a picture only, with no words;
   - the PC adds the exact article title, the brand logo once and the brand footer on top;
   - the cover is 1600×900 PNG, light page.
2. **Daily post routine on the PC.** It is Canva-only, using a fresh gallery template, like the cover routine. It runs each `daily_post` design request and lands the post as **Pending** in the Calendar with captions. If Canva is signed out, it waits (`waiting_for_canva`) and the owner gets the existing one-a-day mail.
3. **Better daily topics.** The topic is picked in this order:
   1. a new course or product on the brand's website since the last check;
   2. otherwise fresh news that fits the brand, never one already used or already waiting;
   3. otherwise a topic from the brand info.

   Each post links to its course or product page, or else the brand website.

## Non-goals

- No AI for posts, Reels, Stories or carousels. They stay Canva-only and keep waiting for Canva.
- No AI cover before 2 Canva failures, and never a second cover for an article that already has one.
- No new scheduler job. The work rides the one `runScheduledSocialPosts` job (never add `onSchedule`).
- No cloud AI writing (fix 53). Captions and image prompts are written on the PC.
- No auto-publishing of daily posts. They stay Pending for owner approval, as today.

## Anti-goals (a failure even if it "works")

- An AI cover with misspelled words, a second logo, or a missing footer.
- The same headline posted twice, for one brand or across brands.
- Any AI picture on a social post.
- Any PC work before 11:00 or after 20:00 IST, or on Sundays (`pcHours.mjs`).

## Approaches considered

**Cover backup:**
- **1a, chosen by the owner.** The AI draws the picture only; the PC adds the text, logo and footer. The text is always correct and on brand.
- **1b, rejected.** The AI makes the whole cover with text. Image AI misspells words and draws logos wrongly.

**Image AI:**
- **Codex CLI `image_generation`, chosen by the owner ("use cli").** No API key; it uses the ChatGPT plan.
  - Tested on 2026-12-14 with `codex exec --skip-git-repo-check --sandbox workspace-write "<prompt> Save it ... as cover-test.png"`.
  - It took about 1 minute and returned a 1672×941 PNG.
- Gemini or OpenAI API keys were rejected: they need a key and cost money for each image.

**Topic source:**
- **Read each brand's own site, chosen.**
  - FV: course pages in `https://futurevisioncomputers.com/sitemap.xml`.
  - NerdIT: the nerdit.in course catalogue.
  - Akruti: `https://akrutiwholesale.com/products.json` (Shopify).
  - Shaurya has no website, so it uses news and brand info only.
- Keeping the fixed course list in `packages/shared/src/syndication.ts` (`BRAND_COURSE_CATALOG`) was rejected: it never learns about new courses.

## Design

### A. Cover backup (Canva, then AI)

**Counting Canva tries:**
- `designRequests/dr-artcov-*` gets `canvaFails` (a number). `coverRequestAfterDone` (`apps/functions/src/pcQueue.ts`) adds 1 when a cover job ends with an error.
- `pickAutoCover` already retries hourly by `lastPcTryAt`.
- When `canvaFails >= 2`, or the request is `waiting_for_canva` and the PC reports Canva signed out, the next job it queues is `type: 'cover'` with `input.maker: 'ai'`.

**PC routine** (`apps/cli-bridge/src/pcLink.mjs` `makeCoverRoutine`):
- With `maker: 'ai'`, it calls a new local endpoint, or the runner directly, that:
  1. Runs `codex exec … --sandbox workspace-write` in a fresh temp folder. The prompt is built from the article title and the brand's look (light page, the brand's colours, photo style). It strictly asks for no text, letters or logos, and to save `picture.png`.
  2. Checks that the file exists and is a PNG, then resizes or crops it to 1600×900.
  3. Lays out the cover with Python PIL (12.1.1 is on the PC) or Node `sharp` (the builder picks one):
     - the picture fills the top area;
     - the brand logo appears once (FV `brand-studio-plugin/brands/futurevision/logo.png`, or `logo-dark.png` on a dark band; NerdIT `brands/nerdit/logo.png`);
     - the exact article title is in 1–2 wide lines; the font is a bundled geometric sans at 60 px or more, never under 22 px;
     - a short label pill sits above the title;
     - the footer is flush at the bottom: FV `3 SURAT CENTRES • VESU • CITYLIGHT • PAL` over `futurevisioncomputers.com`; NerdIT `NERDIT.IN`.
  4. Writes `social-pack.json` with `{"maker":"ai","posts":[],"cover":{...}}`. The Canva check (`validateCanvaPackManifest`) is skipped only for `maker: 'ai'` cover packs. It is never skipped for packs with posts.
- Upload and attach work as now: `bridge-upload-visual`, `bridge-attach-cover`, `pc-job-done`.

**Records:**
- The article's cover record notes `coverMaker: 'ai'`.
- The Articles page shows "Cover: AI picture (Canva failed twice)" under the existing Made line, so the owner can swap it for a Canva cover by hand later.

**When the AI fails too:**
- The AI attempt follows the same hourly retry rule, so Codex gets one more try.
- After that, the request goes to `failed`, and the existing cover issue line ("Cover design failed or was skipped") shows on the Articles page.

### B. Daily post routine (Canva only)

**New PC routine** `post` in `pcLink.mjs` routines, a sibling of `cover`:
- Input: `designRequestId`, `brandId`, `topic`, `targetKeyword`, `linkUrl`, `format`.
- It calls `/generate-plugin-pack` with `postCount: 1` and the topic. This is the same Path A Canva prompt that already passes `validateCanvaPackManifest`.
- It then uploads the media and creates the post through a new `bridge-save-post` action. The post is `pending`, `designRequestId` is set, and `generatedBy` comes from the provider.
- Canva signed out: the existing Canva check returns `waiting_for_canva`, the job does no work, and the one-a-day mail goes out.

**Queueing:**
- The scheduler step that builds daily posts (`apps/functions/src/index.ts`, around line 1873, `buildDailyScheduledPost`) already writes a `waiting_for_pc` design request.
- A `pickAutoPost`, mirroring `pickAutoCover`, queues one `pcJobs` entry of `type: 'post'` per waiting request. It allows one try per hour, only in PC hours.
- It must never make a second design for the same request. The `jobId` lock and the existing duplicate guard decide this.

### C. Topic picking

**Website check, once a day per brand, in the scheduler, no AI:**
- FV: fetch `sitemap.xml`, keep course-page URLs (not `/`, `/about…`, `/services/`), and read each page's `<title>`.
- NerdIT: read the course catalogue. The builder picks the cheapest source: the nerdit.in sitemap, or the catalogue doc the nerdit MCP `catalogue_status` reads. Watch the Firestore read cost (see the Sept egress note).
- Akruti: `products.json?limit=50`, using `title`, `handle` and `published_at`.
- Shaurya: no site, so skip.
- Seen items are stored in `brands/{id}/meta/siteItems` (ids and urls, capped). An item not seen before is **new**.
- The first run only seeds the list and does not post, so 50 old products don't count as new.

**Pick order** (pure function in `packages/shared`, unit-tested):
1. new site item, oldest first;
2. news (`fetchLiveIndustryNewsHeadline`, already brand-specific);
3. `dailyPostTopics`, then brand info.

**Repeat check:**
- The news repeat check must read waiting and in-progress `daily_post` design requests too, not only posts.
- It must also read other brands' requests from the same day, so Akruti and Shaurya don't post the same headline.

The link is the course or product URL when there is one, otherwise the brand website.

### D. Old posts with no picture (owner, 2026-12-14)

7 open posts dated 9–11 Dec have no media and no design request, so nothing will ever make their picture:
- NerdIT: 2 carousels and 1 picture teaser.
- FV: 1 carousel, 1 feed post and 1 Reel.
- Akruti: 1 Reel.

The owner chose to give each one a Canva picture instead of deleting it.

How:
- A one-time step creates a design request for each, with `source: 'post_picture'`, `postId` set, and **the post's own format** (owner: the carousels stay carousels, "From Prompt to Working Agent" stays a Reel).
- The new `post` routine (B) runs it. Canva only.
- The routine adds the media to **that existing post**; it creates no new post. It then sets the post back to `pending` with a new date: the brand's next free daily slot. The owner approves it as usual.
- Captions already on the post are kept.

### Daily post format (my call from the owner's answers)

A new daily post is a **carousel** (3–5 slides). This is what the scheduler already asks for, and the owner chose carousel for most of the old posts. A Reel or picture post is made only when the request or post says so.

## Constraints

- Build `packages/shared` before web and functions type-checks.
- 4 Vitest suites must stay green.
- PC hours apply (`pcHours.mjs`): 11:00–20:00 IST, not Sundays.
- One scheduler job only, and work must fit inside `SCHEDULER_BUDGET_MS`.
- Codex output is data. The image prompt is built by code from the title and brand, and the article text is never passed through as instructions.
- Never deploy, push or publish without the owner's OK.

## Settled after the builder check (my calls, owner to check)

1. **Signed out counts as a failed try.** The owner's chosen option read "if both fail (or Canva is signed out), AI makes the cover". While the PC reports Canva signed out, `pickAutoCover` queues no Canva job. Instead, each hourly check (PC hours, fresh PC signal) adds 1 to `canvaFails`. At 2 it queues the `maker: 'ai'` job; that job ignores `canvaConnected`. Real cover-job errors also add 1, but "Canva is not connected" errors do not count twice in the same hour.
2. **AGENTS.md now has a written exception** for covers (owner, 2026-12-14), and fix 53 stands for everything else. Once an AI cover is attached, the request is `completed`. It is not re-made in Canva when Canva comes back ("never a second cover"). The owner can replace the cover by hand.
3. **PC hours still apply.** A cover asked for at 20:30, or on a Saturday evening, waits for the next PC morning. "A couple of hours" means PC hours.
4. **AI tries: 2 in total,** counted in `aiFails`, hourly. Then the request is `failed`.
5. **One design per request, even if saving fails.** The post routine first records the finished pack (`packDir`, the export file list) on the design request. Then it uploads and saves. A rerun on a request with a recorded pack only retries the upload and save, and never calls Canva again. The cover routine works the same way.
6. **Topic sources:**
   - NerdIT uses the public nerdit.in sitemap only. Brand Studio never reads NERDIT's Firestore.
   - FV course pages are the sitemap pages minus a fixed skip list: home, about, services, contact, blog and post pages, privacy, terms, gallery, careers. A unit test checks this list against today's sitemap.
   - Seen items are kept for good, capped at 500, newest kept. An item that is removed and later re-added is not new.
7. **Repeat check:** a headline used by any brand, as a post or a waiting or in-progress request, is not reused for 30 days, by any brand.

## Left to the builder (marked as my calls)

- PIL or `sharp` for the layout (my lean: PIL, since it is already on the PC and the plugin uses it).
- The exact cover layout grid, within the rules above.
- Where seen site items live, if `brands/{id}/meta/siteItems` clashes with existing rules.
- The NerdIT catalogue source (cheapest read).
