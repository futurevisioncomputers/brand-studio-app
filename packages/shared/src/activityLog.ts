/**
 * Activity log (owner ask, 2026-12-17): who did what, when, from where, and whether it worked, for every
 * important step in Brand Studio: sign-ins, posts, articles, publishing, WhatsApp logins, Canva and AI tool
 * calls, team and settings changes, keys, refused access and data leaving the app.
 *
 * Entries are written only by the server (Admin SDK) into `auditLogs`; nobody can edit or delete them from
 * the app. Never stored: passwords, tokens, keys, codes, QR codes, pairing codes or message text.
 * Kept for a year (Firestore removes older entries by itself once the TTL policy is on).
 *
 * This file is pure (no Firebase), so the rules for what goes into an entry can be tested.
 */

export type AuditCategory = 'auth' | 'content' | 'publish' | 'whatsapp' | 'tools' | 'team' | 'settings' | 'access' | 'data' | 'system';
export type AuditResult = 'ok' | 'failed' | 'denied';
export type AuditActorKind = 'user' | 'pc_bridge' | 'server' | 'mcp_token' | 'webhook' | 'anonymous';
export type AuditSource = 'api' | 'trigger' | 'pc' | 'web' | 'mcp' | 'webhook' | 'scheduler';

export type AuditDetailValue = string | number | boolean;

export interface AuditEntry {
  /** ISO time the step happened. */
  at: string;
  atMs: number;
  category: AuditCategory;
  /** Stable id, e.g. "post.posted", "auth.sign_in_failed". */
  event: string;
  /** Plain words for the admin page, e.g. "Post published". */
  label: string;
  result: AuditResult;
  actorKind: AuditActorKind;
  actorUid?: string;
  actorEmail?: string;
  /** Plain words for who did it when there is no user, e.g. "The PC", "Scheduler". */
  actorLabel?: string;
  brandId?: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, AuditDetailValue>;
  error?: string;
  ip?: string;
  userAgent?: string;
  /** Short hash of the browser or device, to spot a new device. */
  deviceId?: string;
  source: AuditSource;
}

/** What a change detector or catalog gives; the writer adds time, actor and request details. */
export interface AuditDraft {
  category: AuditCategory;
  event: string;
  label: string;
  result: AuditResult;
  brandId?: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  error?: string;
  /** Asks the writer to send a security alert mail for this entry. */
  alert?: boolean;
}

/** CERT-In (2022) asks for 180 days; India's DPDP Rules (2025) ask for a year. Kept 366 days. */
export const AUDIT_RETENTION_DAYS = 366;

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  auth: 'Sign-ins',
  content: 'Posts and articles',
  publish: 'Publishing',
  whatsapp: 'WhatsApp',
  tools: 'Canva and AI tools',
  team: 'Team',
  settings: 'Settings and keys',
  access: 'Refused access',
  data: 'Data leaving the app',
  system: 'System',
};

export const AUDIT_CATEGORIES = Object.keys(AUDIT_CATEGORY_LABELS) as AuditCategory[];

interface CatalogItem {
  event: string;
  category: AuditCategory;
  label: string;
}

/**
 * API actions that get an entry when someone calls them. Reads, polling and steps a database trigger already
 * records (saving a post or article from the PC, attaching a cover, job results) are left out on purpose.
 */
