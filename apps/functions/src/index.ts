import { randomBytes, randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  ARTICLE_SYNDICATION_META,
  articleSitesFor,
  ARTICLE_SYNDICATION_TARGETS,
  SEED_ARTICLES,
  SEED_BRANDS,
  SEED_ENQUIRIES,
  SEED_FESTIVALS,
  SEED_POSTS,
  SEED_TRACKED_LINKS,
  SOCIAL_PLATFORMS,
  buildArticleSyndicationKit,
  buildMonthlyReportSnapshot,
  computeAttributedReport,
  detectReferrerChannel,
  filterSupportedArticleTargets,
  istDayAndTime,
  canvaWaitingMail,
  projectPublicBioData,
  toSlug,
  validateArticleAgainstRulebook,
  type ArticleSyndicationTarget,
  type BrandArticle,
  type BrandProfile,
  type BrandScopedRole,
  type DesignRequest,
  type Enquiry,
  type GlobalRole,
  type MailCampaign,
  type MailSubscriber,
  type ReportSnapshot,
  type SocialPlatform,
  type SocialPost,
  type SyndicationTargetSummary,
  type TrackedLink,
  type UserStatus,
  type WebsiteCmsType,
  findAskSignals,
  learnFromHistory,
  type HistoryPost,
  cleanUsageAlertRecipients,
  defaultUsageAlertRecipients,
  usageAlertLines,
  type UsageAlertRecipient,
  type UsageAlertState,
  type UsageMetricStatus,
  bridgeActivityDraft,
  cleanBridgeActivity,
  istDayKey,
  usageHistoryDue,
  type UsageDayRecord,
  type UsageRollupRecord,
} from '@brand-studio/shared';
import { runUsageCheck, runUsageHistory, usageCheckDue, type UsageReport } from './usageMonitor';
import { allowNoisy, bumpSecurityCounter, handleSignInAuditAction, requestMeta, sendSecurityAlert, setSecurityAlertSender, withAudit, writeAudit } from './audit';
import {
  backupPostsMediaToDrive,
  buildDailyScheduledPost,
  createProvisionedBrandSpreadsheet,
  ensureSpreadsheetTabs,
  extractDriveFolderId,
  extractSpreadsheetId,
  generateAutomatedCampaignContent,
  listDriveMediaFiles,
  markBriefRowsGenerated,
  readReadyBriefsFromSheet,
  resolveGoogleWorkspaceAccessToken,
  syncAllBrandDataToSheets,
  type DriveFileInfo,
  type GoogleWorkspaceSecret,
  type SheetBriefRow,
} from './googleWorkspace';
import {
  maskCmsSummary,
  publishArticleViaConnector,
  type WebsiteCmsSecret,
} from './articleConnectors';
import {
  SYNDICATION_OAUTH_REDIRECT,
  buildSyndicationOAuthUrl,
  exchangeSyndicationOAuthCode,
  fetchArticleSyndicationStats,
  maskSyndicationSummary,
  pingIndexNow,
  syndicateArticleToTarget,
  type BrandSyndicationSecretsMap,
  type SyndicationExecutionResult,
  type SyndicationOAuthTarget,
  type SyndicationTargetSecret,
} from './articleSyndication';
import {
  checkArticleLive,
  claimMetaSite,
  crossPostSite,
  nerditCopyClient,
  pickLiveChecks,
  picturesRefusal,
  siteFailureStatus,
  syndicateAllowed,
  apiPostTargets,
  updatableTargets,
  type ClaimResult,
} from './articleLive';
import { HttpError, requireAction, verifyBearerToken } from './auth';
import { handleWhatsAppBrandAction, handleWhatsAppWebhookRequest } from './whatsapp';
import { handleBrandMcpRequest, type BrandMcpAudit } from './mcp';
import { rebuildAndSaveMcpDigest } from './analyticsDigest';
import { rebuildAndSaveArticleReadsSummary, rebuildAndSavePostPerformanceSummary } from './mcpAnalyticsTools';
import {
  claimPcJob,
  cleanHeartbeat,
  cleanPcJobRequest,
  coverClaimAction,
  coverDonePatch,
  coverMakerOf,
  autoCoverStep,
  designClaimStep,
  designDonePatch,
  designJobFields,
  pickAutoDesign,
  type WaitingDesign,
  designStatusChangeAllowed,
  pcJobDocId,
  pcKeyAllowed,
  pcSignalFresh,
  pcOfflineMail,
  pcOfflineMailDue,
  pickAutoCover,
  filterWaitingAutoRequests,
  normalizePcQueueConfig,
  type PcBridgeSignal,
  type PcQueueConfig,
  type PcJob,
  type WaitingCover,
  type DesignRequestState,
} from './pcQueue';
import { checkRecordPack, PcPostError, planSavePost, type HeldRequest, type SavePostPlan } from './pcPosts';
import {
  LOCAL_WRITER,
  bridgeTokenMatches,
  buildLocalDailyArticle,
  dailyArticleCoverRequest,
  checkLocalArticle,
  claimDailyOnce,
  canvaWaitingMailDue,
  dailyWriterPlan,
  hashBridgeToken,
  localDailyArticleId,
  newBridgeToken,
  offlineMailDue,
  offlineMailLines,
  offlineMailSubject,
  cleanWriterError,
  cleanWriterTool,
  cleanWriterStage,
  sheetBriefsToDesignRequests,
} from './localWriter';
import {
  assertNotAdminSelfLockout,
  buildFirstAdminProfile,
  buildUserProfileDoc,
  resolveAuthActionForExistingUser,
} from './team';
import {
  SCHEDULER_BUDGET_MS,
  isPostStuckInPosting,
  markManualPostComplete,
  maskSecretSummary,
  preparePostApproval,
  resolveStartedPlatformResult,
  validatePublishNowCandidate,
  type SecretPayload,
} from './brandService';
import {
  createPublicBioCache,
  deliverApprovalReminderEmail,
  deliverArticleCrossPostReportEmail,
  deliverOwnerAlertEmail,
  dailyMailCapFor,
  deliverReportEmail,
  parseDailyMailCap,
  dispatchNewsletterToSubscribers,
  subscriberConsentFields,
  evaluatePeriodicSchedulerTasks,
  renderWeeklyDigestEmailHtml,
  runIsolatedMonthlyReports,
  sanitizeEmailSignatureHtml,
  mailUsageStep,
  sendConfiguredEmail,
  type MailQuota,
  syncInsightsForPosts,
  type ArticleCrossPostSiteRow,
  type PeriodicSchedulerState,
  type ReportEmailSecret,
} from './insights';
import { livePublishAdapter } from './livePublisher';
import {
  SHARED_ARTICLE_ACCOUNTS_DOC,
  accountFieldsFromBody,
  accountSourceFor,
  effectiveSecretsMap,
  offeredSecretsMap,
  pickAccountFields,
  rowSummary,
  sharedAccountPatch,
  type AccountSource,
} from './articleAccounts';
import { checkVisualUpload, cleanMotionVisuals, visualDownloadUrl, visualUrlPrefix } from './pcVisuals';
import { checkWebsiteOwner, websiteTargetDocId, websiteTargetKey, type WebsiteTargetStore } from './websiteTargets';
import { processInstagramCommentAutomationsForBrand, testInstagramCommentPermissions } from './commentAutomation';
import {
  dailyClickDocId,
  evaluateRateLimitBucket,
  hashClientIp,
  isPreviewBot,
  normalizeShopifyProductPayload,
  prepareEnquiryDoc,
  prepareShopifyArrivalPost,
  resolveTrackedRedirect,
  verifyShopifyHmac,
} from './phase2';
import {
  maskPaidAnalyticsSummary,
  normalizeGtmContainerPath,
  runLiveConversionTrackingAudit,
  syncBrandPaidAnalytics,
  type PaidAnalyticsSecret,
} from './paidAnalytics';
import { processDuePosts, type PublishAdapter } from './scheduler';
import { runPostHistoryStep, type HistoryCursorState } from './postHistory';
import { fetchAudience, fetchCommentTexts, type CommentText } from './audienceData';

if (!getApps().length) {
  initializeApp();
}

// Free-plan guard (2026-12-15): at most 10 copies of any one function at once, so a loop or a flood of
// requests can't scale the bill up (Google's default is 100). Raise one function's own maxInstances if it needs more.
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 });

let firestoreSettingsApplied = false;
const db = () => {
  const firestore = getFirestore();
  if (!firestoreSettingsApplied) {
    try {
      firestore.settings({ ignoreUndefinedProperties: true });
    } catch {
      // Firestore may already be initialized in test environments.
    }
    firestoreSettingsApplied = true;
  }
  return firestore;
};
const activeStorageBucket = () => getStorage().bucket(process.env.BRAND_STORAGE_BUCKET || 'fv-brand-studio-us');

async function claimPostTransaction(
  postId: string,
  allowedStatuses: readonly SocialPost['status'][],
  nowIso: string,
): Promise<boolean> {
  const ref = db().doc(`socialPosts/${postId}`);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const data = snap.data() as SocialPost;
    if (!allowedStatuses.includes(data.status)) return false;
    tx.update(ref, {
      status: 'posting',
      postingStartedAt: nowIso,
      errorAlert: '',
      updatedAt: nowIso,
    });
    return true;
  });
}

async function saveRefreshedSecretDoc(
  brandId: string,
  platform: SocialPlatform,
  patch: Partial<SecretPayload>,
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db().doc(`brands/${brandId}/socialSecrets/${platform}`).set({ ...patch, updatedAt: nowIso }, { merge: true });
  if (patch.expiresAt) {
    await db().doc(`brands/${brandId}/socialConnectionStatus/${platform}`).set({ expiresAt: patch.expiresAt, updatedAt: nowIso }, { merge: true });
  }
}

function sendError(res: { status: (code: number) => { json: (body: unknown) => void } }, err: unknown) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ ok: false, error: err.message });
    return;
  }
  res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Internal server error' });
}

function applyAllowedEnquiryCors(
  req: { headers: Record<string, unknown>; method: string },
  res: { set: (k: string, v: string) => void; status: (n: number) => { send: (b: string) => void } },
  brandWebsite?: string,
): boolean {
  const origin = String(req.headers.origin || '');
  const envAllowed = String(process.env.ALLOWED_ENQUIRY_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set<string>([
    'https://fv-brand-studio.web.app',
    'https://fv-brand-studio.firebaseapp.com',
    ...envAllowed,
  ]);
  if (brandWebsite) {
    try {
      allowed.add(new URL(brandWebsite).origin);
    } catch {
      // ignore invalid website URL
    }
  }
  if (origin && (allowed.has(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))) {
    res.set('Access-Control-Allow-Origin', origin);
  }
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return true;
  }
  return false;
}

const publicBioCache = createPublicBioCache(60_000, 500);

async function syncPublicBioDoc(brandId: string): Promise<{ slug: string; published: boolean } | null> {
  const brandSnap = await db().doc(`brands/${brandId}`).get();
  if (!brandSnap.exists) return null;
  const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
  const slug = brand.slug || brand.id;
  const nowIso = new Date().toISOString();
  const isPublished = Boolean(brand.active && brand.linkInBio?.published === true);

  if (!isPublished) {
    await db().doc(`publicBios/${slug}`).set({ published: false, updatedAt: nowIso });
    publicBioCache.invalidate(slug);
    return { slug, published: false };
  }

  const linksSnap = await db()
    .collection('trackedLinks')
    .where('brandId', '==', brand.id)
    .limit(50)
    .get();
  const links = linksSnap.docs
    .map((d) => ({ code: d.id, ...(d.data() as Omit<TrackedLink, 'code'>) }))
    .filter((l) => l.showInBio === true);

  await db()
    .doc(`publicBios/${slug}`)
    .set({
      published: true,
      bio: projectPublicBioData(brand, links),
      updatedAt: nowIso,
    });
  publicBioCache.invalidate(slug);
  return { slug, published: true };
}

