# Free plan, usage alerts and security plan (owner ask, 2026-12-15)

Owner ask: keep the Brand Studio server inside Google's free limits, show a usage report and notifications in
admin settings, warn before any limit is passed (in the app and by mail, with what to do), and plan for security.
Alert mailboxes (owner, confirmed 2026-12-15): `report@futurevisioncomputers.com` for Future Vision and
`admin@nerdit.in` for NERDIT.

Nothing here is deployed. Deploy, IAM changes, billing settings and test mails wait for the owner's OK.

## 1. What "free" means for this project

Cloud Functions need the Blaze (pay as you go) plan, so Brand Studio is on Blaze. Blaze keeps the same no-cost
amounts as the free plan; only use above them is billed. So "stay free" = stay under these amounts.

| What | Free amount | Resets | Who shares it |
|---|---|---|---|
| Firestore reads | 50,000 | daily, midnight US Pacific (about 1:30 PM IST) | this project |
| Firestore writes | 20,000 | daily | this project |
| Firestore deletes | 20,000 | daily | this project |
| Firestore stored data | 1 GiB | – | this project |
| Cloud Run requests (functions + scanner) | 2 million | monthly | whole billing account |
| Cloud Run CPU | 180,000 vCPU-seconds (240,000 if instance-based) | monthly | whole billing account |
| Cloud Run memory | 360,000 GiB-seconds (450,000 if instance-based) | monthly | whole billing account |
| Hosting | 10 GB stored, 360 MB/day sent | daily | this project |
| Cloud Storage | 5 GB-months, 5,000 uploads, 50,000 downloads / month, **only in us-central1, us-west1, us-east1** | monthly | billing account |
| Cloud Scheduler | 3 jobs | monthly | billing account |
| Artifact Registry (function images) | 0.5 GB | monthly | billing account |
| Secret Manager | 6 secret versions, 10,000 reads | monthly | billing account |
| Cloud Monitoring reads | 1 million time series | monthly | billing account |
| Compute Engine | 1 e2-micro VM in us-west1, us-central1 or us-east1 | monthly | billing account |

Sources: firebase.google.com/pricing, cloud.google.com/run/pricing, cloud.google.com/scheduler/pricing and the
Google Cloud Free Tier page, all read 2026-12-15.

## 2. What in the code drives usage (read from the code, not from live numbers)

Live usage could not be read from outside the Google account. The new usage report reads it from Google itself.

1. **WhatsApp QR scanner (biggest likely cost).** Baileys keeps a WebSocket open all day, so the scanner has to run
   always-on. On Cloud Run that means min instances 1 with CPU always allocated: 1 vCPU for a 31-day month is
   about 2.68 million vCPU-seconds against 240,000 free, roughly US$40+ a month before memory. Its Cloud Run
   settings are not in the repo, so check them (step 4.1).
2. **Web app live lists.** `cloudStore.ts` keeps live listeners on all `socialPosts`, `designRequests`, `articles`,
   `brands` and `users` for global roles, with no date limit. Every open tab and every reload re-reads every
   document. With a few thousand posts, 20 page opens a day can pass 50,000 reads.
3. **WhatsApp history sync.** A full re-scan writes one document per message plus chat updates; a big history
   sync can pass 20,000 writes in one day.
4. **Scheduler.** One job (free), every 30 minutes 08:00–23:30 IST, 512 MiB. Reads brands 2–3 times per run
   (small). Fine as is; memory can drop to 256 MiB if runs are short.
5. **Storage bucket region.** If `fv-brand-studio.firebasestorage.app` is outside the three US regions, every
   stored byte is paid (small amounts). WhatsApp media is capped at 3 MB a file and compressed.
6. **Function images.** Each deploy leaves container images in Artifact Registry; past 0.5 GB they cost a little.
7. **No instance cap.** Functions had Google's default of up to 100 instances each, so a loop or flood could scale
   the bill. The patch caps them at 10.

## 3. What the patch adds