export const AUDITED_API_ACTIONS: Readonly<Record<string, CatalogItem>> = {
  // brandApi
  create: { event: 'brand.create', category: 'settings', label: 'Brand created' },
  'create-bridge-token': { event: 'key.pc_link_made', category: 'settings', label: 'PC link key made' },
  'sync-public-bio': { event: 'content.bio_page_updated', category: 'content', label: 'Public bio page updated' },
  'set-shopify-webhook': { event: 'settings.shopify_webhook', category: 'settings', label: 'Shopify webhook set' },
  'set-cms-config': { event: 'settings.website_publishing', category: 'settings', label: 'Website publishing settings changed' },
  'set-syndication-config': { event: 'settings.article_sharing', category: 'settings', label: 'Article sharing settings changed' },
  'oauth-start-syndication': { event: 'settings.article_account_connect', category: 'settings', label: 'Article site connection started' },
  'generate-daily-article': { event: 'content.daily_article_requested', category: 'content', label: 'Daily article requested' },
  'generate-daily-post': { event: 'content.daily_post_requested', category: 'content', label: 'Daily post requested' },
  'pc-queue-config': { event: 'settings.pc_jobs', category: 'settings', label: 'PC job settings changed' },
  'pc-job-create': { event: 'tool.job_requested', category: 'tools', label: 'PC job requested' },
  'bridge-offline-alert': { event: 'system.pc_offline_alert', category: 'system', label: 'PC offline alert sent' },
  'canva-waiting-alert': { event: 'system.canva_waiting_alert', category: 'system', label: 'Canva waiting alert sent' },
  'trigger-github-crosspost': { event: 'publish.github_crosspost', category: 'publish', label: 'GitHub cross-post started' },
  'syndicate-article': { event: 'publish.article_shared', category: 'publish', label: 'Article shared to other sites' },
  'email-article-report': { event: 'data.article_report_mailed', category: 'data', label: 'Article report emailed' },
  'approve-article': { event: 'content.article_approved', category: 'content', label: 'Article approved' },
  'publish-article': { event: 'publish.article_to_website', category: 'publish', label: 'Article sent to website' },
  'update-design-request': { event: 'content.design_request_changed', category: 'content', label: 'Design request changed' },
  'bridge-record-pack': { event: 'content.plugin_pack_recorded', category: 'content', label: 'Plugin pack recorded by the PC' },
  'bridge-daily-plan': { event: 'content.daily_plan_saved', category: 'content', label: 'Daily plan saved by the PC' },
  'bridge-writer-failed': { event: 'tool.ai_writer_failed', category: 'tools', label: 'AI writer failed' },
  'bridge-upload-visual': { event: 'tool.article_visual_uploaded', category: 'tools', label: 'Article picture uploaded by the PC' },
  // WhatsApp (brandApi)
  'set-whatsapp-config': { event: 'settings.whatsapp', category: 'settings', label: 'WhatsApp settings changed' },
  'wa-generate-scanner-report': { event: 'whatsapp.report_made', category: 'whatsapp', label: 'WhatsApp report made' },
  'wa-scanner-start': { event: 'whatsapp.login_started', category: 'whatsapp', label: 'WhatsApp QR login started' },
  'wa-scanner-logout': { event: 'whatsapp.logout_pressed', category: 'whatsapp', label: 'WhatsApp log out pressed' },
  'wa-delete-account': { event: 'whatsapp.account_deleted', category: 'whatsapp', label: 'WhatsApp account deleted' },
  'wa-get-mcp-token': { event: 'key.whatsapp_tool_key_viewed', category: 'settings', label: 'WhatsApp tool key viewed' },
  'wa-rotate-mcp-token': { event: 'key.whatsapp_tool_key_changed', category: 'settings', label: 'WhatsApp tool key changed' },
  'wa-send-reply': { event: 'whatsapp.reply_sent', category: 'whatsapp', label: 'WhatsApp reply sent' },
  'wa-approve-draft': { event: 'whatsapp.draft_approved', category: 'whatsapp', label: 'WhatsApp draft approved and sent' },
  'wa-discard-draft': { event: 'whatsapp.draft_discarded', category: 'whatsapp', label: 'WhatsApp draft discarded' },
  'wa-clear-data': { event: 'data.whatsapp_cleared', category: 'data', label: 'WhatsApp data cleared' },
  // socialApi
  'set-connection': { event: 'settings.social_connected', category: 'settings', label: 'Social account connected' },
  disconnect: { event: 'settings.social_disconnected', category: 'settings', label: 'Social account disconnected' },
  'publish-now': { event: 'publish.post_now', category: 'publish', label: 'Post publish pressed' },
  'approve-post': { event: 'content.post_approved', category: 'content', label: 'Post approved' },
  'mark-manual-posted': { event: 'publish.post_marked_posted', category: 'publish', label: 'Post marked as posted by hand' },
  'resolve-started-platform': { event: 'publish.stuck_post_resolved', category: 'publish', label: 'Stuck post resolved' },
  // teamApi
  'usage-check-now': { event: 'system.usage_checked', category: 'system', label: 'Server usage checked' },
  'usage-alert-settings': { event: 'settings.usage_alerts', category: 'settings', label: 'Usage alert mailboxes changed' },
  'bootstrap-first-admin': { event: 'team.first_admin', category: 'team', label: 'First admin set up' },
  'upsert-user': { event: 'team.member_saved', category: 'team', label: 'Team member added or changed' },
  'generate-invite-link': { event: 'team.invite_link', category: 'team', label: 'Invite link made' },
  'seed-starter-workspace': { event: 'settings.starter_workspace', category: 'settings', label: 'Starter workspace added' },
  'admin-mcp-token': { event: 'key.admin_mcp_viewed', category: 'settings', label: 'Admin MCP key viewed' },
  'admin-mcp-rotate-token': { event: 'key.admin_mcp_rotated', category: 'settings', label: 'Admin MCP key rotated' },
  // insightsApi
  'generate-monthly-report': { event: 'data.monthly_report', category: 'data', label: 'Monthly report made' },
  'set-report-email-config': { event: 'settings.report_mail', category: 'settings', label: 'Report mail settings changed' },
  'test-mail-config': { event: 'settings.test_mail', category: 'settings', label: 'Test mail sent' },
  'list-mail-data': { event: 'data.mail_list_viewed', category: 'data', label: 'Mail list opened' },
  'upsert-subscribers': { event: 'data.subscribers_saved', category: 'data', label: 'Subscribers added or changed' },
  'toggle-subscriber-status': { event: 'data.subscriber_status', category: 'data', label: 'Subscriber status changed' },
  'send-newsletter-campaign': { event: 'data.newsletter_sent', category: 'data', label: 'Newsletter sent' },
  'save-paid-analytics-config': { event: 'settings.ads_analytics', category: 'settings', label: 'Ads analytics settings changed' },
  // workspaceApi
  'save-google-workspace': { event: 'settings.google_connected', category: 'settings', label: 'Google Workspace connected' },
  'disconnect-google-workspace': { event: 'settings.google_disconnected', category: 'settings', label: 'Google Workspace disconnected' },
  'provision-google-sheet': { event: 'data.google_sheet_made', category: 'data', label: 'Google Sheet made' },
  'sync-sheets': { event: 'data.sheets_synced', category: 'data', label: 'Data copied to Google Sheets' },
  'backup-drive': { event: 'data.drive_backup', category: 'data', label: 'Backup copied to Google Drive' },
};