/** Brand CRUD + creative rulebook endpoint (multi-tenant by brandId). */
export const brandApi = onRequest({ cors: true, invoker: 'public', timeoutSeconds: 300, memory: '512MiB' }, withAudit('brandApi', async (req, res) => {
  try {
    if (req.method === 'POST' && req.body?.action === 'create') {
      await requireAction(req.headers.authorization, 'create_brand');
      const name = String(req.body?.name || '').trim();
      if (!name) throw new HttpError(400, 'Brand name is required.');
      const id = toSlug(String(req.body?.slug || name));
      const now = new Date().toISOString();
      const profile: BrandProfile = {
        ...(req.body.brand as BrandProfile),
        id,
        slug: id,
        name,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      await db().doc(`brands/${id}`).set(profile);
      await syncPublicBioDoc(id);
      res.status(200).json({ ok: true, brand: profile });
      return;
    }

    // Fix 53: the owner's PC writer (nightly-articles.mjs) asks for today's plan and saves each article with its own
    // token (header X-Brand-Bridge-Token, hash in systemSecrets/cliBridge). It can only read the plan and save
    // proposed articles that still need approval.
    const bridgeToken = String(req.headers['x-brand-bridge-token'] || '').trim();
    if (bridgeToken) {
      const secretSnap = await db().doc('systemSecrets/cliBridge').get();
      const tokenHash = String((secretSnap.data() as { tokenHash?: string } | undefined)?.tokenHash || '');
      if (!bridgeTokenMatches(bridgeToken, tokenHash)) throw new HttpError(401, 'PC writer token is not valid.');
      // Fix 53 part 6: the PC key may call only the PC actions; everything else is refused for it.
      const pcAction = String(req.body?.action || '');
      if (!pcKeyAllowed(pcAction)) throw new HttpError(403, 'The PC key may not do this.');
      const nowIso = new Date().toISOString();
      const today = istDayAndTime(nowIso)?.dateKey || nowIso.slice(0, 10);

      if (pcAction === 'bridge-activity') {
        // Activity log (2026-12-17): the PC reports Canva and AI tool calls, returns and failures.
        const items = cleanBridgeActivity(req.body?.items);
        const brandId = /^[A-Za-z0-9_-]{1,120}$/.test(String(req.body?.brandId || '')) ? String(req.body.brandId) : undefined;
        const meta = requestMeta(req.headers, req.ip);
        await Promise.all(
          items.map((it) => {
            // The PC's own time is kept only when it is from the last day, so a stolen key cannot backdate entries.
            const pcAt = it.at ? Date.parse(it.at) : NaN;
            const useAt = Number.isFinite(pcAt) && pcAt <= Date.now() + 60_000 && pcAt >= Date.now() - 24 * 3600_000;
            return writeAudit(bridgeActivityDraft(it, brandId), { actorKind: 'pc_bridge', actorLabel: 'The PC' }, meta, 'pc', useAt ? { now: new Date(pcAt) } : {});
          }),
        );
        res.status(200).json({ ok: true, saved: items.length });
        return;
      }

      if (pcAction === 'bridge-heartbeat') {
        // Fix 53 part 6: the PC-on signal, every 5 minutes. Online = seenAt under 10 minutes old.
        await db().doc('system/pcBridge').set(cleanHeartbeat(req.body ?? {}, nowIso));
        res.status(200).json({ ok: true, seenAt: nowIso });
        return;
      }

      if (pcAction === 'pc-jobs-next') {
        // Fix 53 part 6: claim one job in a transaction, so two bridges asking at once never get the same job.
        const q = db().collection('pcJobs').where('status', 'in', ['queued', 'running']).orderBy('createdAt').limit(25);
        const waitingQ = db().collection('designRequests').where('status', 'in', ['waiting_for_pc', 'waiting_for_canva']).limit(100);
        const claimed = await db().runTransaction(async (tx) => {
          const snap = await tx.get(q);
          const jobs = snap.docs.map((d) => ({ ...(d.data() as Omit<PcJob, 'id'>), id: d.id }));
          const pick = claimPcJob(jobs, Date.parse(nowIso));
          if (pick) {
            if (pick.type === 'design_request') {
              // The request's own fields go with the job, read from the request doc, never from the button.
              const reqId = String(pick.input.requestId || '');
              const reqSnap = /^[A-Za-z0-9_-]{2,120}$/.test(reqId) ? await tx.get(db().doc(`designRequests/${reqId}`)) : null;
              tx.update(db().doc(`pcJobs/${pick.id}`), { status: 'running', claimedAt: nowIso });
              const input = { ...pick.input, ...designJobFields(reqSnap?.data()) };
              return { ...pick, input, status: 'running' as const, claimedAt: nowIso };
            }
            if (pick.type !== 'cover') {
              tx.update(db().doc(`pcJobs/${pick.id}`), { status: 'running', claimedAt: nowIso });
              return { ...pick, status: 'running' as const, claimedAt: nowIso };
            }
            // Never twice: a cover on the article, a finished request, or another job holding it ends this job unrun.
            // A stale reclaim of this same job (its own jobId on the request) runs again.
            const artSnap = await tx.get(db().doc(`articles/${pick.input.articleId}`));
            const drRef = db().doc(`designRequests/dr-artcov-${pick.input.articleId}`);
            const drSnap = await tx.get(drRef);
            const action = coverClaimAction(pick.id, {
              articleExists: artSnap.exists,
              articleHasCover: Boolean(artSnap.data()?.coverImageUrl),
              dr: drSnap.exists ? (drSnap.data() as { status?: string; jobId?: string }) : null,
            });
            if (action === 'skip') {
              tx.update(db().doc(`pcJobs/${pick.id}`), { status: 'done', result: { note: 'cover already made or being made' }, finishedAt: nowIso });
              return null;
            }
            if (drSnap.exists) tx.update(drRef, { status: 'in_progress', jobId: pick.id, jobStartedAt: nowIso, lastPcTryAt: nowIso, updatedAt: nowIso });
            tx.update(db().doc(`pcJobs/${pick.id}`), { status: 'running', claimedAt: nowIso });
            // The title comes from the article itself, never from the button that queued the job.
            const title = String(artSnap.data()?.title || '');
            return { ...pick, input: { ...pick.input, title }, status: 'running' as const, claimedAt: nowIso };
          }
          // Nothing queued: the oldest waiting article cover becomes a job by itself (Canva on, PC hours, hourly retry).
          const [sigSnap, waitSnap, cfgSnap] = await Promise.all([
            tx.get(db().doc('system/pcBridge')),
            tx.get(waitingQ),
            tx.get(db().doc('system/pcQueueConfig')),
          ]);
          const queueCfg = cfgSnap.data() as PcQueueConfig | undefined;
          const waiting = filterWaitingAutoRequests(
            waitSnap.docs.map((d) => ({ ...(d.data() as Omit<WaitingCover, 'id'>), id: d.id })),
            queueCfg,
          );
          const signal = sigSnap.data() as PcBridgeSignal | undefined;
          const auto = pickAutoCover(waiting, signal, Date.parse(nowIso));
          if (!auto) {
            // No cover waiting: the oldest daily post design (Canva signed in only; Canva-only, never the image AI).
            const design = pickAutoDesign(waiting as unknown as WaitingDesign[], signal, Date.parse(nowIso));
            if (!design) return null;
            const designJobId = pcJobDocId('design_request', { requestId: design.id }, today) as string;
            const designJobRef = db().doc(`pcJobs/${designJobId}`);
            const designJobSnap = await tx.get(designJobRef);
            const claim = designClaimStep(design, design as DesignRequestState, String(designJobSnap.data()?.status || ''), nowIso);
            if (claim.kind !== 'job') return null;
            const designJob: Omit<PcJob, 'id'> = {
              type: 'design_request',
              brandId: design.brandId,
              input: claim.input,
              requestedBy: 'auto',
              auto: true,
              createdAt: nowIso,
              status: 'running',
              claimedAt: nowIso,
            };
            tx.set(designJobRef, designJob);
            tx.update(db().doc(`designRequests/${design.id}`), { ...claim.drPatch, jobId: designJobId, jobStartedAt: nowIso });
            return { ...designJob, id: designJobId, input: { ...claim.input, ...designJobFields(design as unknown as Record<string, unknown>) } };
          }
          if ('tick' in auto) {
            // Canva signed out: one Canva fail is counted, no job is made (owner 2026-12-14).
            const tick = autoCoverStep(auto, { jobStatus: '', articleExists: true, articleHasCover: false }, nowIso);
            if (tick.kind === 'tick') tx.update(db().doc(`designRequests/${auto.tick.id}`), tick.drPatch);
            return null;
          }
          const articleId = String(auto.request.articleId);
          const jobId = pcJobDocId('cover', { articleId }, today) as string;
          const jobRef = db().doc(`pcJobs/${jobId}`);
          const [jobSnap, artSnap] = await Promise.all([tx.get(jobRef), tx.get(db().doc(`articles/${articleId}`))]);
          const drRef = db().doc(`designRequests/${auto.request.id}`);
          const step = autoCoverStep(
            auto,
            { jobStatus: String(jobSnap.data()?.status || ''), articleExists: artSnap.exists, articleHasCover: Boolean(artSnap.data()?.coverImageUrl) },
            nowIso,
          );
          if (step.kind === 'complete' || (step.kind === 'none' && !artSnap.exists)) {
            tx.update(drRef, { status: 'completed', updatedAt: nowIso });
            return null;
          }
          if (step.kind !== 'job') return null;
          const job: Omit<PcJob, 'id'> = {
            type: 'cover',
            brandId: auto.request.brandId,
            input: step.input,
            requestedBy: 'auto',
            auto: true,
            createdAt: nowIso,
            status: 'running',
            claimedAt: nowIso,
          };
          tx.set(jobRef, job);
          tx.update(drRef, { ...step.drPatch, jobId, jobStartedAt: nowIso });
          return { ...job, id: jobId, input: { ...job.input, title: String(artSnap.data()?.title || '') } };
        });
        res.status(200).json({ ok: true, job: claimed });
        return;
      }

      if (pcAction === 'pc-job-done') {
        const jobId = String(req.body?.jobId || '').trim();
        if (!/^[A-Za-z0-9_-]{4,120}$/.test(jobId)) throw new HttpError(400, 'jobId is required.');
        const ref = db().doc(`pcJobs/${jobId}`);
        const error = req.body?.error ? String(req.body.error).replace(/[\r\n<>]+/g, ' ').trim().slice(0, 300) : '';
        const rawResult = req.body?.result && typeof req.body.result === 'object' ? (req.body.result as Record<string, unknown>) : {};
        const result: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawResult).slice(0, 10)) {
          if (/^[A-Za-z]{1,40}$/.test(k) && (typeof v === 'string' || typeof v === 'number')) result[k] = String(v).slice(0, 500);
        }
        const updated = await db().runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists || snap.data()?.status !== 'running') return false;
          const job = snap.data() as PcJob;
          // A finished cover job closes its own design request: completed, or back to waiting (Canva-wait when
          // Canva was the reason). A request held by another job is left alone.
          const drRef =
            job.type === 'cover'
              ? db().doc(`designRequests/dr-artcov-${job.input.articleId}`)
              : job.type === 'design_request' && /^[A-Za-z0-9_-]{2,120}$/.test(String(job.input.requestId || ''))
                ? db().doc(`designRequests/${job.input.requestId}`)
                : null;
          const drSnap = drRef ? await tx.get(drRef) : null;
          // The maker comes from the job itself: a Canva error counts a Canva fail, an AI error an AI fail.
          // A daily post design is always Canva.
          const after = !drSnap?.exists
            ? null
            : job.type === 'cover'
              ? coverDonePatch(jobId, error, drSnap.data() as DesignRequestState, coverMakerOf(job.input), nowIso)
              : designDonePatch(jobId, error, drSnap.data() as DesignRequestState, nowIso);
          tx.update(ref, error ? { status: 'failed', error, finishedAt: nowIso } : { status: 'done', result, finishedAt: nowIso });
          if (drRef && after) {
            tx.update(drRef, { ...after.drPatch, jobId: FieldValue.delete(), jobStartedAt: FieldValue.delete() });
          }
          return { brandId: job.brandId, mailOwner: Boolean(after?.mailOwner) };
        });
        if (!updated) throw new HttpError(409, 'That job is not running.');
        // Away from the PC too: Canva not connected = the one-a-day owner mail.
        if (updated.mailOwner) await mailCanvaWaitingOnce(updated.brandId).catch(() => undefined);
        res.status(200).json({ ok: true });
        return;
      }

      if (pcAction === 'bridge-record-pack' || pcAction === 'bridge-save-post') {
        // Owner 2026-12-14: the PC's daily post design, saved only by the job that holds its design request.
        const requestId = String(req.body?.requestId || '').trim();
        if (!/^[A-Za-z0-9_-]{2,120}$/.test(requestId)) throw new HttpError(400, 'requestId is required.');
        const drRef = db().doc(`designRequests/${requestId}`);
        const asHttp = (err: unknown): never => {
          if (err instanceof PcPostError) throw new HttpError(err.status, err.message);
          throw err;
        };
        if (pcAction === 'bridge-record-pack') {
          await db().runTransaction(async (tx) => {
            const snap = await tx.get(drRef);
            let out: ReturnType<typeof checkRecordPack> | undefined;
            try {
              out = checkRecordPack(req.body ?? {}, snap.exists ? ({ ...(snap.data() as Omit<HeldRequest, 'id'>), id: snap.id } as HeldRequest) : null);
            } catch (err) {
              asHttp(err);
            }
            tx.update(drRef, { ...out, updatedAt: nowIso });
          });
          res.status(200).json({ ok: true });
          return;
        }
        const bucket = activeStorageBucket().name;
        const saved = await db().runTransaction(async (tx) => {
          const snap = await tx.get(drRef);
          const dr = snap.exists ? ({ ...(snap.data() as Omit<HeldRequest, 'id'>), id: snap.id } as HeldRequest) : null;
          const [brandSnap, takenSnap, gbpSnap] = dr
            ? await Promise.all([
                tx.get(db().doc(`brands/${dr.brandId}`)),
                tx.get(db().collection('socialPosts').where('brandId', '==', dr.brandId).where('scheduledAt', '>=', nowIso).limit(60)),
                tx.get(db().doc(`brands/${dr.brandId}/socialSecrets/google_business`)),
              ])
            : [null, null, null];
          const brand = { ...(brandSnap?.data() as BrandProfile | undefined), id: String(dr?.brandId || '') } as BrandProfile;
          const takenIsos = (takenSnap?.docs ?? []).filter((d) => d.id !== dr?.postId).map((d) => String(d.data().scheduledAt || ''));
          const connectedPlatforms: SocialPlatform[] =
            gbpSnap?.exists && (gbpSnap.data() as { accessToken?: string } | undefined)?.accessToken
              ? ['google_business']
              : [];
          let plan: SavePostPlan | undefined;
          try {
            plan = planSavePost(req.body ?? {}, dr, { bucket, brand, nowIso, takenIsos, connectedPlatforms });
          } catch (err) {
            asHttp(err);
          }
          if (!plan) throw new HttpError(500, 'No save plan.');
          let postId: string;
          if (plan.kind === 'update') {
            const postRef = db().doc(`socialPosts/${plan.postId}`);
            const postSnap = await tx.get(postRef);
            if (!postSnap.exists || postSnap.data()?.brandId !== dr?.brandId) throw new HttpError(404, 'The post for this picture was not found.');
            tx.update(postRef, plan.patch);
            postId = plan.postId;
          } else {
            const postRef = db().collection('socialPosts').doc();
            tx.set(postRef, plan.post);
            postId = postRef.id;
            for (const companion of plan.companionPosts ?? []) {
              const compRef = db().collection('socialPosts').doc();
              tx.set(compRef, companion);
            }
          }
          tx.update(drRef, { status: 'completed', postId, updatedAt: nowIso });
          return postId;
        });
        res.status(200).json({ ok: true, postId: saved });
        return;
      }

      if (pcAction === 'bridge-attach-cover') {
        // Fix 53 part 6: a cover made by a queued job, uploaded with bridge-upload-visual, goes on its article.
        const articleId = String(req.body?.articleId || '').trim();
        const url = String(req.body?.url || '').trim();
        const coverMaker = coverMakerOf(req.body as Record<string, unknown>);
        if (!/^[A-Za-z0-9_-]{2,120}$/.test(articleId)) throw new HttpError(400, 'articleId is required.');
        const artRef = db().doc(`articles/${articleId}`);
        const artSnap = await artRef.get();
        if (!artSnap.exists) throw new HttpError(404, 'Article not found.');
        const art = artSnap.data() as BrandArticle;
        if (!url.startsWith(visualUrlPrefix(activeStorageBucket().name, art.brandId))) {
          throw new HttpError(400, "The cover must be one of this brand's uploaded visuals.");
        }
        if (art.coverImageUrl) {
          res.status(200).json({ ok: true, attached: false, message: 'The article already has a cover.' });
          return;
        }
        await artRef.update({ coverImageUrl: url, coverMaker, updatedAt: nowIso });
        const coverReqRef = db().doc(`designRequests/dr-artcov-${articleId}`);
        if ((await coverReqRef.get()).exists) await coverReqRef.update({ status: 'completed', updatedAt: nowIso });
        res.status(200).json({ ok: true, attached: true });
        return;
      }

      if (req.body?.action === 'bridge-daily-plan') {
        const brandsSnap = await db().collection('brands').where('autoGenerateDailyArticle', '==', true).get();
        const brands = brandsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandProfile, 'id'>) }));
        const existingByBrand = new Map<string, BrandArticle[]>();
        const savedToday = new Set<string>();
        for (const b of brands) {
          if (!b.active) continue;
          const [todaySnap, artsSnap] = await Promise.all([
            db().doc(`articles/${localDailyArticleId(b.id, today)}`).get(),
            db().collection('articles').where('brandId', '==', b.id).get(),
          ]);
          if (todaySnap.exists) savedToday.add(b.id);
          existingByBrand.set(b.id, artsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) })));
        }
        const plan = dailyWriterPlan(brands, existingByBrand, savedToday, nowIso);
        for (const id of plan.noFreshTopic) {
          await recordWriterFailure(id, today, 'No fresh topic: every planned topic was used in the last 60 days. Add topics in Settings.');
        }
        res.status(200).json({ ok: true, istDate: today, briefs: plan.briefs, noFreshTopic: plan.noFreshTopic });
        return;
      }

      if (req.body?.action === 'bridge-writer-failed') {
        const failedBrandId = String(req.body?.brandId || '').trim();
        if (!/^[a-z0-9-]{2,64}$/.test(failedBrandId)) throw new HttpError(400, 'brandId is required.');
        // The mail quotes this: terminal colour warnings removed, cut at a word, with the tool and stage when sent.
        const error = cleanWriterError(String(req.body?.error || 'unknown error').slice(0, 2000));
        await recordWriterFailure(failedBrandId, today, error, {
          tool: cleanWriterTool(req.body?.tool),
          stage: cleanWriterStage(req.body?.stage),
        });
        res.status(200).json({ ok: true });
        return;
      }

      if (req.body?.action === 'bridge-upload-visual') {
        // Fix 53: one animated visual (GIF) or its still (PNG) for today's article, into the brand's visuals folder.
        let checked: ReturnType<typeof checkVisualUpload>;
        try {
          checked = checkVisualUpload(req.body ?? {}, today);
        } catch (err) {
          throw new HttpError(400, err instanceof Error ? err.message : 'Bad visual.');
        }
        const upBrand = await db().doc(`brands/${String(req.body?.brandId)}`).get();
        if (!upBrand.exists) throw new HttpError(404, 'Brand not found.');
        const bucket = activeStorageBucket();
        const downloadToken = randomUUID();
        await bucket.file(checked.path).save(checked.bytes, {
          contentType: checked.contentType,
          resumable: false,
          metadata: { cacheControl: 'public, max-age=31536000', metadata: { firebaseStorageDownloadTokens: downloadToken } },
        });
        res.status(200).json({ ok: true, url: visualDownloadUrl(bucket.name, checked.path, downloadToken) });
        return;
      }

      if (req.body?.action === 'bridge-save-article') {
        const saveBrandId = String(req.body?.brandId || '').trim();
        const brandSnap = saveBrandId ? await db().doc(`brands/${saveBrandId}`).get() : null;
        if (!brandSnap?.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
        if (!brand.active) throw new HttpError(409, `${brand.name} is paused.`);
        const input = {
          title: String(req.body?.title || ''),
          markdown: String(req.body?.markdown || ''),
          kind: String(req.body?.kind || ''),
          targetKeyword: String(req.body?.targetKeyword || ''),
          secondaryKeywords: Array.isArray(req.body?.secondaryKeywords) ? req.body.secondaryKeywords.map(String) : [],
          generatedBy: String(req.body?.generatedBy || ''),
        };
        const refusal = checkLocalArticle(brand, input);
        if (refusal) throw new HttpError(422, refusal);
        const built = buildLocalDailyArticle(brand, input, nowIso);
        // Fix 53: the PC's animated visuals, only from this brand's own visuals folder.
        const motionVisuals = cleanMotionVisuals(req.body?.motionVisuals, visualUrlPrefix(activeStorageBucket().name, brand.id));
        const article = motionVisuals.length ? { ...built, motionVisuals } : built;
        const artRef = db().doc(`articles/${article.id}`);
        const created = await db().runTransaction(async (tx) => {
          if ((await tx.get(artRef)).exists) return false;
          tx.create(artRef, article);
          return true;
        });
        if (!created) throw new HttpError(409, `Today's ${brand.name} article is already saved.`);
        // Fix 53: the cover-only Canva job, tied to this article by id (no captions: never a social post).
        const coverReq = dailyArticleCoverRequest(article, nowIso);
        await db().doc(`designRequests/${coverReq.id}`).set(coverReq);
        res.status(200).json({ ok: true, articleId: article.id, message: `Saved "${article.title}" for approval.` });
        return;
      }
      throw new HttpError(400, 'Unsupported PC writer action.');
    }

    if (req.method === 'POST' && req.body?.action === 'create-bridge-token') {
      // Admins only. The token is returned once; only its hash is stored (deny-all systemSecrets).
      const { user } = await requireAction(req.headers.authorization, 'manage_users');
      const token = newBridgeToken();
      await db().doc('systemSecrets/cliBridge').set({
        tokenHash: hashBridgeToken(token),
        createdAt: new Date().toISOString(),
        createdBy: user.uid,
      });
      res.status(200).json({ ok: true, token });
      return;
    }

    const brandId = String(req.body?.brandId || '');
    if (!brandId) throw new HttpError(400, 'brandId is required.');

    if (req.body?.action === 'sync-public-bio') {
      await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
      const synced = await syncPublicBioDoc(brandId);
      if (!synced) throw new HttpError(404, 'Brand not found.');
      res.status(200).json({ ok: true, ...synced });
      return;
    }

    if (req.body?.action === 'set-shopify-webhook') {
      const { user } = await requireAction(req.headers.authorization, 'manage_connections', brandId);
      const webhookSecret = String(req.body?.webhookSecret || '').trim();
      const shopDomain = String(req.body?.shopDomain || '')
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '');
      if (webhookSecret.length < 8) {
        throw new HttpError(400, 'Shopify webhook signing secret must be at least 8 characters.');
      }
      const now = new Date().toISOString();
      await db().doc(`brands/${brandId}/integrationSecrets/shopify`).set({
        webhookSecret,
        shopDomain,
        updatedAt: now,
        updatedBy: user.uid,
      });
      const summary = {
        connected: true,
        lastFour: webhookSecret.slice(-4),
        shopDomain: shopDomain || undefined,
        updatedAt: now,
      };
      await db().doc(`brands/${brandId}`).set({ shopifyIntegration: summary, updatedAt: now }, { merge: true });
      res.status(200).json({ ok: true, shopifyIntegration: summary });
      return;
    }

    if (req.body?.action === 'set-cms-config') {
      await requireAction(req.headers.authorization, 'manage_connections', brandId);
      const type = String(req.body?.type || '') as WebsiteCmsType;
      if (!['nerdit_firestore', 'github_pages', 'shopify_blog', 'custom_webhook', 'none'].includes(type)) {
        throw new HttpError(400, 'Unsupported Website CMS type.');
      }
      const brandSnap = await db().doc(`brands/${brandId}`).get();
      if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');

      const now = new Date().toISOString();
      const cmsSecretRef = db().doc(`brands/${brandId}/integrationSecrets/websiteCms`);
      const prevCmsSnap = await cmsSecretRef.get();
      const prevTargetKey = prevCmsSnap.exists ? websiteTargetKey(prevCmsSnap.data() as WebsiteCmsSecret) : '';
      if (type === 'none') {
        await cmsSecretRef.delete().catch(() => {});
        await releaseWebsiteTarget(prevTargetKey, brandId);
        await brandSnap.ref.set(
          { websiteCms: { type: 'none', autoCanonical: false, configured: false }, updatedAt: now },
          { merge: true },
        );
        res.status(200).json({ ok: true, websiteCms: { type: 'none', autoCanonical: false, configured: false } });
        return;
      }

      const endpointUrl = String(req.body?.endpointUrl || '').trim();
      const apiKey = String(req.body?.apiKey || '').trim();
      const repo = String(req.body?.repo || '').trim();
      const branch = String(req.body?.branch || 'main').trim() || 'main';
      const postsDir = String(req.body?.postsDir || '_posts').trim() || '_posts';
      const siteUrl = String(req.body?.siteUrl || '').trim();
      const shopDomain = String(req.body?.shopDomain || '')
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '');
      const blogId = String(req.body?.blogId || '').trim();

      if (type === 'nerdit_firestore' && (!endpointUrl.startsWith('https://') || apiKey.length < 12)) {
        throw new HttpError(400, 'NERDIT articleAction HTTPS URL and drafts-only X-Nerdit-Writer-Key are required.');
      }
      if (type === 'github_pages' && (!/^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.test(repo) || apiKey.length < 12)) {
        throw new HttpError(400, 'GitHub repo (owner/repo) and fine-grained PAT token are required.');
      }
      if (type === 'shopify_blog' && (!shopDomain.includes('.') || apiKey.length < 10)) {
        throw new HttpError(400, 'Shopify domain and Admin API access token are required.');
      }
      if (type === 'custom_webhook' && !endpointUrl.startsWith('https://')) {
        throw new HttpError(400, 'Custom CMS webhook URL must start with https://');
      }

      // Fix 52: one website, one brand. Another brand's website target is refused here and again at publish.
      const targetKey = websiteTargetKey({ type: type as WebsiteCmsSecret['type'], endpointUrl, repo, postsDir, shopDomain, blogId });
      const ownerCheck = await checkWebsiteOwner(websiteTargetStore, brandId, targetKey);
      if (!ownerCheck.ok) {
        throw new HttpError(
          409,
          `This website is already connected to ${ownerCheck.ownerBrandIds.join(', ')}. Each brand publishes only to its own website: disconnect it there first.`,
        );
      }
      if (prevTargetKey && prevTargetKey !== targetKey) await releaseWebsiteTarget(prevTargetKey, brandId);

      const secretDoc: WebsiteCmsSecret = {
        type: type as WebsiteCmsSecret['type'],
        ...(endpointUrl ? { endpointUrl } : {}),
        ...(apiKey ? { apiKey } : {}),
        ...(repo ? { repo } : {}),
        ...(branch ? { branch } : {}),
        ...(postsDir ? { postsDir } : {}),
        ...(siteUrl ? { siteUrl } : {}),
        ...(shopDomain ? { shopDomain } : {}),
        ...(blogId ? { blogId } : {}),
        updatedAt: now,
      };
      await db().doc(`brands/${brandId}/integrationSecrets/websiteCms`).set(secretDoc, { merge: true });

      const summary = {
        type,
        autoCanonical: true,
        ...maskCmsSummary(type, secretDoc),
      };
      await brandSnap.ref.set({ websiteCms: summary, updatedAt: now }, { merge: true });
      res.status(200).json({ ok: true, websiteCms: summary });
      return;
    }

    if (req.body?.action === 'set-syndication-config') {
      await requireAction(req.headers.authorization, 'manage_connections', brandId);
      const brandSnap = await db().doc(`brands/${brandId}`).get();
      if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');

      const now = new Date().toISOString();
      const target = String(req.body?.target || '').trim() as ArticleSyndicationTarget;
      const autoCrossPostOnPublish = req.body?.autoCrossPostOnPublish;
      const autoGenerateDailyArticle = req.body?.autoGenerateDailyArticle;
      const dailyArticleTimeIst = typeof req.body?.dailyArticleTimeIst === 'string' ? req.body.dailyArticleTimeIst.trim() : undefined;
      const dailyArticleTopics = Array.isArray(req.body?.dailyArticleTopics)
        ? req.body.dailyArticleTopics.map((t: unknown) => String(t || '').trim()).filter(Boolean)
        : undefined;
      const githubActionsRepo = typeof req.body?.githubActionsRepo === 'string' ? req.body.githubActionsRepo.trim() : undefined;
      const ghToken = typeof req.body?.ghToken === 'string' ? req.body.ghToken.trim() : '';
      const indexNowKey = typeof req.body?.indexNowKey === 'string' ? req.body.indexNowKey.trim() : undefined;

      if (ghToken) {
        await db().doc(`brands/${brandId}/integrationSecrets/githubActions`).set({ ghToken, updatedAt: now }, { merge: true });
      }

      const secretRef = db().doc(`brands/${brandId}/integrationSecrets/syndicationTargets`);
      const existingSecretSnap = await secretRef.get();
      const existingMap = (existingSecretSnap.exists ? existingSecretSnap.data() : {}) as BrandSyndicationSecretsMap;
      const brandData = brandSnap.data() as BrandProfile;
      const nextSummaries: Partial<Record<ArticleSyndicationTarget, SyndicationTargetSummary>> = {
        ...(brandData.syndicationTargets ?? {}),
      };

      if (target) {
        if (!ARTICLE_SYNDICATION_TARGETS.includes(target)) {
          throw new HttpError(400, `Unsupported syndication target: ${target}`);
        }
        const prev = existingMap[target];
        const enabled = req.body?.enabled !== false;
        // Fix 26: switching a site on needs it to be offered to this brand (switching off is always allowed).
        if (enabled && !articleSitesFor(brandData).includes(target)) {
          throw new HttpError(400, `${ARTICLE_SYNDICATION_META[target].label} is not offered to ${brandData.name}.`);
        }
        // Fix 52: "Shared account" (default) or "This brand's own account". Keys typed on a shared row go to the
        // shared account (admins only); the brand's own keys stay saved, unused, until the row is switched back.
        const accountChoice = req.body?.account === 'own' ? true : req.body?.account === 'shared' ? false : prev?.useOwnAccount;
        const typed = accountFieldsFromBody(req.body);
        const source: AccountSource =
          accountChoice === true
            ? 'own'
            : accountChoice === false
              ? 'shared'
              : accountSourceFor({ ...(prev ?? { target, enabled, updatedAt: now }), ...typed });
        const switches = {
          target,
          enabled,
          autoPostOnPublish: req.body?.autoPostOnPublish !== undefined ? Boolean(req.body.autoPostOnPublish) : Boolean(prev?.autoPostOnPublish ?? enabled),
          ...(accountChoice !== undefined ? { useOwnAccount: accountChoice } : {}),
          updatedAt: now,
        };
        const nextSecret: SyndicationTargetSecret =
          source === 'own'
            ? { ...pickAccountFields(prev), ...typed, ...switches }
            : { ...pickAccountFields(prev), ...switches, useOwnAccount: false };
        const sharedTyped = source === 'shared' && Object.keys(typed).length > 0;
        if (sharedTyped) {
          await requireAction(req.headers.authorization, 'manage_users');
          await db().doc(SHARED_ARTICLE_ACCOUNTS_DOC).set({ [target]: { ...typed, target, enabled: true, updatedAt: now } }, { merge: true });
        }
        await secretRef.set({ [target]: nextSecret }, { merge: true });
        nextSummaries[target] = rowSummary(target, nextSecret, await readSharedArticleAccounts());
        if (sharedTyped) await refreshSharedRowSummaries(target, brandId);
      }

      const brandPatch: Record<string, unknown> = {
        syndicationTargets: nextSummaries,
        updatedAt: now,
      };
      if (autoCrossPostOnPublish !== undefined) {
        brandPatch.autoCrossPostOnPublish = Boolean(autoCrossPostOnPublish);
      }
      if (autoGenerateDailyArticle !== undefined) {
        brandPatch.autoGenerateDailyArticle = Boolean(autoGenerateDailyArticle);
      }
      if (dailyArticleTimeIst !== undefined) {
        brandPatch.dailyArticleTimeIst = dailyArticleTimeIst;
      }
      if (dailyArticleTopics !== undefined) {
        brandPatch.dailyArticleTopics = dailyArticleTopics;
      }
      if (githubActionsRepo !== undefined) {
        brandPatch.githubActionsRepo = githubActionsRepo;
      }
      if (indexNowKey !== undefined) {
        brandPatch.indexNowKey = indexNowKey;
      }
      await brandSnap.ref.set(brandPatch, { merge: true });
      res.status(200).json({
        ok: true,
        syndicationTargets: nextSummaries,
        autoCrossPostOnPublish: autoCrossPostOnPublish !== undefined ? Boolean(autoCrossPostOnPublish) : Boolean(brandData.autoCrossPostOnPublish),
        autoGenerateDailyArticle: autoGenerateDailyArticle !== undefined ? Boolean(autoGenerateDailyArticle) : Boolean(brandData.autoGenerateDailyArticle),
        dailyArticleTimeIst: dailyArticleTimeIst !== undefined ? dailyArticleTimeIst : brandData.dailyArticleTimeIst || '10:00',
        dailyArticleTopics: dailyArticleTopics !== undefined ? dailyArticleTopics : brandData.dailyArticleTopics ?? [],
        githubActionsRepo: githubActionsRepo !== undefined ? githubActionsRepo : brandData.githubActionsRepo || '',
        indexNowKey: indexNowKey !== undefined ? indexNowKey : brandData.indexNowKey || '',
      });
      return;
    }

    if (req.body?.action === 'oauth-start-syndication') {
      const { user } = await requireAction(req.headers.authorization, 'manage_connections', brandId);
      const target = String(req.body?.target || '').trim() as SyndicationOAuthTarget;
      if (!['blogger', 'wordpress', 'tumblr'].includes(target)) {
        throw new HttpError(400, 'OAuth Connect supports blogger, wordpress, or tumblr.');
      }
      const brandSnap = await db().doc(`brands/${brandId}`).get();
      if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');

      const now = new Date().toISOString();
      const secretRef = db().doc(`brands/${brandId}/integrationSecrets/syndicationTargets`);
      const existingSnap = await secretRef.get();
      const existingMap = (existingSnap.exists ? existingSnap.data() : {}) as BrandSyndicationSecretsMap;
      const prev = existingMap[target];
      // Fix 52: a shared row connects the shared account (admins only); an own row connects this brand's account.
      const useShared = req.body?.account === 'shared' || (req.body?.account !== 'own' && accountSourceFor(prev) === 'shared');
      const appPrev = useShared ? (await readSharedArticleAccounts())[target] : prev;
      const clientId = String(req.body?.clientId || appPrev?.clientId || '').trim();
      const clientSecret = String(req.body?.clientSecret || appPrev?.clientSecret || '').trim();
      if (!clientId || !clientSecret) {
        throw new HttpError(400, `Save ${target} OAuth Client ID and Client Secret first.`);
      }

      if (useShared) {
        await requireAction(req.headers.authorization, 'manage_users');
        await db().doc(SHARED_ARTICLE_ACCOUNTS_DOC).set({ [target]: { target, enabled: true, clientId, clientSecret, updatedAt: now } }, { merge: true });
      } else await secretRef.set(
        {
          [target]: {
            ...(prev ?? { target, enabled: true, autoPostOnPublish: true }),
            target,
            clientId,
            clientSecret,
            updatedAt: now,
          },
        },
        { merge: true },
      );

      const state = randomBytes(24).toString('hex');
      const callbackUrl = String(req.body?.redirectUri || SYNDICATION_OAUTH_REDIRECT).trim();
      await db().doc(`oauthStates/${state}`).set({
        brandId,
        target,
        shared: useShared,
        redirectUri: callbackUrl,
        uid: user.uid,
        createdAt: now,
      });
      res.status(200).json({
        ok: true,
        url: buildSyndicationOAuthUrl(target, clientId, state, callbackUrl),
      });
      return;
    }

    if (req.body?.action === 'generate-daily-article') {
      // Fix 53: the cloud writes no articles. The PC writer (CLI Bridge) writes the daily article.
      throw new HttpError(410, 'Cloud writing was removed: use the CLI Bridge.');
    }

    if (req.body?.action === 'pc-bridge-status') {
      // Fix 53 part 6: the app reads the PC's own signal, not whether this browser can reach 127.0.0.1.
      await requireAction(req.headers.authorization, 'view_reports', brandId);
      const [sigSnap, cfgSnap] = await Promise.all([
        db().doc('system/pcBridge').get(),
        db().doc('system/pcQueueConfig').get(),
      ]);
      const sig = sigSnap.data() as PcBridgeSignal | undefined;
      const queueCfg = normalizePcQueueConfig(cfgSnap.data());
      res.status(200).json({
        ok: true,
        online: pcSignalFresh(sig?.seenAt),
        seenAt: sig?.seenAt ?? null,
        canvaConnected: sig?.canvaConnected === true,
        providers: sig?.providers ?? [],
        autoQueuePaused: queueCfg.autoQueuePaused,
        pausedBrands: queueCfg.pausedBrands,
      });
      return;
    }

    if (req.body?.action === 'pc-queue-config') {
      const { user } = await requireAction(req.headers.authorization, 'manage_users');
      const queueCfg = normalizePcQueueConfig({
        autoQueuePaused: req.body?.autoQueuePaused === true,
        pausedBrands: req.body?.pausedBrands,
      });
      const updatedAt = new Date().toISOString();
      await db().doc('system/pcQueueConfig').set({
        ...queueCfg,
        updatedAt,
        updatedBy: user.email,
      });
      res.status(200).json({ ok: true, ...queueCfg, updatedAt });
      return;
    }

    if (req.body?.action === 'pc-job-create') {
      // Fix 53 part 6: from a phone or another PC, a button queues a job; the PC claims it with pc-jobs-next.
      const { user } = await requireAction(req.headers.authorization, 'propose_draft', brandId);
      let cleaned: ReturnType<typeof cleanPcJobRequest>;
      const createIso = new Date().toISOString();
      try {
        cleaned = cleanPcJobRequest(String(req.body?.type || ''), req.body?.input);
      } catch (err) {
        throw new HttpError(400, err instanceof Error ? err.message : 'Bad PC job.');
      }
      // The article must be this brand's: a job never touches another brand's article or design request.
      if (cleaned.input.articleId) {
        const artSnap = await db().doc(`articles/${cleaned.input.articleId}`).get();
        if (!artSnap.exists || artSnap.data()?.brandId !== brandId) throw new HttpError(404, 'Article not found for this brand.');
      }
      // One job per article or design request, one write per IST day: the same press twice never makes it twice.
      const jobId =
        pcJobDocId(cleaned.type, cleaned.input, istDayAndTime(createIso)?.dateKey || createIso.slice(0, 10)) ??
        `pcj-${cleaned.type}-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`;
      const ref = db().doc(`pcJobs/${jobId}`);
      const nowIso = new Date().toISOString();
      const job = await db().runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const prev = snap.data() as PcJob | undefined;
        if (prev && (prev.status === 'queued' || prev.status === 'running')) return { ...prev, id: jobId };
        const fresh: Omit<PcJob, 'id'> = {
          type: cleaned.type,
          brandId,
          input: cleaned.input,
          requestedBy: user.uid,
          createdAt: nowIso,
          status: 'queued',
        };
        tx.set(ref, fresh);
        return { ...fresh, id: jobId };
      });
      res.status(200).json({ ok: true, job, message: 'Queued: your PC will do this.' });
      return;
    }

    if (req.body?.action === 'pc-job-get') {
      await requireAction(req.headers.authorization, 'view_reports', brandId);
      const jobId = String(req.body?.jobId || '').trim();
      if (!/^[A-Za-z0-9_-]{4,120}$/.test(jobId)) throw new HttpError(400, 'jobId is required.');
      const snap = await db().doc(`pcJobs/${jobId}`).get();
      if (!snap.exists || snap.data()?.brandId !== brandId) throw new HttpError(404, 'Job not found.');
      res.status(200).json({ ok: true, job: { ...(snap.data() as Omit<PcJob, 'id'>), id: snap.id } });
      return;
    }

    if (req.body?.action === 'bridge-offline-alert') {
      const { user } = await requireAction(req.headers.authorization, 'propose_draft', brandId);
      // Fix 53 part 6: only when the PC's own signal is stale. A phone that cannot reach 127.0.0.1 is not "offline".
      const pcSig = (await db().doc('system/pcBridge').get()).data() as PcBridgeSignal | undefined;
      if (pcSignalFresh(pcSig?.seenAt)) {
        res.status(200).json({ ok: true, sent: false, message: 'The PC is online: the job can be queued.' });
        return;
      }
      const what = String(req.body?.what || 'write content').replace(/[\r\n<>]+/g, ' ').trim().slice(0, 80);
      const brandRef = db().doc(`brands/${brandId}`);
      const nowIso = new Date().toISOString();
      const claim = await db().runTransaction(async (tx) => {
        const snap = await tx.get(brandRef);
        if (!snap.exists) throw new HttpError(404, 'Brand not found.');
        const b = { id: snap.id, ...(snap.data() as Omit<BrandProfile, 'id'>) };
        const c = claimDailyOnce(b.bridgeOfflineAlertSentAt, nowIso);
        if (c.claim) tx.update(brandRef, { bridgeOfflineAlertSentAt: c.dayKey });
        return { ...c, brand: b };
      });
      if (!claim.claim) {
        res.status(200).json({ ok: true, sent: false, message: 'The owner was already told today.' });
        return;
      }
      const sent = await mailOwnerAlert(claim.brand, {
        subject: `${claim.brand.name}: someone tried to write while the CLI Bridge was offline`,
        lines: [
          `${user.displayName || user.email || user.uid} tried to ${what} for ${claim.brand.name}.`,
          `When: ${istDayAndTime(nowIso)?.dateKey} ${istDayAndTime(nowIso)?.hhmm} IST.`,
          'The CLI Bridge on the PC was offline, so nothing was written. It starts by itself when the PC is logged in.',
        ],
      });
      if (!sent) await brandRef.update({ bridgeOfflineAlertSentAt: claim.brand.bridgeOfflineAlertSentAt ?? FieldValue.delete() });
      res.status(200).json({ ok: true, sent, message: sent ? 'The owner was told by mail.' : 'The mail could not be sent.' });
      return;
    }

    if (req.body?.action === 'canva-waiting-alert') {
      // Fix 53 part 5: a Canva job found Canva not connected. ONE mail per IST day, counting every waiting design.
      await requireAction(req.headers.authorization, 'propose_draft', brandId);
      const r = await mailCanvaWaitingOnce(brandId);
      res.status(200).json({ ok: true, ...r, ...(r.sent ? {} : { message: 'The owner was already told today.' }) });
      return;
    }

    if (req.body?.action === 'trigger-github-crosspost') {
      await requireAction(req.headers.authorization, 'publish_article', brandId);
      const brandSnap = await db().doc(`brands/${brandId}`).get();
      if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      const repo = String(req.body?.repo || brand.githubActionsRepo || '').trim();
      const workflows = Array.isArray(req.body?.workflows)
        ? req.body.workflows.map((w: unknown) => String(w || '').trim()).filter(Boolean)
        : ['hashnode-post.yml'];
      if (!/^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/.test(repo)) {
        throw new HttpError(400, 'Configure GitHub Actions repo (owner/repo) first.');
      }
      const ghSecretSnap = await db().doc(`brands/${brandId}/integrationSecrets/githubActions`).get();
      const ghToken = String((ghSecretSnap.data() as { ghToken?: string } | undefined)?.ghToken || process.env.CROSSPOST_GH_TOKEN || '').trim();
      if (!ghToken) {
        throw new HttpError(400, 'Save a GitHub Actions PAT token (repo/workflow write) in Settings → Auto Cross-Posting first.');
      }
      const dispatched: string[] = [];
      for (const wf of workflows) {
        const resWf = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(wf)}/dispatches`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ghToken}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'BrandStudio-CrossPost/1.0',
          },
          body: JSON.stringify({ ref: 'main' }),
        });
        if (resWf.ok) dispatched.push(wf);
      }
      res.status(200).json({
        ok: dispatched.length > 0,
        dispatched,
        message: dispatched.length > 0 ? `Triggered GitHub Actions: ${dispatched.join(', ')}` : 'No GitHub Actions workflows accepted dispatch.',
      });
      return;
    }

    if (req.body?.action === 'syndicate-article') {
      await requireAction(req.headers.authorization, 'publish_article', brandId);
      const articleId = String(req.body?.articleId || '').trim();
      const targetParam = String(req.body?.target || 'all').trim();
      const force = Boolean(req.body?.force);
      if (!articleId) throw new HttpError(400, 'articleId is required.');

      const [brandSnap, articleSnap] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().doc(`articles/${articleId}`).get(),
      ]);
      if (!brandSnap.exists || !articleSnap.exists) throw new HttpError(404, 'Brand or article not found.');

      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      const article = { id: articleSnap.id, ...(articleSnap.data() as Omit<BrandArticle, 'id'>) };
      if (article.brandId !== brandId) throw new HttpError(403, 'Article does not belong to this brand.');
      // Fix 44: copies point at the article's URL, so they wait until the article is live on its website.
      if (!syndicateAllowed(article.status)) throw new HttpError(409, 'Publish to the website first.');
      // Fix 53: new copies need the cover and pictures; updating copies already posted stays allowed.
      const copyRefusal = force ? null : picturesRefusal(article);
      if (copyRefusal) throw new HttpError(409, copyRefusal);

      const deps = await loadCrossPostDeps(brand);
      let requestedTargets: ArticleSyndicationTarget[] = [];
      if (force) {
        // Update all copies: only copies Brand Studio posted on a site that can edit a post in place.
        const editable = updatableTargets(article.syndicationMeta);
        requestedTargets = targetParam === 'all' ? editable : editable.filter((t) => t === targetParam);
      } else if (targetParam === 'all') {
        requestedTargets.push(...apiPostTargets(deps.secretsMap));
        const [liSnap, pinSnap] = await Promise.all([
          db().doc(`brands/${brandId}/socialSecrets/linkedin`).get(),
          db().doc(`brands/${brandId}/socialSecrets/pinterest`).get(),
        ]);
        if (liSnap.exists && (liSnap.data() as { accessToken?: string })?.accessToken && !requestedTargets.includes('linkedin')) {
          requestedTargets.push('linkedin');
        }
        if (
          article.coverImageUrl &&
          pinSnap.exists &&
          (pinSnap.data() as { accessToken?: string })?.accessToken &&
          !requestedTargets.includes('pinterest')
        ) {
          requestedTargets.push('pinterest');
        }
      } else {
        requestedTargets.push(targetParam as ArticleSyndicationTarget);
      }

      if (requestedTargets.length === 0) {
        res.status(200).json({
          ok: true,
          results: [],
          syndicationLinks: article.syndicationLinks ?? {},
          syndicationMeta: article.syndicationMeta ?? {},
          message: force ? 'No posted copies that can be updated in place.' : 'No API syndication targets enabled for this brand yet.',
        });
        return;
      }

      const results = await crossPostArticleTargets(brand, articleSnap.ref, requestedTargets, deps, { force });
      const after = await readArticleDoc(articleSnap.ref);
      const okCount = results.filter((r) => r.ok && !r.skipped).length;
      const failMsgs = results.filter((r) => !r.ok).map((r) => `${r.target}: ${r.message}`);
      res.status(200).json({
        ok: true,
        results,
        status: after.status,
        syndicationLinks: after.syndicationLinks ?? {},
        syndicationMeta: after.syndicationMeta ?? {},
        message:
          okCount > 0
            ? `${force ? 'Updated' : 'Cross-posted to'} ${okCount} site(s).${failMsgs.length ? ` Issues: ${failMsgs.join(' | ')}` : ''}`
            : failMsgs[0] || 'No new cross-posts run.',
      });
      return;
    }

    if (req.body?.action === 'check-article-live') {
      await requireAction(req.headers.authorization, 'publish_article', brandId);
      const articleId = String(req.body?.articleId || '').trim();
      if (!articleId) throw new HttpError(400, 'articleId is required.');
      const [brandSnap, articleSnap] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().doc(`articles/${articleId}`).get(),
      ]);
      if (!brandSnap.exists || !articleSnap.exists) throw new HttpError(404, 'Brand or article not found.');
      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      if ((articleSnap.data() as BrandArticle).brandId !== brandId) throw new HttpError(403, 'Article does not belong to this brand.');
      const outcome = await checkAndCompleteArticleLive(brand, articleSnap.ref);
      const after = await readArticleDoc(articleSnap.ref);
      res.status(200).json({
        ok: true,
        ...outcome,
        syndicationLinks: after.syndicationLinks ?? {},
        syndicationMeta: after.syndicationMeta ?? {},
        liveCheckedAt: after.liveCheckedAt,
        liveCheckResult: after.liveCheckResult,
        message: outcome.live ? 'Live on the website. Copies started.' : `Not live yet: ${outcome.reason}`,
      });
      return;
    }

    if (req.body?.action === 'sync-article-stats') {
      await requireAction(req.headers.authorization, 'view_reports', brandId);
      const articleId = typeof req.body?.articleId === 'string' ? req.body.articleId.trim() : undefined;
      const summary = await syncArticleStatsForBrand(brandId, articleId || undefined);
      res.status(200).json({ ok: true, ...summary });
      return;
    }

    if (req.body?.action === 'email-article-report') {
      await requireAction(req.headers.authorization, 'publish_article', brandId);
      const articleId = typeof req.body?.articleId === 'string' ? req.body.articleId.trim() : '';
      if (!articleId) {
        throw new HttpError(400, 'articleId is required.');
      }
      const [brandSnap, articleSnap, emailSecretSnap] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().doc(`articles/${articleId}`).get(),
        db().doc(`brands/${brandId}/integrationSecrets/reportEmail`).get(),
      ]);
      if (!brandSnap.exists || !articleSnap.exists) {
        throw new HttpError(404, 'Brand or article not found.');
      }
      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      if ((articleSnap.data() as BrandArticle).brandId !== brandId) {
        throw new HttpError(403, 'Article does not belong to this brand.');
      }
      await syncArticleStatsForBrand(brandId, articleId).catch(() => {});
      const freshSnap = await articleSnap.ref.get();
      const article = { id: freshSnap.id, ...(freshSnap.data() as Omit<BrandArticle, 'id'>) };
      const emailCfg = emailSecretSnap.exists ? (emailSecretSnap.data() as ReportEmailSecret) : null;
      const recipients = resolveBrandEmailRecipients(brand, emailCfg);
      const rows = buildArticleCrossPostSiteRows(brand, article);
      const delivery = await deliverArticleCrossPostReportEmail(brand, article, rows, recipients, emailCfg, brandMailQuota(brand));
      if (delivery.status === 'sent') {
        await articleSnap.ref.update({ crossPostReportSentAt: new Date().toISOString() });
      }
      res.status(200).json({
        ok: true,
        delivery,
        rows,
        message:
          delivery.status === 'sent'
            ? `Emailed per-site cross-post & stats report to ${delivery.sentTo.join(', ')}.`
            : delivery.error || 'Report email SMTP is not configured in Settings -> Report emails.',
      });
      return;
    }

    if (req.body?.action === 'generate-daily-post') {
      const { user } = await requireAction(req.headers.authorization, 'propose_draft', brandId);
      const [brandSnap, postsSnap, dReqsSnap, wsSecret, nvidiaApiKey, connectedPlatforms] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().collection('socialPosts').where('brandId', '==', brandId).get(),
        db().collection('designRequests').where('brandId', '==', brandId).get(),
        loadGoogleWorkspaceSecret(brandId),
        loadNvidiaApiKey(),
        loadConnectedGbpPlatforms(brandId),
      ]);
      if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      const existingPosts = postsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }));
      const existingDesignRequests = dReqsSnap.docs.map((d) => d.data() as Pick<DesignRequest, 'topic' | 'targetKeyword' | 'newsSourceUrl'>);
      const built = await buildDailyScheduledPost(brand, existingPosts, {
        geminiApiKey: wsSecret?.geminiApiKey,
        nvidiaApiKey: nvidiaApiKey ?? undefined,
        createdBy: user.uid,
        connectedPlatforms,
        existingDesignRequests,
      });
      if (built.post) {
        await db().doc(`socialPosts/${built.post.id}`).set(built.post);
        res.status(200).json({ ok: true, post: built.post, message: `Generated "${built.post.title}" and scheduled for approval.` });
        return;
      }
      if (built.designRequest) {
        await db().doc(`designRequests/${built.designRequest.id}`).set(built.designRequest);
        res.status(200).json({
          ok: true,
          designRequest: built.designRequest,
          message: `Queued Path A design request "${built.designRequest.topic}" (waiting for PC Canva job).`,
        });
        return;
      }
      throw new HttpError(500, 'Could not build daily post or design request.');
    }

    if (req.body?.action === 'test-dm-permissions') {
      await requireAction(req.headers.authorization, 'manage_connections', brandId);
      const igSnap = await db().doc(`brands/${brandId}/socialSecrets/instagram`).get();
      if (!igSnap.exists) {
        res.status(400).json({ ok: false, message: 'Connect Instagram first before testing DM permissions.' });
        return;
      }
      const igSecret = igSnap.data() as { accessToken?: string; accountId?: string; accountLabel?: string; updatedAt?: string };
      const testRes = await testInstagramCommentPermissions({
        accessToken: igSecret.accessToken || '',
        accountId: igSecret.accountId || '',
        accountLabel: igSecret.accountLabel,
        updatedAt: igSecret.updatedAt || new Date().toISOString(),
      });
      if (testRes.ok) {
        await db().doc(`brands/${brandId}`).update({
          dmPermissionsVerifiedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }
      res.status(testRes.ok ? 200 : 400).json(testRes);
      return;
    }

    if (req.body?.action === 'approve-article') {
      const { user } = await requireAction(req.headers.authorization, 'publish_article', brandId);
      const articleId = String(req.body?.articleId || '').trim();
      if (!articleId) throw new HttpError(400, 'articleId is required.');

      const [brandSnap, articleSnap] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().doc(`articles/${articleId}`).get(),
      ]);
      if (!brandSnap.exists || !articleSnap.exists) throw new HttpError(404, 'Brand or article not found.');

      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      const existing = { id: articleSnap.id, ...(articleSnap.data() as Omit<BrandArticle, 'id'>) };
      if (existing.brandId !== brandId) throw new HttpError(403, 'Article does not belong to this brand.');

      const scheduledOverride = typeof req.body?.scheduledPublishAt === 'string' && req.body.scheduledPublishAt.trim()
        ? req.body.scheduledPublishAt.trim()
        : undefined;
      const nextScheduled = scheduledOverride ?? existing.scheduledPublishAt;
      const article: BrandArticle = { ...existing, ...(nextScheduled ? { scheduledPublishAt: nextScheduled } : {}) };

      const noPictures = picturesRefusal(article);
      if (noPictures) throw new HttpError(409, noPictures);
      const validation = validateArticleAgainstRulebook(article, brand);
      if (validation.hardErrors.length > 0) {
        throw new HttpError(400, validation.hardErrors.join(' '));
      }

      const nowIso = new Date().toISOString();
      let nerditSynced = false;
      let canonicalUrl = article.canonicalUrl;
      if (brand.websiteCms.type === 'nerdit_firestore' && nextScheduled) {
        const secretSnap = await db().doc(`brands/${brand.id}/integrationSecrets/websiteCms`).get();
        const secret = secretSnap.exists ? (secretSnap.data() as WebsiteCmsSecret) : null;
        if (secret) {
          const ownerCheck = await checkWebsiteOwner(websiteTargetStore, brand.id, websiteTargetKey(secret));
          if (!ownerCheck.ok) {
            throw new HttpError(
              409,
              `This website connection belongs to ${ownerCheck.ownerBrandIds.join(', ')}. ${brand.name} articles publish only to ${brand.name}'s own website: fix it in Settings, Website.`,
            );
          }
          const syncRes = await publishArticleViaConnector(brand, article, secret, fetch, nowIso, {
            publishNow: false,
            preferredAt: nextScheduled,
          });
          nerditSynced = true;
          canonicalUrl = syncRes.canonicalUrl;
        }
      }

      await articleSnap.ref.update({
        status: 'approved',
        approvedBy: user.uid,
        ...(nextScheduled ? { scheduledPublishAt: nextScheduled } : {}),
        ...(canonicalUrl ? { canonicalUrl } : {}),
        updatedAt: nowIso,
      });

      res.status(200).json({
        ok: true,
        status: 'approved',
        nerditSynced,
        ...(nextScheduled ? { scheduledPublishAt: nextScheduled } : {}),
        ...(canonicalUrl ? { canonicalUrl } : {}),
        message: nerditSynced
          ? 'Approved and added to NERDIT Admin schedule with the same date.'
          : `Approved "${article.title}".`,
      });
      return;
    }

    if (req.body?.action === 'publish-article') {
      const { user } = await requireAction(req.headers.authorization, 'publish_article', brandId);
      const articleId = String(req.body?.articleId || '').trim();
      if (!articleId) throw new HttpError(400, 'articleId is required.');

      const [brandSnap, articleSnap] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().doc(`articles/${articleId}`).get(),
      ]);
      if (!brandSnap.exists || !articleSnap.exists) throw new HttpError(404, 'Brand or article not found.');

      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      const article = { id: articleSnap.id, ...(articleSnap.data() as Omit<BrandArticle, 'id'>) };
      if (article.brandId !== brandId) throw new HttpError(403, 'Article does not belong to this brand.');

      const outcome = await executePublishArticle(brand, articleSnap, user.uid);
      res.status(200).json(outcome);
      return;
    }

    const waHandled = await handleWhatsAppBrandAction(
      String(req.body?.action || ''),
      brandId,
      (req.body ?? {}) as Record<string, unknown>,
      req.headers.authorization,
    );
    if (waHandled) {
      res.status(waHandled.status).json(waHandled.json);
      return;
    }

    const { user } = await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
    const patchObj = req.body?.patch && typeof req.body.patch === 'object' ? (req.body.patch as Record<string, unknown>) : {};
    await db().doc(`brands/${brandId}`).set({ ...patchObj, updatedAt: new Date().toISOString() }, { merge: true });
    await syncPublicBioDoc(brandId);
    const changedKeys = Object.keys(patchObj)
      .filter((k) => k !== 'updatedAt' && k !== 'createdAt')
      .slice(0, 10);
    if (changedKeys.length > 0) {
      const onlyFbGroups = changedKeys.length === 1 && changedKeys[0] === 'facebookGroups';
      await writeAudit(
        {
          category: 'settings',
          event: onlyFbGroups ? 'brand.facebook_groups_changed' : 'brand.settings_changed',
          label: onlyFbGroups ? 'Facebook groups updated' : 'Brand settings changed',
          result: 'ok',
          brandId,
          targetType: 'brand',
          targetId: brandId,
          details: {
            fields: changedKeys.join(', '),
            ...(onlyFbGroups && Array.isArray(patchObj.facebookGroups) ? { groupCount: patchObj.facebookGroups.length } : {}),
          },
        },
        { actorKind: 'user', actorUid: user.uid, ...(user.email ? { actorEmail: user.email } : {}) },
        requestMeta(req.headers, req.ip),
        'api',
      );
    }
    res.status(200).json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
}));

