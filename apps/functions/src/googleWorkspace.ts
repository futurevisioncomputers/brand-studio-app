import {
  evaluateBrandArticleFacts,
  evaluateSocialPostRules,
  injectRelatedCoursesMarkdown,
  isVideoMediaUrl,
  istDayAndTime,
  pickRelatedCoursesForArticle,
  sanitizeBannedText,
  shouldRouteToManualQueue,
  toIstIsoString,
  toSlug,
  type BrandArticle,
  type BrandProfile,
  type DesignRequest,
  type ReportSnapshot,
  type SocialFormat,
  type SocialPlatform,
  type SocialPost,
} from '@brand-studio/shared';
import type { FetchLike } from './livePublisher';
import { generateStructuredJsonWithCloudFallback } from './llmProviders';

export const BRAND_STUDIO_BOT_EMAIL = '205262658166-compute@developer.gserviceaccount.com';

export interface GoogleWorkspaceSecret {
  authMode?: 'oauth' | 'service_account';
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  expiresAt?: string;
  geminiApiKey?: string;
  updatedAt: string;
}

export interface DriveFileInfo {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
}

export interface SheetBriefRow {
  rowNumber: number;
  scheduledAtRaw: string;
  format: SocialFormat;
  topic: string;
  keyword: string;
  audioCue: string;
  mediaUrl: string;
}

export interface WorkspaceDeps {
  fetch?: FetchLike;
  nowIso?: string;
  allowServiceAccountFallback?: boolean;
  onSecretRefresh?: (patch: Partial<GoogleWorkspaceSecret>) => Promise<void>;
}

const SHEET_TABS = ['Reports', 'Posts & Reels', 'Articles', 'Content Briefs'] as const;
const BRIEF_HEADER_ROW = [
  'Date (YYYY-MM-DD HH:mm IST)',
  'Format (feed|carousel|reel|story)',
  'Topic / Product',
  'Target SEO Keyword',
  'Instagram Audio Cue',
  'Media / Drive URL',
  'Status (Ready|Generated)',
];

function maskSecrets(text: string, secret?: Partial<GoogleWorkspaceSecret>): string {
  let out = String(text || '');
  if (!secret) return out;
  for (const val of [secret.accessToken, secret.refreshToken, secret.clientSecret, secret.geminiApiKey]) {
    if (val) out = out.split(val).join('***');
  }
  return out;
}

async function readJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const raw = await res.text();
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return { message: raw.slice(0, 280) };
  }
}

/** Extracts a Google Spreadsheet ID from either a full Google Sheets URL or a bare ID. */
export function extractSpreadsheetId(raw: string): string {
  const clean = String(raw || '').trim();
  const match = clean.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : clean;
}

/** Extracts a Google Drive folder ID from either a full Drive URL or a bare ID. */
export function extractDriveFolderId(raw: string): string {
  const clean = String(raw || '').trim();
  const match = clean.match(/\/folders\/([a-zA-Z0-9_-]+)/) || clean.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return match ? match[1] : clean;
}

/**
 * Resolves a Google Workspace access token:
 * 1) Refreshes per-brand OAuth token when `refreshToken` + client credentials exist
 * 2) Falls back to Cloud Functions Service Account (`iamcredentials:generateAccessToken`)
 *    when `authMode === 'service_account'` or running on Cloud Run / Functions so users can
 *    simply share their Google Sheet with `BRAND_STUDIO_BOT_EMAIL` without copying OAuth tokens.
 */
export async function resolveGoogleWorkspaceAccessToken(
  secret: GoogleWorkspaceSecret | null | undefined,
  deps: WorkspaceDeps = {},
): Promise<string> {
  const f = deps.fetch ?? fetch;
  let token = String(secret?.accessToken || '').trim();

  if (secret?.refreshToken && secret?.clientId && secret?.clientSecret) {
    const expiryMs = secret.expiresAt ? Date.parse(secret.expiresAt) : NaN;
    const needsRefresh = !token || !Number.isFinite(expiryMs) || expiryMs - Date.now() < 5 * 60_000;
    if (needsRefresh) {
      const res = await f('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: secret.clientId,
          client_secret: secret.clientSecret,
          refresh_token: secret.refreshToken,
          grant_type: 'refresh_token',
        }).toString(),
      });
      const body = await readJsonSafe(res);
      if (!res.ok || !body.access_token) {
        const msg =
          (body.error as { message?: string } | undefined)?.message ||
          body.error_description ||
          body.message ||
          res.statusText;
        throw new Error(`Google OAuth ${res.status}: ${maskSecrets(String(msg || 'token refresh failed'), secret)}`);
      }
      token = String(body.access_token);
      const ttl = typeof body.expires_in === 'number' ? body.expires_in : 3500;
      await deps.onSecretRefresh?.({
        accessToken: token,
        expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
        updatedAt: deps.nowIso ?? new Date().toISOString(),
      });
    }
  }

  if (token) return token;

  const allowSa =
    secret?.authMode === 'service_account' ||
    deps.allowServiceAccountFallback ||
    Boolean(process.env.K_SERVICE || process.env.FUNCTION_TARGET);
  if (allowSa) {
    const metaRes = await f(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      { headers: { 'Metadata-Flavor': 'Google' } },
    ).catch(() => null);
    const metaBody = metaRes && metaRes.ok ? await readJsonSafe(metaRes) : {};
    const cloudToken = String(metaBody.access_token || '').trim();
    if (cloudToken) {
      const emailRes = await f(
        'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email',
        { headers: { 'Metadata-Flavor': 'Google' } },
      ).catch(() => null);
      const saEmail =
        emailRes && emailRes.ok ? (await emailRes.text()).trim() || BRAND_STUDIO_BOT_EMAIL : BRAND_STUDIO_BOT_EMAIL;

      const iamRes = await f(
        `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(saEmail)}:generateAccessToken`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloudToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            scope: [
              'https://www.googleapis.com/auth/spreadsheets',
              'https://www.googleapis.com/auth/drive',
            ],
          }),
        },
      );
      const iamBody = await readJsonSafe(iamRes);
      if (iamRes.ok && iamBody.accessToken) {
        return String(iamBody.accessToken);
      }
    }
  }

  throw new Error('Google Workspace access token or Service Account / OAuth credentials are missing.');
}

/** Creates a formatted Google Spreadsheet with Brand Studio tabs and shares Editor access with requested emails. */
export async function createProvisionedBrandSpreadsheet(
  brand: BrandProfile,
  accessToken: string,
  shareEmails: readonly string[] = [],
  f: FetchLike = fetch,
  secret?: GoogleWorkspaceSecret,
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; sharedWith: string[] }> {
  const createRes = await f('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: `Brand Studio — ${brand.name}`,
        timeZone: 'Asia/Kolkata',
      },
      sheets: SHEET_TABS.map((title) => ({ properties: { title } })),
    }),
  });
  const created = await readJsonSafe(createRes);
  if (!createRes.ok || !created.spreadsheetId) {
    const errMsg = (created.error as { message?: string } | undefined)?.message || createRes.statusText;
    throw new Error(`Could not create Google Sheet (${createRes.status}): ${maskSecrets(String(errMsg), secret)}`);
  }

  const spreadsheetId = String(created.spreadsheetId);
  const spreadsheetUrl = String(created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`);
  await writeSheetValues(accessToken, spreadsheetId, 'Content Briefs', [BRIEF_HEADER_ROW], f, secret);

  const sharedWith: string[] = [];
  const uniqueEmails = [...new Set(shareEmails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  for (const emailAddress of uniqueEmails) {
    const permRes = await f(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(spreadsheetId)}/permissions?sendNotificationEmail=false`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ role: 'writer', type: 'user', emailAddress }),
      },
    ).catch(() => null);
    if (permRes && permRes.ok) {
      sharedWith.push(emailAddress);
    }
  }

  return { spreadsheetId, spreadsheetUrl, sharedWith };
}