export function auditCatalogItem(action: string): CatalogItem | undefined {
  return Object.prototype.hasOwnProperty.call(AUDITED_API_ACTIONS, action) ? AUDITED_API_ACTIONS[action] : undefined;
}

// ---------- Keeping secrets and personal data out ----------

/** Request fields that may be copied into an entry. Anything else (text, captions, tokens, numbers) stays out. */
export const AUDIT_DETAIL_KEYS: readonly string[] = [
  'api',
  'action',
  'brandId',
  'postId',
  'articleId',
  'jobId',
  'requestId',
  'accountId',
  'threadId',
  'platform',
  'platforms',
  'target',
  'targets',
  'mode',
  'type',
  'jobType',
  'maker',
  'tool',
  'step',
  'provider',
  'generatedBy',
  'uid',
  'role',
  'globalRole',
  'status',
  'from',
  'to',
  'fields',
  'title',
  'format',
  'auto',
  'durationSec',
  'ms',
  'count',
  'method',
  'code',
  'device',
  'email',
  'member',
  'linkedNumber',
  'reason',
  'httpStatus',
  'suppressed',
  'newDevice',
];

const MAX_DETAIL_STRING = 120;
const MAX_ERROR = 200;

/** Replaces things that look like secrets with a short marker. */
export function redactSecrets(input: string): string {
  let s = input;
  // Web addresses keep their host and path; queries and fragments can carry tokens or codes.
  s = s.replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, '$1?…');
  s = s.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [hidden]');
  s = s.replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, '[hidden token]');
  s = s.replace(/\b(?:key|token|secret|password|passwd|pwd|code|otp|pin)\s*[:=]\s*\S{6,}/gi, (m) => `${m.split(/[:=]/)[0].trim()}=[hidden]`);
  s = s.replace(/\b[a-f0-9]{32,}\b/gi, '[hidden]');
  s = s.replace(/[A-Za-z0-9+_-]{40,}={0,2}/g, '[hidden]');
  s = s.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[hidden data]');
  // Already masked addresses ("s****y@x.in") are left alone.
  s = s.replace(/(?<![*A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => maskEmail(m));
  s = s.replace(/\+?\d[\d\s-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 && !/^\d{4}-\d{2}-\d{2}/.test(m) ? maskPhone(m) : m));
  return s;
}

/** "sanjay@gmail.com" -> "s****y@gmail.com". */
export function maskEmail(email: string): string {
  const e = String(email || '').trim();
  const at = e.lastIndexOf('@');
  if (at <= 0) return e ? '***' : '';
  const name = e.slice(0, at);
  const domain = e.slice(at + 1);
  const shown = name.length <= 2 ? `${name[0]}*` : `${name[0]}${'*'.repeat(Math.min(6, name.length - 2))}${name[name.length - 1]}`;
  return `${shown}@${domain}`;
}

/** Keeps the last two digits: "+91 98765 43210" -> "+91******10". */
export function maskPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return '***';
  const cc = String(phone).trim().startsWith('+') && digits.length > 10 ? `+${digits.slice(0, digits.length - 10)}` : '';
  return `${cc}******${digits.slice(-2)}`;
}