/** Per-brand social connection, manager approval, and poster manual-queue completion API. */
export const socialApi = onRequest(
  { cors: true, invoker: 'public', timeoutSeconds: 540, memory: '1GiB' },
  withAudit('socialApi', async (req, res) => {
  try {
    const brandId = String(req.body?.brandId || '');
    const action = String(req.body?.action || '');
    if (!brandId) throw new HttpError(400, 'brandId is required.');

    if (action === 'set-connection') {
      const { user } = await requireAction(req.headers.authorization, 'manage_connections', brandId);
      const platform = String(req.body?.platform || '') as SocialPlatform;
      if (!SOCIAL_PLATFORMS.includes(platform)) throw new HttpError(400, 'Invalid social platform.');
      const accessToken = String(req.body?.accessToken || '').trim();
      const accountId = String(req.body?.accountId || '').trim();
      const boardId = req.body?.boardId ? String(req.body.boardId).trim() : '';
      if (accessToken.length < 16 || !accountId) {
        throw new HttpError(400, 'Account ID and full access token are required.');
      }
      if (platform === 'pinterest' && !boardId) {
        throw new HttpError(400, 'Pinterest Board ID is required so pins never land on the wrong board.');
      }

      const secret: SecretPayload = {
        accessToken,
        accountId,
        accountLabel: String(req.body?.accountLabel || accountId),
        ...(req.body?.expiresAt ? { expiresAt: String(req.body.expiresAt) } : {}),
        ...(req.body?.mode ? { mode: req.body.mode } : {}),
        ...(req.body?.boardId ? { boardId: String(req.body.boardId) } : {}),
        ...(req.body?.refreshToken ? { refreshToken: String(req.body.refreshToken) } : {}),
        ...(req.body?.clientId ? { clientId: String(req.body.clientId) } : {}),
        ...(req.body?.clientSecret ? { clientSecret: String(req.body.clientSecret) } : {}),
        ...(req.body?.uploadsPlaylist ? { uploadsPlaylist: String(req.body.uploadsPlaylist) } : {}),
        updatedAt: new Date().toISOString(),
      };
      const summary = maskSecretSummary(platform, secret);
      await db().doc(`brands/${brandId}/socialSecrets/${platform}`).set({ ...secret, updatedBy: user.uid });
      await db().doc(`brands/${brandId}/socialConnectionStatus/${platform}`).set(summary);
      res.status(200).json({ ok: true, summary });
      return;
    }

    if (action === 'disconnect') {
      await requireAction(req.headers.authorization, 'manage_connections', brandId);
      const platform = String(req.body?.platform || '') as SocialPlatform;
      if (!SOCIAL_PLATFORMS.includes(platform)) throw new HttpError(400, 'Invalid social platform.');
      await Promise.all([
        db().doc(`brands/${brandId}/socialSecrets/${platform}`).delete(),
        db().doc(`brands/${brandId}/socialConnectionStatus/${platform}`).set({ platform, connected: false }),
      ]);
      res.status(200).json({ ok: true });
      return;
    }

    if (action === 'publish-now') {
      await requireAction(req.headers.authorization, 'publish_now', brandId);
      const postId = String(req.body?.postId || '');
      const [brandSnap, postSnap] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().doc(`socialPosts/${postId}`).get(),
      ]);
      if (!brandSnap.exists || !postSnap.exists) throw new HttpError(404, 'Brand or post not found.');
      const brand = brandSnap.data() as BrandProfile;
      const post = { id: postSnap.id, ...(postSnap.data() as Omit<SocialPost, 'id'>) };
      if (post.brandId !== brandId) throw new HttpError(403, 'Post does not belong to this brand.');

      const check = validatePublishNowCandidate(post, brand);
      if (!check.ok) throw new HttpError(check.status, check.error);

      const nowIso = new Date().toISOString();
      const summary = await processDuePosts(
        [post],
        async () => brand,
        async (bId, platform) => (await db().doc(`brands/${bId}/socialSecrets/${platform}`).get()).data() as SecretPayload | undefined,
        async (id, patch) => {
          await db().doc(`socialPosts/${id}`).update(patch);
        },
        livePublishAdapter,
        nowIso,
        {
          claimPost: (id, ts) => claimPostTransaction(id, ['scheduled', 'partial', 'failed'], ts),
          saveRefreshedSecret: saveRefreshedSecretDoc,
        },
      );
      if (summary.skippedClaimed > 0) {
        throw new HttpError(409, 'Post is already being published by another run.');
      }
      res.status(200).json({ ok: true, summary });
      return;
    }

    if (action === 'approve-post') {
      const { user } = await requireAction(req.headers.authorization, 'approve_schedule', brandId);
      const postId = String(req.body?.postId || '');
      const [brandSnap, postSnap] = await Promise.all([
        db().doc(`brands/${brandId}`).get(),
        db().doc(`socialPosts/${postId}`).get(),
      ]);
      if (!brandSnap.exists || !postSnap.exists) throw new HttpError(404, 'Brand or post not found.');
      const post = { id: postSnap.id, ...(postSnap.data() as Omit<SocialPost, 'id'>) };
      if (post.brandId !== brandId) throw new HttpError(403, 'Post does not belong to this brand.');

      const outcome = preparePostApproval(
        post,
        brandSnap.data() as BrandProfile,
        user.uid,
        req.body?.scheduledAt,
        req.body?.platforms,
        req.body?.forceManualQueue,
      );
      if (!outcome.ok) throw new HttpError(400, outcome.errors.join(' '));
      await postSnap.ref.update(outcome.patch);
      res.status(200).json({ ok: true, patch: outcome.patch });
      return;
    }

    if (action === 'mark-manual-posted') {
      const { user } = await requireAction(req.headers.authorization, 'manual_post', brandId);
      const postId = String(req.body?.postId || '');
      const postSnap = await db().doc(`socialPosts/${postId}`).get();
      if (!postSnap.exists) throw new HttpError(404, 'Post not found.');
      const post = { id: postSnap.id, ...(postSnap.data() as Omit<SocialPost, 'id'>) };
      if (post.brandId !== brandId) throw new HttpError(403, 'Post does not belong to this brand.');

      const outcome = markManualPostComplete(post, user.uid, req.body?.liveUrl, req.body?.note);
      if (!outcome.ok) throw new HttpError(400, outcome.error);
      await postSnap.ref.update(outcome.patch);
      res.status(200).json({ ok: true, patch: outcome.patch });
      return;
    }

    if (action === 'resolve-started-platform') {
      await requireAction(req.headers.authorization, 'publish_now', brandId);
      const postId = String(req.body?.postId || '');
      const platform = String(req.body?.platform || '') as SocialPlatform;
      const resolution = req.body?.resolution === 'not_posted' || req.body?.resolution === 'mark_posted'
        ? req.body.resolution
        : null;
      if (!SOCIAL_PLATFORMS.includes(platform) || !resolution) {
        throw new HttpError(400, 'Valid platform and resolution (not_posted | mark_posted) are required.');
      }

      const postSnap = await db().doc(`socialPosts/${postId}`).get();
      if (!postSnap.exists) throw new HttpError(404, 'Post not found.');
      const post = { id: postSnap.id, ...(postSnap.data() as Omit<SocialPost, 'id'>) };
      if (post.brandId !== brandId) throw new HttpError(403, 'Post does not belong to this brand.');

      const outcome = resolveStartedPlatformResult(
        post,
        platform,
        resolution,
        req.body?.livePostId ? String(req.body.livePostId) : undefined,
      );
      if (!outcome.ok) throw new HttpError(400, outcome.error);
      await postSnap.ref.update(outcome.patch);
      res.status(200).json({ ok: true, patch: outcome.patch });
      return;
    }

    if (action === 'mark-fb-group-shared') {
      const { user } = await requireAction(req.headers.authorization, 'manual_post', brandId);
      const postId = String(req.body?.postId || '');
      const groupId = String(req.body?.groupId || '').trim();
      const groupName = String(req.body?.groupName || '').trim();
      const shared = req.body?.shared !== false;
      if (!postId || !groupId || (shared && !groupName)) {
        throw new HttpError(400, 'postId, groupId, and groupName are required.');
      }

      const postSnap = await db().doc(`socialPosts/${postId}`).get();
      if (!postSnap.exists) throw new HttpError(404, 'Post not found.');
      const post = { id: postSnap.id, ...(postSnap.data() as Omit<SocialPost, 'id'>) };
      if (post.brandId !== brandId) throw new HttpError(403, 'Post does not belong to this brand.');
      if (post.results?.facebook?.status !== 'posted') {
        throw new HttpError(400, 'Post must be published to Facebook before sharing to groups.');
      }

      const nowIso = new Date().toISOString();
      const prevShares = Array.isArray(post.fbGroupShares) ? post.fbGroupShares : [];
      const filtered = prevShares.filter((s) => s.groupId !== groupId);
      const fbGroupShares = shared
        ? [
            ...filtered,
            {
              groupId,
              groupName: groupName.slice(0, 120),
              sharedAt: nowIso,
              sharedBy: user.uid,
            },
          ]
        : filtered;

      await postSnap.ref.update({ fbGroupShares, updatedAt: nowIso });
      res.status(200).json({ ok: true, fbGroupShares });
      return;
    }

    throw new HttpError(400, `Unsupported action: ${action}`);
  } catch (err) {
    sendError(res, err);
  }
}),
);

/**
 * Fail-closed publisher guard: NEVER mark a scheduled post as `posted` without calling real
 * platform APIs (used in tests and unconfigured fallback).
 */
export const unwiredPublishAdapter: PublishAdapter = {
  async publish(_brand, _post, platform) {
    throw new Error(
      `Live publisher for "${platform}" is not wired yet — refusing to falsely mark post as posted.`,
    );
  },
};