/** Finds or creates a named subfolder inside a Google Drive parent folder. */
export async function ensureDriveSubfolder(
  accessToken: string,
  parentFolderId: string,
  folderName: string,
  f: FetchLike = fetch,
  secret?: GoogleWorkspaceSecret,
): Promise<string> {
  const safeName = folderName.replace(/'/g, "\\'");
  const safeParent = parentFolderId.replace(/'/g, "\\'");
  const query = `'${safeParent}' in parents and name = '${safeName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchRes = await f(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const searchBody = await readJsonSafe(searchRes);
  if (!searchRes.ok) {
    const errMsg = (searchBody.error as { message?: string } | undefined)?.message || searchRes.statusText;
    throw new Error(`Google Drive folder lookup failed (${searchRes.status}): ${maskSecrets(String(errMsg), secret)}`);
  }
  const existing = Array.isArray(searchBody.files) ? (searchBody.files[0] as { id?: string } | undefined) : undefined;
  if (existing?.id) return existing.id;

  const createRes = await f(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId],
      }),
    },
  );
  const createBody = await readJsonSafe(createRes);
  if (!createRes.ok || !createBody.id) {
    const errMsg = (createBody.error as { message?: string } | undefined)?.message || createRes.statusText;
    throw new Error(`Google Drive folder create failed (${createRes.status}): ${maskSecrets(String(errMsg), secret)}`);
  }
  return String(createBody.id);
}

function guessMimeFromUrlOrName(name: string, fallbackType?: string | null): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (fallbackType && (fallbackType.startsWith('image/') || fallbackType.startsWith('video/'))) {
    return fallbackType;
  }
  return 'application/octet-stream';
}

/**
 * Streams media bytes from Firebase Storage / HTTPS URL into Google Drive using `uploadType=resumable`
 * in 5 MB chunks so large 30-100 MB Reels upload without exceeding memory or Google's 5 MB multipart cap.
 */
export async function uploadUrlToGoogleDrive(
  accessToken: string,
  targetFolderId: string,
  filename: string,
  sourceUrl: string,
  f: FetchLike = fetch,
  secret?: GoogleWorkspaceSecret,
): Promise<DriveFileInfo> {
  const mediaRes = await f(sourceUrl);
  if (!mediaRes.ok) {
    throw new Error(`Could not fetch media asset for Drive backup (${mediaRes.status}).`);
  }
  const mimeType = guessMimeFromUrlOrName(filename, mediaRes.headers.get('content-type'));
  const declaredLen = Number(mediaRes.headers.get('content-length') || 0);

  const initRes = await f(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,webViewLink&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        ...(declaredLen > 0 ? { 'X-Upload-Content-Length': String(declaredLen) } : {}),
      },
      body: JSON.stringify({ name: filename, parents: [targetFolderId] }),
    },
  );
  if (!initRes.ok) {
    const errBody = await readJsonSafe(initRes);
    const errMsg = (errBody.error as { message?: string } | undefined)?.message || initRes.statusText;
    throw new Error(`Google Drive resumable init failed (${initRes.status}): ${maskSecrets(String(errMsg), secret)}`);
  }
  const sessionUri =
    initRes.headers.get('location') ||
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable';

  const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MiB (exact multiple of 256 KiB required by Drive resumable API)
  let uploadBody: Record<string, unknown> = {};
  let offset = 0;

  async function sendChunk(chunkBuf: Uint8Array, start: number, totalOrStar: string): Promise<Response> {
    const end = start + chunkBuf.byteLength - 1;
    const putRes = await f(sessionUri, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': mimeType,
        'Content-Length': String(chunkBuf.byteLength),
        'Content-Range': `bytes ${start}-${end}/${totalOrStar}`,
      },
      body: chunkBuf as unknown as BodyInit,
    });
    return putRes;
  }

  if (mediaRes.body && typeof mediaRes.body.getReader === 'function') {
    const reader = mediaRes.body.getReader();
    let pending = Buffer.alloc(0);
    let doneReading = false;
    while (!doneReading) {
      const { value, done } = await reader.read();
      if (value) {
        pending = Buffer.concat([pending, Buffer.from(value)]);
      }
      if (done) doneReading = true;
      while (pending.length >= CHUNK_SIZE || (doneReading && pending.length > 0)) {
        const take = doneReading && pending.length <= CHUNK_SIZE ? pending.length : CHUNK_SIZE;
        const slice = pending.subarray(0, take);
        pending = pending.subarray(take);
        const isLast = doneReading && pending.length === 0;
        const totalStr = isLast ? String(offset + slice.length) : declaredLen > 0 ? String(declaredLen) : '*';
        const chunkRes = await sendChunk(slice, offset, totalStr);
        offset += slice.length;
        if (chunkRes.status === 308) continue;
        const chunkJson = await readJsonSafe(chunkRes);
        if (!chunkRes.ok) {
          const errMsg = (chunkJson.error as { message?: string } | undefined)?.message || chunkRes.statusText;
          throw new Error(`Google Drive upload failed (${chunkRes.status}): ${maskSecrets(String(errMsg), secret)}`);
        }
        uploadBody = chunkJson;
      }
    }
  } else {
    const bytes = new Uint8Array(await mediaRes.arrayBuffer());
    const chunkRes = await sendChunk(bytes, 0, String(bytes.byteLength));
    uploadBody = await readJsonSafe(chunkRes);
    if (!chunkRes.ok) {
      const errMsg = (uploadBody.error as { message?: string } | undefined)?.message || chunkRes.statusText;
      throw new Error(`Google Drive upload failed (${chunkRes.status}): ${maskSecrets(String(errMsg), secret)}`);
    }
  }

  if (!uploadBody.id) {
    throw new Error('Google Drive resumable upload completed without a file ID.');
  }

  return {
    id: String(uploadBody.id),
    name: String(uploadBody.name || filename),
    mimeType: String(uploadBody.mimeType || mimeType),
    webViewLink: String(uploadBody.webViewLink || `https://drive.google.com/file/d/${uploadBody.id}/view`),
  };
}

/** Lists image and video clips directly inside a Google Drive folder. */
export async function listDriveMediaFiles(
  accessToken: string,
  folderId: string,
  f: FetchLike = fetch,
  secret?: GoogleWorkspaceSecret,
): Promise<DriveFileInfo[]> {
  const safeParent = folderId.replace(/'/g, "\\'");
  const q = `'${safeParent}' in parents and (mimeType contains 'image/' or mimeType contains 'video/') and trashed = false`;
  const res = await f(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&orderBy=createdTime%20desc&pageSize=25&fields=files(id,name,mimeType,webViewLink)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const body = await readJsonSafe(res);
  if (!res.ok) {
    const errMsg = (body.error as { message?: string } | undefined)?.message || res.statusText;
    throw new Error(`Google Drive list failed (${res.status}): ${maskSecrets(String(errMsg), secret)}`);
  }
  const files = Array.isArray(body.files) ? (body.files as Record<string, unknown>[]) : [];
  return files
    .filter((item) => Boolean(item?.id))
    .map((item) => ({
      id: String(item.id),
      name: String(item.name || 'drive-asset'),
      mimeType: String(item.mimeType || 'image/jpeg'),
      webViewLink: String(item.webViewLink || `https://drive.google.com/file/d/${item.id}/view`),
    }));
}

/** Backs up post images, clips, and Reels into `Images` and `Clips & Reels` Google Drive subfolders. */
export async function backupPostsMediaToDrive(
  brand: BrandProfile,
  posts: readonly SocialPost[],
  folderId: string,
  secret: GoogleWorkspaceSecret,
  deps: WorkspaceDeps = {},
): Promise<{
  uploadedCount: number;
  skippedCount: number;
  patches: { postId: string; driveFileId: string; driveWebViewLink: string }[];
  errors: { postId: string; error: string }[];
}> {
  const f = deps.fetch ?? fetch;
  const accessToken = await resolveGoogleWorkspaceAccessToken(secret, deps);

  const candidates = posts.filter((p) => p.mediaUrls.length > 0 && !p.driveFileId);
  if (candidates.length === 0) {
    return { uploadedCount: 0, skippedCount: posts.length, patches: [], errors: [] };
  }

  let imagesFolderId: string | null = null;
  let reelsFolderId: string | null = null;
  const patches: { postId: string; driveFileId: string; driveWebViewLink: string }[] = [];
  const errors: { postId: string; error: string }[] = [];

  for (const post of candidates.slice(0, 15)) {
    try {
      const primaryUrl = post.mediaUrls[0];
      const isClipOrReel =
        post.format === 'reel' ||
        post.format === 'story' ||
        isVideoMediaUrl(primaryUrl, post.format, post.mediaMeta?.kind);
      const targetSubId = isClipOrReel
        ? (reelsFolderId ??= await ensureDriveSubfolder(accessToken, folderId, 'Clips & Reels', f, secret))
        : (imagesFolderId ??= await ensureDriveSubfolder(accessToken, folderId, 'Images', f, secret));

      const slug = toSlug(post.title) || post.id;
      const ext = isClipOrReel ? 'mp4' : /\.png(\?|$)/i.test(primaryUrl) ? 'png' : 'jpg';
      const filename = `${brand.slug}-${slug}-${post.format}.${ext}`;

      const uploaded = await uploadUrlToGoogleDrive(accessToken, targetSubId, filename, primaryUrl, f, secret);
      patches.push({
        postId: post.id,
        driveFileId: uploaded.id,
        driveWebViewLink: uploaded.webViewLink,
      });
    } catch (err) {
      errors.push({
        postId: post.id,
        error: err instanceof Error ? err.message : 'Drive upload failed',
      });
    }
  }

  return {
    uploadedCount: patches.length,
    skippedCount: posts.length - candidates.length,
    patches,
    errors,
  };
}

/** Ensures `Reports`, `Posts & Reels`, `Articles`, and `Content Briefs` sheets exist in the connected spreadsheet. */
export async function ensureSpreadsheetTabs(
  accessToken: string,
  spreadsheetId: string,
  f: FetchLike = fetch,
  secret?: GoogleWorkspaceSecret,
): Promise<string[]> {
  const metaRes = await f(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  const metaBody = await readJsonSafe(metaRes);
  if (!metaRes.ok) {
    const errMsg = (metaBody.error as { message?: string } | undefined)?.message || metaRes.statusText;
    throw new Error(`Google Sheets read failed (${metaRes.status}): ${maskSecrets(String(errMsg), secret)}`);
  }

  const existing = new Set<string>(
    Array.isArray(metaBody.sheets)
      ? (metaBody.sheets as { properties?: { title?: string } }[])
          .map((s) => s.properties?.title || '')
          .filter(Boolean)
      : [],
  );

  const missing = SHEET_TABS.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    const batchRes = await f(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: missing.map((title) => ({ addSheet: { properties: { title } } })),
        }),
      },
    );
    if (!batchRes.ok) {
      const batchErr = await readJsonSafe(batchRes);
      const errMsg = (batchErr.error as { message?: string } | undefined)?.message || batchRes.statusText;
      throw new Error(`Google Sheets create tabs failed (${batchRes.status}): ${maskSecrets(String(errMsg), secret)}`);
    }
    if (missing.includes('Content Briefs')) {
      await writeSheetValues(accessToken, spreadsheetId, 'Content Briefs', [BRIEF_HEADER_ROW], f, secret);
    }
  }
  return Array.from(new Set([...existing, ...missing]));
}

