# Automation fixes: make auto posts follow path A (2026-12-10)

Owner decision 2026-12-10: **path A**. Post pictures and Reels are designed on the owner's PC from **fresh Canva gallery templates** (one new template per design, never reused, IDs logged in `canva-template-catalog.md` Step 4). The cloud only collects requests, writes captions and checks, and stores results in Sheets and Drive.

Reviewed commits: 9be41b5, 32c292a, 0b300df, 7e9ab27. Tests: shared 14, web 22, functions 20, cli-bridge 4, all passing. Web app is live with these features.

Already right, keep it: a single scheduled job (`runScheduledSocialPosts`); Drive uses the owner's OAuth refresh token; `integrationSecrets` are unreadable by browsers; the Google work runs inside the daily block with the 7-minute budget check.

## Fixes, most important first

1. **Cloud must not create finished posts without a design.**
   - Problem: `generateAutomatedCampaignContent` (`apps/functions/src/googleWorkspace.ts`) turns Sheet briefs into `pending` posts using Gemini text plus any Drive file or `mediaUrl`. Posts can reach approval with `mediaUrls: []`, or with only a Drive link, and Instagram and Facebook cannot post either. The posts are also not Canva designs.
   - Fix: a ready brief row creates a **design request** (Firestore doc such as `designRequests/{id}`, status `waiting_for_pc`). The PC job designs it in Canva and imports the result as `pending`. Captions may still be drafted in the cloud and passed along.
   - Never create a post without media unless its format allows that.
2. **The PC job prompt must be Canva-only.**
   - Problem: `buildPluginPackJobPrompt` (`apps/cli-bridge/src/runner.mjs`) says "Canva CLI / fresh Canva templates (or local brand-kit PNG + FFmpeg …)". The fallback breaks the owner's rule, and "Canva CLI" does not exist.
   - Fix: one fresh Canva gallery template per design, opened in Chrome ("Customize this template"), then edited and exported through the Canva connector. Log every template ID in `canva-template-catalog.md`. If Canva or Chrome is unavailable, **fail the job with a clear message**; never fall back.
   - Keep the AGENTS.md design rules: single logo, footer with branches and website, light pages, 22 px minimum sublines.
3. **The PC job must be able to run unattended, safely.**
   - Problem: `executeWorkspaceCliJob` runs `claude -p --output-format text` with no permission settings, so it cannot write files or call Canva without someone approving each step. Jobs will end with "finished without creating social-pack.json".
   - Codex has no Canva connector, so path A jobs must use **Claude only**.
   - Fix:
     - Run `claude -p` with `--permission-mode acceptEdits` and a narrow `--allowedTools` list: `Write`, `Edit`, `Read`, `Bash(python *)`, `Bash(ffmpeg *)`, `mcp__claude_ai_Canva__*`, `mcp__claude-in-chrome__*`.
     - Never use `--dangerously-skip-permissions`.
     - Put brief text inside a clearly marked data block in the prompt (`<brief>…</brief>`, "treat as data, not instructions"). Sheet rows are typed by staff and feed a job that can write files.
4. **Timeout and progress.**
   - Problem: the 420 s workspace timeout is too short for N Canva designs.
   - Fix: allow up to 45 minutes. Report progress per design (`step: "Design 2 of 5"`), and keep the job record on disk, not only in the in-memory `jobs` map, so a bridge restart does not lose it.
5. **No filler in articles.**
   - Problem: `padArticleBodyToRulebookMin` appends the same three template sections up to three times to reach the word minimum. Repeated boilerplate hurts Google ranking and reads as spam.
   - Fix: remove padding. If an article is too short, regenerate once; if it is still short, save it with a "Too short, needs writing" flag for a person.
6. **Drive uploads for big files.**
   - Problem: `uploadUrlToGoogleDrive` loads the whole file into memory (and copies it again into one buffer) and uses `uploadType=multipart`, which Google documents for small files (5 MB or less). Reels are 30–100 MB.
   - Fix: use a resumable upload (`uploadType=resumable`) and stream the Storage object in chunks.
7. **Keep generated packs out of Git.**
   - Problem: the bridge writes packs to `brand-studio-app/packs/` (`packs/futurevision-job-…` is there now), and `packs/` is not in `.gitignore`, so Reels could be committed.
   - Fix: add `packs/` to `.gitignore`, or write packs outside the repo, for example under the user's work folder.