- `packages/shared/src/freeTier.ts`: the free amounts above, levels (fine < 60 %, watch 60–79 %, close 80–99 %
  or on track to pass at today's pace, past ≥ 100 %), what to do for each limit, alert de-duplication, and the
  owner's two default mailboxes matched to brands by name.
- `apps/functions/src/usageMonitor.ts`: reads usage from Cloud Monitoring (Firestore reads/writes/deletes, Cloud Run
  requests/CPU/memory for functions and the scanner, Hosting bytes sent, stored bytes) and the bucket's region.
- Scheduler: the existing job runs the check at most every 6 hours (no new `onSchedule`). A failure never stops
  the job.
- Alerts: when a limit reaches "close" or "past", one mail per limit per level per period, sent from the chosen
  brand's own mail setup (Reports & Alerts tab) to each alert mailbox; the alert also shows in the app.
- Admin settings: Settings, Team & Integrations, **Server usage**: bars per limit, pace, what to do, last alert,
  Check now, and the alert mailboxes (each with the brand whose mailbox sends it).
- An Admin-only banner on every page when a limit is close or passed (one read when the app opens).
- `firestore.rules`: `platformUsage/**` readable by Admins only, written only by the server (+ rules test).
- `setGlobalOptions({ maxInstances: 10 })`.

## 4. Steps to stay free (owner OK needed for each)

1. **Scanner:** check its Cloud Run service (`gcloud run services describe` or the console): min instances, CPU
   always allocated, CPU and memory. Cheapest options, best first:
   a. Run it on Google's free e2-micro VM in us-central1 (1 GB RAM; the image already caps Node at 768 MB, lower
      to 600 MB) with Docker. Free while it is the only e2-micro on the billing account.
   b. Run it on the office PC (only online about 10:30 AM–8 PM, so messages outside those hours arrive on the
      next connect through history sync).
   c. Keep Cloud Run but 1 vCPU and 512 MiB; still billed.
2. **Web reads:** limit the live lists to the last 60 days and the active brand (separate change, after this one).
3. **Grant Monitoring Viewer** (`roles/monitoring.viewer`) to the functions' service account, so the report works.
4. **Set a budget alert** in Cloud Billing (for example ₹100 a month, at 50 %, 90 %, 100 %) to the two alert
   mailboxes. Google's budgets warn but do not stop spending.
5. **Artifact Registry cleanup:** `firebase functions:artifacts:setpolicy` (keeps only recent images).
6. **Bucket region:** read it on the new Server usage page. If it's not a US region, decide whether to keep it
   (small paid amounts) or move new media to a US bucket.
7. **Mail setup:** both Future Vision and NERDIT need their domain mail filled in Reports & Alerts, or the alert
   mail can't go out (the in-app alert still shows).

## 5. Security plan (by priority)

High
- **S1 WhatsApp Cloud API webhook fails open.** `verifyMetaWebhookSignature` returns true when no Meta app secret is
  saved, so anyone could post fake messages and enquiries. Save the app secret for every brand using the Meta
  API, then change the check to reject when no secret is set.
- **S2 PC bridge (127.0.0.1:4319) has no key.** It allows requests with no Origin header, so any program on the
  PC can drive it. Add a shared key header (stored in the PC's env and in Admin settings) and reject requests
  without it.
- **S3 MCP tokens in the address.** `/api/mcp/<token>` and `?token=` put brand tokens into request logs and browser
  history. Accept the Bearer header only, rotate current tokens, store only a hash.
- **S4 WhatsApp media links are public to anyone with the link.** Scanner media uses Firebase download tokens.
  Serve media through a signed short-lived link or through a function that checks the user's brand role.
- **S5 Instance cap** (done in this patch) to limit flood and cost abuse.

Medium
- **S6 CORS:** `cors: true` / `*` on signed-in APIs; limit to `fv-brand-studio.web.app`,
  `fv-brand-studio.firebaseapp.com` and localhost for development.
- **S7 Secrets:** platform tokens live in Firestore docs that clients can't read (tested). Keep Google IAM small:
  only the owner as Owner, 2-step verification on every Google account with project access, no downloaded
  service-account keys (CI already uses keyless Workload Identity).
- **S8 Scanner secret:** move `WA_SCANNER_SECRET` from a plain env var to Secret Manager (free for up to 6
  versions); hide `activeSessions` from the public `/health`.
- **S9 App Check:** turn on Firebase App Check (reCAPTCHA) for Firestore, Storage and functions to block scripted
  abuse of the public endpoints; it also protects the free limits.
- **S10 API key restriction:** limit the web Firebase API key to the app's domains in Google Cloud credentials.

Ongoing
- `npm audit` in CI, monthly dependency updates (Baileys is unofficial; keep it read-only as now).
- The personal-WhatsApp privacy patch (separate, waiting for OK) closes the staff-visibility gaps found earlier.
- Public GitHub repo: a scan of the history for common key patterns found none (2026-12-15).

## 6. Deploy (only after the owner's OK)

1. Grant Monitoring Viewer (step 4.3).
2. Deploy functions, Firestore rules and hosting (CI "DEPLOY" run or `firebase deploy --only functions,firestore,hosting`).
3. Open Settings, Team & Integrations, Server usage; press Save mailboxes, then Check now.
4. Optional test: the owner sends one test alert to both mailboxes.