/** Clears and rewrites an entire tab in Google Sheets with normalized header + data rows. */
export async function writeSheetValues(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  rows: (string | number)[][],
  f: FetchLike = fetch,
  secret?: GoogleWorkspaceSecret,
): Promise<void> {
  const encSheet = encodeURIComponent(spreadsheetId);
  const encRange = encodeURIComponent(`'${tabName}'!A1:Z2000`);
  await f(`https://sheets.googleapis.com/v4/spreadsheets/${encSheet}/values/${encRange}:clear`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  const putRange = encodeURIComponent(`'${tabName}'!A1`);
  const res = await f(
    `https://sheets.googleapis.com/v4/spreadsheets/${encSheet}/values/${putRange}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ majorDimension: 'ROWS', values: rows }),
    },
  );
  if (!res.ok) {
    const body = await readJsonSafe(res);
    const errMsg = (body.error as { message?: string } | undefined)?.message || res.statusText;
    throw new Error(`Google Sheets update "${tabName}" failed (${res.status}): ${maskSecrets(String(errMsg), secret)}`);
  }
}

/** Formats ReportSnapshot records into clean Google Sheets rows. */
export function buildReportsSheetRows(brand: BrandProfile, snapshots: readonly ReportSnapshot[]): (string | number)[][] {
  const header = [
    'Month',
    'Brand',
    'Posts',
    'Reels',
    'Articles',
    'Backlinks',
    'Tracked Clicks',
    'Total Enquiries',
    'Converted Leads',
    'Total Reach',
    'Total Engagement',
    'Video Views',
    'Best Format',
    'Best Time (IST)',
    'AI Recommendation',
    'Generated At',
  ];
  const sorted = [...snapshots].sort((a, b) => b.month.localeCompare(a.month));
  return [
    header,
    ...sorted.map((s) => [
      s.month,
      brand.name,
      s.totalPosts,
      s.totalReels,
      s.totalArticles,
      s.totalBacklinks,
      s.totalTrackedClicks,
      s.totalEnquiries,
      s.convertedEnquiries,
      s.totalReach,
      s.totalEngagement,
      s.totalViews,
      s.bestFormat || '',
      s.bestTimeSlot || '',
      s.recommendationNote,
      s.generatedAt,
    ]),
  ];
}

/** Formats SocialPost items (captions, Drive backup links, live URLs & metrics) into Google Sheets rows. */
export function buildPostsSheetRows(brand: BrandProfile, posts: readonly SocialPost[]): (string | number)[][] {
  const header = [
    'Post ID',
    'Brand',
    'Title',
    'Format',
    'Status',
    'Scheduled At',
    'Platforms',
    'Instagram Caption',
    'Facebook Text',
    'LinkedIn Text',
    'Audio Cue',
    'Tracked Link',
    'Media URLs',
    'Google Drive Link',
    'Live URLs',
    'Reach',
    'Likes',
    'Comments',
    'Shares',
    'Saves',
    'Updated At',
  ];
  const sorted = [...posts].sort((a, b) => (b.scheduledAt || b.createdAt).localeCompare(a.scheduledAt || a.createdAt));
  return [
    header,
    ...sorted.map((p) => {
      const resultEntries = Object.values(p.results || {});
      const reach = resultEntries.reduce((sum, r) => sum + (r?.insights?.reach ?? 0), 0);
      const likes = resultEntries.reduce((sum, r) => sum + (r?.insights?.likes ?? 0), 0);
      const comments = resultEntries.reduce((sum, r) => sum + (r?.insights?.comments ?? 0), 0);
      const shares = resultEntries.reduce((sum, r) => sum + (r?.insights?.shares ?? 0), 0);
      const saves = resultEntries.reduce((sum, r) => sum + (r?.insights?.saves ?? 0), 0);
      const liveUrls = resultEntries.map((r) => r?.postUrl).filter(Boolean).join(', ') || p.manualLiveUrl || '';
      return [
        p.id,
        brand.name,
        p.title,
        p.format,
        p.status,
        p.scheduledAt || '',
        p.platforms.join(', '),
        p.instagramCaption,
        p.facebookText,
        p.linkedinText,
        p.manualMusicCue || '',
        p.trackedLinkCode ? `/l/${p.trackedLinkCode}` : '',
        p.mediaUrls.join(', '),
        p.driveWebViewLink || '',
        liveUrls,
        reach,
        likes,
        comments,
        shares,
        saves,
        p.updatedAt,
      ];
    }),
  ];
}

/** Formats BrandArticle records into clean Google Sheets rows. */
export function buildArticlesSheetRows(brand: BrandProfile, articles: readonly BrandArticle[]): (string | number)[][] {
  const header = [
    'Article ID',
    'Brand',
    'Title',
    'Kind',
    'Target Keyword',
    'Status',
    'Word Count',
    'Canonical URL',
    'Google Drive Link',
    'Backlinks Count',
    'Markdown Excerpt',
    'Updated At',
  ];
  const sorted = [...articles].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return [
    header,
    ...sorted.map((a) => [
      a.id,
      brand.name,
      a.title,
      a.kind,
      a.targetKeyword,
      a.status,
      a.markdown.trim() ? a.markdown.trim().split(/\s+/).length : 0,
      a.canonicalUrl || '',
      a.driveWebViewLink || '',
      Object.keys(a.syndicationLinks || {}).length,
      a.markdown.slice(0, 400),
      a.updatedAt,
    ]),
  ];
}

/** Syncs `Reports`, `Posts & Reels`, and `Articles` tabs into the brand's Google Spreadsheet. */
export async function syncAllBrandDataToSheets(
  brand: BrandProfile,
  spreadsheetId: string,
  data: {
    snapshots: readonly ReportSnapshot[];
    posts: readonly SocialPost[];
    articles: readonly BrandArticle[];
  },
  secret: GoogleWorkspaceSecret,
  deps: WorkspaceDeps = {},
): Promise<{ syncedTabs: string[]; reportsRows: number; postsRows: number; articlesRows: number }> {
  const f = deps.fetch ?? fetch;
  const accessToken = await resolveGoogleWorkspaceAccessToken(secret, deps);
  await ensureSpreadsheetTabs(accessToken, spreadsheetId, f, secret);

  const reportRows = buildReportsSheetRows(brand, data.snapshots);
  const postRows = buildPostsSheetRows(brand, data.posts);
  const articleRows = buildArticlesSheetRows(brand, data.articles);

  await writeSheetValues(accessToken, spreadsheetId, 'Reports', reportRows, f, secret);
  await writeSheetValues(accessToken, spreadsheetId, 'Posts & Reels', postRows, f, secret);
  await writeSheetValues(accessToken, spreadsheetId, 'Articles', articleRows, f, secret);

  return {
    syncedTabs: ['Reports', 'Posts & Reels', 'Articles'],
    reportsRows: Math.max(0, reportRows.length - 1),
    postsRows: Math.max(0, postRows.length - 1),
    articlesRows: Math.max(0, articleRows.length - 1),
  };
}

/** Reads `Ready` rows from the `Content Briefs` Google Sheet tab for auto-generation. */
export async function readReadyBriefsFromSheet(
  accessToken: string,
  spreadsheetId: string,
  f: FetchLike = fetch,
): Promise<SheetBriefRow[]> {
  const encSheet = encodeURIComponent(spreadsheetId);
  const range = encodeURIComponent("'Content Briefs'!A1:G200");
  const res = await f(`https://sheets.googleapis.com/v4/spreadsheets/${encSheet}/values/${range}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return [];
  const body = await readJsonSafe(res);
  const rows = Array.isArray(body.values) ? (body.values as unknown[][]) : [];
  if (rows.length <= 1) return [];

  const validFormats = new Set<SocialFormat>(['feed', 'carousel', 'reel', 'story']);
  const out: SheetBriefRow[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i] ?? [];
    const topic = String(row[2] || '').trim();
    if (!topic) continue;
    const status = String(row[6] || '').trim().toLowerCase();
    if (status && status !== 'ready' && status !== 'new' && status !== 'todo') continue;
    const rawFmt = String(row[1] || 'carousel').trim().toLowerCase() as SocialFormat;
    out.push({
      rowNumber: i + 1,
      scheduledAtRaw: String(row[0] || '').trim(),
      format: validFormats.has(rawFmt) ? rawFmt : 'carousel',
      topic,
      keyword: String(row[3] || topic).trim(),
      audioCue: String(row[4] || '').trim(),
      mediaUrl: String(row[5] || '').trim(),
    });
  }
  return out;
}

/** Marks consumed `Content Briefs` rows as `Generated` inside Google Sheets. */
export async function markBriefRowsGenerated(
  accessToken: string,
  spreadsheetId: string,
  rowNumbers: readonly number[],
  f: FetchLike = fetch,
): Promise<void> {
  const encSheet = encodeURIComponent(spreadsheetId);
  for (const rowNum of rowNumbers) {
    const range = encodeURIComponent(`'Content Briefs'!G${rowNum}`);
    await f(
      `https://sheets.googleapis.com/v4/spreadsheets/${encSheet}/values/${range}?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ majorDimension: 'ROWS', values: [['Generated']] }),
      },
    );
  }
}

export function nextScheduleSlots(brand: BrandProfile, count: number, nowIso: string): string[] {
  const times = brand.creative.rulebook.schedule.exactTimes.length
    ? brand.creative.rulebook.schedule.exactTimes
    : ['11:30', '19:00'];
  const closed = new Set(brand.creative.rulebook.schedule.closedDays ?? []);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

  const baseMs = Date.parse(nowIso) || Date.now();
  const slots: string[] = [];
  for (let dayOffset = 1; dayOffset <= 30 && slots.length < count; dayOffset += 1) {
    const istDate = new Date(baseMs + dayOffset * 86_400_000 + 330 * 60_000);
    const dayName = dayNames[istDate.getUTCDay()];
    if (closed.has(dayName)) continue;
    const yyyy = istDate.getUTCFullYear();
    const mm = String(istDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(istDate.getUTCDate()).padStart(2, '0');
    for (const hhmm of times) {
      if (slots.length >= count) break;
      const iso = toIstIsoString(`${yyyy}-${mm}-${dd}T${hhmm}`);
      if (iso) slots.push(iso);
    }
  }
  return slots;
}

function cleanHashtagTag(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '');
  return cleaned ? `#${cleaned.slice(0, 28)}` : '';
}

export function defaultPlatformsForFormat(
  brand: BrandProfile,
  format: SocialFormat,
  connectedPlatforms?: ReadonlySet<SocialPlatform> | readonly SocialPlatform[],
): SocialPlatform[] {
  const enabled = (p: SocialPlatform) => brand.creative.rulebook.platforms?.[p]?.enabled !== false;
  const connected = new Set(connectedPlatforms ?? []);
  const preferred: SocialPlatform[] =
    format === 'reel' || format === 'story' ? ['instagram', 'facebook'] : ['instagram', 'facebook', 'linkedin'];
  const filtered = preferred.filter((p) => enabled(p) && (format === 'feed' || format === 'carousel' || p !== 'linkedin'));
  if (format !== 'reel' && enabled('google_business') && connected.has('google_business')) {
    filtered.push('google_business');
  }
  return filtered.length > 0 ? filtered : ['instagram'];
}

export interface AutoGenerationInput {
  brand: BrandProfile;
  existingPosts: readonly SocialPost[];
  topicPrompt: string;
  postCount: number;
  includeArticle: boolean;
  createdBy: string;
  connectedPlatforms?: readonly SocialPlatform[];
  driveFiles?: readonly DriveFileInfo[];
  sheetBriefs?: readonly SheetBriefRow[];
  geminiApiKey?: string;
  nvidiaApiKey?: string;
  fetch?: FetchLike;
  nowIso?: string;
}

export interface AutoGenerationResult {
  engine: 'gemini_cloud' | 'nvidia_cloud' | 'rulebook_briefs';
  posts: SocialPost[];
  designRequests: DesignRequest[];
  articles: BrandArticle[];
}

function hasPublishableSocialMedia(mediaUrl?: string): boolean {
  const clean = String(mediaUrl || '').trim();
  if (!clean) return false;
  if (!/^https?:\/\//i.test(clean)) return false;
  if (/drive\.google\.com/i.test(clean)) return false;
  return true;
}

async function validateOrRegenerateArticleBody(
  title: string,
  brand: BrandProfile,
  keyword: string,
  body: string,
  geminiApiKey: string | undefined,
  nvidiaApiKey: string | undefined,
  f: FetchLike,
): Promise<{ markdown: string; needsWriting: boolean; needsWritingReason?: string }> {
  let md = sanitizeBannedText(body.trim(), brand.creative.bannedPhrases);
  const minWords = brand.creative.rulebook.articles.minWords || 600;
  const countWords = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

  if (countWords(md) < minWords && (geminiApiKey?.trim() || nvidiaApiKey?.trim())) {
    try {
      const retryPrompt = [
        `Write a clean, simple, explainable educational blog guide titled "${title}" for ${brand.name} (${brand.industryLabel}).`,
        `Target SEO keyword: ${keyword}. Minimum word count required: ${minWords} words.`,
        'Format like a calm human editorial blog: open with a 2-sentence Key Takeaway paragraph, explain concepts clearly in plain language, connect new AI tools/workflows to real courses taught at this site, include 1 Markdown comparison table (| Column | ... |), bullet/numbered steps, and 2-3 FAQs. Never repeat paragraphs or add hype.',
        'Return ONLY JSON: {"markdown":"# ..."}',
      ].join('\n');
      const retryResult = await generateStructuredJsonWithCloudFallback<{ markdown?: string }>(retryPrompt, {
        geminiApiKey,
        nvidiaApiKey,
        fetch: f,
      });
      if (retryResult?.data?.markdown && countWords(retryResult.data.markdown) > countWords(md)) {
        md = sanitizeBannedText(retryResult.data.markdown.trim(), brand.creative.bannedPhrases);
      }
    } catch {
      // Keep original non-padded draft and mark needsWriting below.
    }
  }

  const finalWords = countWords(md);
  if (finalWords < minWords) {
    return {
      markdown: md,
      needsWriting: true,
      needsWritingReason: `Too short (${finalWords} words < ${minWords} required), needs writing`,
    };
  }
  return { markdown: md, needsWriting: false };
}

/** Auto-generates rulebook-checked `pending` SocialPosts and `proposed` BrandArticles. */
export async function generateAutomatedCampaignContent(input: AutoGenerationInput): Promise<AutoGenerationResult> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const f = input.fetch ?? fetch;
  const count = input.postCount === 0 ? 0 : Math.min(Math.max(Number(input.postCount) || 3, 1), 10);
  const briefs = input.sheetBriefs ?? [];
  const driveFiles = input.driveFiles ?? [];
  const slots = count > 0 ? nextScheduleSlots(input.brand, count, nowIso) : [];

  const seedTopics =
    count === 0
      ? []
      : briefs.length > 0
      ? briefs.slice(0, count).map((b, i) => ({
          title: b.topic,
          format: b.format,
          keyword: b.keyword || b.topic,
          audioCue: b.audioCue,
          mediaUrl: b.mediaUrl,
          driveFile: driveFiles[i],
          scheduledAt: toIstIsoString(b.scheduledAtRaw) || slots[i],
        }))
      : Array.from({ length: count }).map((_, i) => {
          const driveFile = driveFiles[i];
          const isVideo = driveFile?.mimeType.startsWith('video/');
          const format: SocialFormat = isVideo ? 'reel' : i % 3 === 1 ? 'reel' : i % 2 === 0 ? 'carousel' : 'feed';
          const baseTopic =
            input.topicPrompt.trim() ||
            (driveFile ? driveFile.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ') : `${input.brand.name} Highlight #${i + 1}`);
          return {
            title: count > 1 && !driveFile ? `${baseTopic} — Part ${i + 1}` : baseTopic,
            format,
            keyword: baseTopic,
            audioCue: '',
            mediaUrl: '',
            driveFile,
            scheduledAt: slots[i],
          };
        });

  type AiCampaignJson = {
    posts?: {
      title?: string;
      format?: SocialFormat;
      instagramCaption?: string;
      facebookText?: string;
      linkedinText?: string;
      manualMusicCue?: string;
    }[];
    article?: { title?: string; kind?: string; targetKeyword?: string; markdown?: string; secondaryKeywords?: string[] };
  };

  let aiItems: AiCampaignJson = {};

  let engine: AutoGenerationResult['engine'] = 'rulebook_briefs';

  if (input.geminiApiKey?.trim() || input.nvidiaApiKey?.trim()) {
    const prompt = [
      `You are creating structured multi-platform content for ${input.brand.name} (${input.brand.industryLabel}).`,
      `Website: ${input.brand.website || 'N/A'} | CTA: ${input.brand.cta} | Branches: ${input.brand.branches || 'N/A'}`,
      `Forbidden phrases (NEVER include): ${input.brand.creative.bannedPhrases.join(', ') || 'none'}`,
      `Max Instagram hashtags: ${input.brand.creative.rulebook.posts.maxHashtags}`,
      `Reels audio mode: ${input.brand.creative.rulebook.reels.audioMode}`,
      `Topics requested: ${seedTopics.map((t, idx) => `${idx + 1}. [${t.format}] ${t.title}`).join('; ')}`,
      input.includeArticle
        ? `Also write 1 calm, simple, explainable informational blog article in Markdown (${input.brand.creative.rulebook.articles.minWords} to ${input.brand.creative.rulebook.articles.maxWords} words) on "${seedTopics[0]?.title || input.topicPrompt || input.brand.name}". Open with a 2-sentence Short Answer/Key Takeaway, explain new AI tools & workflows clearly in plain language connected to courses we teach on ${input.brand.name}, include 1 Markdown comparison table (| Column | ... |) and 2-3 FAQs.`
        : 'Do not write an article.',
      'Return ONLY a raw JSON object with shape:',
      '{"posts":[{"title":"...","format":"carousel|reel|feed|story","instagramCaption":"...","facebookText":"...","linkedinText":"...","manualMusicCue":"..."}],"article":{"title":"...","kind":"buying guide","targetKeyword":"...","secondaryKeywords":["..."],"markdown":"# ..."}}',
    ].join('\n');

    const aiResult = await generateStructuredJsonWithCloudFallback<AiCampaignJson>(prompt, {
      geminiApiKey: input.geminiApiKey,
      nvidiaApiKey: input.nvidiaApiKey,
      fetch: f,
    });
    if (aiResult?.data) {
      aiItems = aiResult.data;
      engine = aiResult.engine;
    }
  }

  const brandTag = cleanHashtagTag(input.brand.name);
  const generatedPosts: SocialPost[] = [];
  const designRequests: DesignRequest[] = [];

  seedTopics.forEach((seed, idx) => {
    const aiPost = aiItems?.posts?.[idx];
    const format: SocialFormat =
      aiPost?.format && ['feed', 'carousel', 'reel', 'story'].includes(aiPost.format) ? aiPost.format : seed.format;
    const title = sanitizeBannedText((aiPost?.title || seed.title).trim(), input.brand.creative.bannedPhrases);
    const platforms = defaultPlatformsForFormat(input.brand, format, input.connectedPlatforms);
    const manualRoute = shouldRouteToManualQueue({ format, requiresManualPost: false }, input.brand);
    const musicCue =
      (aiPost?.manualMusicCue || seed.audioCue || '').trim() ||
      (format === 'reel' && manualRoute ? 'Trending Instagram Reels audio (attach before publishing)' : undefined);

    const kwTag = cleanHashtagTag(seed.keyword || title);
    const tags = [brandTag, kwTag].filter(Boolean).slice(0, input.brand.creative.rulebook.posts.maxHashtags);
    const fallbackIg = `${title}\n\n${input.brand.cta}${input.brand.website ? ` · ${input.brand.website}` : ''}\n\n${tags.join(' ')}`;
    const fallbackFb = `${title} from ${input.brand.name} (${input.brand.industryLabel}).\n\nExplore complete details and message us directly: ${input.brand.cta}${input.brand.website ? ` at ${input.brand.website}` : ''}.`;
    const fallbackLi = `${title} | Key takeaways from ${input.brand.name} in ${input.brand.industryLabel}.\n\n${input.brand.cta}${input.brand.website ? ` — ${input.brand.website}` : ''}`;
    const instagramCaption = sanitizeBannedText(aiPost?.instagramCaption || fallbackIg, input.brand.creative.bannedPhrases);
    const facebookText = sanitizeBannedText(aiPost?.facebookText || fallbackFb, input.brand.creative.bannedPhrases);
    const linkedinText = sanitizeBannedText(aiPost?.linkedinText || fallbackLi, input.brand.creative.bannedPhrases);
    const googleBusinessText = platforms.includes('google_business') ? facebookText.slice(0, 1500) : undefined;

    // Path A (Fix 1): Never create a finished SocialPost without real publishable media (Drive viewer links don't work on IG/FB).
    if (!hasPublishableSocialMedia(seed.mediaUrl)) {
      designRequests.push({
        id: `dreq-${Date.now().toString(36)}-${idx}`,
        brandId: input.brand.id,
        topic: title,
        format,
        targetKeyword: seed.keyword || title,
        ...(musicCue ? { audioCue: musicCue } : {}),
        ...(seed.mediaUrl ? { mediaUrl: seed.mediaUrl } : {}),
        ...(seed.driveFile ? { driveFileId: seed.driveFile.id, driveWebViewLink: seed.driveFile.webViewLink } : {}),
        captions: { instagramCaption, facebookText, linkedinText },
        status: 'waiting_for_pc',
        ...(seed.scheduledAt ? { scheduledAt: seed.scheduledAt } : {}),
        source: (input.sheetBriefs?.length ?? 0) > 0 ? 'sheet_brief' : 'auto_generate',
        createdBy: input.createdBy,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      return;
    }

    const candidate: SocialPost = {
      id: `post-auto-${Date.now().toString(36)}-${idx}`,
      brandId: input.brand.id,
      title,
      format,
      status: 'pending',
      platforms,
      requiresManualPost: manualRoute,
      ...(musicCue ? { manualMusicCue: musicCue } : {}),
      rulebookVersion: input.brand.creative.rulebook.version,
      checkedChecklistIds: [],
      searchKeyword: seed.keyword || title,
      instagramCaption,
      facebookText,
      linkedinText,
      ...(googleBusinessText ? { googleBusinessText } : {}),
      mediaUrls: [seed.mediaUrl],
      ...(seed.driveFile ? { driveFileId: seed.driveFile.id, driveWebViewLink: seed.driveFile.webViewLink } : {}),
      ...(seed.scheduledAt ? { scheduledAt: seed.scheduledAt } : {}),
      results: {},
      createdBy: input.createdBy,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    evaluateSocialPostRules(candidate, input.brand, input.existingPosts);
    generatedPosts.push(candidate);
  });

  const generatedArticles: BrandArticle[] = [];
  if (input.includeArticle) {
    const aiArt = aiItems?.article;
    // Fix 53: no template article. Without AI text nothing is saved, and the caller sees why.
    if (!aiArt?.markdown?.trim()) {
      throw new Error('No AI article text came back, so no article was saved. Write it with the CLI Bridge.');
    }
    const artTitle = sanitizeBannedText(
      (aiArt.title || seedTopics[0]?.title || input.topicPrompt || input.brand.name).trim(),
      input.brand.creative.bannedPhrases,
    );
    const keyword = (aiArt.targetKeyword || seedTopics[0]?.keyword || artTitle).trim();
    const rawMd = aiArt.markdown;

    const checkedBody = await validateOrRegenerateArticleBody(
      artTitle,
      input.brand,
      keyword,
      rawMd,
      input.geminiApiKey,
      input.nvidiaApiKey,
      f,
    );
    const enrichedMarkdown = injectRelatedCoursesMarkdown(
      checkedBody.markdown,
      input.brand.id,
      `${artTitle} ${keyword}`,
      5,
    );
    const researchSources = input.brand.website
      ? [{ url: input.brand.website, quote: `${input.brand.name} official reference` }]
      : [];
    const factCheck = evaluateBrandArticleFacts(
      { title: artTitle, markdown: enrichedMarkdown, researchSources },
      input.brand,
    );
    generatedArticles.push({
      id: `art-auto-${Date.now().toString(36)}`,
      brandId: input.brand.id,
      title: artTitle,
      slug: toSlug(artTitle),
      kind: aiArt?.kind || 'buying guide',
      targetKeyword: keyword,
      secondaryKeywords: Array.isArray(aiArt?.secondaryKeywords) ? aiArt.secondaryKeywords.slice(0, 6) : [input.brand.name, input.brand.industryLabel],
      researchSources,
      markdown: enrichedMarkdown,
      ...(checkedBody.needsWriting
        ? { needsWriting: true, needsWritingReason: checkedBody.needsWritingReason }
        : {}),
      factCheckStatus: factCheck.state,
      ...(factCheck.problems.length > 0 ? { factCheckProblems: factCheck.problems } : {}),
      status: 'proposed',
      rulebookVersion: input.brand.creative.rulebook.version,
      syndicationLinks: {},
      createdBy: input.createdBy,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  return { engine, posts: generatedPosts, designRequests, articles: generatedArticles };
}

/** Picks the next un-used topic from `brand.dailyArticleTopics` (falling back safely by industry). */
/** The brand's content plan for daily articles (Settings topics), or simple defaults from its own profile. */
export function dailyArticleTopicPool(brand: BrandProfile): string[] {
  return Array.isArray(brand.dailyArticleTopics) && brand.dailyArticleTopics.length > 0
      ? brand.dailyArticleTopics.map((t) => String(t || '').trim()).filter(Boolean)
      : [
          `${brand.industryLabel} Practical Guide for Beginners`,
          `How to Choose the Best ${brand.industryLabel} Path`,
          `${brand.name} Checklist & Real Project Examples`,
          `Common Mistakes in ${brand.industryLabel} and How to Avoid Them`,
          `${brand.industryLabel} Roadmap & Career Skills Guide`,
        ];
}

export function pickNextDailyArticleTopic(
  brand: BrandProfile,
  existingArticles: readonly Pick<BrandArticle, 'title' | 'slug' | 'targetKeyword' | 'createdAt'>[],
): string {
  const pool = dailyArticleTopicPool(brand);
  const usedSlugs = new Set(
    existingArticles.flatMap((a) => [toSlug(a.title), toSlug(a.slug), toSlug(a.targetKeyword)]).filter(Boolean),
  );
  const unused = pool.find((topic) => !usedSlugs.has(toSlug(topic)));
  if (unused) return unused;
  const daySeed = new Date().getUTCDate();
  return pool[daySeed % pool.length] || `${brand.name} Daily Guide`;
}

/** Picks the next un-used topic from `brand.dailyPostTopics` (falling back to dailyArticleTopics or industry defaults). */
export function pickNextDailyPostTopic(
  brand: BrandProfile,
  existingPosts: readonly Pick<SocialPost, 'title' | 'searchKeyword' | 'createdAt'>[],
  existingDesignRequests: readonly Pick<DesignRequest, 'topic' | 'targetKeyword'>[] = [],
): string {
  const pool =
    Array.isArray(brand.dailyPostTopics) && brand.dailyPostTopics.length > 0
      ? brand.dailyPostTopics.map((t) => String(t || '').trim()).filter(Boolean)
      : Array.isArray(brand.dailyArticleTopics) && brand.dailyArticleTopics.length > 0
        ? brand.dailyArticleTopics.map((t) => String(t || '').trim()).filter(Boolean)
        : [
            `${brand.name}: ${brand.industryLabel} Practical Workflow`,
            `How to Master ${brand.industryLabel} Step by Step`,
            `${brand.name} Project Checklist & Tips`,
          ];

  const usedSlugs = new Set(
    [
      ...existingPosts.flatMap((p) => [toSlug(p.title), toSlug(p.searchKeyword || '')]),
      ...existingDesignRequests.flatMap((d) => [toSlug(d.topic.split('|')[0]), toSlug((d.targetKeyword || '').split('|')[0])]),
    ].filter(Boolean),
  );
  const unused = pool.find((topic) => !usedSlugs.has(toSlug(topic)));
  if (unused) return unused;
  const daySeed = new Date().getUTCDate();
  return pool[daySeed % pool.length] || `${brand.name} Daily Tip`;
}

const RESTRICTED_NEWS_RE =
  /\b(movie|movies|film|cinema|bollywood|hollywood|tollywood|kollywood|box office|trailer|teaser|actor|actress|celebrity|bigg boss|web series|netflix|prime video|hotstar|album|singer|concert|cricket|ipl|wicket|election|vote|voter|bjp|congress|aap|parliament|senate|minister|chief minister|prime minister|president|governor|political|protest|rally|sanction|manifesto|murder|arrest|jail|court|rape|assault|riot|war|missile|bomb|shooting|killed|death|dead|suicide|scam|fraud|casino|betting|dream11|adult|nsfw|liquor|alcohol|drug|tobacco|vape|shares?|stocks?|ipo|lockup|valuation|market cap|quarterly|earnings|investor|jitters|layoffs?|funding round|lawsuit|antitrust|acquisition)\b/i;

const TECH_COURSE_NEWS_RE =
  /\b(ai|artificial intelligence|llm|gpt|openai|claude|anthropic|gemini|model|launch|launched|releases?|version|update|app|python|fastapi|flask|django|javascript|typescript|react|next\.js|data science|machine learning|power bi|excel|sql|etl|cloud|aws|docker|kubernetes|devops|cybersecurity|seo|digital marketing|figma|canva|coding|developer|software|framework|open[- ]source|sdk|api|edtech|course)\b/i;

const TEXTILE_FASHION_NEWS_RE =
  /\b(saree|sari|handloom|textile|silk|banarasi|patola|kurti|apparel|embroidery|surat|weaver|artisan|garment|retail|festive wear|ethnic|fashion)\b/i;

/** Checks that a headline is free of movies, politics, and restricted topics and matches the brand's course/field domain. */
export function isSafeDomainNewsHeadline(brand: Pick<BrandProfile, 'id'>, headline: string): boolean {
  const clean = String(headline || '').trim();
  if (clean.length < 18 || RESTRICTED_NEWS_RE.test(clean)) return false;
  const isCourseTechBrand = brand.id === 'nerdit' || brand.id === 'futurevision';
  return isCourseTechBrand ? TECH_COURSE_NEWS_RE.test(clean) : TEXTILE_FASHION_NEWS_RE.test(clean);
}

/** Fetches 1 fresh, unused, course/domain-safe industry news headline (AI/model/version/app launch or craft news; zero movies/politics). */
export async function fetchLiveIndustryNewsHeadline(
  brand: BrandProfile,
  existingPosts: readonly Pick<SocialPost, 'title' | 'searchKeyword' | 'newsSourceUrl' | 'createdAt'>[],
  f: FetchLike = fetch,
  existingDesignRequests: readonly Pick<DesignRequest, 'topic' | 'targetKeyword' | 'newsSourceUrl'>[] = [],
): Promise<{ title: string; link: string; matchedCourse?: { title: string; url: string } } | null> {
  const isCourseTechBrand = brand.id === 'nerdit' || brand.id === 'futurevision';
  const queryTerms = isCourseTechBrand
    ? '("OpenAI" OR "Claude" OR "Gemini AI" OR "Python" OR "FastAPI" OR "Power BI" OR "Machine Learning" OR "Cybersecurity" OR "App Launch") (launch OR version OR release OR model OR update) -movie -bollywood -politics -election -cricket -murder -crime'
    : '("handloom saree" OR "silk weave" OR "Surat textile" OR "festive ethnic wear" OR "Indian artisan craft") -movie -bollywood -actress -celebrity -politics -election -crime';
  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(queryTerms)}&hl=en-IN&gl=IN&ceid=IN:en`;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    const res = await f(rssUrl, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const xml = await res.text();
    const items = [...xml.matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<\/item>/gi)];
    const stripTopicMeta = (s: string) => s.split('|')[0].replace(/\s+[—-]\s+Learn via\s+.*$/i, '').trim();
    const usedSlugs = new Set(
      [
        ...existingPosts.flatMap((p) => [toSlug(stripTopicMeta(p.title)), toSlug(stripTopicMeta(p.searchKeyword || ''))]),
        ...existingDesignRequests.flatMap((d) => [toSlug(stripTopicMeta(d.topic)), toSlug(stripTopicMeta(d.targetKeyword || ''))]),
      ].filter(Boolean),
    );
    const usedUrls = new Set([
      ...existingPosts.map((p) => p.newsSourceUrl),
      ...existingDesignRequests.map((d) => d.newsSourceUrl),
    ].filter(Boolean));
    for (const match of items) {
      const rawTitle = String(match[1] || '').replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+-\s+[^-]+$/, '').trim();
      const link = String(match[2] || '').trim();
      if (!isSafeDomainNewsHeadline(brand, rawTitle)) continue;
      const rawSlug = toSlug(rawTitle);
      if (usedUrls.has(link) || usedSlugs.has(rawSlug) || [...usedSlugs].some((u) => u.startsWith(rawSlug.slice(0, 28)))) continue;
      const matchedCourse = isCourseTechBrand
        ? pickRelatedCoursesForArticle(brand.id, rawTitle, 1)[0]
        : undefined;
      return {
        title: `${rawTitle.slice(0, 100)} — Learn via ${matchedCourse?.title || brand.name}`,
        link,
        ...(matchedCourse ? { matchedCourse: { title: matchedCourse.title, url: matchedCourse.url } } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** True when brand uses Reels-first rules (`futurevision`, `nerdit`, `shaurya-creation`). */
const REELS_FIRST_BRANDS = new Set(['futurevision', 'nerdit', 'shaurya-creation']);

/**
 * Builds either a `pending` SocialPost (when a valid publishable non-Drive mediaUrl is provided)
 * or a Path A `DesignRequest` (`waiting_for_pc`) so cloud auto-posts never reach approval without a Canva visual.
 */
export async function buildDailyScheduledPost(
  brand: BrandProfile,
  existingPosts: readonly SocialPost[],
  options: {
    geminiApiKey?: string;
    nvidiaApiKey?: string;
    istDateKey?: string;
    createdBy?: string;
    nowIso?: string;
    mediaUrl?: string;
    connectedPlatforms?: readonly SocialPlatform[];
    fetch?: FetchLike;
    existingDesignRequests?: readonly Pick<DesignRequest, 'topic' | 'targetKeyword' | 'newsSourceUrl'>[];
  } = {},
): Promise<{ post?: SocialPost; designRequest?: DesignRequest }> {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const f = options.fetch ?? fetch;
  const existingReqs = options.existingDesignRequests ?? [];
  // Prefer curated practical/tutorial topics first; only pull live RSS news if curated pool is exhausted or explicit AI-news day.
  const curatedPool =
    Array.isArray(brand.dailyPostTopics) && brand.dailyPostTopics.length > 0
      ? brand.dailyPostTopics.map((t) => String(t || '').trim()).filter(Boolean)
      : [];
  const usedSlugs = new Set(
    [
      ...existingPosts.flatMap((p) => [toSlug(p.title), toSlug(p.searchKeyword || '')]),
      ...existingReqs.flatMap((d) => [toSlug(d.topic.split('|')[0]), toSlug((d.targetKeyword || '').split('|')[0])]),
    ].filter(Boolean),
  );
  const unusedCurated = curatedPool.find((t) => !usedSlugs.has(toSlug(t)));
  const newsItem = unusedCurated ? null : await fetchLiveIndustryNewsHeadline(brand, existingPosts, f, existingReqs);
  const topic = unusedCurated || newsItem?.title || pickNextDailyPostTopic(brand, existingPosts, existingReqs);
  const matchedCourse =
    newsItem?.matchedCourse || pickRelatedCoursesForArticle(brand.id, topic, 1)[0];
  const courseLink = matchedCourse?.url || brand.website || '';
  const courseBrief = matchedCourse
    ? `Practical tutorial Reel connected to "${matchedCourse.title}" (${matchedCourse.url}); crisp English on-screen slide text + natural spoken Hindi (hi-IN) voiceover; strictly useful skill focus.`
    : `Strictly practical domain/craft focus for ${brand.name}; crisp English slide text + natural spoken Hindi (hi-IN) voiceover.`;
  const enrichedPrompt = `${topic} | ${courseBrief}`;
  const requestFormat: 'reel' | 'carousel' = REELS_FIRST_BRANDS.has(brand.id) ? 'reel' : 'carousel';
  const fallbackSlot = brand.creative.rulebook.schedule.exactTimes[0] || '09:30';
  const hhmm = /^\d{2}:\d{2}$/.test(brand.dailyPostTimeIst || '') ? brand.dailyPostTimeIst! : fallbackSlot;
  const istToday = options.istDateKey || istDayAndTime(nowIso)?.dateKey || nowIso.slice(0, 10);

  const todaySlotIso = toIstIsoString(`${istToday}T${hhmm}:00`) || nowIso;
  let scheduledAt = todaySlotIso;
  if (Date.parse(todaySlotIso) <= Date.parse(nowIso)) {
    const nextDay = new Date(Date.parse(todaySlotIso) + 86_400_000);
    const nextDateKey = istDayAndTime(nextDay.toISOString())?.dateKey || istToday;
    scheduledAt = toIstIsoString(`${nextDateKey}T${hhmm}:00`) || todaySlotIso;
  }

  const cleanMedia = String(options.mediaUrl || '').trim();
  // Fix 27 + rule 53: with no finished picture the daily post is a plain brief for the PC.
  // The PC (Canva + its writer) makes the design and the captions, so the scheduler makes no AI call here.
  if (!cleanMedia) {
    return {
      designRequest: {
        id: `dreq-daily-${Date.now().toString(36)}`,
        brandId: brand.id,
        topic: sanitizeBannedText(topic, brand.creative.bannedPhrases),
        promptBrief: sanitizeBannedText(courseBrief, brand.creative.bannedPhrases),
        ...(newsItem?.link ? { newsSourceUrl: newsItem.link } : {}),
        format: requestFormat,
        targetKeyword: topic,
        status: 'waiting_for_pc',
        source: 'daily_post',
        scheduledAt,
        createdBy: options.createdBy || 'scheduler-daily-post',
    ...(options.connectedPlatforms ? { connectedPlatforms: options.connectedPlatforms } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    };
  }
  const gen = await generateAutomatedCampaignContent({
    brand,
    existingPosts,
    topicPrompt: enrichedPrompt,
    postCount: 1,
    includeArticle: false,
    createdBy: options.createdBy || 'scheduler-daily-post',
    ...(options.connectedPlatforms ? { connectedPlatforms: options.connectedPlatforms } : {}),
    ...(cleanMedia
      ? {
          sheetBriefs: [
            {
              rowNumber: 2,
              scheduledAtRaw: scheduledAt,
              format: 'feed',
              topic,
              keyword: topic,
              audioCue: '',
              mediaUrl: cleanMedia,
            },
          ],
        }
      : {}),
    geminiApiKey: options.geminiApiKey,
    nvidiaApiKey: options.nvidiaApiKey,
    nowIso,
    fetch: options.fetch,
  });

  if (gen.posts[0]) {
    const courseComment = matchedCourse
      ? `Start learning ${matchedCourse.title}: ${matchedCourse.url}`
      : courseLink
        ? `Explore more on ${brand.name}: ${courseLink}`
        : undefined;
    return {
      post: {
        ...gen.posts[0],
        ...(courseLink ? { url: courseLink } : {}),
        ...(courseComment ? { firstComment: courseComment } : {}),
        ...(newsItem?.link ? { newsSourceUrl: newsItem.link } : {}),
        status: 'pending',
        scheduledAt,
      },
    };
  }
  const req = gen.designRequests[0];
  return {
    designRequest: {
      ...req,
      status: 'waiting_for_pc',
      source: 'daily_post',
      scheduledAt,
    },
  };
}