/** Active-hours IST scheduler (every 30 min, 08:00–23:30 IST): cuts overnight reads and memory allocation. */
export const runScheduledSocialPosts = onSchedule(
  { schedule: '0,30 8-23 * * *', timeZone: 'Asia/Kolkata', timeoutSeconds: 540, memory: '512MiB' },
  async () => {
    const startMs = Date.now();
    const nowIso = new Date(startMs).toISOString();

    // 1. Recover any posts stuck in `posting` > 15 minutes as `failed` with an alert (never auto-reposted).
    const stuckSnap = await db()
      .collection('socialPosts')
      .where('status', '==', 'posting')
      .limit(50)
      .get();
    for (const d of stuckSnap.docs) {
      const p = { id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) };
      if (isPostStuckInPosting(p, startMs)) {
        await d.ref.update({
          status: 'failed',
          errorAlert: 'Timed out while posting (>15 min). Inspect results before manually retrying.',
          postingStartedAt: '',
          updatedAt: nowIso,
        });
      }
    }

    // 2. Process due `scheduled` posts with atomic transaction claims and a 7-minute soft time budget.
    const snap = await db()
      .collection('socialPosts')
      .where('status', '==', 'scheduled')
      .where('scheduledAt', '<=', nowIso)
      .limit(20)
      .get();

    const due = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }));
    const runBrandCache = new Map<string, BrandProfile | undefined>();
    const runSecretCache = new Map<string, SecretPayload | undefined>();

    const loadBrandOnce = async (brandId: string): Promise<BrandProfile | undefined> => {
      if (runBrandCache.has(brandId)) return runBrandCache.get(brandId);
      const docSnap = await db().doc(`brands/${brandId}`).get();
      const data = docSnap.exists ? ({ id: docSnap.id, ...(docSnap.data() as Omit<BrandProfile, 'id'>) } as BrandProfile) : undefined;
      runBrandCache.set(brandId, data);
      return data;
    };

    const loadSecretOnce = async (brandId: string, platform: SocialPlatform): Promise<SecretPayload | undefined> => {
      const cacheKey = `${brandId}:${platform}`;
      if (runSecretCache.has(cacheKey)) return runSecretCache.get(cacheKey);
      const docSnap = await db().doc(`brands/${brandId}/socialSecrets/${platform}`).get();
      const data = docSnap.exists ? (docSnap.data() as SecretPayload) : undefined;
      runSecretCache.set(cacheKey, data);
      return data;
    };

    await processDuePosts(
      due,
      loadBrandOnce,
      loadSecretOnce,
      async (postId, patch) => {
        await db().doc(`socialPosts/${postId}`).update(patch);
      },
      livePublishAdapter,
      nowIso,
      {
        claimPost: (id, ts) => claimPostTransaction(id, ['scheduled'], ts),
        saveRefreshedSecret: async (brandId, platform, patch) => {
          const prev = runSecretCache.get(`${brandId}:${platform}`);
          if (prev) runSecretCache.set(`${brandId}:${platform}`, { ...prev, ...patch });
          await saveRefreshedSecretDoc(brandId, platform, patch);
        },
        deadlineMs: startMs + SCHEDULER_BUDGET_MS,
      },
    );

    // 2.5 Comment-to-DM Keyword Automation (runs inside existing 15-min scheduler; zero extra scheduled jobs)
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
      const dmBrandsSnap = await db().collection('brands').where('active', '==', true).get();
      for (const bd of dmBrandsSnap.docs) {
        if (Date.now() >= startMs + SCHEDULER_BUDGET_MS) break;
        const b = { id: bd.id, ...(bd.data() as Omit<BrandProfile, 'id'>) };
        const hasRules = (b.commentAutomationRules ?? []).some((r) => r.active && r.keyword.trim() && r.replyDmText.trim());
        if (!hasRules || b.publishingPaused) continue;
        const igSecret = await loadSecretOnce(b.id, 'instagram');
        if (!igSecret?.accessToken || !igSecret?.accountId) continue;
        try {
          const dmRes = await processInstagramCommentAutomationsForBrand(b, igSecret, {
            getCommentState: async (commentId) => {
              const snap = await db().doc(`brands/${b.id}/dmLog/${commentId}`).get();
              if (!snap.exists) return null;
              const d = snap.data() as { status?: 'sent' | 'failed'; attempts?: number };
              return { status: d.status || 'sent', attempts: d.attempts ?? 1 };
            },
            recordProcessedAndEnquiry: async (comment, rule, dmText, enquiry) => {
              const batch = db().batch();
              batch.set(db().doc(`brands/${b.id}/dmLog/${comment.id}`), {
                commentId: comment.id,
                mediaId: comment.mediaId,
                ruleId: rule.id,
                keyword: rule.keyword,
                dmText,
                status: 'sent',
                sentAt: new Date().toISOString(),
              });
              batch.set(db().doc(`enquiries/${enquiry.id}`), enquiry);
              await batch.commit();
            },
            recordDmFailure: async (comment, rule, errorMsg) => {
              const ref = db().doc(`brands/${b.id}/dmLog/${comment.id}`);
              const prev = await ref.get();
              const prevAttempts = prev.exists ? Number((prev.data() as { attempts?: number })?.attempts ?? 0) : 0;
              await ref.set(
                {
                  commentId: comment.id,
                  mediaId: comment.mediaId,
                  ruleId: rule.id,
                  keyword: rule.keyword,
                  status: 'failed',
                  attempts: prevAttempts + 1,
                  lastError: errorMsg,
                  lastAttemptAt: new Date().toISOString(),
                },
                { merge: true },
              );
            },
          });
          await db().doc(`brands/${b.id}`).update({
            commentAutomationStatus: {
              lastRunAt: nowIso,
              checkedComments: dmRes.checkedComments,
              sentDms: dmRes.sentDms,
              skippedSelf: dmRes.skippedSelf,
              errors: dmRes.errors.slice(0, 10),
            },
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`Comment-to-DM poll failed for ${b.id}:`, msg);
          await db().doc(`brands/${b.id}`).update({
            commentAutomationStatus: {
              lastRunAt: nowIso,
              checkedComments: 0,
              sentDms: 0,
              skippedSelf: 0,
              errors: [msg.slice(0, 180)],
            },
          }).catch(() => {});
        }
      }
    }

    // 2.6 Scheduled Approved Articles -> Auto-publish & cross-post when `scheduledPublishAt <= nowIso`
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
      const approvedArtsSnap = await db().collection('articles').where('status', '==', 'approved').get();
      for (const artDoc of approvedArtsSnap.docs) {
        if (Date.now() >= startMs + SCHEDULER_BUDGET_MS) break;
        const artData = artDoc.data() as BrandArticle;
        if (!artData.scheduledPublishAt || artData.scheduledPublishAt > nowIso) continue;
        // Fix 53: held until its cover and pictures are made; it goes out on the next run after that.
        if (picturesRefusal(artData)) continue;
        const b = await loadBrandOnce(artData.brandId);
        if (!b || !b.active || b.websiteCms.type === 'none') continue;
        try {
          await executePublishArticle(b, artDoc, artData.approvedBy || 'scheduler-articles');
        } catch (err) {
          console.warn(`Scheduled article publish failed for ${artDoc.id}:`, err instanceof Error ? err.message : err);
        }
      }
    }

    // 2.7 Waiting Articles -> Live check (fix 43): each at most once an hour, at most 10 per run, inside the budget.
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
      const waitingSnap = await db().collection('articles').where('status', '==', 'waiting_live').limit(50).get();
      const waiting = waitingSnap.docs.map((d) => ({ ref: d.ref, ...(d.data() as BrandArticle), id: d.id }));
      for (const art of pickLiveChecks(waiting, nowIso)) {
        if (Date.now() >= startMs + SCHEDULER_BUDGET_MS) break;
        const b = await loadBrandOnce(art.brandId);
        if (!b || !b.active) continue;
        try {
          await checkAndCompleteArticleLive(b, art.ref);
        } catch (err) {
          console.warn(`Live check failed for ${art.id}:`, err instanceof Error ? err.message : err);
        }
      }
    }

    // 2.8 Unapproved Due Content -> Email Manager Reminder once per IST day when not approved before scheduled slot
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
      const remindIstDate = istDayAndTime(nowIso)?.dateKey || nowIso.slice(0, 10);
      const [unappArtsSnap, unappPostsSnap, activeBrandsSnap] = await Promise.all([
        db().collection('articles').where('status', 'in', ['proposed', 'draft']).get(),
        db().collection('socialPosts').where('status', '==', 'pending').get(),
        db().collection('brands').where('active', '==', true).get(),
      ]);
      for (const bd of activeBrandsSnap.docs) {
        if (Date.now() >= startMs + SCHEDULER_BUDGET_MS) break;
        const b = { id: bd.id, ...(bd.data() as Omit<BrandProfile, 'id'>) };
        const dueArts = unappArtsSnap.docs.filter((d) => {
          const a = d.data() as BrandArticle;
          if (a.brandId !== b.id || !a.scheduledPublishAt || a.scheduledPublishAt > nowIso) return false;
          const sentDay = a.approvalReminderSentAt ? istDayAndTime(a.approvalReminderSentAt)?.dateKey : undefined;
          return sentDay !== remindIstDate;
        });
        const duePosts = unappPostsSnap.docs.filter((d) => {
          const p = d.data() as SocialPost;
          if (p.brandId !== b.id || !p.scheduledAt || p.scheduledAt > nowIso) return false;
          const sentDay = p.approvalReminderSentAt ? istDayAndTime(p.approvalReminderSentAt)?.dateKey : undefined;
          return sentDay !== remindIstDate;
        });
        if (dueArts.length === 0 && duePosts.length === 0) continue;
        try {
          const emailSnap = await db().doc(`brands/${b.id}/integrationSecrets/reportEmail`).get();
          const emailCfg = emailSnap.exists ? (emailSnap.data() as ReportEmailSecret) : null;
          const recipients = resolveBrandEmailRecipients(b, emailCfg);
          if (!emailCfg || recipients.length === 0) continue;
          const delivery = await deliverApprovalReminderEmail(b, recipients, emailCfg, {
            unapprovedArticles: dueArts.map((d) => {
              const a = d.data() as BrandArticle;
              return { title: a.title, scheduledPublishAt: a.scheduledPublishAt, hasCover: Boolean(a.coverImageUrl) };
            }),
            unapprovedPosts: duePosts.map((d) => {
              const p = d.data() as SocialPost;
              return { title: p.title, format: p.format, scheduledAt: p.scheduledAt };
            }),
          }, brandMailQuota(b));
          if (delivery.status === 'sent') {
            const batch = db().batch();
            for (const d of dueArts) batch.update(d.ref, { approvalReminderSentAt: nowIso });
            for (const d of duePosts) batch.update(d.ref, { approvalReminderSentAt: nowIso });
            await batch.commit();
          }
        } catch (err) {
          console.warn(`Approval reminder email failed for ${b.id}:`, err instanceof Error ? err.message : err);
        }
      }
    }

    // 2.9 PC writer check (fix 53): from 13:00 IST (fix 55), one mail per brand per IST day when today's article is missing.
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
      const dailyBrandsSnap = await db().collection('brands').where('autoGenerateDailyArticle', '==', true).get();
      const today = istDayAndTime(nowIso)?.dateKey || nowIso.slice(0, 10);
      // The mail tells an offline PC apart from a PC that was on: read its last check-in once, only when a mail may go.
      let pcSeenAt: string | undefined | null = null;
      const readPcSeenAt = async () => {
        if (pcSeenAt === null) {
          pcSeenAt = ((await db().doc('system/pcBridge').get()).data() as PcBridgeSignal | undefined)?.seenAt;
        }
        return pcSeenAt ?? undefined;
      };
      for (const bd of dailyBrandsSnap.docs) {
        if (Date.now() >= startMs + SCHEDULER_BUDGET_MS) break;
        const b = { id: bd.id, ...(bd.data() as Omit<BrandProfile, 'id'>) };
        // Cheap checks first: before 13:00 or already mailed today needs no article read.
        if (!offlineMailDue(b, false, nowIso)) continue;
        try {
          const exists = (await db().doc(`articles/${localDailyArticleId(b.id, today)}`).get()).exists;
          if (!offlineMailDue(b, exists, nowIso)) continue;
          const claimed = await db().runTransaction(async (tx) => {
            const snap = await tx.get(bd.ref);
            const c = claimDailyOnce((snap.data() as BrandProfile | undefined)?.bridgeOfflineMailSentAt, nowIso);
            if (c.claim) tx.update(bd.ref, { bridgeOfflineMailSentAt: c.dayKey });
            return c.claim;
          });
          if (!claimed) continue;
          const mailInput = { failure: b.dailyWriterFailure, pcSeenAt: await readPcSeenAt() };
          const sent = await mailOwnerAlert(b, {
            subject: offlineMailSubject(b, mailInput, nowIso),
            lines: offlineMailLines(b, mailInput, nowIso),
          });
          if (!sent) await bd.ref.update({ bridgeOfflineMailSentAt: b.bridgeOfflineMailSentAt ?? FieldValue.delete() });
        } catch (err) {
          console.warn(`PC writer check failed for ${b.id}:`, err instanceof Error ? err.message : err);
        }
      }
    }

    // 2.92 Helper offline (owner 2026-12-14): one mail per IST day when the PC has not checked in for 15 minutes
    // during PC hours. Sent through the first active brand whose owner mail works.
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
      try {
        const sig = (await db().doc('system/pcBridge').get()).data() as PcBridgeSignal | undefined;
        const markRef = db().doc('system/pcOfflineMail');
        const prevDay = (await markRef.get()).data()?.mailSentDay as string | undefined;
        if (pcOfflineMailDue(sig?.seenAt, prevDay, nowIso).send) {
          const claimed = await db().runTransaction(async (tx) => {
            const due = pcOfflineMailDue(sig?.seenAt, (await tx.get(markRef)).data()?.mailSentDay, nowIso);
            if (due.send) tx.set(markRef, { mailSentDay: due.dayKey, seenAt: sig?.seenAt ?? null, updatedAt: nowIso }, { merge: true });
            return due.send;
          });
          if (claimed) {
            const activeSnap = await db().collection('brands').where('active', '==', true).get();
            let sent = false;
            for (const bd of activeSnap.docs) {
              sent = await mailOwnerAlert({ id: bd.id, ...(bd.data() as Omit<BrandProfile, 'id'>) }, pcOfflineMail(sig?.seenAt)).catch(() => false);
              if (sent) break;
            }
            if (!sent) await markRef.set({ mailSentDay: prevDay ?? FieldValue.delete() }, { merge: true });
          }
        }
      } catch (err) {
        console.warn('PC offline check failed:', err instanceof Error ? err.message : err);
      }
    }

    // 2.95 Newsletter chunks (fix 28): the next 50 of each campaign still sending.
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
      await continueNewsletterCampaigns(startMs + SCHEDULER_BUDGET_MS);
    }

    // 3. One-job periodic tasks (once-a-day insights sync & isolated per-brand monthly reports)
    // Only run if sufficient time budget remains before the 540s function limit.
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
      const markerRef = db().doc('systemState/schedulerJobs');
      const nowDate = new Date();
      let doDailyInsights = false;
      let doWeeklyDigest = false;
      let doMonthlyReports = false;
      let prevMonthKey = '';
      let istWeekKey = '';
      let istDateKey = '';
      let schedulerState: PeriodicSchedulerState | undefined;

      await db().runTransaction(async (tx) => {
        const markerSnap = await tx.get(markerRef);
        const state = markerSnap.exists ? (markerSnap.data() as PeriodicSchedulerState) : undefined;
        schedulerState = state;
        const plan = evaluatePeriodicSchedulerTasks(state, nowDate);
        istDateKey = plan.istDateKey;
        istWeekKey = plan.istWeekKey;
        if (plan.runDailyInsights) {
          tx.set(
            markerRef,
            {
              lastDailyInsightsDate: plan.istDateKey,
              updatedAt: new Date().toISOString(),
            },
            { merge: true },
          );
          doDailyInsights = true;
        }
        if (plan.runWeeklyDigest) {
          tx.set(
            markerRef,
            {
              lastWeeklyReportWeek: plan.istWeekKey,
              updatedAt: new Date().toISOString(),
            },
            { merge: true },
          );
          doWeeklyDigest = true;
        }
        if (plan.runMonthlyReports) {
          doMonthlyReports = true;
          prevMonthKey = plan.prevMonthKey;
        }
      });

      if (doDailyInsights) {
        await runInsightsSync(undefined, loadSecretOnce);
        const wsBrandsSnap = await db().collection('brands').where('active', '==', true).get();
        for (const bd of wsBrandsSnap.docs) {
          if (Date.now() >= startMs + SCHEDULER_BUDGET_MS) break;
          const b = { id: bd.id, ...(bd.data() as Omit<BrandProfile, 'id'>) };

          // 3A. The daily article is written by the PC writer (fix 53); step 2.9 mails the owner when it is missing.

          if (!b.googleWorkspace?.connected) continue;
          try {
            if (b.googleWorkspace.autoGenerateFromBriefs && b.googleWorkspace.spreadsheetId) {
              const secret = (await loadGoogleWorkspaceSecret(b.id)) ?? {
                authMode: 'service_account',
                updatedAt: nowIso,
              };
              const token = await resolveGoogleWorkspaceAccessToken(secret, {
                allowServiceAccountFallback: true,
                onSecretRefresh: (patch) => saveRefreshedWorkspaceSecretDoc(b.id, patch),
              });
              await ensureSpreadsheetTabs(token, b.googleWorkspace.spreadsheetId, fetch, secret);
              const readyBriefs = await readReadyBriefsFromSheet(token, b.googleWorkspace.spreadsheetId, fetch);
              if (readyBriefs.length > 0) {
                // Fix 53: no cloud text. Each brief waits for the PC, where the CLI writes captions and Canva makes media.
                const requests = sheetBriefsToDesignRequests(b, readyBriefs, nowIso);
                const batch = db().batch();
                for (const dr of requests) batch.set(db().doc(`designRequests/${dr.id}`), dr, { merge: true });
                await batch.commit();
                await markBriefRowsGenerated(
                  token,
                  b.googleWorkspace.spreadsheetId,
                  readyBriefs.map((r) => r.rowNumber),
                  fetch,
                );
              }
            }
            if (b.googleWorkspace.autoBackupMediaToDrive && b.googleWorkspace.driveFolderId) {
              await runGoogleDriveBackupForBrand(b);
            }
            if (b.googleWorkspace.autoSyncToSheets && b.googleWorkspace.spreadsheetId) {
              await runGoogleSheetsSyncForBrand(b);
            }
          } catch (err) {
            console.warn(`Daily Google Workspace sync failed for ${b.id}:`, err instanceof Error ? err.message : err);
          }
        }
      }
      if (Date.now() < startMs + SCHEDULER_BUDGET_MS) {
        const autoPostBrandsSnap = await db()
          .collection('brands')
          .where('autoGenerateDailyPosts', '==', true)
          .get();
        for (const bd of autoPostBrandsSnap.docs) {
          const b = { id: bd.id, ...(bd.data() as Omit<BrandProfile, 'id'>) };
          if (!b.active || b.publishingPaused) continue;
          try {
            const [pSnap, dSnap] = await Promise.all([
              db().collection('socialPosts').where('brandId', '==', b.id).get(),
              db().collection('designRequests').where('brandId', '==', b.id).get(),
            ]);
            const existingPosts = pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }));
            const alreadyToday =
              existingPosts.some(
                (p) => p.createdBy === 'scheduler-daily-post' && istDayAndTime(p.createdAt)?.dateKey === istDateKey,
              ) ||
              dSnap.docs.some(
                (d) =>
                  String(d.data()?.source || '') === 'daily_post' &&
                  istDayAndTime(String(d.data()?.createdAt || ''))?.dateKey === istDateKey,
              );
            if (!alreadyToday) {
              const [wsSec, nvidiaApiKey, connectedPlatforms] = await Promise.all([
                loadGoogleWorkspaceSecret(b.id),
                loadNvidiaApiKey(),
                loadConnectedGbpPlatforms(b.id),
              ]);
              const existingDesignRequests = dSnap.docs.map((d) => d.data() as Pick<DesignRequest, 'topic' | 'targetKeyword' | 'newsSourceUrl'>);
              const built = await buildDailyScheduledPost(b, existingPosts, {
                geminiApiKey: wsSec?.geminiApiKey,
                nvidiaApiKey: nvidiaApiKey ?? undefined,
                istDateKey,
                connectedPlatforms,
                existingDesignRequests,
              });
              if (built.post) await db().doc(`socialPosts/${built.post.id}`).set(built.post);
              if (built.designRequest) await db().doc(`designRequests/${built.designRequest.id}`).set(built.designRequest);
            }
          } catch (err) {
            console.warn(`Daily social post auto-generation failed for ${b.id}:`, err instanceof Error ? err.message : err);
          }
        }
      }
      if (doMonthlyReports && Date.now() < startMs + SCHEDULER_BUDGET_MS) {
        const brandsSnap = await db().collection('brands').where('active', '==', true).get();
        const activeBrands = brandsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandProfile, 'id'>) }));
        await runIsolatedMonthlyReports(
          activeBrands,
          prevMonthKey,
          istDateKey,
          schedulerState,
          {
            processBrand: async (brand) => {
              if (Date.now() >= startMs + SCHEDULER_BUDGET_MS) {
                throw new Error('Deferred to next run due to 7m scheduler budget.');
              }
              await generateAndPersistMonthlyReport(
                brand,
                prevMonthKey,
                (brand.reportRecipients?.length ?? 0) > 0,
                true,
              );
            },
            markBrandDone: async (brandId, monthKey) => {
              await markerRef.set(
                {
                  monthlyReportsDone: { [brandId]: monthKey },
                  updatedAt: new Date().toISOString(),
                },
                { merge: true },
              );
            },
            markBrandFailure: async (brandId, dateKey, count, stopped, error) => {
              await markerRef.set(
                {
                  monthlyReportsAttempts: {
                    [brandId]: { day: dateKey, count, stopped, lastError: error.slice(0, 300) },
                  },
                  updatedAt: new Date().toISOString(),
                },
                { merge: true },
              );
            },
            onAlert: async (brand, monthKey, error) => {
              const alertId = `report_${brand.id}_${monthKey}_${istDateKey}`;
              await db().doc(`adminAlerts/${alertId}`).set({
                type: 'monthly_report_failed',
                brandId: brand.id,
                brandName: brand.name,
                monthKey,
                istDateKey,
                attempts: 3,
                error: error.slice(0, 500),
                createdAt: new Date().toISOString(),
              });
              console.error(`Monthly report stopped after 3 tries for ${brand.id} (${monthKey}): ${error}`);
            },
            markAllDone: async (monthKey) => {
              await markerRef.set(
                {
                  lastMonthlyReportMonth: monthKey,
                  updatedAt: new Date().toISOString(),
                },
                { merge: true },
              );
            },
            markPausedToday: async (dateKey) => {
              await markerRef.set(
                {
                  monthlyReportsPausedDate: dateKey,
                  updatedAt: new Date().toISOString(),
                },
                { merge: true },
              );
            },
          },
        );
      }
      if (doWeeklyDigest && Date.now() < startMs + SCHEDULER_BUDGET_MS) {
        const weekBrandsSnap = await db().collection('brands').where('active', '==', true).get();
        for (const bd of weekBrandsSnap.docs) {
          const b = { id: bd.id, ...(bd.data() as Omit<BrandProfile, 'id'>) };
          if (!(b.reportRecipients?.length ?? 0)) continue;
          try {
            const [emailSnap, postsSnap, artsSnap, linksSnap, enqSnap, secretsSnap] = await Promise.all([
              db().doc(`brands/${b.id}/integrationSecrets/reportEmail`).get(),
              db().collection('socialPosts').where('brandId', '==', b.id).get(),
              db().collection('articles').where('brandId', '==', b.id).get(),
              db().collection('trackedLinks').where('brandId', '==', b.id).get(),
              db().collection('enquiries').where('brandId', '==', b.id).get(),
              db().collection(`brands/${b.id}/socialSecrets`).get(),
            ]);
            const emailCfg = emailSnap.exists ? (emailSnap.data() as ReportEmailSecret) : null;
            if (!emailCfg || emailCfg.weeklyReportEnabled === false) continue;
            const conns = secretsSnap.docs.map((sd) =>
              maskSecretSummary(sd.id as SocialPlatform, sd.data() as SecretPayload),
            );
            const report7 = computeAttributedReport(
              b,
              7,
              postsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) })),
              artsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) })),
              linksSnap.docs.map((d) => ({ code: d.id, ...(d.data() as Omit<TrackedLink, 'code'>) })),
              enqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enquiry, 'id'>) })),
              conns,
            );
            await sendConfiguredEmail(
              {
                brandId: b.id,
                brandName: b.name,
                to: b.reportRecipients!,
                subject: `${b.name} — Weekly Operations & Traffic Digest (${istWeekKey})`,
                html: renderWeeklyDigestEmailHtml(b, {
                  weekLabel: istWeekKey,
                  postsPublished: report7.postsPublished,
                  articlesPublished: report7.articlesPublished,
                  totalClicks: report7.totalClicks,
                  totalEnquiries: report7.totalEnquiries,
                  aiReferrerClicks: report7.aiReferrerClicks,
                  alerts: report7.alerts,
                }),
              },
              emailCfg,
              fetch,
              { quota: brandMailQuota(b) },
            );
          } catch (err) {
            console.warn(`Weekly digest failed for ${b.id}:`, err instanceof Error ? err.message : err);
          }
        }
      }
    }

    // 3.5 Free-plan usage check (2026-12-15): at most every 6 hours, a few Monitoring reads, alerts admins
    // in the app and by mail before a free limit is passed. Never stops the job if it fails.
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS - 60_000) {
      try {
        const usageMarker = db().doc('platformUsage/latest');
        const claimed = await db().runTransaction(async (tx) => {
          const snap = await tx.get(usageMarker);
          const last = snap.exists ? String(snap.data()?.checkStartedAt || snap.data()?.checkedAt || '') : '';
          if (!usageCheckDue(last || undefined, new Date())) return false;
          tx.set(usageMarker, { checkStartedAt: new Date().toISOString() }, { merge: true });
          return true;
        });
        if (claimed) await runLiveUsageCheck();
      } catch (err) {
        console.warn('Usage check failed:', err instanceof Error ? err.message : err);
      }
      // Daily server use record (2026-12-17): once a day after 1 AM IST, a few more Monitoring reads.
      try {
        const historyMarker = db().doc('platformUsage/history');
        const due = await db().runTransaction(async (tx) => {
          const snap = await tx.get(historyMarker);
          const last = snap.exists ? String(snap.data()?.lastRunDay || '') : '';
          if (!usageHistoryDue(last || undefined, new Date())) return false;
          tx.set(historyMarker, { lastRunDay: istDayKey(new Date()), lastRunAt: new Date().toISOString() }, { merge: true });
          return true;
        });
        if (due) {
          await runLiveUsageHistory();
          await cleanupOldWaMedia().catch((err) => console.warn('waMedia cleanup failed:', err instanceof Error ? err.message : err));
        }
      } catch (err) {
        console.warn('Usage history failed:', err instanceof Error ? err.message : err);
        await db().doc('platformUsage/history').set({ lastError: err instanceof Error ? err.message.slice(0, 200) : 'failed' }, { merge: true }).catch(() => undefined);
      }
    }

    // 4. Post history (Part G, Task 17): every past post and its stats, one page per platform per brand per run,
    // inside the same job and budget. The backfill resumes from a saved cursor; afterwards the last 60 days refresh daily.
    if (Date.now() < startMs + SCHEDULER_BUDGET_MS - 30_000) {
      const histBrands = await db().collection('brands').where('active', '==', true).get();
      for (const bd of histBrands.docs) {
        if (Date.now() >= startMs + SCHEDULER_BUDGET_MS - 30_000) break;
        const stateRef = db().doc(`brands/${bd.id}/meta/historyCursor`);
        try {
          await runPostHistoryStep(bd.id, {
            loadSecret: async (brandId, platform) => (await loadSecretOnce(brandId, platform)) ?? null,
            getState: async () => ((await stateRef.get()).data() as HistoryCursorState | undefined) ?? {},
            setState: async (state) => {
              await stateRef.set(state);
            },
            saveItems: async (items) => {
              const batch = db().batch();
              for (const it of items) batch.set(db().doc(`postHistory/${it.id}`), it);
              await batch.commit();
            },
            onSecretRefresh: async (patch) => {
              await db().doc(`brands/${bd.id}/socialSecrets/youtube`).set(patch, { merge: true });
            },
            deadlineMs: startMs + SCHEDULER_BUDGET_MS,
          });
        } catch (err) {
          console.warn(`Post history step failed for ${bd.id}:`, err instanceof Error ? err.message : err);
        }
      }

      // 4b. What people ask (weekly) and who follows us (monthly), per brand, inside the budget.
      for (const bd of histBrands.docs) {
        if (Date.now() >= startMs + SCHEDULER_BUDGET_MS - 60_000) break;
        try {
          await runAudienceLearningStep(bd.id, String(bd.data().name || ''), new Date().toISOString(), startMs + SCHEDULER_BUDGET_MS - 60_000, loadSecretOnce);
          const [digestSnap, perfSnap, artReadsSnap] = await Promise.all([
            db().doc(`brands/${bd.id}/analyticsReports/mcpDigest`).get(),
            db().doc(`brands/${bd.id}/analyticsReports/mcpPostPerformance`).get(),
            db().doc(`brands/${bd.id}/analyticsReports/mcpArticleReads`).get(),
          ]);
          const brandObj = { id: bd.id, ...(bd.data() as Omit<BrandProfile, 'id'>) };
          const staleOf = (s: FirebaseFirestore.DocumentSnapshot) => {
            const ts = s.exists ? Date.parse(String(s.data()?.generatedAt || '')) : 0;
            return !Number.isFinite(ts) || Date.now() - ts >= 86_400_000;
          };
          if (staleOf(digestSnap)) await rebuildAndSaveMcpDigest(brandObj);
          if (staleOf(perfSnap)) await rebuildAndSavePostPerformanceSummary(bd.id);
          if (staleOf(artReadsSnap)) await rebuildAndSaveArticleReadsSummary(brandObj);
        } catch (err) {
          console.warn(`Audience learning step failed for ${bd.id}:`, err instanceof Error ? err.message : err);
        }
      }

    }
  },
);

/** Public tracked-link redirector (`/l/:code`): ignores preview bots and aggregates one doc per link per day. */
export const trackRedirect = onRequest({ invoker: 'public' }, async (req, res) => {
  const code = String(req.query.code || req.path.split('/').pop() || '').trim();
  if (!code) {
    res.status(400).send('Missing link code.');
    return;
  }
  const linkSnap = await db().doc(`trackedLinks/${code}`).get();
  if (!linkSnap.exists) {
    res.status(404).send('Tracked link not found.');
    return;
  }
  const link = linkSnap.data() as TrackedLink;
  const brand = (await db().doc(`brands/${link.brandId}`).get()).data() as BrandProfile | undefined;
  const { redirectUrl, clickEvent } = resolveTrackedRedirect(link, brand);

  if (!isPreviewBot(String(req.headers['user-agent'] || ''), req.headers)) {
    const nowIso = new Date().toISOString();
    const dailyId = dailyClickDocId(code, nowIso);
    const date = dailyId.slice(code.length + 1);
    const channel = detectReferrerChannel(String(req.headers.referer || req.headers.referrer || ''));
    await Promise.all([
      linkSnap.ref.update({
        clicks: FieldValue.increment(1),
        [`referrerCounts.${channel}`]: FieldValue.increment(1),
      }),
      db()
        .doc(`dailyLinkClicks/${dailyId}`)
        .set(
          {
            brandId: clickEvent.brandId,
            code: clickEvent.code,
            date,
            ...(clickEvent.postId ? { postId: clickEvent.postId } : {}),
            ...(clickEvent.platform ? { platform: clickEvent.platform } : {}),
            clicks: FieldValue.increment(1),
            [`referrerCounts.${channel}`]: FieldValue.increment(1),
            updatedAt: nowIso,
          },
          { merge: true },
        ),
    ]);
  }

  res.redirect(302, redirectUrl);
});

/**
 * Public read-only Link-in-Bio endpoint (`/api/publicBio/:slug` or `?slug=...`):
 * - Serves from 10-minute instance cache (keyed only by normalized slug; ignores `?x=` cache busters)
 * - Misses read a single pre-built `publicBios/{slug}` doc (1 Firestore read max)
 * - Sets `Cache-Control: public, max-age=600, s-maxage=600` on BOTH 200 and 404 responses.
 */
export const publicBio = onRequest({ cors: true, invoker: 'public' }, async (req, res) => {
  try {
    const cleanPath = String(req.path || '').replace(/^\/api\/publicBio\/?/i, '').replace(/^\/+/, '');
    const rawSlug = String(cleanPath || req.query.slug || req.body?.slug || '').trim();
    const slug = toSlug(rawSlug);
    if (!slug) {
      res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
      res.status(400).json({ ok: false, error: 'Brand slug is required.' });
      return;
    }

    const cached = publicBioCache.get(slug);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
      res.status(cached.status).json(cached.body);
      return;
    }

    const bioSnap = await db().doc(`publicBios/${slug}`).get();
    const docData = bioSnap.exists ? (bioSnap.data() as { published?: boolean; bio?: unknown }) : null;

    if (!docData || docData.published !== true || !docData.bio) {
      const notFoundBody = { ok: false, error: 'Brand mini-site not found or not published.' };
      publicBioCache.set(slug, 404, notFoundBody);
      res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
      res.status(404).json(notFoundBody);
      return;
    }

    const okBody = { ok: true, bio: docData.bio };
    publicBioCache.set(slug, 200, okBody);
    res.set('Cache-Control', 'public, max-age=600, s-maxage=600');
    res.status(200).json(okBody);
  } catch (err) {
    sendError(res, err);
  }
});

/** Public Link-in-Bio / website enquiry intake with restricted CORS, honeypot, length caps & IP rate limit. */
export const submitEnquiry = onRequest({ invoker: 'public' }, async (req, res) => {
  try {
    const brandId = String(req.body?.brandId || '').trim();
    const brandSnap = brandId ? await db().doc(`brands/${brandId}`).get() : null;
    const brand = brandSnap?.exists ? (brandSnap.data() as BrandProfile) : undefined;

    if (applyAllowedEnquiryCors(req, res, brand?.website)) return;
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
    if (!brandId) throw new HttpError(400, 'brandId is required.');
    if (!brand) throw new HttpError(404, 'Brand not found.');

    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const rateRef = db().doc(`enquiryRateLimits/${brandId}_${hashClientIp(clientIp)}`);
    const nowMs = Date.now();
    const allowed = await db().runTransaction(async (tx) => {
      const snap = await tx.get(rateRef);
      const resBucket = evaluateRateLimitBucket(
        snap.data() as { windowStartMs: number; count: number } | undefined,
        nowMs,
      );
      if (resBucket.allowed) {
        tx.set(rateRef, resBucket.next);
      }
      return resBucket.allowed;
    });
    if (!allowed) throw new HttpError(429, 'Too many enquiry submissions. Please try again later.');

    const prepared = prepareEnquiryDoc(brand, {
      source: req.body?.source || 'link_in_bio',
      sourcePostId: req.body?.sourcePostId,
      platform: req.body?.platform,
      customerName: String(req.body?.customerName || ''),
      contact: String(req.body?.contact || ''),
      message: String(req.body?.message || ''),
      honeypot: typeof req.body?.website_hp === 'string' ? req.body.website_hp : undefined,
    });
    if (!prepared.ok) throw new HttpError(400, prepared.error);

    const docRef = await db().collection('enquiries').add(prepared.enquiry);
    res.status(200).json({
      ok: true,
      id: docRef.id,
      highIntentAlert: prepared.highIntentAlert,
      matchedKeywords: prepared.enquiry.matchedKeywords,
    });
  } catch (err) {
    sendError(res, err);
  }
});