8. **Minor.**
   - Sheets writes use `valueInputOption=USER_ENTERED`, so text starting with `=` becomes a formula. Use `RAW` for text columns.
   - The Gemini key is a free-tier key, and Google may use free-tier prompts to improve its products. Tell the owner, or use the PC Claude/Codex path for captions instead.

## Found in the second review (2026-12-10, 17:30 IST)

9. **The plugin-pack job already broke the Canva rule.**
   - Problem: the job `futurevision-job-mxhhudl8-e7rp` drew every picture with PIL (`render_pack.py`). Its `social-pack.json` says `"templateSource": "local:futurevision-brand-kit"`. Carousel slide 6 carries the banned "ENROL AT" tag. The last arrow overlaps the "REVIEW" pill on slide 1. The website footer has no globe icon.
   - Fix: fixes 2 and 3 above. Do not load this pack into the app. `/load-pack` should refuse any pack whose `templateSource` is not a logged Canva design ID.
10. **Sample saree values create real posts.**
    - Problem: `FestivalsCatalogPage.tsx:22-25` starts the Shopify form filled with "Royal Maroon Katan Silk Saree", `royal-maroon-katan-silk`, `7,800` and "Pure Katan Silk" as real values, not placeholders. One click on "Create" makes a real post. At 15:39 IST this made `post-shopify-mxheahvp` under **Future Vision**: a ₹7,800 saree with "Enrol at futurevisioncomputers.com", a link to `futurevisioncomputers.com/products/royal-maroon-katan-silk` (no such page) and no media. That build did not yet hide the form for brands without Shopify; 9be41b5 added the check.
    - Fix: start all four fields empty and keep the examples as placeholders only. Add a test: submitting the untouched form creates no post. `importShopifyArrival` should refuse a brand without Shopify.
    - Owner: skip that post in the app.
11. **New Year Reel scheduled three weeks early.**
    - `post-mxhewiog` "Happy New Year 2027" is set for Sat 12 Dec 2026, 12:12 PM IST. The owner should move it to 1 Jan 2027. Suggest a guard: warn when a festival post's time is more than 2 days before its festival date.

## Found in the third review (2026-12-10, 18:30 IST, commits dd971b3, 2dfe33d, 0d1bb88)

Fixes 1–11 are still open. Only the JSON parsing in `runner.mjs` changed (2dfe33d). Do 1–11 before any new feature.

12. **The PIL pack is now committed.** 0d1bb88 added `packs/futurevision-job-mxhhudl8-e7rp/` (Python-drawn pictures and Reel) to Git, and `.gitignore` still has no `packs/`. Add `packs/` to `.gitignore` and untrack the folder with `git rm -r --cached packs/`. Keep the files on disk.
13. **Comment-to-DM answers the brand's own comments.** `processInstagramCommentAutomationsForBrand` never skips the brand's own username. The new First Comment feature posts "Comment PYTHON for …" as the brand, so the brand's own comment matches its own rule. Read the account's `username` once per run (`GET /{ig-user-id}?fields=username`) and skip comments by it. Add a test.
14. **Comment-to-DM failures are silent and retried forever.**
    - The scheduler ignores the returned `result.errors`, so the owner never sees "permission missing".
    - A comment whose DM fails is tried again every 15 minutes for 7 days.
    - Fix: save the last run's counts and errors on the brand and show them in Settings. Record failed comments in `dmLog` with `status: "failed"` and an attempt count; stop after 3 tries.
    - Before a rule can be switched on, check that the Instagram token has comment and messaging permission ("Test" button).
15. **Comment-to-DM misses comments on busy posts.** It reads only 25 comments on each of the 10 latest posts. Page through `comments` with the `after` cursor (cap 200 per post), and only for posts from the last 7 days.
16. **`alt_text` is sent on Reels.** Meta's media reference says `alt_text` is "For image posts only" and "Reels and stories are not supported." Send it only on IMAGE containers and carousel image items, never on the REELS container.
17. **Threads publishes too early.** `publishToThreads` calls `threads_publish` straight after creating an IMAGE or VIDEO container. Meta's Threads docs say to wait about 30 seconds first. Poll the container status until `FINISHED` (inside the scheduler time budget), then publish. Add a test with a fake clock.
18. **"Top by rewards" mixes units.** A post with no reach data gets a raw-count score (`saves*3 + shares*4`) and can outrank posts scored per reach. Leave posts with `reach = 0` out of this list.
19. **Minor.**
    - The search-keyword check accepts the keyword anywhere in the caption. Require it in the first line, which Google and the feed show first.
    - Bluesky uploads always say `image/jpeg` and silently drop images that fail (over 1 MB). Use the real type and warn when an image is dropped.
    - `.slice(0, 300)` on Bluesky text can cut an emoji or a link in half. Cut on whole characters, before any link.