export function cleanAuditText(value: unknown, max = MAX_DETAIL_STRING): string {
  const s = redactSecrets(String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim());
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function cleanAuditError(err: unknown): string | undefined {
  if (err === undefined || err === null || err === '') return undefined;
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : (err as { message?: unknown })?.message ?? String(err);
  const s = cleanAuditText(msg, MAX_ERROR);
  return s || undefined;
}

/** Keeps allowed keys only, with short, cleaned values. Lists become comma-separated text. */
export function sanitizeAuditDetails(raw: unknown): Record<string, AuditDetailValue> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const out: Record<string, AuditDetailValue> = {};
  for (const key of AUDIT_DETAIL_KEYS) {
    const v = src[key];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'number') {
      if (Number.isFinite(v)) out[key] = Math.round(v * 100) / 100;
    } else if (Array.isArray(v)) {
      const joined = v
        .filter((x) => typeof x === 'string' || typeof x === 'number')
        .slice(0, 12)
        .join(', ');
      if (joined) out[key] = cleanAuditText(joined);
    } else if (typeof v === 'string') {
      const cleaned =
        key === 'email'
          ? maskEmail(v)
          : key === 'linkedNumber'
            ? maskPhone(v)
            : key === 'member'
              ? /^[^\s@]{1,64}@[^\s@]{1,100}$/.test(v.trim())
                ? v.trim().toLowerCase()
                : ''
              : cleanAuditText(v);
      if (cleaned) out[key] = cleaned;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

// ---------- Change detectors (database triggers) ----------

type Doc = Record<string, unknown> | undefined | null;

function str(v: unknown): string {
  return typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v);
}

/** Fields that change on their own (stats, timers, sync marks), never worth an entry. */
const NOISE_KEYS = new Set([
  'updatedAt',
  'insightsSyncedAt',
  'approvalReminderSentAt',
  'postingStartedAt',
  'results',
  'errorAlert',
  'syndicationMeta',
  'stats',
  'liveCheck',
  'liveCheckedAt',
  'lastSyncedAt',
  'statsSyncedAt',
  'checkStartedAt',
  'heartbeatAt',
  'lastSeenAt',
  'qrDataUrl',
  'pairingCode',
  'qrUpdatedAt',
]);

/** Names of the fields that differ, noise left out, sorted, at most 10. */
export function changedFields(before: Doc, after: Doc): string[] {
  const a = before ?? {};
  const b = after ?? {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out: string[] = [];
  for (const k of keys) {
    if (NOISE_KEYS.has(k)) continue;
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  }
  return out.sort().slice(0, 10);
}

/**
 * `byServer` is true when the change came from the server or the PC (service account). Those changes are
 * already logged by the API, so only creates, deletes and status changes are kept; plain edits are not.
 */
export interface ChangeContext {
  byServer: boolean;
}

const POST_STATUS_EVENTS: Record<string, { event: string; category: AuditCategory; label: string; result: AuditResult }> = {
  scheduled: { event: 'post.scheduled', category: 'content', label: 'Post scheduled', result: 'ok' },
  manual_queue: { event: 'post.manual_queue', category: 'content', label: 'Post waiting to be posted by hand', result: 'ok' },
  posted: { event: 'post.posted', category: 'publish', label: 'Post published', result: 'ok' },
  partial: { event: 'post.partial', category: 'publish', label: 'Post published on some platforms only', result: 'failed' },
  failed: { event: 'post.failed', category: 'publish', label: 'Post failed to publish', result: 'failed' },
  skipped: { event: 'post.skipped', category: 'content', label: 'Post skipped', result: 'ok' },
};

function platformFailures(after: Record<string, unknown>): string {
  const results = after.results && typeof after.results === 'object' ? (after.results as Record<string, { status?: string }>) : {};
  return Object.entries(results)
    .filter(([, r]) => r && r.status === 'failed')
    .map(([p]) => p)
    .join(', ');
}

export function detectPostChanges(id: string, before: Doc, after: Doc, ctx: ChangeContext): AuditDraft[] {
  const doc = (after ?? before ?? {}) as Record<string, unknown>;
  const base = { brandId: str(doc.brandId) || undefined, targetType: 'post', targetId: id };
  const title = str(doc.title).slice(0, 80);
  if (!before && after) {
    return [
      {
        ...base,
        category: 'content',
        event: 'post.created',
        label: 'Post created',
        result: 'ok',
        details: { title, status: after.status, format: after.format, platforms: after.platforms, generatedBy: after.generatedBy },
      },
    ];
  }
  if (before && !after) {
    return [{ ...base, category: 'content', event: 'post.deleted', label: 'Post deleted', result: 'ok', details: { title, status: before.status } }];
  }
  if (!before || !after) return [];
  const out: AuditDraft[] = [];
  const from = str(before.status);
  const to = str(after.status);
  if (from !== to && POST_STATUS_EVENTS[to]) {
    const e = POST_STATUS_EVENTS[to];
    const failedOn = to === 'partial' || to === 'failed' ? platformFailures(after) : '';
    out.push({
      ...base,
      ...e,
      details: { title, from, to, platforms: after.platforms, ...(failedOn ? { reason: `failed on ${failedOn}` } : {}) },
      ...(e.result === 'failed' ? { error: cleanAuditError(after.errorAlert) } : {}),
    });
  }
  if (!ctx.byServer && from === to) {
    const fields = changedFields(before, after);
    if (fields.length > 0) out.push({ ...base, category: 'content', event: 'post.edited', label: 'Post edited', result: 'ok', details: { title, fields } });
  }
  return out;
}

const ARTICLE_STATUS_EVENTS: Record<string, { event: string; category: AuditCategory; label: string }> = {
  approved: { event: 'article.approved', category: 'content', label: 'Article approved' },
  waiting_live: { event: 'article.sent_to_website', category: 'publish', label: 'Article sent to website, not live yet' },
  published_site: { event: 'article.live', category: 'publish', label: 'Article live on website' },
  syndicated: { event: 'article.shared', category: 'publish', label: 'Article shared to other sites' },
};

export function detectArticleChanges(id: string, before: Doc, after: Doc, ctx: ChangeContext): AuditDraft[] {
  const doc = (after ?? before ?? {}) as Record<string, unknown>;
  const base = { brandId: str(doc.brandId) || undefined, targetType: 'article', targetId: id };
  const title = str(doc.title).slice(0, 80);
  if (!before && after) {
    const out: AuditDraft[] = [
      {
        ...base,
        category: 'content',
        event: 'article.created',
        label: 'Article created',
        result: 'ok',
        details: { title, status: after.status, generatedBy: after.generatedBy },
      },
    ];
    if (str(after.coverImageUrl)) out.push(coverDraft(base, title, after));
    return out;
  }
  if (before && !after) {
    return [{ ...base, category: 'content', event: 'article.deleted', label: 'Article deleted', result: 'ok', details: { title, status: before.status } }];
  }
  if (!before || !after) return [];
  const out: AuditDraft[] = [];
  const from = str(before.status);
  const to = str(after.status);
  if (from !== to && ARTICLE_STATUS_EVENTS[to]) {
    out.push({ ...base, ...ARTICLE_STATUS_EVENTS[to], result: 'ok', details: { title, from, to } });
  }
  if (str(after.coverImageUrl) && str(after.coverImageUrl) !== str(before.coverImageUrl)) {
    out.push(coverDraft(base, title, after));
  }
  if (!ctx.byServer && from === to) {
    const fields = changedFields(before, after).filter((f) => f !== 'coverImageUrl' && f !== 'coverMaker');
    if (fields.length > 0) out.push({ ...base, category: 'content', event: 'article.edited', label: 'Article edited', result: 'ok', details: { title, fields } });
  }
  return out;
}

function coverDraft(base: { brandId?: string; targetType: string; targetId: string }, title: string, after: Record<string, unknown>): AuditDraft {
  const maker = str(after.coverMaker);
  return {
    ...base,
    category: 'tools',
    event: 'article.cover_added',
    label: maker === 'ai' ? 'Article cover made by AI' : maker === 'canva' ? 'Article cover made in Canva' : 'Article cover added',
    result: 'ok',
    details: { title, maker: maker || 'unknown' },
  };
}

export function detectUserChanges(uid: string, before: Doc, after: Doc): AuditDraft[] {
  const base = { targetType: 'user', targetId: uid };
  if (!before && after) {
    const admin = str(after.globalRole) === 'admin';
    return [
      {
        ...base,
        category: 'team',
        event: 'team.member_added',
        label: admin ? 'Team member added as admin' : 'Team member added',
        result: 'ok',
        details: { member: after.email, globalRole: after.globalRole || 'none', status: after.status },
        alert: admin,
      },
    ];
  }
  if (before && !after) {
    return [{ ...base, category: 'team', event: 'team.member_removed', label: 'Team member removed', result: 'ok', details: { member: before.email } }];
  }
  if (!before || !after) return [];
  const out: AuditDraft[] = [];
  const email = after.email;
  if (str(before.globalRole) !== str(after.globalRole)) {
    const nowAdmin = str(after.globalRole) === 'admin';
    out.push({
      ...base,
      category: 'team',
      event: nowAdmin ? 'team.made_admin' : 'team.role_changed',
      label: nowAdmin ? 'Team member made admin' : 'Team member role changed',
      result: 'ok',
      details: { member: email, from: str(before.globalRole) || 'none', to: str(after.globalRole) || 'none' },
      alert: nowAdmin,
    });
  }
  if (JSON.stringify(before.brandRoles ?? {}) !== JSON.stringify(after.brandRoles ?? {})) {
    const roles = after.brandRoles && typeof after.brandRoles === 'object' ? Object.entries(after.brandRoles as Record<string, unknown>) : [];
    out.push({
      ...base,
      category: 'team',
      event: 'team.brand_access_changed',
      label: 'Brand access changed',
      result: 'ok',
      details: { member: email, to: roles.map(([b, r]) => `${b}:${str(r)}`).join(', ') || 'none' },
    });
  }
  if (str(before.status) !== str(after.status)) {
    const to = str(after.status);
    out.push({
      ...base,
      category: 'team',
      event: to === 'disabled' ? 'team.member_disabled' : 'team.member_status',
      label: to === 'disabled' ? 'Team member blocked' : to === 'active' ? 'Team member active' : 'Team member status changed',
      result: 'ok',
      details: { member: email, from: str(before.status), to },
    });
  }
  return out;
}

export function detectBrandChanges(id: string, before: Doc, after: Doc, ctx: ChangeContext): AuditDraft[] {
  const base = { brandId: id, targetType: 'brand', targetId: id };
  if (!before && after) return [{ ...base, category: 'settings', event: 'brand.created', label: 'Brand added', result: 'ok', details: { title: str(after.name).slice(0, 80) } }];
  if (before && !after) return [{ ...base, category: 'settings', event: 'brand.deleted', label: 'Brand deleted', result: 'ok', details: { title: str(before.name).slice(0, 80) } }];
  if (!before || !after || ctx.byServer) return [];
  const fields = changedFields(before, after);
  if (fields.length === 0) return [];
  return [{ ...base, category: 'settings', event: 'brand.settings_changed', label: 'Brand settings changed', result: 'ok', details: { fields } }];
}

/** WhatsApp QR login states (scanner). QR and pairing codes are never copied. */
export function detectWaAccountChanges(brandId: string, accountId: string, before: Doc, after: Doc): AuditDraft[] {
  const base = { brandId, targetType: 'whatsapp_account', targetId: accountId };
  if (!before && after) return [{ ...base, category: 'whatsapp', event: 'whatsapp.account_added', label: 'WhatsApp account added', result: 'ok' }];
  if (before && !after) return [{ ...base, category: 'whatsapp', event: 'whatsapp.account_removed', label: 'WhatsApp account removed', result: 'ok' }];
  if (!before || !after) return [];
  const from = str(before.state);
  const to = str(after.state);
  if (from === to) return [];
  const number = str(after.linkedNumber || before.linkedNumber);
  const details = { from, to, ...(number ? { linkedNumber: number } : {}) };
  switch (to) {
    case 'waiting_for_qr':
      return from === 'waiting_for_qr' ? [] : [{ ...base, category: 'whatsapp', event: 'whatsapp.qr_shown', label: 'WhatsApp login QR shown', result: 'ok', details }];
    case 'open':
      return from === 'reconnecting'
        ? []
        : [{ ...base, category: 'whatsapp', event: 'whatsapp.linked', label: 'WhatsApp logged in (linked)', result: 'ok', details }];
    case 'logged_out':
      return [{ ...base, category: 'whatsapp', event: 'whatsapp.logged_out', label: 'WhatsApp logged out', result: 'ok', details }];
    case 'replaced':
      return [
        {
          ...base,
          category: 'whatsapp',
          event: 'whatsapp.replaced',
          label: 'WhatsApp was opened on another device',
          result: 'failed',
          details,
          alert: true,
        },
      ];
    case 'disconnected':
      return from === 'open'
        ? [{ ...base, category: 'whatsapp', event: 'whatsapp.disconnected', label: 'WhatsApp connection dropped', result: 'failed', details }]
        : [];
    default:
      return [];
  }
}

/** Plain name of the tool a PC job uses. */
export function pcJobToolName(type: string, maker?: string): string {
  if (type === 'design_request') return 'Canva';
  if (type === 'cover') return maker === 'ai' ? 'AI image maker' : 'Canva';
  if (type === 'article_visuals') return 'AI picture maker';
  if (type === 'write_article' || type === 'write_post') return 'AI writer';
  return 'PC tool';
}

function pcJobTool(type: string, maker?: string): string {
  if (type === 'design_request' || (type === 'cover' && maker !== 'ai')) return 'canva';
  if (type === 'cover' || type === 'article_visuals') return 'ai_image';
  return 'ai_writer';
}

export function detectPcJobChanges(id: string, before: Doc, after: Doc): AuditDraft[] {
  const doc = (after ?? before ?? {}) as Record<string, unknown>;
  const type = str(doc.type);
  const input = (doc.input && typeof doc.input === 'object' ? doc.input : {}) as Record<string, unknown>;
  const maker = str(input.maker) || undefined;
  const name = pcJobToolName(type, maker);
  const base = { brandId: str(doc.brandId) || undefined, targetType: 'pc_job', targetId: id };
  const details = {
    jobType: type,
    tool: pcJobTool(type, maker),
    maker,
    articleId: input.articleId,
    requestId: input.requestId,
    auto: doc.auto === true,
  };
  if (!before && after) {
    return [{ ...base, category: 'tools', event: 'tool.queued', label: `${name} job waiting for the PC`, result: 'ok', details }];
  }
  if (!before || !after) return [];
  const from = str(before.status);
  const to = str(after.status);
  if (from === to) return [];
  const started = Date.parse(str(after.claimedAt));
  const finished = Date.parse(str(after.finishedAt));
  const durationSec = Number.isFinite(started) && Number.isFinite(finished) ? Math.max(0, Math.round((finished - started) / 1000)) : undefined;
  if (to === 'running') return [{ ...base, category: 'tools', event: 'tool.called', label: `${name} called`, result: 'ok', details }];
  if (to === 'done') {
    const label = name === 'Canva' ? 'Canva design returned' : name === 'AI writer' ? 'AI writer finished' : `${name} finished`;
    return [{ ...base, category: 'tools', event: 'tool.returned', label, result: 'ok', details: { ...details, durationSec } }];
  }
  if (to === 'failed') {
    return [
      { ...base, category: 'tools', event: 'tool.failed', label: `${name} failed`, result: 'failed', details: { ...details, durationSec }, error: cleanAuditError(after.error) },
    ];
  }
  return [];
}

export function detectDesignRequestChanges(id: string, before: Doc, after: Doc): AuditDraft[] {
  const doc = (after ?? before ?? {}) as Record<string, unknown>;
  const base = { brandId: str(doc.brandId) || undefined, targetType: 'design_request', targetId: id };
  const details = { title: str(doc.topic).slice(0, 80), format: doc.format, type: doc.kind || 'social', generatedBy: doc.generatedBy };
  if (!before && after) return [{ ...base, category: 'content', event: 'design.requested', label: 'Design requested', result: 'ok', details }];
  if (before && !after) return [{ ...base, category: 'content', event: 'design.deleted', label: 'Design request deleted', result: 'ok', details }];
  if (!before || !after) return [];
  const from = str(before.status);
  const to = str(after.status);
  if (from === to) return [];
  if (to === 'waiting_for_canva') {
    return [{ ...base, category: 'tools', event: 'design.waiting_for_canva', label: 'Design waiting: Canva not connected on the PC', result: 'failed', details }];
  }
  if (to === 'failed') return [{ ...base, category: 'tools', event: 'design.failed', label: 'Design request failed', result: 'failed', details }];
  // With a PC job, the job's own entries say when Canva returned the design.
  if (to === 'completed' && !str(after.jobId)) return [{ ...base, category: 'content', event: 'design.completed', label: 'Design request finished', result: 'ok', details }];
  return [];
}

// ---------- PC tool activity (sent by the PC) ----------

export const BRIDGE_TOOLS = ['canva', 'gemini', 'claude', 'codex', 'ai_image', 'ai_writer', 'chrome'] as const;
export const BRIDGE_STEPS = ['call', 'return', 'fail'] as const;
export type BridgeTool = (typeof BRIDGE_TOOLS)[number];
export type BridgeStep = (typeof BRIDGE_STEPS)[number];

export interface BridgeActivityItem {
  tool: BridgeTool;
  step: BridgeStep;
  at?: string;
  jobId?: string;
  articleId?: string;
  purpose?: string;
  ms?: number;
  error?: string;
}

const TOOL_NAMES: Record<BridgeTool, string> = {
  canva: 'Canva',
  gemini: 'Gemini',
  claude: 'Claude',
  codex: 'Codex',
  ai_image: 'AI image maker',
  ai_writer: 'AI writer',
  chrome: 'Chrome',
};

const PURPOSES = ['cover', 'design', 'article', 'post', 'visuals', 'pack', 'other'] as const;

/** Checks what the PC sends: at most 20 items, known tools and steps only, short ids, cleaned errors. */
export function cleanBridgeActivity(raw: unknown): BridgeActivityItem[] {
  if (!Array.isArray(raw)) return [];
  const out: BridgeActivityItem[] = [];
  for (const r of raw.slice(0, 20)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const tool = str(o.tool) as BridgeTool;
    const step = str(o.step) as BridgeStep;
    if (!(BRIDGE_TOOLS as readonly string[]).includes(tool) || !(BRIDGE_STEPS as readonly string[]).includes(step)) continue;
    const idOk = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v) ? v : undefined);
    const at = typeof o.at === 'string' && Number.isFinite(Date.parse(o.at)) ? new Date(Date.parse(o.at)).toISOString() : undefined;
    const ms = typeof o.ms === 'number' && Number.isFinite(o.ms) && o.ms >= 0 ? Math.round(o.ms) : undefined;
    const purpose = (PURPOSES as readonly string[]).includes(str(o.purpose)) ? str(o.purpose) : undefined;
    out.push({
      tool,
      step,
      ...(at ? { at } : {}),
      ...(idOk(o.jobId) ? { jobId: idOk(o.jobId) } : {}),
      ...(idOk(o.articleId) ? { articleId: idOk(o.articleId) } : {}),
      ...(purpose ? { purpose } : {}),
      ...(ms !== undefined ? { ms } : {}),
      ...(step === 'fail' && o.error ? { error: cleanAuditError(o.error) } : {}),
    });
  }
  return out;
}