/** Shopify new-arrival webhook -> verifies X-Shopify-Hmac-Sha256 before creating an idempotent draft post. */
export const shopifyWebhook = onRequest({ invoker: 'public' }, async (req, res) => {
  try {
    const brandId = String(req.query.brandId || '').trim();
    if (!brandId) throw new HttpError(400, 'brandId is required.');

    const [brandSnap, secretSnap] = await Promise.all([
      db().doc(`brands/${brandId}`).get(),
      db().doc(`brands/${brandId}/integrationSecrets/shopify`).get(),
    ]);
    if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');

    const secret = String(secretSnap.data()?.webhookSecret || '');
    const hmacHeader = String(req.headers['x-shopify-hmac-sha256'] || '');
    const rawBody = req.rawBody ?? JSON.stringify(req.body || {});
    if (!verifyShopifyHmac(rawBody, hmacHeader, secret)) {
      throw new HttpError(401, 'Invalid Shopify webhook signature.');
    }

    const product = normalizeShopifyProductPayload(req.body);
    if (!product) throw new HttpError(400, 'Invalid Shopify product payload.');

    const draft = prepareShopifyArrivalPost(product, brandSnap.data() as BrandProfile);
    const postId = `shopify-${brandId}-${toSlug(String(product.id)) || Date.now()}`;
    await db().doc(`socialPosts/${postId}`).set(draft, { merge: true });
    res.status(200).json({ ok: true, postId, status: draft.status });
  } catch (err) {
    sendError(res, err);
  }
});

/** Official Meta WhatsApp Cloud API webhook (GET challenge verify + POST inbound messages & auto-chatbot). */
export const whatsappWebhook = onRequest({ invoker: 'public' }, withAudit('whatsappWebhook', async (req, res) => {
  try {
    const out = await handleWhatsAppWebhookRequest({
      method: req.method,
      query: (req.query ?? {}) as Record<string, unknown>,
      headers: (req.headers ?? {}) as Record<string, unknown>,
      body: req.body,
      rawBody: req.rawBody,
    });
    if (out.rawText !== undefined) {
      res.status(out.status).send(out.rawText);
      return;
    }
    res.status(out.status).json(out.body);
  } catch (err) {
    sendError(res, err);
  }
}));

/** Cloud Brand Studio MCP Server (`https://fv-brand-studio.web.app/api/mcp`) for Claude, Gemini, Codex & Brand Studio. */
export const brandMcp = onRequest({ cors: true, invoker: 'public' }, async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept, Mcp-Session-Id, Mcp-Protocol-Version');
  res.set('Access-Control-Expose-Headers', 'Mcp-Session-Id');
  try {
    const out = await handleBrandMcpRequest({
      method: req.method,
      path: req.path || req.originalUrl,
      query: (req.query ?? {}) as Record<string, unknown>,
      headers: (req.headers ?? {}) as Record<string, unknown>,
      body: req.body,
    });
    if (out.audit) await logMcpAudit(out.audit, req);
    if (out.headers) {
      for (const [k, v] of Object.entries(out.headers)) res.set(k, v);
    }
    if (out.ssePayload !== undefined) {
      res.status(out.status).send(out.ssePayload);
      return;
    }
    if (out.status === 202 || out.status === 204) {
      res.status(out.status).end();
      return;
    }
    res.status(out.status).json(out.body);
  } catch (err) {
    sendError(res, err);
  }
});

/**
 * Team provisioning & workspace bootstrap API:
 * - `bootstrap-first-admin`: claims Admin role ONLY when the `users` collection is empty.
 * - `upsert-user`: Admin-only user creation/role provisioning in Auth + Firestore `users/{uid}`.
 * - `seed-starter-workspace`: Admin-only idempotent starter data seed when `brands` is empty.
 */
export const teamApi = onRequest({ cors: true, invoker: 'public' }, withAudit('teamApi', async (req, res) => {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
    const action = String(req.body?.action || '');

    // Activity log (2026-12-17): the web app reports sign-ins, failed sign-ins and sign-outs.
    const signInOut = await handleSignInAuditAction(action, req);
    if (signInOut) {
      res.status(signInOut.status).json(signInOut.body);
      return;
    }

    // Server use history (2026-12-17): days of one month, months of one year, and all years. Admins only.
    if (action === 'usage-history') {
      await requireAction(req.headers.authorization, 'manage_users');
      const month = /^\d{4}-\d{2}$/.test(String(req.body?.month || '')) ? String(req.body.month) : istDayKey(new Date()).slice(0, 7);
      const year = /^\d{4}$/.test(String(req.body?.year || '')) ? String(req.body.year) : month.slice(0, 4);
      const base = db().collection('platformUsage').doc('history');
      const [meta, daysSnap, monthsSnap, yearsSnap] = await Promise.all([
        base.get(),
        base.collection('days').where('day', '>=', `${month}-01`).where('day', '<=', `${month}-31`).get(),
        base.collection('months').where('key', '>=', `${year}-01`).where('key', '<=', `${year}-12`).get(),
        base.collection('years').get(),
      ]);
      const byKey = <T extends { key?: string; day?: string }>(a: T, b: T) => String(a.day ?? a.key).localeCompare(String(b.day ?? b.key));
      res.status(200).json({
        ok: true,
        month,
        year,
        lastRunAt: meta.exists ? meta.data()?.lastRunAt ?? null : null,
        lastError: meta.exists ? meta.data()?.lastError ?? null : null,
        days: daysSnap.docs.map((d) => d.data() as UsageDayRecord).sort(byKey),
        months: monthsSnap.docs.map((d) => d.data() as UsageRollupRecord).sort(byKey),
        years: yearsSnap.docs.map((d) => d.data() as UsageRollupRecord).sort(byKey),
      });
      return;
    }

    // Admin MCP token for reading system-wide activity logs and server usage reports (2026-12-17).
    if (action === 'admin-mcp-token' || action === 'admin-mcp-rotate-token') {
      const { user: actingAdmin } = await requireAction(req.headers.authorization, 'manage_users');
      const secRef = db().doc('systemSecrets/adminMcp');
      if (action === 'admin-mcp-rotate-token') {
        const mcpToken = `bs_admin_mcp_${randomBytes(20).toString('hex')}`;
        await secRef.set({ mcpToken, updatedAt: new Date().toISOString(), updatedBy: actingAdmin.uid }, { merge: true });
        res.status(200).json({ ok: true, hasToken: true, mcpToken, mcpTokenLastFour: mcpToken.slice(-4) });
        return;
      }
      const secSnap = await secRef.get();
      const mcpToken = String(secSnap.data()?.mcpToken || '').trim();
      res.status(200).json({
        ok: true,
        hasToken: Boolean(mcpToken),
        mcpToken: mcpToken || null,
        mcpTokenLastFour: mcpToken ? mcpToken.slice(-4) : null,
      });
      return;
    }

    // Free-plan usage report (2026-12-15): Admins only.
    if (action === 'usage-report' || action === 'usage-check-now' || action === 'usage-alert-settings') {
      await requireAction(req.headers.authorization, 'manage_users');
      if (action === 'usage-check-now') {
        const out = await runLiveUsageCheck();
        await runLiveUsageHistory().catch((err) => console.warn('Usage history failed:', err instanceof Error ? err.message : err));
        res.status(200).json({ ok: true, report: out.report, alerted: out.alerted.map((s) => s.id), mailsSent: out.mailsSent });
        return;
      }
      if (action === 'usage-alert-settings') {
        const recipients = cleanUsageAlertRecipients(req.body?.recipients);
        if (recipients.length === 0) throw new HttpError(400, 'Add at least one alert email and the brand whose mailbox sends it.');
        await db().doc('platformUsage/settings').set({ recipients, updatedAt: new Date().toISOString() }, { merge: true });
        res.status(200).json({ ok: true, recipients });
        return;
      }
      const [latest, settings, brandsSnap] = await Promise.all([
        db().doc('platformUsage/latest').get(),
        db().doc('platformUsage/settings').get(),
        db().collection('brands').select('name').get(),
      ]);
      const brands = brandsSnap.docs.map((d) => ({ id: d.id, name: String(d.data().name || d.id) }));
      res.status(200).json({
        ok: true,
        report: latest.exists ? latest.data() : null,
        recipients: await usageAlertRecipients(),
        recipientsSaved: settings.exists && cleanUsageAlertRecipients(settings.data()?.recipients).length > 0,
        brands,
      });
      return;
    }

    if (action === 'bootstrap-first-admin') {
      const decoded = await verifyBearerToken(req.headers.authorization);
      const email = decoded.email || String(req.body?.email || '');
      if (!email) throw new HttpError(400, 'Signed-in Firebase account must have an email address.');
      const profile = buildFirstAdminProfile(decoded.uid, email, decoded.name || req.body?.displayName);

      await db().runTransaction(async (tx) => {
        const existingUsers = await tx.get(db().collection('users').limit(1));
        if (!existingUsers.empty) {
          throw new HttpError(409, 'Workspace already has an Admin. Ask an existing Admin to grant access.');
        }
        tx.set(db().doc(`users/${decoded.uid}`), profile);
      });

      res.status(200).json({ ok: true, user: profile });
      return;
    }

    if (action === 'upsert-user') {
      const { user: actingAdmin } = await requireAction(req.headers.authorization, 'manage_users');
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) throw new HttpError(400, 'Valid email is required.');

      let targetUid = String(req.body?.uid || '').trim();
      let authCreated = false;
      const safeName = String(req.body?.displayName || email.split('@')[0]).trim().slice(0, 80);
      if (!targetUid) {
        let existingAuth: { uid: string; emailVerified: boolean } | null = null;
        try {
          const authUser = await getAuth().getUserByEmail(email);
          existingAuth = { uid: authUser.uid, emailVerified: authUser.emailVerified };
        } catch {
          existingAuth = null;
        }

        if (existingAuth) {
          const profileSnap = await db().doc(`users/${existingAuth.uid}`).get();
          if (resolveAuthActionForExistingUser(existingAuth.emailVerified, profileSnap.exists) === 'replace_unverified') {
            await getAuth().deleteUser(existingAuth.uid);
            existingAuth = null;
          } else {
            targetUid = existingAuth.uid;
          }
        }

        if (!existingAuth) {
          const created = await getAuth().createUser({
            email,
            displayName: safeName,
          });
          targetUid = created.uid;
          authCreated = true;
        }
      }

      const existingSnap = await db().doc(`users/${targetUid}`).get();
      const existingCreatedAt = existingSnap.exists ? String(existingSnap.data()?.createdAt || '') : undefined;

      const built = buildUserProfileDoc(
        {
          uid: targetUid,
          email,
          displayName: req.body?.displayName ? String(req.body.displayName) : undefined,
          globalRole: (req.body?.globalRole ?? null) as GlobalRole | null,
          brandRoles: (req.body?.brandRoles ?? {}) as Record<string, BrandScopedRole>,
          status: (req.body?.status ?? 'active') as UserStatus,
        },
        new Date().toISOString(),
        existingCreatedAt,
      );
      if (!built.ok) throw new HttpError(400, built.error);

      const lockoutCheck = assertNotAdminSelfLockout(actingAdmin.uid, built.user);
      if (!lockoutCheck.ok) throw new HttpError(400, lockoutCheck.error);

      await db().doc(`users/${targetUid}`).set(built.user, { merge: true });
      let passwordSetupLink: string | undefined;
      if (authCreated) {
        try {
          passwordSetupLink = await getAuth().generatePasswordResetLink(email);
        } catch {
          // ignore optional password-reset link failures; user can still use Google Sign-In
        }
      }
      res.status(200).json({ ok: true, user: built.user, authCreated, passwordSetupLink });
      return;
    }

    if (action === 'generate-invite-link') {
      await requireAction(req.headers.authorization, 'manage_users');
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) throw new HttpError(400, 'Valid email is required.');
      const link = await getAuth().generatePasswordResetLink(email);
      res.status(200).json({ ok: true, email, passwordSetupLink: link });
      return;
    }

    if (action === 'seed-starter-workspace') {
      await requireAction(req.headers.authorization, 'manage_users');
      const existingBrands = await db().collection('brands').limit(1).get();
      if (!existingBrands.empty) {
        res.status(200).json({ ok: true, seeded: false, message: 'Brands already exist.' });
        return;
      }

      const batch = db().batch();
      for (const brand of SEED_BRANDS) {
        batch.set(db().doc(`brands/${brand.id}`), brand);
        if (brand.linkInBio?.published) {
          batch.set(db().doc(`publicBios/${brand.slug}`), {
            published: true,
            bio: projectPublicBioData(
              brand,
              SEED_TRACKED_LINKS.filter((l) => l.brandId === brand.id && l.showInBio === true),
            ),
            updatedAt: new Date().toISOString(),
          });
        }
      }
      for (const post of SEED_POSTS) batch.set(db().doc(`socialPosts/${post.id}`), post);
      for (const article of SEED_ARTICLES) batch.set(db().doc(`articles/${article.id}`), article);
      for (const link of SEED_TRACKED_LINKS) batch.set(db().doc(`trackedLinks/${link.code}`), link);
      for (const enquiry of SEED_ENQUIRIES) batch.set(db().doc(`enquiries/${enquiry.id}`), enquiry);
      for (const festival of SEED_FESTIVALS) batch.set(db().doc(`festivals/${festival.id}`), festival);
      await batch.commit();

      res.status(200).json({ ok: true, seeded: true });
      return;
    }

    throw new HttpError(400, `Unsupported teamApi action: ${action}`);
  } catch (err) {
    sendError(res, err);
  }
}));

const REPORT_REGEN_COOLDOWN_MS = 5 * 60_000;

