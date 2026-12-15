# Growth creative kit: design

Status: approved by the owner, 15 Dec 2026, with approach A (fixed template per weekly series) and the matching change to `AGENTS.md`.

## Why

The owner's three growth plans (Future Vision, NERDIT, Shaurya Creation; 14–15 Dec 2026) say what each account should post, how a Reel, cover, carousel and article is built, and on which day. The plugin does not know any of this yet. Today it makes a good-looking banner from a topic. It should make the right *kind* of post for that brand and that day, in a shape that earns shares and saves.

**Success:** sends and saves per account reached go up month on month. NERDIT's starting point is 16 accounts reached per Reel (60 days to 14 Dec 2026).

**Not in this work:** deploying, posting without approval, filming, Akruti Sarees (it has no growth plan yet and keeps today's rules).

## What changes for a post

Today: topic → any fresh Canva template → banner.

After: brand + day → series → hook type → fixed beat sheet or slide plan → that series' Canva template → checks → Pending.

Example, Future Vision on a Tuesday: series "Tally Tuesday", cheat-sheet carousel. Slide 1 is "Tally ke 12 shortcuts" in the coloured box. Slides 2–9 hold the shortcuts, large, each with a real screenshot. The last slide says "Save karo" and gives one comment keyword. The matching PDF is made in the same job.

## Where the growth plans clash with today's rules

| # | Growth plan says | Rule today | This design |
|---|---|---|---|
| 1 | One fixed cover look per series, kept as a Canva brand template | A fresh gallery template for every design, never reused (`AGENTS.md`) | Approach A, approved 15 Dec 2026 |
| 2 | Instagram carousels, 2–3 a week | NERDIT pictures go to LinkedIn only (8 Dec 2026) | Carousels return to Instagram; single pictures stay LinkedIn only |
| 3 | NERDIT covers on dark backgrounds | Light pages only | Light page with a dark code panel |
| 4 | "100% FREE" in NERDIT titles | NERDIT prices are an open owner question; "free certificate" is banned | Not used until the owner confirms which courses are free. Never on Future Vision |
| 5 | "99% log galat bataate hain" | Never invent numbers | "Zyadatar log yahan atakte hain". No percentage without a source |
| 6 | "Geet look from Jab We Met" | Drop trends that use another brand's names or characters | Left out; use an occasion or style name |
| 7 | A real face in the first second | The plugin cannot film | The plugin writes a shot list, then edits the clips it is given |
| 8 | "Comment EXCEL and we'll send the file" | Comment DMs are not switched on | No file is promised until the PDF exists and the DM rule is active. Until then: "Save karo" |
| 9 | Prices on Shaurya's last frame | Prices by DM only | "Price? Comment karo" until the owner supplies prices |

## Approaches

**A. Fixed template per series (recommended).** Each recurring series gets one Canva brand template, approved once by the owner. Text, photo and colour accent change each week; the frame does not. One-off posts (festival, launch, news) and article covers keep the fresh-gallery rule.

- For: followers recognise a series, which is the point of the growth plans. These jobs also need no Chrome. This morning's cover job failed because Chrome control was missing.
- Against: posts in one series look alike, and `AGENTS.md` must change.

**B. Fresh template, fixed sticker.** Every design stays fresh, but carries the same headline box, series tag and logo position.

- For: no rule change.
- Against: every job still depends on Chrome, and the grid is only partly recognisable.

**C. No change to design; use the growth plans for words only.**

- For: least work.
- Against: ignores the covers and templates, which are half of each plan.

## Design (with approach A)

### 1. Growth plans become plugin files

In `brand-studio-plugin/brands/<brandId>/`:

- `growth-plan.md`: the owner's document, unchanged, as the source.
- `series.json`: the part a program can read. One entry per series: name, pillar, weekday, format, length or slide count, allowed hook types, beat sheet, call to action, keyword, Canva template ID, and whether it needs filmed clips.
- `playbook.md`: updated to point to both. Its angles and hook bank are replaced by the series and hook types, so there is one list and not two.

Shaurya Creation also needs `brand.json` and `logo.png`, which it does not have today.

### 2. Series per brand

| Day | Future Vision | NERDIT | Shaurya Creation |
|---|---|---|---|
| Mon | Kaam ki Trick (Reel) | Build in 30 seconds (Reel) | Body fix (Reel) |
| Tue | Tally Tuesday (Reel or carousel) | AI news (Reel) | Cuts or colour guide (carousel) |
| Wed | Classroom story (Reel) + carousel | Commands checklist (carousel) + jobs (Reel) | Before and after (Reel) |
| Thu | Excel ka 1 Minute (Reel) | Quiz (Reel) | Pairing guide (Reel) + new drop (carousel) |
| Fri | AI Tool Friday (Reel) | Build (Reel) | Occasion (Reel) |
| Sat | Interview sawaal or student win (Reel) | "2027 mein kya seekhein" (carousel) | Surat behind the scenes (Reel) |
| Sun | Cheat sheet of the week (carousel) | Story poll | What to wear where (carousel) |

This is about 8 posts a week per brand. The PC makes one design at a time between 11:00 and 20:00, so the rollout starts smaller (see Build order).

**Future Vision's third carousel:** the growth plan counts 3 carousels but its day table names fewer. This design uses Tuesday, Wednesday and Sunday, with Tuesday as a carousel.

### 3. What the plugin can make alone

| Type | Made how | Series |
|---|---|---|
| Fully automatic | Canva template + text + real screenshots | All carousels, quiz Reels, news cards |
| Automatic with screen recording | Code or Excel recorded on the PC, Hinglish voice, burned-in captions | Build in 30 seconds, Excel ka 1 Minute, Tally Tuesday |
| Needs people | The plugin writes a one-page shot list; staff film on a phone; the plugin edits and adds the cover | Classroom story, interview, student win, and every Shaurya Reel |

A "needs people" slot with no clips is filled by a carousel from the same pillar. It is never filled with an AI-made person or garment.

### 4. Creative rules, shared by all brands

- **Reel, 1080×1920:** result or problem in second 0–1; hook by second 3; a cut every 2–3 seconds; one call to action in the last 3 seconds. No logo intro.
- **Safe zone:** nothing in the top 150 px, bottom 280 px, or 108 px at each side. Hook text sits 200–600 px from the top, at 45 px or larger. The footer rule therefore applies to carousels and covers; in Reels the logo and website sit above the bottom 280 px.
- **Cover headline:** 3–6 words for Future Vision, 2–4 for Shaurya, 2–3 for NERDIT.
- **Carousel, 1080×1350:** 7–10 slides. Numbered promise first, one idea per slide, save line last.
- **One call to action per post.** Caption: promise, 3–5 short steps, the ask, 4–6 hashtags.
- **Own footage and words only.** Copy a format, never a post.

### 5. Templates to make in Canva (12)

| Brand | Templates |
|---|---|
| Future Vision | Reel cover; classroom story cover; cheat-sheet carousel; single moment post |
| NERDIT | Result-first Reel cover; quiz Reel; commands carousel; course cover (whiteboard shape) |
| Shaurya Creation | Reel cover (full-body photo); guide carousel; boring vs styled split; daily Story poll |

Each starts from a fresh gallery template, takes the brand's colours, font and logo, and is shown to the owner before use. It is then published as a brand template, and its ID goes into `series.json`.

### 6. Checks before a design is saved

A new check in `apps/cli-bridge/src/seriesKit.mjs` (one place, used by the pack check and by the design job itself) reads the job's manifest and `series.json`. It **stops** the design for: a wrong template, text outside the safe zone, a headline over its word limit, a banned word, more than one call to action, or a promised file that does not exist. It **warns** for: a weak hook, or a percentage, price or salary with no source.

The app's current pack check refuses any template that was used before (`apps/cli-bridge/src/runner.mjs`, `validateCanvaPackManifest`). It must allow template IDs listed in `series.json`, and only those. The job prompt in the same file forbids `copy-design` and needs the same exception.

### 7. Articles

Each week's best Reel becomes one article: hook as the search title, the answer in the first 2 lines, numbered steps with real screenshots, the Reel, a cheat sheet, 3–5 questions, then one course or product link. Future Vision and NERDIT get 2 a week (one how-to, one news). Shaurya has no website, so its articles wait.

### 8. Weekly loop

Every Monday the brand-research skill reads our stats (Tasks 17–19, built on 14 Dec 2026 but not deployed), ranks each series by sends and saves per account reached, and lists standout posts from the reference accounts. A series under half the brand's average for 3 weeks is proposed for replacement. The owner decides.

## Build order

1. **Brand files:** growth plans, `series.json`, updated playbooks, Shaurya's brand kit, and the `AGENTS.md` exception.
2. **Checks:** the new creative check and the two changes in `runner.mjs`, tests first.
3. **Pilot, 3 designs:** Future Vision cheat-sheet carousel, NERDIT quiz Reel, Shaurya guide carousel from existing real photos. **Stop for the owner's OK.**
4. **Remaining 9 templates,** shown together for approval.
5. **Daily automation:** resume the 14 Dec plan at Task 8. Tasks 10b, 11, 13 and 14 change so they use series and hook types in place of angles.
6. **Rollout:** 3 posts a week per brand for 2 weeks, then 5, then 8 if quality holds.

## Risks

- **Canva autofill may not be available on the owner's plan.** The pilot tests it. The fallback is to copy the brand template and edit it.
- **People-led Reels are the strongest format in all three plans and the plugin cannot film them.** Without filming, expect carousels and screen recordings to carry the growth.
- **Figures in the growth plans** (followers, views) are the owner's research and were not rechecked here. They are not to be quoted in posts.

## Owner decisions

1. Approach A: **decided 15 Dec 2026.**
2. Who films, and who are the recurring faces for Future Vision and NERDIT? Needs their written OK.
3. Which NERDIT courses are truly free?
4. Shaurya: logo file, prices on posts (yes or no), and where real model photos and clips will be kept.

Decisions 2–4 switch on more series when answered.

## Update, 15 December 2026: the owner's rule books

The owner supplied four rule books after this design. They replace it wherever they differ. The copies are `brand-studio-plugin/skills/brand-playbook/rule-book.md` and `brands/<brand>/rule-book.md`.

| This design said | Now |
|---|---|
| Cheat-sheet and guide carousels | Cheat-sheet Reels of 5 to 8 frames; no carousels or feed posters on Instagram and Facebook |
| Safe zone 150 / 280 / 108 px | x 65–1015, y 270–1250 |
| Footer with branches and website on carousels | Last frame of a Reel only, never on a cover |
| NERDIT on light pages | Navy Reels and covers; light pages stay for LinkedIn pictures, intros and thumbnails |
| Hook types per series | Six openers, never the same twice in a row, and one interactive part per Reel |
| Tally Tuesday | AI Plugin Tuesday (the owner's message, 15 December) |

Decisions made while building, each easy to change:

- **Safe lines.** The rule book's drawing was missing from the file. The numbers come from the source it names ([Hopper HQ](https://www.hopperhq.com/blog/instagram-reel-size/), Meta's 14% top, 35% bottom, 6% sides). That source also asks for 40% clear at the bottom right, so a Reel box may not cross x 540 below y 1150.
- **Two checkers, one set of rules.** The NERDIT plugin's `brand-reels` skill (merged the same day) checks a brief before filming; `seriesKit.mjs` checks a finished design job. `series.json` holds the week for both, and a test in `brand-reels` fails when they differ.
- **Red on indigo.** The book asks for one red word on the indigo box. Its contrast is 2.4 to 1, so the word sits on a red highlight instead.
- **NERDIT Jobs covers** may have 4 words, because the book's own example ("Ye job, ye skills") has 4.
- **Tool names** are allowed in plain text when the tool is what the Reel teaches.
- **Old packs** with carousels can still be imported by hand. Only new design jobs are refused.
- **Self-reported values.** `longestShot`, `seconds` and the text boxes are written by the design job. The check trusts them; the owner still watches the Reel before approving it.

The three pilot designs of 15 December do not fit the rule books and are not approved.
