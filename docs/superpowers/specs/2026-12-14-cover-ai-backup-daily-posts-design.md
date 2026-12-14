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

---

## Added 2026-12-14 (evening): post quality and ideas from top accounts

**Why:** The owner said posts and Reels look generic. They don't explain the product or course and get no likes or comments. Recent posts prove it:
- Shaurya (a clothing shop) posted "SGCCI signs 2 Morocco MoUs", which is trade news with no outfit.
- The NerdIT Reel quoted a US jobs statistic.
- FV's teaser just repeated the article title with "Read full guide".

None had a hook, a reason to comment, or a clear offer. The daily stats sync already saves reach, likes and comments per post (`results.<platform>.insights`). Nothing uses them yet. The owner asked for all 4 points, plus following top accounts' ideas.

**Goals (added):**
- Every post shows the brand's own product or course.
- Every post opens with a hook, gives one useful thing, and ends with a comment call to action.
- Clothing brands never post trade news.
- The app learns which kinds of posts work.
- A comment keyword can get an automatic DM.
- Ideas come from the top posts of accounts the owner picks.

**Anti-goals (added):**
- Invented facts: student names, results, prices, seat counts or discounts the brand did not give. A post may state a price or batch date only when it comes from the brand's site or brand info.
- Copying another account's words, pictures, music or name. We take the idea (format, hook pattern, angle), never the content.
- A second Canva design to fix a caption. Captions can be rewritten; the design is never re-made.
- Any cloud AI call (fix 53). The cloud picks the angle and builds the brief from fixed text. The PC writes the words.

### E. Post craft

**E1. Brand type and angle.** Each brand is `education` (FV, NerdIT) or `clothing` (Akruti, Shaurya). Set it with a new optional brand field `contentKind`. When it is missing, guess from `industryLabel`: words like saree, cloth, fashion, textile or wear mean clothing.

Each daily post gets one **angle**:

| Type | Angles (in rotation) |
|---|---|
| education | `skill_tip` (teach one shortcut, formula or 3 lines of code), `build_this` (what you build in a named course), `mistake` (one common beginner mistake and its fix), `course_offer` (the course: what you learn, length, branches; batch date only if given), `news` (only when tied to a course, at most 1 day in 7) |
| clothing | `new_arrival` (a site product with its real photo), `which_one` (2–3 designs or colours, "comment 1, 2 or 3"), `occasion_look` (wedding, sangeet or festival look), `fabric_detail` (fabric close-up, drape, care), `reseller` (Akruti only: buying wholesale, minimum order only if given) |

**Topic order by type** (this replaces the pick order in C):
- **Clothing:** a fresh site product first; then the brand's own topics with a clothing angle. **Never news.**
- **Education:** a fresh site course first; then a skill or course angle on a catalogue course; news last, and only once a week.

**E2. Post structure.** Every daily request carries a fixed-text **craft brief** for the PC writer:
1. **Hook:** the first line of the caption and the first Reel frame, within 1.5 s and at most 90 characters, naming a pain or a want.
2. **One value:** the tip, the build, the product detail.
3. **Proof:** something real from the site or the brand info (a course module, a product photo, a branch). Never invented.
4. **Call to action** with a **comment keyword**:
   - education: "Comment PYTHON for the free roadmap", with the keyword from the course name;
   - `which_one`: "Comment 1, 2 or 3";
   - other clothing: "Comment PRICE" (Shaurya) or "Comment CATALOGUE" (Akruti).

Reels use a format that fits the angle: split screen (before and after), a POV, a "which one", or a 3-step tip. Trending audio rules in AGENTS.md stay.

**Checks on the PC:**
- The caption's first line must pass hook score 50 (`nerdit_craft_bridge.py`, already there).
- The call to action must contain the keyword.
- The opener must not be "Read full guide", "Article teaser" or a bare title.
- A failed check gets **one** caption-only rewrite by the PC writer. If it still fails, the post is saved `pending` with `craftIssues`, and the card shows them. The design is never re-made.

**Product photos:** for `new_arrival`, `fabric_detail` and `reseller`, the request carries the product's real photo URLs (`products.json` `images[].src`, at most 3). The PC downloads them into the pack's reference photos folder, so the Canva design shows the real product.

### E3. Learn from the stats

- `engagementScore = (likes + 2×comments + 3×shares + 3×saves) ÷ max(reach, 1) × 100`, summed over a post's platforms.
- `angleStats(brandPosts, last 30 days)` gives the average score per angle.
- The angle pick rotates to the least recently used angle. Once 2 or more angles have 3 or more scored posts each, every second day uses the best angle instead.
- The Monday digest mail gets a "What worked" table (angle, posts, average score, best post link) and the brand's single best post of the week.

### E4. Comment keyword, then an automatic DM (reuse what exists)

Instagram comment-to-DM is **already built**: `commentAutomation.ts` has per-brand keyword rules, a permission test and dedupe in `dmLog`, runs in the scheduler, and has a Brand settings UI.

The only new part: each daily post's keyword becomes an **auto rule**, with the post's own link in `{{link}}`.
- It is off by default, behind the brand switch `autoKeywordRules`.
- A manual rule with the same keyword always wins.
- There is no rule for "1, 2 or 3".
- There are at most 20 auto rules, and the oldest auto rules go first.
- It is Instagram only, as today. Facebook DMs are out of scope.