/** Part G, Task 18: weekly comment questions from the brand's top 50 past posts; monthly follower audience. */
async function runAudienceLearningStep(
  brandId: string,
  brandName: string,
  nowIso: string,
  deadlineMs: number,
  loadSecret: (bId: string, platform: SocialPlatform) => Promise<SecretPayload | undefined>,
) {
  const metaRef = (id: string) => db().doc(`brands/${brandId}/meta/${id}`);
  const nowMs = Date.parse(nowIso);
  // Task 19: "What our audience likes", rebuilt once a day from every past post into one small doc,
  // so the web app reads 1 doc instead of thousands (egress, see the Sept 2026 bill).
  const learnDoc = (await metaRef('learnReport').get()).data() as { updatedAt?: string } | undefined;
  if (!learnDoc?.updatedAt || nowMs - Date.parse(learnDoc.updatedAt) >= 86_400_000) {
    const hist = await db().collection('postHistory').where('brandId', '==', brandId).limit(5000).get();
    const report = learnFromHistory(
      hist.docs.map((d) => d.data() as HistoryPost),
      { minPosts: 10, brandWords: brandName.toLowerCase().split(/\W+/).filter((w) => w.length >= 3) },
    );
    const slim = (p: HistoryPost & { score: number }) => ({
      platform: p.platform, type: p.type, postedAt: p.postedAt, permalink: p.permalink,
      hook: p.captionHead.split('\n')[0].slice(0, 120), score: p.score, likes: p.likes, comments: p.comments,
    });
    await metaRef('learnReport').set({ ...report, top: report.top.slice(0, 10).map(slim), bottom: report.bottom.slice(0, 5).map(slim), updatedAt: nowIso });
    if (Date.now() >= deadlineMs) return;
  }
  const ask = (await metaRef('askSignals').get()).data() as { updatedAt?: string } | undefined;
  if (!ask?.updatedAt || nowMs - Date.parse(ask.updatedAt) >= 7 * 86_400_000) {
    const top = await db()
      .collection('postHistory')
      .where('brandId', '==', brandId)
      .orderBy('comments', 'desc')
      .limit(50)
      .get();
    const fresh: CommentText[] = [];
    for (const d of top.docs) {
      if (Date.now() >= deadlineMs) return;
      const h = d.data() as HistoryPost;
      if (!h.comments) continue;
      const secret = await loadSecret(brandId, h.platform);
      if (!secret?.accessToken) continue;
      try {
        fresh.push(...(await fetchCommentTexts(h, secret)));
      } catch {
        // one post failing never stops the rest
      }
    }
    const old = ((await metaRef('commentTexts').get()).data() as { rows?: CommentText[] } | undefined)?.rows || [];
    const cutoff = nowMs - 180 * 86_400_000;
    const seen = new Set<string>();
    const rows = [...fresh, ...old]
      .filter((r) => r.text && Date.parse(r.at || nowIso) >= cutoff)
      .filter((r) => {
        const k = `${r.at}|${r.text}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 2000);
    await metaRef('commentTexts').set({ rows, updatedAt: nowIso });
    await metaRef('askSignals').set({ signals: findAskSignals(rows.map((r) => r.text)), commentCount: rows.length, updatedAt: nowIso });
  }
  const aud = (await metaRef('audience').get()).data() as { fetchedAt?: string } | undefined;
  if (!aud?.fetchedAt || nowMs - Date.parse(aud.fetchedAt) >= 30 * 86_400_000) {
    const ig = await loadSecret(brandId, 'instagram');
    await metaRef('audience').set(await fetchAudience({ instagram: ig ?? null }, { nowIso }));
  }
}

async function runInsightsSync(
  brandId?: string,
  cachedSecretLoader?: (bId: string, platform: SocialPlatform) => Promise<SecretPayload | undefined>,
) {
  const thirtyDaysAgoIso = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const snap = brandId
    ? await db()
        .collection('socialPosts')
        .where('brandId', '==', brandId)
        .where('updatedAt', '>=', thirtyDaysAgoIso)
        .orderBy('updatedAt', 'desc')
        .limit(100)
        .get()
    : await db()
        .collection('socialPosts')
        .where('status', 'in', ['posted', 'partial'])
        .where('updatedAt', '>=', thirtyDaysAgoIso)
        .orderBy('updatedAt', 'desc')
        .limit(150)
        .get();

  const posts = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }))
    .filter((p) => p.status === 'posted' || p.status === 'partial');

  const socialSummary = await syncInsightsForPosts(
    posts,
    async (bId, platform) => {
      if (cachedSecretLoader) return (await cachedSecretLoader(bId, platform)) ?? null;
      const secretSnap = await db().doc(`brands/${bId}/socialSecrets/${platform}`).get();
      return secretSnap.exists ? (secretSnap.data() as SecretPayload) : null;
    },
    async (postId, platformInsights, insightsSyncedAt) => {
      // Update ONLY `results.<platform>.insights` and `insightsSyncedAt` so we never
      // overwrite concurrent Publish Now results or bump `updatedAt` forever into the 30d window.
      const patch: Record<string, unknown> = { insightsSyncedAt };
      for (const [platform, metrics] of Object.entries(platformInsights)) {
        if (metrics) patch[`results.${platform}.insights`] = metrics;
      }
      await db().doc(`socialPosts/${postId}`).update(patch);
    },
    {
      onSecretRefresh: saveRefreshedSecretDoc,
    },
  );
  await syncArticleStatsForBrand(brandId).catch((err) => {
    console.warn('Article stats sync warning:', err instanceof Error ? err.message : err);
  });
  return socialSummary;
}

async function generateAndPersistMonthlyReport(
  brand: BrandProfile,
  monthKey: string,
  sendEmail: boolean,
  bypassCooldown = false,
): Promise<{ snapshot: ReportSnapshot; emailError?: string }> {
  const snapshotRef = db().doc(`reportSnapshots/${brand.id}_${monthKey}`);
  if (!bypassCooldown && !sendEmail) {
    const existingSnap = await snapshotRef.get();
    if (existingSnap.exists) {
      const existing = existingSnap.data() as ReportSnapshot;
      const genMs = Date.parse(existing.generatedAt || '');
      if (Number.isFinite(genMs) && Date.now() - genMs < REPORT_REGEN_COOLDOWN_MS) {
        return { snapshot: existing };
      }
    }
  }

  const monthUpper = `${monthKey}~`;
  const [
    scheduledPostsSnap,
    createdPostsSnap,
    articlesSnap,
    dailyClicksSnap,
    createdLinksSnap,
    enquiriesSnap,
    emailConfigSnap,
  ] = await Promise.all([
    db()
      .collection('socialPosts')
      .where('brandId', '==', brand.id)
      .where('scheduledAt', '>=', monthKey)
      .where('scheduledAt', '<', monthUpper)
      .get(),
    db()
      .collection('socialPosts')
      .where('brandId', '==', brand.id)
      .where('createdAt', '>=', monthKey)
      .where('createdAt', '<', monthUpper)
      .get(),
    db()
      .collection('articles')
      .where('brandId', '==', brand.id)
      .where('createdAt', '>=', monthKey)
      .where('createdAt', '<', monthUpper)
      .get(),
    db()
      .collection('dailyLinkClicks')
      .where('brandId', '==', brand.id)
      .where('date', '>=', `${monthKey}-01`)
      .where('date', '<=', `${monthKey}-31`)
      .get(),
    db()
      .collection('trackedLinks')
      .where('brandId', '==', brand.id)
      .where('createdAt', '>=', monthKey)
      .where('createdAt', '<', monthUpper)
      .get(),
    db()
      .collection('enquiries')
      .where('brandId', '==', brand.id)
      .where('createdAt', '>=', monthKey)
      .where('createdAt', '<', monthUpper)
      .get(),
    db().doc(`brands/${brand.id}/integrationSecrets/reportEmail`).get(),
  ]);

  const postsById = new Map<string, SocialPost>();
  for (const d of scheduledPostsSnap.docs) {
    postsById.set(d.id, { id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) });
  }
  for (const d of createdPostsSnap.docs) {
    if (!postsById.has(d.id)) {
      postsById.set(d.id, { id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) });
    }
  }
  const posts = Array.from(postsById.values());
  const articles = articlesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) }));
  const enquiries = enquiriesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enquiry, 'id'>) }));

  // Aggregate exact clicks that occurred inside monthKey from dailyLinkClicks; include newly created links cleanly.
  const clicksByCode = new Map<string, TrackedLink>();
  for (const d of createdLinksSnap.docs) {
    const data = d.data() as Omit<TrackedLink, 'code'>;
    clicksByCode.set(d.id, { code: d.id, ...data, clicks: 0 });
  }
  for (const d of dailyClicksSnap.docs) {
    const row = d.data() as { code?: string; brandId?: string; postId?: string; platform?: SocialPlatform; clicks?: number };
    const code = String(row.code || d.id.split('_')[0] || '');
    if (!code) continue;
    const prev = clicksByCode.get(code);
    const added = typeof row.clicks === 'number' ? row.clicks : 0;
    if (prev) {
      prev.clicks += added;
    } else {
      clicksByCode.set(code, {
        code,
        brandId: brand.id,
        label: code,
        postId: row.postId,
        platform: row.platform,
        targetType: 'url',
        destinationUrl: brand.website || '',
        utmCampaign: '',
        clicks: added,
        createdAt: `${monthKey}-01T00:00:00Z`,
      });
    }
  }
  const links = Array.from(clicksByCode.values());

  const snapshot = buildMonthlyReportSnapshot(brand, monthKey, posts, articles, links, enquiries);
  let emailError: string | undefined;

  if (sendEmail) {
    const emailConfig = emailConfigSnap.exists ? (emailConfigSnap.data() as ReportEmailSecret) : null;
    const delivery = await deliverReportEmail(
      brand,
      snapshot,
      brand.reportRecipients ?? [],
      emailConfig,
      brandMailQuota(brand),
    );
    snapshot.emailStatus = delivery.status;
    if (delivery.sentTo.length > 0) snapshot.emailedTo = delivery.sentTo;
    emailError = delivery.error;
  }

  await snapshotRef.set(snapshot, { merge: true });
  if (brand.googleWorkspace?.connected && brand.googleWorkspace.spreadsheetId && brand.googleWorkspace.autoSyncToSheets) {
    try {
      await runGoogleSheetsSyncForBrand(brand);
    } catch (err) {
      console.warn(`Auto-sync to Google Sheets failed for ${brand.id}:`, err instanceof Error ? err.message : err);
    }
  }
  return { snapshot, emailError };
}

/** Returns `['google_business']` when GBP has an active accessToken stored for the brand. */
async function loadConnectedGbpPlatforms(brandId: string): Promise<SocialPlatform[]> {
  const gbpSnap = await db().doc(`brands/${brandId}/socialSecrets/google_business`).get();
  const data = gbpSnap.exists ? (gbpSnap.data() as { accessToken?: string } | undefined) : undefined;
  return data?.accessToken ? ['google_business'] : [];
}

/** Reads optional shared NVIDIA NIM free-tier key from `systemSecrets/nvidia`. */
async function loadNvidiaApiKey(): Promise<string | null> {
  const snap = await db().doc('systemSecrets/nvidia').get();
  if (!snap.exists) return null;
  const key = String((snap.data() as { apiKey?: string } | undefined)?.apiKey || '').trim();
  return key || null;
}

async function loadGoogleWorkspaceSecret(brandId: string): Promise<GoogleWorkspaceSecret | null> {
  const [wsSnap, ytSnap] = await Promise.all([
    db().doc(`brands/${brandId}/integrationSecrets/googleWorkspace`).get(),
    db().doc(`brands/${brandId}/socialSecrets/youtube`).get(),
  ]);
  if (!wsSnap.exists && !ytSnap.exists) return null;
  const ws = wsSnap.exists ? (wsSnap.data() as Partial<GoogleWorkspaceSecret>) : {};
  const yt = ytSnap.exists ? (ytSnap.data() as Partial<SecretPayload>) : {};
  if (!ws.accessToken && !ws.refreshToken && !ws.geminiApiKey) return null;
  return {
    accessToken: ws.accessToken,
    refreshToken: ws.refreshToken,
    clientId: ws.clientId || yt.clientId,
    clientSecret: ws.clientSecret || yt.clientSecret,
    expiresAt: ws.expiresAt,
    geminiApiKey: ws.geminiApiKey,
    updatedAt: ws.updatedAt || new Date().toISOString(),
  };
}

async function saveRefreshedWorkspaceSecretDoc(
  brandId: string,
  patch: Partial<GoogleWorkspaceSecret>,
): Promise<void> {
  await db().doc(`brands/${brandId}/integrationSecrets/googleWorkspace`).set(patch, { merge: true });
}

/** Shared website publisher + IndexNow ping + API cross-posting + Pinterest/LinkedIn/FB promo teaser creator. */
async function mergeSyndicationTargetSecret(
  brandId: string,
  target: ArticleSyndicationTarget,
  patch: Partial<SyndicationTargetSecret>,
  source: AccountSource = 'own',
) {
  if (source === 'shared') {
    // Fix 52: a refreshed token of the shared account goes back to the shared account, never into a brand's row.
    await db().doc(SHARED_ARTICLE_ACCOUNTS_DOC).set({ [target]: { ...sharedAccountPatch(patch), target } }, { merge: true });
    return;
  }
  const secretRef = db().doc(`brands/${brandId}/integrationSecrets/syndicationTargets`);
  const snap = await secretRef.get();
  const existingMap = (snap.exists ? snap.data() : {}) as BrandSyndicationSecretsMap;
  const prev = existingMap[target] ?? {
    target,
    enabled: true,
    autoPostOnPublish: true,
    updatedAt: new Date().toISOString(),
  };
  const merged: SyndicationTargetSecret = {
    ...prev,
    ...patch,
    target,
    updatedAt: patch.updatedAt || new Date().toISOString(),
  };
  await secretRef.set({ [target]: merged }, { merge: true });
  await db().doc(`brands/${brandId}`).set(
    {
      syndicationTargets: { [target]: rowSummary(target, merged, await readSharedArticleAccounts()) },
      updatedAt: merged.updatedAt,
    },
    { merge: true },
  );
  return;
}

/** Routes article syndication through `syndicationTargets` or connected `socialSecrets` (`linkedin` / `pinterest`). */
async function syndicateOneTargetWithSocialFallback(
  brand: BrandProfile,
  article: BrandArticle,
  t: ArticleSyndicationTarget,
  secretsMap: BrandSyndicationSecretsMap,
  googleSecret: GoogleWorkspaceSecret | null,
  githubToken?: string,
  accountSource: AccountSource = 'own',
): Promise<SyndicationExecutionResult> {
  if ((t === 'linkedin' || t === 'pinterest') && !secretsMap[t]?.apiKey && !secretsMap[t]?.accessToken) {
    const socialSnap = await db().doc(`brands/${brand.id}/socialSecrets/${t}`).get();
    const socialSecret = socialSnap.exists ? (socialSnap.data() as SecretPayload) : null;
    if (!socialSecret?.accessToken) {
      throw new Error(`Connect ${t} under Settings → Connected accounts first.`);
    }
    if (t === 'pinterest' && !article.coverImageUrl) {
      throw new Error('Pinterest Pin requires a cover image on the article first.');
    }
    const kit = buildArticleSyndicationKit(article, brand, t);
    const nowIso = new Date().toISOString();
    const synthPost: SocialPost = {
      id: `art-syn-${article.id}-${t}`,
      brandId: brand.id,
      title: article.title,
      format: 'feed',
      status: 'scheduled',
      platforms: [t],
      mediaUrls: article.coverImageUrl ? [article.coverImageUrl] : [],
      searchKeyword: article.targetKeyword,
      instagramCaption: `${article.title}\n\n${kit.summary}\n\n${kit.trackedUrl}`,
      facebookText: `${article.title}\n\n${kit.summary}\n\n${kit.trackedUrl}`,
      linkedinText: `${article.title}\n\n${kit.summary}\n\nRead full guide: ${kit.trackedUrl}`,
      pinterestTitle: article.title.slice(0, 100),
      pinterestText: `${kit.summary} — ${kit.trackedUrl}`.slice(0, 495),
      url: kit.trackedUrl,
      results: {},
      createdBy: article.approvedBy || article.createdBy,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const pub = await livePublishAdapter.publish(brand, synthPost, t, socialSecret);
    const liveUrl = pub.postUrl || kit.trackedUrl;
    return {
      target: t,
      ok: true,
      url: liveUrl,
      message: `Cross-posted directly to connected ${t} account.`,
    };
  }
  return syndicateArticleToTarget(brand, article, t, secretsMap[t], {
    googleWorkspaceSecret: googleSecret,
    githubToken,
    onGoogleRefresh: (patch) => saveRefreshedWorkspaceSecretDoc(brand.id, patch),
    onTargetRefresh: (patch) => mergeSyndicationTargetSecret(brand.id, t, patch, accountSource),
  });
}

/** How copies of this brand's articles are posted, claimed and recorded (fixes 44, 47). */
interface CrossPostDeps {
  /** Fix 52: per site, the brand's own account or the shared one (see `effectiveSecretsMap`). */
  secretsMap: BrandSyndicationSecretsMap;
  accountSources: Partial<Record<ArticleSyndicationTarget, AccountSource>>;
  googleSecret: GoogleWorkspaceSecret | null;
  ghToken: string;
  /** NERDIT's copy list, for NerdIT articles; null where the article's own `syndicationMeta` is the only list. */
  nerdit: ReturnType<typeof nerditCopyClient> | null;
}

async function loadCrossPostDeps(brand: BrandProfile): Promise<CrossPostDeps> {
  const [synSecretSnap, ghSecretSnap, cmsSnap, sharedMap] = await Promise.all([
    db().doc(`brands/${brand.id}/integrationSecrets/syndicationTargets`).get(),
    db().doc(`brands/${brand.id}/integrationSecrets/githubActions`).get(),
    db().doc(`brands/${brand.id}/integrationSecrets/websiteCms`).get(),
    readSharedArticleAccounts(),
  ]);
  const effective = effectiveSecretsMap((synSecretSnap.exists ? synSecretSnap.data() : {}) as BrandSyndicationSecretsMap, sharedMap);
  let nerdit: CrossPostDeps['nerdit'] = null;
  if (brand.websiteCms.type === 'nerdit_firestore') {
    const cms = cmsSnap.exists ? (cmsSnap.data() as WebsiteCmsSecret) : null;
    const endpoint = (cms?.endpointUrl || brand.websiteCms.endpointUrl || '').trim();
    const key = (cms?.apiKey || '').trim();
    if (!endpoint.startsWith('https://') || !key) {
      throw new HttpError(400, 'Copies of NerdIT articles need the NERDIT articleAction URL and writer key in Settings → Website.');
    }
    nerdit = nerditCopyClient(endpoint, key);
  }
  return {
    // Fix 26: a site this brand is not offered (Telegraph, Medium; developer sites for non-tech brands) never posts.
    secretsMap: offeredSecretsMap(brand, effective.map) as BrandSyndicationSecretsMap,
    accountSources: offeredSecretsMap(brand, effective.sources),
    googleSecret: await loadGoogleWorkspaceSecret(brand.id),
    ghToken: String((ghSecretSnap.data() as { ghToken?: string } | undefined)?.ghToken || process.env.CROSSPOST_GH_TOKEN || '').trim(),
    nerdit,
  };
}

type SyndicationMetaEntry = NonNullable<NonNullable<BrandArticle['syndicationMeta']>[ArticleSyndicationTarget]>;

async function readArticleDoc(ref: FirebaseFirestore.DocumentReference): Promise<BrandArticle> {
  const snap = await ref.get();
  return { id: snap.id, ...(snap.data() as Omit<BrandArticle, 'id'>) };
}

/**
 * Posts each site once through `crossPostSite` (fixes 44, 47): the claim on the article's own `syndicationMeta` is a
 * Firestore transaction, and NerdIT articles are also claimed on NERDIT's list. Writes use field paths, so other
 * sites' entries and each site's media cache stay as they are.
 */
async function crossPostArticleTargets(
  brand: BrandProfile,
  articleRef: FirebaseFirestore.DocumentReference,
  targets: readonly ArticleSyndicationTarget[],
  deps: CrossPostDeps,
  o: { force?: boolean } = {},
): Promise<SyndicationExecutionResult[]> {
  const results: SyndicationExecutionResult[] = [];
  for (const t of targets) {
    const article = await readArticleDoc(articleRef);
    const prev = article.syndicationMeta?.[t];
    const edit = Boolean(o.force && prev?.status === 'posted' && prev.externalId);
    const field = (name: string) => `syndicationMeta.${t}.${name}`;
    let before: SyndicationMetaEntry | undefined;
    const r = await crossPostSite<SyndicationExecutionResult>({
      target: t,
      slug: article.slug || toSlug(article.title),
      edit,
      ...(prev?.url ? { prevUrl: prev.url } : {}),
      ...(article.syndicationLinks?.[t] ? { legacyUrl: article.syndicationLinks[t] } : {}),
      nerdit: deps.nerdit,
      post: () =>
        syndicateOneTargetWithSocialFallback(brand, article, t, deps.secretsMap, deps.googleSecret, deps.ghToken, deps.accountSources[t]),
      local: {
        claim: (asEdit) => {
          const nowIso = new Date().toISOString();
          return db().runTransaction(async (tx): Promise<ClaimResult> => {
            const s = await tx.get(articleRef);
            before = (s.data() as BrandArticle | undefined)?.syndicationMeta?.[t];
            const c = claimMetaSite(before, nowIso, { force: asEdit });
            if ('skip' in c) return { ok: false, reason: c.skip, ...(c.url ? { url: c.url } : {}) };
            tx.update(articleRef, { [field('status')]: 'posting', [field('claimedAt')]: nowIso, [field('updatedAt')]: nowIso });
            return { ok: true };
          });
        },
        restore: async () => {
          await articleRef.update(
            before
              ? {
                  [field('status')]: before.status ?? FieldValue.delete(),
                  [field('claimedAt')]: before.claimedAt ?? FieldValue.delete(),
                  [field('updatedAt')]: before.updatedAt ?? FieldValue.delete(),
                }
              : { [`syndicationMeta.${t}`]: FieldValue.delete() },
          );
        },
        posted: async (res) => {
          const ts = new Date().toISOString();
          await articleRef.update({
            [`syndicationLinks.${t}`]: res.url,
            [field('status')]: 'posted',
            [field('url')]: res.url,
            ...(res.externalId ? { [field('externalId')]: res.externalId } : {}),
            [field('postedAt')]: prev?.postedAt || ts,
            [field('error')]: '',
            [field('claimedAt')]: FieldValue.delete(),
            ...(res.mediaCache ? { [field('media')]: res.mediaCache } : {}),
            [field('updatedAt')]: ts,
          });
        },
        failed: async (message, keepPosted) => {
          await articleRef.update({
            ...(keepPosted ? {} : { [field('status')]: siteFailureStatus(t, message) }),
            [field('error')]: message,
            [field('updatedAt')]: new Date().toISOString(),
          });
        },
        note: async (message) => {
          await articleRef.update({ [field('error')]: message });
        },
      },
    });
    const outcome: SyndicationExecutionResult = { ...r, message: r.message ?? '' };
    if (outcome.secretPatch) await mergeSyndicationTargetSecret(brand.id, t, outcome.secretPatch, deps.accountSources[t]);
    results.push(outcome);
  }

  if (results.some((r) => r.ok && r.url && !r.skipped)) {
    const fresh = await readArticleDoc(articleRef);
    if (fresh.status === 'published_site') {
      await articleRef.update({ status: 'syndicated', updatedAt: new Date().toISOString() });
    }
  }
  return results;
}

/** Sites the Local Poster posts in the owner's Chrome (some are not API targets, so plain names). */
const LOCAL_CHROME_TARGETS: readonly string[] = ['medium', 'substack', 'dailydev', 'pinterest', 'linkedin'];

/**
 * The live check passed (fix 43): move `waiting_live` to `published_site` once (a transaction, so two checks at the
 * same time do it once), then everything that uses the live URL: IndexNow, auto cross-posting, Local Poster rows,
 * the email report and the promo post.
 */
async function completeArticleGoLive(
  brand: BrandProfile,
  articleRef: FirebaseFirestore.DocumentReference,
  liveReason: string,
): Promise<{ moved: boolean; syndicationResults: SyndicationExecutionResult[]; promoPostId?: string }> {
  const nowIso = new Date().toISOString();
  const moved = await db().runTransaction(async (tx) => {
    const s = await tx.get(articleRef);
    if ((s.data() as BrandArticle | undefined)?.status !== 'waiting_live') return false;
    tx.update(articleRef, { status: 'published_site', liveCheckedAt: nowIso, liveCheckResult: liveReason, updatedAt: nowIso });
    return true;
  });
  if (!moved) return { moved: false, syndicationResults: [] };

  let article = await readArticleDoc(articleRef);
  const liveUrl = article.canonicalUrl || '';
  if (brand.indexNowKey && liveUrl && brand.websiteCms.type !== 'nerdit_firestore') {
    await pingIndexNow(liveUrl, brand.indexNowKey).catch(() => {});
  }

  let syndicationResults: SyndicationExecutionResult[] = [];
  if (brand.autoCrossPostOnPublish) {
    try {
      const deps = await loadCrossPostDeps(brand);
      const onPublish = apiPostTargets(deps.secretsMap, { onPublish: true });
      const targets = filterSupportedArticleTargets(brand.articleTargets).filter((t) => onPublish.includes(t));
      syndicationResults = await crossPostArticleTargets(brand, articleRef, targets, deps);
    } catch (err) {
      console.warn(`Auto cross-post failed for ${article.id}:`, err instanceof Error ? err.message : err);
    }
    article = await readArticleDoc(articleRef);
    const markers: Record<string, string> = {};
    const offered = articleSitesFor(brand);
    for (const t of filterSupportedArticleTargets(brand.articleTargets).filter((x) => offered.includes(x))) {
      if (LOCAL_CHROME_TARGETS.includes(t) && !article.syndicationLinks?.[t] && !article.syndicationMeta?.[t]?.status) {
        markers[`syndicationMeta.${t}.status`] = 'pending_local_chrome';
        markers[`syndicationMeta.${t}.updatedAt`] = nowIso;
      }
    }
    if (Object.keys(markers).length > 0) {
      await articleRef.update(markers);
      article = await readArticleDoc(articleRef);
    }
  }

  // Per-site cross-post report to the brand's report email.
  try {
    const emailSnap = await db().doc(`brands/${brand.id}/integrationSecrets/reportEmail`).get();
    const emailCfg = emailSnap.exists ? (emailSnap.data() as ReportEmailSecret) : null;
    const recipients = resolveBrandEmailRecipients(brand, emailCfg);
    if (emailCfg && recipients.length > 0) {
      const rows = buildArticleCrossPostSiteRows(brand, article);
      const delivery = await deliverArticleCrossPostReportEmail(brand, article, rows, recipients, emailCfg, brandMailQuota(brand));
      if (delivery.status === 'sent') {
        await articleRef.update({ crossPostReportSentAt: new Date().toISOString() });
      }
    }
  } catch (err) {
    console.warn(`Article cross-post email report failed for ${article.id}:`, err instanceof Error ? err.message : err);
  }

  let promoPostId: string | undefined;
  const candidatePromoId = `post-art-${article.id}`;
  const promoRef = db().doc(`socialPosts/${candidatePromoId}`);
  const existingPromo = await promoRef.get();
  if (!existingPromo.exists && liveUrl) {
    const pinEnabled = Boolean(article.coverImageUrl && brand.autoQueueArticlePinterest !== false);
    const gbpAllowed = brand.creative.rulebook.platforms?.google_business?.enabled !== false;
    const gbpConnected = gbpAllowed && (await loadConnectedGbpPlatforms(brand.id)).includes('google_business');
    const promoPlatforms: SocialPlatform[] = [
      ...(pinEnabled ? (['linkedin', 'facebook', 'pinterest'] as SocialPlatform[]) : (['linkedin', 'facebook'] as SocialPlatform[])),
      ...(gbpConnected ? (['google_business'] as SocialPlatform[]) : []),
    ];
    const promo: Omit<SocialPost, 'id'> = {
      brandId: brand.id,
      title: `Article: ${article.title}`,
      format: 'feed',
      status: 'pending',
      platforms: promoPlatforms,
      searchKeyword: article.targetKeyword,
      ...(article.coverImageUrl ? { imageAltTexts: [`${article.title} — ${article.targetKeyword}`] } : {}),
      instagramCaption: `${article.title}\n\nRead full guide: ${liveUrl}`,
      facebookText: `${article.title}\n\nRead full guide at ${liveUrl}`,
      linkedinText: `${article.title} — practical guide on ${brand.name}.\n\n${liveUrl}`,
      ...(gbpConnected
        ? {
            googleBusinessText: `${article.title} — practical guide on ${brand.name}.\n\nRead full guide: ${liveUrl}`.slice(0, 1500),
          }
        : {}),
      ...(pinEnabled
        ? {
            pinterestTitle: article.title.slice(0, 100),
            pinterestText: `${article.title} (${article.targetKeyword}). Read the complete guide at ${liveUrl}`,
          }
        : {}),
      firstComment: `Full guide with examples: ${liveUrl}`,
      mediaUrls: article.coverImageUrl ? [article.coverImageUrl] : [],
      url: liveUrl,
      rulebookVersion: brand.creative.rulebook.version,
      isAiGeneratedImage: false,
      results: {},
      createdBy: article.approvedBy || article.createdBy,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await promoRef.set(promo);
    promoPostId = candidatePromoId;
  }

  return { moved: true, syndicationResults, ...(promoPostId ? { promoPostId } : {}) };
}

/** Live check for one waiting article (button and scheduler): records the result, and goes live when it passes. */
async function checkAndCompleteArticleLive(brand: BrandProfile, articleRef: FirebaseFirestore.DocumentReference) {
  const article = await readArticleDoc(articleRef);
  if (article.status !== 'waiting_live') {
    return { live: syndicateAllowed(article.status), status: article.status, reason: 'Not waiting to go live.' };
  }
  const check = await checkArticleLive(article.canonicalUrl || '');
  if (!check.live) {
    await articleRef.update({ liveCheckedAt: new Date().toISOString(), liveCheckResult: check.reason });
    return { live: false, status: 'waiting_live' as const, reason: check.reason };
  }
  const done = await completeArticleGoLive(brand, articleRef, check.reason);
  const after = await readArticleDoc(articleRef);
  return { live: true, status: after.status, reason: check.reason, ...done };
}

const NEWSLETTER_UNSUB_URL = 'https://asia-south1-fv-brand-studio.cloudfunctions.net/unsubscribeMail';

/** Fix 28: 'sending' while subscribers are left for the scheduler; then sent / partial / draft as before. */
function newsletterStatus(c: Pick<MailCampaign, 'sentCount' | 'failedCount'>, remaining: number): MailCampaign['status'] {
  if (remaining > 0) return 'sending';
  return c.failedCount === 0 ? 'sent' : c.sentCount > 0 ? 'partial' : 'draft';
}

/** Fix 28: the scheduler sends the next chunk of each newsletter still sending, skipping everyone already sent. */
async function continueNewsletterCampaigns(deadlineMs: number) {
  const campsSnap = await db().collection('mailCampaigns').where('status', '==', 'sending').limit(5).get();
  for (const campDoc of campsSnap.docs) {
    if (Date.now() >= deadlineMs) break;
    const camp = { ...(campDoc.data() as MailCampaign), id: campDoc.id };
    try {
      const [brandSnap, secretSnap, subsSnap, sentSnap] = await Promise.all([
        db().doc(`brands/${camp.brandId}`).get(),
        db().doc(`brands/${camp.brandId}/integrationSecrets/reportEmail`).get(),
        db().collection('mailSubscribers').where('brandId', '==', camp.brandId).get(),
        campDoc.ref.collection('sent').get(),
      ]);
      if (!brandSnap.exists || !secretSnap.exists) continue;
      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      const tag = (camp.tagFilter || '').toLowerCase();
      const subs = subsSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MailSubscriber, 'id'>) }))
        .filter((s) => !tag || s.tags.some((t) => t.toLowerCase() === tag));
      const outcome = await dispatchNewsletterToSubscribers(
        brand,
        camp,
        subs,
        secretSnap.data() as ReportEmailSecret,
        NEWSLETTER_UNSUB_URL,
        fetch,
        {
          alreadySent: new Set(sentSnap.docs.map((d) => d.id)),
          recordSent: (subId, status) => campDoc.ref.collection('sent').doc(subId).set({ status, at: new Date().toISOString() }).then(() => undefined),
          quota: brandMailQuota(brand),
        },
      );
      const next = { sentCount: camp.sentCount + outcome.sentCount, failedCount: camp.failedCount + outcome.failedCount };
      await campDoc.ref.update({ ...next, status: newsletterStatus(next, outcome.remaining), sentAt: new Date().toISOString() });
    } catch (err) {
      console.warn(`Newsletter chunk failed for ${camp.id}:`, err instanceof Error ? err.message : err);
    }
  }
}

/**
 * Fix 31: the brand's daily mail count across reports, alerts, tests and newsletters, kept in `mailUsage/{brandId}`
 * (Admin SDK only; a new IST day starts at 0). One transaction per message or newsletter chunk.
 */
function brandMailQuota(brand: Pick<BrandProfile, 'id' | 'mailConfig'>): MailQuota {
  const cap = dailyMailCapFor(brand);
  return async (n, allOrNothing) => {
    const nowIso = new Date().toISOString();
    const day = istDayAndTime(nowIso)?.dateKey || nowIso.slice(0, 10);
    const ref = db().doc(`mailUsage/${brand.id}`);
    return db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const step = mailUsageStep(snap.exists ? (snap.data() as { day: string; count: number }) : undefined, day, n, cap, allOrNothing);
      if (step.granted > 0) tx.set(ref, { ...step.next, cap, updatedAt: nowIso });
      return step.granted;
    });
  };
}

/** Fix 53: counts today's PC writer failures on the brand, for the 13:00 IST offline mail. */
async function recordWriterFailure(
  brandId: string,
  day: string,
  error: string,
  where: { tool?: string; stage?: 'write' | 'save' } = {},
) {
  const ref = db().doc(`brands/${brandId}`);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const prev = (snap.data() as BrandProfile).dailyWriterFailure;
    tx.update(ref, {
      dailyWriterFailure: {
        day,
        count: prev?.day === day ? prev.count + 1 : 1,
        error,
        ...(where.tool ? { tool: where.tool } : {}),
        ...(where.stage ? { stage: where.stage } : {}),
      },
    });
  });
}

/** Fix 52: the shared article-site accounts (Admin SDK only; the rules deny every browser). */
async function readSharedArticleAccounts(): Promise<BrandSyndicationSecretsMap> {
  const snap = await db().doc(SHARED_ARTICLE_ACCOUNTS_DOC).get();
  return (snap.exists ? snap.data() : {}) as BrandSyndicationSecretsMap;
}

/** After the shared account of a site changes, every brand row that uses it shows the new state. */
async function refreshSharedRowSummaries(target: ArticleSyndicationTarget, skipBrandId = '') {
  const [sharedMap, brandsSnap] = await Promise.all([readSharedArticleAccounts(), db().collection('brands').select().get()]);
  for (const b of brandsSnap.docs) {
    if (b.id === skipBrandId) continue;
    const rowSnap = await db().doc(`brands/${b.id}/integrationSecrets/syndicationTargets`).get();
    const row = ((rowSnap.exists ? rowSnap.data() : {}) as BrandSyndicationSecretsMap)[target];
    if (!row || accountSourceFor(row) !== 'shared') continue;
    await b.ref.set({ syndicationTargets: { [target]: rowSummary(target, row, sharedMap) } }, { merge: true });
  }
}

/** Fix 52: who owns each website target, in `websiteTargets/{sha256(key)}` (Admin SDK only). */
const websiteTargetStore: WebsiteTargetStore = {
  owner: async (key) => {
    const snap = await db().doc(`websiteTargets/${websiteTargetDocId(key)}`).get();
    return snap.exists ? String((snap.data() as { brandId?: string }).brandId || '') || null : null;
  },
  othersUsing: async (key, brandId) => {
    const brandsSnap = await db().collection('brands').select('websiteCms').get();
    const out: string[] = [];
    for (const b of brandsSnap.docs) {
      const type = (b.data() as Partial<BrandProfile>).websiteCms?.type;
      if (b.id === brandId || !type || type === 'none') continue;
      const cms = await db().doc(`brands/${b.id}/integrationSecrets/websiteCms`).get();
      if (cms.exists && websiteTargetKey(cms.data() as WebsiteCmsSecret) === key) out.push(b.id);
    }
    return out;
  },
  claim: async (key, brandId) => {
    const ref = db().doc(`websiteTargets/${websiteTargetDocId(key)}`);
    return db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const owner = snap.exists ? String((snap.data() as { brandId?: string }).brandId || '') : '';
      if (owner && owner !== brandId) return false;
      if (!owner) tx.set(ref, { brandId, key, claimedAt: new Date().toISOString() });
      return true;
    });
  },
};

/** Frees a website target this brand owned (disconnect, or a change to another website). */
async function releaseWebsiteTarget(key: string, brandId: string) {
  if (!key) return;
  const ref = db().doc(`websiteTargets/${websiteTargetDocId(key)}`);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists && (snap.data() as { brandId?: string }).brandId === brandId) tx.delete(ref);
  });
}

async function executePublishArticle(
  brand: BrandProfile,
  articleSnap: FirebaseFirestore.DocumentSnapshot,
  actorUid: string,
) {
  const article = { id: articleSnap.id, ...(articleSnap.data() as Omit<BrandArticle, 'id'>) };
  // Fix 53: never published (button, scheduler, NERDIT draft) without its cover and 2 animated pictures.
  const noPictures = picturesRefusal(article);
  if (noPictures) throw new HttpError(409, noPictures);
  const validation = validateArticleAgainstRulebook(article, brand);
  if (validation.hardErrors.length > 0) {
    throw new HttpError(400, validation.hardErrors.join(' '));
  }

  const secretSnap = await db().doc(`brands/${brand.id}/integrationSecrets/websiteCms`).get();
  const secret = secretSnap.exists ? (secretSnap.data() as WebsiteCmsSecret) : null;
  if (secret) {
    // Fix 52: a brand's articles go only to that brand's own website.
    const ownerCheck = await checkWebsiteOwner(websiteTargetStore, brand.id, websiteTargetKey(secret));
    if (!ownerCheck.ok) {
      throw new HttpError(
        409,
        `This website connection belongs to ${ownerCheck.ownerBrandIds.join(', ')}. ${brand.name} articles publish only to ${brand.name}'s own website: fix it in Settings, Website.`,
      );
    }
  }
  const nowIso = new Date().toISOString();
  const result = await publishArticleViaConnector(brand, article, secret, fetch, nowIso, {
    publishNow: true,
    preferredAt: article.scheduledPublishAt || nowIso,
  });

  // Fix 43: nothing uses the URL until the page is live, so publishing ends in waiting_live.
  await articleSnap.ref.update({
    status: 'waiting_live',
    canonicalUrl: result.canonicalUrl,
    ...(result.externalId && brand.websiteCms.type === 'shopify_blog' ? { shopifyArticleId: result.externalId } : {}),
    approvedBy: article.approvedBy || actorUid,
    liveCheckedAt: FieldValue.delete(),
    liveCheckResult: FieldValue.delete(),
    updatedAt: new Date().toISOString(),
  });

  // CMS and webhook sites are often live at once: check now. A miss is not stamped, so the next scheduler run
  // (within 15 minutes) checks again; a NERDIT draft waits for the owner's Publish in the NERDIT admin.
  let goLive: Awaited<ReturnType<typeof completeArticleGoLive>> | null = null;
  let liveReason = '';
  if (!result.viaDraftImport) {
    const check = await checkArticleLive(result.canonicalUrl);
    liveReason = check.reason;
    if (check.live) goLive = await completeArticleGoLive(brand, articleSnap.ref, check.reason);
    else await articleSnap.ref.update({ liveCheckResult: check.reason });
  }

  const after = await readArticleDoc(articleSnap.ref);
  const syndicationResults = goLive?.syndicationResults ?? [];
  const okAuto = syndicationResults.filter((r) => r.ok && r.url && !r.skipped).length;
  const waiting = after.status === 'waiting_live';
  const waitNote = result.viaDraftImport
    ? ' Waiting until it is live: publish it in the NERDIT admin. Copies start after that.'
    : ` Waiting until it is live (${liveReason || 'the website is updating'}). Copies start after that.`;
  return {
    ok: true,
    status: after.status,
    canonicalUrl: result.canonicalUrl,
    viaDraftImport: Boolean(result.viaDraftImport),
    syndicationLinks: after.syndicationLinks ?? {},
    syndicationMeta: after.syndicationMeta ?? {},
    syndicationResults,
    message: `${result.message}${waiting ? waitNote : okAuto > 0 ? ` Live. Auto-cross-posted to ${okAuto} site(s).` : ' Live.'}`,
    ...(goLive?.promoPostId ? { promoPostId: goLive.promoPostId } : {}),
  };
}

/** Mails the brand's report recipients (the owner). False when mail is not set up or the send failed. */
/** Fix 53 part 5: Canva not connected = ONE owner mail per IST day, counting every waiting design. */
async function mailCanvaWaitingOnce(brandId: string): Promise<{ sent: boolean; waiting: number }> {
  const brandSnap = await db().doc(`brands/${brandId}`).get();
  if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
  const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
  const waitingSnap = await db().collection('designRequests').where('status', '==', 'waiting_for_canva').select().get();
  const markRef = db().doc('system/canvaWaiting');
  const nowIso = new Date().toISOString();
  const due = await db().runTransaction(async (tx) => {
    const mark = await tx.get(markRef);
    const prev = mark.exists ? (mark.data()?.mailSentDay as string | undefined) : undefined;
    const d = canvaWaitingMailDue(prev, waitingSnap.size, nowIso);
    if (d.send) tx.set(markRef, { mailSentDay: d.dayKey, waitingCount: waitingSnap.size, updatedAt: nowIso }, { merge: true });
    return { ...d, prev };
  });
  if (!due.send) return { sent: false, waiting: waitingSnap.size };
  const sent = await mailOwnerAlert(brand, canvaWaitingMail(waitingSnap.size));
  if (!sent) await markRef.set({ mailSentDay: due.prev ?? FieldValue.delete() }, { merge: true });
  return { sent, waiting: waitingSnap.size };
}

/** Saved alert mailboxes, or the owner's two defaults matched to brands by name (2026-12-15). */
async function usageAlertRecipients(): Promise<UsageAlertRecipient[]> {
  const snap = await db().doc('platformUsage/settings').get();
  const saved = cleanUsageAlertRecipients(snap.exists ? snap.data()?.recipients : undefined);
  if (saved.length > 0) return saved;
  const brandsSnap = await db().collection('brands').select('name').get();
  return defaultUsageAlertRecipients(brandsSnap.docs.map((d) => ({ id: d.id, name: String(d.data().name || '') })));
}

function usageProjectId(): string {
  const fromEnv = String(process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || '').trim();
  if (fromEnv) return fromEnv;
  try {
    return String(JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || '').trim();
  } catch {
    return '';
  }
}

/** Mails an alert to the usage alert mailboxes, each through its brand's own mailbox; returns mails sent. */
async function mailUsageRecipients(alert: { subject: string; lines: string[] }, what: string): Promise<number> {
  const recipients = await usageAlertRecipients();
  let sent = 0;
  for (const r of recipients) {
    try {
      const brandSnap = await db().doc(`brands/${r.brandId}`).get();
      if (!brandSnap.exists) continue;
      const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
      const emailSnap = await db().doc(`brands/${brand.id}/integrationSecrets/reportEmail`).get();
      const emailCfg = emailSnap.exists ? (emailSnap.data() as ReportEmailSecret) : null;
      const delivery = await deliverOwnerAlertEmail(brand, [r.email], emailCfg, alert, brandMailQuota(brand));
      if (delivery.status === 'sent') sent += 1;
      else console.warn(`${what} mail to ${r.email} via ${brand.id}: ${delivery.status} ${delivery.error || ''}`);
    } catch (err) {
      console.warn(`${what} mail to ${r.email} failed:`, err instanceof Error ? err.message : err);
    }
  }
  return sent;
}

// Activity log (2026-12-17): security warnings go to the same mailboxes as the server-usage alerts.
setSecurityAlertSender((alert) => mailUsageRecipients(alert, 'Security alert'));

/** Activity log for the WhatsApp tool server (MCP): tool calls, and wrong or missing keys. Never throws. */
async function logMcpAudit(a: BrandMcpAudit, req: { headers: object; ip?: string }): Promise<void> {
  const meta = requestMeta(req.headers, req.ip);
  if (a.kind === 'key_rejected') {
    const ipKey = meta.ip || 'no-ip';
    if (!allowNoisy(`mcp-denied:${ipKey}`)) return;
    const entry = await writeAudit(
      { category: 'access', event: 'access.tool_key_rejected', label: a.hadKey ? 'Wrong WhatsApp tool key turned away' : 'WhatsApp tool call without a key', result: 'denied' },
      { actorKind: 'anonymous' },
      meta,
      'mcp',
    );
    if (entry && a.hadKey && (await bumpSecurityCounter('tool_key_rejected', ipKey))) await sendSecurityAlert('tool_key_rejected', ipKey, entry);
    return;
  }
  const sends = a.tool === 'whatsapp_draft_or_send_reply';
  const adminTool = a.isAdmin === true;
  const label = adminTool
    ? `Admin MCP tool used (${a.tool})`
    : sends
      ? a.sendNow
        ? 'WhatsApp reply sent by AI tool'
        : 'WhatsApp reply drafted by AI tool'
      : a.tool.startsWith('brand_')
        ? `Brand MCP tool used (${a.tool})`
        : 'WhatsApp tool used by AI';
  await writeAudit(
    {
      category: sends ? 'whatsapp' : 'tools',
      event: a.ok ? 'mcp.tool_call' : 'mcp.tool_failed',
      label: `${label}${a.ok ? '' : ' (failed)'}`,
      result: a.ok ? 'ok' : 'failed',
      brandId: a.brandId,
      details: { tool: a.tool.slice(0, 60) },
      error: a.error,
    },
    { actorKind: 'mcp_token', actorLabel: adminTool ? 'Admin MCP key' : 'Brand MCP key' },
    meta,
    'mcp',
  );
}