export function bridgeActivityDraft(item: BridgeActivityItem, brandId?: string): AuditDraft {
  const name = TOOL_NAMES[item.tool];
  const what = item.purpose === 'cover' ? ' for an article cover' : item.purpose === 'design' ? ' for a design' : item.purpose === 'article' ? ' for an article' : '';
  const label = item.step === 'call' ? `${name} called${what}` : item.step === 'return' ? `${name} returned${what}` : `${name} failed${what}`;
  return {
    category: 'tools',
    event: `tool.pc_${item.step}`,
    label,
    result: item.step === 'fail' ? 'failed' : 'ok',
    brandId,
    targetType: item.jobId ? 'pc_job' : item.articleId ? 'article' : undefined,
    targetId: item.jobId || item.articleId,
    details: { tool: item.tool, step: item.step, jobId: item.jobId, articleId: item.articleId, ms: item.ms, type: item.purpose },
    error: item.error,
  };
}

// ---------- Sign-ins ----------

/** Firebase sign-in error codes the browser may report; anything else is stored as "other". */
export const SIGN_IN_FAILURE_CODES = [
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/user-not-found',
  'auth/invalid-email',
  'auth/user-disabled',
  'auth/too-many-requests',
  'auth/network-request-failed',
  'auth/popup-blocked',
  'auth/account-exists-with-different-credential',
  'not-on-team',
] as const;