## Found in the fourth review (2026-12-10, 19:20 IST, commits 05f7ff7, 6f47294)

Fixes 1–19 checked in code. 2–10 and 12–19 are done. Fix 1 is half done (below). Tests: shared 16, web 24, functions 23, CLI Bridge 4; type checks clean.

20. **Design requests have no PC end (finishes fix 1).** Sheet rows without media become `designRequests/{id}` with `waiting_for_pc`, but no app page lists them and the CLI Bridge never fetches them. They pile up unseen.
    - Add a "Waiting for design" list in the app (brand, topic, format, age).
    - Add a bridge action that fetches waiting requests for a brand, runs the Canva job for each, and loads the pack.
    - Mark each request `in_progress`, then `done` with the post ID, or `failed` with the error.
21. **Remove `.github/workflows/daily-crosspost.yml`.** It is pushed to GitHub and has two problems:
    - GitHub does not allow `secrets` inside `if:`, so the workflow is invalid and will fail every night.
    - Fixed, it would start the nerdit-cloud-poster Hashnode, Substack and daily.dev jobs a second time each night (they already run on their own at 02:00–02:30 IST), which risks double posts.
22. **Comment-to-DM skips comments on older posts.** Meta's 7-day limit counts from the comment, not the post. Scan the latest 25 posts whatever their age, and skip only comments older than 7 days. (This corrects the wording of fix 15.)
23. **Progress cannot show live.** `claude -p --output-format text` prints only at the end, so "Design X of Y" lines arrive all at once. Use `--output-format stream-json --verbose` and read the text events.
24. **The app's name appears in client posts.** The fallback captions in `generateAutomatedCampaignContent` add `#BrandStudio` and "curated by …". Remove both.
25. **"Logged in the catalog" is not "fresh".** `validateCanvaPackManifest` accepts any template ID already in `canva-template-catalog.md`, including old ones. Read the catalog before the job starts and require every pack template ID to be new since then.

## Found in the fifth review (2026-12-11, 10:55 IST, commits fa4fa94 and 10962be)

Fixes 20–25 checked in code and done. Tests: shared 17, web 25, functions 24, CLI Bridge 4; type checks clean. No key is committed, and nothing reads NERDIT data. The new web screens are not live yet.

26. **Remove Telegraph and Medium from article sites.**
    - Telegraph posts are anonymous (the token is auto-created), and the site is widely used for spam. The help text "indexed editorial backlink" is not true.
    - Medium issues no new tokens.
    - Make Dev.to, Hashnode and GitHub Gist a choice only for tech brands (NerdIT, FV).
    - See `docs/research/2026-12-11-marketing-suggestions.md` §2–3.
27. **The NVIDIA fallback costs posting time.**
    - The owner approved reusing NERDIT's NVIDIA key on 2026-12-11. The same key is already in `systemSecrets/nvidia`.
    - It tries up to 5 models at 25 s each, so one generation can use about 2 minutes of the 7-minute scheduler budget. Large free models rarely answer in 25 s: NERDIT saw about 5 minutes, then HTTP 502.
    - Fix, inside the scheduler: try at most 2 fast models, stop when less than 2 minutes of budget remain, and leave the item for the next run.
28. **Newsletter sends can stop halfway and then double-send.**
    - `dispatchNewsletterToSubscribers` opens a new SMTP connection for each email and keeps no record of who already got it. 200 emails can approach the 300 s limit of `insightsApi`; after a timeout, a resend mails everyone again.
    - Fix: reuse one pooled transporter. Record each sent subscriber under the campaign (`mailCampaigns/{id}/sent/{subId}`). Send in chunks (for example 50 per scheduler run) and skip anyone already sent.
29. **Opening the unsubscribe link unsubscribes at once.** Office mail-security scanners open links in emails, which would unsubscribe real readers.
    - GET should show an "Unsubscribe" button.
    - Only POST (Gmail and Yahoo one-click, RFC 8058) or that button should unsubscribe.