/** Daily server use record with live Google reads, saving to platformUsage/history/* (Admin SDK only). */
async function runLiveUsageHistory() {
  const projectId = usageProjectId();
  if (!projectId) throw new HttpError(500, 'Project id is not known to the server.');
  const base = db().collection('platformUsage').doc('history');
  const out = await runUsageHistory({
    projectId,
    getAccessToken: async () => (await applicationDefault().getAccessToken()).access_token,
    lastSavedDay: async () => {
      const snap = await base.collection('days').orderBy('day', 'desc').limit(1).get();
      return snap.empty ? undefined : String(snap.docs[0].data().day || '') || undefined;
    },
    saveDays: async (days) => {
      const batch = db().batch();
      for (const d of days) batch.set(base.collection('days').doc(d.day), d);
      await batch.commit();
    },
    loadDaysOfMonth: async (m) => (await base.collection('days').where('day', '>=', `${m}-01`).where('day', '<=', `${m}-31`).get()).docs.map((d) => d.data() as UsageDayRecord),
    loadMonthsOfYear: async (y) => (await base.collection('months').where('key', '>=', `${y}-01`).where('key', '<=', `${y}-12`).get()).docs.map((d) => d.data() as UsageRollupRecord),
    saveRollups: async (months, years) => {
      const batch = db().batch();
      for (const m of months) batch.set(base.collection('months').doc(m.key), m);
      for (const y of years) batch.set(base.collection('years').doc(y.key), y);
      await batch.commit();
    },
  });
  await base.set({ lastRunAt: new Date().toISOString(), lastSavedDays: out.days.length, lastError: FieldValue.delete() }, { merge: true });
  return out;
}

/** Deletes WhatsApp media objects older than 30 days from the active bucket (runs once daily). */
async function cleanupOldWaMedia(maxAgeDays = 30, limitPerRun = 200): Promise<number> {
  const bucket = activeStorageBucket();
  const cutoffMs = Date.now() - maxAgeDays * 86_400_000;
  const [files] = await bucket.getFiles({ prefix: 'brands/', maxResults: 1000 });
  const stale = files
    .filter((f) => /\/waMedia\//.test(f.name))
    .filter((f) => {
      const created = Date.parse(String(f.metadata?.timeCreated || ''));
      return Number.isFinite(created) && created < cutoffMs;
    })
    .slice(0, limitPerRun);
  await Promise.all(stale.map((f) => f.delete({ ignoreNotFound: true })));
  return stale.length;
}

/** Free-plan usage check with live Google reads, saving to platformUsage/* (Admin SDK only). */
async function runLiveUsageCheck() {
  const projectId = usageProjectId();
  if (!projectId) throw new HttpError(500, 'Project id is not known to the server.');
  return runUsageCheck({
    projectId,
    getAccessToken: async () => {
      const t = await applicationDefault().getAccessToken();
      return t.access_token;
    },
    getBucketInfo: async () => {
      const bucket = activeStorageBucket();
      const [meta] = await bucket.getMetadata();
      return { name: bucket.name, location: String((meta as { location?: string }).location || '') || undefined };
    },
    loadAlertState: async () => {
      const snap = await db().doc('platformUsage/alertState').get();
      return snap.exists ? ((snap.data()?.marks ?? {}) as UsageAlertState) : undefined;
    },
    saveReport: async (report: UsageReport, next: UsageAlertState, due: UsageMetricStatus[]) => {
      const nowIso = report.checkedAt;
      const batch = db().batch();
      const notice =
        due.length > 0
          ? { lastAlert: { at: nowIso, levels: due.map((s) => ({ id: s.id, level: s.level })), lines: usageAlertLines(due, USAGE_APP_URL) } }
          : {};
      batch.set(db().doc('platformUsage/latest'), { ...report, checkStartedAt: FieldValue.delete(), ...notice }, { merge: true });
      batch.set(db().doc('platformUsage/alertState'), { marks: next, updatedAt: nowIso });
      batch.set(db().doc(`platformUsage/latest/days/${nowIso.slice(0, 10)}`), report);
      await batch.commit();
    },
    sendAlerts: async (due: UsageMetricStatus[]) => {
      const over = due.some((s) => s.level === 'over');
      const alert = {
        subject: over
          ? `Brand Studio: a free Google limit was passed (${due.length} item${due.length === 1 ? '' : 's'})`
          : `Brand Studio: close to a free Google limit (${due.length} item${due.length === 1 ? '' : 's'})`,
        lines: usageAlertLines(due, USAGE_APP_URL),
      };
      return mailUsageRecipients(alert, 'Usage alert');
    },
  });
}

const USAGE_APP_URL = 'https://fv-brand-studio.web.app';

async function mailOwnerAlert(brand: BrandProfile, alert: { subject: string; lines: string[] }): Promise<boolean> {
  const emailSnap = await db().doc(`brands/${brand.id}/integrationSecrets/reportEmail`).get();
  const emailCfg = emailSnap.exists ? (emailSnap.data() as ReportEmailSecret) : null;
  const recipients = resolveBrandEmailRecipients(brand, emailCfg);
  if (!emailCfg || recipients.length === 0) return false;
  const delivery = await deliverOwnerAlertEmail(brand, recipients, emailCfg, alert, brandMailQuota(brand));
  if (delivery.status !== 'sent') console.warn(`Owner alert mail for ${brand.id}: ${delivery.status} ${delivery.error || ''}`);
  return delivery.status === 'sent';
}

function resolveBrandEmailRecipients(brand: BrandProfile, cfg: ReportEmailSecret | null): string[] {
  const fromBrand = Array.isArray(brand.reportRecipients)
    ? brand.reportRecipients.map((e) => String(e || '').trim()).filter(Boolean)
    : [];
  if (fromBrand.length > 0) return fromBrand;
  const fallback = String(cfg?.replyTo || cfg?.fromEmail || cfg?.smtpUser || '').trim();
  return fallback ? [fallback] : [];
}

function buildArticleCrossPostSiteRows(
  brand: BrandProfile,
  article: Pick<BrandArticle, 'canonicalUrl' | 'syndicationLinks' | 'syndicationMeta'>,
): ArticleCrossPostSiteRow[] {
  const rows: ArticleCrossPostSiteRow[] = [
    {
      target: 'website',
      label: `${brand.name} Website`,
      status: article.canonicalUrl ? 'website' : 'skipped',
      ...(article.canonicalUrl ? { url: article.canonicalUrl } : { message: 'Pending website publish' }),
    },
  ];
  const targets = filterSupportedArticleTargets([
    ...(brand.articleTargets ?? []),
    ...(Object.keys(article.syndicationLinks ?? {}) as ArticleSyndicationTarget[]),
  ]);
  for (const t of targets) {
    const metaLabel = ARTICLE_SYNDICATION_META[t]?.label || t;
    const url = article.syndicationLinks?.[t] || article.syndicationMeta?.[t]?.url;
    const entry = article.syndicationMeta?.[t];
    const status = url
      ? 'posted'
      : entry?.status || (ARTICLE_SYNDICATION_META[t]?.supportsApi ? 'skipped' : 'pending_local_chrome');
    rows.push({
      target: t,
      label: metaLabel,
      status,
      ...(url ? { url } : {}),
      ...(entry?.stats?.views !== undefined ? { views: entry.stats.views } : {}),
      ...(entry?.stats?.likes !== undefined ? { likes: entry.stats.likes } : {}),
      ...(entry?.stats?.comments !== undefined ? { comments: entry.stats.comments } : {}),
      ...(entry?.stats?.clicks !== undefined ? { clicks: entry.stats.clicks } : {}),
      ...(entry?.error ? { message: entry.error } : {}),
    });
  }
  return rows;
}

async function syncArticleStatsForBrand(
  brandId?: string,
  specificArticleId?: string,
): Promise<{ updatedArticles: number; rows: ArticleCrossPostSiteRow[] }> {
  const artDocs = specificArticleId
    ? [await db().doc(`articles/${specificArticleId}`).get()].filter((d) => d.exists)
    : (
        await (brandId
          ? db().collection('articles').where('brandId', '==', brandId).limit(60).get()
          : db().collection('articles').where('status', 'in', ['published_site', 'syndicated']).limit(40).get())
      ).docs;

  let updatedArticles = 0;
  let lastRows: ArticleCrossPostSiteRow[] = [];
  const brandCache = new Map<string, BrandProfile>();
  const secretsCache = new Map<string, BrandSyndicationSecretsMap>();

  for (const docSnap of artDocs) {
    const art = { id: docSnap.id, ...(docSnap.data() as Omit<BrandArticle, 'id'>) };
    if (art.status !== 'published_site' && art.status !== 'syndicated') continue;
    let b = brandCache.get(art.brandId);
    if (!b) {
      const bSnap = await db().doc(`brands/${art.brandId}`).get();
      if (!bSnap.exists) continue;
      b = { id: bSnap.id, ...(bSnap.data() as Omit<BrandProfile, 'id'>) };
      brandCache.set(art.brandId, b);
    }
    let secrets = secretsCache.get(art.brandId);
    if (!secrets) {
      const sSnap = await db().doc(`brands/${art.brandId}/integrationSecrets/syndication`).get();
      secrets = (sSnap.exists ? sSnap.data() : {}) as BrandSyndicationSecretsMap;
      secretsCache.set(art.brandId, secrets);
    }
    const linksSnap = await db().collection('trackedLinks').where('brandId', '==', art.brandId).get();
    const clickByPlatform = new Map<string, number>();
    for (const ld of linksSnap.docs) {
      const l = ld.data() as TrackedLink;
      if (l.postId === art.id || (art.slug && l.destinationUrl?.includes(art.slug))) {
        let srcKey = String(l.platform || '').toLowerCase();
        if (!srcKey && l.destinationUrl?.includes('utm_source=')) {
          try {
            srcKey = String(new URL(l.destinationUrl).searchParams.get('utm_source') || '').toLowerCase();
          } catch {
            srcKey = '';
          }
        }
        if (srcKey) {
          clickByPlatform.set(srcKey, (clickByPlatform.get(srcKey) ?? 0) + Number(l.clicks ?? 0));
        }
      }
    }

    const nextMeta: NonNullable<BrandArticle['syndicationMeta']> = { ...(art.syndicationMeta ?? {}) };
    const nowIso = new Date().toISOString();
    let changed = false;
    const targets = filterSupportedArticleTargets([
      ...(b.articleTargets ?? []),
      ...(Object.keys(art.syndicationLinks ?? {}) as ArticleSyndicationTarget[]),
    ]);
    for (const t of targets) {
      const apiStats = await fetchArticleSyndicationStats(art, t, secrets);
      const clicks = clickByPlatform.get(t.toLowerCase());
      if (apiStats || (typeof clicks === 'number' && clicks > 0) || art.syndicationLinks?.[t]) {
        const prevEntry = nextMeta[t] ?? {};
        nextMeta[t] = {
          ...prevEntry,
          ...(art.syndicationLinks?.[t] ? { url: art.syndicationLinks[t], status: 'posted' as const } : {}),
          stats: {
            ...prevEntry.stats,
            ...(apiStats?.views !== undefined ? { views: apiStats.views } : {}),
            ...(apiStats?.likes !== undefined ? { likes: apiStats.likes } : {}),
            ...(apiStats?.comments !== undefined ? { comments: apiStats.comments } : {}),
            ...(typeof clicks === 'number' ? { clicks } : {}),
            fetchedAt: nowIso,
          },
        };
        changed = true;
      }
    }
    if (changed) {
      await docSnap.ref.update({ syndicationMeta: nextMeta });
      updatedArticles += 1;
    }
    lastRows = buildArticleCrossPostSiteRows(b, { ...art, syndicationMeta: nextMeta });
  }
  return { updatedArticles, rows: lastRows };
}

async function runGoogleSheetsSyncForBrand(brand: BrandProfile) {
  const spreadsheetId = brand.googleWorkspace?.spreadsheetId?.trim();
  if (!spreadsheetId) throw new Error('Google Spreadsheet ID is not configured for this brand.');
  const nowIso = new Date().toISOString();
  const secret: GoogleWorkspaceSecret = (await loadGoogleWorkspaceSecret(brand.id)) ?? {
    authMode: 'service_account',
    updatedAt: nowIso,
  };

  const [snapDocs, postDocs, artDocs] = await Promise.all([
    db().collection('reportSnapshots').where('brandId', '==', brand.id).get(),
    db().collection('socialPosts').where('brandId', '==', brand.id).get(),
    db().collection('articles').where('brandId', '==', brand.id).get(),
  ]);

  const snapshots = snapDocs.docs.map((d) => d.data() as ReportSnapshot);
  const posts = postDocs.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }));
  const articles = artDocs.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) }));

  const summary = await syncAllBrandDataToSheets(
    brand,
    spreadsheetId,
    { snapshots, posts, articles },
    secret,
    {
      allowServiceAccountFallback: true,
      onSecretRefresh: (patch) => saveRefreshedWorkspaceSecretDoc(brand.id, patch),
    },
  );

  await db().doc(`brands/${brand.id}`).update({
    'googleWorkspace.lastSyncedAt': nowIso,
    updatedAt: nowIso,
  });
  return { ...summary, syncedAt: nowIso };
}

async function runGoogleDriveBackupForBrand(brand: BrandProfile) {
  const folderId = brand.googleWorkspace?.driveFolderId?.trim();
  if (!folderId) throw new Error('Google Drive Folder ID is not configured for this brand.');
  const secret = await loadGoogleWorkspaceSecret(brand.id);
  if (!secret) throw new Error('Google Workspace OAuth tokens are not configured.');

  const postDocs = await db().collection('socialPosts').where('brandId', '==', brand.id).get();
  const posts = postDocs.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) }));
  const summary = await backupPostsMediaToDrive(brand, posts, folderId, secret, {
    onSecretRefresh: (patch) => saveRefreshedWorkspaceSecretDoc(brand.id, patch),
  });

  const nowIso = new Date().toISOString();
  for (const item of summary.patches) {
    await db().doc(`socialPosts/${item.postId}`).update({
      driveFileId: item.driveFileId,
      driveWebViewLink: item.driveWebViewLink,
      updatedAt: nowIso,
    });
  }
  await db().doc(`brands/${brand.id}`).update({
    'googleWorkspace.lastDriveBackupAt': nowIso,
    updatedAt: nowIso,
  });
  return { ...summary, backedUpAt: nowIso };
}

/**
 * Meta & YouTube Insights + Monthly Client Report API:
 * - `sync-insights`: pulls live IG/FB/YouTube post metrics (last 30 days, newest first).
 * - `generate-monthly-report`: computes and persists month-filtered `reportSnapshots/{brandId}_{month}` (Manager/Admin).
 * - `set-report-email-config`: updates client email recipients & optional Resend/webhook credentials.
 */
export const insightsApi = onRequest(
  { cors: true, invoker: 'public', timeoutSeconds: 300, memory: '512MiB' },
  withAudit('insightsApi', async (req, res) => {
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
      const action = String(req.body?.action || '');
      const brandId = String(req.body?.brandId || '').trim();
      if (!brandId) throw new HttpError(400, 'brandId is required.');

      if (action === 'sync-insights') {
        await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
        const summary = await runInsightsSync(brandId);
        res.status(200).json({ ok: true, summary });
        return;
      }

      if (action === 'generate-monthly-report') {
        const sendEmail = Boolean(req.body?.sendEmail);
        await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
        const monthKey = String(req.body?.month || new Date().toISOString().slice(0, 7)).trim();
        if (!/^\d{4}-\d{2}$/.test(monthKey)) {
          throw new HttpError(400, 'month must match YYYY-MM.');
        }
        const brandSnap = await db().doc(`brands/${brandId}`).get();
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };

        const { snapshot, emailError } = await generateAndPersistMonthlyReport(brand, monthKey, sendEmail);
        res.status(200).json({ ok: true, snapshot, ...(emailError ? { emailError } : {}) });
        return;
      }

      if (action === 'set-report-email-config') {
        await requireAction(req.headers.authorization, 'manage_connections', brandId);
        const brandSnap = await db().doc(`brands/${brandId}`).get();
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const existingBrand = brandSnap.data() as BrandProfile;

        const nowIso = new Date().toISOString();
        const rawRecipients = Array.isArray(req.body?.recipients)
          ? (req.body.recipients as unknown[])
              .map((r) => String(r || '').trim().toLowerCase())
              .filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r))
          : null;

        const mode =
          req.body?.mode === 'godaddy_smtp' || req.body?.mode === 'resend' || req.body?.mode === 'webhook'
            ? (req.body.mode as 'godaddy_smtp' | 'resend' | 'webhook')
            : null;
        const secretRef = db().doc(`brands/${brandId}/integrationSecrets/reportEmail`);
        const prevSecret = (await secretRef.get()).data() as Partial<ReportEmailSecret> | undefined;

        const weeklyReportEnabled =
          req.body?.weeklyReportEnabled !== undefined
            ? Boolean(req.body.weeklyReportEnabled)
            : (prevSecret?.weeklyReportEnabled ?? true);
        const dailyDigestEnabled =
          req.body?.dailyDigestEnabled !== undefined
            ? Boolean(req.body.dailyDigestEnabled)
            : (prevSecret?.dailyDigestEnabled ?? false);
        const monthlyReportEnabled =
          req.body?.monthlyReportEnabled !== undefined
            ? Boolean(req.body.monthlyReportEnabled)
            : (prevSecret?.monthlyReportEnabled ?? true);

        // Fix 31: the brand's daily total across all its mail ("Most mails a day").
        const dailyCap = parseDailyMailCap(req.body?.dailyCap, existingBrand.mailConfig?.dailyCap);
        const fromEmailInput = String(req.body?.fromEmail || '').trim();
        const fromNameInput = String(req.body?.fromName || '').trim();
        const replyToInput = String(req.body?.replyTo || '').trim();
        const signatureInput =
          typeof req.body?.signatureHtml === 'string'
            ? sanitizeEmailSignatureHtml(req.body.signatureHtml)
            : undefined;
        const applyToAllBrands = Boolean(req.body?.applyToAllBrands);

        let mailConfigPatch = existingBrand.mailConfig;
        let savedSecretDoc: ReportEmailSecret | null = null;
        if (mode) {
          const endpointUrl = String(req.body?.endpointUrl ?? prevSecret?.endpointUrl ?? '').trim();
          const apiKey = String(req.body?.apiKey || prevSecret?.apiKey || '').trim();
          const smtpHost = String(req.body?.smtpHost || prevSecret?.smtpHost || 'smtpout.secureserver.net').trim();
          const smtpPort = Number(req.body?.smtpPort || prevSecret?.smtpPort || 465);
          const smtpUser = String(req.body?.smtpUser || fromEmailInput || prevSecret?.smtpUser || '').trim();
          const smtpPass = String(req.body?.smtpPass || prevSecret?.smtpPass || '').trim();
          const fromEmail = fromEmailInput || smtpUser || prevSecret?.fromEmail || '';
          const signatureHtml = signatureInput !== undefined ? signatureInput : prevSecret?.signatureHtml;

          if (mode === 'webhook') {
            if (!endpointUrl.startsWith('https://')) {
              throw new HttpError(400, 'Webhook URL must start with https://');
            }
          } else if (mode === 'resend') {
            if (!apiKey) throw new HttpError(400, 'Resend API key is required.');
          } else if (mode === 'godaddy_smtp') {
            if (!smtpUser || !smtpPass) {
              throw new HttpError(400, 'Domain SMTP mailbox email and password are required.');
            }
          }

          savedSecretDoc = {
            mode,
            ...(endpointUrl ? { endpointUrl } : {}),
            ...(apiKey ? { apiKey } : {}),
            ...(fromEmail ? { fromEmail } : {}),
            ...(fromNameInput || prevSecret?.fromName ? { fromName: fromNameInput || prevSecret?.fromName } : {}),
            ...(replyToInput || prevSecret?.replyTo ? { replyTo: replyToInput || prevSecret?.replyTo } : {}),
            ...(mode === 'godaddy_smtp' ? { smtpHost, smtpPort, smtpUser, smtpPass } : {}),
            ...(signatureHtml !== undefined ? { signatureHtml } : {}),
            weeklyReportEnabled,
            dailyDigestEnabled,
            monthlyReportEnabled,
            updatedAt: nowIso,
          };
          await secretRef.set(savedSecretDoc, { merge: true });
          mailConfigPatch = {
            provider: mode,
            fromEmail,
            ...(savedSecretDoc.fromName ? { fromName: savedSecretDoc.fromName } : {}),
            ...(savedSecretDoc.replyTo ? { replyTo: savedSecretDoc.replyTo } : {}),
            ...(smtpUser ? { smtpUser } : {}),
            ...(mode === 'godaddy_smtp' ? { smtpHost, smtpPort } : {}),
            ...(signatureHtml !== undefined ? { signatureHtml } : {}),
            weeklyReportEnabled,
            dailyDigestEnabled,
            monthlyReportEnabled,
            ...(dailyCap ? { dailyCap } : {}),
            configured: true,
          };
        } else if (signatureInput !== undefined) {
          await secretRef.set({ signatureHtml: signatureInput, updatedAt: nowIso }, { merge: true });
          if (mailConfigPatch) {
            mailConfigPatch = { ...mailConfigPatch, signatureHtml: signatureInput };
          }
        }

        await brandSnap.ref.update({
          ...(rawRecipients ? { reportRecipients: rawRecipients } : {}),
          ...(mailConfigPatch ? { mailConfig: mailConfigPatch } : {}),
          updatedAt: nowIso,
        });

        const appliedBrandIds: string[] = [brandId];
        if (applyToAllBrands && savedSecretDoc && mailConfigPatch) {
          const allBrandsSnap = await db().collection('brands').where('active', '==', true).get();
          for (const otherDoc of allBrandsSnap.docs) {
            if (otherDoc.id === brandId) continue;
            const otherBrand = otherDoc.data() as BrandProfile;
            const perBrandRecipients =
              otherBrand.reportRecipients && otherBrand.reportRecipients.length > 0
                ? otherBrand.reportRecipients
                : rawRecipients;
            const otherSecretRef = db().doc(`brands/${otherDoc.id}/integrationSecrets/reportEmail`);
            const otherPrevSecret = (await otherSecretRef.get()).data() as Partial<ReportEmailSecret> | undefined;
            const sharedSecretDoc: ReportEmailSecret = {
              ...savedSecretDoc,
              fromName: otherBrand.name || savedSecretDoc.fromName,
              ...(otherPrevSecret?.signatureHtml ? { signatureHtml: otherPrevSecret.signatureHtml } : {}),
            };
            const sharedMailConfig = {
              ...mailConfigPatch,
              fromName: otherBrand.name || mailConfigPatch.fromName,
              ...(otherPrevSecret?.signatureHtml
                ? { signatureHtml: otherPrevSecret.signatureHtml }
                : otherBrand.mailConfig?.signatureHtml
                  ? { signatureHtml: otherBrand.mailConfig.signatureHtml }
                  : {}),
            };
            await otherSecretRef.set(sharedSecretDoc, { merge: true });
            await otherDoc.ref.update({
              ...(perBrandRecipients && perBrandRecipients.length > 0 ? { reportRecipients: perBrandRecipients } : {}),
              mailConfig: sharedMailConfig,
              updatedAt: nowIso,
            });
            appliedBrandIds.push(otherDoc.id);
          }
        }

        res.status(200).json({
          ok: true,
          recipientsCount: rawRecipients ? rawRecipients.length : undefined,
          mode: mode ?? undefined,
          mailConfig: mailConfigPatch,
          appliedBrandIds,
        });
        return;
      }

      if (action === 'test-mail-config') {
        const { user } = await requireAction(req.headers.authorization, 'manage_connections', brandId);
        const [brandSnap, secretSnap] = await Promise.all([
          db().doc(`brands/${brandId}`).get(),
          db().doc(`brands/${brandId}/integrationSecrets/reportEmail`).get(),
        ]);
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
        const cfg = secretSnap.exists ? (secretSnap.data() as ReportEmailSecret) : null;
        const targetEmail = String(req.body?.toEmail || brand.reportRecipients?.[0] || user.email || '').trim();
        if (!targetEmail) throw new HttpError(400, 'Specify a recipient email address to send the test message.');
        const testSig = sanitizeEmailSignatureHtml(cfg?.signatureHtml ?? brand.mailConfig?.signatureHtml);
        const delivery = await sendConfiguredEmail(
          {
            brandId: brand.id,
            brandName: brand.name,
            to: [targetEmail],
            subject: `${brand.name} — Domain Mail Connection Verified`,
            html: `<p>Your Brand Studio mail channel (<strong>${cfg?.mode || 'unconfigured'}</strong>) for <strong>${brand.name}</strong> is live and delivering cleanly.</p>${
              cfg?.replyTo ? `<p style="font-size:12px;color:#475569;">Reply-To: ${cfg.replyTo}</p>` : ''
            }${testSig ? `<div style="margin-top:16px;padding-top:12px;border-top:1px solid #e2e8f0;">${testSig}</div>` : ''}`,
          },
          cfg,
          fetch,
          { quota: brandMailQuota(brand) },
        );
        if (delivery.status !== 'sent') {
          throw new HttpError(400, delivery.error || 'Mail delivery failed or channel is not configured yet.');
        }
        res.status(200).json({ ok: true, sentTo: delivery.sentTo });
        return;
      }

      if (action === 'list-mail-data') {
        await requireAction(req.headers.authorization, 'view_reports', brandId);
        const [subsSnap, campsSnap] = await Promise.all([
          db().collection('mailSubscribers').where('brandId', '==', brandId).get(),
          db().collection('mailCampaigns').where('brandId', '==', brandId).get(),
        ]);
        const subscribers = subsSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MailSubscriber, 'id'>) }))
          .sort((a, b) => b.subscribedAt.localeCompare(a.subscribedAt));
        const campaigns = campsSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MailCampaign, 'id'>) }))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        res.status(200).json({ ok: true, subscribers, campaigns });
        return;
      }

      if (action === 'upsert-subscribers') {
        const { user } = await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
        const rows = Array.isArray(req.body?.entries) ? (req.body.entries as { email?: string; name?: string; tags?: string[] }[]) : [];
        if (rows.length === 0) throw new HttpError(400, 'Provide at least one subscriber email.');
        const nowIso = new Date().toISOString();
        // Fix 30: DPDP needs specific consent for marketing mail; it is recorded on each subscriber.
        const consent = subscriberConsentFields(req.body, user.uid, nowIso);
        const existingSnap = await db().collection('mailSubscribers').where('brandId', '==', brandId).get();
        const byEmail = new Map<string, string>();
        for (const d of existingSnap.docs) {
          byEmail.set(String((d.data() as MailSubscriber).email || '').toLowerCase(), d.id);
        }
        const batch = db().batch();
        let added = 0;
        for (const item of rows.slice(0, 200)) {
          const email = String(item.email || '').trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
          const existingId = byEmail.get(email);
          const id = existingId || `sub-${randomBytes(6).toString('hex')}`;
          const tags = Array.isArray(item.tags) ? item.tags.map((t) => String(t).trim()).filter(Boolean) : [];
          if (existingId) {
            batch.set(
              db().doc(`mailSubscribers/${id}`),
              {
                ...(item.name ? { name: item.name.trim() } : {}),
                ...(tags.length > 0 ? { tags } : {}),
                ...consent,
              },
              { merge: true },
            );
          } else {
            const sub: MailSubscriber = {
              id,
              brandId,
              email,
              ...(item.name ? { name: item.name.trim() } : {}),
              tags,
              source: 'manual',
              status: 'subscribed',
              unsubscribeToken: randomBytes(12).toString('hex'),
              subscribedAt: nowIso,
              ...consent,
            };
            batch.set(db().doc(`mailSubscribers/${id}`), sub);
            added += 1;
          }
        }
        await batch.commit();
        res.status(200).json({ ok: true, added });
        return;
      }

      if (action === 'toggle-subscriber-status') {
        await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
        const subId = String(req.body?.subscriberId || '').trim();
        const status = req.body?.status === 'unsubscribed' ? 'unsubscribed' : 'subscribed';
        if (!subId) throw new HttpError(400, 'subscriberId is required.');
        const subRef = db().doc(`mailSubscribers/${subId}`);
        const subSnap = await subRef.get();
        if (!subSnap.exists || (subSnap.data() as MailSubscriber).brandId !== brandId) {
          throw new HttpError(404, 'Subscriber not found.');
        }
        await subRef.update({
          status,
          ...(status === 'unsubscribed' ? { unsubscribedAt: new Date().toISOString() } : { unsubscribedAt: FieldValue.delete() }),
        });
        res.status(200).json({ ok: true });
        return;
      }

      if (action === 'send-newsletter-campaign') {
        const { user } = await requireAction(req.headers.authorization, 'publish_article', brandId);
        const subject = String(req.body?.subject || '').trim();
        const preheader = String(req.body?.preheader || '').trim();
        const htmlBody = String(req.body?.htmlBody || '').trim();
        const tagFilter = String(req.body?.tagFilter || '').trim();
        if (!subject || !htmlBody) {
          throw new HttpError(400, 'Newsletter subject and body HTML are required.');
        }

        const [brandSnap, secretSnap, subsSnap] = await Promise.all([
          db().doc(`brands/${brandId}`).get(),
          db().doc(`brands/${brandId}/integrationSecrets/reportEmail`).get(),
          db().collection('mailSubscribers').where('brandId', '==', brandId).get(),
        ]);
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
        const cfg = secretSnap.exists ? (secretSnap.data() as ReportEmailSecret) : null;
        if (!cfg) {
          throw new HttpError(400, 'Configure GoDaddy SMTP, Resend, or Webhook in Settings → Report emails first.');
        }

        let targetSubs = subsSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MailSubscriber, 'id'>) }))
          .filter((s) => s.status === 'subscribed');
        if (tagFilter) {
          targetSubs = targetSubs.filter((s) => s.tags.some((t) => t.toLowerCase() === tagFilter.toLowerCase()));
        }
        if (targetSubs.length === 0) {
          throw new HttpError(400, 'No active subscribed contacts match this campaign filter.');
        }

        const nowIso = new Date().toISOString();
        const campId = `camp-${Date.now().toString(36)}`;
        const campaign: MailCampaign = {
          id: campId,
          brandId,
          subject,
          ...(preheader ? { preheader } : {}),
          htmlBody,
          ...(tagFilter ? { tagFilter } : {}),
          status: 'sending',
          recipientCount: targetSubs.length,
          sentCount: 0,
          failedCount: 0,
          createdBy: user.uid,
          createdAt: nowIso,
        };

        // Fix 28: the campaign exists before the first mail; each send is recorded; the scheduler sends the rest.
        const campRef = db().doc(`mailCampaigns/${campId}`);
        await campRef.set(campaign);
        const outcome = await dispatchNewsletterToSubscribers(brand, campaign, targetSubs, cfg, NEWSLETTER_UNSUB_URL, fetch, {
          recordSent: (subId, status) => campRef.collection('sent').doc(subId).set({ status, at: new Date().toISOString() }).then(() => undefined),
          quota: brandMailQuota(brand),
        });
        campaign.sentCount = outcome.sentCount;
        campaign.failedCount = outcome.failedCount;
        campaign.status = newsletterStatus(campaign, outcome.remaining);
        campaign.sentAt = new Date().toISOString();
        await campRef.set(campaign);
        await brandSnap.ref.set({ mailConfig: { ...(brand.mailConfig ?? {}), lastSentAt: campaign.sentAt } }, { merge: true });

        res.status(200).json({
          ok: outcome.sentCount > 0 || outcome.capped,
          campaign,
          errors: outcome.capped
            ? [...outcome.errors, `Daily mail limit (${dailyMailCapFor(brand)} a day) reached: the rest send automatically tomorrow.`]
            : outcome.errors,
        });
        return;
      }

      if (action === 'save-paid-analytics-config') {
        await requireAction(req.headers.authorization, 'manage_connections', brandId);
        const brandSnap = await db().doc(`brands/${brandId}`).get();
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const existingBrand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };

        const nowIso = new Date().toISOString();
        const secretRef = db().doc(`brands/${brandId}/integrationSecrets/paidAnalytics`);
        const [prevSnap, fbSnap, wsSecret] = await Promise.all([
          secretRef.get(),
          db().doc(`brands/${brandId}/socialSecrets/facebook`).get(),
          loadGoogleWorkspaceSecret(brandId),
        ]);
        const prev = (prevSnap.exists ? prevSnap.data() : {}) as Partial<PaidAnalyticsSecret>;
        const str = (v: unknown, fallback?: string) => (v !== undefined ? String(v || '').trim() : (fallback || ''));

        const clearMetaToken = Boolean(req.body?.clearMetaAccessToken);
        const clearGoogleAdsDevToken = Boolean(req.body?.clearGoogleAdsDeveloperToken);
        const clearGoogleToken = Boolean(req.body?.clearGoogleRefreshToken);

        const rawGtmPathInput = req.body?.gtmContainerPath !== undefined ? String(req.body.gtmContainerPath || '').trim() : prev.gtmContainerPath;
        let validatedGtmPath = '';
        if (rawGtmPathInput) {
          try {
            validatedGtmPath = normalizeGtmContainerPath(rawGtmPathInput);
          } catch (err) {
            throw new HttpError(400, err instanceof Error ? err.message : 'Invalid GTM Container API Path.');
          }
        }

        const rawCurrency =
          req.body?.currency !== undefined
            ? String(req.body.currency || '').trim().toUpperCase()
            : (existingBrand.paidAnalytics?.currency || 'INR');
        if (!/^[A-Z]{3}$/.test(rawCurrency)) {
          throw new HttpError(400, 'Currency must be a 3-letter ISO code such as INR or USD.');
        }

        const rawTargetCpaInput = req.body?.targetCpa;
        let targetCpa: number | undefined = existingBrand.paidAnalytics?.targetCpa;
        if (rawTargetCpaInput !== undefined) {
          if (rawTargetCpaInput === null || rawTargetCpaInput === '') {
            targetCpa = undefined;
          } else {
            const parsedTargetCpa = Number(rawTargetCpaInput);
            if (!Number.isFinite(parsedTargetCpa) || parsedTargetCpa <= 0 || parsedTargetCpa > 10_000_000) {
              throw new HttpError(400, 'Target CPA must be a positive number up to 10,000,000.');
            }
            targetCpa = Math.round(parsedTargetCpa * 100) / 100;
          }
        }

        const rawWasteInput = req.body?.wasteMinSpend;
        let wasteMinSpend: number = existingBrand.paidAnalytics?.wasteMinSpend ?? 500;
        if (rawWasteInput !== undefined) {
          const parsedWaste = Number(rawWasteInput);
          if (!Number.isFinite(parsedWaste) || parsedWaste < 0 || parsedWaste > 10_000_000) {
            throw new HttpError(400, 'Minimum waste threshold must be between 0 and 10,000,000.');
          }
          wasteMinSpend = Math.round(parsedWaste * 100) / 100;
        }

        const nextMetaToken = clearMetaToken ? '' : str(req.body?.metaAccessToken, prev.metaAccessToken);
        const nextGoogleAdsDevToken = clearGoogleAdsDevToken
          ? ''
          : str(req.body?.googleAdsDeveloperToken, prev.googleAdsDeveloperToken);
        const nextGoogleRefreshToken = clearGoogleToken ? '' : str(req.body?.googleRefreshToken, prev.googleRefreshToken);

        const nextSecret: PaidAnalyticsSecret = {
          ...(str(req.body?.metaAdAccountId, prev.metaAdAccountId) ? { metaAdAccountId: str(req.body?.metaAdAccountId, prev.metaAdAccountId) } : {}),
          ...(nextMetaToken ? { metaAccessToken: nextMetaToken } : {}),
          ...(str(req.body?.googleAdsCustomerId, prev.googleAdsCustomerId)
            ? { googleAdsCustomerId: str(req.body?.googleAdsCustomerId, prev.googleAdsCustomerId) }
            : {}),
          ...(str(req.body?.googleAdsLoginCustomerId, prev.googleAdsLoginCustomerId)
            ? { googleAdsLoginCustomerId: str(req.body?.googleAdsLoginCustomerId, prev.googleAdsLoginCustomerId) }
            : {}),
          ...(nextGoogleAdsDevToken ? { googleAdsDeveloperToken: nextGoogleAdsDevToken } : {}),
          ...(str(req.body?.ga4PropertyId, prev.ga4PropertyId) ? { ga4PropertyId: str(req.body?.ga4PropertyId, prev.ga4PropertyId) } : {}),
          ...(str(req.body?.gtmContainerId, prev.gtmContainerId) ? { gtmContainerId: str(req.body?.gtmContainerId, prev.gtmContainerId) } : {}),
          ...(validatedGtmPath ? { gtmContainerPath: validatedGtmPath } : {}),
          ...(nextGoogleRefreshToken ? { googleRefreshToken: nextGoogleRefreshToken } : {}),
          ...(clearGoogleToken ? {} : str(req.body?.googleClientId, prev.googleClientId) ? { googleClientId: str(req.body?.googleClientId, prev.googleClientId) } : {}),
          ...(clearGoogleToken ? {} : str(req.body?.googleClientSecret, prev.googleClientSecret) ? { googleClientSecret: str(req.body?.googleClientSecret, prev.googleClientSecret) } : {}),
          ...(!clearGoogleToken && prev.googleAccessToken ? { googleAccessToken: prev.googleAccessToken } : {}),
          ...(!clearGoogleToken && prev.googleExpiresAt ? { googleExpiresAt: prev.googleExpiresAt } : {}),
          updatedAt: nowIso,
        };
        // Full overwrite (without merge) ensures cleared IDs and removed tokens are genuinely deleted from Firestore.
        await secretRef.set(nextSecret);

        const summary = maskPaidAnalyticsSummary(
          { currency: rawCurrency, targetCpa, wasteMinSpend, updatedAt: nowIso },
          nextSecret,
          Boolean(fbSnap.exists && (fbSnap.data() as { accessToken?: string })?.accessToken),
          Boolean(wsSecret && (wsSecret.accessToken || wsSecret.refreshToken)),
        );
        await brandSnap.ref.update({ paidAnalytics: summary, updatedAt: nowIso });
        res.status(200).json({ ok: true, paidAnalytics: summary });
        return;
      }

      if (action === 'get-paid-analytics-reports') {
        await requireAction(req.headers.authorization, 'view_paid_analytics', brandId);
        const [auditSnap, paidSnap, brandSnap] = await Promise.all([
          db().doc(`brands/${brandId}/analyticsReports/trackingAudit`).get(),
          db().doc(`brands/${brandId}/analyticsReports/paidSnapshot`).get(),
          db().doc(`brands/${brandId}`).get(),
        ]);
        const legacyBrand = brandSnap.exists ? (brandSnap.data() as BrandProfile) : null;
        res.status(200).json({
          ok: true,
          audit: auditSnap.exists ? auditSnap.data() : (legacyBrand?.latestTrackingAudit ?? null),
          snapshot: paidSnap.exists ? paidSnap.data() : (legacyBrand?.latestPaidSnapshot ?? null),
        });
        return;
      }

      if (action === 'run-tracking-audit') {
        await requireAction(req.headers.authorization, 'view_paid_analytics', brandId);
        const [brandSnap, secretSnap, wsSecret] = await Promise.all([
          db().doc(`brands/${brandId}`).get(),
          db().doc(`brands/${brandId}/integrationSecrets/paidAnalytics`).get(),
          loadGoogleWorkspaceSecret(brandId),
        ]);
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
        const secret = secretSnap.exists ? (secretSnap.data() as PaidAnalyticsSecret) : null;
        const audit = await runLiveConversionTrackingAudit(brand, {
          secret,
          googleWorkspaceFallback: wsSecret,
          onPaidGoogleRefresh: async (patch) => {
            await db().doc(`brands/${brandId}/integrationSecrets/paidAnalytics`).set(patch, { merge: true });
          },
        });
        await Promise.all([
          db().doc(`brands/${brandId}/analyticsReports/trackingAudit`).set(audit),
          brandSnap.ref.update({
            latestTrackingAudit: FieldValue.delete(),
            updatedAt: new Date().toISOString(),
          }),
        ]);
        res.status(200).json({ ok: true, audit });
        return;
      }

      if (action === 'sync-paid-analytics') {
        await requireAction(req.headers.authorization, 'view_paid_analytics', brandId);
        const daysNum = Number(req.body?.periodDays || 30);
        const periodDays: 7 | 30 | 90 = daysNum === 7 ? 7 : daysNum === 90 ? 90 : 30;
        const cutoffIso = new Date(Date.now() - periodDays * 86_400_000).toISOString();
        const [brandSnap, secretSnap, fbSnap, wsSecret, enqSnap] = await Promise.all([
          db().doc(`brands/${brandId}`).get(),
          db().doc(`brands/${brandId}/integrationSecrets/paidAnalytics`).get(),
          db().doc(`brands/${brandId}/socialSecrets/facebook`).get(),
          loadGoogleWorkspaceSecret(brandId),
          db()
            .collection('enquiries')
            .where('brandId', '==', brandId)
            .where('createdAt', '>=', cutoffIso)
            .orderBy('createdAt', 'asc')
            .limit(1000)
            .get(),
        ]);
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
        const rawSecret = secretSnap.exists ? (secretSnap.data() as PaidAnalyticsSecret) : { updatedAt: new Date().toISOString() };
        const fbTok = fbSnap.exists ? String((fbSnap.data() as { accessToken?: string })?.accessToken || '') : '';
        const effectiveSecret: PaidAnalyticsSecret = {
          ...rawSecret,
          ...(rawSecret.metaAdAccountId && !rawSecret.metaAccessToken && fbTok ? { metaAccessToken: fbTok } : {}),
        };
        const enquiries = enqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enquiry, 'id'>) }));
        const snapshot = await syncBrandPaidAnalytics(brand, effectiveSecret, enquiries, {
          periodDays,
          googleWorkspaceFallback: wsSecret,
          onPaidGoogleRefresh: async (patch) => {
            await db().doc(`brands/${brandId}/integrationSecrets/paidAnalytics`).set(patch, { merge: true });
          },
        });
        await Promise.all([
          db().doc(`brands/${brandId}/analyticsReports/paidSnapshot`).set(snapshot),
          brandSnap.ref.update({
            latestPaidSnapshot: FieldValue.delete(),
            updatedAt: new Date().toISOString(),
          }),
        ]);
        res.status(200).json({ ok: true, snapshot });
        return;
      }

      throw new HttpError(400, `Unsupported insightsApi action: ${action}`);
    } catch (err) {
      sendError(res, err);
    }
  }),
);

