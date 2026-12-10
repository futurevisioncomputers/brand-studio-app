# Brand Studio: UI/UX redesign (easy for any new user)

Date: 2026-12-10. Status: **approved by the owner 2026-12-10**, with the defaults in section 10 (plain English help text; (i) icons on for everyone). Nothing is built yet.

Audience: the owner (to approve) and the tool that builds Brand Studio (to plan from).

## 1. Why

The owner's words: the app "is looking a bit complex, so you don't understand which option to select". He wants it **interactive, user-friendly, icon-based and more spacious**, and **every button, checkbox, box and option menu to have an information (i) icon** that says what it does, so **any new user can use the app without help**.

Who the new users are: staff who post for a brand (Poster), staff who write posts (Brand Manager), managers who approve, and later client staff. Most open the app to do one job ("put up today's Reel", "approve this post") and should never need to read the whole screen.

## 2. What we found (walkthrough of all 12 screens, 2026-12-10)

Reviewed in the app's local demo mode with sample data, desktop (1440 px) and phone (390 px), on the working-tree version (includes the other tool's uncommitted menu groups, step labels and "Show guide" boxes, which are a good start).

Problems, most important first:

1. **Insider words everywhere.** Menu: "Propose Post", "Poster Manual Queue", "Creative & Rulebook", "ROI Reports". Statuses: "Proposed (Pending Manager)", "Partial", "HARD / SOFT". Buttons: "Import Plugin Pack", "Draft via CLI Bridge", "Generate Monthly Snapshot", "Sync Meta / YouTube Insights". A new user cannot guess what these do.
2. **Setup mixed into daily screens.** Articles opens with GitHub token fields before the writing box. Festivals shows a Shopify webhook setup (also for Future Vision, which has no Shopify). Results ends with email delivery settings. Social Accounts shows 6 open forms of raw token fields at once.
3. **Developer controls shown to everyone.** Top bar: "CLI Bridge: Connected (codex)", "Local", "Firebase Connected", a role-switch dropdown. Social Accounts header text names a database path (`brands/futurevision/socialSecrets`).
4. **New post is one 3,200 px page.** Steps 1–3 all show at once with 19 controls, 3 header buttons (one an unlabelled "Auto" dropdown), and a red "Hard Rule Violations" box before the user has typed anything. The Submit button sits at the very bottom, greyed out.
5. **Too many equal buttons, no clear next step.** A post card shows 5 same-weight buttons (Preview, Approve & Schedule, Send to Poster Queue, Edit, Skip). Results has 4 header buttons. Calendar has two filter systems for the same thing (a status dropdown and status pills).
6. **"Calendar" has no calendar.** It is a list. Times read "9/12/2026, 7:00:00 pm".
7. **Colours that alarm.** Results shows zeros in red and every platform bar in red.
8. **No (i) help on controls.** Only a few "Show guide" boxes and some on/off explainer boxes exist. Most fields, checkboxes and buttons have no explanation. Several fields have no label at all (Shopify product slug/price, tracked link fields). Placeholders show another brand ("@akrutisarees" on Future Vision's page).
9. **Cramped text.** About 90 uses of 10–12 px text on the main screens; small grey helper text under every heading.
10. **Phone view is hard to use.** The top bar takes 270 px before any content, the menu is a sideways scroller, and the page scrolls sideways.
11. **Empty screens are dead ends.** "No items waiting in the Poster manual queue right now." with no icon or next step.
12. **Brand identity missing.** Brands show letters ("FU") instead of their logo; platform icons are grey instead of their own colours.

What already works and stays: menu grouped into sections with icons and sub-labels; option cards with icons and a "Selected: best for…" line; on/off explainer pattern; the live post preview; the "what happens next" route strip; the role guide on Team; the 5-tab Rulebook.

## 3. Goals, non-goals, anti-goals

Goals:
- A new staff member can, **without asking anyone**: make a post and send it for approval; approve a post; put up a "post by hand" Reel; find out why a post failed. Target: each task under 5 minutes on first try.
- Every control (button, checkbox, toggle, dropdown, field, option card, menu item, status chip) has an (i) that explains it in plain words.
- Icon-led and spacious: icon + word on every menu item, status and main button; more white space; bigger text.
- Each screen has **one** clear main action.
- Works well on a phone.

Non-goals:
- No change to posting logic, scheduler, rules engine, roles, or the Firestore data shape. This is a front-end (`apps/web`) change only.
- No new features beyond help and navigation (Help page, "Start here" checklist).
- No dark mode. No translation yet (help text is built so a Hindi/Gujarati version can be added later).

Anti-goals (would be a failure even if it works):
- (i) text that repeats the label ("Save: saves the settings").
- More clutter: icons and help that make screens busier instead of calmer.
- Hiding something the owner uses every day, or moving it more than one click further away.
- Breaking the public bio page or any existing test without replacing it.

## 4. Approaches considered

A. **Polish in place.** Add (i) icons, bigger spacing and new names to the current screens; keep every page as it is. Cheapest (about 1 phase). Does not fix setup-in-daily-screens, the long New post page, or the 5-equal-buttons problem, so new users would still not know which option to pick.

B. **Task-first redesign on the current code (recommended).** Keep React, Tailwind and the existing data/context code. Add one help system, plain names, one Settings area for all setup, role-based menus, a real Home, a step-by-step New post, and calmer cards with one main action each. Reuses the existing option cards, toggle cards, preview and route strip. About 5 phases, each shippable alone.

C. **Rebuild on a new component kit** (for example shadcn/ui). Fresh look, but a near-rewrite of 12 screens while another tool is actively changing them, with high risk of clashes and lost fixes. Not worth it: the problem is words, order and grouping, not the component library.

Recommendation: **B**. It fixes the actual reasons users get lost, reuses what works, and can ship one phase at a time.

## 5. The design (approach B)

### 5.1 The (i) help system (the owner's main ask)

- One `InfoTip` part: a small grey (i) icon (lucide `Info`, 16 px) with a 32 px tap area.
  - Desktop: shows on hover after 300 ms; click pins it open.
  - Phone: tap opens it as a bottom sheet.
  - Keyboard: Tab reaches it, Enter opens it, Esc closes it. Screen readers hear "What is <label>?".
  - Built on `@radix-ui/react-popover` (handles screen edges, focus and touch). Builder may swap for an equal accessible popover.
- Placement rule:
  - Fields, dropdowns, checkboxes, toggles: (i) right after the label.
  - Buttons: (i) right next to the button, outside it, so tapping (i) never presses the button.
  - Option cards and menu items: (i) at the card's top-right / at the end of the menu row.
  - Status chips: the chip itself opens the explanation.
- Every help text has the same 3–4 short parts (40 words max in total):
  - **What it does**
  - **When to use it**
  - **What happens next**
  - **Can I undo it?** (only for actions that post, delete, pause or publish)
- All help text lives in **one file**, `apps/web/src/help/helpText.ts`, keyed by a stable id such as `composer.format.reel` or `calendar.action.approve`. Screens never hard-code help text. This keeps wording consistent and makes translation possible later.
- **Enforced, not hoped for.** The shared controls (`Field`, `ActionButton`, `Toggle`, `CheckOption`, `OptionCard`, `NavItem`) take a required `helpId` typed as `keyof typeof helpText`. A missing or misspelt id fails the TypeScript build. One unit test also checks that every help entry has "what" and "when" text and stays under 40 words.
- **Help icons switch** in the profile menu: "Show (i) help icons", on by default for every user, remembered in the browser (localStorage). Experienced staff can turn them off for a calmer screen.
- **Help page** (`?` button in the top bar; a new `help` tab in the existing tab switcher, no router needed): all help texts searchable, grouped by screen, plus three short how-to guides: "Make your first post", "Approve a post", "Connect Instagram".

Sample help texts (tone to follow):

| Control | Help text |
|---|---|
| Approve (button) | **What:** says this post is good to go. **Next:** it goes out by itself at the time shown. **Undo:** you can edit or skip it from Calendar until it goes out. |
| Post by hand (toggle) | **What:** for Reels that need Instagram music or Story stickers. **Next:** after approval it waits in "Post by hand" with a download button and caption to copy. Nothing goes out by itself. |
| Festival extra slot (checkbox) | **What:** lets this day have 1 more post than your normal limit of 2. **When:** festival or admission days. |
| Pause posting (switch) | **What:** stops all automatic posts for this brand now. Nothing is deleted. **Undo:** switch it back on; waiting posts go out at their next time. |
| Tracked link (field) | **What:** a short link that counts clicks, then opens your page or WhatsApp. **When:** one per post, to see which post brings enquiries. |
| Reel / Short (option card) | **What:** a vertical video (9:16), up to 45 seconds. **Where:** Instagram, Facebook, YouTube Shorts. **Next:** Reels with Instagram music go to "Post by hand". |

### 5.2 Plain names

Menu:

| Now | New |
|---|---|
| Overview | Home |
| Calendar & Queue | Calendar |
| Propose Post | New post |
| Poster Manual Queue | Post by hand |
| Articles Studio | Articles |
| Enquiry Inbox | Enquiries |
| Link-in-Bio & Links | Bio page & links |
| Festivals & Catalog | Festivals & products |
| ROI Reports | Results |
| Social Accounts, Creative & Rulebook, Team & Roles | Settings (tabs, see 5.4) |

Statuses (one icon + one colour + one word each, used everywhere):

| Now (`SocialPostStatus`) | New | Icon | Colour |
|---|---|---|---|
| Proposed (Pending Manager) (`pending`) | Waiting for approval | clock | amber |
| Scheduled (Auto) | Scheduled | calendar-check | blue |
| Poster Manual Queue | Post by hand | hand | purple |
| Posting | Posting now | loader | blue |
| Posted | Posted | check-circle | green |
| Partial | Posted on some | circle-half | amber |
| Failed | Needs fix | alert-triangle | red |
| Skipped | Skipped | skip-forward | grey |

Buttons: "Import Plugin Pack" → "Import posts from file"; "Draft via CLI Bridge" + "Auto" dropdown → one "Write with AI" button (provider choice moves to Settings → System); "Approve & Schedule" → "Approve"; "Send to Poster Queue" → "Approve, post by hand"; "Generate Monthly Snapshot" → "Save this month's report"; "Sync Meta / YouTube Insights" → "Refresh numbers"; "Print / Save Client ROI PDF" → "Download PDF". Rule badges: HARD → "Must fix", SOFT → "Tip".

### 5.3 Layout, spacing, type

- **Top bar: one row, 64 px.** Logo · brand switcher (shows the brand's real logo) · `?` Help · profile menu. The profile menu holds name and role, "Show (i) help icons", and Sign out. "Add brand" moves into the brand switcher's list. CLI Bridge, Firebase, Local and the role-switch move to Settings → System (admins only).
- **Text sizes:** body 14 px (was 12), labels 14 px semibold, helper text 13 px, page titles 24 px, inputs 16 px (stops phones zooming in). Nothing under 12 px.
- **Spacing:** 8 / 12 / 16 / 24 / 32 px scale; card padding 24 px; 20 px between form rows; 32 px between sections. Forms one column, max 720 px wide.
- **Buttons:** at least 44 px tall. One filled main button per screen section; the rest outline or inside a "More" (⋯) menu.
- **Colours:** stay light (owner's rule). Red only for "Needs fix" and "Must fix". Zeros and charts in neutral or brand colour. Platform icons in their own brand colours.
- Design values go into Tailwind v4 `@theme` in `index.css` so every screen uses the same sizes and colours.

### 5.4 Navigation and roles

Desktop sidebar (icons + words):

```
Home
CREATE    New post · Articles
PLAN      Calendar · Post by hand · Festivals & products
GROW      Enquiries · Bio page & links · Results
          Settings
```

Each role sees only what it can use (today Poster also sees Articles, Festivals and Bio page, which they cannot act on):
- Poster: Home, Post by hand, Calendar (view only).
- Brand Manager (writer): Home, New post, Articles, Calendar, Enquiries.
- Manager: all of the above + approvals on Home, Results, Bio page & links, Festivals & products.
- Admin: everything + Settings.

**Settings** collects all setup in one place, as tabs: Brand style & rules (the current 5-tab Rulebook) · Connected accounts · Website for articles (moved from Articles) · Shopify (moved from Festivals, shown only for brands with Shopify) · Report emails (moved from Results) · Team · System (CLI Bridge, Firebase status, AI provider).

Phone (under 1024 px): a bottom bar with 5 icons: Home · Calendar · **+ New post** (centre, filled) · Enquiries · More. The top bar shrinks to 56 px. No page scrolls sideways.

### 5.5 Screens

**Home (task-first).** Replaces Overview.

```
Good afternoon, Siddharth            [Future Vision ▾]

NEEDS YOU NOW
[🕒 1 waiting for approval →] [✋ 0 to post by hand] [📥 0 new enquiries]

QUICK ACTIONS
[＋ New post]  [📝 New article]  [🔗 New tracked link]  [📊 See results]

COMING UP                                  [Open calendar →]
▢ Thu 10 Dec, 7:00 PM  Reel  ◎ IG ◎ FB ◎ YT   Scheduled
▢ Fri 11 Dec, 11:30 AM Post  ◎ IG ◎ FB         Waiting for approval

START HERE (until done)    ✓ Add logo  ○ Connect Instagram  ○ Set posting times
```

The "How Brand Studio keeps every brand safe" strip moves to the Help page. The monthly quota card moves to Results.

**New post: a real step-by-step (wizard).** One step per screen, with a progress bar "Step 1 of 4" and Back / Next. Live preview fixed on the right (desktop) or behind a "Preview" button (phone).

1. **What and where:** title; format cards with a shape picture (4:5 square-ish, 9:16 tall); platform buttons with their brand logos. A greyed platform shows why in its (i) ("LinkedIn has no Stories").
2. **Picture or video, and words:** upload with check results shown as ticks; caption with platform tabs (Instagram · Facebook · LinkedIn, the last two "same as Instagram" unless changed); "Write with AI"; tracked link picker.
3. **When:** date and time in India time; "Best times" chips (11:30, 19:00) one tap to fill; "Post by hand" switch with its route preview; "Festival extra slot" and "AI-made image" checkboxes.
4. **Check and send:** the checklist (Must fix / Tip), the "what happens next" strip, and "Send for approval".

Errors appear only after a field is touched or Next is pressed, and next to the field they belong to, not in a red box at the top.

```
Step 1 of 4  ●━━━○━━━○━━━○                         [Preview ▸]
What are you posting?
┌ ▭ Picture post (i) ┐ ┌ ▭▭ Carousel (i) ┐ ┌ ▯ Story (i) ┐ ┌ ▯▶ Reel (i) ┐
Where should it go?
[◎ Instagram] [◎ Facebook] [◎ LinkedIn] [◌ YouTube (i)] [◌ Pinterest (i)]
                                                       [Back]  [Next →]
```

**Calendar.** Month / Week / List switch (List = today's view). Each post shows thumbnail, platform icons, status chip, time as "Thu 10 Dec, 7:00 PM". One row of status filter pills; the duplicate status dropdown goes. Clicking a post opens a side panel with the preview and the actions.

**Approval panel** (from Calendar or Home):

```
[ preview ]   Ready to go?
              [✓ Approve, posts automatically (i)]   (main)
              [✋ Approve, post by hand (i)]
              [✎ Edit (i)]
              ⋯ Skip
```

These are the existing actions, renamed and ranked. "Send back with a note" would need a new status and is not part of this plan.

**Post by hand.** Each item: big preview, "Download video", "Copy caption", "Open Instagram", then "Mark as posted (paste link)". Empty state: icon + "Nothing to post by hand. Reels that need Instagram music will appear here." The Google Business checklist stays, with a note that it resets every Monday.

**Connected accounts** (Settings). One row per platform: brand-colour logo, account name, status (Connected / Not connected / Needs reconnect). "Connect" opens a side drawer: step 1 where to find the ID (link to the platform page), step 2 paste fields (each with (i)), step 3 "Test connection". Token fields never show on the main screen. "Auto-posting" becomes a clear switch "Posting for this brand: On / Paused" with a confirm before pausing.

**Results.** One row of 4 headline numbers (Reach, Clicks, Enquiries, Posts this month) with icons and "vs last month" arrows (only when last month's saved report exists); neutral colours; charts below; "Download PDF" as the main button, "Refresh numbers" and "Save this month's report" in a ⋯ menu. Raw keys like `Google_business` shown as "Google Business".

**Bio page & links.** Two tabs. *Bio page:* editor on the left, phone preview on the right, the publish setting as one switch "Page is live / Page is hidden" with (i). *Tracked links:* a list with clicks per link; "New link" opens a drawer (WhatsApp or website choice cards, labelled fields).

**Enquiries.** The list comes first; "Add enquiry by hand" opens a drawer instead of sitting on top of the page.

**Articles.** List of articles with status; "New article" opens the editor. Website connector setup moves to Settings.

**Festivals & products.** List of events with "Add event". The Shopify product part shows only for brands that have Shopify; every field gets a label.

**Team.** The role guide stays; "Invite" opens a drawer.

**Public bio page** (`/b/<slug>`). Show the brand's real logo instead of initials; the enquiry button reads "Send enquiry" (not the brand's call-to-action text).

### 5.6 Empty states and feedback

- Every empty list: an icon, one line saying what will appear here, and the button that fills it.
- Every save, approve or connect: a short toast at the bottom ("Approved. Goes out Thu 10 Dec, 7:00 PM. [View]") instead of only a silent change. No Undo button: the app has no undo action today; the toast points to where the item can be edited or skipped.
- Risky actions (Publish now, Pause posting, Delete, Skip) ask once in plain words and say whether it can be undone.

## 6. Build order (each phase ships on its own)

Phase 0 (before anything): the other tool commits its current uncommitted work (40 files). The redesign touches the same screens and must start from a clean, committed base.

1. **Foundation:** design values (`@theme`), `InfoTip` + `helpText.ts` + typed shared controls, status vocabulary and icons, new names, one-row top bar, Settings area with setup moved into it.
2. **Navigation and Home:** grouped sidebar, role-based menus, phone bottom bar, task-first Home, "Start here" checklist.
3. **Posting flow:** New post wizard, Calendar views, approval panel, Post by hand. (This is the flow the owner asked about first.)
4. **Other screens:** Connected accounts drawer, Results, Bio page & links tabs, Enquiries, Articles, Festivals & products, Team, public bio page fixes.
5. **Help and polish:** Help page with search and 3 guides, help icons switch, phone pass, accessibility pass (WCAG AA contrast, keyboard use, screen reader labels).

Rough size: phases 1–3 are the bulk; 4–5 are smaller.

## 7. How we know it worked

- **Test with 2 staff who have never used the app.** Tasks: (1) make a Reel post for Future Vision for tomorrow 11:30 and send it for approval; (2) approve it; (3) put up a "post by hand" Reel; (4) find why a post failed. Watch without helping. Pass: each task done under 5 minutes with no questions.
- Automated: build fails on any control without a valid `helpId`; existing tests updated for new names and still pass; a phone-width (390 px) test shows no sideways scroll on every screen.

## 8. Constraints

- Front end only (`apps/web`). No change to functions, rules, scheduler or data. Only the web app needs deploying, and only with the owner's approval.
- Do not start until Phase 0 is done.
- Keep light backgrounds.
- Keep all current behaviour; renamed labels must map to the same actions.
- `App.test.tsx` and other tests use current labels; update them in the same change.

## 9. Left to the builder

- Exact icons per item (lucide set; brand logos from simple-icons or official SVGs in brand colours).
- Popover library (Radix suggested), animation timings, exact breakpoints.
- Final wording of every help text, following the 4-part format, 40-word limit and the samples above.
- Whether Calendar month view is built in-house or with a small library.

## 10. Owner decisions (2026-12-10)

- Help text language: **plain English only** for now. The single help file keeps a later Hinglish / Gujarati version possible.
- "Show (i) help icons": **on by default for everyone**; each user can switch it off.