export function cleanSignInFailureCode(code: unknown): string {
  const c = str(code).trim();
  return (SIGN_IN_FAILURE_CODES as readonly string[]).includes(c) ? c : 'other';
}

export function cleanSignInMethod(method: unknown): 'password' | 'google' | 'other' {
  const m = str(method);
  return m === 'password' || m === 'google' ? m : 'other';
}

/** "Chrome on Windows", "Safari on iPhone"; a rough name for the admin page, never used to decide access. */
export function deviceLabel(userAgent: string | undefined): string {
  const ua = str(userAgent);
  if (!ua) return 'Unknown device';
  if (/brand-studio-cli-bridge|node-fetch|undici|node\b/i.test(ua)) return 'PC link (Node)';
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'unknown system';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser/.test(ua)
        ? 'Samsung Internet'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Chrome\/|CriOS\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Browser';
  return `${browser} on ${os}`;
}

// ---------- Warnings for suspicious patterns ----------

export const SECURITY_WINDOW_MS = 15 * 60_000;
export type SecurityCounterKind = 'sign_in_failed_email' | 'sign_in_failed_ip' | 'pc_key_rejected' | 'tool_key_rejected' | 'api_denied_ip';

export const SECURITY_THRESHOLDS: Record<SecurityCounterKind, number> = {
  sign_in_failed_email: 5,
  sign_in_failed_ip: 10,
  pc_key_rejected: 3,
  tool_key_rejected: 5,
  api_denied_ip: 20,
};