/**
 * Google Workspace (Drive + Sheets) & Automated Post/Article Generator API:
 * - `save-google-workspace`: stores non-secret IDs/toggles on BrandProfile + OAuth/Gemini keys in `integrationSecrets`.
 * - `disconnect-google-workspace`: removes Google Workspace tokens and marks disconnected.
 * - `sync-sheets`: pushes `Reports`, `Posts & Reels`, and `Articles` into the brand's Google Sheet.
 * - `backup-drive`: uploads brand images, clips, and Reels into `Images` / `Clips & Reels` Google Drive subfolders.
 * - `auto-generate`: generates `pending` social posts & `proposed` articles from brief/Drive/Sheet and syncs.
 */
export const workspaceApi = onRequest(
  { cors: true, invoker: 'public', timeoutSeconds: 300, memory: '512MiB' },
  withAudit('workspaceApi', async (req, res) => {
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
      const action = String(req.body?.action || '');
      // Fix 53: articles and posts are written only by the CLI Bridge or the plugin pack.
      if (action === 'auto-generate') throw new HttpError(410, 'Cloud writing was removed: use the CLI Bridge.');
      const brandId = String(req.body?.brandId || '').trim();
      if (!brandId) throw new HttpError(400, 'brandId is required.');

      if (action === 'save-google-workspace') {
        await requireAction(req.headers.authorization, 'manage_connections', brandId);
        const brandSnap = await db().doc(`brands/${brandId}`).get();
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };

        const nowIso = new Date().toISOString();
        const spreadsheetId = extractSpreadsheetId(String(req.body?.spreadsheetId ?? brand.googleWorkspace?.spreadsheetId ?? ''));
        const driveFolderId = extractDriveFolderId(String(req.body?.driveFolderId ?? brand.googleWorkspace?.driveFolderId ?? ''));
        const accessToken = String(req.body?.accessToken || '').trim();
        const refreshToken = String(req.body?.refreshToken || '').trim();
        const clientId = String(req.body?.clientId || '').trim();
        const clientSecret = String(req.body?.clientSecret || '').trim();
        const geminiApiKey = String(req.body?.geminiApiKey || '').trim();

        const existingSecret = await loadGoogleWorkspaceSecret(brandId);
        const secretPatch: Partial<GoogleWorkspaceSecret> = {
          ...(accessToken ? { accessToken } : {}),
          ...(refreshToken ? { refreshToken } : {}),
          ...(clientId ? { clientId } : {}),
          ...(clientSecret ? { clientSecret } : {}),
          ...(geminiApiKey ? { geminiApiKey } : {}),
          updatedAt: nowIso,
        };
        if (accessToken || refreshToken || clientId || clientSecret || geminiApiKey) {
          await db().doc(`brands/${brandId}/integrationSecrets/googleWorkspace`).set(secretPatch, { merge: true });
        }

        const hasToken = Boolean(accessToken || refreshToken || existingSecret?.accessToken || existingSecret?.refreshToken);
        const authMode = hasToken ? ('oauth' as const) : spreadsheetId ? ('service_account' as const) : undefined;
        const nextConfig = {
          connected: hasToken || Boolean(spreadsheetId || driveFolderId),
          ...(authMode ? { authMode } : {}),
          ...(spreadsheetId
            ? {
                spreadsheetId,
                spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
              }
            : {}),
          ...(driveFolderId
            ? {
                driveFolderId,
                driveFolderUrl: `https://drive.google.com/drive/folders/${driveFolderId}`,
              }
            : {}),
          autoBackupMediaToDrive: Boolean(req.body?.autoBackupMediaToDrive),
          autoSyncToSheets: Boolean(req.body?.autoSyncToSheets),
          autoGenerateFromBriefs: Boolean(req.body?.autoGenerateFromBriefs),
          cloudAiConfigured: Boolean(geminiApiKey || existingSecret?.geminiApiKey),
          ...(refreshToken
            ? { lastFourRefresh: refreshToken.slice(-4) }
            : brand.googleWorkspace?.lastFourRefresh
              ? { lastFourRefresh: brand.googleWorkspace.lastFourRefresh }
              : {}),
          updatedAt: nowIso,
        };
        await brandSnap.ref.update({ googleWorkspace: nextConfig, updatedAt: nowIso });
        res.status(200).json({ ok: true, googleWorkspace: nextConfig });
        return;
      }

      if (action === 'disconnect-google-workspace') {
        await requireAction(req.headers.authorization, 'manage_connections', brandId);
        const nowIso = new Date().toISOString();
        await Promise.all([
          db().doc(`brands/${brandId}/integrationSecrets/googleWorkspace`).delete(),
          db().doc(`brands/${brandId}`).update({
            googleWorkspace: { connected: false, updatedAt: nowIso },
            updatedAt: nowIso,
          }),
        ]);
        res.status(200).json({ ok: true });
        return;
      }

      if (action === 'provision-google-sheet') {
        const { user } = await requireAction(req.headers.authorization, 'manage_connections', brandId);
        const brandSnap = await db().doc(`brands/${brandId}`).get();
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };

        const nowIso = new Date().toISOString();
        const existingSecret = await loadGoogleWorkspaceSecret(brandId);
        const effectiveSecret: GoogleWorkspaceSecret = existingSecret ?? {
          authMode: 'service_account',
          updatedAt: nowIso,
        };
        const accessToken = await resolveGoogleWorkspaceAccessToken(effectiveSecret, {
          allowServiceAccountFallback: true,
          onSecretRefresh: (patch) => saveRefreshedWorkspaceSecretDoc(brandId, patch),
        });
        const extraEmails = Array.isArray(req.body?.shareEmails) ? req.body.shareEmails.map(String) : [];
        const created = await createProvisionedBrandSpreadsheet(
          brand,
          accessToken,
          [user.email || '', ...extraEmails],
          fetch,
          effectiveSecret,
        );
        const authMode =
          existingSecret?.refreshToken || existingSecret?.accessToken ? ('oauth' as const) : ('service_account' as const);
        const nextConfig = {
          ...(brand.googleWorkspace ?? {}),
          connected: true,
          authMode,
          spreadsheetId: created.spreadsheetId,
          spreadsheetUrl: created.spreadsheetUrl,
          autoSyncToSheets: true,
          autoGenerateFromBriefs: true,
          updatedAt: nowIso,
        };
        await brandSnap.ref.update({ googleWorkspace: nextConfig, updatedAt: nowIso });
        const synced = await runGoogleSheetsSyncForBrand({ ...brand, googleWorkspace: nextConfig }).catch(() => null);
        res.status(200).json({
          ok: true,
          googleWorkspace: nextConfig,
          sharedWith: created.sharedWith,
          ...(synced ? { synced } : {}),
        });
        return;
      }

      if (action === 'sync-sheets') {
        await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
        const brandSnap = await db().doc(`brands/${brandId}`).get();
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
        const summary = await runGoogleSheetsSyncForBrand(brand);
        res.status(200).json({ ok: true, summary });
        return;
      }

      if (action === 'backup-drive') {
        await requireAction(req.headers.authorization, 'edit_brand_settings', brandId);
        const brandSnap = await db().doc(`brands/${brandId}`).get();
        if (!brandSnap.exists) throw new HttpError(404, 'Brand not found.');
        const brand = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
        const summary = await runGoogleDriveBackupForBrand(brand);
        res.status(200).json({ ok: true, summary });
        return;
      }

      if (action === 'list-design-requests') {
        await requireAction(req.headers.authorization, 'propose_draft', brandId);
        const snap = await db().collection('designRequests').where('brandId', '==', brandId).get();
        const designRequests = snap.docs
          .map((d) => ({ ...(d.data() as Record<string, unknown> & { status?: string }), id: d.id }))
          // Fix 40: running jobs are listed too, so a reload shows them busy and resumes waiting.
          .filter((r) => ['waiting_for_pc', 'in_progress'].includes(String(r.status || '')));
        res.status(200).json({ ok: true, designRequests });
        return;
      }

      if (action === 'update-design-request') {
        await requireAction(req.headers.authorization, 'propose_draft', brandId);
        const requestId = String(req.body?.requestId || '').trim();
        const status = String(req.body?.status || '').trim();
        if (!requestId || !['waiting_for_pc', 'waiting_for_canva', 'in_progress', 'completed', 'failed'].includes(status)) {
          throw new HttpError(400, 'requestId and valid status (waiting_for_pc|waiting_for_canva|in_progress|completed|failed) are required.');
        }
        // Fix 40: a running Canva PC job is stored on the request, so a reload resumes it and it is never started twice.
        const jobId = String(req.body?.jobId || '').trim();
        if (status === 'in_progress' && !/^[A-Za-z0-9_-]{4,80}$/.test(jobId)) {
          throw new HttpError(400, 'in_progress needs the PC jobId.');
        }
        // Final review: a server compare-and-set, so two tabs (or a tab and the PC queue) never both start one design.
        const fromJobId = String(req.body?.fromJobId || '').trim() || undefined;
        const ref = db().doc(`designRequests/${requestId}`);
        const nowIso = new Date().toISOString();
        await db().runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists || String(snap.data()?.brandId || '') !== brandId) {
            throw new HttpError(404, 'Design request not found for this brand.');
          }
          if (!designStatusChangeAllowed(snap.data() as { status?: string; jobId?: string }, status, jobId, fromJobId)) {
            throw new HttpError(409, 'This design is already being made on the PC.');
          }
          tx.update(ref, {
            status,
            updatedAt: nowIso,
            ...(status === 'in_progress'
              ? { jobId, jobStartedAt: nowIso }
              : { jobId: FieldValue.delete(), jobStartedAt: FieldValue.delete() }),
          });
        });
        res.status(200).json({ ok: true, requestId, status, updatedAt: nowIso });
        return;
      }

      throw new HttpError(400, `Unsupported workspaceApi action: ${action}`);
    } catch (err) {
      sendError(res, err);
    }
  }),
);

/** OAuth2 callback for Blogger, WordPress.com & Tumblr article syndication (`/api/articleOAuth`). */
export const articleOAuth = onRequest(
  { cors: true, invoker: 'public', region: 'asia-south1' },
  async (req, res) => {
    const htmlErr = (msg: string, brandId = '') => {
      const safe = msg.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const back = `https://fv-brand-studio.web.app/?settings=website${brandId ? `&brandId=${encodeURIComponent(brandId)}` : ''}`;
      res.status(400).type('html').send(
        `<!doctype html><meta charset="utf-8"><title>Brand Studio OAuth</title>`
        + `<body style="font:15px/1.5 system-ui,sans-serif;padding:24px;color:#0f172a">`
        + `<p>${safe}</p><p><a href="${back}">Back to Brand Studio Settings</a></p></body>`,
      );
    };

    const state = String(req.query.state || '').trim();
    if (!/^[a-f0-9]{48}$/.test(state)) {
      htmlErr('Missing or invalid OAuth state. Press Connect via OAuth again in Settings.');
      return;
    }

    const stateRef = db().doc(`oauthStates/${state}`);
    let brandId = '';
    try {
      const stateSnap = await stateRef.get();
      const entry = stateSnap.exists
        ? (stateSnap.data() as { brandId?: string; target?: SyndicationOAuthTarget; shared?: boolean; redirectUri?: string; createdAt?: string })
        : undefined;
      await stateRef.delete().catch(() => {});

      brandId = String(entry?.brandId || '');
      const target = entry?.target;
      const createdMs = entry?.createdAt ? Date.parse(entry.createdAt) : 0;
      if (!entry || !brandId || !target || !['blogger', 'wordpress', 'tumblr'].includes(target) || Date.now() - createdMs > 15 * 60_000) {
        htmlErr('This OAuth connect session expired. Press Connect via OAuth again.', brandId);
        return;
      }

      if (req.query.error) {
        htmlErr(`Authorization cancelled or failed: ${String(req.query.error_description || req.query.error)}`, brandId);
        return;
      }

      const secretSnap = await db().doc(`brands/${brandId}/integrationSecrets/syndicationTargets`).get();
      const secretsMap = (entry.shared ? await readSharedArticleAccounts() : secretSnap.exists ? secretSnap.data() : {}) as BrandSyndicationSecretsMap;
      const appCfg = secretsMap[target];
      if (!appCfg?.clientId || !appCfg?.clientSecret) {
        htmlErr('OAuth Client ID and Client Secret were not saved on this target.', brandId);
        return;
      }

      const tokenPatch = await exchangeSyndicationOAuthCode(
        target,
        { clientId: appCfg.clientId, clientSecret: appCfg.clientSecret },
        String(req.query.code || ''),
        entry.redirectUri || SYNDICATION_OAUTH_REDIRECT,
      );
      const connectedAt = new Date().toISOString();
      if (entry.shared) {
        // Fix 52: the token belongs to the shared account; this brand's row is turned on and uses it.
        await mergeSyndicationTargetSecret(brandId, target, { ...tokenPatch, updatedAt: connectedAt }, 'shared');
        await mergeSyndicationTargetSecret(brandId, target, { enabled: true, autoPostOnPublish: true, useOwnAccount: false, updatedAt: connectedAt });
        await refreshSharedRowSummaries(target);
      } else {
        await mergeSyndicationTargetSecret(brandId, target, {
          ...tokenPatch,
          enabled: true,
          autoPostOnPublish: true,
          updatedAt: connectedAt,
        });
      }
      res.redirect(
        302,
        `https://fv-brand-studio.web.app/?settings=website&brandId=${encodeURIComponent(brandId)}&connected=${encodeURIComponent(target)}`,
      );
    } catch (err) {
      htmlErr(err instanceof Error ? err.message : 'OAuth exchange failed.', brandId);
    }
  },
);

/** Public RFC-8058 one-click newsletter unsubscribe handler. */
const escapeHtmlText = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Fix 29: the page a reader sees when opening the link; only its button (a POST) unsubscribes. */
function unsubscribeConfirmHtml(brandId: string, subId: string, token: string): string {
  const action = `?brandId=${encodeURIComponent(brandId)}&subId=${encodeURIComponent(subId)}&token=${encodeURIComponent(token)}`;
  return [
    '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title></head>',
    '<body style="font-family:sans-serif;padding:40px;text-align:center;">',
    '<h2>Unsubscribe from these emails?</h2>',
    `<form method="post" action="${escapeHtmlText(action)}">`,
    '<input type="hidden" name="List-Unsubscribe" value="One-Click">',
    '<button type="submit" style="font-size:16px;padding:12px 24px;border-radius:10px;border:0;background:#0f2747;color:#fff;">Unsubscribe</button>',
    '</form></body></html>',
  ].join('');
}

export const unsubscribeMail = onRequest({ cors: true, invoker: 'public' }, async (req, res) => {
  const brandId = String(req.query.brandId || req.body?.brandId || '').trim();
  const subId = String(req.query.subId || req.body?.subId || '').trim();
  const token = String(req.query.token || req.body?.token || '').trim();
  if (!brandId || !subId || !token) {
    res.status(400).send('Invalid unsubscribe link.');
    return;
  }
  // Fix 29: mail scanners open links (GET). Only a POST unsubscribes: Gmail/Yahoo one-click (RFC 8058) or the button.
  if (req.method !== 'POST') {
    res.status(200).type('html').send(unsubscribeConfirmHtml(brandId, subId, token));
    return;
  }
  const subRef = db().doc(`mailSubscribers/${subId}`);
  const snap = await subRef.get();
  if (!snap.exists) {
    res.status(404).send('Subscriber not found.');
    return;
  }
  const sub = snap.data() as MailSubscriber;
  if (sub.brandId !== brandId || sub.unsubscribeToken !== token) {
    res.status(403).send('Invalid unsubscribe token.');
    return;
  }
  await subRef.update({ status: 'unsubscribed', unsubscribedAt: new Date().toISOString() });
  res
    .status(200)
    .type('html')
    .send('<!doctype html><html><body style="font-family:sans-serif;padding:40px;text-align:center;"><h2>Unsubscribed</h2><p>You have been removed from future emails.</p></body></html>');
});

// Activity log database watchers (2026-12-17).
export {
  auditArticles,
  auditBrands,
  auditDesignRequests,
  auditPcJobs,
  auditSocialPosts,
  auditUsers,
  auditWhatsAppAccounts,
} from './auditTriggers';
