# New brand setup: design

**Status: DRAFT, awaiting the owner's approval. Not approved for building.** (2026-12-11)

## Why

The owner adds brands: their own, and future client brands. Today:

- "Add new brand" asks about 10 questions and fills the rest with defaults.
- The rest of the setup is spread over 7 Settings tabs.
- Social tokens are pasted by hand and saved without a test (`set-connection` only stores them).
- Nothing shows what is still missing.
- The PC design folder (`brand-studio-plugin/brands/<id>/`) is never created. Only `futurevision` and `nerdit` have one, so PC Canva jobs for Akruti and Shaurya run without brand rules.

Goal: one guided setup. It ends with the brand "100% workable": every feature the brand uses is connected **and tested**.

## Who uses it

The owner, inside the app. It is not client-facing: no invite links and no client sign-in pages.

## Goals

- One place, 7 steps, with a progress bar.
- Basics are filled in automatically from the brand's website.
- Every connection has a **Test** button, and a step turns green only when its test passes.
- A new brand cannot post until its required items pass.
- The owner can leave and resume later.
- Existing brands can open the same checklist to fill their gaps.

## Non-goals

- "Connect with Facebook / Google / …" sign-in buttons. That is approach B, planned later, with Google first.
- Client self-service.
- Meta App Review.
- Creating accounts on any platform. The owner creates the accounts; the app only connects them.

## Anti-goals (a failure even if it works)

- A step marked green because a token was saved but never tested.
- A test that publishes anything public.
- A secret shown back in full in the browser.
- A new scheduled job.

## Approaches

- **A. Step-by-step setup plus a "ready" checklist.** Chosen by the owner on 2026-12-11.
- **B. A, plus real sign-in buttons per platform.** Smoothest, but each platform needs its own sign-in setup, and some need weeks of approval. Comes later, one platform at a time, Google first (Google sign-in already works for Drive and Sheets).
- **C. Checklist only, linking to the existing Settings tabs.** Cheapest, but the Settings tabs are the confusing part today.

## Design

### Setup state

- The brand gets `setup: { status: 'setting_up' | 'ready', steps: Record<SetupStepId, SetupStepState>, updatedAt }`.
  - `SetupStepState` is `{ state: 'todo' | 'skipped' | 'passed' | 'failed', checkedAt?, message? }`.
- Only the server sets `passed` or `failed`, after running the test. A Firestore rule stops the browser from writing `setup`.
- A **new** brand is created with `active: false`. The scheduler, insights and the link-in-bio page already skip inactive brands. The last step sets `active: true` and `status: 'ready'`.
- **Existing** brands stay live (my call). Their checklist only shows gaps. The first time it opens, the server runs every test once to fill in the states.
- The brand menu already lists inactive brands. It shows "Setting up · 60%" next to a brand that is not ready.
- Progress = passed required items ÷ required items.

### The 7 steps

1. **Basics.**
   - Fields: website address (optional), name, industry, handle, call to action, WhatsApp number, branches and locations, report email recipients.
   - "Fill from website" is a server action, `fetch-website-profile`. It loads the homepage once (https only, 10 s timeout, 2 MB cap, private and internal addresses blocked).
   - It reads: title, meta description, `og:image`, icon links, `theme-color`, JSON-LD `Organization`/`LocalBusiness` (name, logo, telephone, address, `sameAs`), `tel:` and `wa.me` links, and links to Instagram, Facebook, LinkedIn, YouTube and Pinterest.
   - It fills only empty fields, and the owner checks them. No AI is used (my call: no prompt sent to a free-tier model).
   - Required: name.
2. **Look.**
   - Fields: light logo and dark logo (uploaded to Storage), primary and accent colours (suggested from `theme-color`), fonts, banned words, design tool, content playbook.
   - Required: the light logo.
