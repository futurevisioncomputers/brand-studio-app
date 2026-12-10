# Brand Studio UI/UX Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Brand Studio easy for any new user: plain names, icon-led and spacious screens, one clear main action per section, setup gathered into one Settings area, and an (i) explanation on every control.

**Architecture:** Front end only (`apps/web`). A shared help dictionary (`helpText.ts`) feeds one `InfoTip` popover; a small kit of typed controls (`TextInput`, `Select`, `ActionButton`, `Toggle`, …) requires a `helpId`, so a control without help does not compile, and a ratchet test bans raw `<button>/<input>/<select>/<textarea>` in screens. Screens are then rebuilt one by one on the kit, reusing the existing `StudioContext` actions unchanged.

**Tech Stack:** React 19, Vite, Tailwind v4, lucide-react, Vitest + Testing Library (jsdom), new: `@radix-ui/react-popover`, `@radix-ui/react-dialog`.

**Spec:** `docs/superpowers/specs/2026-12-10-ui-ux-redesign-design.md` (approved 2026-12-10: plain English help text; (i) icons on for everyone).

## Global Constraints

- Change only `apps/web/**` (plus this plan). No edits to `apps/functions`, `packages/shared`, `firestore.rules`, `storage.rules`. No new post statuses, no new back-end actions, no Firestore shape changes.
- Every renamed label must call the same `StudioContext` action it called before.
- Light backgrounds only.
- Text: nothing under 12 px; body and labels 14 px (`text-sm`, labels `font-semibold`); helper text 13 px (`text-xs` after Task 1); page titles 24 px (`text-2xl`); inputs 16 px.
- Spacing: Tailwind default scale (2 = 8 px, 3 = 12, 4 = 16, 6 = 24, 8 = 32). Cards `p-6`; form rows `gap-5`; sections `space-y-8`; forms `max-w-180` (720 px), one column.
- Buttons at least 44 px tall (`min-h-11`). One filled main button per section; others outline or inside a ⋯ menu.
- Every empty list uses `EmptyState` (Task 4): an icon, one line saying what will appear there, and the button that fills it.
- Red only for "Needs fix" and "Must fix". Zeros and charts neutral or brand colour. Platform icons in their own brand colours.
- Help text: plain English; parts **what / when / next / undo**; at most 40 words per entry; must not repeat its label.
- (i) icons on by default for everyone; per-browser switch stored in `localStorage` key `brand-studio:show-help-icons`.
- Times shown as `Thu 10 Dec, 7:00 PM`, India time (`Asia/Kolkata`).
- Shared test helpers live in `apps/web/tests/fsHelpers.ts` (Task 1) and `apps/web/tests/helpers.tsx` (Task 3, extended in Tasks 8 and 10); reuse them, don't redefine.
- Commands run from `brand-studio-app/`. Web tests: `npm --workspace=@brand-studio/web run test -- <file>`. Typecheck: `npm --workspace=@brand-studio/web run typecheck`. Both green before every commit.
- Deploy only the web app (`npm --workspace=@brand-studio/web run build` then `firebase deploy --only hosting --project fv-brand-studio`), and only after the owner says yes for that phase. Never deploy functions from this plan.

## Review Focus

1. **A brand with nothing set up** (no logo, no connections, no posting times, no website, e.g. Shaurya Creation): Home, top bar, Settings and the wizard must render with sensible fallbacks (initials avatar, "Start here" steps), never crash. Tests: Task 7 (avatar fallback), Task 9 (`startHereSteps` on an empty brand).
2. **Old and new time formats side by side:** posts saved before the time fix hold naive IST (`2026-12-10T11:30`), newer ones UTC (`…T06:00:00.000Z`). Both must show the same label and land on the same calendar day. Tests: Task 5 (`formatIstDateTime` both forms), Task 11 (`postsByIstDay` both forms).
3. **"All allowed brands" view** (`activeBrandId === 'all'`, `activeBrand` undefined): Home, Calendar and the sidebar must work without an active brand. Test: Task 9 renders Home with `'all'`.
4. **Help icons switched off:** hiding (i) must never hide information needed to act, such as why a platform button is greyed out. Test: Task 10 shows the disabled reason as visible text with help icons off.
5. **`localStorage` unavailable** (private mode, blocked storage): the help switch must fall back to "on" without throwing. Test: Task 3.

---

## Phase 0

### Task 0: Start from a clean, committed base

**Files:** none.

- [ ] **Step 1: Confirm the working tree is committed**

Run: `git status --short`
Expected: empty output. If not empty, stop: the owner's other build work (about 40 files on 2026-12-10) must be committed first. Do not commit it on its behalf.

- [ ] **Step 2: Create the branch**

Run: `git switch -c feat/ui-redesign`

- [ ] **Step 3: Record the green baseline**

Run: `npm --workspace=@brand-studio/web run test && npm --workspace=@brand-studio/web run typecheck`
Expected: all tests pass, no type errors. Note the test count in the first commit message of Task 1.

---

## Phase 1: Foundation

### Task 1: Design values and the minimum text size

**Files:**
- Modify: `apps/web/src/index.css`
- Modify: every `apps/web/src/**/*.tsx` that uses `text-[9px]`, `text-[10px]` or `text-[11px]`
- Create: `apps/web/tests/fsHelpers.ts`
- Test: `apps/web/tests/designTokens.test.ts`

**Interfaces:**
- Produces: `text-xs` = 13 px, `text-sm` = 14 px, `text-2xl` = 24 px app-wide; inputs 16 px.
- Produces (tests): `allTsxUnderSrc(): string[]` (paths relative to `src/`, forward slashes) and `read(rel: string): string` in `fsHelpers.ts`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { allTsxUnderSrc, read } from './fsHelpers';

