# Brand Studio Phase 1 (Shell on Firebase) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the `brand-studio-app/` prototype into the design's phase 1: close the open security gaps, add approval modes, account access and Free/Paid plans, and run the app on Firebase (Google sign-in, invites, Firestore data, versioned rulebooks, audit log, media library) with Future Vision as the pilot brand.

**Architecture:** Keep the prototype's monorepo (`packages/shared` pure logic, `apps/web` React, `apps/functions` Cloud Functions v2). Move the web app's data behind a `StudioStore` interface with two implementations: `LocalStore` (today's browser demo) and `FirestoreStore` (real project). Server-only work (secrets, signed URLs, invites, audit) stays in Cloud Functions; Firestore and Storage rules enforce roles.

**Tech Stack:** TypeScript, React 19 + Vite, Firebase JS SDK 12, firebase-admin 13, firebase-functions 6 (v2 API), Firestore, Cloud Storage, Firebase Auth (Google), vitest 4, @firebase/rules-unit-testing 6, Firestore + Storage emulators (Java 21).

**Spec:** `../brand-studio-plugin/docs/superpowers/specs/2026-12-08-brand-studio-app-design.md` (approved by the owner 2026-12-08). Phase 1 of section 13, plus sections 6, 7.1 (items 19–20 data), 8.6, 8.7 (configuration only), 8.8, 9 (versioning), 11.

## Global Constraints

- Separate Firebase project on the new Google account and billing account. Nothing in this plan reads or writes the NERDIT project.
- Tokens, Shopify secrets and other keys are Admin-SDK only: Firestore rules `allow read, write: if false` on `brands/{id}/socialSecrets`, `brands/{id}/integrationSecrets`, `enquiryRateLimits`; `audit` is written by functions only.
- No new `onSchedule` function in this plan (spec: one scheduler job, `tick`, arrives in Plan 2). HTTPS functions and Firestore triggers are allowed.
- Staff sign-in: Google provider with no extra scopes (email and profile only).
- Roles: `globalRole` `admin` | `manager` covers all brands; `brandRoles[brandId]` `manager` | `brand_manager` | `poster`; no globalRole + empty `brandRoles` = zero brands. Brand managers never approve.
- No unbounded Firestore listeners: non-global users always filter by `brandId`; `socialPosts`, `articles`, `enquiries`, `media` listeners also filter `updatedAt >= now - 60 days`.
- Every client write sets `updatedAt` (ISO string) and `updatedBy` (the signer's uid).
- Month keys and displayed times are IST (Asia/Kolkata) via the existing `istDayAndTime`.
- Deploys only through the existing `workflow_dispatch` + `DEPLOY` gate after owner approval. The executor never pushes or deploys.
- One builder at a time in `brand-studio-app/` (another tool has also committed here). Run `git log --oneline -3` before each task; stop and report if commits appeared that this plan did not make.
- Work on branch `phase1-shell` created from `master`. Node 22, npm workspaces.
- Emulator tests need Java 21 on PATH (this PC has Java 17; a portable Temurin 21 JRE works, see README).

### Data names (decision: keep the prototype's names; meaning matches spec section 11)

| Spec | Built as |
|---|---|
| `posts/{id}` | `socialPosts/{id}` |
| `secrets/{brandId}__{platform}` | `brands/{id}/socialSecrets/{platform}`, `brands/{id}/integrationSecrets/{name}` |
| `brands/{id}/accounts/{platform}` | `brands/{id}/socialConnectionStatus/{platform}` (+ `access`) |
| `users {role, brandIds, active}` | `users {globalRole, brandRoles, status}` |
| `brands/{id}.rulebookVersion` | `brands/{id}.creative.rulebook.version` (live copy) + `brands/{id}/rulebooks/{version}` (history) |
| `linkStats/{code}__{date}` | `dailyLinkClicks/{code}_{date}` |
| `brands/{id}.package` | `plans/{planId}` + `brands/{id}.planId` |

### Not in this plan

- Plan 2 (posts): approval-mode behaviour in `tick` (every 5 minutes, replacing `runScheduledSocialPosts`), per-platform manual routing for accounts with `access: 'none'`, publisher port from NERDIT, per-item rule override with typed reason, plan over-limit confirmation.
- Plan 3 (articles + connectors, Shopify product sync and sold-out flags), Plan 4 (NERDIT cut-over), Plan 5 (MCP + Shaurya onboarding), Plan 6 (growth: monthly report, enquiry DMs).
- Deferred from spec section 6: mirroring roles into Auth custom claims. Rules keep reading `users/{uid}` (one cached read per request); revisit if Firestore reads grow.

## Review Focus

1. A Google account that signs in with no invite: the "not invited" screen with that email and a sign-out button, no data listeners started. Test: Task 9 (`resolveSession`), Task 11 (`decideClaim`).
2. A user disabled while the app is open: the screen switches to "Your access is turned off" on the next profile snapshot; listener permission errors do not crash the app. Test: Task 9, Task 10 (`onError` path).
3. Two managers saving the same brand's rulebook at once: both saves land as consecutive versions with two history records. Test: Task 12.
4. An invite typed as ` Owner@Gmail.com ` matches the Google sign-in `owner@gmail.com`. Test: Task 11.
5. Google sign-in pop-up closed or blocked: back to the sign-in button (closed) or a clear "Allow pop-ups" message (blocked), never a blank screen. Test: Task 9.

---

### Task 1: Enquiry endpoint: trusted client IP, known values, inactive brands

**Files:**
- Modify: `apps/functions/src/phase2.ts`, `apps/functions/src/index.ts` (`submitEnquiry`)
- Modify: `packages/shared/src/types.ts` (add `PUBLIC_ENQUIRY_SOURCES`)
- Test: `apps/functions/tests/backend.test.ts`

**Interfaces:**
- Produces: `clientIpFrom(xff: string | undefined, trustedHops: number, fallback: string): string`; `parsePublicEnquiry(body: unknown): { ok: true; value: { brandId: string; source: EnquirySource; platform?: SocialPlatform; sourcePostId?: string; customerName: string; contact: string; message: string; honeypot?: string } } | { ok: false; error: string }`; `PUBLIC_ENQUIRY_SOURCES: readonly EnquirySource[] = ['link_in_bio', 'web_form', 'whatsapp_click']`; `BRAND_ENQUIRY_CEILING = { windowMs: 15 * 60_000, maxPerWindow: 60 }`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('public enquiry guards', () => {
  it('clientIpFrom takes the entry added by Google, not the sender-written first entry', () => {
    expect(clientIpFrom('9.9.9.9, 8.8.8.8, 2.2.2.2', 1, 'x')).toBe('2.2.2.2');
    expect(clientIpFrom('2.2.2.2', 1, 'x')).toBe('2.2.2.2');
    expect(clientIpFrom('1.1.1.1, 2.2.2.2, 3.3.3.3', 2, 'x')).toBe('2.2.2.2');
    expect(clientIpFrom(undefined, 1, 'x')).toBe('x');
    expect(clientIpFrom(' , ', 1, 'x')).toBe('x');
  });
  it('parsePublicEnquiry rejects unknown sources, platforms and non-strings', () => {
    const base = { brandId: 'akruti-sarees', customerName: 'Ravi', contact: '9999999999', message: 'MOQ?' };
    expect(parsePublicEnquiry({ ...base, source: 'ig_dm' }).ok).toBe(false);
    expect(parsePublicEnquiry({ ...base, source: { a: 1 } }).ok).toBe(false);
    expect(parsePublicEnquiry({ ...base, platform: 'tiktok' }).ok).toBe(false);
    expect(parsePublicEnquiry({ ...base, sourcePostId: 'x'.repeat(129) }).ok).toBe(false);
    const ok = parsePublicEnquiry(base);
    expect(ok.ok && ok.value.source).toBe('link_in_bio');
  });
  it('brand ceiling blocks the 61st enquiry in 15 minutes', () => {
    const now = 1_000_000;
    expect(evaluateRateLimitBucket({ windowStartMs: now, count: 60 }, now + 1, BRAND_ENQUIRY_CEILING).allowed).toBe(false);
    expect(evaluateRateLimitBucket({ windowStartMs: now, count: 59 }, now + 1, BRAND_ENQUIRY_CEILING).allowed).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/functions run test -- -t "public enquiry guards"`
Expected: FAIL (`clientIpFrom` / `parsePublicEnquiry` not exported).

- [ ] **Step 3: Implement**

- `clientIpFrom` in `phase2.ts`: split on `,`, trim, drop empties; return `entries[entries.length - trustedHops] ?? entries[0] ?? fallback`.
- `parsePublicEnquiry` in `phase2.ts`: every field must be a string when present; `source` defaults to `'link_in_bio'` and must be in `PUBLIC_ENQUIRY_SOURCES`; `platform` must be in `SOCIAL_PLATFORMS`; `sourcePostId` ≤ 128 chars; honeypot field name stays `website_hp`. Length caps stay in `prepareEnquiryDoc`.
- `evaluateRateLimitBucket(existing, nowMs, limits = { windowMs: ENQUIRY_LIMITS.rateWindowMs, maxPerWindow: ENQUIRY_LIMITS.maxPerWindow })`: add the optional third parameter; the existing behaviour is the default.
- `submitEnquiry`: IP from `clientIpFrom(String(req.headers['x-forwarded-for'] || ''), Number(process.env.TRUSTED_PROXY_HOPS || 1), 'unknown')`; check two buckets in one transaction: per IP (`enquiryRateLimits/{brandId}_{hash}`, existing limits) and per brand (`enquiryRateLimits/brand_{brandId}`, `BRAND_ENQUIRY_CEILING`); refuse when either is full (429). A brand with `active !== true` answers 404 `Brand not found.` exactly like a missing brand.

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace=@brand-studio/functions run test`
Expected: PASS, all tests.

- [ ] **Step 5: Commit**

```bash
git add apps/functions packages/shared/src/types.ts
git commit -m "fix(security): trusted client IP, brand-wide enquiry ceiling, strict enquiry fields"
```

### Task 2: Shopify webhook: new products only, created once

**Files:**
- Modify: `apps/functions/src/phase2.ts`, `apps/functions/src/index.ts` (`shopifyWebhook`)
- Test: `apps/functions/tests/backend.test.ts`

**Interfaces:**
- Produces: `planShopifyWebhook(topic: string, brand: BrandProfile | undefined, body: unknown): { action: 'create'; postId: string; product: ShopifyProductInput } | { action: 'ignore'; reason: string } | { action: 'reject'; status: 400 | 404; error: string }`; `isAlreadyExists(err: unknown): boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('shopify webhook plan', () => {
  const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
  const product = { id: '8123', title: 'Banarasi Silk', handle: 'banarasi-silk', priceInr: '4500', imageUrl: 'https://cdn.shopify.com/a.jpg', inStock: true };
  it('only products/create makes a draft', () => {
    expect(planShopifyWebhook('products/update', akruti, product).action).toBe('ignore');
    const plan = planShopifyWebhook('products/create', akruti, product);
    expect(plan).toMatchObject({ action: 'create', postId: 'shopify-akruti-sarees-8123' });
  });
  it('refuses brands whose website is not Shopify', () => {
    const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
    expect(planShopifyWebhook('products/create', fv, product)).toMatchObject({ action: 'reject', status: 404 });
  });
  it('rejects payloads without id or title', () => {
    expect(planShopifyWebhook('products/create', akruti, { title: 'x' })).toMatchObject({ action: 'reject', status: 400 });
  });
  it('recognises Firestore ALREADY_EXISTS', () => {
    expect(isAlreadyExists({ code: 6 })).toBe(true);
    expect(isAlreadyExists({ code: 'already-exists' })).toBe(true);
    expect(isAlreadyExists(new Error('x'))).toBe(false);
  });
});
```

Shopify sends `id` as a number in real payloads; `planShopifyWebhook` converts it with `String(body.id)` before building `ShopifyProductInput`.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/functions run test -- -t "shopify webhook plan"`
Expected: FAIL (not exported).

- [ ] **Step 3: Implement**

`shopifyWebhook` order: HMAC check (unchanged, before anything else) → `planShopifyWebhook(String(req.headers['x-shopify-topic'] || ''), brand, req.body)` → `ignore` answers 200 `{ ok: true, ignored: reason }`; `reject` answers its status; `create` calls `db().doc('socialPosts/' + postId).create(draft)`; when `isAlreadyExists(err)` answer 200 `{ ok: true, duplicate: true }`. Remove the `set(..., { merge: true })`.

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace=@brand-studio/functions run test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/functions
git commit -m "fix(security): Shopify webhook creates drafts once, only for products/create on Shopify brands"
```

### Task 3: Tracked links: code format, allowed destinations, redirect never 500

**Files:**
- Modify: `packages/shared/src/roi.ts`, `packages/shared/src/types.ts` (`BrandProfile.allowedLinkDomains?: string[]`)
- Modify: `apps/functions/src/phase2.ts`, `apps/functions/src/index.ts` (`trackRedirect`)
- Modify: `apps/web/src/context/StudioContext.tsx` (`createTrackedLink` refuses a disallowed destination), `apps/web/src/pages/BrandSettingsPage.tsx` (edit `allowedLinkDomains`)
- Modify: `firestore.rules` (`trackedLinks`)
- Test: `packages/shared/tests/shared.test.ts`, `apps/functions/tests/backend.test.ts`, `tests/firestore.rules.test.ts`

**Interfaces:**
- Produces: `isAllowedDestination(url: string, brand: Pick<BrandProfile, 'website' | 'allowedLinkDomains'>): boolean`; `LINK_CODE_RE = /^[a-z0-9-]{4,32}$/`; `isValidLinkCode(code: string): boolean`.

- [ ] **Step 1: Write the failing tests**

```ts
it('isAllowedDestination: https on brand domains, extra domains, or wa.me', () => {
  const b = { website: 'https://akrutiwholesale.com', allowedLinkDomains: ['instagram.com'] };
  expect(isAllowedDestination('https://akrutiwholesale.com/bridal', b)).toBe(true);
  expect(isAllowedDestination('https://shop.akrutiwholesale.com/x', b)).toBe(true);
  expect(isAllowedDestination('https://www.instagram.com/p/1', b)).toBe(true);
  expect(isAllowedDestination('https://wa.me/919999999999', b)).toBe(true);
  expect(isAllowedDestination('http://akrutiwholesale.com', b)).toBe(false);
  expect(isAllowedDestination('https://akrutiwholesale.com.evil.example', b)).toBe(false);
  expect(isAllowedDestination('javascript:alert(1)', b)).toBe(false);
  expect(isAllowedDestination('https://x.example', { website: '' })).toBe(false);
});
```

```ts
it('isValidLinkCode', () => {
  expect(isValidLinkCode('fv-reel-01')).toBe(true);
  expect(isValidLinkCode('AB')).toBe(false);
  expect(isValidLinkCode('a/b/c/d')).toBe(false);
});
```

Rules test (append to `tests/firestore.rules.test.ts`): Akruti brand manager `setDoc('trackedLinks/ak-http', { brandId: 'akruti-sarees', code: 'ak-http', targetType: 'url', destinationUrl: 'http://akrutiwholesale.com', clicks: 0 })` fails; same with doc id `AB` fails; `https://` with id `ak-good` succeeds.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/shared run test` and `npm --workspace=@brand-studio/functions run test`
Expected: FAIL (not exported).

- [ ] **Step 3: Implement**

- `isAllowedDestination`: parse with `new URL`, protocol must be `https:`; host equals or ends with `.` + a host taken from `brand.website` or `allowedLinkDomains` (strip `www.`), or equals `wa.me`.
- `trackRedirect`: whole body in try/catch (`sendError`); invalid code → 404 before any read; if the resolved URL is not allowed (WhatsApp links are built from the brand number, so they always pass) → redirect to `brand.website` when that is allowed, else 404 `Link unavailable.`; no click counted for refused links.
- Rules, `trackedLinks` create and update add: `code.matches('^[a-z0-9-]{4,32}$') && (request.resource.data.targetType == 'whatsapp' || request.resource.data.destinationUrl.matches('^https://.*'))`.

- [ ] **Step 4: Run to verify pass**

Run: `npm test` then `npm run test:rules`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages apps firestore.rules tests
git commit -m "fix(security): tracked link code format, https brand-domain destinations, safe redirect"
```

### Task 4: Storage lockdown

**Files:**
- Modify: `storage.rules`, `firebase.json` (storage emulator port `9199`), `package.json` (`test:rules`), `.github/workflows/ci-deploy.yml`
- Create: `tests/storage.rules.test.ts`

**Interfaces:**
- Produces: script `test:rules` = `firebase emulators:exec --only firestore,storage --project brand-studio-rules-test "npx vitest run tests"` (later tasks add files under `tests/`).

- [ ] **Step 1: Write the failing test**

```ts
it('no browser can read or write brand media directly', async () => {
  const anon = testEnv.unauthenticatedContext().storage();
  const admin = testEnv.authenticatedContext('u-admin').storage();
  await assertFails(anon.ref('brands/futurevision/media/m1/a.png').getDownloadURL());
  await assertFails(admin.ref('brands/futurevision/media/m1/a.png').put(new Uint8Array([1])));
});
```

(`.storage()` returns the compat Storage object; use its `ref(path)` methods.)

(Seed `users/u-admin` as in the existing rules test; set up `initializeTestEnvironment` with `storage: { rules, host: '127.0.0.1', port: 9199 }`.)

- [ ] **Step 2: Run to verify failure**

Run: `npm run test:rules`
Expected: FAIL (anonymous read currently allowed by `allow read: if true`).

- [ ] **Step 3: Implement**

`storage.rules`: one `match /{allPaths=**} { allow read, write: if false; }`. Media moves through server-signed URLs (Task 14). Update the CI verify step to call `npm run test:rules`.

- [ ] **Step 4: Run to verify pass**

Run: `npm run test:rules`
Expected: PASS (Firestore + Storage suites).

- [ ] **Step 5: Commit**

```bash
git add storage.rules firebase.json package.json .github tests/storage.rules.test.ts
git commit -m "fix(security): lock Cloud Storage to server-signed URLs only"
```

### Task 5: Store interface and LocalStore

**Files:**
- Create: `apps/web/src/store/types.ts`, `apps/web/src/store/LocalStore.ts`
- Modify: `apps/web/src/context/StudioContext.tsx` (becomes UI state + delegation), every page that uses a mutation's return value (await it)
- Test: `apps/web/tests/LocalStore.test.ts`, existing `apps/web/tests/App.test.tsx`

**Interfaces:**
- Produces:
  - `interface StudioSnapshot { users: UserProfile[]; brands: BrandProfile[]; connections: Record<string, SocialConnectionSummary[]>; posts: SocialPost[]; articles: BrandArticle[]; trackedLinks: TrackedLink[]; enquiries: Enquiry[]; festivals: FestivalEvent[] }`. Task 8 adds `plans: ClientPlan[]`; Task 14 adds `media: MediaItem[]`.
  - `interface StudioStore { subscribe(listener: (s: StudioSnapshot) => void, onError?: (e: Error) => void): () => void; ...mutations }` where the mutations are exactly today's `StudioContextValue` mutations (`addBrand` … `upsertUser`, `resetLocalDemo`), same parameters, each returning `Promise<T>` of today's return type.
  - `createLocalStore(storage: Storage = window.localStorage): StudioStore`.
  - Later tasks add to `StudioStore`: `saveRulebook`, `setAccountAccess`, `savePlan`, `inviteUser`, `revokeInvite`, `uploadMedia`, `mediaViewUrl`.

- [ ] **Step 1: Write the failing test**

```ts
it('LocalStore emits snapshots and persists mutations', async () => {
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } as unknown as Storage;
  const store = createLocalStore(storage);
  const seen: StudioSnapshot[] = [];
  const stop = store.subscribe((s) => seen.push(s));
  const brand = await store.addBrand({ name: 'Test Brand', industryLabel: 'Retail', website: 'https://test.example', handle: '', cta: 'Visit', primaryColor: '#111111', accentColor: '#222222', designTool: 'canva', interestSkill: 'interest-local-retail-d2c', allowAiProductImages: false, cmsType: 'none' });
  expect(seen.at(-1)!.brands.some((b) => b.id === brand.id)).toBe(true);
  expect(JSON.parse(mem.get('brand-studio:local-state:v5')!).brands.some((b: { id: string }) => b.id === brand.id)).toBe(true);
  stop();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/web run test -- LocalStore`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

Move state, `loadState`, persistence and every mutation body out of `StudioContext.tsx` into `LocalStore.ts` unchanged in behaviour. `StudioContext` keeps `activeTab`, `activeBrandId`, the signed-in user, derived values (`visibleBrands`, `activeBrand`, `activeBrandRole`, `can`) and forwards mutations to the store. Missing fields in older saved state get defaults in `loadState` (no storage-key bump).

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace=@brand-studio/web run test` and `npm run typecheck`
Expected: PASS; existing App tests pass (switch synchronous `getBy*` after mutations to `findBy*` where needed).

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "refactor(web): move data behind StudioStore with LocalStore implementation"
```

### Task 6: Approval modes (configuration)

**Files:**
- Create: `packages/shared/src/approval.ts` (export from `index.ts`)
- Modify: `packages/shared/src/types.ts` (`BrandRulebook.approval`), `packages/shared/src/seeds.ts`, `apps/web/src/store/LocalStore.ts` (`addBrand` default), `apps/web/src/pages/BrandSettingsPage.tsx`
- Test: `packages/shared/tests/shared.test.ts`, `apps/web/tests/App.test.tsx`

**Interfaces:**
- Produces: `type ApprovalMode = 'human' | 'auto' | 'auto_if_no_reply'`; `type ApprovalScope = SocialFormat | 'article'`; `BrandRulebook.approval: { mode: ApprovalMode; perFormat: Partial<Record<ApprovalScope, ApprovalMode>>; noReplyDeadlineMinutes: number }`; `resolveApprovalMode(rulebook: BrandRulebook, scope: ApprovalScope): ApprovalMode`; `checklistSkippedByMode(rulebook: BrandRulebook, scope: ApprovalScope): ChecklistItem[]`.

- [ ] **Step 1: Write the failing tests**

```ts
it('resolveApprovalMode: per-format override wins', () => {
  const rb = { ...SEED_BRANDS[0].creative.rulebook, approval: { mode: 'human', perFormat: { story: 'auto' }, noReplyDeadlineMinutes: 60 } } as BrandRulebook;
  expect(resolveApprovalMode(rb, 'story')).toBe('auto');
  expect(resolveApprovalMode(rb, 'reel')).toBe('human');
});
it('seeds: NerdIT auto_if_no_reply, every other brand human, deadline 60', () => {
  for (const b of SEED_BRANDS) {
    expect(b.creative.rulebook.approval.mode).toBe(b.id === 'nerdit' ? 'auto_if_no_reply' : 'human');
    expect(b.creative.rulebook.approval.noReplyDeadlineMinutes).toBe(60);
  }
});
it('checklistSkippedByMode lists skipped checklist items only for automatic modes', () => {
  const rb = SEED_BRANDS.find((b) => b.id === 'futurevision')!.creative.rulebook;
  expect(checklistSkippedByMode(rb, 'feed')).toEqual([]);
  const auto = { ...rb, approval: { ...rb.approval, mode: 'auto' as const } };
  expect(checklistSkippedByMode(auto, 'feed')).toEqual(rb.posts.manualChecklist);
});
```

UI test: admin opens Brand settings for Future Vision, picks `auto`; the warning lists the text of each item in Future Vision's `posts.manualChecklist`; the "Save approval mode" button saves it.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/shared run test`
Expected: FAIL (`approval` missing).

- [ ] **Step 3: Implement**

Scope to section: `feed` and `carousel` → `posts`, `reel` → `reels`, `story` → `stories`, `article` → `articles`. `checklistSkippedByMode` returns `[]` for `human`, else that section's `manualChecklist`. New brands start `{ mode: 'human', perFormat: {}, noReplyDeadlineMinutes: 60 }`. Brand settings gets an Approval panel (default mode, per-format overrides, deadline minutes) shown only when `can('edit_brand_settings', brandId)`; switching to a non-human mode shows the skipped items before saving. No posting behaviour changes in this plan.

- [ ] **Step 4: Run to verify pass**

Run: `npm test` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages apps/web
git commit -m "feat: per-brand approval modes in the rulebook (configuration)"
```

### Task 7: Account access and health

**Files:**
- Create: `packages/shared/src/accounts.ts` (export from `index.ts`)
- Modify: `packages/shared/src/types.ts` (`SocialConnectionSummary`), `packages/shared/src/seeds.ts` (`EMPTY_CONNECTIONS` access `'none'`), `apps/functions/src/brandService.ts` (`maskSecretSummary`), `apps/functions/src/index.ts` (`socialApi` actions), `apps/web/src/store/types.ts` + `LocalStore.ts`, `apps/web/src/pages/SocialAccountsPage.tsx`, `apps/web/src/pages/DashboardPage.tsx`
- Test: `packages/shared/tests/shared.test.ts`, `apps/functions/tests/backend.test.ts`

**Interfaces:**
- Produces: `type AccountAccess = 'owned' | 'granted' | 'none'`; `SocialConnectionSummary.access: AccountAccess` and `lastError?: string`; `type AccountHealth = 'ok' | 'waiting' | 'manual' | 'expiring' | 'expired' | 'lost'`; `accountHealth(s: SocialConnectionSummary | undefined, now: Date): AccountHealth`; `ACCESS_STEPS: Record<SocialPlatform, string[]>`; `maskSecretSummary(platform, secret?, access: AccountAccess = 'owned')`; `StudioStore.setAccountAccess(brandId: string, platform: SocialPlatform, access: AccountAccess): Promise<void>`; `socialApi` actions `set-access` and `clear-connection` (both need `manage_connections`).

- [ ] **Step 1: Write the failing tests**

```ts
it('accountHealth', () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const base = { platform: 'instagram' as const, connected: true, access: 'owned' as const };
  expect(accountHealth(undefined, now)).toBe('manual');
  expect(accountHealth({ ...base, access: 'none' }, now)).toBe('manual');
  expect(accountHealth({ ...base, connected: false, access: 'granted' }, now)).toBe('waiting');
  expect(accountHealth({ ...base, lastError: 'Partner access removed' }, now)).toBe('lost');
  expect(accountHealth({ ...base, expiresAt: '2026-12-08T09:00:00Z' }, now)).toBe('expired');
  expect(accountHealth({ ...base, expiresAt: '2026-12-12T10:00:00Z' }, now)).toBe('expiring');
  expect(accountHealth({ ...base, expiresAt: '2027-02-01T10:00:00Z' }, now)).toBe('ok');
});
it('ACCESS_STEPS covers every platform', () => {
  for (const p of SOCIAL_PLATFORMS) expect(ACCESS_STEPS[p].length).toBeGreaterThan(0);
});
```

Functions test: `maskSecretSummary('instagram', secret, 'granted').access === 'granted'` and still never contains the token.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/shared run test`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Health order: missing or `access: 'none'` → `manual`; `lastError` → `lost`; not connected → `waiting`; expired (`daysLeft(expiresAt, now) <= 0`) → `expired`; `<= 7` days → `expiring`; else `ok`.
- `ACCESS_STEPS` copy (spec 8.8): facebook and instagram: "Add our Meta business as a partner with Page and Instagram access."; youtube: "Add our Google account as channel manager."; pinterest: "Invite our Pinterest business account."; linkedin: "Add us as page admin. Posting stays manual while LinkedIn's Company Page API is denied."
- `set-access` merges `{ access, updatedAt }` into `socialConnectionStatus/{platform}`; `set-connection` keeps the stored access (default `'owned'`); `clear-connection` deletes `socialSecrets/{platform}` and sets `connected: false`.
- Accounts page: access picker (admin), health badge, "Steps for the client" for `granted`. Dashboard: one row per brand with its accounts' health (red: `lost`, `expired`; amber: `waiting`, `expiring`).

- [ ] **Step 4: Run to verify pass**

Run: `npm test` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages apps
git commit -m "feat: account access (owned/granted/none) with health and client steps"
```

### Task 8: Free / Paid plans

**Files:**
- Create: `packages/shared/src/plans.ts` (export from `index.ts`)
- Modify: `packages/shared/src/types.ts` (remove `MonthlyPackage` and `BrandProfile.monthlyPackage`, add `BrandProfile.planId: string`), `packages/shared/src/roi.ts` (remove `computePackageQuota`), `packages/shared/src/seeds.ts`, `apps/web/src/store/*`, `apps/web/src/pages/DashboardPage.tsx`, `ReportsPage.tsx`, `TeamPage.tsx`, `BrandSettingsPage.tsx`, `firestore.rules`
- Test: `packages/shared/tests/shared.test.ts`, `tests/firestore.rules.test.ts`

**Interfaces:**
- Produces: `type PlanAllowance = { posts: number; reels: number; stories: number; articles: number }`; `type PlanExtras = { monthlyReport: boolean; enquiryInbox: boolean; articles: boolean }`; `interface ClientPlan { id: string; name: string; allowance: PlanAllowance; extras: PlanExtras; updatedAt: string; updatedBy?: string }`; `SEED_PLANS: ClientPlan[]`; `planUsage(plan: ClientPlan, brandId: string, posts: readonly SocialPost[], articles: readonly BrandArticle[], monthKey: string): Record<keyof PlanAllowance, { used: number; limit: number; over: boolean }>`; `StudioStore.savePlan(plan: ClientPlan): Promise<void>`.

- [ ] **Step 1: Write the failing tests**

```ts
it('planUsage counts this IST month by format, ignoring skipped and failed', () => {
  const paid = SEED_PLANS.find((p) => p.id === 'paid')!;
  const mk = (format: SocialFormat, status: SocialPostStatus, scheduledAt: string) => ({ ...SEED_POSTS[0], id: Math.random().toString(), brandId: 'akruti-sarees', format, status, scheduledAt });
  const posts = [mk('reel', 'posted', '2026-12-02T05:00:00Z'), mk('feed', 'scheduled', '2026-12-31T19:00:00Z'), mk('story', 'skipped', '2026-12-03T05:00:00Z'), mk('carousel', 'posted', '2026-11-30T17:00:00Z')];
  const u = planUsage(paid, 'akruti-sarees', posts, [], '2026-12');
  expect(u.reels).toEqual({ used: 1, limit: paid.allowance.reels, over: false });
  expect(u.posts.used).toBe(0); // 2026-12-31T19:00Z is 2027-01-01 00:30 IST; 2026-11-30T17:00Z is 2026-11-30 22:30 IST
  expect(u.stories.used).toBe(0); // skipped
});
it('seed plans: Free and Paid, every extra on, every brand on a plan', () => {
  expect(SEED_PLANS.map((p) => p.id).sort()).toEqual(['free', 'paid']);
  for (const p of SEED_PLANS) expect(Object.values(p.extras).every(Boolean)).toBe(true);
  for (const b of SEED_BRANDS) expect(SEED_PLANS.some((p) => p.id === b.planId)).toBe(true);
});
```

Rules tests: global manager `updateDoc('brands/akruti-sarees', { planId: 'free', updatedBy: 'u-manager' })` fails; admin succeeds; manager reads `plans/paid` succeeds; manager writes `plans/paid` fails.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/shared run test`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Placeholder allowances (owner fills real numbers later): Free `{ posts: 8, reels: 4, stories: 8, articles: 1 }`, Paid `{ posts: 12, reels: 8, stories: 20, articles: 2 }`; every extra `true`. Seeds: NerdIT and Future Vision on `paid`, Akruti Sarees and Shaurya Creation on `free` (placeholder; owner sets).
- Counting: posts with `status` not `skipped`/`failed`, month from `scheduledAt ?? createdAt` through `istDayAndTime().dateKey`; `feed` + `carousel` → `posts`, `reel` → `reels`, `story` → `stories`; articles by `createdAt` month, not `draft`.
- Rules: `match /plans/{planId} { allow read: if isActiveUser(); allow write: if isGlobalAdmin(); }`; brand update adds `(!request.resource.data.diff(resource.data).affectedKeys().hasAny(['planId']) || isGlobalAdmin())`.
- UI: Team page "Plans" card (admin edits allowance and extras); Brand settings plan picker (admin only); Dashboard and Reports use `planUsage`.

- [ ] **Step 4: Run to verify pass**

Run: `npm test`, `npm run typecheck`, `npm run test:rules`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages apps firestore.rules tests
git commit -m "feat: Free/Paid client plans replace monthly package"
```

### Task 9: Google sign-in and session gate

**Files:**
- Create: `apps/web/src/auth/session.ts`, `apps/web/src/auth/AuthAdapter.ts`, `apps/web/src/auth/LoginGate.tsx`
- Modify: `apps/web/src/App.tsx`, `apps/web/src/firebase.ts` (emulators when `VITE_USE_EMULATORS === 'true'`), `apps/web/.env.example`
- Test: `apps/web/tests/session.test.ts`, `apps/web/tests/LoginGate.test.tsx`

**Interfaces:**
- Produces: `interface AuthUser { uid: string; email: string; displayName: string }`; `type SessionState = { kind: 'loading' } | { kind: 'signed_out' } | { kind: 'not_invited'; email: string } | { kind: 'disabled'; email: string } | { kind: 'error'; message: string } | { kind: 'ready'; user: UserProfile }`; `resolveSession(input: { authUser: AuthUser | null | undefined; profile: UserProfile | null | undefined; claimError?: 'not_invited' | 'unverified' | string; signInError?: string }): SessionState`; `interface AuthAdapter { onChange(cb: (u: AuthUser | null) => void): () => void; signIn(): Promise<void>; signOut(): Promise<void> }`; `createFirebaseAuthAdapter(auth: Auth): AuthAdapter`; `createLocalAuthAdapter(): AuthAdapter` (today's demo user switcher); `signInErrorMessage(code: string): string | null`.

- [ ] **Step 1: Write the failing tests**

```ts
const au = { uid: 'u1', email: 'owner@gmail.com', displayName: 'Owner' };
it('resolveSession', () => {
  expect(resolveSession({ authUser: undefined, profile: undefined })).toEqual({ kind: 'loading' });
  expect(resolveSession({ authUser: null, profile: undefined })).toEqual({ kind: 'signed_out' });
  expect(resolveSession({ authUser: au, profile: null })).toEqual({ kind: 'not_invited', email: 'owner@gmail.com' });
  expect(resolveSession({ authUser: au, profile: { ...SEED_USERS[0], status: 'disabled' } })).toEqual({ kind: 'disabled', email: 'owner@gmail.com' });
  expect(resolveSession({ authUser: au, profile: { ...SEED_USERS[0], status: 'invited' } }).kind).toBe('not_invited');
  expect(resolveSession({ authUser: au, profile: SEED_USERS[0] }).kind).toBe('ready');
  expect(resolveSession({ authUser: null, profile: undefined, signInError: 'x' })).toEqual({ kind: 'error', message: 'x' });
  expect(resolveSession({ authUser: au, profile: null, claimError: 'not_invited' })).toEqual({ kind: 'not_invited', email: 'owner@gmail.com' });
  expect(resolveSession({ authUser: au, profile: null, claimError: 'unverified' })).toEqual({ kind: 'error', message: "This Google account's email is not verified." });
});
it('signInErrorMessage: closed pop-up is not an error, blocked pop-up explains', () => {
  expect(signInErrorMessage('auth/popup-closed-by-user')).toBeNull();
  expect(signInErrorMessage('auth/cancelled-popup-request')).toBeNull();
  expect(signInErrorMessage('auth/popup-blocked')).toBe('Allow pop-ups for this site, then try again.');
});
```

LoginGate tests with a fake adapter: `not_invited` shows "This Google account (owner@gmail.com) is not invited. Ask the admin." and a "Sign out" button; `disabled` shows "Your access is turned off."; `error` shows the message and "Try again"; `ready` renders children.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/web run test -- session LoginGate`
Expected: FAIL.

- [ ] **Step 3: Implement**

`createFirebaseAuthAdapter` uses `signInWithPopup(auth, new GoogleAuthProvider())` with no `addScope` calls. Profile comes from `onSnapshot(doc(db, 'users', uid))` (missing doc → `null`). `App` = `LoginGate` around the current layout; the store and data listeners start only in `ready`. Local mode (no Firebase config) uses `createLocalAuthAdapter` and skips the gate's sign-in screen. `firebase.ts` calls `connectAuthEmulator(auth, 'http://127.0.0.1:9099')` and `connectFirestoreEmulator(db, '127.0.0.1', 8089)` when `VITE_USE_EMULATORS === 'true'`; add `auth` (port 9099) to `firebase.json` emulators.

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace=@brand-studio/web run test` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web firebase.json
git commit -m "feat(web): Google sign-in with session gate"
```

### Task 10: FirestoreStore

**Files:**
- Create: `apps/web/src/store/FirestoreStore.ts`, `tests/store.firestore.test.ts`
- Modify: `apps/web/src/context/StudioContext.tsx` (pick store), `apps/functions/src/index.ts` (stamp `updatedBy` on server writes), `firestore.indexes.json`

**Interfaces:**
- Consumes: `StudioStore`, `StudioSnapshot` (Task 5), `setAccountAccess` (Task 7), `savePlan` (Task 8), `SessionState` ready user (Task 9).
- Produces: `createFirestoreStore(deps: { db: Firestore; user: UserProfile; callApi: (fn: 'socialApi' | 'brandApi' | 'mediaApi' | 'claimInvite', body: Record<string, unknown>) => Promise<unknown>; now?: () => Date }): StudioStore`; `chunk<T>(items: readonly T[], size: number): T[][]`.

- [ ] **Step 1: Write the failing emulator tests**

Setup: seed (rules off) `SEED_BRANDS`, two posts per brand (`post-{brandId}-1`, `post-{brandId}-2`) with `updatedAt` = now, users `u-fv-poster` (`brandRoles: { futurevision: 'poster' }`), `u-mixed` (seed), `u-many` (`brand_manager` on 31 seeded brands `b01`…`b31`), `u-manager`. `db = testEnv.authenticatedContext(uid).firestore()`; `callApi = vi.fn().mockResolvedValue({ ok: true })`; helper `nextSnapshot(store, predicate = () => true): Promise<StudioSnapshot>`.

```ts
it('poster on Future Vision only receives Future Vision brand and posts', async () => {
  const s = await nextSnapshot(createFirestoreStore({ db: ctx('u-fv-poster'), user: fvPoster, callApi }));
  expect(s.brands.map((b) => b.id)).toEqual(['futurevision']);
  expect(s.posts.length).toBe(2);
  expect(s.posts.every((p) => p.brandId === 'futurevision')).toBe(true);
});
it('brand manager proposal appears with status pending and updatedBy set', async () => {
  const store = createFirestoreStore({ db: ctx('u-mixed'), user: mixed, callApi });
  const post = await store.createPost({ ...draftFor('akruti-sarees'), status: 'pending' });
  const s = await nextSnapshot(store, (x) => x.posts.some((p) => p.id === post.id));
  expect(s.posts.find((p) => p.id === post.id)).toMatchObject({ status: 'pending', updatedBy: 'u-mixed' });
});
it('user with 31 brand roles receives all 31 brands', async () => {
  const s = await nextSnapshot(createFirestoreStore({ db: ctx('u-many'), user: many, callApi }));
  expect(s.brands.length).toBe(31);
});
it('listener permission error reaches onError when the user is disabled', async () => {
  const onError = vi.fn();
  createFirestoreStore({ db: ctx('u-fv-poster'), user: fvPoster, callApi }).subscribe(() => {}, onError);
  await setUserStatusRulesOff('u-fv-poster', 'disabled');
  await vi.waitFor(() => expect(onError).toHaveBeenCalled());
});
it('approvePost and connectSocial go through callApi', async () => {
  const store = createFirestoreStore({ db: ctx('u-manager'), user: manager, callApi });
  await nextSnapshot(store);
  await store.approvePost('post-futurevision-1', '2026-12-10T05:30:00Z');
  expect(callApi).toHaveBeenCalledWith('socialApi', expect.objectContaining({ action: 'approve-post', postId: 'post-futurevision-1', brandId: 'futurevision' }));
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm run test:rules`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

- The first snapshot is emitted only after every listener has delivered once; later changes emit immediately.
- Listeners (all via `onSnapshot`, errors forwarded to `onError`): `brands` (global: whole collection; else `where(documentId(), 'in', chunk)`); `socialPosts`, `articles`, `enquiries`, `media` with `where('brandId', 'in', chunk)` + `where('updatedAt', '>=', isoNow - 60 days)` (global roles: only the window); `trackedLinks`, `festivals` by brand chunk; `socialConnectionStatus` per accessible brand; `users` whole collection for global admin/manager, else own doc; `plans` whole collection. Chunk size 30.
- Direct writes where rules allow (brands, posts create/update, articles, trackedLinks, enquiry status, festivals, users and plans for admin), each with `updatedAt` and `updatedBy`. Through `callApi('socialApi', …)`: `connectSocial` (`set-connection`), `disconnectSocial` (`clear-connection`), `setAccountAccess` (`set-access`), `approvePost` (`approve-post`), `markManualPosted` (`mark-manual-posted`). `resetLocalDemo` throws `Not available on the live project.`
- `callApi` in the app: `fetch` to `https://<region>-<project>.cloudfunctions.net/<fn>` (base from `VITE_FUNCTIONS_BASE_URL`) with `Authorization: Bearer <idToken>`.
- Indexes: add `(brandId ASC, updatedAt ASC)` for `socialPosts`, `articles`, `enquiries`, `media`.

- [ ] **Step 4: Run to verify pass**

Run: `npm run test:rules`, `npm test`, `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps firestore.indexes.json tests/store.firestore.test.ts
git commit -m "feat(web): FirestoreStore with role-scoped, bounded listeners"
```

### Task 11: Invites and first admin

**Files:**
- Create: `apps/functions/src/users.ts` (export `claimInvite` from `index.ts`), `scripts/bootstrap-admin.mjs`
- Modify: `packages/shared/src/types.ts` (`Invite`), `packages/shared/src/rbac.ts` (`normalizeEmail`, `profileFromInvite`), `firestore.rules`, `apps/web/src/auth/LoginGate.tsx` (claim once), `apps/web/src/pages/TeamPage.tsx`, store types + both stores
- Test: `packages/shared/tests/shared.test.ts`, `apps/functions/tests/backend.test.ts`, `tests/firestore.rules.test.ts`

**Interfaces:**
- Produces: `interface Invite { email: string; globalRole: GlobalRole | null; brandRoles: Record<string, BrandScopedRole>; invitedBy: string; createdAt: string }`; `normalizeEmail(email: string): string`; `profileFromInvite(invite: Invite, auth: { uid: string; email: string; displayName?: string }, nowIso: string): UserProfile`; `decideClaim(input: { emailVerified: boolean; existingUser: boolean; invite: Invite | undefined }): 'already' | 'unverified' | 'not_invited' | 'create'`; `StudioStore.inviteUser(invite: Omit<Invite, 'invitedBy' | 'createdAt'>): Promise<void>`; `StudioStore.revokeInvite(email: string): Promise<void>`; HTTP `claimInvite` → `{ ok: true, status: 'already' | 'created' }` or 403 `unverified` / 404 `not_invited`.

- [ ] **Step 1: Write the failing tests**

```ts
it('normalizeEmail', () => expect(normalizeEmail(' Owner@Gmail.com ')).toBe('owner@gmail.com'));
it('profileFromInvite keeps roles and starts active', () => {
  const p = profileFromInvite({ email: 'a@b.com', globalRole: null, brandRoles: { 'akruti-sarees': 'poster' }, invitedBy: 'u-admin', createdAt: '2026-12-08T00:00:00Z' }, { uid: 'u9', email: 'A@B.com', displayName: 'A' }, '2026-12-08T01:00:00Z');
  expect(p).toMatchObject({ uid: 'u9', email: 'a@b.com', globalRole: null, brandRoles: { 'akruti-sarees': 'poster' }, status: 'active' });
});
it('decideClaim', () => {
  const inv = { email: 'a@b.com', globalRole: null, brandRoles: {}, invitedBy: 'x', createdAt: 'x' };
  expect(decideClaim({ emailVerified: true, existingUser: true, invite: undefined })).toBe('already');
  expect(decideClaim({ emailVerified: false, existingUser: false, invite: inv })).toBe('unverified');
  expect(decideClaim({ emailVerified: true, existingUser: false, invite: undefined })).toBe('not_invited');
  expect(decideClaim({ emailVerified: true, existingUser: false, invite: inv })).toBe('create');
});
```

Rules tests: global manager reading `invites/a@b.com` fails; admin writing it succeeds; poster writing it fails.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/shared run test` and `npm --workspace=@brand-studio/functions run test`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `claimInvite`: verify the Bearer ID token; `decideClaim` with `decoded.email_verified`, `users/{uid}` existence and `invites/{normalizeEmail(decoded.email)}`; on `create` run a transaction that creates `users/{uid}` (`updatedBy: uid`) and deletes the invite. CORS: origins from `ALLOWED_APP_ORIGINS` plus localhost.
- Rules: `match /invites/{email} { allow read, write: if isGlobalAdmin(); }`.
- LoginGate: when signed in and the profile is `null`, call `claimInvite` once; `not_invited` / `unverified` feed `claimError` into `resolveSession`.
- Team page: invite form (email, global role or per-brand roles), pending invites with "Revoke".
- `scripts/bootstrap-admin.mjs --project <id> --email <email> [--seed-brands]`: firebase-admin with application-default credentials; writes `invites/{normalized email}` with `globalRole: 'admin'`; with `--seed-brands`, writes `SEED_BRANDS` and `SEED_PLANS` from `packages/shared/dist` only where the document does not exist (never overwrites). Prints what it wrote.

- [ ] **Step 4: Run to verify pass**

Run: `npm test`, `npm run test:rules`, `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages apps firestore.rules scripts tests
git commit -m "feat: email invites, claimInvite and first-admin bootstrap script"
```

### Task 12: Versioned rulebooks

**Files:**
- Modify: store types + `LocalStore.ts` + `FirestoreStore.ts` (`saveRulebook`), `apps/web/src/pages/BrandSettingsPage.tsx` (rulebook and approval panels save through it; version line + history list), `firestore.rules`
- Test: `tests/store.firestore.test.ts`, `tests/firestore.rules.test.ts`, `apps/web/tests/LocalStore.test.ts`

**Interfaces:**
- Produces: `StudioStore.saveRulebook(brandId: string, rulebook: BrandRulebook): Promise<number>` (returns the new version); history doc `brands/{brandId}/rulebooks/{version}` = `{ rulebook: BrandRulebook; createdBy: string; createdAt: string }`.

- [ ] **Step 1: Write the failing tests**

Setup: global managers `u-manager` and `u-manager2`; Future Vision seeded with rulebook `version: v` (v = 1); `rbA`, `rbB` are that rulebook with different `posts.maxHashtags`.

```ts
it('two managers saving at once produce consecutive versions and two history records', async () => {
  const [a, b] = await Promise.all([storeManager1.saveRulebook('futurevision', rbA), storeManager2.saveRulebook('futurevision', rbB)]);
  expect([a, b].sort()).toEqual([v + 1, v + 2]);
  // both brands/futurevision/rulebooks/{v+1} and {v+2} exist
});
```

Rules tests: brand update that changes `creative.rulebook` without a matching history doc fails; history `update` fails; brand manager creating a history doc fails.

- [ ] **Step 2: Run to verify failure**

Run: `npm run test:rules`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Firestore: `runTransaction` reads the brand, `next = version + 1`, sets the history doc and updates `creative.rulebook` to `{ ...rulebook, version: next, updatedAt, updatedBy }` plus brand `updatedAt`/`updatedBy`. LocalStore bumps in memory.
- Rules:

```
function rulebookChangeIsVersioned(brandId) {
  let before = resource.data.creative.rulebook;
  let after = request.resource.data.creative.rulebook;
  return before == after
    || (after.version == before.version + 1
        && existsAfter(/databases/$(database)/documents/brands/$(brandId)/rulebooks/$(string(after.version))));
}
match /brands/{brandId}/rulebooks/{version} {
  allow read: if canAccessBrand(brandId);
  allow create: if isBrandAdminOrManager(brandId)
    && request.resource.data.createdBy == request.auth.uid
    && getAfter(/databases/$(database)/documents/brands/$(brandId)).data.creative.rulebook.version == int(version);
  allow update, delete: if false;
}
```

Add `&& rulebookChangeIsVersioned(brandId)` to the brand update rule.

- [ ] **Step 4: Run to verify pass**

Run: `npm run test:rules`, `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps firestore.rules tests
git commit -m "feat: versioned rulebooks with history, enforced by rules"
```

### Task 13: Audit log

**Files:**
- Create: `packages/shared/src/audit.ts` (export from `index.ts`), `apps/functions/src/audit.ts` (export triggers from `index.ts`)
- Modify: `firestore.rules` (`updatedBy` required on `brands`, `users`, `socialPosts` writes; `audit` read admin only), existing writes in `tests/firestore.rules.test.ts` (add `updatedBy`), `apps/web/src/pages/TeamPage.tsx` (admin "Activity" list)
- Test: `packages/shared/tests/shared.test.ts`, `tests/firestore.rules.test.ts`

**Interfaces:**
- Produces: `type AuditAction = 'user_created' | 'role_change' | 'user_disabled' | 'rule_change' | 'approval_mode_change' | 'plan_change' | 'brand_update' | 'connect' | 'disconnect' | 'access_change' | 'approve' | 'skip' | 'manual_posted'`; `interface AuditEntry { action: AuditAction; actor: string; brandId?: string; target: string; details: Record<string, unknown>; at: string }`; `summarizeUserChange(before?: UserProfile, after?: UserProfile): AuditAction[]`; `summarizeBrandChange(before?: BrandProfile, after?: BrandProfile): AuditAction[]`; `summarizeConnectionChange(before?: SocialConnectionSummary, after?: SocialConnectionSummary): AuditAction[]`; `summarizePostChange(before?: SocialPost, after?: SocialPost): AuditAction[]`; triggers `auditUsers`, `auditBrands`, `auditConnections`, `auditPosts` (`onDocumentWritten`).

- [ ] **Step 1: Write the failing tests**

```ts
it('summarizeBrandChange separates approval mode, rules and plan', () => {
  const b = SEED_BRANDS[0];
  const modeChanged = { ...b, creative: { ...b.creative, rulebook: { ...b.creative.rulebook, approval: { ...b.creative.rulebook.approval, mode: 'auto' as const } } } };
  expect(summarizeBrandChange(b, modeChanged)).toEqual(['approval_mode_change']);
  expect(summarizeBrandChange(b, { ...b, planId: 'free' })).toEqual(['plan_change']);
  expect(summarizeBrandChange(b, { ...b, cta: 'New CTA' })).toEqual(['brand_update']);
});
it('summarizePostChange', () => {
  const p = { ...SEED_POSTS[0], status: 'pending' as const };
  expect(summarizePostChange(p, { ...p, status: 'scheduled' })).toEqual(['approve']);
  expect(summarizePostChange(p, { ...p, status: 'skipped' })).toEqual(['skip']);
  expect(summarizePostChange({ ...p, status: 'manual_queue' }, { ...p, status: 'posted' })).toEqual(['manual_posted']);
});
it('summarizeUserChange', () => {
  const u = SEED_USERS[3];
  expect(summarizeUserChange(undefined, u)).toEqual(['user_created']);
  expect(summarizeUserChange(u, { ...u, brandRoles: {} })).toEqual(['role_change']);
  expect(summarizeUserChange(u, { ...u, status: 'disabled' })).toEqual(['user_disabled']);
});
```

Rules tests: manager brand update without `updatedBy` fails; with `updatedBy: 'u-manager'` succeeds; `updatedBy: 'someone-else'` fails; manager reading `audit/x` fails.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/shared run test`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Comparisons ignore `updatedAt` and `updatedBy`. In the rulebook, `approval` changes give `approval_mode_change`; any other rulebook field (ignoring `version`, `updatedAt`, `updatedBy`) gives `rule_change`; both can appear together.
- Triggers write one `audit/{autoId}` per action; actor = `after.updatedBy ?? before.updatedBy ?? 'system'`; `details` holds changed keys and, for rules, the new version; for connections never copy tokens (status docs hold none).
- Status transitions for posts: `pending` → `scheduled` | `manual_queue` = `approve`; any → `skipped` = `skip`; `manual_queue` → `posted` = `manual_posted`. Server endpoints already set `updatedBy` (Task 10).
- Rules: add `request.resource.data.updatedBy == request.auth.uid` to create/update on `brands`, `users`, `socialPosts`; `match /audit/{id} { allow read: if isGlobalAdmin(); allow write: if false; }`.

- [ ] **Step 4: Run to verify pass**

Run: `npm test`, `npm run test:rules`, `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages apps firestore.rules tests
git commit -m "feat: audit log for roles, rules, plans, connections and approvals"
```

### Task 14: Media library with signed URLs

**Files:**
- Create: `packages/shared/src/media.ts` (export from `index.ts`), `apps/functions/src/media.ts` (export `mediaApi` from `index.ts`), `apps/web/src/pages/LibraryPage.tsx`
- Modify: `apps/web/src/App.tsx`, `apps/web/src/components/Sidebar.tsx` (tab `library`), store types + both stores, `firestore.rules` (`media`)
- Test: `packages/shared/tests/shared.test.ts`, `tests/firestore.rules.test.ts`

**Interfaces:**
- Produces: `MEDIA_LIMITS = { maxBytes: 250 * 1024 * 1024, types: ['image/png', 'image/jpeg', 'image/webp', 'video/mp4'] }`; `interface MediaItem { id: string; brandId: string; storagePath: string; kind: 'image' | 'video'; contentType: string; sizeBytes: number; tags: string[]; source: 'upload' | 'canva' | 'shopify'; status: 'uploading' | 'ready'; createdBy: string; createdAt: string; updatedAt: string; updatedBy: string }`; `validateMediaUpload(input: { contentType: string; sizeBytes: number; fileName: string }): { ok: true } | { ok: false; error: string }`; `mediaStoragePath(brandId: string, mediaId: string, fileName: string): string`; `mediaApi` actions `upload-url` → `{ mediaId, uploadUrl }` (15-minute signed write URL bound to the content type), `confirm` → `{ ok }`, `view-url` → `{ url }` (60-minute signed read URL); `StudioStore.uploadMedia(brandId: string, file: File, tags: string[]): Promise<MediaItem>`; `StudioStore.mediaViewUrl(mediaId: string): Promise<string>`.

- [ ] **Step 1: Write the failing tests**

```ts
it('validateMediaUpload', () => {
  expect(validateMediaUpload({ contentType: 'image/gif', sizeBytes: 10, fileName: 'a.gif' }).ok).toBe(false);
  expect(validateMediaUpload({ contentType: 'video/mp4', sizeBytes: 251 * 1024 * 1024, fileName: 'a.mp4' }).ok).toBe(false);
  expect(validateMediaUpload({ contentType: 'image/png', sizeBytes: 1000, fileName: 'a.png' }).ok).toBe(true);
});
it('mediaStoragePath sanitises file names', () => {
  const p = mediaStoragePath('futurevision', 'm1', '../Evil Name.PNG');
  expect(p.startsWith('brands/futurevision/media/m1/')).toBe(true);
  expect(p.split('/').length).toBe(5);
  expect(p).not.toContain('..');
  expect(p.endsWith('evil-name.png')).toBe(true);
});
```

Rules tests: poster on Future Vision reads a Future Vision `media` doc; Akruti brand manager reading it fails; nobody writes `media` from the client.

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace=@brand-studio/shared run test`
Expected: FAIL.

- [ ] **Step 3: Implement**

- Safe name: lower-case, `[^a-z0-9._-]` → `-`, collapse repeated `-` and `.`, trim leading `.`/`-`, max 80 chars.
- `mediaApi`: `upload-url` needs `propose_draft` on the brand, validates, creates the `media` doc (`status: 'uploading'`), returns `getSignedUrl({ version: 'v4', action: 'write', expires: +15 min, contentType })`; `confirm` reads the object's metadata, deletes object + doc when it breaks `MEDIA_LIMITS`, else sets `ready`; `view-url` needs brand access, returns a v4 read URL valid 60 minutes.
- Rules: `match /media/{id} { allow read: if canAccessBrand(resource.data.brandId); allow write: if false; }`.
- LibraryPage: grid for the active brand, upload (upload-url → PUT → confirm), thumbnails via `mediaViewUrl` (cached until expiry), tag filter. LocalStore keeps uploads as in-memory object URLs.
- README prerequisite: grant the functions runtime service account "Service Account Token Creator" on itself (needed to sign URLs).

- [ ] **Step 4: Run to verify pass**

Run: `npm test`, `npm run test:rules`, `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages apps firestore.rules tests
git commit -m "feat: per-brand media library with server-signed URLs"
```

### Task 15: Pilot readiness (Future Vision)

**Files:**
- Modify: `README.md`, `.github/workflows/ci-deploy.yml` (verify job runs `npm run test:rules`; deploy job passes `TRUSTED_PROXY_HOPS`, `ALLOWED_APP_ORIGINS`, `ALLOWED_ENQUIRY_ORIGINS` as function env)

- [ ] **Step 1: README sections**

Write: owner phase-0 checklist (spec section 13, step 0: new Google account with 2-step verification, billing account + Blaze + budgets ₹50 / ₹200 / ₹500, Firebase project, owner's main account as second Owner, private repo, Gmail app password); Workload Identity variables for deploy; `bootstrap-admin.mjs` usage; Shopify webhook secret location `brands/{brandId}/integrationSecrets/shopify.webhookSecret`; service-account signing role; how to run emulator tests with a portable Java 21; `VITE_USE_EMULATORS` local run.

- [ ] **Step 2: Full gates**

Run: `npm run typecheck && npm test && npm run test:rules && npm run build`
Expected: every command exits 0.

- [ ] **Step 3: Emulator smoke (by hand, record results in the PR/hand-off note)**

Run `firebase emulators:start --only auth,firestore,storage,functions` and the web app with `VITE_USE_EMULATORS=true`. Check: bootstrap invite for a test email → Google sign-in in the Auth emulator → claimed as admin → seed brands present → Future Vision rulebook saved twice (history shows versions 2 and 3) → Instagram access set to `granted` (badge "waiting", client steps shown) → plan switched by admin, refused for a manager account → audit list shows each action. Media upload is checked on the real project at pilot (signed URLs need real credentials).

- [ ] **Step 4: After the owner-approved deploy (owner runs the workflow)**

Check `TRUSTED_PROXY_HOPS`: send 6 enquiries with `-H "X-Forwarded-For: 9.9.9.<n>"` (n changes each time) from one machine; the 6th must answer 429. If not, log the received header once, set the hop count to match, redeploy with owner OK.

- [ ] **Step 5: Commit**

```bash
git add README.md .github
git commit -m "docs: phase 1 pilot runbook and CI gates"
```