### F. Ideas from top accounts, bloggers, YouTube, Google Trends and LinkedIn (owner, 2026-12-14)

The owner picks idea sources per brand: top institutes, creators, influencers, bloggers, and saree or fashion shops. At most 15 sources, plus at most 5 Instagram hashtags.

| Source | How it is read | Rated by |
|---|---|---|
| Instagram account | Graph API Business Discovery, through our own IG account. Public Business or Creator accounts only; others are marked "not readable" | `(likes + 2×comments) ÷ followers` |
| Instagram hashtag | `ig_hashtag_search` and `top_media` (Meta limit: 30 hashtags a week) | likes and comments against the tag's median |
| Google blogger or other blog | the blog's free RSS or Atom feed (Blogger `/feeds/posts/default`, WordPress `/feed`) | how new it is |
| YouTube channel | free channel feed `youtube.com/feeds/videos.xml?channel_id=` | views against the channel's median |
| Google Trends India | free feed `trends.google.com/trending/rss?geo=IN` (education brands) | search traffic |
| LinkedIn | **No reading or scraping.** LinkedIn has no API for other people's posts, and automated reading breaks its terms. The owner pastes a good post's link and first lines into an "Add a LinkedIn post" box | ranked on top for 7 days |

- **Once a day per brand**, inside the scheduler and with no AI: keep the top 20 **idea cards**, at most 5 from any one source. Each card has the source, link, type, first line, a **hook pattern** label and a rate. Stored in `brands/{id}/meta/ideaBoard`.
- **Hook pattern** is a fixed rule label: question, number list, mistake, POV, before/after, secret, challenge, how to, statement.
- **Use:** the craft brief adds the top 3 unused cards: "Use the idea (format, hook pattern, angle). Never their words, pictures, music or name." The PC writer makes a **new** hook in the same pattern for our course or product. Each card is used once.
- **Copy check:** a caption that shares 6 or more words in a row with a card fails the craft check (E2).
- **Where the owner sees it:** Brand settings gets "Idea sources" and hashtags. The Reports page gets an "Ideas" list and the LinkedIn paste box.

### G. Learn from every past post (owner, 2026-12-14)

**Why:** the owner wants to learn what the audience needs from what we already posted. Brand Studio holds only 10 posts, and stats for 6 of them (Instagram, Facebook, YouTube only; the last 30 days only). The accounts hold the real history (read-only count, 2026-12-14):

| Brand | Instagram | Facebook | Connected |
|---|---|---|---|
| Future Vision | 2,039 posts, 2,840 followers | 500+ posts, 932 followers | FB, IG, LinkedIn, Pinterest, YouTube, Google Business |
| NerdIT | 154 posts, 6 followers | 133 posts, 6 followers | FB, IG, LinkedIn, Pinterest, YouTube |
| Shaurya | 160 posts, 209 followers | 132 posts, 41 followers | FB, IG |
| Akruti | none | none | **nothing connected** (**OWNER**) |

**G1. Post history.** Import every past post per brand into `postHistory/{brandId}_{platform}_{mediaId}`, read-only from the platforms:
- **Instagram:** `/{ig-id}/media`, with caption, type, product type, time, likes, comments, link. Plus `/insights` per media: reach, saved, shares, views, total interactions, and Reels average watch time.
- **Facebook:** `/{page}/posts`, with message, time, reactions, comments and shares summary, link. Plus post insights where allowed.
- **YouTube:** the channel's uploads, with video statistics.
- **Pinterest:** pins with pin analytics.
- **LinkedIn:** personal-post stats are not open to our token. Skipped, and marked as such.

How it runs:
- A one-time backfill runs in chunks inside the one scheduler job: 50 items per run, with a saved cursor, within `SCHEDULER_BUDGET_MS`.
- After that, a daily refresh covers posts from the last 60 days.
- Docs are small: no picture files, only the link and the caption's first 500 characters.

**G2. What people say.** Store the comment text from each brand's top 50 posts (IG, FB, YouTube):
- **Text and time only:** no names, user ids or profile links. It is kept 180 days.
- A fixed rule finder marks **questions and buying words**: `?`, price, fees, kitna, kab, size, available, batch, catalogue, address and similar. It groups them into "What people ask".

**G3. Who follows us.** Monthly:
- Instagram `follower_demographics`: age, gender, city.
- `online_followers`: the hours followers are online.
- Facebook Page follower insights where allowed.

Stored in `brands/{id}/meta/audience`.

**G4. What our audience likes.** A pure `learnFromHistory` over post history gives, per brand:
- the top and bottom 20 posts by engagement score;
- the score by format, hook pattern, weekday and hour, and caption length;
- whether the post asked a question or had a call to action;
- the words that show up in top posts but not in bottom ones.

Where it is used:
- the Reports page ("What our audience likes" and "What people ask");
- the angle picker (E3: history counts as scored posts);
- the `brand-research` step 1;
- the posting time, taken from the best hours.

**Anti-goals:**
- No personal data of commenters or followers beyond Meta's aggregate numbers.
- No writes to the platforms.
- No extra scheduler job.