export interface WindowCounter {
  startMs: number;
  count: number;
}

/** Adds one to a 15-minute counter, starting a new window when the old one has passed. */
export function bumpWindowCounter(prev: WindowCounter | undefined, nowMs: number, windowMs = SECURITY_WINDOW_MS): WindowCounter {
  if (!prev || !Number.isFinite(prev.startMs) || nowMs - prev.startMs >= windowMs) return { startMs: nowMs, count: 1 };
  return { startMs: prev.startMs, count: prev.count + 1 };
}

/** True exactly when the counter reaches the threshold, so one burst gives one warning. */
export function counterJustCrossed(kind: SecurityCounterKind, counter: WindowCounter): boolean {
  return counter.count === SECURITY_THRESHOLDS[kind];
}

export const SECURITY_ALERT_TEXT: Record<SecurityCounterKind | 'new_device' | 'made_admin' | 'whatsapp_replaced', string> = {
  sign_in_failed_email: 'Five or more wrong sign-ins for one account in 15 minutes.',
  sign_in_failed_ip: 'Ten or more wrong sign-ins from one internet address in 15 minutes.',
  pc_key_rejected: 'The server turned away a wrong PC link key three times in 15 minutes.',
  tool_key_rejected: 'The server turned away a wrong WhatsApp tool key five times in 15 minutes.',
  api_denied_ip: 'Twenty or more refused requests from one internet address in 15 minutes.',
  new_device: 'A team member signed in from a device not seen before.',
  made_admin: 'Someone was given admin rights.',
  whatsapp_replaced: 'A WhatsApp account linked to Brand Studio was opened on another device.',
};