describe('design tokens', () => {
  it('sets helper text to 13px and inputs to 16px', () => {
    const css = read('index.css');
    expect(css).toContain('--text-xs: 0.8125rem');
    expect(css).toMatch(/input,\s*select,\s*textarea\s*{[^}]*font-size:\s*1rem/);
  });
  it('uses no text smaller than 12px', () => {
    expect(allTsxUnderSrc().filter((f) => /text-\[(9|10|11)px\]/.test(read(f)))).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it, expect FAIL** (`designTokens.test.ts`: missing token, ~90 offenders).
- [ ] **Step 3: Add an `@theme` block to `index.css`** with `--text-xs: 0.8125rem; --text-xs--line-height: 1.25rem; --text-sm: 0.875rem; --text-2xl: 1.5rem;`, and `font-size: 1rem` in the existing `input, select, textarea` base rule. Replace every `text-[9px]`, `text-[10px]`, `text-[11px]` with `text-xs`.
- [ ] **Step 4: Run the test and the full web suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): 13px minimum text, 16px inputs (design tokens)`

### Task 2: The help dictionary

**Files:**
- Create: `apps/web/src/help/helpText.ts`
- Test: `apps/web/tests/helpText.test.ts`

**Interfaces:**
- Produces:
  - `interface HelpEntry { title: string; what: string; when?: string; next?: string; undo?: string; risky?: boolean }`
  - `const helpText` (object literal, `satisfies Record<string, HelpEntry>`)
  - `type HelpId = keyof typeof helpText`
  - `function helpWordCount(e: HelpEntry): number` (words in what + when + next + undo)
- Id format: `<area>.<kind>.<name>`, e.g. `nav.home`, `status.pending`, `composer.format.reel`, `calendar.action.approve`. Later tasks add entries for their own screens.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { helpText, helpWordCount, type HelpEntry } from '../src/help/helpText';

const entries = Object.entries(helpText) as [string, HelpEntry][];

describe('helpText', () => {
  it('carries the spec sample texts', () => {
    expect(helpText['calendar.action.approve'].what).toMatch(/good to go/i);
    expect(helpText['calendar.action.approve'].undo).toMatch(/edit or skip/i);
    expect(helpText['composer.toggle.postByHand'].what).toMatch(/Instagram music or Story stickers/i);
    expect(helpText['composer.check.festivalSlot'].what).toMatch(/1 more post/i);
    expect(helpText['settings.switch.pausePosting'].what).toMatch(/stops all automatic posts/i);
    expect(helpText['links.field.trackedLink'].what).toMatch(/counts clicks/i);
    expect(helpText['composer.format.reel'].what).toMatch(/9:16/);
  });
  it.each(entries)('%s says what it does and when or what next', (_id, e) => {
    expect(e.what.trim().split(/\s+/).length).toBeGreaterThanOrEqual(5);
    expect(Boolean(e.when || e.next)).toBe(true);
    expect(e.what.toLowerCase()).not.toContain(`${e.title.toLowerCase()}:`);
  });
  it.each(entries)('%s stays within 40 words', (_id, e) => {
    expect(helpWordCount(e)).toBeLessThanOrEqual(40);
  });
  it.each(entries.filter(([, e]) => e.risky))('%s (risky) says how to undo', (_id, e) => {
    expect(e.undo).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run it, expect FAIL** (module not found).
- [ ] **Step 3: Create `helpText.ts`** with:
  - the six spec samples (section 5.1 table). Give `settings.switch.pausePosting` a `when`: "something looks wrong, or a client asks to stop." Mark approve and pause `risky: true`.
  - `composer.field.title` (title "Post title") and `calendar.action.skip` (risky; undo "restore it from Skipped"), used by Task 4's tests;
  - one `status.<status>` entry for each of the 8 `SocialPostStatus` values, using the Task 5 labels as titles;
  - one `nav.<tab>` entry per menu item in Task 8.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): help text dictionary with quality rules`

### Task 3: Help switch and the (i) popover

**Files:**
- Create: `apps/web/src/help/HelpPreference.tsx`, `apps/web/src/components/ui/InfoTip.tsx`
- Create: `apps/web/tests/helpers.tsx` with `wrap(ui) = render(ui, { wrapper: HelpPreferenceProvider })`
- Modify: `apps/web/package.json` (add `@radix-ui/react-popover`, `@radix-ui/react-dialog`), `apps/web/tests/setup.ts` (jsdom stubs: `ResizeObserver` no-op class; `window.matchMedia = vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} }))`; `afterEach`: `localStorage.clear()` and `vi.restoreAllMocks()`), `apps/web/src/App.tsx` (wrap the whole app, including `PublicBioPage` and `LoginScreen`, in `HelpPreferenceProvider`)
- Test: `apps/web/tests/InfoTip.test.tsx`

**Interfaces:**
- Consumes: `helpText`, `HelpId` (Task 2).
- Produces:
  - `HelpPreferenceProvider({ children })`, `useHelpIcons(): { show: boolean; setShow(v: boolean): void }`. Default `true`; reads and writes `localStorage['brand-studio:show-help-icons']`; any storage error means `true`.
  - `InfoTip({ helpId, label }: { helpId: HelpId; label?: string })`. Button `aria-label` = `What is ${label ?? helpText[helpId].title}?`, lucide `Info` 16 px in a 32 px hit area. Content: title, then the present parts prefixed **What:**, **When:**, **Next:**, **Undo:**, max width 320 px. Fine pointer: Radix Popover, opens on click and on hover after 300 ms. Coarse pointer (`matchMedia('(pointer: coarse)')`): Radix Dialog as a bottom sheet. Renders `null` when `show` is false.

- [ ] **Step 1: Write the failing tests**

```tsx
it('opens the explanation on click', async () => {
  wrap(<InfoTip helpId="calendar.action.approve" />);
  fireEvent.click(screen.getByRole('button', { name: 'What is Approve?' }));
  expect(await screen.findByText(/good to go/i)).toBeInTheDocument();
});
it('closes on Escape', async () => {
  wrap(<InfoTip helpId="calendar.action.approve" />);
  fireEvent.click(screen.getByRole('button', { name: 'What is Approve?' }));
  await screen.findByText(/good to go/i);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByText(/good to go/i)).toBeNull());
});
it('shows nothing when help icons are off', () => {
  localStorage.setItem('brand-studio:show-help-icons', 'false');
  wrap(<InfoTip helpId="calendar.action.approve" />);
  expect(screen.queryByRole('button', { name: /What is/ })).toBeNull();
});
it('defaults to on when storage throws', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  wrap(<InfoTip helpId="calendar.action.approve" />);
  expect(screen.getByRole('button', { name: 'What is Approve?' })).toBeInTheDocument();
});
it('opens as a sheet on touch screens', async () => {
  vi.mocked(window.matchMedia).mockReturnValue({ matches: true, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList);
  wrap(<InfoTip helpId="calendar.action.approve" />);
  fireEvent.click(screen.getByRole('button', { name: 'What is Approve?' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent(/good to go/i);
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Install deps** (`npm --workspace=@brand-studio/web install @radix-ui/react-popover @radix-ui/react-dialog`), add the jsdom stubs to `setup.ts`, implement both files, wrap `App`.
- [ ] **Step 4: Run `InfoTip.test.tsx` and the full web suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): InfoTip popover and help icons switch`

### Task 4: Typed controls kit and the raw-control ratchet

**Files:**
- Create: `apps/web/src/components/ui/controls.tsx`, `apps/web/src/components/ui/EmptyState.tsx`, `apps/web/tests/rawControlAllowlist.ts`
- Modify: `apps/web/src/components/interactive/StudioOptionCards.tsx` (`OptionCardSpec` gains `helpId?: HelpId`; when present the card shows an `InfoTip` top-right)
- Test: `apps/web/tests/controls.test.tsx`, `apps/web/tests/noRawControls.test.ts`

**Interfaces:**
- Consumes: `InfoTip`, `HelpId`.
- Produces (all in `controls.tsx`; every one except `DismissButton` requires `helpId: HelpId`):
  - `TextInput(props: { label: string; helpId; error?: string } & InputHTMLAttributes)`: label + (i) + input; `error` shown under the field, linked by `aria-describedby`.
  - `TextArea(...)`, `Select(...)`: same shape for `<textarea>` / `<select>`.
  - `CheckOption({ label, helpId, checked, onChange, badge? })`: checkbox row.
  - `Toggle({ label, helpId, checked, onChange, onLabel?, offLabel? })`: `role="switch"`, `aria-checked`.
  - `ActionButton({ helpId, variant: 'primary' | 'secondary' | 'danger' | 'ghost', icon?: LucideIcon, ...ButtonHTMLAttributes })`: button + (i) as a sibling outside the button; `min-h-11`.
  - `PillGroup<T extends string>({ label, helpId, options: { value: T; label: string; count?: number }[], value: T, onChange })`: one (i) for the whole group; pills are `aria-pressed` buttons.
  - `DismissButton({ label: 'Close' | 'Cancel' | 'Back', onClick })`: the only button without (i) (a help line for "Close" would just repeat it).
  - `MoreMenu({ label: string; items: { label: string; helpId: HelpId; onSelect(): void; danger?: boolean }[] })`: ⋯ trigger with `aria-label={label}`, built on `@radix-ui/react-dropdown-menu` (add the dep here). Each `menuitem` shows its help `what` line under its label while help icons are on (an (i) button inside a menu item would fight the item's own click).
  - `EmptyState({ icon: LucideIcon, title: string, body: string, action?: ReactNode })`.
- `rawControlAllowlist.ts` exports `NOT_YET_MIGRATED: string[]`, paths relative to `src/`. Start with every file that has a raw control today. Later tasks remove their files. Task 21 requires it empty.

- [ ] **Step 1: Write the failing tests**

`controls.test.tsx`:
```tsx
it('TextInput links its label and shows its (i)', () => {
  wrap(<TextInput label="Post title" helpId="composer.field.title" value="" onChange={() => {}} />);
  expect(screen.getByLabelText('Post title')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'What is Post title?' })).toBeInTheDocument();
});
it('pressing (i) next to a button never presses the button', () => {
  const onClick = vi.fn();
  wrap(<ActionButton helpId="calendar.action.approve" variant="primary" onClick={onClick}>Approve</ActionButton>);
  fireEvent.click(screen.getByRole('button', { name: 'What is Approve?' }));
  expect(onClick).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(onClick).toHaveBeenCalledTimes(1);
});
it('Toggle reports its state as a switch', () => {
  wrap(<Toggle label="Post by hand" helpId="composer.toggle.postByHand" checked onChange={() => {}} />);
  expect(screen.getByRole('switch', { name: 'Post by hand' })).toHaveAttribute('aria-checked', 'true');
});
it('shows a field error only when given', () => {
  const { rerender } = wrap(<TextInput label="Post title" helpId="composer.field.title" value="" onChange={() => {}} />);
  expect(screen.queryByText('Add a title')).toBeNull();
  rerender(<TextInput label="Post title" helpId="composer.field.title" value="" onChange={() => {}} error="Add a title" />);
  expect(screen.getByLabelText('Post title')).toHaveAccessibleDescription('Add a title');
});
it('a ⋯ menu item explains itself under its label', async () => {
  wrap(<MoreMenu label="More actions" items={[{ label: 'Skip', helpId: 'calendar.action.skip', onSelect: () => {} }]} />);
  fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions' }));
  expect(await screen.findByRole('menuitem', { name: /Skip/ })).toHaveTextContent(helpText['calendar.action.skip'].what);
});
```

`noRawControls.test.ts` (uses `allTsxUnderSrc` and `read` from `fsHelpers.ts`):
```ts
const RAW = /<(button|input|select|textarea)\b/;
const EXEMPT = ['components/ui/', 'pages/PublicBioPage.tsx', 'components/LoginScreen.tsx'];
it('screens use the shared controls, so every control has an (i)', () => {
  const bad = allTsxUnderSrc()
    .filter((f) => !EXEMPT.some((e) => f.startsWith(e)) && !NOT_YET_MIGRATED.includes(f))
    .filter((f) => RAW.test(read(f)));
  expect(bad).toEqual([]);
});
it('the allowlist only names files that still need work', () => {
  for (const f of NOT_YET_MIGRATED) expect(RAW.test(read(f)), f).toBe(true);
});
```
(`PublicBioPage` and `LoginScreen` are for visitors and sign-in, not app users, so they are exempt.)

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement the kit and the allowlist** (fill `NOT_YET_MIGRATED` from a grep of `src/` for the `RAW` pattern).
- [ ] **Step 4: Run both tests and the full suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): typed controls kit with required help, raw-control ratchet`

### Task 5: One vocabulary for statuses, platforms, rules and time

**Files:**
- Create: `apps/web/src/ui/vocabulary.ts`, `apps/web/src/components/ui/StatusChip.tsx`
- Modify: `apps/web/src/components/SocialPlatformBadge.tsx` (labels from `platformLabel`)
- Test: `apps/web/tests/vocabulary.test.tsx`

**Interfaces:**
- Produces:
  - `STATUS_META: Record<SocialPostStatus, { label: string; icon: LucideIcon; tone: 'amber' | 'blue' | 'purple' | 'green' | 'red' | 'grey'; helpId: HelpId }>`. Labels and icons exactly as in spec 5.2: `pending` "Waiting for approval" clock amber · `scheduled` "Scheduled" calendar-check blue · `manual_queue` "Post by hand" hand purple · `posting` "Posting now" loader blue · `posted` "Posted" check-circle green · `partial` "Posted on some" circle-half amber · `failed` "Needs fix" alert-triangle red · `skipped` "Skipped" skip-forward grey.
  - `platformLabel(p: SocialPlatform): string` (`google_business` gives "Google Business", `youtube` "YouTube", `linkedin` "LinkedIn").
  - `ruleLevelLabel(level: RuleSeverity): 'Must fix' | 'Tip'` (`'hard'` gives "Must fix").
  - `formatIstDateTime(value: string): string`. A naive value (no `Z`/offset) is IST; build it from `Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', … }).formatToParts` to get exactly `Thu 10 Dec, 7:00 PM`.
  - `StatusChip({ status })`: icon + label; clicking it opens `helpText[STATUS_META[status].helpId]`.

- [ ] **Step 1: Write the failing test**

```tsx
it('formats old naive and new UTC times the same', () => {
  expect(formatIstDateTime('2026-12-10T19:00')).toBe('Thu 10 Dec, 7:00 PM');
  expect(formatIstDateTime('2026-12-10T13:30:00.000Z')).toBe('Thu 10 Dec, 7:00 PM');
  expect(formatIstDateTime('2026-12-10T06:00:00.000Z')).toBe('Thu 10 Dec, 11:30 AM');
  expect(formatIstDateTime('2026-12-09T19:00:00+05:30')).toBe('Wed 9 Dec, 7:00 PM');
});
it('names statuses, platforms and rule levels in plain words', () => {
  expect(STATUS_META.pending.label).toBe('Waiting for approval');
  expect(STATUS_META.manual_queue.label).toBe('Post by hand');
  expect(STATUS_META.failed.label).toBe('Needs fix');
  expect(STATUS_META.partial.label).toBe('Posted on some');
  expect(platformLabel('google_business')).toBe('Google Business');
  expect(ruleLevelLabel('hard')).toBe('Must fix');
  expect(ruleLevelLabel('soft')).toBe('Tip');
});
it('a status chip explains itself', async () => {
  wrap(<StatusChip status="manual_queue" />);
  fireEvent.click(screen.getByRole('button', { name: /Post by hand/ }));
  expect(await screen.findByText(/Instagram music/i)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): status, platform, rule and time vocabulary`

### Task 6: One Settings area for all setup

**Files:**
- Create: `apps/web/src/pages/SettingsPage.tsx`, `apps/web/src/navigation/settingsTabs.ts`, `apps/web/src/pages/settings/WebsiteConnectorPanel.tsx` (moved out of `ArticlesPage`), `ShopifyPanel.tsx` (moved out of `FestivalsCatalogPage`), `ReportEmailPanel.tsx` (moved out of `ReportsPage`), `SystemPanel.tsx` (CLI Bridge settings from `TopBar`, Firebase status, AI provider, local "Reset demo")
- Modify: `apps/web/src/context/StudioContext.tsx` (`NavTab` drops `'accounts'` and `'team'`, adds `'help'`; adds `settingsTab: SettingsTab` and `openSettings(tab?: SettingsTab): void`), `App.tsx`, `Sidebar.tsx` (three setup items become one "Settings"), `DashboardPage.tsx` (its `setActiveTab('accounts')` becomes `openSettings('accounts')`), `ArticlesPage.tsx`, `FestivalsCatalogPage.tsx`, `ReportsPage.tsx`, `apps/web/tests/App.test.tsx`
- Test: `apps/web/tests/settingsTabs.test.ts`

**Interfaces:**
- Produces:
  - `type SettingsTab = 'style' | 'accounts' | 'website' | 'shopify' | 'emails' | 'team' | 'system'`
  - `brandHasShopify(brand: BrandProfile | undefined): boolean` = `websiteCms.type === 'shopify_blog'` or `shopifyIntegration?.connected`
  - `visibleSettingsTabs(brand: BrandProfile | undefined, can: (a: BrandAction) => boolean): SettingsTab[]`, always in spec order: style (`edit_brand_settings`), accounts (`manage_connections`), website (`edit_brand_settings`), shopify (`edit_brand_settings` and `brandHasShopify`), emails (`edit_brand_settings`), team and system (`manage_users`).
  - Tab names: "Brand style & rules", "Connected accounts", "Website for articles", "Shopify", "Report emails", "Team", "System". Tabs render the existing `BrandSettingsPage`, `SocialAccountsPage`, `TeamPage` and the four new panels.

- [ ] **Step 1: Write the failing test**

```ts
const akruti = SEED_BRANDS.find((b) => b.id === 'akruti-sarees')!;
const futureVision = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
const canAll = () => true;
const canManager = (a: BrandAction) => a !== 'manage_users' && a !== 'create_brand';
const canWriter = (a: BrandAction) => a === 'propose_draft' || a === 'view_reports';

it('admin sees every tab, Shopify only for Shopify brands', () => {
  expect(visibleSettingsTabs(akruti, canAll)).toEqual(['style', 'accounts', 'website', 'shopify', 'emails', 'team', 'system']);
  expect(visibleSettingsTabs(futureVision, canAll)).not.toContain('shopify');
});
it('a brand manager (writer) sees no Settings', () => {
  expect(visibleSettingsTabs(akruti, canWriter)).toEqual([]);
});
it('a manager sees brand setup but not Team or System', () => {
  expect(visibleSettingsTabs(akruti, canManager)).toEqual(['style', 'accounts', 'website', 'shopify', 'emails']);
});
```
(If the Akruti seed's `websiteCms.type` is not `shopify_blog`, set `shopifyIntegration.connected` in a copy for this test.)

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Move each section as is (no behaviour change); the moved panels use the Task 4 kit, so remove them from `NOT_YET_MIGRATED` where applicable. Update `App.test.tsx`: steps that clicked "Social Accounts", "Creative & Rulebook", "Team & Roles", "Save CMS Connector", "Save Webhook Signing Secret", "Save Email Automation Settings" and checked "CLI Bridge: Offline" now open Settings and the matching tab first.
- [ ] **Step 4: Run the full web suite and typecheck, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): one Settings area for all setup`

### Task 7: One-row top bar

**Files:**
- Create: `apps/web/src/components/BrandSwitcher.tsx` (exports `BrandAvatar` too), `apps/web/src/components/ProfileMenu.tsx`
- Modify: `apps/web/src/components/TopBar.tsx`, `apps/web/tests/App.test.tsx` (add helper `switchUser(uid)` that opens the profile menu, then changes "Switch active user role")
- Test: `apps/web/tests/TopBar.test.tsx`

**Interfaces:**
- Consumes: `useHelpIcons`, `Toggle`, `Select`, `ActionButton`.
- Produces: top bar 64 px with logo · `BrandSwitcher` · Help button (`aria-label="Help"`, opens tab `'help'`) · `ProfileMenu`.
  - `BrandAvatar({ brand }: { brand: BrandProfile | undefined })`: `<img alt="<brand name> logo">` from `logoLightUrl`; otherwise initials, first letter of the first two words ("Future Vision Computers Institute" gives "FV", "Shaurya Creation" gives "SC"; one word gives its first two letters); no brand gives a grid icon.
  - `BrandSwitcher`: `BrandAvatar` + native select keeping `aria-label="Active brand"` + "Add brand" `ActionButton` (`can('create_brand')`).
  - `ProfileMenu` (button `aria-label="Profile menu"`): name and role, `Toggle` "Show (i) help icons", local mode only `Select` "Switch active user role", signed-in only "Sign out".
  - The top bar no longer shows CLI Bridge, Firebase or Local badges (now in Settings → System).

- [ ] **Step 1: Write the failing test**

```tsx
it('keeps developer badges out of the top bar', () => {
  render(<App />);
  expect(within(screen.getByRole('banner')).queryByText(/CLI Bridge|Firebase|Local Storage/)).toBeNull();
});
it('shows the brand logo, or initials when there is none', () => {
  const shaurya = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;
  const { rerender } = render(<BrandAvatar brand={{ ...shaurya, logoLightUrl: 'https://example.com/l.png' }} />);
  expect(screen.getByAltText('Shaurya Creation logo')).toBeInTheDocument();
  rerender(<BrandAvatar brand={{ ...shaurya, logoLightUrl: undefined }} />);
  expect(screen.getByText('SC')).toBeInTheDocument();
});
it('the profile menu switches help icons off', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Profile menu' }));
  fireEvent.click(screen.getByRole('switch', { name: 'Show (i) help icons' }));
  expect(screen.queryAllByRole('button', { name: /^What is/ })).toHaveLength(0);
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement; remove `TopBar.tsx` from `NOT_YET_MIGRATED`.**
- [ ] **Step 4: Run the full suite and typecheck, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): one-row top bar with brand logo and profile menu`

**Phase 1 checkpoint:** run the app locally in demo mode (`VITE_FIREBASE_API_KEY="" VITE_FIREBASE_PROJECT_ID="" npx vite --port 5199` in `apps/web`), click every screen, then ask the owner whether to deploy hosting.

---

## Phase 2: Navigation and Home

### Task 8: Plain-name menu by role, phone bottom bar

**Files:**
- Create: `apps/web/src/navigation/nav.ts`, `apps/web/src/components/MobileTabBar.tsx`
- Modify: `apps/web/src/components/Sidebar.tsx`, `App.tsx`, `apps/web/tests/App.test.tsx` (menu names), `helpText.ts` (`nav.*` entries), `apps/web/tests/helpers.tsx` (add `canOf(actions: BrandAction[]) => (a: BrandAction) => boolean`)
- Test: `apps/web/tests/nav.test.tsx`

**Interfaces:**
- Produces:
  - `interface NavEntry { tab: NavTab; label: string; group: 'home' | 'create' | 'plan' | 'grow' | 'settings'; icon: LucideIcon; helpId: HelpId }`
  - `NAV: NavEntry[]`. Internal tab ids stay; only labels change: dashboard "Home" · composer "New post" · articles "Articles" (CREATE) · calendar "Calendar" · poster "Post by hand" · festivals "Festivals & products" (PLAN) · enquiries "Enquiries" · linkinbio "Bio page & links" · reports "Results" (GROW) · settings "Settings".
  - `visibleNav(brand: BrandProfile | undefined, can: (a: BrandAction) => boolean): NavTab[]`: dashboard, calendar always; composer `propose_draft`; articles `propose_draft` or `publish_article`; poster `manual_post`; festivals, linkinbio, reports `approve_schedule`; enquiries `propose_draft` or `approve_schedule`; settings when `visibleSettingsTabs` is not empty.
  - `MobileTabBar` (`lg:hidden`, fixed bottom): Home · Calendar · New post (centre, filled; left out if not allowed) · Enquiries (if allowed) · More (opens a sheet listing the remaining visible items). Sidebar is `hidden lg:block`.

- [ ] **Step 1: Write the failing test**

```tsx
const fv = SEED_BRANDS.find((b) => b.id === 'futurevision')!;
it.each([
  ['poster', ['manual_post', 'view_reports'], ['dashboard', 'calendar', 'poster']],
  ['brand manager', ['propose_draft', 'view_reports'], ['dashboard', 'composer', 'articles', 'calendar', 'enquiries']],
])('%s sees only what they can use', (_r, actions, expected) => {
  expect(visibleNav(fv, canOf(actions as BrandAction[])).sort()).toEqual([...expected].sort());
});
it('the phone bar keeps New post in the centre and the rest under More', () => {
  render(<App />);
  const bar = screen.getByRole('navigation', { name: 'Phone menu' });
  expect(within(bar).getAllByRole('button').map((b) => b.textContent)).toEqual(['Home', 'Calendar', 'New post', 'Enquiries', 'More']);
  fireEvent.click(within(bar).getByRole('button', { name: 'More' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Results');
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement; update menu names in `App.test.tsx`; remove `Sidebar.tsx` from the allowlist.**
- [ ] **Step 4: Run the full suite, expect PASS. Manual: at 390 px wide no screen scrolls sideways.**
- [ ] **Step 5: Commit** `feat(web): plain-name menu by role and phone bottom bar`

### Task 9: Task-first Home

**Files:**
- Create: `apps/web/src/pages/HomePage.tsx`, `apps/web/src/navigation/startHere.ts`
- Delete: `apps/web/src/pages/DashboardPage.tsx` (its monthly quota card moves to Results in Task 15; the "keeps every brand safe" strip moves to Help in Task 20)
- Modify: `App.tsx` (`'dashboard'` renders `HomePage`), `StudioContext.tsx` (adds `calendarFilter: SocialPostStatus | 'all'` and `openCalendar(filter?: SocialPostStatus | 'all'): void`), `CalendarQueuePage.tsx` (its status filter state becomes `calendarFilter`, so Home can open it pre-filtered)
- Test: `apps/web/tests/HomePage.test.tsx`

**Interfaces:**
- Consumes: `STATUS_META`, `formatIstDateTime`, `openSettings`, `ActionButton`, `EmptyState`.
- Produces:
  - `startHereSteps(brand: BrandProfile, connections: SocialConnectionSummary[]): { id: 'logo' | 'instagram' | 'times'; label: string; done: boolean; settingsTab: SettingsTab }[]`: "Add logo" (`logoLightUrl`), "Connect Instagram" (an instagram connection that is connected), "Set posting times" (`creative.rulebook.schedule.exactTimes` not empty).
  - Home sections, in order:
    - **Needs you now:** "N waiting for approval" (if `approve_schedule`; opens `openCalendar('pending')`), "N to post by hand" (if `manual_post`), "N new enquiries".
    - **Quick actions:** New post, New article, New tracked link, See results; each shown only if its tab is visible.
    - **Coming up:** the next 3 posts with status `pending`, `scheduled` or `manual_queue`, scheduled from now on, each with thumbnail, platform icons, `StatusChip` and `formatIstDateTime`.
    - **Start here:** hidden when all steps are done.

- [ ] **Step 1: Write the failing test**

```tsx
it('lists the setup steps an empty brand still needs', () => {
  const shaurya = SEED_BRANDS.find((b) => b.id === 'shaurya-creation')!;
  const empty = { ...shaurya, logoLightUrl: undefined, creative: { ...shaurya.creative, rulebook: { ...shaurya.creative.rulebook, schedule: { ...shaurya.creative.rulebook.schedule, exactTimes: [] } } } };
  expect(startHereSteps(empty, []).map((s) => [s.id, s.done])).toEqual([['logo', false], ['instagram', false], ['times', false]]);
});
it('shows what needs you now and goes straight to it', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /1 waiting for approval/i }));
  expect(screen.getByRole('heading', { level: 1, name: /Calendar/ })).toBeInTheDocument();
  expect(screen.getByText('Sample Proposal: Python Full-Stack Batch')).toBeInTheDocument();
});
it('works in the all-brands view', () => {
  render(<App />);
  fireEvent.change(screen.getByLabelText('Active brand'), { target: { value: 'all' } });
  expect(screen.getByRole('heading', { name: /Needs you now/i })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): task-first Home with Start here checklist`

**Phase 2 checkpoint:** local click-through, then ask the owner about deploying hosting.

---

## Phase 3: Posting flow

### Task 10: New post as a 4-step wizard

**Files:**
- Create: `apps/web/src/pages/composer/ComposerWizard.tsx` (state, step bar, Back/Next, preview panel), `StepWhatWhere.tsx`, `StepMediaWords.tsx`, `StepWhen.tsx`, `StepCheckSend.tsx`, `apps/web/src/pages/composer/wizardRules.ts`
- Delete: `apps/web/src/pages/ComposerPage.tsx` (its state and submit logic move into `ComposerWizard`, unchanged)
- Modify: `App.tsx`, `helpText.ts` (`composer.*`), `apps/web/tests/App.test.tsx`, `apps/web/tests/helpers.tsx` (add `renderAt(tab: NavTab)`: renders `<App />` and clicks the menu item whose `NAV` label matches the tab)
- Test: `apps/web/tests/composerWizard.test.tsx`

**Interfaces:**
- Consumes: kit, `STATUS_META`, `ruleLevelLabel`, `evaluateSocialPostRules` (shared, unchanged), `createPost` / `updatePost` (unchanged), `PluginPackImporterModal`, `SocialPostPreview`.
- Produces:
  - `type WizardStep = 1 | 2 | 3 | 4`
  - `stepErrors(step: WizardStep, draft: { title: string; platforms: SocialPlatform[] }): Record<string, string>`. Step 1 requires a title ("Add a title") and at least one platform ("Pick at least one place to post"). Steps 2–3 have no blocking errors; their rule limits show inline as "Must fix" / "Tip". Step 4 shows the full `evaluateSocialPostRules` result; "Send for approval" stays disabled while hard errors exist.
  - `nextSlot(brand: BrandProfile, hhmm: string, nowIso: string): string`. Returns naive IST `YYYY-MM-DDTHH:mm`: today if `hhmm` is still ahead (IST), else the next day, skipping `schedule.closedDays`.
- Step contents (spec 5.5):
  1. Title, format cards (with `helpId`s and shape pictures), platform buttons. A disabled platform shows its reason as visible text, not only in (i).
  2. Upload + checks, caption tabs Instagram · Facebook · LinkedIn (the last two default "same as Instagram"), tracked link `Select`, "Write with AI" (CLI Bridge; disabled with a reason when offline).
  3. Date and time `TextInput type="datetime-local"`, label "Date and time (India time)", "Best times" chips from `nextSlot`, `Toggle` "Post by hand" with the route strip, `CheckOption` "Festival extra slot" and "AI-made image".
  4. Checklist (`CheckOption`, badges "Must fix" / "Tip"), "what happens next" strip, submit "Send for approval" (edit mode: "Save changes"; "Cancel edit" via `DismissButton`).
- Header: "Import posts from file" (opens the existing importer). The unlabelled provider dropdown leaves (now Settings → System).
- Errors appear only after the field is touched or Next is pressed.

- [ ] **Step 1: Write the failing tests**

```tsx
it('shows no errors before the user acts, then explains on Next', () => {
  renderAt('composer');
  expect(screen.queryByText('Add a title')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByLabelText('Post title')).toHaveAccessibleDescription('Add a title');
  expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();
});
it('keeps answers when going Back', () => {
  renderAt('composer');
  fireEvent.change(screen.getByLabelText('Post title'), { target: { value: 'Python Batch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByLabelText('Post title')).toHaveValue('Python Batch');
});
it('shows why a platform is unavailable even with help icons off', () => {
  localStorage.setItem('brand-studio:show-help-icons', 'false');
  renderAt('composer');
  fireEvent.click(screen.getByRole('button', { name: /Story/ }));
  expect(screen.getByText(/LinkedIn has no Stories/i)).toBeVisible();
});
it('picks the next open slot, skipping closed days', () => {
  const futureVision = SEED_BRANDS.find((b) => b.id === 'futurevision')!; // closedDays: ['Sun']
  expect(nextSlot(futureVision, '11:30', '2026-12-10T03:30:00.000Z')).toBe('2026-12-10T11:30'); // Thu 09:00 IST
  expect(nextSlot(futureVision, '11:30', '2026-12-10T06:30:00.000Z')).toBe('2026-12-11T11:30'); // Thu 12:00 IST
  expect(nextSlot(futureVision, '11:30', '2026-12-12T14:30:00.000Z')).toBe('2026-12-14T11:30'); // Sat 20:00 IST, Sun closed
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement. Update `App.test.tsx` steps that used "Proposed Date & Time", "Bridal Katan Silk Drop" (placeholder) and "Save Changes & Return to Queue" to the new labels. Remove the composer files from the allowlist.**
- [ ] **Step 4: Run the full suite and typecheck, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): New post as a 4-step wizard`

### Task 11: Calendar with Month, Week and List

**Files:**
- Create: `apps/web/src/pages/calendar/calendarGrid.ts`, `apps/web/src/pages/calendar/MonthView.tsx`, `WeekView.tsx`, `ListView.tsx`
- Modify: `apps/web/src/pages/CalendarQueuePage.tsx` (heading "Calendar"; view switch; one `PillGroup` for status, wired to `calendarFilter`; platform `Select` stays; the status dropdown goes; "Import posts from file" moves to a ⋯ menu), `helpText.ts` (`calendar.*`)
- Test: `apps/web/tests/calendarGrid.test.ts`, `apps/web/tests/calendarPage.test.tsx`

**Interfaces:**
- Consumes: `formatIstDateTime`, `StatusChip`, `istDayAndTime` (shared), `calendarFilter`.
- Produces:
  - `monthGrid(year: number, month0: number): string[][]`: weeks Monday–Sunday of `YYYY-MM-DD` keys, covering the whole month.
  - `postsByIstDay(posts: SocialPost[]): Map<string, SocialPost[]>`, keyed by IST date from `istDayAndTime`.
  - Clicking a post in any view opens the Task 12 side panel.

- [ ] **Step 1: Write the failing tests**

```ts
it('builds December 2026 from Monday 30 Nov', () => {
  const g = monthGrid(2026, 11);
  expect(g[0][0]).toBe('2026-11-30');
  expect(g.flat()).toContain('2026-12-31');
  expect(g.every((w) => w.length === 7)).toBe(true);
});
it('puts old naive and new UTC posts on the same IST day', () => {
  const p = SEED_POSTS[0];
  const m = postsByIstDay([
    { ...p, id: 'a', scheduledAt: '2026-12-10T23:30' },          // naive IST
    { ...p, id: 'b', scheduledAt: '2026-12-10T18:00:00.000Z' },  // 23:30 IST
  ]);
  expect(m.get('2026-12-10')?.map((x) => x.id)).toEqual(['a', 'b']);
  expect([...m.keys()]).toEqual(['2026-12-10']);
});
```

```tsx
it('lists posts with plain times and one status filter', () => {
  renderAt('calendar');
  expect(screen.queryByRole('combobox', { name: /status/i })).toBeNull();
  expect(screen.getByRole('button', { name: /List/, pressed: true })).toBeInTheDocument();
  expect(screen.getByText('Wed 9 Dec, 7:00 PM')).toBeInTheDocument(); // seed post demo-post-fv-1
});
it('Home opens the calendar filtered to waiting posts', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /1 waiting for approval/i }));
  expect(screen.getByRole('button', { name: /Waiting for approval/, pressed: true })).toBeInTheDocument();
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement; remove the calendar file from the allowlist.**
- [ ] **Step 4: Run the full suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): calendar month, week and list views`

### Task 12: Post side panel, confirmations and toasts

**Files:**
- Create: `apps/web/src/pages/calendar/PostSidePanel.tsx`, `apps/web/src/pages/calendar/postActions.ts`, `apps/web/src/components/ui/ConfirmDialog.tsx`, `apps/web/src/components/ui/Toast.tsx`
- Modify: `App.tsx` (wrap in `ToastProvider`), `CalendarQueuePage.tsx` (cards drop the 5 equal buttons), `helpText.ts` (`calendar.action.*`), `apps/web/tests/App.test.tsx`
- Test: `apps/web/tests/postActions.test.ts`, `apps/web/tests/postSidePanel.test.tsx`

**Interfaces:**
- Consumes: `approvePost`, `publishPostNow`, `skipPost`, `restorePost`, `startEditingPost`, `resolveStartedPlatform` (all unchanged).
- Produces:
  - `PostSidePanel({ post, onClose }: { post: SocialPost; onClose(): void })`: Radix Dialog as a right-side panel; preview on top, then the actions from `postActions`; primary as `ActionButton variant="primary"`, secondary as outline `ActionButton`s, the rest in `MoreMenu label="More actions"`.
  - `type PostActionId = 'approve' | 'approve_by_hand' | 'edit' | 'skip' | 'restore' | 'publish_now' | 'open_post_by_hand' | 'view_live' | 'preview'`
  - `postActions(post: SocialPost, can: (a: BrandAction) => boolean): { primary: PostActionId | null; secondary: PostActionId[]; more: PostActionId[] }`:
    - `pending` + `approve_schedule`: primary approve; secondary approve_by_hand, edit; more skip.
    - `pending` without it: primary edit (if `propose_draft`), else null.
    - `scheduled`: primary edit; more skip, publish_now (if `publish_now`).
    - `manual_queue`: primary open_post_by_hand (if `manual_post`).
    - `posted` / `partial`: primary view_live.
    - `failed`: primary edit; the panel shows the error text.
    - `skipped`: primary restore.
  - Button names: "Approve", "Approve, post by hand", "Edit", "Skip", "Restore", "Publish now", "Open in Post by hand", "View live post".
  - `ConfirmDialog({ title, body, confirmLabel, onConfirm })` before skip and publish_now. Publish now says it cannot be undone; skip says "You can restore it from Skipped".
  - `useToast().show(message: string, action?: { label: string; onClick(): void })`. After approving: `Approved. Goes out <formatIstDateTime>.` with action "View".

- [ ] **Step 1: Write the failing tests**

```ts
it.each([
  ['pending', ['approve_schedule'], 'approve'],
  ['pending', ['propose_draft'], 'edit'],
  ['manual_queue', ['manual_post'], 'open_post_by_hand'],
  ['skipped', ['approve_schedule'], 'restore'],
])('%s for %j starts with %s', (status, actions, primary) => {
  expect(postActions({ ...p, status } as SocialPost, canOf(actions as BrandAction[])).primary).toBe(primary);
});
const openSeedPost = () => {
  renderAt('calendar');
  fireEvent.click(screen.getByText('Sample Proposal: Python Full-Stack Batch'));
};
it('approving shows a toast with the go-out time', async () => {
  openSeedPost();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(await screen.findByRole('status')).toHaveTextContent(/^Approved\. Goes out [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}, \d{1,2}:\d{2} (AM|PM)\./);
});
it('publish now needs confirming and says it cannot be undone', async () => {
  openSeedPost();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));           // now scheduled
  fireEvent.click(screen.getByText('Sample Proposal: Python Full-Stack Batch'));
  fireEvent.pointerDown(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: /Publish now/ }));
  expect(screen.getByRole('alertdialog')).toHaveTextContent(/cannot be undone/i);
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement. Update `App.test.tsx` uses of "Approve", "Send to Poster Queue", "Preview Post", "Skip", "Restore to Pending", "Open in Poster Queue".**
- [ ] **Step 4: Run the full suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(web): post side panel with one main action, confirms and toasts`

### Task 13: Post by hand

**Files:**
- Modify: `apps/web/src/pages/PosterQueuePage.tsx`, `helpText.ts` (`poster.*`), `apps/web/tests/App.test.tsx`
- Test: `apps/web/tests/posterQueue.test.tsx`

**Interfaces:**
- Consumes: `markManualPosted`, `updateBrand`, `EmptyState`, kit.
- Produces: heading "Post by hand"; each item shows a big preview, then in order "Download video" (or "Download picture"), "Copy caption", "Open Instagram" (`https://www.instagram.com/`, new tab), a `TextInput` "Live post link" and "Mark as posted". Empty state: icon `Hand`, title "Nothing to post by hand", body "Reels that need Instagram music will appear here." Google Business checklist keeps its ticks and gains an `ActionButton` "Start a new week" that clears this brand's ticks (`updateBrand(id, { gbpChecklist: {} })`). No automatic Monday reset: no such logic exists, and adding one would change the data.

- [ ] **Step 1: Write the failing test**

The seed has one `manual_queue` post: `demo-post-akruti-reel` on Akruti Sarees.

```tsx
const toAkruti = () => fireEvent.change(screen.getByLabelText('Active brand'), { target: { value: 'akruti-sarees' } });

it('marks the waiting Reel posted, then explains the empty list', () => {
  renderAt('poster');
  toAkruti();
  expect(screen.getByRole('button', { name: /Copy caption/ })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Live post link'), { target: { value: 'https://www.instagram.com/reel/x/' } });
  fireEvent.click(screen.getByRole('button', { name: 'Mark as posted' }));
  expect(screen.getByText('Nothing to post by hand')).toBeInTheDocument();
});
it('Start a new week clears the Google Business ticks', () => {
  renderAt('poster');
  const box = screen.getAllByRole('checkbox')[0];
  fireEvent.click(box);
  expect(box).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Start a new week' }));
  expect(screen.getAllByRole('checkbox')[0]).not.toBeChecked();
});
```

- [ ] **Step 2–5:** run (FAIL) → implement, remove from allowlist, update "Download Media Asset" / "Save Audio Cue" steps in `App.test.tsx` → run (PASS) → commit `feat(web): Post by hand screen with clear steps`

**Phase 3 checkpoint:** local click-through of the full posting flow (New post → approve → Post by hand) at 1440 px and 390 px, then ask the owner about deploying hosting.

---

## Phase 4: Other screens

Each task follows the same five steps: failing test → run (FAIL) → implement on the kit and remove the screen's files from `NOT_YET_MIGRATED` → full suite and typecheck (PASS) → commit. Add the screen's `helpText` entries in the same task.

### Task 14: Connected accounts

**Files:** Modify `apps/web/src/pages/SocialAccountsPage.tsx`; create `apps/web/src/pages/settings/ConnectDrawer.tsx`; test `apps/web/tests/connectedAccounts.test.tsx`.

**Interfaces:**
- Consumes: `connectSocial`, `disconnectSocial`, `updateBrand`, `PLATFORM_DISPLAY_META`, `platformLabel`, `ConfirmDialog`.
- Produces:
  - One row per platform: brand-colour icon, account label, status "Connected" / "Not connected", and "Connect" (or "Change" / "Disconnect").
  - `ConnectDrawer` (Radix Dialog, side): **1** where to find the IDs (the existing guide text), **2** the labelled fields with (i) (placeholders use the active brand's handle, never another brand's), **3** "Save and test" (existing `connectSocial`).
  - Pause control: `Toggle` "Posting for this brand", on-label "On", off-label "Paused". Switching to Paused asks first. Header text no longer names the database path.
- Test assertions:
  - 6 rows with `platformLabel` names;
  - "Connect" on Instagram opens a dialog with "Step 1 of 3";
  - turning the switch off shows an `alertdialog` before `publishingPaused` changes;
  - the page text does not contain `socialSecrets` or `@akrutisarees` when Future Vision is active.
- Commit: `feat(web): connected accounts as rows with a step-by-step drawer`

### Task 15: Results

**Files:** Modify `apps/web/src/pages/ReportsPage.tsx`; test `apps/web/tests/results.test.tsx`.

**Interfaces:**
- Produces:
  - Heading "Results".
  - Four headline numbers, Reach · Clicks · Enquiries · Posts this month, each with an icon and "vs last month" only when last month's saved snapshot exists.
  - The monthly quota card (moved from the old Overview).
  - Charts in neutral or brand colour.
  - Main button "Download PDF"; ⋯ menu with "Refresh numbers" and "Save this month's report".
  - Platform names via `platformLabel`.
- Test assertions:
  - heading "Results";
  - no element inside the page has a `text-red-*` or `text-rose-*` class when all values are 0;
  - "Google Business" shown, "Google_business" absent;
  - "Save this month's report" reachable from the ⋯ menu and calls `generateMonthlyReport` (replaces the "Generate Monthly Snapshot" test step).
- Commit: `feat(web): calmer Results screen`

### Task 16: Bio page & links

**Files:** Modify `apps/web/src/pages/LinkInBioPage.tsx`; create `apps/web/src/pages/links/NewLinkDrawer.tsx`; test `apps/web/tests/bioLinks.test.tsx`.

**Interfaces:**
- Produces:
  - Two tabs, "Bio page" and "Tracked links".
  - **Bio page:** editor left, phone preview right; `Toggle` "Page is live" / "Page is hidden" replaces the checkbox and its two explainer boxes.
  - **Tracked links:** list with clicks per link; "New link" opens `NewLinkDrawer` (WhatsApp / website choice cards with `helpId`s, every field labelled).
- Test assertions:
  - both tabs present;
  - the switch has role `switch` named "Page is live";
  - "New link" opens a dialog whose fields are all reachable by label ("Link name", "Where it opens", "WhatsApp number", "Message they send");
  - the old "Hosted Link-in-Bio Mini-Site" test step is updated.
- Commit: `feat(web): bio page and tracked links in two tabs`

### Task 17: Enquiries and Articles

**Files:** Modify `apps/web/src/pages/EnquiriesPage.tsx`, `apps/web/src/pages/ArticlesPage.tsx`; test `apps/web/tests/enquiriesArticles.test.tsx`.

**Interfaces:**
- **Enquiries:** the list comes first; "Add enquiry by hand" opens a drawer with "Customer name", "Phone, WhatsApp or email", "Message"; status filter is a `PillGroup`.
- **Articles:** a list with status chips first; "New article" opens the editor (title, format, SEO keyword, body). "Write with AI" uses the System provider. The website connector is gone from this page (Task 6).
- Test assertions:
  - adding Kavita's enquiry through the drawer still lists it and flags its keywords (replaces the existing enquiry test steps);
  - the Articles page has no "GitHub" text;
  - "New article" opens a form with "Article title".
- Commit: `feat(web): list-first Enquiries and Articles`

### Task 18: Festivals & products, Team

**Files:** Modify `apps/web/src/pages/FestivalsCatalogPage.tsx`, `apps/web/src/pages/TeamPage.tsx`; test `apps/web/tests/festivalsTeam.test.tsx`.

**Interfaces:**
- **Festivals & products:**
  - a list of events with "Add event" (drawer);
  - the Shopify product part renders only when `brandHasShopify(activeBrand)`, and every product field is labelled ("Product name", "Product link name", "Price (₹)", "Fabric or material", "In stock").
- **Team:** the role guide stays; "Invite" opens a drawer with the existing invite form.
- Test assertions:
  - Future Vision shows no "Shopify" text on this page; Akruti does;
  - "Generate draft from product" still creates the "New Arrival: Royal Maroon Katan Silk Saree" post;
  - "Invite" opens a dialog containing "Full name" and "Email address".
- Commit: `feat(web): Festivals & products and Team on the kit`

### Task 19: Public bio page fixes

**Files:** Modify `apps/web/src/pages/PublicBioPage.tsx`; test `apps/web/tests/publicBio.test.tsx`.

**Interfaces:**
- Produces:
  - When `bio.logoLightUrl` exists, show `<img alt="<name> logo">` instead of the initials.
  - The enquiry form's submit button always reads "Send enquiry" ("Sending…" while busy), never `bio.cta`.
- Test: render with a fixture bio that has `logoLightUrl` and `cta: 'Enrol at futurevisioncomputers.com'`. Expect the logo image, and a button named "Send enquiry", and no button named after the call-to-action text.
- Commit: `fix(web): bio page shows brand logo and a clear Send enquiry button`

**Phase 4 checkpoint:** local click-through of every screen at 1440 px and 390 px, then ask the owner about deploying hosting.

---

## Phase 5: Help and finish

### Task 20: Help page

**Files:** Create `apps/web/src/pages/HelpPage.tsx`, `apps/web/src/help/guides.ts`; modify `App.tsx` (tab `'help'`); test `apps/web/tests/helpPage.test.tsx`.

**Interfaces:**
- Consumes: `helpText`, the "how Brand Studio keeps every brand safe" strip (from the old Overview).
- Produces:
  - `GUIDES: { id: 'first-post' | 'approve' | 'connect-instagram'; title: string; steps: string[] }[]`: "Make your first post", "Approve a post", "Connect Instagram", each 4–7 plain steps naming the new labels.
  - Help page:
    - a search `TextInput` "Search help" filtering entries by title or what-text;
    - entries grouped by area (the id prefix before the first dot), with area names Home, New post, Calendar, Post by hand, Results, Bio page & links, Settings, Statuses, Menu;
    - the three guides.
- Test assertions:
  - top-bar Help opens a heading "Help";
  - searching "music" shows the "Post by hand" entry and hides "Approve";
  - the three guide titles are present.
- Commit: `feat(web): searchable Help page with three how-to guides`

### Task 21: Lock it in, phone and accessibility pass

**Files:** Modify `apps/web/src/components/interactive/StudioOptionCards.tsx` (`helpId` required on `OptionCardSpec`), `apps/web/tests/noRawControls.test.ts`, `apps/web/tests/rawControlAllowlist.ts`.

- [ ] **Step 1: Add the failing assertion** `expect(NOT_YET_MIGRATED).toEqual([])` to `noRawControls.test.ts`, and make `OptionCardSpec.helpId` required.
- [ ] **Step 2: Run the suite and typecheck.** Expected: FAIL for any file still listed or any option card without `helpId`.
- [ ] **Step 3: Migrate whatever remains** (likely `AddBrandModal`, `PluginPackImporterModal`, `SocialPostPreview`, `InteractiveRuleBuilder`), and empty the list.
- [ ] **Step 4: Run the suite and typecheck, expect PASS.**
- [ ] **Step 5: Manual pass in demo mode** (Phase 1 checkpoint command):
  - Phone width: at 390 × 844 on every screen, `document.documentElement.scrollWidth <= 390`.
  - Keyboard: Tab reaches every (i) and button; Enter opens, Esc closes.
  - Contrast: Chrome Lighthouse accessibility score ≥ 95 on Home, New post and Calendar, with no contrast failures.
  - Long text: a long brand name and a 2,200-character caption don't overflow.
  - Record results in the commit message.
- [ ] **Step 6: Commit** `chore(web): every control has help; phone and accessibility pass`

**Phase 5 checkpoint:** ask the owner about deploying hosting. The owner then runs the spec's acceptance test with 2 staff who have never used the app. Four tasks: Reel for tomorrow 11:30 sent for approval; approve it; put up a "post by hand" Reel; find why a post failed. Pass: each done in under 5 minutes with no questions.
