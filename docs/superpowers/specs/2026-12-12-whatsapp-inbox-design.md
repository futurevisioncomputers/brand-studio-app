# WhatsApp Inbox, AI replies and Claude Duet: design

Date: 2026-12-12. Status: draft, awaiting owner approval. Not approved for building.

## 1. Intent

The owner built a WhatsApp MCP server (`C:\Users\siddh\Downloads\whatsapp-mcp\whatsapp-mcp`) that links to the
Future Vision WhatsApp Business number the way WhatsApp Web does (Baileys, QR scan once) and saves chats to a local
SQLite database. Today it only reads: it finds course enquiries and gives Brand Studio a report (counts and CSV).

The owner wants three things on top:

1. **Receive** WhatsApp messages inside Brand Studio, so staff at all three centres (Vesu, Citylight, Pal) and on
   their phones can see the chats.
2. **Reply** to customers from Brand Studio.
3. **AI customer replies**: the AI answers simple questions by itself and drafts the rest for staff.

Plus **Claude Duet** (Anthropic's proactive agent) connected as the owner's assistant: briefs, follow-ups, drafts.

Why: enquiries arrive on WhatsApp at all hours; slow answers lose students; staff are spread across three centres.

## 2. Owner decisions (2026-12-12)

| # | Decision |
|---|---|
| D1 | Use the WhatsApp Web link (Baileys), not the official Cloud API. The owner understands the ban risk. |
| D2 | AI mode is **mixed**: AI sends by itself only for safe cases; everything else becomes a draft for staff. |
| D3 | Approach A, **cloud inbox**: chats go to Brand Studio's Firestore; the PC server only carries messages. |
| D4 | The PC checks the outbox **every 30 minutes by default**; Brand Studio has a setting to change it. |
| D5 | Chat text in Firestore is OK, but there must be a **delete** option and a **block list**: contacts on it are never read, so personal messages never leave the PC. |
| D6 | Claude Duet: "best set up" (see section 9). |
| D7 | Chat access: admin and manager all rights; brand manager view + reply; poster nothing. |
| D8 | Personal filter by saved name: unsaved = new enquiry; saved with a marker (`enq`, `student`, branch names) = business; saved without a marker = personal, never read (section 7.2). |
| D9 | Build order: Claude first builds the Brand Studio fix list (fixes 47, 26–31, 40–46), then this feature (PC side and Brand Studio side). The other tool does not work on those fixes meanwhile. |

## 3. Goals, non-goals, anti-goals

Goals
- New customer messages show in a Brand Studio **Inbox** page within seconds of arriving on the PC.
- Safe questions get an AI answer within about a minute, any time of day.
- Fees, discounts, admission and complaints never get an AI answer without a person.
- Staff reply from the Inbox; the reply goes out at the next outbox check.
- Personal chats never leave the PC.
- Duet can brief the owner and help follow up.

Non-goals
- Official WhatsApp Cloud API, templates, broadcast lists, marketing messages.
- Messaging anyone who has not written first. Groups.
- Media (photos, voice notes) in the cloud. The Inbox shows `[photo]`, `[voice note]` as the server already does.
- More than one WhatsApp number in the first version (the data model allows it later: one number per brand).

Anti-goals (a failure even if it "works")
- The AI states a fee, discount, date or promise that is not in the fact sheet.
- A blocked or personal chat appears in Firestore, in an AI prompt, or in Duet.
- Bot-speed bursts of messages that get the number banned.
- Old messages (after the PC was off) answered automatically hours late.
- A new `onSchedule` job (see memory: one scheduler job only), or any read of NERDIT's Firestore.

## 4. Constraints

- Baileys allows **one running copy** per login. Claude Code, Brand Studio and the AI must all use the same running
  HTTP server (`npm start`). Stdio mode is no longer used.
- The PC must be on for messages to move. When the PC is off, WhatsApp holds messages and delivers them on reconnect
  (within a few days); the phone must come online at least every ~14 days or the link drops.
- Node 22.13+ (PC has 24.15). The server uses `node:sqlite`.
- Brand Studio: Firebase project `fv-brand-studio`, functions in `asia-south1`, Firestore rules deny browsers on
  `brands/{id}/integrationSecrets/*`. Existing helpers: `requireAction` (RBAC), `HttpError`, `sendError`,
  `llmProviders.ts` (`callNvidiaWithFallback`, `generateStructuredJsonWithCloudFallback`), nodemailer in `insights.ts`.
- The only scheduled job is `runScheduledSocialPosts` (every 15 min). Daily cleanup must run inside it.
- UI rule from the approved redesign: every button, box and option has an (i) help icon via a typed `helpId` in
  `apps/web/src/help/helpText.ts`.
- Cloud Functions: an `Authorization: Bearer` header is intercepted by Google's front end on some function setups
  (learned on `nerditMcp`); the bridge uses `X-WA-Bridge-Token`, the Duet connector carries its token in the URL path.

## 5. Approaches considered

| | A. Cloud inbox (chosen) | B. PC-only inbox |
|---|---|---|
| Where chats live | Firestore (recent), PC SQLite (all) | PC SQLite only |
| Who can use the Inbox | Any staff, any centre, phone | Only a browser on that PC |
| AI runs | Cloud function (keys, rules, fact sheet in one place) | PC |
| Deploy | Functions + rules + web | None in cloud |
| Duet | Cloud MCP, no tunnel | Needs a public tunnel to the PC |

Chosen: **A**, because staff work at three centres and on phones, and it gives Duet a safe cloud endpoint.
Rejected outright: the official Cloud API (owner decision D1).

## 6. System overview

```
Customer ──WhatsApp──► Phone ──linked device──► PC: whatsapp-mcp (Baileys, SQLite, always on)
                                                   │  1. block filter (drop personal chats)
                                                   │  2. POST /ingest  (new messages, debounced)
                                                   ▼
                                   Brand Studio function whatsappBridgeApi
                                   saves chat ─► Firestore waChats/…/messages
                                   AI rules  ─► safe?  yes: reply returned in the ingest response ─► PC sends now
                                                       no:  draft in waOutbox (status draft) + alert
Staff ─► Brand Studio Inbox ─► approve draft / write reply ─► waOutbox (queued)
PC every N min (default 30) ─► POST /sync ─► gets queued replies, settings, block list, deletes ─► sends ─► reports
Duet / Claude ─► whatsappMcp function (cloud inbox only)
Claude Code  ─► local whatsapp-mcp HTTP (full local history, read-only tools)
```

## 7. PC side: whatsapp-mcp changes

Location: move the project from Downloads to `D:\siddharth\whatsapp-mcp`, `git init` (local only, no remote), keep
`data/` and `.env` git-ignored. (Builder's call on the exact folder if the owner names another.) The builder may run the
PC steps (install, Task Scheduler, Claude Code registration) after the owner's OK; the QR scan is the owner's.

### 7.1 Setup (owner steps marked OWNER)
1. `npm install`; copy `.env.example` to `.env`; generate `MCP_AUTH_TOKEN` (48 hex chars).
2. OWNER: `npm run login`, scan the QR with the Future Vision WhatsApp Business phone, wait for history sync.
3. Run in HTTP mode (`npm start`) and start it at Windows logon with Task Scheduler (restart on failure), the same way
   the existing NERDIT timers run.
4. Register in Claude Code at user scope over HTTP, not stdio:
   `claude mcp add --scope user --transport http whatsapp http://127.0.0.1:3000/mcp --header "Authorization: Bearer <MCP_AUTH_TOKEN>"`.
5. Single-copy guard: on start, if port 3000 already answers `/health`, exit with a clear message.
6. `WA_ENABLE_SEND` stays `false`. The MCP send tool stays off; all sending goes through the bridge (7.4).

### 7.2 Block filter (decision D5)
- Applied in `saveMessage`, `saveChat` and `saveContact`, before anything is stored. Blocked chats are **not saved
  locally, not sent to the cloud, never answered**.
- Owner's contact habits (2026-12-12): unsaved numbers are new enquiries (clients). Saved contacts come from three
  Google accounts on the phone: the personal account (family and friends, about 10 % of chats) and two business
  lists. Business contacts are always saved with a marker in the name: enquiries **always** contain "enq"; old
  students contain "student" or a branch name ("citylight", "vesu", "pal"). WhatsApp does not tell a linked device
  which Google account a contact came from, so the filter uses the saved name only (`contacts.name`, the address-book
  name; never the person's own WhatsApp name).
- Rules, checked in order (first match wins):
  1. Manual **block list** (phone digits or chat id, including `@lid` ids) → blocked.
  2. Manual **allow list** → allowed (for a business contact saved without a marker).
  3. Group chat → skipped, unless `includeGroups` is on (default off).
  4. **No saved name** (unknown number) → allowed, label `new`.
  5. Saved name contains a **marker word** → allowed. Default markers: `enq` (label `enquiry`); `student`,
     `citylight`, `city light`, `vesu`, `pal` (label `student`). Matching ignores case and matches whole words or
     word starts (`enq`, `enquiry`, `Enq-DA` match; `Gopal` and `Palak` do NOT match `pal`). The marker list is
     editable in Brand Studio settings.
  6. Saved name with **no marker** → personal → blocked.
- Name timing: saved names reach a linked device through WhatsApp's contact sync, sometimes after the first messages.
  The bridge does not push anything until the first contact sync has finished, and when a name arrives later that
  makes a chat personal, that chat is deleted from Firestore and SQLite (same as a new block).
- Labels (`new` / `enquiry` / `student`) are stored on the chat and shown as Inbox filters.
- The block list lives in Brand Studio (`brands/{id}.whatsapp.blocked`) and is cached on the PC in
  `data/blocklist.json`, refreshed on every `/sync`. A local `BLOCKLIST_EXTRA` in `.env` can add numbers that the
  owner does not want stored in the cloud at all (personal numbers stay off Firestore entirely).
- Adding a contact to the block list deletes that chat's rows from Firestore at once and from SQLite at the next sync
  (at most one check interval later; `BLOCKLIST_EXTRA` entries apply at once on restart).
- Retroactive purge: whenever the block list changes (and on first start with a list), existing SQLite rows of blocked
  chats are deleted, because the first history sync after the QR scan stores everything before any list exists.
  Rollout step 1 asks the owner to fill the block list before the bridge is switched on.
- Matching: a block entry matches the chat id, the phone digits, or a `@lid` id mapped to that phone through
  `lid_map`; when a new lid-to-phone mapping arrives, the filter is checked again for that chat.
- The block filter also applies to the existing MCP tools and `/api/report` (they read only what is stored).

### 7.3 Live push (ingest)
- Only `messages.upsert` events of type `notify` (live messages) are pushed. History sync (`messaging-history.set`)
  is stored locally only and never triggers AI.
- One-time backfill on first bridge connect, only after the first `/sync` has returned the block list: the last 7 days
  of non-blocked 1:1 chats, sent as `backfill: true` (stored in the cloud, no AI, no alerts).
- Debounce: a chat's new customer messages are held 15 s after the last one, then sent as one batch, so three quick
  messages get one answer.
- Messages sent from the phone by staff arrive as `fromMe` and are pushed with `by: staff_phone` (they make the AI go
  quiet in that chat, 8.3). Messages the bridge itself sent are recognised by their stored message ids and not
  pushed twice.
- Retry: failed pushes are queued in SQLite (`bridge_queue` table) and retried with backoff.

### 7.4 Sending
- Sources: AI replies returned by `/ingest`, and queued replies fetched by `/sync`.
- Safety (code-enforced, on the PC, whatever the cloud says):
  - only to 1:1 chats where the customer has written at least once;
  - typing indicator (`sendPresenceUpdate('composing')`), then a delay of 3 s + 40 ms per character, max 12 s;
  - at least 20 s between any two sends (`WA_SEND_MIN_GAP_SECONDS`);
  - daily cap from Brand Studio settings (default 150), counted in `sent_log`.
- Each send result (sent / failed + error) is reported at the next `/sync` (or immediately in a small `/ack` call).

### 7.5 Sync loop
- Every `checkEveryMinutes` (from settings; default 30; 1 to 120). Also right after startup.
- One call returns: queued replies (claimed atomically), settings, block list, delete requests.
- "Send now" in the Inbox sets `urgentUntil` on the brand; while it is in the future the PC syncs every 1 minute.

## 8. Cloud side: Brand Studio

### 8.1 Data model (Firestore)
- `brands/{brandId}.whatsapp` (settings, readable by brand users, editable by admin/manager):
  `enabled`, `linkedNumber`, `checkEveryMinutes` (30), `aiMode` (`mixed` | `draft_only` | `off`), `factSheet`
  (text), `dailyCap` (150), `retentionDays` (90), `includeGroups` (false), `personalFilter` (true),
  `businessMarkers` (`{ enquiry: ['enq'], student: ['student', 'citylight', 'city light', 'vesu', 'pal'] }`),
  `blocked` and `allowed` (arrays of `{ value, label, addedBy, addedAt }`), `alertEmails` (array), `urgentUntil`, `lastSyncAt`,
  `bridgeState` (`open` / `waiting_for_qr` / …, from the PC).
- `brands/{brandId}/integrationSecrets/whatsapp`: `bridgeTokenHash`, `mcpTokenHash` (Admin SDK only).
- `waChats/{brandId}__{chatKey}`, where `chatKey` is the server's canonical chat id (the phone form
  `…@s.whatsapp.net` when known, else the `@lid` id). When a lid later maps to a phone, the PC sends a `merge` item and
  the function moves the lid chat's messages into the phone chat. Fields: `brandId`, `chatJid`, `name`, `phone`, `lastText`, `lastMessageAt`,
  `lastCustomerAt`, `lastStaffAt`, `unread`, `aiMode` (per-chat override: `default` | `draft_only` | `off`),
  `status` (`open` | `done`), `enquiryId`, `draftsWaiting`.
- `waChats/{id}/messages/{messageId}`: `by` (`customer` | `staff_phone` | `staff_app` | `ai`), `text`, `adTitle`,
  `ts`, `sentByUid` (staff_app), `aiReason` (ai).
- `waOutbox/{id}`: `brandId`, `chatId`, `text`, `status` (`draft` | `queued` | `claimed` | `sent` | `failed` |
  `discarded`), `origin` (`ai_draft` | `staff`), `aiReason`, `createdBy`, `approvedBy`, `claimedAt`, `sentAt`,
  `error`.
- `waDeleteRequests/{id}`: `brandId`, `chatJid`, `scope` (`message` | `chat` | `older_than`), `alsoOnPc`, `status`.
- Rules: `waChats`, `messages`, `waOutbox` readable by brand roles admin/manager/brand_manager (same as
  `enquiries`); all writes go through functions (browser writes denied), so drafts, approvals and deletes are
  audited.

### 8.1a Sending timing for staff
- Staff **Send** and **Approve** put the reply in the outbox; it goes out at the next PC check (default every
  30 minutes, decision D4). **Send now** sets `urgentUntil` = now + 15 min, so the PC checks every minute for that
  window. AI safe answers do not wait (8.3).

### 8.2 `whatsappBridgeApi` (onRequest, called only by the PC)
- Auth: header `X-WA-Bridge-Token`, compared (timing-safe, by SHA-256 hash) with `bridgeTokenHash`;
  `brandId` in the body must match the token's brand.
- `POST action=ingest` `{ brandId, messages[], backfill? }` → saves chats and messages, links enquiries (8.4), runs
  AI rules (8.3) for live customer messages, returns `{ replies: [{ chatJid, text, outboxId }] }` for safe answers.
- `POST action=sync` `{ brandId, results[], bridgeState }` → records send results, claims queued outbox items,
  returns `{ queued[], settings, blocked[], deletes[] }`.
- Payload caps: 100 messages per call, 4,000 characters per message.

### 8.3 AI reply rules (mixed mode)
For each live batch of customer messages in a chat:
1. **Skip AI** (no draft either) when: `aiMode` is `off` (brand or chat); staff replied in this chat in the last
   4 hours (`lastStaffAt`); the newest message is older than 10 minutes (PC was off, so the answer would be late);
   the daily cap is reached.
2. **Ask the model** (NVIDIA via `generateStructuredJsonWithCloudFallback`) with: the brand fact sheet, the last 10
   messages of the chat, and an instruction to return JSON `{ intent, safe, reply, reason }`. Intents: `greeting`,
   `course_info`, `timings_location`, `fees`, `discount`, `admission`, `complaint`, `other`. Reply in the customer's
   language and script (English, Hinglish in Latin letters, Hindi in Devanagari, Gujarati in Gujarati script, matching
   what the customer wrote). Only facts from the fact sheet; when unsure, say a counsellor will reply.
   Privacy: no sender names or numbers are sent; phone numbers (8+ digits) and email addresses inside message bodies
   are masked as `[phone]` / `[email]` before the call.
3. **Code guard** after the model (the model is not trusted alone): force a draft when the intent is `fees`,
   `discount`, `admission`, `complaint` or `other` (fees stay drafts even when the fact sheet lists them); when the
   reply contains a currency sign, "Rs", "₹", "fee", "discount", "offer", "%"; when it contains a number or date that
   does not appear word-for-word in the fact sheet (timings, durations, branch addresses that ARE in the sheet are
   allowed); when `safe` is false; when JSON fails. Digits are normalised first (Devanagari and Gujarati digits to
   0–9) so the check works in every script.
4. `aiMode = mixed` and passed the guard → reply returned to the PC at once and stored as `by: ai`.
   Otherwise → `waOutbox` draft + chat `draftsWaiting++` + alert.
5. **After-hours** (outside the brand's working hours in the fact sheet settings, default 09:00–20:00 IST): the AI may
   also send a fixed, owner-approved "we'll call you tomorrow" line once per chat per night, even for unsafe intents;
   the real answer still waits as a draft.

### 8.4 Enquiries
- A new chat (first customer message, not backfill) becomes an `Enquiry` with new source `whatsapp_chat` (add to
  `EnquirySource`) when its label is `enquiry`, or its label is `new` and it matches any course keyword preset or
  arrived from a Click-to-WhatsApp ad (`adTitle`), so the existing monthly report and funnel count it. `student`
  chats and other `new` chats (vendors) do not.
- Dedupe: if the same brand has an enquiry with the same phone in the last 30 days, the chat links to it instead of
  creating a new one. `customerName` = WhatsApp name, `contact` = phone (or chat id when no phone), `message` = first
  matching message, `matchedKeywords` = hits.
  The keyword lists come from the server's `src/keywords.js` presets (copied into shared, builder's call how).

### 8.5 Alerts
- In the app: an Inbox badge with unread + drafts waiting.
- Email (existing nodemailer setup) to `alertEmails` when drafts are waiting: at most one email per sync, listing
  chat names and intents, not message text.

### 8.6 Retention and delete
- Inbox actions: delete message, delete chat, "delete chats older than X days"; each with "also delete on the PC".
- Daily cleanup inside `runScheduledSocialPosts` (once per day, first tick after 03:00 IST): delete Firestore
  messages older than `retentionDays` (default 90) and outbox items older than 30 days.
- Deletes never touch the WhatsApp app on the phone.

### 8.7 Staff actions (new actions on an authenticated endpoint, `requireAction`)
`approveDraft` (optionally edited text), `discardDraft`, `sendReply`, `sendNow`, `setChatAiMode`, `markDone`,
`blockContact`, `unblockContact`, `deleteMessages`, `updateWhatsappSettings`, `rotateBridgeToken`,
`rotateMcpToken`.
- New `BrandAction`s in `packages/shared/src/rbac.ts`: `wa_view`, `wa_reply` (reply, approve, discard, send now,
  per-chat AI switch, mark done) and `wa_manage` (settings, block, delete, tokens). Today `brand_manager` is
  "Propose Only" and `poster` is "Manual Queue"; neither has any inbox right.
- Role mapping (owner decision D7): admin and manager get `wa_view`, `wa_reply`, `wa_manage`; **brand_manager gets
  `wa_view` and `wa_reply`** for its brand; **poster gets none**. Firestore rules for `waChats`, `messages`,
  `waOutbox` follow the same mapping.

### 8.8 Web UI
- **Inbox page** (new tab next to Enquiries): chat list (unread, drafts, last message, AI badge), chat view
  (bubbles marked customer / staff / AI), draft cards (Approve, Edit, Discard), reply box, "Send now", per-chat AI
  switch, Block, Delete. Every control has a `helpId`.
- **WhatsApp settings** (in brand settings): connection status (from `bridgeState`, last sync time), check frequency
  (1–120 min, default 30), AI mode, fact sheet editor, working hours, daily cap, retention days, groups switch,
  saved-contacts switch, block list editor, alert emails, token buttons (bridge, Duet).

## 9. Claude Duet and Claude Code

### 9.1 Duet (cloud MCP, no tunnel)
- New function `whatsappMcp` on `fv-brand-studio`, built like the live `nerditMcp` (SDK 1.32.2, stateless
  streamable HTTP, `maxInstances: 1`). URL `https://asia-south1-fv-brand-studio.cloudfunctions.net/whatsappMcp/<token>`
  because custom connectors cannot send headers; the token is compared by hash with `mcpTokenHash`.
- It reads only the cloud inbox (so blocked chats can never reach Duet) and only for one brand.
- Tools:
  - `inbox_brief`: new chats, unanswered chats (customer last, older than 2 h), drafts waiting, today's AI replies.
  - `list_drafts`, `read_chat`, `search_chats`.
  - `follow_ups`: enquiries with no reply from the customer for 2+ days, with a suggested follow-up text.
  - `approve_draft`, `queue_reply`: put a reply in the outbox (same caps and code guard as staff replies). Duet asks
    the owner before sending messages; the tool descriptions say so too.
- Setup (OWNER): Claude app → Settings → Connectors → Add custom connector → paste the URL; then in Duet, check the
  connector shows under connected apps. Duet checks every few hours, so it is a brief-and-follow-up assistant, not the
  instant responder.
- The token in the URL shows up in Cloud Functions request logs, which only project owners can read. Accepted; the
  Rotate button replaces it if it leaks.
- Unverified: whether Duet uses custom connectors and whether it is offered in India. The owner checks in the app;
  if Duet cannot use it, the same connector still works in normal Claude chats.

### 9.2 Claude Code
- Local HTTP MCP (7.1 step 4) for deep history questions (all local chats, the enquiry CSV).
- Optionally also the cloud `whatsappMcp` for inbox actions.

## 10. Rollout (pilot first)
1. PC setup + personal filter + Claude Code connection (no cloud). A dry-run command prints how every chat would be
   labelled (`new` / `enquiry` / `student` / personal-blocked) with counts, so the owner can spot a family member who
   slips through or a business contact saved without a marker, and fix the block/allow lists before step 2.
2. Cloud bridge with AI mode `draft_only`: real chats flow, nothing sent by AI, staff reply from the Inbox.
   Owner checks for 2 days that no personal chat appears.
3. Owner fills the fact sheet and approves the after-hours line; switch to `mixed`. Owner tests from a second phone:
   greeting, course question, fee question (must become a draft), complaint, message while staff are chatting.
4. Duet connector.
Each step needs the owner's OK before the next. Deploys need the owner's approval.

## 11. Testing
- whatsapp-mcp: extend `test/smoke.js` with block filter, debounce, send guard (gap, cap, never-wrote-first,
  groups), bridge queue retry, sync handling (mocked bridge API).
- functions: unit tests for the AI code guard (fee/discount/number cases), rules for stale messages and staff quiet
  time, ingest/sync auth, outbox claim atomicity, retention cleanup; emulator tests for Firestore rules.
- web: Inbox and settings render, help ids present (build fails when missing).

## 12. Left to the builder
- Exact folder/module split inside functions (new `whatsapp*.ts` files) and web components.
- How the keyword presets are shared between the PC server and functions.
- Debounce, delay and backoff numbers within the ranges above.
- Email template wording.

## 13. Calls made by the designer (owner to check)
- First version is for the Future Vision brand and its one number; the fact sheet is per brand.
- One shared inbox for all three centres (one number, no per-centre split).
- Working hours default 09:00–20:00 IST for the after-hours rule; editable.
- AI goes quiet for 4 hours after a staff reply; stale limit 10 minutes; daily send cap 150; retention 90 days.
- Fees stay drafts even when they are in the fact sheet; only numbers found word-for-word in the sheet may go out.
- Enquiries: `new` chats that match a course keyword or came from an ad, plus every `enquiry`-labelled chat; never
  `student` chats; deduped by phone for 30 days.
- Personal filter markers match whole words or word starts, so "pal" never matches "Gopal".
- PC deletes and blocks apply at the next sync; first-run purge of blocked chats from SQLite.
- Local git only for the PC server; no GitHub remote.
- Duet token in the URL is logged by Cloud Functions; accepted with a Rotate button.

## 14. Risks
- Ban: accepted by the owner (D1). Mitigated by the send guard (7.4), daily cap and no outbound-first.
- PC off: messages wait; stale rule avoids late auto-answers; the Inbox shows "PC last seen".
- Chat text in Firestore and in NVIDIA prompts: accepted (D5); block list and retention limit it; no phone numbers or
  names go to the model.