// ---------- Showing entries ----------

/** "17 Dec 2026, 12:19 AM" in India time. */
export function formatIst(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function auditActorText(e: Pick<AuditEntry, 'actorKind' | 'actorEmail' | 'actorLabel' | 'actorUid'>): string {
  if (e.actorEmail) return e.actorEmail;
  if (e.actorLabel) return e.actorLabel;
  switch (e.actorKind) {
    case 'pc_bridge':
      return 'The PC';
    case 'server':
      return 'Server';
    case 'mcp_token':
      return 'WhatsApp tool key';
    case 'webhook':
      return 'Outside service';
    case 'anonymous':
      return 'Not signed in';
    default:
      return e.actorUid ? `User ${e.actorUid.slice(0, 6)}` : 'Unknown';
  }
}

export interface AuditFilter {
  category?: AuditCategory | '';
  result?: AuditResult | '';
  brandId?: string;
  text?: string;
}

/** Search used on the admin page after loading a page of entries. */
export function auditEntryMatches(e: AuditEntry, f: AuditFilter): boolean {
  if (f.category && e.category !== f.category) return false;
  if (f.result && e.result !== f.result) return false;
  if (f.brandId && e.brandId !== f.brandId) return false;
  const q = str(f.text).trim().toLowerCase();
  if (!q) return true;
  const hay = [
    e.label,
    e.event,
    e.actorEmail,
    e.actorLabel,
    e.brandId,
    e.targetId,
    e.ip,
    e.error,
    ...Object.values(e.details ?? {}).map((v) => String(v)),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

/** Escapes one CSV cell and prevents spreadsheet formula execution on leading =, +, - or @. */
function csvSafeCell(value: unknown): string {
  const raw = value === undefined || value === null ? '' : String(value).replace(/[\r\n]+/g, ' ');
  const safe = /^[=+\-@\t]/.test(raw) ? `'${raw}` : raw;
  return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Formats activity log entries as a UTF-8 CSV file with India time and ISO time. */
export function auditEntriesToCsv(
  entries: ReadonlyArray<AuditEntry & { id?: string }>,
  resolveBrandName?: (brandId?: string) => string,
): string {
  const header = [
    'Time (IST)',
    'Time (ISO)',
    'Action',
    'Event',
    'Kind',
    'Result',
    'Who',
    'Brand',
    'Target',
    'Details',
    'Error',
    'IP',
    'Device ID',
    'Source',
  ];
  const lines = [header.join(',')];
  for (const e of entries) {
    const detailsText = Object.entries(e.details ?? {})
      .filter(([, v]) => v !== '' && v !== undefined && v !== null)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(' | ');
    const brandText = e.brandId ? (resolveBrandName ? resolveBrandName(e.brandId) : e.brandId) : '';
    const targetText = e.targetType && e.targetId ? `${e.targetType}:${e.targetId}` : e.targetId || '';
    lines.push(
      [
        formatIst(e.at),
        e.at,
        e.label,
        e.event,
        AUDIT_CATEGORY_LABELS[e.category] ?? e.category,
        e.result,
        auditActorText(e),
        brandText,
        targetText,
        detailsText,
        e.error ?? '',
        e.ip ?? '',
        e.deviceId ?? '',
        e.source,
      ]
        .map(csvSafeCell)
        .join(','),
    );
  }
  return lines.join('\n');
}

/** Builds a dated download filename for the activity log export (India date). */
export function auditLogFilename(format: 'csv' | 'json', now = new Date()): string {
  const istDate = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  return `brand-studio-activity-log-${istDate}.${format}`;
}