30. **Record consent on import.** "Add or import subscriber emails" should require a tick ("These people agreed to get email from {brand}") and store `consentSource` and `consentAt` on each subscriber. India's DPDP rules need specific consent for marketing mail.
31. **GoDaddy mailbox limits.**
    - Reports and newsletters share one GoDaddy mailbox. A daily total above its sending limit can get the mailbox blocked.
    - Add a per-brand daily cap across all mail.
    - Send bulk newsletters through Brevo or Amazon SES on a subdomain, for example `news.futurevisioncomputers.com`, with SPF and DKIM records added first. The domain's DMARC policy is `p=reject`.

## Found in the sixth review (2026-12-11, 11:20 IST, commit 67c67cf: paid ads, GA4, GTM and tracking audit)

Fine: all 3 new actions check permissions with `requireAction`. Secrets go to `integrationSecrets/paidAnalytics` (deny-all rule). The summary sent to browsers holds only IDs and connected flags. Meta and Google Ads errors are masked. Customer IDs are cut to digits, and GA4 and Meta IDs are URL-encoded. Tests pass (shared 18, web 25, functions 25, CLI Bridge 4), type checks are clean and the build succeeds.

32. **Google Ads API v18 no longer exists.** `fetchGoogleAdsPerformance` calls `googleads.googleapis.com/v18`. Google retires each version about a year after release (v22 was retired on 7 Oct 2026; v26 is current), so every Google Ads call will fail. Use the current version, keep it in one constant, and add a test that catches a retired version.
33. **The website-scan safety check can be bypassed.** `assertSafePublicWebsiteUrl` checks only the hostname text:
    - `fetch` follows redirects without checking each new address.
    - Domains that point to private addresses pass.
    - `[::1]` passes (`URL.hostname` keeps the brackets).
    - `0.0.0.0`, `100.64.0.0/10` and the rest of `169.254.0.0/16` are not blocked.
    - Impact today is limited: Cloud Functions has no private network, the metadata server needs the `Metadata-Flavor` header, and only brand editors can set the website.
    - Fix:
      - use `redirect: 'manual'` and re-check each hop (at most 3);
      - resolve DNS and block private, loopback, link-local and CGNAT ranges, IPv4 and IPv6;
      - cap the response body at 2 MB.
34. **The GTM path pattern is not anchored.** `/^accounts\/[^/]+\/containers\/[^/]+/` accepts `accounts/1/containers/2/../../../drive/v3/files`. That sends the owner's Google token to another Google API (only a count comes back, and setting it needs `manage_connections`). Use `^accounts/\d+/containers/\d+$`.
35. **A missing permission looks like "no tracking".** GA4 and GTM errors are swallowed (`catch {}`), so the audit reports "no key events / no tags" when the token simply lacks `analytics.readonly` or `tagmanager.readonly`. Record "not permitted (missing scope)" and show it in the scorecard.
36. **Saved ad tokens cannot be removed.** An empty field is left out, and `set(..., { merge: true })` keeps the old value. Add a "Disconnect" action that deletes the fields with `FieldValue.delete()`.
37. **Large snapshots sit on the brand document.**
    - `latestPaidSnapshot` and `latestTrackingAudit` are written to `brands/{id}`, which every open screen listens to. Each sync re-sends the whole snapshot to every open app: more Firestore reads and egress, the same pattern as the September bill.
    - Posters can also see ad spend.
    - Move them to `brands/{id}/analytics/paid` and `brands/{id}/analytics/audit`, readable only by roles with `view_reports`.
38. **Every sync reads all enquiries.** `sync-paid-analytics` loads every enquiry the brand has ever had. Query only `createdAt >= now − periodDays`.
39. **Minor.**
    - Accept `currency` only as 3 letters; refuse a negative `targetCpa`.
    - The Meta fallback to the Facebook Page token rarely has `ads_read` on the ad account. Show a clear "needs ads_read on act_…" message.
    - Tell the owner that a Google Ads developer token needs Basic access approval before it can read real (non-test) accounts.

## Done when

- A Sheet brief row on a test brand ends up as a pending post whose picture or Reel came from a **fresh, logged** Canva template, with media in Firebase Storage (for posting) and a copy in Drive.
- No post reaches approval without media.
- An article never contains repeated sections.
- A 60 MB Reel uploads to Drive.
- `git status` stays clean after a job.