3. **Accounts.**
   - The owner picks the platforms this brand uses. Each one gets a card with:
     - plain-English steps for finding the account ID and token;
     - for a client's Facebook or Instagram, the partner route: the client adds the owner's Meta Business account as a partner on their Page and Instagram;
     - the existing paste fields;
     - a **Test** button.
   - `test-connection` makes one read-only call per platform and shows the account name it gets back ("Connected as @…"). It shows the token's expiry date when known and warns when fewer than 14 days are left. The builder confirms each call in the platform's docs:
     - **Instagram:** `GET /{ig-id}?fields=username`
     - **Facebook:** `GET /{page-id}?fields=name`
     - **LinkedIn:** userinfo for a person, or the organization lookup
     - **Pinterest:** `GET /v5/boards/{boardId}`
     - **YouTube:** `channels?part=snippet&mine=true`, after a token refresh
     - **Google Business:** location get
     - **Threads:** `GET /me?fields=username`
     - **Bluesky:** `createSession`
   - The Instagram card also offers the existing `test-dm-permissions`, needed only if comment-to-DM will be used.
   - Required: at least one platform passed, and every platform the owner picked either passed or removed.
   - The platforms picked here also switch on `creative.rulebook.platforms[p].enabled`, so the Composer offers only those platforms.
4. **Website and article sites** (skipped if there is no website).
   - The owner picks the website type (`WebsiteCmsType`) and connects it. **Test** makes a read-only access check, or saves a draft that is never published.
   - The owner picks article sites and connects them: the existing `articleOAuth` for Blogger, WordPress and Tumblr, or keys for the others.
   - Each site gets its own read-only "who am I" test.
   - Required: every item the owner turned on.
5. **Google Sheet and Drive** (optional).
   - Uses the existing `provision-google-sheet` and the Drive folder.
   - **Test** writes and reads back one "Setup check" cell, and lists the Drive folder.
   - Required: only if Sheets or Sheet briefs are switched on.
6. **PC design folder.**
   - A new CLI Bridge endpoint, `POST /setup-brand-folder`, writes `brand-studio-plugin/brands/<id>/brand.json` in the existing shape (`name, handle, logo, logo_dark, ink, accents, fonts, rules, cta, website`) and saves both logos.
   - It never overwrites an existing folder unless the owner confirms.
   - If the bridge is not running, the step says "Start the CLI Bridge on your PC" and stays to-do.
   - Canva has no automatic check, so "Logo uploaded to Canva" is a manual tick with an optional Canva asset ID.
   - Required: yes, unless the brand turns off PC design jobs.
7. **Go live.**
   - A summary shows each item green, red or skipped.
   - **Go live** is enabled only when every required item passed. It then sets `active: true` and `status: 'ready'`.
   - Links to "Make first post" and "Publish link-in-bio page" (optional).

### Keeping it at 100%

- The daily part of the existing 15-minute job re-runs the read-only tests for active brands, within its time budget.
- A failure turns that item red on Home and in the checklist. Posting is not paused automatically (my call: one broken platform should not stop the others).

### Where it lives

- **Web:** a new `BrandSetupPage` that opens after "Add new brand" and from Settings → "Setup checklist". Step 1 replaces the long `AddBrandModal` form. It follows the approved UI redesign: an (i) on every control, plain English and the controls kit.
- **Functions:** new actions in the existing APIs: `fetch-website-profile`, `test-connection`, `test-website`, `test-article-target`, `test-google-workspace`, `set-setup-step` and `go-live`. No new scheduled job.
- **CLI Bridge:** `POST /setup-brand-folder`, behind the existing origin allowlist.

## Constraints

- One scheduled job; never add `onSchedule`.
- Secrets stay server-only (`socialSecrets` and `integrationSecrets` deny all browser reads and writes), and the UI shows masked summaries only.
- Tests are read-only or draft-only. Nothing public is posted.
- The website fetch is guarded: https only, private and internal addresses blocked, timeout and size cap.
- The owner's email and business names go only to the platform being connected.
- Plain English, with an (i) help entry on every control.

## The builder's calls

- The exact test call for each platform, from its current docs.
- Page layout within the redesign kit.
- How the website logo is picked when there are several candidates.
- Whether existing brands get a "Finish setup" banner.

## Calls I made (owner to check)

- Existing live brands stay live while their checklist shows gaps.
- A failed daily re-test marks the item red but does not pause posting.
- "Fill from website" reads the page directly, with no AI.
- The Canva logo is a manual tick.
- Starting a setup needs `create_brand`. Doing the account steps needs `manage_connections`.
