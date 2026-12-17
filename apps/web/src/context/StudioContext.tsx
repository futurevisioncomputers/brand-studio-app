import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePcHoursIst } from '../hooks/usePcHours';
import { onAuthStateChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
import {
  ARTICLE_SYNDICATION_META,
  EMPTY_CONNECTIONS,
  placeArticleVisual,
  type ArticleMotionVisual,
  SEED_ARTICLES,
  SEED_BRANDS,
  SEED_ENQUIRIES,
  SEED_FESTIVALS,
  SEED_POSTS,
  SEED_TRACKED_LINKS,
  SEED_USERS,
  buildArticleSyndicationKit,
  buildMonthlyReportSnapshot,
  buildRecycledPostDraft,
  buildUtmUrl,
  canAccessBrand,
  canPerformAction,
  detectLeadKeywords,
  filterByUserBrands,
  getRoleForBrand,
  injectRelatedCoursesMarkdown,
  normalizePackMediaPath,
  parsePluginSocialPack,
  shopifyProductToDraft,
  shouldRouteToManualQueue,
  missingMediaError,
  coverJobsForDeletedArticle,
  coverJobForNewArticle,
  pcStatusChangeToast,
  type PcStatus,
  cleanMadeByTool,
  type MadeByTool,
  toIstIsoString,
  toSlug,
  type ArticleSyndicationTarget,
  type BrandAction,
  type BrandArticle,
  type BrandProfile,
  type BrandWhatsAppConfig,
  type DesignRequest,
  type Enquiry,
  type EnquirySource,
  type EnquiryStatus,
  type MailCampaign,
  type MailSubscriber,
  type PaidAnalyticsConfig,
  type PaidPerformanceSnapshot,
  type FestivalEvent,
  type GoogleWorkspaceConfig,
  type ReportSnapshot,
  type ScannerChatInput,
  type ShopifyProductInput,
  type SocialConnectionSummary,
  type SocialFormat,
  type SocialPlatform,
  type SocialPost,
  type SyndicationTargetSummary,
  type TrackedLink,
  type TrackingAuditResult,
  type UserProfile,
  type UserRole,
  type WebsiteCmsType,
  type WhatsAppActionReport,
  type WhatsAppChatbotMode,
  type WhatsAppMode,
  type WhatsAppSessionState,
  buildScannerActionReportFallback,
  coverTargetArticleId,
  nextCanvaWaitingJob,
  existingCoverRequest,
  articlePicturesReady,
  ARTICLE_PICTURES_REFUSAL,
} from '@brand-studio/shared';
import { readShowHelpIconsPref, writeShowHelpIconsPref } from '../components/ui/InfoTip';
import { getFirebaseClients, isFirebaseConfigured } from '../firebase';
import {
  cloudAddFestival,
  cloudApprovePost,
  cloudApproveWhatsAppDraft,
  cloudBridgeOfflineAlert,
  cloudCanvaWaitingAlert,
  cloudPcBridgeStatus,
  cloudSavePcQueueConfig,
  cloudQueuePcJob,
  cloudCreateBridgeToken,
  cloudBackupMediaToDrive,
  cloudBootstrapFirstAdmin,
  cloudConnectSocial,
  cloudCreateBrand,
  cloudCreateDesignRequest,
  cloudCreateEnquiry,
  cloudCreatePost,
  cloudDeleteArticle,
  cloudDeleteDesignRequest,
  cloudLinkCoverRequest,
  cloudDeletePost,
  cloudEmailArticleReport,
  cloudCreateTrackedLink,
  cloudDisconnectGoogleWorkspace,
  cloudDisconnectSocial,
  cloudGenerateDailyPost,
  cloudGenerateInviteLink,
  cloudGenerateMonthlyReport,
  cloudListMailData,
  cloudMarkManualPosted,
  cloudToggleFbGroupShare,
  cloudProvisionGoogleSheet,
  cloudGetPaidAnalyticsReports,
  cloudApproveArticle,
  cloudPublishArticleToSite,
  cloudPublishPostNow,
  cloudResolveStartedPlatform,
  cloudRunTrackingAudit,
  cloudSaveArticle,
  cloudSaveCmsConfig,
  cloudSaveGoogleWorkspaceConfig,
  cloudSavePaidAnalyticsConfig,
  cloudSaveReportEmailConfig,
  cloudSaveShopifyWebhook,
  cloudSaveSyndicationConfig,
  cloudSendNewsletterCampaign,
  cloudStartSyndicationOAuth,
  cloudSeedStarterWorkspace,
  cloudSyndicateArticle,
  cloudCheckArticleLive,
  cloudClearWhatsAppData,
  cloudDeleteWhatsAppAccount,
  cloudDiscardWhatsAppDraft,
  cloudGenerateWhatsAppScannerReport,
  cloudGetWhatsAppMcpToken,
  cloudGetWhatsAppScannerStatus,
  cloudLogoutWhatsAppScanner,
  cloudMarkWhatsAppDone,
  cloudRotateWhatsAppMcpToken,
  cloudSaveWhatsAppConfig,
  cloudSendWhatsAppReply,
  cloudStartWhatsAppCloudScanner,
  cloudSyncWhatsAppScannerReport,
  cloudUpdateWhatsAppThread,
  cloudSyncArticleStats,
  cloudSyncGoogleSheets,
  cloudSyncInsights,
  cloudSyncPaidAnalytics,
  type PaidAnalyticsSaveInput,
  cloudTestDmPermissions,
  cloudTestMailConfig,
  cloudToggleSubscriberStatus,
  cloudTriggerGithubCrosspost,
  cloudUpdateArticle,
  cloudUpdateBrand,
  cloudUpdateDesignRequestStatus,
  cloudUpdateEnquiryStatus,
  cloudUpdatePost,
  cloudUpdateTrackedLinkShowInBio,
  cloudUpsertSubscribers,
  cloudUpsertUser,
  type ReportEmailInput,
  emptyCloudWorkspaceData,
  subscribeToBrandConnections,
  subscribeToOwnUserProfile,
  subscribeToWorkspaceCollections,
  subscribeToWorkspaceMeta,
  uploadBrandMediaToStorage,
} from '../services/cloudStore';
import { CanvaWaitError, articleCoverRequest, pluginPackStartError, waitForPcJob } from '../services/pcJobs';
import { recordSignIn, recordSignOut } from '../services/activityLog';

export type NavTab =
  | 'dashboard'
  | 'calendar'
  | 'poster'
  | 'composer'
  | 'enquiries'
  | 'whatsapp'
  | 'linkinbio'
  | 'festivals'
  | 'articles'
  | 'reports'
  | 'customers'
  | 'accounts'
  | 'settings'
  | 'team'
  | 'help';

export type CustomerSection = 'enquiries' | 'whatsapp' | 'linkinbio' | 'reports';

export type SettingsSection =
  | 'rules'
  | 'accounts'
  | 'website'
  | 'google'
  | 'analytics'
  | 'shopify'
  | 'emails'
  | 'whatsapp'
  | 'team'
  | 'system'
  | 'usage'
  | 'activity'
  | 'advanced';

export interface ToastMessage {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

const STORAGE_KEY = 'brand-studio:local-state:v5';

/** A visual the CLI Bridge made for an article (fix 53: an animated GIF plus its last-frame PNG). */
type CliVisualFile = {
  file?: string;
  relPath?: string;
  still?: string;
  style?: ArticleMotionVisual['style'];
  position?: 'before' | 'after';
  alt?: string;
  caption?: string;
  anchor?: string;
  anchorHeading?: string;
};

interface PersistedState {
  users: UserProfile[];
  currentUid: string;
  brands: BrandProfile[];
  activeBrandId: string;
  connections: Record<string, SocialConnectionSummary[]>;
  posts: SocialPost[];
  designRequests?: DesignRequest[];
  articles: BrandArticle[];
  trackedLinks: TrackedLink[];
  enquiries: Enquiry[];
  festivals: FestivalEvent[];
  reportSnapshots: ReportSnapshot[];
}

function defaultState(): PersistedState {
  return {
    users: SEED_USERS,
    currentUid: SEED_USERS[0].uid,
    brands: SEED_BRANDS,
    activeBrandId: SEED_BRANDS[0].id,
    connections: EMPTY_CONNECTIONS,
    posts: SEED_POSTS,
    designRequests: [],
    articles: SEED_ARTICLES,
    trackedLinks: SEED_TRACKED_LINKS,
    enquiries: SEED_ENQUIRIES,
    festivals: SEED_FESTIVALS,
    reportSnapshots: [],
  };
}

function loadState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!Array.isArray(parsed.brands) || !Array.isArray(parsed.users)) return defaultState();
    return {
      users: parsed.users,
      currentUid: parsed.currentUid || parsed.users[0]?.uid || SEED_USERS[0].uid,
      brands: parsed.brands,
      activeBrandId: parsed.activeBrandId || parsed.brands[0]?.id || 'all',
      connections: parsed.connections || EMPTY_CONNECTIONS,
      posts: Array.isArray(parsed.posts) ? parsed.posts : SEED_POSTS,
      designRequests: Array.isArray(parsed.designRequests) ? parsed.designRequests : [],
      articles: Array.isArray(parsed.articles) ? parsed.articles : SEED_ARTICLES,
      trackedLinks: Array.isArray(parsed.trackedLinks) ? parsed.trackedLinks : SEED_TRACKED_LINKS,
      enquiries: Array.isArray(parsed.enquiries) ? parsed.enquiries : SEED_ENQUIRIES,
      festivals: Array.isArray(parsed.festivals) ? parsed.festivals : SEED_FESTIVALS,
      reportSnapshots: Array.isArray(parsed.reportSnapshots) ? parsed.reportSnapshots : [],
    };
  } catch {
    return defaultState();
  }
}

interface NewBrandInput {
  name: string;
  industryLabel: string;
  website: string;
  handle: string;
  cta: string;
  primaryColor: string;
  accentColor: string;
  designTool: BrandProfile['creative']['designTool'];
  interestSkill: BrandProfile['creative']['interestSkill'];
  allowAiProductImages: boolean;
  cmsType: BrandProfile['websiteCms']['type'];
}

export type AuthStatus =
  | 'local'
  | 'loading'
  | 'unauthenticated'
  | 'unverified'
  | 'unprovisioned'
  | 'disabled'
  | 'authenticated';

interface StudioContextValue {
  currentUser: UserProfile;
  users: UserProfile[];
  visibleBrands: BrandProfile[];
  allBrands: BrandProfile[];
  activeBrandId: string;
  activeBrand: BrandProfile | undefined;
  activeBrandRole: UserRole | null;
  connections: Record<string, SocialConnectionSummary[]>;
  posts: SocialPost[];
  designRequests: DesignRequest[];
  articles: BrandArticle[];
  trackedLinks: TrackedLink[];
  enquiries: Enquiry[];
  festivals: FestivalEvent[];
  reportSnapshots: ReportSnapshot[];
  activeTab: NavTab;
  customerSection: CustomerSection;
  settingsSection: SettingsSection;
  showHelpIcons: boolean;
  toast: ToastMessage | null;
  editingPostId: string | null;
  cliBridgeOnline: boolean;
  /** Fix 53 part 6: the PC's own signal is fresh (seen in the last 10 minutes), even if this browser cannot reach it. */
  pcOnline: boolean;
  /** Owner 2026-12-14: the PC helper's state for the header pill. */
  pcStatus: PcStatus;
  /** Optimization #4: pause/unpause unattended background auto-queue globally or per brand. */
  savePcQueueConfig: (input: { autoQueuePaused: boolean; pausedBrands: string[] }) => Promise<{ autoQueuePaused: boolean; pausedBrands: string[] }>;
  queuePcJob: (brandId: string, type: 'write_article' | 'cover', input: Record<string, string>) => Promise<{ message: string }>;
  cliBridgeUrl: string;
  cliBridgeProvider: string | null;
  cliBridgeAvailableProviders: string[];
  cliBridgePreferredProvider: string;
  setCliBridgeUrl: (url: string) => void;
  setCliBridgePreferredProvider: (provider: string) => void;
  checkCliBridge: (urlOverride?: string) => Promise<boolean>;
  firebaseReady: boolean;
  authStatus: AuthStatus;
  cloudUserMeta: { email?: string; uid?: string };
  cloudError: string | null;
  clearCloudError: () => void;
  setActiveTab: (tab: NavTab) => void;
  setCustomerSection: (section: CustomerSection) => void;
  setSettingsSection: (section: SettingsSection) => void;
  setShowHelpIcons: (show: boolean) => void;
  showToast: (toast: ToastMessage) => void;
  dismissToast: () => void;
  setActiveBrandId: (id: string) => void;
  switchDemoUser: (uid: string) => void;
  can: (action: BrandAction, brandId?: string) => boolean;
  uploadMedia: (brandId: string, file: File) => Promise<string>;
  signOutCloud: () => Promise<void>;
  bootstrapFirstAdmin: () => Promise<void>;
  seedStarterWorkspace: () => Promise<void>;
  addBrand: (input: NewBrandInput) => BrandProfile;
  updateBrand: (brandId: string, patch: Partial<BrandProfile>) => void;
  /** Fix 54: saves a brand change and waits for the cloud; the change is undone and the error thrown if it fails. */
  saveBrandPatch: (brandId: string, patch: Partial<BrandProfile>) => Promise<void>;
  connectSocial: (
    brandId: string,
    platform: SocialPlatform,
    accountLabel: string,
    accountId: string,
    token: string,
    extra?: {
      boardId?: string;
      mode?: 'trial' | 'standard' | 'test' | 'live';
      refreshToken?: string;
      clientId?: string;
      clientSecret?: string;
    },
  ) => void;
  disconnectSocial: (brandId: string, platform: SocialPlatform) => void;
  createPost: (draft: Omit<SocialPost, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'results'>) => SocialPost;
  startEditingPost: (postId: string) => void;
  clearEditingPost: () => void;
  updatePost: (postId: string, patch: Partial<SocialPost>) => SocialPost | undefined;
  approvePost: (postId: string, scheduledAt?: string, forceManualQueue?: boolean) => Promise<void>;
  publishPostNow: (postId: string) => Promise<void>;
  resolveStartedPlatform: (
    postId: string,
    platform: SocialPlatform,
    resolution: 'not_posted' | 'mark_posted',
    livePostId?: string,
  ) => Promise<void>;
  markManualPosted: (postId: string, liveUrl?: string, note?: string) => void;
  toggleFbGroupShare: (postId: string, groupId: string, groupName: string, shared: boolean) => void;
  skipPost: (postId: string) => void;
  restorePost: (postId: string) => void;
  deletePost: (postId: string) => void;
  recycleWinnerPost: (postId: string) => void;
  createArticle: (draft: Omit<BrandArticle, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'syndicationLinks'>) => void;
  updateArticle: (articleId: string, patch: Partial<BrandArticle>) => void;
  approveArticle: (articleId: string, scheduledPublishAt?: string) => Promise<{ message?: string }>;
  deleteArticle: (articleId: string) => void;
  publishArticleToSite: (articleId: string) => Promise<{ canonicalUrl?: string; message?: string }>;
  syncArticleStats: (brandId: string, articleId?: string) => Promise<{ updatedArticles: number }>;
  emailArticleCrossPostReport: (brandId: string, articleId: string) => Promise<{ ok: boolean; message?: string }>;
  syndicateArticle: (
    articleId: string,
    target?: ArticleSyndicationTarget | 'all',
    force?: boolean,
  ) => Promise<{
    syndicationLinks: Partial<Record<ArticleSyndicationTarget, string>>;
    results: Array<{ target: ArticleSyndicationTarget; ok: boolean; url?: string; skipped?: boolean; message: string }>;
    message: string;
  }>;
  /** Fix 43: checks a waiting article's URL now; when live, copies start. */
  checkArticleLive: (articleId: string) => Promise<{ live: boolean; message: string }>;
  saveSyndicationConfig: (
    brandId: string,
    input: {
      target?: ArticleSyndicationTarget;
      enabled?: boolean;
      account?: 'shared' | 'own';
      autoPostOnPublish?: boolean;
      autoCrossPostOnPublish?: boolean;
      autoGenerateDailyArticle?: boolean;
      dailyArticleTimeIst?: string;
      dailyArticleTopics?: string[];
      githubActionsRepo?: string;
      ghToken?: string;
      apiKey?: string;
      accessToken?: string;
      refreshToken?: string;
      clientId?: string;
      clientSecret?: string;
      publicationId?: string;
      siteUrl?: string;
      blogId?: string;
      username?: string;
      appPassword?: string;
      accountLabel?: string;
      indexNowKey?: string;
    },
  ) => Promise<void>;
  startSyndicationOAuth: (
    brandId: string,
    target: 'blogger' | 'wordpress' | 'tumblr',
    input?: { clientId?: string; clientSecret?: string; account?: 'shared' | 'own' },
  ) => Promise<string>;
  /** Fix 53: one mail per brand per IST day when someone tries to write while the CLI Bridge is offline. */
  reportBridgeOffline: (brandId: string, what: string) => Promise<void>;
  /** Fix 53: connects the PC daily writer (admins): a new token, handed to the running CLI Bridge. */
  connectPcWriter: () => Promise<{ connected: boolean; token?: string; message: string }>;
  triggerGithubCrosspost: (brandId: string, workflows?: string[]) => Promise<{ ok: boolean; dispatched: string[]; message: string }>;
  saveCmsConfig: (
    brandId: string,
    input: {
      type: WebsiteCmsType;
      endpointUrl?: string;
      apiKey?: string;
      repo?: string;
      branch?: string;
      postsDir?: string;
      siteUrl?: string;
      shopDomain?: string;
      blogId?: string;
    },
  ) => Promise<void>;
  addSyndicationLink: (articleId: string, target: ArticleSyndicationTarget, url: string) => void;
  createTrackedLink: (input: { brandId: string; label: string; targetType: 'url' | 'whatsapp'; destinationUrl: string; whatsappPhone?: string; prefillMessage?: string; platform?: SocialPlatform; postId?: string; showInBio?: boolean }) => TrackedLink;
  toggleTrackedLinkInBio: (code: string, showInBio: boolean) => void;
  recordTrackedClick: (code: string) => void;
  addEnquiry: (input: { brandId: string; source: EnquirySource; customerName: string; contact: string; message: string; platform?: SocialPlatform; sourcePostId?: string }) => Enquiry;
  updateEnquiryStatus: (id: string, status: EnquiryStatus) => void;
  addFestivalEvent: (input: Omit<FestivalEvent, 'id'>) => void;
  importShopifyArrival: (brandId: string, product: ShopifyProductInput) => SocialPost;
  saveShopifyWebhook: (brandId: string, shopDomain: string, webhookSecret: string) => Promise<void>;
  syncBrandInsights: (brandId: string) => Promise<{
    scannedPosts: number;
    updatedPosts: number;
    metricsSynced: number;
    skippedMockOrUnposted: number;
    errors: { postId: string; platform: SocialPlatform; error: string }[];
  }>;
  generateMonthlyReport: (brandId: string, month: string, sendEmail?: boolean) => Promise<{ snapshot: ReportSnapshot; emailError?: string }>;
  saveReportEmailConfig: (brandId: string, input: ReportEmailInput) => Promise<void>;
  testMailConfig: (brandId: string, toEmail?: string) => Promise<{ sentTo: string[] }>;
  listMailData: (brandId: string) => Promise<{ subscribers: MailSubscriber[]; campaigns: MailCampaign[] }>;
  upsertSubscribers: (brandId: string, entries: { email: string; name?: string; tags?: string[] }[]) => Promise<{ added: number }>;
  toggleSubscriberStatus: (brandId: string, subscriberId: string, status: 'subscribed' | 'unsubscribed') => Promise<void>;
  sendNewsletterCampaign: (brandId: string, input: { subject: string; preheader?: string; htmlBody: string; tagFilter?: string }) => Promise<{ campaign: MailCampaign; errors: string[] }>;
  savePaidAnalyticsConfig: (brandId: string, input: PaidAnalyticsSaveInput) => Promise<PaidAnalyticsConfig>;
  loadPaidAnalyticsReports: (brandId: string) => Promise<{ audit: TrackingAuditResult | null; snapshot: PaidPerformanceSnapshot | null }>;
  runTrackingAudit: (brandId: string) => Promise<TrackingAuditResult>;
  syncPaidAnalytics: (brandId: string, periodDays?: 7 | 30 | 90) => Promise<PaidPerformanceSnapshot>;
  saveGoogleWorkspaceConfig: (
    brandId: string,
    input: {
      spreadsheetId?: string;
      driveFolderId?: string;
      accessToken?: string;
      refreshToken?: string;
      clientId?: string;
      clientSecret?: string;
      geminiApiKey?: string;
      autoBackupMediaToDrive?: boolean;
      autoSyncToSheets?: boolean;
      autoGenerateFromBriefs?: boolean;
    },
  ) => Promise<GoogleWorkspaceConfig>;
  provisionGoogleSheet: (brandId: string, shareEmails?: string[]) => Promise<GoogleWorkspaceConfig>;
  testDmPermissions: (brandId: string) => Promise<{ ok: boolean; message: string }>;
  generateDailyPost: (brandId: string) => Promise<{ post?: SocialPost; designRequest?: { id: string; topic: string }; message: string }>;
  disconnectGoogleWorkspace: (brandId: string) => Promise<void>;
  syncBrandToGoogleSheets: (brandId: string) => Promise<{
    syncedTabs: string[];
    reportsRows: number;
    postsRows: number;
    articlesRows: number;
    syncedAt: string;
  }>;
  backupBrandMediaToGoogleDrive: (brandId: string) => Promise<{
    uploadedCount: number;
    skippedCount: number;
    errors: { postId: string; error: string }[];
  }>;
  autoGenerateCampaign: (
    brandId: string,
    input: {
      topicPrompt?: string;
      postCount?: number;
      startAt?: string;
      includeArticle?: boolean;
      mode?: 'cli_bridge' | 'plugin_pack';
      referencePhotosDir?: string;
      onProgress?: (step: string) => void;
    },
  ) => Promise<{ engine: string; postsCount: number; designRequestsCount?: number; articlesCount: number }>;
  draftArticleWithCliVisuals: (
    brandId: string,
    input: {
      title: string;
      kind?: string;
      targetKeyword?: string;
      queueCanvaCover?: boolean;
    },
  ) => Promise<{
    provider: string;
    markdown: string;
    secondaryKeywords: string[];
    uploadedGraphsCount: number;
    motionVisuals: ArticleMotionVisual[];
    visualsError?: string;
  }>;
  illustrateArticleWithPlugin: (
    brandId: string,
    input: {
      articleId?: string;
      title: string;
      targetKeyword?: string;
      markdown: string;
      queueCanvaCover?: boolean;
    },
  ) => Promise<{
    provider: string;
    markdown: string;
    uploadedGraphsCount: number;
    motionVisuals: ArticleMotionVisual[];
    queuedCanvaCover: boolean;
  }>;
  queueArticleCanvaCover: (
    brandId: string,
    input: { title: string; targetKeyword?: string; articleId?: string },
  ) => Promise<{ queued: boolean; requestId: string }>;
  autoRunLocalPosterOnPublish: boolean;
  setAutoRunLocalPosterOnPublish: (enabled: boolean) => void;
  triggerLocalArticlePoster: (input?: {
    slug?: string;
    title?: string;
    canonicalUrl?: string;
    brandId?: string;
    brandName?: string;
    /** Fix 55: 'auto' starts wait for PC hours (11:00-20:00 IST); a press by hand runs at any time. */
    trigger?: 'auto';
  }) => Promise<{ ok: boolean; message: string }>;
  processDesignRequestWithPc: (
    requestId: string,
    onProgress?: (step: string) => void,
    opts?: { resume?: boolean },
  ) => Promise<{ title: string }>;
  dismissDesignRequest: (requestId: string) => Promise<void>;
  upsertUser: (user: Omit<UserProfile, 'uid' | 'createdAt'> & { uid?: string }) => Promise<{ passwordSetupLink?: string }>;
  generateMemberInviteLink: (email: string) => Promise<string>;
  saveWhatsAppConfig: (
    brandId: string,
    input: {
      mode: WhatsAppMode;
      personalFilter?: boolean;
      enquiryMarkers?: string[] | string;
      studentMarkers?: string[] | string;
      labelTitles?: Record<string, string>;
      enquiryKeywords?: string[] | string;
      marketingKeywords?: string[] | string;
      blockedPhones?: string[] | string;
      linkedScannerPhone?: string;
      phoneNumberId?: string;
      wabaId?: string;
      displayPhone?: string;
      accessToken?: string;
      verifyToken?: string;
      appSecret?: string;
      clearAccessToken?: boolean;
      clearAppSecret?: boolean;
      chatbotMode?: WhatsAppChatbotMode;
      factSheet?: string;
      workingHoursStart?: string;
      workingHoursEnd?: string;
      afterHoursMessage?: string;
      dailyCap?: number;
      autoReplyCooldownHours?: number;
      messagesPerChat?: 1 | 5 | 10 | 20;
      maxChatsPerSync?: number;
      includeMedia?: boolean;
      followUpTemplates?: { brochure?: string; followUp2?: string; followUp3?: string; followUp4?: string };
    },
  ) => Promise<{ whatsapp: BrandWhatsAppConfig; verifyToken?: string }>;
  generateWhatsAppScannerReport: (
    brandId: string,
    input: {
      chats: ScannerChatInput[];
      sourceType?: 'whatsapp_mcp' | 'uploaded_chats' | 'cloud_sync';
      linkedPhone?: string;
      syncEnquiries?: boolean;
    },
  ) => Promise<{ report: WhatsAppActionReport; syncedEnquiries: number }>;
  sendWhatsAppReply: (brandId: string, chatId: string, text: string) => Promise<{ waMessageId: string }>;
  approveWhatsAppDraft: (brandId: string, outboxId: string, text?: string) => Promise<{ waMessageId: string }>;
  discardWhatsAppDraft: (brandId: string, outboxId: string) => Promise<void>;
  markWhatsAppDone: (brandId: string, chatId: string, status: 'open' | 'done') => Promise<void>;
  clearWhatsAppData: (brandId: string, chatId?: string) => Promise<void>;
  startWhatsAppCloudScanner: (
    brandId: string,
    opts?: string | { pairingPhone?: string; accountId?: string; label?: string },
  ) => Promise<WhatsAppSessionState>;
  getWhatsAppScannerStatus: (brandId: string, accountId?: string) => Promise<WhatsAppSessionState>;
  logoutWhatsAppScanner: (brandId: string, accountId?: string) => Promise<WhatsAppSessionState>;
  deleteWhatsAppAccount: (brandId: string, accountId: string) => Promise<void>;
  syncWhatsAppScannerReport: (
    brandId: string,
    input?: {
      sinceDays?: number;
      syncEnquiries?: boolean;
      accountId?: string;
      force?: boolean;
      messagesPerChat?: 1 | 5 | 10 | 20;
      maxChatsPerSync?: number;
      includeMedia?: boolean;
    },
  ) => Promise<{ report: WhatsAppActionReport; syncedEnquiries: number; scannerLinked?: boolean }>;
  updateWhatsAppThread: (
    brandId: string,
    chatId: string,
    patch: {
      stage?: string;
      customerType?: string;
      nextFollowUpAt?: string;
      notes?: string;
      status?: 'open' | 'done';
      isSavedEnq?: boolean;
      label?:
        | 'new'
        | 'enquiry'
        | 'inquiry'
        | 'follow_up_1'
        | 'follow_up_2'
        | 'follow_up_3'
        | 'marketing'
        | 'personal'
        | 'other'
        | 'student';
      manualCategory?: boolean;
      followUpStep?: 1 | 2 | 3 | 4;
    },
  ) => Promise<void>;
  getWhatsAppMcpToken: (
    brandId: string,
  ) => Promise<{ hasMcpToken: boolean; mcpToken: string | null; mcpTokenLastFour: string | null }>;
  rotateWhatsAppMcpToken: (brandId: string) => Promise<{ mcpToken: string; mcpTokenLastFour: string }>;
  resetLocalDemo: () => void;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(
    () => (isFirebaseConfigured ? { ...emptyCloudWorkspaceData(), currentUid: '', activeBrandId: '' } : loadState()),
    [],
  );
  const [users, setUsers] = useState<UserProfile[]>(initial.users);
  const [currentUid, setCurrentUid] = useState<string>(initial.currentUid);
  const [brands, setBrands] = useState<BrandProfile[]>(initial.brands);
  const [activeBrandId, setActiveBrandId] = useState<string>(initial.activeBrandId);
  const [connections, setConnections] = useState<Record<string, SocialConnectionSummary[]>>(initial.connections);
  const [posts, setPosts] = useState<SocialPost[]>(initial.posts);
  const postsRef = useRef<SocialPost[]>(posts);
  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);
  const [designRequests, setDesignRequests] = useState<DesignRequest[]>(initial.designRequests ?? []);
  // Owner 2026-12-14: the live list for duplicate checks made in the same moment, before React re-renders.
  const designRequestsRef = useRef<DesignRequest[]>(designRequests);
  useEffect(() => {
    designRequestsRef.current = designRequests;
  }, [designRequests]);
  const [articles, setArticles] = useState<BrandArticle[]>(initial.articles);
  const [trackedLinks, setTrackedLinks] = useState<TrackedLink[]>(initial.trackedLinks);
  const [enquiries, setEnquiries] = useState<Enquiry[]>(initial.enquiries);
  const [festivals, setFestivals] = useState<FestivalEvent[]>(initial.festivals);
  const [reportSnapshots, setReportSnapshots] = useState<ReportSnapshot[]>(initial.reportSnapshots);
  const [activeTab, setActiveTabState] = useState<NavTab>('dashboard');
  const [customerSection, setCustomerSection] = useState<CustomerSection>('enquiries');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('accounts');
  const [showHelpIcons, setShowHelpIconsState] = useState<boolean>(() => readShowHelpIconsPref());
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);

  function setActiveTab(next: NavTab) {
    if (next === 'enquiries' || next === 'whatsapp' || next === 'linkinbio' || next === 'reports') {
      setCustomerSection(next);
      setActiveTabState('customers');
      return;
    }
    if (next === 'accounts') {
      setSettingsSection('accounts');
      setActiveTabState('settings');
      return;
    }
    if (next === 'team') {
      setSettingsSection('team');
      setActiveTabState('settings');
      return;
    }
    setActiveTabState(next);
  }

  function setShowHelpIcons(show: boolean) {
    setShowHelpIconsState(show);
    writeShowHelpIconsPref(show);
  }

  function showToast(next: ToastMessage) {
    setToast(next);
  }

  function dismissToast() {
    setToast(null);
  }

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const settingsParam = params.get('settings');
    const brandParam = params.get('brandId');
    const connectedParam = params.get('connected');
    if (!settingsParam && !connectedParam) return;
    if (brandParam) setActiveBrandId(brandParam);
    if (settingsParam === 'website' || settingsParam === 'whatsapp') {
      setSettingsSection(settingsParam);
      setActiveTabState('settings');
    }
    if (connectedParam) {
      setToast({ message: `Connected ${connectedParam} via OAuth for cross-posting.` });
    }
    window.history.replaceState({}, '', window.location.pathname);
  }, []);
  const [cliBridgeUrl, setCliBridgeUrlState] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('brand-studio:cli-bridge-url');
      if (saved) return saved;
    } catch {
      // ignore storage errors
    }
    return String(import.meta.env.VITE_CLI_BRIDGE_URL || 'http://127.0.0.1:4319').replace(/\/+$/, '');
  });
  const [cliBridgeOnline, setCliBridgeOnline] = useState(false);
  const [cliBridgeProvider, setCliBridgeProvider] = useState<string | null>(null);
  const [cliBridgeAvailableProviders, setCliBridgeAvailableProviders] = useState<string[]>([]);
  const [cliBridgePreferredProvider, setCliBridgePreferredProviderState] = useState<string>(() => {
    try {
      return window.localStorage.getItem('brand-studio:cli-bridge-provider') || 'auto';
    } catch {
      return 'auto';
    }
  });
  const [autoRunLocalPosterOnPublish, setAutoRunLocalPosterOnPublishState] = useState<boolean>(() => {
    try {
      // Off by default (fix 47): the Local Poster posts NerdIT articles only, and only once they are live.
      return window.localStorage.getItem('brand-studio:auto-local-poster') === 'true';
    } catch {
      return false;
    }
  });
  const knownArticleStatusesRef = useRef<Map<string, string> | null>(null);
  const dispatchedLocalPosterRef = useRef<Set<string>>(new Set());
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);
  const [cloudProfile, setCloudProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState<boolean>(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  useEffect(() => {
    if (isFirebaseConfigured) return;
    try {
      const payload: PersistedState = {
        users,
        currentUid,
        brands,
        activeBrandId,
        connections,
        posts,
        designRequests,
        articles,
        trackedLinks,
        enquiries,
        festivals,
        reportSnapshots,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [users, currentUid, brands, activeBrandId, connections, posts, designRequests, articles, trackedLinks, enquiries, festivals, reportSnapshots]);

  // Firebase Auth listener when cloud config is active.
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const clients = getFirebaseClients();
    if (!clients) return;
    const unsub = onAuthStateChanged(clients.auth, (user) => {
      setFbUser(user);
      setAuthLoading(false);
      if (!user) {
        setCloudProfile(null);
        setProfileLoaded(false);
        setCurrentUid('');
      }
    });
    return () => unsub();
  }, []);

  // Own users/{uid} listener when signed into Firebase Auth with verified email.
  useEffect(() => {
    if (!isFirebaseConfigured || !fbUser || !fbUser.emailVerified) return;
    setProfileLoaded(false);
    const unsub = subscribeToOwnUserProfile(
      fbUser,
      (profile) => {
        setCloudProfile(profile);
        setProfileLoaded(true);
        if (profile) setCurrentUid(profile.uid);
      },
      (err) => setCloudError(err),
    );
    return () => unsub();
  }, [fbUser]);

  // Activity log (2026-12-17): one sign-in record per real sign-in (the server ignores page reloads).
  useEffect(() => {
    if (!isFirebaseConfigured || !fbUser?.emailVerified || !profileLoaded) return;
    void recordSignIn();
  }, [fbUser, profileLoaded]);

  // Live brands + users metadata listener once user profile is active.
  useEffect(() => {
    if (!isFirebaseConfigured || !fbUser?.emailVerified || !cloudProfile || cloudProfile.status !== 'active') return;
    return subscribeToWorkspaceMeta(
      cloudProfile,
      {
        onBrands: setBrands,
        onUsers: setUsers,
      },
      (err) => setCloudError(err),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudProfile?.uid, cloudProfile?.status, cloudProfile?.globalRole, JSON.stringify(cloudProfile?.brandRoles ?? {})]);

  // Subscribe to per-brand masked connection summaries whenever visible brand IDs change.
  const brandIdsKey = brands.map((b) => b.id).sort().join(',');
  useEffect(() => {
    if (!isFirebaseConfigured || !cloudProfile || cloudProfile.status !== 'active') return;
    const ids = brandIdsKey ? brandIdsKey.split(',') : [];
    return subscribeToBrandConnections(ids, setConnections, (err) => setCloudError(err));
  }, [brandIdsKey, cloudProfile]);

  async function checkCliBridge(urlOverride?: string): Promise<boolean> {
    const target = (urlOverride ?? cliBridgeUrl).trim().replace(/\/+$/, '');
    if (!target) {
      setCliBridgeOnline(false);
      setCliBridgeProvider(null);
      return false;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1800);
    try {
      const res = await fetch(`${target}/health`, { signal: ctrl.signal });
      if (!res.ok) {
        setCliBridgeOnline(false);
        setCliBridgeProvider(null);
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        provider?: string;
        availableProviders?: string[];
      };
      const ok = Boolean(data.ok ?? true);
      setCliBridgeOnline(ok);
      setCliBridgeProvider(ok && data.provider ? String(data.provider) : null);
      setCliBridgeAvailableProviders(
        ok && Array.isArray(data.availableProviders) ? data.availableProviders.map((x) => String(x)) : [],
      );
      return ok;
    } catch {
      setCliBridgeOnline(false);
      setCliBridgeProvider(null);
      setCliBridgeAvailableProviders([]);
      return false;
    } finally {
      window.clearTimeout(timer);
    }
  }

  function setCliBridgePreferredProvider(provider: string) {
    const clean = provider.trim() || 'auto';
    setCliBridgePreferredProviderState(clean);
    try {
      window.localStorage.setItem('brand-studio:cli-bridge-provider', clean);
    } catch {
      // ignore storage errors
    }
  }

  function setAutoRunLocalPosterOnPublish(enabled: boolean) {
    setAutoRunLocalPosterOnPublishState(enabled);
    try {
      window.localStorage.setItem('brand-studio:auto-local-poster', enabled ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
  }

  async function triggerLocalArticlePoster(input?: {
    slug?: string;
    title?: string;
    canonicalUrl?: string;
    brandId?: string;
    brandName?: string;
    trigger?: 'auto';
  }): Promise<{ ok: boolean; message: string }> {
    if (!cliBridgeOnline || !cliBridgeUrl) {
      throw new Error('Local CLI Bridge is offline. Start npm run cli-bridge on your PC first.');
    }
    const res = await fetch(`${cliBridgeUrl.replace(/\/$/, '')}/crosspost-article`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'local_poster',
        target: 'all',
        ...(input?.slug ? { slug: input.slug } : {}),
        ...(input?.title ? { title: input.title } : {}),
        ...(input?.canonicalUrl ? { canonicalUrl: input.canonicalUrl } : {}),
        ...(input?.brandId ? { brandId: input.brandId } : {}),
        ...(input?.brandName ? { brandName: input.brandName } : {}),
        ...(input?.trigger ? { trigger: input.trigger } : {}),
        // The bridge refuses brands whose website is not NERDIT (fix 47).
        websiteCmsType: brands.find((b) => b.id === input?.brandId)?.websiteCms.type ?? '',
      }),
    });
    const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Local article poster failed.');
    }
    return {
      ok: true,
      message: data.message || 'Local article poster started for WordPress, Blogger, Tumblr, Medium & Pinterest.',
    };
  }

  // Auto-trigger Local Poster when a NerdIT article passes its live check (waiting_live -> published_site).
  useEffect(() => {
    if (articles.length === 0) return;
    if (knownArticleStatusesRef.current === null) {
      knownArticleStatusesRef.current = new Map(articles.map((a) => [a.id, a.status]));
      return;
    }
    const prevMap = knownArticleStatusesRef.current;
    const newlyPublished = articles.filter((a) => {
      const prevStatus = prevMap.get(a.id);
      const isNowPublished = a.status === 'published_site' || a.status === 'syndicated';
      const wasPublished = prevStatus === 'published_site' || prevStatus === 'syndicated';
      return Boolean(prevStatus && !wasPublished && isNowPublished);
    });
    knownArticleStatusesRef.current = new Map(articles.map((a) => [a.id, a.status]));
    if (!newlyPublished.length || !cliBridgeOnline || !cliBridgeUrl || !autoRunLocalPosterOnPublish) return;
    for (const art of newlyPublished) {
      if (dispatchedLocalPosterRef.current.has(art.id)) continue;
      const b = brands.find((item) => item.id === art.brandId);
      if (b?.websiteCms.type !== 'nerdit_firestore') continue;
      dispatchedLocalPosterRef.current.add(art.id);
      void triggerLocalArticlePoster({
        slug: art.slug,
        title: art.title,
        canonicalUrl: art.canonicalUrl,
        brandId: art.brandId,
        brandName: b?.name,
        trigger: 'auto',
      })
        .then(() => {
          showToast({ message: `Auto-started Local Poster for newly published "${art.title}".` });
        })
        .catch((err) => {
          // Non-fatal: manual "Run Local Poster" button remains available.
          if (err instanceof Error && /PC hours/.test(err.message)) {
            showToast({ message: `"${art.title}" waits for the Local Poster's 11:00 IST run (PC hours).` });
          }
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articles, cliBridgeOnline, cliBridgeUrl, autoRunLocalPosterOnPublish]);

  function setCliBridgeUrl(url: string) {
    const clean = url.trim().replace(/\/+$/, '');
    setCliBridgeUrlState(clean);
    try {
      if (clean) window.localStorage.setItem('brand-studio:cli-bridge-url', clean);
      else window.localStorage.removeItem('brand-studio:cli-bridge-url');
    } catch {
      // ignore storage errors
    }
    void checkCliBridge(clean);
  }

  useEffect(() => {
    if (import.meta.env.MODE === 'test') {
      setCliBridgeOnline(false);
      return;
    }
    void checkCliBridge(cliBridgeUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliBridgeUrl]);

  const authStatus: AuthStatus = !isFirebaseConfigured
    ? 'local'
    : authLoading
      ? 'loading'
      : !fbUser
        ? 'unauthenticated'
        : !fbUser.emailVerified
          ? 'unverified'
          : !profileLoaded
            ? 'loading'
            : !cloudProfile
              ? 'unprovisioned'
              : cloudProfile.status !== 'active'
                ? 'disabled'
                : 'authenticated';

  const currentUser = useMemo<UserProfile>(() => {
    if (isFirebaseConfigured) {
      return (
        cloudProfile ?? {
          uid: fbUser?.uid ?? '',
          email: fbUser?.email ?? '',
          displayName: fbUser?.displayName ?? 'Guest',
          globalRole: null,
          brandRoles: {},
          status: 'disabled',
          createdAt: '',
        }
      );
    }
    return users.find((u) => u.uid === currentUid) ?? users[0];
  }, [cloudProfile, fbUser, users, currentUid]);

  function runCloud(task: () => Promise<void>) {
    if (!isFirebaseConfigured) return;
    setCloudError(null);
    task().catch((err) => setCloudError(err instanceof Error ? err.message : 'Cloud write failed.'));
  }

  async function uploadMedia(brandId: string, file: File): Promise<string> {
    if (!isFirebaseConfigured) {
      return `local-asset://${encodeURIComponent(file.name)}`;
    }
    return uploadBrandMediaToStorage(brandId, file);
  }

  async function signOutCloud(): Promise<void> {
    const clients = getFirebaseClients();
    if (!clients) return;
    // Activity log: recorded while the sign-in still works; never holds up signing out.
    await Promise.race([recordSignOut(), new Promise((r) => setTimeout(r, 1500))]);
    await signOut(clients.auth);
  }

  async function bootstrapFirstAdmin(): Promise<void> {
    const user = await cloudBootstrapFirstAdmin();
    setCloudProfile(user);
    setCurrentUid(user.uid);
  }

  async function seedStarterWorkspace(): Promise<void> {
    await cloudSeedStarterWorkspace();
  }

  const visibleBrands = useMemo(() => filterByUserBrands(brands, currentUser), [brands, currentUser]);

  const resolvedBrandId = useMemo(() => {
    if (activeBrandId === 'all') return visibleBrands.length > 0 ? 'all' : '';
    if (visibleBrands.some((b) => b.id === activeBrandId)) return activeBrandId;
    return visibleBrands[0]?.id ?? '';
  }, [activeBrandId, visibleBrands]);

  // Live workspace collections bounded to the active brand and last 60 days (free-tier read guard).
  useEffect(() => {
    if (!isFirebaseConfigured || !fbUser?.emailVerified || !cloudProfile || cloudProfile.status !== 'active') return;
    if (!resolvedBrandId) return;
    return subscribeToWorkspaceCollections(
      cloudProfile,
      {
        onPosts: setPosts,
        onDesignRequests: setDesignRequests,
        onArticles: setArticles,
        onTrackedLinks: setTrackedLinks,
        onEnquiries: setEnquiries,
        onFestivals: setFestivals,
        onReportSnapshots: setReportSnapshots,
      },
      (err) => setCloudError(err),
      { activeBrandId: resolvedBrandId },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbUser?.emailVerified, cloudProfile?.uid, cloudProfile?.status, cloudProfile?.globalRole, JSON.stringify(cloudProfile?.brandRoles ?? {}), resolvedBrandId]);

  const activeBrand = useMemo(
    () => (!resolvedBrandId || resolvedBrandId === 'all' ? undefined : visibleBrands.find((b) => b.id === resolvedBrandId)),
    [resolvedBrandId, visibleBrands],
  );

  const activeBrandRole = useMemo(
    () => (activeBrand ? getRoleForBrand(currentUser, activeBrand.id) : currentUser.globalRole ?? null),
    [activeBrand, currentUser],
  );

  const visiblePosts = useMemo(() => filterByUserBrands(posts, currentUser), [posts, currentUser]);
  const visibleArticles = useMemo(() => filterByUserBrands(articles, currentUser), [articles, currentUser]);
  const visibleLinks = useMemo(() => filterByUserBrands(trackedLinks, currentUser), [trackedLinks, currentUser]);
  const visibleEnquiries = useMemo(() => filterByUserBrands(enquiries, currentUser), [enquiries, currentUser]);
  const visibleFestivals = useMemo(() => filterByUserBrands(festivals, currentUser), [festivals, currentUser]);
  const visibleReportSnapshots = useMemo(() => filterByUserBrands(reportSnapshots, currentUser), [reportSnapshots, currentUser]);

  function can(action: BrandAction, brandId?: string): boolean {
    return canPerformAction(currentUser, action, brandId);
  }

  function switchDemoUser(uid: string) {
    setCurrentUid(uid);
    const nextUser = users.find((u) => u.uid === uid);
    if (nextUser && activeBrandId !== 'all' && !canAccessBrand(nextUser, activeBrandId)) {
      const firstAllowed = filterByUserBrands(brands, nextUser)[0];
      setActiveBrandId(firstAllowed?.id ?? '');
    }
    setActiveTab('dashboard');
  }

  function addBrand(input: NewBrandInput): BrandProfile {
    const slug = toSlug(input.name) || `brand-${Date.now()}`;
    const id = brands.some((b) => b.id === slug) ? `${slug}-${Date.now().toString().slice(-4)}` : slug;
    const now = new Date().toISOString();
    const created: BrandProfile = {
      id,
      name: input.name.trim(),
      slug: id,
      industryLabel: input.industryLabel.trim() || 'Custom Brand',
      website: input.website.trim(),
      handle: input.handle.trim(),
      cta: input.cta.trim() || (input.handle.trim() ? `DM ${input.handle.trim()}` : 'Contact us'),
      leadKeywords: ['price', 'enquiry', 'details'],
      monthlyPackage: { postsTarget: 12, reelsTarget: 8, articlesTarget: 2 },
      linkInBio: {
        published: false,
        headline: input.name.trim(),
        bio: input.industryLabel.trim() || 'Official links & catalogue',
        whatsappCtaLabel: 'Message on WhatsApp',
        items: [],
      },
      creative: {
        designTool: input.designTool,
        colorMode: 'fixed_palette',
        primaryColor: input.primaryColor,
        accentColor: input.accentColor,
        backgroundColor: '#F8FAFC',
        headingFont: 'Segoe UI Variable Display',
        bodyFont: 'Segoe UI',
        designStyle: 'Custom brand style',
        allowAiProductImages: input.allowAiProductImages,
        bannedPhrases: [],
        interestSkill: input.interestSkill,
        platformSkills: ['instagram-growth-craft', 'facebook-community-craft', 'linkedin-authority-craft'],
        rulebook: {
          version: 1,
          updatedAt: now,
          updatedBy: currentUser.uid,
          posts: { aspectRatio: '4:5', requireLogo: true, requireFooter: false, maxHashtags: 12, autoChecks: [], manualChecklist: [{ id: 'custom-post-1', text: 'Follow brand colors and typography.', severity: 'hard' }] },
          reels: { aspectRatio: '9:16', maxSeconds: 45, audioMode: 'manual_instagram_music', hookWindowSeconds: 3, autoChecks: [], manualChecklist: [{ id: 'custom-reel-1', text: 'Route IG-music Reels to Poster queue.', severity: 'hard' }] },
          stories: { aspectRatio: '9:16', safeZoneNote: 'Keep text centered inside safe margins.', ctaLabel: input.cta.trim() || 'Learn More', autoChecks: [], manualChecklist: [] },
          articles: { minWords: 500, maxWords: 1500, requireSources: false, requireCanonical: input.cmsType !== 'none', autoChecks: [], manualChecklist: [] },
          platforms: {
            instagram: { enabled: true, exactTimes: ['19:00'], autoChecks: [], manualChecklist: [] },
            facebook: { enabled: true, exactTimes: ['19:00'], autoChecks: [], manualChecklist: [] },
            linkedin: { enabled: true, exactTimes: ['19:00'], autoChecks: [], manualChecklist: [] },
            pinterest: { enabled: true, exactTimes: ['19:00'], autoChecks: [], manualChecklist: [] },
            youtube: { enabled: true, exactTimes: ['19:00'], autoChecks: [], manualChecklist: [] },
            google_business: { enabled: true, exactTimes: ['19:00'], autoChecks: [], manualChecklist: [] },
            threads: { enabled: true, exactTimes: ['19:00'], autoChecks: [], manualChecklist: [] },
            bluesky: { enabled: true, exactTimes: ['19:00'], autoChecks: [], manualChecklist: [] },
          },
          schedule: { timezone: 'Asia/Kolkata', exactTimes: ['19:00'], maxPostsPerDay: 2, festivalExtraSlots: 1, closedDays: [], minGapHours: 6 },
        },
      },
      websiteCms: { type: input.cmsType, autoCanonical: input.cmsType !== 'none' },
      articleTargets: input.cmsType === 'none' ? ['linkedin', 'medium'] : ['medium', 'linkedin', 'pinterest'],
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    setBrands((prev) => [...prev, created]);
    setConnections((prev) => ({
      ...prev,
      [id]: [
        { platform: 'instagram', connected: false },
        { platform: 'facebook', connected: false },
        { platform: 'linkedin', connected: false },
        { platform: 'pinterest', connected: false },
        { platform: 'youtube', connected: false },
        { platform: 'google_business', connected: false },
        { platform: 'threads', connected: false },
        { platform: 'bluesky', connected: false },
      ],
    }));
    setActiveBrandId(id);
    runCloud(() => cloudCreateBrand(created));
    return created;
  }

  async function saveBrandPatch(brandId: string, patch: Partial<BrandProfile>): Promise<void> {
    const before = brands.find((b) => b.id === brandId);
    setBrands((prev) =>
      prev.map((b) => (b.id === brandId ? { ...b, ...patch, updatedAt: new Date().toISOString() } : b)),
    );
    if (!isFirebaseConfigured) return;
    try {
      await cloudUpdateBrand(brandId, patch);
    } catch (err) {
      if (before) setBrands((prev) => prev.map((b) => (b.id === brandId ? before : b)));
      throw err instanceof Error ? err : new Error('Could not save.');
    }
  }

  function updateBrand(brandId: string, patch: Partial<BrandProfile>) {
    setBrands((prev) =>
      prev.map((b) => (b.id === brandId ? { ...b, ...patch, updatedAt: new Date().toISOString() } : b)),
    );
    runCloud(() => cloudUpdateBrand(brandId, patch));
  }

  function connectSocial(
    brandId: string,
    platform: SocialPlatform,
    accountLabel: string,
    accountId: string,
    token: string,
    extra?: {
      boardId?: string;
      mode?: 'trial' | 'standard' | 'test' | 'live';
      refreshToken?: string;
      clientId?: string;
      clientSecret?: string;
    },
  ) {
    const isGooglePlatform = platform === 'youtube' || platform === 'google_business';
    const expiresAt =
      platform === 'facebook'
        ? undefined
        : isGooglePlatform
          ? new Date(Date.now() + 55 * 60_000).toISOString()
          : new Date(Date.now() + 60 * 86_400_000).toISOString();
    const resolvedMode =
      extra?.mode ?? (platform === 'pinterest' ? 'standard' : isGooglePlatform ? 'live' : undefined);
    setConnections((prev) => {
      const list = prev[brandId] ?? [];
      const next: SocialConnectionSummary = {
        platform,
        connected: true,
        accountLabel: accountLabel || accountId,
        accountId,
        lastFour: token.slice(-4),
        ...(expiresAt ? { expiresAt, daysLeft: isGooglePlatform ? 1 : 60 } : { daysLeft: null }),
        ...(resolvedMode ? { mode: resolvedMode } : {}),
        ...(extra?.boardId ? { boardId: extra.boardId } : {}),
        updatedAt: new Date().toISOString(),
      };
      const exists = list.some((c) => c.platform === platform);
      return {
        ...prev,
        [brandId]: exists ? list.map((c) => (c.platform === platform ? next : c)) : [...list, next],
      };
    });
    runCloud(() =>
      cloudConnectSocial(brandId, platform, {
        accessToken: token,
        accountId,
        accountLabel,
        ...(expiresAt ? { expiresAt } : {}),
        ...(resolvedMode ? { mode: resolvedMode } : {}),
        ...(extra?.boardId ? { boardId: extra.boardId } : {}),
        ...(extra?.refreshToken ? { refreshToken: extra.refreshToken } : {}),
        ...(extra?.clientId ? { clientId: extra.clientId } : {}),
        ...(extra?.clientSecret ? { clientSecret: extra.clientSecret } : {}),
      }),
    );
  }

  function disconnectSocial(brandId: string, platform: SocialPlatform) {
    setConnections((prev) => ({
      ...prev,
      [brandId]: (prev[brandId] ?? []).map((c) => (c.platform === platform ? { platform, connected: false } : c)),
    }));
    runCloud(() => cloudDisconnectSocial(brandId, platform));
  }

  function createPost(draft: Omit<SocialPost, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'results'>): SocialPost {
    const cleanTitleSlug = toSlug(draft.title);
    const nowMs = Date.now();
    const duplicate = postsRef.current.find((p) => {
      if (p.brandId !== draft.brandId || p.status === 'skipped') return false;
      if (draft.packId && p.packId === draft.packId && toSlug(p.title) === cleanTitleSlug) return true;
      const ageMs = nowMs - (Date.parse(p.createdAt) || 0);
      return cleanTitleSlug.length > 0 && toSlug(p.title) === cleanTitleSlug && ageMs >= 0 && ageMs < 10 * 60_000;
    });
    if (duplicate) return duplicate;

    const now = new Date().toISOString();
    const post: SocialPost = {
      ...draft,
      status: 'pending',
      id: `post-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      results: {},
      // Owner 2026-12-14: the card shows which tool made it; a pack post without one is the plugin pack's.
      generatedBy: draft.generatedBy ?? (draft.packId ? 'plugin_pack' : 'manual'),
      createdBy: currentUser.uid,
      createdAt: now,
      updatedAt: now,
    };
    postsRef.current = [post, ...postsRef.current];
    setPosts((prev) => [post, ...prev]);
    runCloud(() => cloudCreatePost(post));
    return post;
  }

  async function approvePost(postId: string, scheduledAt?: string, forceManualQueue?: boolean): Promise<void> {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    // Owner 2026-12-14: no picture or video, no approval.
    const noMedia = missingMediaError(target);
    if (noMedia) throw new Error(noMedia);
    const brand = brands.find((b) => b.id === target.brandId);
    const manual = forceManualQueue ?? (brand ? shouldRouteToManualQueue(target, brand) : Boolean(target.requiresManualPost));
    const resolvedManualMusicCue =
      target.manualMusicCue?.trim() ||
      (manual && target.format === 'reel'
        ? 'Trending Instagram Reels audio (attach before publishing)'
        : undefined);
    const now = new Date().toISOString();
    const patch: Partial<SocialPost> = {
      status: manual ? 'manual_queue' : 'scheduled',
      requiresManualPost: manual,
      ...(resolvedManualMusicCue && resolvedManualMusicCue !== target.manualMusicCue
        ? { manualMusicCue: resolvedManualMusicCue }
        : {}),
      scheduledAt: toIstIsoString(scheduledAt ?? target.scheduledAt) ?? now,
      scheduledPlatforms: target.platforms,
      approvedBy: currentUser.uid,
      updatedAt: now,
    };
    if (isFirebaseConfigured) {
      const res = await cloudApprovePost(target.brandId, postId, patch, scheduledAt, target.platforms, forceManualQueue);
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...(res.patch ?? patch) } : p)));
      return;
    }
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)));
  }

  async function publishPostNow(postId: string): Promise<void> {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const brand = brands.find((b) => b.id === target.brandId);
    if (brand?.publishingPaused) {
      throw new Error(`Auto-publishing is paused for ${brand.name}. Unpause it in Social Accounts first.`);
    }
    if (isFirebaseConfigured) {
      await cloudPublishPostNow(target.brandId, postId);
      return;
    }
    const now = new Date().toISOString();
    const conns = connections[target.brandId] ?? [];
    const results: SocialPost['results'] = { ...target.results };
    for (const platform of target.platforms) {
      const c = conns.find((x) => x.platform === platform);
      results[platform] = c?.connected
        ? { status: 'posted', postId: `preview-${platform}-${Date.now()}`, at: now }
        : { status: 'failed', error: `${platform} is not connected for ${brand?.name ?? target.brandId}.`, at: now };
    }
    const allOk = target.platforms.every((p) => results[p]?.status === 'posted');
    const anyOk = target.platforms.some((p) => results[p]?.status === 'posted');
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId ? { ...p, status: allOk ? 'posted' : anyOk ? 'partial' : 'failed', results, updatedAt: now } : p,
      ),
    );
  }

  async function resolveStartedPlatform(
    postId: string,
    platform: SocialPlatform,
    resolution: 'not_posted' | 'mark_posted',
    livePostId?: string,
  ): Promise<void> {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    if (isFirebaseConfigured) {
      const res = await cloudResolveStartedPlatform(target.brandId, postId, platform, resolution, livePostId);
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...res.patch } : p)));
      return;
    }
    const now = new Date().toISOString();
    const nextResults: SocialPost['results'] = { ...target.results };
    if (resolution === 'not_posted') {
      nextResults[platform] = {
        status: 'failed',
        error: 'Verified not posted by manager — ready to retry.',
        at: now,
      };
    } else {
      nextResults[platform] = {
        status: 'posted',
        postId: livePostId?.trim() || 'verified-manual',
        at: now,
      };
    }
    const targets = target.scheduledPlatforms?.length ? target.scheduledPlatforms : target.platforms;
    const postedCount = targets.filter((p) => nextResults[p]?.status === 'posted').length;
    const nextStatus: SocialPost['status'] =
      postedCount === targets.length ? 'posted' : postedCount > 0 ? 'partial' : 'failed';
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, status: nextStatus, results: nextResults, postingStartedAt: '', errorAlert: '', updatedAt: now }
          : p,
      ),
    );
  }

  function markManualPosted(postId: string, liveUrl?: string, note?: string) {
    const now = new Date().toISOString();
    const target = posts.find((p) => p.id === postId);
    const patch: Partial<SocialPost> = {
      status: 'posted',
      postedBy: currentUser.uid,
      manualLiveUrl: liveUrl?.trim() || undefined,
      posterNote: note?.trim() || undefined,
      updatedAt: now,
    };
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)));
    if (target) {
      runCloud(() => cloudMarkManualPosted(target.brandId, postId, patch, liveUrl?.trim() || '', note?.trim()));
    }
  }

  function toggleFbGroupShare(postId: string, groupId: string, groupName: string, shared: boolean) {
    const now = new Date().toISOString();
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    const prevShares = Array.isArray(target.fbGroupShares) ? target.fbGroupShares : [];
    const filtered = prevShares.filter((s) => s.groupId !== groupId);
    const nextShares = shared
      ? [...filtered, { groupId, groupName: groupName.trim(), sharedAt: now, sharedBy: currentUser.uid }]
      : filtered;
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, fbGroupShares: nextShares, updatedAt: now } : p)));
    runCloud(() => cloudToggleFbGroupShare(target.brandId, postId, groupId, groupName, shared, nextShares));
  }

  function startEditingPost(postId: string) {
    const target = posts.find((p) => p.id === postId);
    if (!target) return;
    setActiveBrandId(target.brandId);
    setEditingPostId(postId);
    setActiveTab('composer');
  }

  function clearEditingPost() {
    setEditingPostId(null);
  }

  function updatePost(postId: string, patch: Partial<SocialPost>): SocialPost | undefined {
    const target = posts.find((p) => p.id === postId);
    if (!target) return undefined;
    const nextPatch: Partial<SocialPost> = {
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    const updated: SocialPost = { ...target, ...nextPatch };
    setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)));
    runCloud(() => cloudUpdatePost(postId, nextPatch));
    return updated;
  }

  function skipPost(postId: string) {
    const patch = { status: 'skipped' as const, updatedAt: new Date().toISOString() };
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)));
    runCloud(() => cloudUpdatePost(postId, patch));
  }

  function restorePost(postId: string) {
    const patch = { status: 'pending' as const, updatedAt: new Date().toISOString() };
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...patch } : p)));
    runCloud(() => cloudUpdatePost(postId, patch));
  }

  function deletePost(postId: string) {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    runCloud(() => cloudDeletePost(postId));
  }

  function recycleWinnerPost(postId: string) {
    const orig = posts.find((p) => p.id === postId);
    if (!orig) return;
    const brand = brands.find((b) => b.id === orig.brandId);
    const origLink = orig.trackedLinkCode
      ? trackedLinks.find((l) => l.code === orig.trackedLinkCode)
      : undefined;
    const { post: recycled, newLink } = buildRecycledPostDraft(orig, currentUser.uid, brand, origLink);
    setPosts((prev) => [recycled, ...prev]);
    runCloud(() => cloudCreatePost(recycled));
    if (newLink) {
      setTrackedLinks((prev) => [newLink, ...prev]);
      runCloud(() => cloudCreateTrackedLink(newLink));
    }
    setActiveTab('calendar');
  }

  function createArticle(draft: Omit<BrandArticle, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'syndicationLinks'>) {
    const now = new Date().toISOString();
    const article: BrandArticle = {
      ...draft,
      id: `art-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      status: 'proposed',
      syndicationLinks: {},
      generatedBy: draft.generatedBy ?? 'manual',
      createdBy: currentUser.uid,
      createdAt: now,
      updatedAt: now,
    };
    setArticles((prev) => [article, ...prev]);
    runCloud(() => cloudSaveArticle(article));
    // Fix 53: every new article without a cover gets one cover-only Canva PC job, never a second one.
    // Owner 2026-12-14: read the live list (a job queued while drafting is not in this render's state yet) and link
    // that job to the article instead of making a second one.
    const plan = coverJobForNewArticle(article, designRequestsRef.current);
    if (plan.action === 'link') {
      const linked = (r: DesignRequest) => (r.id === plan.requestId ? { ...r, articleId: article.id } : r);
      designRequestsRef.current = designRequestsRef.current.map(linked);
      setDesignRequests((prev) => prev.map(linked));
      runCloud(() => cloudLinkCoverRequest(plan.requestId, article.id));
    } else if (plan.action === 'queue') {
      void queueArticleCanvaCover(article.brandId, {
        title: article.title,
        targetKeyword: article.targetKeyword,
        articleId: article.id,
      }).catch((err) => console.warn('Could not queue the article cover:', err));
    }
  }

  function updateArticle(articleId: string, patch: Partial<BrandArticle>) {
    const nextPatch = { ...patch, updatedAt: new Date().toISOString() };
    setArticles((prev) => prev.map((a) => (a.id === articleId ? { ...a, ...nextPatch } : a)));
    runCloud(() => cloudUpdateArticle(articleId, nextPatch));
  }

  async function approveArticle(articleId: string, scheduledPublishAt?: string): Promise<{ message?: string }> {
    const target = articles.find((a) => a.id === articleId);
    if (!target) return {};
    // Fix 53: no article is approved without its cover and at least 2 pictures.
    if (!articlePicturesReady(target)) throw new Error(ARTICLE_PICTURES_REFUSAL);
    const nowIso = new Date().toISOString();
    if (isFirebaseConfigured) {
      const res = await cloudApproveArticle(target.brandId, articleId, scheduledPublishAt);
      const patch: Partial<BrandArticle> = {
        status: 'approved',
        approvedBy: currentUser.uid,
        ...(res.scheduledPublishAt ? { scheduledPublishAt: res.scheduledPublishAt } : scheduledPublishAt ? { scheduledPublishAt } : {}),
        ...(res.canonicalUrl ? { canonicalUrl: res.canonicalUrl } : {}),
        updatedAt: nowIso,
      };
      setArticles((prev) => prev.map((a) => (a.id === articleId ? { ...a, ...patch } : a)));
      return { message: res.message };
    }
    const patch = {
      status: 'approved' as const,
      approvedBy: currentUser.uid,
      ...(scheduledPublishAt ? { scheduledPublishAt } : {}),
      updatedAt: nowIso,
    };
    setArticles((prev) => prev.map((a) => (a.id === articleId ? { ...a, ...patch } : a)));
    return { message: `Approved "${target.title}".` };
  }

  function deleteArticle(articleId: string) {
    const victim = articles.find((a) => a.id === articleId);
    // Owner 2026-12-14: its open cover jobs go with it, so none is left waiting for the PC.
    const coverJobs = victim ? coverJobsForDeletedArticle(victim, designRequests) : [];
    const coverIds = new Set(coverJobs.map((r) => r.id));
    setArticles((prev) => prev.filter((a) => a.id !== articleId));
    if (coverIds.size) setDesignRequests((prev) => prev.filter((d) => !coverIds.has(d.id)));
    runCloud(async () => {
      await cloudDeleteArticle(articleId);
      for (const id of coverIds) await cloudDeleteDesignRequest(id);
    });
  }

  async function syncArticleStats(brandId: string, articleId?: string): Promise<{ updatedArticles: number }> {
    if (isFirebaseConfigured) {
      return cloudSyncArticleStats(brandId, articleId);
    }
    const nowIso = new Date().toISOString();
    setArticles((prev) =>
      prev.map((a) => {
        if (a.brandId !== brandId || (articleId && a.id !== articleId)) return a;
        const nextMeta: NonNullable<BrandArticle['syndicationMeta']> = { ...(a.syndicationMeta ?? {}) };
        for (const [t, url] of Object.entries(a.syndicationLinks ?? {})) {
          const target = t as ArticleSyndicationTarget;
          if (!url) continue;
          const prevStats = nextMeta[target]?.stats;
          nextMeta[target] = {
            ...nextMeta[target],
            url,
            status: 'posted',
            stats: {
              views: prevStats?.views ?? 120,
              likes: prevStats?.likes ?? 14,
              comments: prevStats?.comments ?? 2,
              clicks: prevStats?.clicks ?? 9,
              fetchedAt: nowIso,
            },
          };
        }
        return { ...a, syndicationMeta: nextMeta, updatedAt: nowIso };
      }),
    );
    return { updatedArticles: 1 };
  }

  async function emailArticleCrossPostReport(brandId: string, articleId: string): Promise<{ ok: boolean; message?: string }> {
    if (isFirebaseConfigured) {
      return cloudEmailArticleReport(brandId, articleId);
    }
    const art = articles.find((a) => a.id === articleId);
    return { ok: true, message: `Prepared local per-site cross-post report for "${art?.title || articleId}".` };
  }

  async function publishArticleToSite(articleId: string): Promise<{ canonicalUrl?: string; message?: string }> {
    const target = articles.find((a) => a.id === articleId);
    if (!target) return {};
    // Fix 53: the server refuses too; refuse here first so demo mode behaves the same.
    if (!articlePicturesReady(target)) throw new Error(ARTICLE_PICTURES_REFUSAL);
    const brand = brands.find((b) => b.id === target.brandId);
    if (isFirebaseConfigured) {
      const res = await cloudPublishArticleToSite(target.brandId, articleId);
      // Fix 43: the server says where the article is (usually waiting_live). The Local Poster starts from the
      // status effect above once the article is live, never at publish time.
      setArticles((prev) =>
        prev.map((a) =>
          a.id === articleId
            ? {
                ...a,
                status: res.status ?? 'waiting_live',
                canonicalUrl: res.canonicalUrl,
                ...(res.syndicationLinks ? { syndicationLinks: res.syndicationLinks } : {}),
                ...(res.syndicationMeta ? { syndicationMeta: res.syndicationMeta } : {}),
                updatedAt: new Date().toISOString(),
              }
            : a,
        ),
      );
      return res;
    }
    const baseUrl = brand?.website ? brand.website.replace(/\/$/, '') : '';
    const canonical =
      brand?.websiteCms.type === 'shopify_blog' && baseUrl
        ? `${baseUrl}/blogs/news/${target.slug}`
        : baseUrl
          ? `${baseUrl}/blog/${target.slug}`
          : target.canonicalUrl;
    const autoLinks: Partial<Record<ArticleSyndicationTarget, string>> = { ...(target.syndicationLinks ?? {}) };
    if (brand?.autoCrossPostOnPublish && brand.syndicationTargets) {
      for (const [key, summary] of Object.entries(brand.syndicationTargets)) {
        const synTarget = key as ArticleSyndicationTarget;
        if (summary?.configured && summary.autoPostOnPublish && !autoLinks[synTarget]) {
          const kit = buildArticleSyndicationKit({ ...target, canonicalUrl: canonical }, brand, synTarget);
          autoLinks[synTarget] =
            synTarget === 'hashnode'
              ? `https://${brand.slug}.hashnode.dev/${target.slug}`
              : synTarget === 'devto'
                ? `https://dev.to/${brand.slug}/${target.slug}`
                : synTarget === 'wordpress'
                  ? `https://${brand.slug}.wordpress.com/${target.slug}/`
                  : synTarget === 'blogger'
                    ? `https://${brand.slug}.blogspot.com/${target.slug}.html`
                    : synTarget === 'tumblr'
                      ? `https://www.tumblr.com/${brand.slug}/${target.slug}`
                      : kit.trackedUrl;
        }
      }
    }
    const patch = {
      status: Object.keys(autoLinks).length > Object.keys(target.syndicationLinks ?? {}).length
        ? ('syndicated' as const)
        : ('published_site' as const),
      canonicalUrl: canonical,
      syndicationLinks: autoLinks,
      approvedBy: currentUser.uid,
      updatedAt: new Date().toISOString(),
    };
    setArticles((prev) => prev.map((a) => (a.id === articleId ? { ...a, ...patch } : a)));
    return {
      canonicalUrl: canonical,
      message:
        brand?.websiteCms.type === 'nerdit_firestore'
          ? 'Sent to NERDIT as a draft via X-Nerdit-Writer-Key (local demo).'
          : `Published locally (${brand?.websiteCms.type || 'cms'}).`,
    };
  }

  async function saveSyndicationConfig(
    brandId: string,
    input: {
      target?: ArticleSyndicationTarget;
      enabled?: boolean;
      account?: 'shared' | 'own';
      autoPostOnPublish?: boolean;
      autoCrossPostOnPublish?: boolean;
      autoGenerateDailyArticle?: boolean;
      dailyArticleTimeIst?: string;
      dailyArticleTopics?: string[];
      githubActionsRepo?: string;
      ghToken?: string;
      apiKey?: string;
      accessToken?: string;
      refreshToken?: string;
      clientId?: string;
      clientSecret?: string;
      publicationId?: string;
      siteUrl?: string;
      blogId?: string;
      username?: string;
      appPassword?: string;
      accountLabel?: string;
      indexNowKey?: string;
    },
  ): Promise<void> {
    if (isFirebaseConfigured) {
      const res = await cloudSaveSyndicationConfig(brandId, input);
      setBrands((prev) =>
        prev.map((b) =>
          b.id === brandId
            ? {
                ...b,
                syndicationTargets: res.syndicationTargets,
                autoCrossPostOnPublish: res.autoCrossPostOnPublish,
                ...(res.autoGenerateDailyArticle !== undefined ? { autoGenerateDailyArticle: res.autoGenerateDailyArticle } : {}),
                ...(res.dailyArticleTimeIst !== undefined ? { dailyArticleTimeIst: res.dailyArticleTimeIst } : {}),
                ...(res.dailyArticleTopics !== undefined ? { dailyArticleTopics: res.dailyArticleTopics } : {}),
                ...(res.githubActionsRepo !== undefined ? { githubActionsRepo: res.githubActionsRepo } : {}),
                ...(res.indexNowKey !== undefined ? { indexNowKey: res.indexNowKey } : {}),
              }
            : b,
        ),
      );
      return;
    }
    const brand = brands.find((b) => b.id === brandId);
    const nextTargets: Partial<Record<ArticleSyndicationTarget, SyndicationTargetSummary>> = {
      ...(brand?.syndicationTargets ?? {}),
    };
    if (input.target) {
      const meta = ARTICLE_SYNDICATION_META[input.target];
      const rawTok = input.apiKey || input.accessToken || input.appPassword || '';
      nextTargets[input.target] = {
        target: input.target,
        configured: Boolean(input.enabled !== false && (rawTok || input.blogId || input.siteUrl || input.publicationId)),
        mode: meta.supportsApi ? 'api' : 'browser_import',
        autoPostOnPublish: input.autoPostOnPublish ?? input.enabled !== false,
        ...(input.accountLabel ? { accountLabel: input.accountLabel } : {}),
        ...(rawTok ? { lastFour: rawTok.slice(-4) } : {}),
        detailLabel: input.accountLabel || input.siteUrl || input.blogId || input.publicationId || `${meta.label} connected`,
        account: input.account ?? 'shared',
        updatedAt: new Date().toISOString(),
      };
    }
    updateBrand(brandId, {
      syndicationTargets: nextTargets,
      ...(input.autoCrossPostOnPublish !== undefined ? { autoCrossPostOnPublish: input.autoCrossPostOnPublish } : {}),
      ...(input.autoGenerateDailyArticle !== undefined ? { autoGenerateDailyArticle: input.autoGenerateDailyArticle } : {}),
      ...(input.dailyArticleTimeIst !== undefined ? { dailyArticleTimeIst: input.dailyArticleTimeIst } : {}),
      ...(input.dailyArticleTopics !== undefined ? { dailyArticleTopics: input.dailyArticleTopics } : {}),
        ...(input.githubActionsRepo !== undefined ? { githubActionsRepo: input.githubActionsRepo } : {}),
        ...(input.indexNowKey !== undefined ? { indexNowKey: input.indexNowKey } : {}),
      });
  }

  async function startSyndicationOAuth(
    brandId: string,
    target: 'blogger' | 'wordpress' | 'tumblr',
    input?: { clientId?: string; clientSecret?: string; account?: 'shared' | 'own' },
  ): Promise<string> {
    if (!isFirebaseConfigured) {
      throw new Error('OAuth Connect requires deployed Firebase Cloud Functions.');
    }
    const redirectUri =
      typeof window !== 'undefined' ? `${window.location.origin}/api/articleOAuth` : undefined;
    const res = await cloudStartSyndicationOAuth(brandId, target, {
      ...input,
      ...(redirectUri ? { redirectUri } : {}),
    });
    return res.url;
  }

  // Fix 53 part 6: the PC's own on-signal, read through brandApi every 2 minutes.
  // Owner 2026-12-14: the whole status feeds the header pill; a change (offline / back online) pops a message.
  const [pcStatus, setPcStatus] = useState<PcStatus>({ checked: false, online: false, seenAt: null, canvaConnected: false });
  const pcOnline = pcStatus.online;
  const pcStatusRef = useRef<PcStatus | null>(null);
  const signalBrandId = activeBrand?.id ?? brands[0]?.id;
  useEffect(() => {
    if (!isFirebaseConfigured || !signalBrandId) return;
    let stopped = false;
    const read = () =>
      cloudPcBridgeStatus(signalBrandId)
        .then((s) => {
          if (stopped) return;
          const next: PcStatus = {
            checked: true,
            online: Boolean(s.online),
            seenAt: s.seenAt ?? null,
            canvaConnected: Boolean(s.canvaConnected),
            autoQueuePaused: Boolean(s.autoQueuePaused),
            pausedBrands: Array.isArray(s.pausedBrands) ? s.pausedBrands : [],
          };
          const change = pcStatusChangeToast(pcStatusRef.current, next);
          pcStatusRef.current = next;
          setPcStatus(next);
          if (change) showToast({ message: change });
        })
        .catch(() => undefined);
    void read();
    const t = window.setInterval(() => void read(), 5 * 60 * 1000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [signalBrandId]);

  async function queuePcJob(
    brandId: string,
    type: 'write_article' | 'cover',
    input: Record<string, string>,
  ): Promise<{ message: string }> {
    if (!isFirebaseConfigured) return { message: 'Local demo: there is no PC queue.' };
    const res = await cloudQueuePcJob(brandId, type, input);
    return { message: res.message || 'Queued: your PC will do this.' };
  }

  async function reportBridgeOffline(brandId: string, what: string): Promise<void> {
    if (!isFirebaseConfigured) return;
    await cloudBridgeOfflineAlert(brandId, what);
  }

  async function connectPcWriter(): Promise<{ connected: boolean; token?: string; message: string }> {
    if (!isFirebaseConfigured) return { connected: false, message: 'Local demo: there is no PC writer to connect.' };
    const { token } = await cloudCreateBridgeToken();
    if (cliBridgeOnline && cliBridgeUrl) {
      try {
        const res = await fetch(`${cliBridgeUrl.replace(/\/$/, '')}/writer-token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (res.ok && data.ok) return { connected: true, message: 'PC daily writer connected.' };
      } catch {
        // Fall through: show the token once so the owner can put it on the PC by hand.
      }
    }
    return {
      connected: false,
      token,
      message: 'The CLI Bridge is offline. Put this token in BRAND_STUDIO_BRIDGE_TOKEN on the PC; it is shown only once.',
    };
  }

  async function generateDailyPost(brandId: string): Promise<{ post?: SocialPost; designRequest?: { id: string; topic: string }; message: string }> {
    if (isFirebaseConfigured) {
      const res = await cloudGenerateDailyPost(brandId);
      if (res.post) {
        const createdPost = res.post;
        setPosts((prev) => [createdPost, ...prev.filter((p) => p.id !== createdPost.id)]);
      }
      if (res.designRequest) {
        const createdReq = res.designRequest as DesignRequest;
        setDesignRequests((prev) => [createdReq, ...prev.filter((d) => d.id !== createdReq.id)]);
      }
      return res;
    }
    const brand = brands.find((b) => b.id === brandId);
    const pool = brand?.dailyPostTopics?.length ? brand.dailyPostTopics : [`${brand?.name || 'Brand'} Daily Post`];
    const used = new Set(posts.filter((p) => p.brandId === brandId).map((p) => toSlug(p.title)));
    const topic = pool.find((t) => !used.has(toSlug(t))) || pool[0];
    const now = new Date();
    const hhmm = brand?.dailyPostTimeIst || brand?.creative.rulebook.schedule.exactTimes[0] || '09:30';
    const nextDay = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
    const post: SocialPost = {
      id: `post-daily-${Date.now().toString(36)}`,
      brandId,
      title: topic,
      format: 'feed',
      status: 'pending',
      platforms: ['instagram', 'facebook', 'linkedin', 'pinterest'],
      mediaUrls: [],
      searchKeyword: topic,
      instagramCaption: `${topic}\n\nLearn step-by-step workflows with ${brand?.name || 'our team'}.\n\nDetails via link in bio.`,
      facebookText: `${topic}\n\nRead full notes on ${brand?.website || 'our website'}.`,
      linkedinText: `${topic} — practical architecture notes for developers and engineers.`,
      pinterestTitle: topic.slice(0, 100),
      pinterestText: `${topic} guide & project checklist.`,
      firstComment: `Full guide & resources on ${brand?.website || 'our site'}`,
      scheduledAt: `${nextDay}T${hhmm}:00+05:30`,
      results: {},
      createdBy: currentUser.uid,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    setPosts((prev) => [post, ...prev]);
    return { post, message: `Generated "${post.title}" and scheduled for approval (${nextDay} ${hhmm} IST).` };
  }

  async function testDmPermissions(brandId: string): Promise<{ ok: boolean; message: string }> {
    if (isFirebaseConfigured) {
      const res = await cloudTestDmPermissions(brandId);
      if (res.ok) {
        updateBrand(brandId, { dmPermissionsVerifiedAt: new Date().toISOString() });
      }
      return res;
    }
    const verifiedAt = new Date().toISOString();
    updateBrand(brandId, { dmPermissionsVerifiedAt: verifiedAt });
    return { ok: true, message: 'Verified Instagram comments & DM permissions (demo mode).' };
  }

  async function triggerGithubCrosspost(brandId: string, workflows?: string[]) {
    if (isFirebaseConfigured) {
      return cloudTriggerGithubCrosspost(brandId, workflows);
    }
    const brand = brands.find((b) => b.id === brandId);
    const repo = brand?.githubActionsRepo || 'futurevisioncomputers/nerdit-cloud-poster';
    const wfs = workflows ?? ['hashnode-post.yml'];
    return {
      ok: true,
      dispatched: wfs,
      message: `Dispatched ${repo} workflows (${wfs.join(', ')}) [local demo].`,
    };
  }

  async function syndicateArticle(
    articleId: string,
    target: ArticleSyndicationTarget | 'all' = 'all',
    force = false,
  ) {
    const art = articles.find((a) => a.id === articleId);
    if (!art) {
      return { syndicationLinks: {}, results: [], message: 'Article not found.' };
    }
    const brand = brands.find((b) => b.id === art.brandId);
    if (!brand) {
      return { syndicationLinks: art.syndicationLinks, results: [], message: 'Brand not found.' };
    }
    // Fix 53: new copies need the pictures; updating copies already posted (force) stays allowed.
    if (!force && !articlePicturesReady(art)) {
      return { syndicationLinks: art.syndicationLinks, results: [], message: ARTICLE_PICTURES_REFUSAL };
    }
    if (isFirebaseConfigured) {
      const res = await cloudSyndicateArticle(art.brandId, articleId, target, force);
      setArticles((prev) =>
        prev.map((a) =>
          a.id === articleId
            ? {
                ...a,
                syndicationLinks: res.syndicationLinks,
                ...(res.syndicationMeta ? { syndicationMeta: res.syndicationMeta } : {}),
                status: res.status ?? a.status,
                updatedAt: new Date().toISOString(),
              }
            : a,
        ),
      );
      return res;
    }
    if (art.status !== 'published_site' && art.status !== 'syndicated') {
      return { syndicationLinks: art.syndicationLinks, results: [], message: 'Publish to the website first.' };
    }
    const targets: ArticleSyndicationTarget[] =
      target === 'all'
        ? (Object.entries(brand.syndicationTargets ?? {})
            .filter(([, cfg]) => cfg?.configured)
            .map(([k]) => k as ArticleSyndicationTarget))
        : [target];
    if (targets.length === 0) {
      return {
        syndicationLinks: art.syndicationLinks,
        results: [],
        message: 'No API syndication targets configured for this brand yet (Settings → Website for articles).',
      };
    }
    const nextLinks = { ...(art.syndicationLinks ?? {}) };
    const results: Array<{ target: ArticleSyndicationTarget; ok: boolean; url?: string; skipped?: boolean; message: string }> = [];
    for (const synTarget of targets) {
      if (!force && nextLinks[synTarget]) {
        results.push({ target: synTarget, ok: true, skipped: true, url: nextLinks[synTarget], message: `${synTarget} already posted.` });
        continue;
      }
      const kit = buildArticleSyndicationKit(art, brand, synTarget);
      const url =
        synTarget === 'hashnode'
          ? `https://${brand.slug}.hashnode.dev/${art.slug}`
          : synTarget === 'devto'
            ? `https://dev.to/${brand.slug}/${art.slug}`
            : synTarget === 'medium'
              ? `https://medium.com/@${brand.slug}/${art.slug}`
              : synTarget === 'wordpress'
                ? `https://${brand.slug}.wordpress.com/${art.slug}/`
                : synTarget === 'blogger'
                  ? `https://${brand.slug}.blogspot.com/${art.slug}.html`
                  : synTarget === 'tumblr'
                    ? `https://www.tumblr.com/${brand.slug}/${art.slug}`
                    : kit.trackedUrl;
      nextLinks[synTarget] = url;
      results.push({ target: synTarget, ok: true, url, message: `Cross-posted to ${ARTICLE_SYNDICATION_META[synTarget].label}.` });
    }
    const patch = {
      syndicationLinks: nextLinks,
      status: Object.keys(nextLinks).length > 0 ? ('syndicated' as const) : art.status,
      updatedAt: new Date().toISOString(),
    };
    setArticles((prev) => prev.map((a) => (a.id === articleId ? { ...a, ...patch } : a)));
    return {
      syndicationLinks: nextLinks,
      results,
      message: `Cross-posted to ${results.filter((r) => r.ok && !r.skipped).length} site(s).`,
    };
  }

  async function checkArticleLive(articleId: string): Promise<{ live: boolean; message: string }> {
    const art = articles.find((a) => a.id === articleId);
    if (!art) return { live: false, message: 'Article not found.' };
    if (!isFirebaseConfigured) {
      // Local demo has no website to fetch: a waiting article goes live at once.
      if (art.status === 'waiting_live') {
        setArticles((prev) => prev.map((a) => (a.id === articleId ? { ...a, status: 'published_site', updatedAt: new Date().toISOString() } : a)));
      }
      return { live: true, message: 'Live (local demo).' };
    }
    const res = await cloudCheckArticleLive(art.brandId, articleId);
    setArticles((prev) =>
      prev.map((a) =>
        a.id === articleId
          ? {
              ...a,
              ...(res.status ? { status: res.status } : {}),
              ...(res.liveCheckedAt ? { liveCheckedAt: res.liveCheckedAt } : {}),
              ...(res.liveCheckResult ? { liveCheckResult: res.liveCheckResult } : {}),
              ...(res.syndicationLinks ? { syndicationLinks: res.syndicationLinks } : {}),
              ...(res.syndicationMeta ? { syndicationMeta: res.syndicationMeta } : {}),
            }
          : a,
      ),
    );
    return { live: res.live, message: res.message };
  }

  async function saveCmsConfig(
    brandId: string,
    input: {
      type: WebsiteCmsType;
      endpointUrl?: string;
      apiKey?: string;
      repo?: string;
      branch?: string;
      postsDir?: string;
      siteUrl?: string;
      shopDomain?: string;
      blogId?: string;
    },
  ): Promise<void> {
    if (isFirebaseConfigured) {
      const websiteCms = await cloudSaveCmsConfig(brandId, input);
      setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, websiteCms } : b)));
      return;
    }
    const detailLabel =
      input.type === 'github_pages'
        ? `${input.repo || ''}@${input.branch || 'main'}`
        : input.type === 'shopify_blog'
          ? input.shopDomain || ''
          : input.type === 'nerdit_firestore'
            ? 'NERDIT drafts-only key'
            : input.endpointUrl;
    updateBrand(brandId, {
      websiteCms: {
        type: input.type,
        autoCanonical: input.type !== 'none',
        configured: input.type !== 'none',
        lastFour: input.apiKey ? input.apiKey.slice(-4) : undefined,
        detailLabel,
        endpointUrl: input.endpointUrl,
      },
    });
  }

  function addSyndicationLink(articleId: string, target: ArticleSyndicationTarget, url: string) {
    const existing = articles.find((a) => a.id === articleId);
    const nextLinks = { ...(existing?.syndicationLinks ?? {}), [target]: url.trim() };
    const live = existing?.status === 'published_site' || existing?.status === 'syndicated';
    const patch = {
      ...(live ? { status: 'syndicated' as const } : {}),
      syndicationLinks: nextLinks,
      updatedAt: new Date().toISOString(),
    };
    setArticles((prev) => prev.map((a) => (a.id === articleId ? { ...a, ...patch } : a)));
    runCloud(() => cloudUpdateArticle(articleId, patch));
  }

  function createTrackedLink(input: {
    brandId: string;
    label: string;
    targetType: 'url' | 'whatsapp';
    destinationUrl: string;
    whatsappPhone?: string;
    prefillMessage?: string;
    platform?: SocialPlatform;
    postId?: string;
    showInBio?: boolean;
  }): TrackedLink {
    const brand = brands.find((b) => b.id === input.brandId);
    const code = `${toSlug(brand?.slug || 'bs').slice(0, 4)}-${Date.now().toString(36).slice(-5)}`;
    const utmCampaign = input.postId ? `${brand?.slug}-${input.postId}` : `${brand?.slug || 'brand'}-${code}`;
    const dest =
      input.targetType === 'url'
        ? buildUtmUrl(input.destinationUrl || brand?.website || '', {
            brandSlug: brand?.slug || 'brand',
            postId: input.postId,
            platform: input.platform,
          })
        : input.destinationUrl;
    const phoneVal = input.whatsappPhone?.trim() || brand?.whatsappNumber?.trim();
    const prefillVal = input.prefillMessage?.trim();
    const link: TrackedLink = {
      code,
      brandId: input.brandId,
      label: input.label.trim(),
      ...(input.postId ? { postId: input.postId } : {}),
      ...(input.platform ? { platform: input.platform } : {}),
      targetType: input.targetType,
      destinationUrl: dest,
      ...(phoneVal ? { whatsappPhone: phoneVal } : {}),
      ...(prefillVal ? { prefillMessage: prefillVal } : {}),
      utmCampaign,
      showInBio: Boolean(input.showInBio),
      clicks: 0,
      createdAt: new Date().toISOString(),
    };
    setTrackedLinks((prev) => [link, ...prev]);
    runCloud(() => cloudCreateTrackedLink(link));
    return link;
  }

  function toggleTrackedLinkInBio(code: string, showInBio: boolean) {
    const existing = trackedLinks.find((l) => l.code === code);
    setTrackedLinks((prev) => prev.map((l) => (l.code === code ? { ...l, showInBio } : l)));
    if (existing) {
      runCloud(() => cloudUpdateTrackedLinkShowInBio(code, existing.brandId, showInBio));
    }
  }

  function recordTrackedClick(code: string) {
    if (isFirebaseConfigured) return;
    setTrackedLinks((prev) => prev.map((l) => (l.code === code ? { ...l, clicks: l.clicks + 1 } : l)));
  }

  function addEnquiry(input: {
    brandId: string;
    source: EnquirySource;
    customerName: string;
    contact: string;
    message: string;
    platform?: SocialPlatform;
    sourcePostId?: string;
  }): Enquiry {
    const brand = brands.find((b) => b.id === input.brandId);
    const now = new Date().toISOString();
    const enq: Enquiry = {
      id: `enq-${Date.now().toString(36)}`,
      brandId: input.brandId,
      source: input.source,
      sourcePostId: input.sourcePostId,
      platform: input.platform,
      customerName: input.customerName.trim(),
      contact: input.contact.trim(),
      message: input.message.trim(),
      matchedKeywords: detectLeadKeywords(input.message, brand?.leadKeywords ?? []),
      status: 'new',
      createdAt: now,
      updatedAt: now,
    };
    setEnquiries((prev) => [enq, ...prev]);
    runCloud(() => cloudCreateEnquiry(enq));
    return enq;
  }

  function updateEnquiryStatus(id: string, status: EnquiryStatus) {
    setEnquiries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, status, updatedAt: new Date().toISOString() } : e)),
    );
    runCloud(() => cloudUpdateEnquiryStatus(id, status));
  }

  function addFestivalEvent(input: Omit<FestivalEvent, 'id'>) {
    const festival: FestivalEvent = { ...input, id: `fest-${Date.now().toString(36)}` };
    setFestivals((prev) => [...prev, festival]);
    runCloud(() => cloudAddFestival(festival));
  }

  function importShopifyArrival(brandId: string, product: ShopifyProductInput): SocialPost {
    const brand = brands.find((b) => b.id === brandId);
    if (!brand) throw new Error('Brand not found');
    const hasShopify = brand.websiteCms.type === 'shopify_blog' || Boolean(brand.shopifyIntegration?.connected);
    if (!hasShopify) {
      throw new Error(`${brand.name} does not have Shopify connected — cannot create Shopify product draft.`);
    }
    const draft = shopifyProductToDraft(product, brand, currentUser.uid);
    const post: SocialPost = {
      ...draft,
      id: `post-shopify-${Date.now().toString(36)}`,
    };
    setPosts((prev) => [post, ...prev]);
    runCloud(() => cloudCreatePost(post));
    return post;
  }

  async function saveShopifyWebhook(brandId: string, shopDomain: string, webhookSecret: string): Promise<void> {
    if (isFirebaseConfigured) {
      const summary = await cloudSaveShopifyWebhook(brandId, shopDomain, webhookSecret);
      setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, shopifyIntegration: summary } : b)));
      return;
    }
    const cleanDomain = shopDomain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const summary = {
      connected: true,
      lastFour: webhookSecret.trim().slice(-4),
      shopDomain: cleanDomain || undefined,
      updatedAt: new Date().toISOString(),
    };
    setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, shopifyIntegration: summary } : b)));
  }

  async function syncBrandInsights(brandId: string) {
    if (isFirebaseConfigured) {
      const res = await cloudSyncInsights(brandId);
      return res.summary;
    }
    return {
      scannedPosts: posts.filter((p) => p.brandId === brandId && (p.status === 'posted' || p.status === 'partial')).length,
      updatedPosts: 0,
      metricsSynced: 0,
      skippedMockOrUnposted: 0,
      errors: [],
    };
  }

  async function generateMonthlyReport(
    brandId: string,
    month: string,
    sendEmail = false,
  ): Promise<{ snapshot: ReportSnapshot; emailError?: string }> {
    if (isFirebaseConfigured) {
      const res = await cloudGenerateMonthlyReport(brandId, month, sendEmail);
      setReportSnapshots((prev) => [res.snapshot, ...prev.filter((s) => s.id !== res.snapshot.id)]);
      return res;
    }
    const brand = brands.find((b) => b.id === brandId);
    if (!brand) throw new Error('Brand not found');
    const snapshot = buildMonthlyReportSnapshot(brand, month, posts, articles, trackedLinks, enquiries);
    setReportSnapshots((prev) => [snapshot, ...prev.filter((s) => s.id !== snapshot.id)]);
    return { snapshot };
  }

  async function saveReportEmailConfig(brandId: string, input: ReportEmailInput): Promise<void> {
    const cleanRecipients = (input.recipients ?? [])
      .map((r) => r.trim().toLowerCase())
      .filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r));
    if (isFirebaseConfigured) {
      const res = await cloudSaveReportEmailConfig(brandId, { ...input, ...(input.recipients ? { recipients: cleanRecipients } : {}) });
      const appliedSet = new Set(res.appliedBrandIds?.length ? res.appliedBrandIds : [brandId]);
      setBrands((prev) =>
        prev.map((b) => {
          if (b.id === brandId) {
            return {
              ...b,
              ...(input.recipients ? { reportRecipients: cleanRecipients } : {}),
              ...(res.mailConfig ? { mailConfig: res.mailConfig } : {}),
            };
          }
          if (appliedSet.has(b.id) && res.mailConfig) {
            return {
              ...b,
              mailConfig: {
                ...res.mailConfig,
                fromName: b.name || res.mailConfig.fromName,
                ...(b.mailConfig?.signatureHtml ? { signatureHtml: b.mailConfig.signatureHtml } : {}),
              },
            };
          }
          return b;
        }),
      );
      return;
    }
    const patchMailConfig = input.mode
      ? {
          provider: input.mode,
          fromEmail: input.fromEmail || input.smtpUser || 'info@futurevisioncomputers.com',
          fromName: input.fromName,
          replyTo: input.replyTo,
          smtpUser: input.smtpUser,
          smtpHost: input.smtpHost || 'smtpout.secureserver.net',
          smtpPort: input.smtpPort || 465,
          ...(input.signatureHtml !== undefined ? { signatureHtml: input.signatureHtml } : {}),
          weeklyReportEnabled: input.weeklyReportEnabled,
          dailyDigestEnabled: input.dailyDigestEnabled,
          monthlyReportEnabled: input.monthlyReportEnabled,
          ...(input.dailyCap ? { dailyCap: input.dailyCap } : {}),
          configured: true,
        }
      : undefined;
    updateBrand(brandId, {
      ...(input.recipients ? { reportRecipients: cleanRecipients } : {}),
      ...(patchMailConfig ? { mailConfig: patchMailConfig } : {}),
    });
    if (input.applyToAllBrands && patchMailConfig) {
      setBrands((prev) =>
        prev.map((b) =>
          b.id === brandId
            ? b
            : {
                ...b,
                mailConfig: {
                  ...patchMailConfig,
                  fromName: b.name || patchMailConfig.fromName,
                  ...(b.mailConfig?.signatureHtml ? { signatureHtml: b.mailConfig.signatureHtml } : {}),
                },
              },
        ),
      );
    }
  }

  async function testMailConfig(brandId: string, toEmail?: string) {
    if (isFirebaseConfigured) {
      return cloudTestMailConfig(brandId, toEmail);
    }
    return { sentTo: [toEmail || 'demo@futurevisioncomputers.com'] };
  }

  async function listMailData(brandId: string): Promise<{ subscribers: MailSubscriber[]; campaigns: MailCampaign[] }> {
    if (isFirebaseConfigured) {
      return cloudListMailData(brandId);
    }
    return { subscribers: [], campaigns: [] };
  }

  async function upsertSubscribers(brandId: string, entries: { email: string; name?: string; tags?: string[] }[]) {
    if (isFirebaseConfigured) {
      return cloudUpsertSubscribers(brandId, entries);
    }
    return { added: entries.length };
  }

  async function toggleSubscriberStatus(brandId: string, subscriberId: string, status: 'subscribed' | 'unsubscribed') {
    if (isFirebaseConfigured) {
      await cloudToggleSubscriberStatus(brandId, subscriberId, status);
    }
  }

  async function sendNewsletterCampaign(
    brandId: string,
    input: { subject: string; preheader?: string; htmlBody: string; tagFilter?: string },
  ): Promise<{ campaign: MailCampaign; errors: string[] }> {
    if (isFirebaseConfigured) {
      return cloudSendNewsletterCampaign(brandId, input);
    }
    return {
      campaign: {
        id: `camp-${Date.now().toString(36)}`,
        brandId,
        subject: input.subject,
        preheader: input.preheader,
        htmlBody: input.htmlBody,
        tagFilter: input.tagFilter,
        status: 'sent',
        recipientCount: 1,
        sentCount: 1,
        failedCount: 0,
        sentAt: new Date().toISOString(),
        createdBy: 'demo',
        createdAt: new Date().toISOString(),
      },
      errors: [],
    };
  }

  async function savePcQueueConfig(input: { autoQueuePaused: boolean; pausedBrands: string[] }): Promise<{ autoQueuePaused: boolean; pausedBrands: string[] }> {
    const brandId = (activeBrand ?? brands[0])?.id || 'futurevision';
    const nextCfg = isFirebaseConfigured
      ? await cloudSavePcQueueConfig(brandId, input)
      : { autoQueuePaused: Boolean(input.autoQueuePaused), pausedBrands: [...input.pausedBrands] };
    setPcStatus((prev) => {
      const updated: PcStatus = {
        ...prev,
        autoQueuePaused: nextCfg.autoQueuePaused,
        pausedBrands: nextCfg.pausedBrands,
      };
      pcStatusRef.current = updated;
      return updated;
    });
    return { autoQueuePaused: nextCfg.autoQueuePaused, pausedBrands: nextCfg.pausedBrands };
  }

  async function savePaidAnalyticsConfig(brandId: string, input: PaidAnalyticsSaveInput): Promise<PaidAnalyticsConfig> {
    if (isFirebaseConfigured) {
      const res = await cloudSavePaidAnalyticsConfig(brandId, input);
      setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, paidAnalytics: res.paidAnalytics } : b)));
      return res.paidAnalytics;
    }
    const prevBrand = brands.find((b) => b.id === brandId);
    const nextCfg: PaidAnalyticsConfig = {
      ...(prevBrand?.paidAnalytics ?? {}),
      ...(input.metaAdAccountId !== undefined ? { metaAdAccountId: input.metaAdAccountId || undefined } : {}),
      metaConnected: Boolean(
        !input.clearMetaAccessToken &&
          (input.metaAdAccountId !== undefined ? input.metaAdAccountId : prevBrand?.paidAnalytics?.metaAdAccountId),
      ),
      ...(input.googleAdsCustomerId !== undefined ? { googleAdsCustomerId: input.googleAdsCustomerId || undefined } : {}),
      googleAdsConnected: Boolean(
        !input.clearGoogleAdsDeveloperToken &&
          (input.googleAdsCustomerId !== undefined ? input.googleAdsCustomerId : prevBrand?.paidAnalytics?.googleAdsCustomerId) &&
          (input.googleAdsDeveloperToken || prevBrand?.paidAnalytics?.googleAdsConnected),
      ),
      ...(input.ga4PropertyId !== undefined ? { ga4PropertyId: input.ga4PropertyId || undefined } : {}),
      ga4Connected: Boolean(input.ga4PropertyId !== undefined ? input.ga4PropertyId : prevBrand?.paidAnalytics?.ga4PropertyId),
      ...(input.gtmContainerId !== undefined ? { gtmContainerId: input.gtmContainerId || undefined } : {}),
      ...(input.gtmContainerPath !== undefined ? { gtmContainerPath: input.gtmContainerPath || undefined } : {}),
      gtmConnected: Boolean(
        (input.gtmContainerId !== undefined ? input.gtmContainerId : prevBrand?.paidAnalytics?.gtmContainerId) ||
          (input.gtmContainerPath !== undefined ? input.gtmContainerPath : prevBrand?.paidAnalytics?.gtmContainerPath),
      ),
      currency: input.currency || prevBrand?.paidAnalytics?.currency || 'INR',
      ...(input.targetCpa === null ? { targetCpa: undefined } : input.targetCpa ? { targetCpa: input.targetCpa } : {}),
      wasteMinSpend: input.wasteMinSpend ?? prevBrand?.paidAnalytics?.wasteMinSpend ?? 500,
      updatedAt: new Date().toISOString(),
    };
    updateBrand(brandId, { paidAnalytics: nextCfg });
    return nextCfg;
  }

  async function loadPaidAnalyticsReports(
    brandId: string,
  ): Promise<{ audit: TrackingAuditResult | null; snapshot: PaidPerformanceSnapshot | null }> {
    const existing = brands.find((b) => b.id === brandId);
    if (!isFirebaseConfigured) {
      return {
        audit: existing?.latestTrackingAudit ?? null,
        snapshot: existing?.latestPaidSnapshot ?? null,
      };
    }
    const res = await cloudGetPaidAnalyticsReports(brandId);
    setBrands((prev) =>
      prev.map((b) =>
        b.id === brandId
          ? {
              ...b,
              ...(res.audit ? { latestTrackingAudit: res.audit } : {}),
              ...(res.snapshot ? { latestPaidSnapshot: res.snapshot } : {}),
            }
          : b,
      ),
    );
    return res;
  }

  async function runTrackingAudit(brandId: string): Promise<TrackingAuditResult> {
    if (isFirebaseConfigured) {
      const res = await cloudRunTrackingAudit(brandId);
      setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, latestTrackingAudit: res.audit } : b)));
      return res.audit;
    }
    const b = brands.find((x) => x.id === brandId);
    const demoAudit: TrackingAuditResult = {
      brandId,
      websiteUrl: b?.website || 'https://futurevisioncomputers.com',
      auditedAt: new Date().toISOString(),
      score: 75,
      grade: 'B',
      detected: {
        metaPixelIds: [],
        ga4Ids: b?.paidAnalytics?.ga4PropertyId ? ['G-DEMO1234'] : [],
        gtmIds: b?.paidAnalytics?.gtmContainerId ? [b.paidAnalytics.gtmContainerId] : [],
        googleAdsIds: [],
        hasCanonical: true,
        hasWhatsappCta: Boolean(b?.whatsappNumber),
        hasLeadForm: true,
      },
      checks: [
        {
          id: 'gtm_or_ga4',
          label: 'GA4 / Google Tag Manager Installed',
          passed: true,
          severity: 'critical',
          detail: 'Local demo mode audit check passed.',
        },
      ],
      recommendations: ['Connect live website & GA4/GTM credentials in Settings -> Ads & Tracking to scan live HTML.'],
    };
    updateBrand(brandId, { latestTrackingAudit: demoAudit });
    return demoAudit;
  }

  async function syncPaidAnalytics(brandId: string, periodDays: 7 | 30 | 90 = 30): Promise<PaidPerformanceSnapshot> {
    if (isFirebaseConfigured) {
      const res = await cloudSyncPaidAnalytics(brandId, periodDays);
      setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, latestPaidSnapshot: res.snapshot } : b)));
      return res.snapshot;
    }
    const b = brands.find((x) => x.id === brandId);
    const demoSnap: PaidPerformanceSnapshot = {
      brandId,
      periodDays,
      currency: b?.paidAnalytics?.currency || 'INR',
      generatedAt: new Date().toISOString(),
      blended: {
        totalSpend: 12000,
        totalConversions: 24,
        totalConversionValue: 48000,
        offlineConvertedEnquiries: enquiries.filter((e) => e.brandId === brandId && e.status === 'converted').length,
        blendedCpa: 500,
        blendedRoas: 4,
      },
      channels: [
        {
          channel: 'meta_ads',
          label: 'Meta Ads (IG + FB)',
          spend: 12000,
          impressions: 34000,
          clicks: 820,
          conversions: 24,
          conversionValue: 48000,
          cpa: 500,
          roas: 4,
        },
      ],
      wasteSuggestions: [
        {
          campaignId: 'demo-waste-1',
          channel: 'meta_ads',
          name: 'Generic Awareness AdSet',
          type: 'adset',
          spend: 1850,
          clicks: 94,
          conversions: 0,
          action: 'pause',
          reason: 'Spent INR 1850 across 94 clicks with 0 recorded conversions.',
          estimatedSavings: 1850,
        },
      ],
      estimatedMonthlyWaste: 1850,
      warnings: [],
    };
    updateBrand(brandId, { latestPaidSnapshot: demoSnap });
    return demoSnap;
  }

  async function saveGoogleWorkspaceConfig(
    brandId: string,
    input: {
      spreadsheetId?: string;
      driveFolderId?: string;
      accessToken?: string;
      refreshToken?: string;
      clientId?: string;
      clientSecret?: string;
      geminiApiKey?: string;
      autoBackupMediaToDrive?: boolean;
      autoSyncToSheets?: boolean;
      autoGenerateFromBriefs?: boolean;
    },
  ): Promise<GoogleWorkspaceConfig> {
    if (isFirebaseConfigured) {
      const res = await cloudSaveGoogleWorkspaceConfig(brandId, input);
      setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, googleWorkspace: res.googleWorkspace } : b)));
      return res.googleWorkspace;
    }
    const cleanSheetId = (input.spreadsheetId || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || (input.spreadsheetId || '').trim();
    const cleanDriveId =
      (input.driveFolderId || '').match(/\/folders\/([a-zA-Z0-9_-]+)/)?.[1] ||
      (input.driveFolderId || '').match(/[?&]id=([a-zA-Z0-9_-]+)/)?.[1] ||
      (input.driveFolderId || '').trim();
    const nextConfig: GoogleWorkspaceConfig = {
      connected: Boolean(cleanSheetId || cleanDriveId || input.accessToken || input.refreshToken),
      ...(cleanSheetId
        ? { spreadsheetId: cleanSheetId, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${cleanSheetId}/edit` }
        : {}),
      ...(cleanDriveId
        ? { driveFolderId: cleanDriveId, driveFolderUrl: `https://drive.google.com/drive/folders/${cleanDriveId}` }
        : {}),
      autoBackupMediaToDrive: Boolean(input.autoBackupMediaToDrive),
      autoSyncToSheets: Boolean(input.autoSyncToSheets),
      autoGenerateFromBriefs: Boolean(input.autoGenerateFromBriefs),
      cloudAiConfigured: Boolean(input.geminiApiKey?.trim()),
      updatedAt: new Date().toISOString(),
    };
    updateBrand(brandId, { googleWorkspace: nextConfig });
    return nextConfig;
  }

  async function provisionGoogleSheet(brandId: string, shareEmails?: string[]): Promise<GoogleWorkspaceConfig> {
    if (isFirebaseConfigured) {
      const res = await cloudProvisionGoogleSheet(brandId, shareEmails);
      setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, googleWorkspace: res.googleWorkspace } : b)));
      return res.googleWorkspace;
    }
    const fakeId = `demo-sheet-${brandId}`;
    const nextConfig: GoogleWorkspaceConfig = {
      connected: true,
      authMode: 'service_account',
      spreadsheetId: fakeId,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${fakeId}/edit`,
      autoSyncToSheets: true,
      autoGenerateFromBriefs: true,
      lastSyncedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    updateBrand(brandId, { googleWorkspace: nextConfig });
    return nextConfig;
  }

  async function disconnectGoogleWorkspace(brandId: string): Promise<void> {
    if (isFirebaseConfigured) {
      await cloudDisconnectGoogleWorkspace(brandId);
    }
    updateBrand(brandId, { googleWorkspace: { connected: false, updatedAt: new Date().toISOString() } });
  }

  async function syncBrandToGoogleSheets(brandId: string) {
    if (isFirebaseConfigured) {
      const res = await cloudSyncGoogleSheets(brandId);
      setBrands((prev) =>
        prev.map((b) =>
          b.id === brandId && b.googleWorkspace
            ? { ...b, googleWorkspace: { ...b.googleWorkspace, lastSyncedAt: res.summary.syncedAt } }
            : b,
        ),
      );
      return res.summary;
    }
    const nowIso = new Date().toISOString();
    const brand = brands.find((b) => b.id === brandId);
    if (!brand?.googleWorkspace?.spreadsheetId) {
      throw new Error('Enter a Google Spreadsheet ID in Settings -> Google Drive & Sheets first.');
    }
    updateBrand(brandId, { googleWorkspace: { ...brand.googleWorkspace, lastSyncedAt: nowIso } });
    return {
      syncedTabs: ['Reports', 'Posts & Reels', 'Articles'],
      reportsRows: reportSnapshots.filter((s) => s.brandId === brandId).length,
      postsRows: posts.filter((p) => p.brandId === brandId).length,
      articlesRows: articles.filter((a) => a.brandId === brandId).length,
      syncedAt: nowIso,
    };
  }

  async function backupBrandMediaToGoogleDrive(brandId: string) {
    if (isFirebaseConfigured) {
      const res = await cloudBackupMediaToDrive(brandId);
      const patchMap = new Map(res.summary.patches.map((p) => [p.postId, p]));
      if (patchMap.size > 0) {
        setPosts((prev) =>
          prev.map((p) => {
            const m = patchMap.get(p.id);
            return m ? { ...p, driveFileId: m.driveFileId, driveWebViewLink: m.driveWebViewLink } : p;
          }),
        );
      }
      setBrands((prev) =>
        prev.map((b) =>
          b.id === brandId && b.googleWorkspace
            ? { ...b, googleWorkspace: { ...b.googleWorkspace, lastDriveBackupAt: res.summary.backedUpAt } }
            : b,
        ),
      );
      return res.summary;
    }
    const brand = brands.find((b) => b.id === brandId);
    if (!brand?.googleWorkspace?.driveFolderId) {
      throw new Error('Enter a Google Drive Folder ID in Settings -> Google Drive & Sheets first.');
    }
    const brandPosts = posts.filter((p) => p.brandId === brandId && p.mediaUrls.length > 0 && !p.driveFileId);
    const nowIso = new Date().toISOString();
    const driveUrl = brand.googleWorkspace.driveFolderUrl || `https://drive.google.com/drive/folders/${brand.googleWorkspace.driveFolderId}`;
    setPosts((prev) =>
      prev.map((p) =>
        p.brandId === brandId && p.mediaUrls.length > 0 && !p.driveFileId
          ? { ...p, driveFileId: `drive-${p.id}`, driveWebViewLink: driveUrl }
          : p,
      ),
    );
    updateBrand(brandId, { googleWorkspace: { ...brand.googleWorkspace, lastDriveBackupAt: nowIso } });
    return { uploadedCount: brandPosts.length, skippedCount: posts.filter((p) => p.brandId === brandId).length - brandPosts.length, errors: [] };
  }

  /** The brand's colours for the PC's animated visuals (fix 53). */
  function brandColors(brand: BrandProfile) {
    return { primary: brand.creative.primaryColor, accent: brand.creative.accentColor };
  }

  async function uploadCliVisualFilesToArticleMarkdown(
    brand: BrandProfile,
    packDir: string | undefined,
    rawMarkdown: string,
    visualFiles: CliVisualFile[] | undefined,
    topicHint: string,
  ): Promise<{ markdown: string; uploadedCount: number; motionVisuals: ArticleMotionVisual[] }> {
    let md = String(rawMarkdown || '').trim();
    let uploadedCount = 0;
    const motionVisuals: ArticleMotionVisual[] = [];
    const base = cliBridgeUrl.replace(/\/$/, '');
    async function uploadPackFile(relPath: string): Promise<string | null> {
      const binRes = await fetch(`${base}/load-pack-file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packDir, file: relPath }),
      });
      if (!binRes.ok) return null;
      const blob = await binRes.blob();
      const fname = relPath.split('/').pop() || `visual-${uploadedCount + 1}.png`;
      const lower = fname.toLowerCase();
      const mime = lower.endsWith('.gif') ? 'image/gif' : lower.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
      return uploadMedia(brand.id, new File([blob], fname, { type: mime }));
    }
    if (packDir && Array.isArray(visualFiles) && visualFiles.length > 0) {
      for (const vf of visualFiles) {
        const relPath = vf.relPath || (vf.file ? `./motion/${vf.file}` : '');
        if (!relPath) continue;
        try {
          const url = await uploadPackFile(relPath);
          if (!url) continue;
          // Fix 53: the GIF plays in the text; its last-frame PNG serves Pinterest, share cards and reduced motion.
          const stillUrl = vf.still ? await uploadPackFile(vf.still) : null;
          const caption = vf.caption?.trim() || vf.alt?.trim() || `${topicHint} diagram`;
          md = placeArticleVisual(
            md,
            { url, caption, anchorHeading: vf.anchorHeading || vf.anchor, position: vf.position === 'before' ? 'before' : 'after' },
            uploadedCount,
          );
          if (vf.style && stillUrl) {
            motionVisuals.push({ gif: url, png: stillUrl, style: vf.style, caption, ...(vf.alt ? { alt: vf.alt } : {}) });
          }
          uploadedCount += 1;
        } catch (err) {
          console.warn(`Visual upload failed (${relPath}):`, err instanceof Error ? err.message : err);
        }
      }
    }
    md = injectRelatedCoursesMarkdown(md, brand.id, topicHint, 5);
    return { markdown: md, uploadedCount, motionVisuals };
  }

  async function runLocalPluginPackJob(opts: {
    brand: BrandProfile;
    topicPrompt: string;
    postCount: number;
    includeArticle?: boolean;
    referencePhotosDir?: string;
    scheduledAtOverride?: string;
    captionsOverride?: DesignRequest['captions'];
    /** Owner 2026-12-14: the tool that wrote captionsOverride, saved on the post. */
    generatedByOverride?: MadeByTool;
    audioCueOverride?: string;
    onProgress?: (step: string) => void;
    /** Fix 42: one 16:9 1600x900 cover, no social post. */
    coverOnly?: boolean;
    articleTitle?: string;
    /** Fix 40: called with the bridge's job id as soon as the job starts (stored on the design request). */
    onJobStarted?: (jobId: string) => Promise<void> | void;
    /** Fix 40: after a page reload, keep waiting for this job instead of starting a second one. */
    resumeJob?: { jobId: string; startedAt: number };
  }): Promise<{ provider: string; postsCount: number; articlesCount: number; firstTitle?: string; firstMediaUrl?: string }> {
    const { brand } = opts;
    if (!cliBridgeOnline || !cliBridgeUrl) {
      throw new Error('Local CLI Bridge is offline. Start npm run cli-bridge first.');
    }
    const base = cliBridgeUrl.replace(/\/$/, '');
    let startData: { ok?: boolean; jobId?: string; packDir?: string; provider?: string; error?: string };
    let jobStartedAt = Date.now();
    if (opts.resumeJob) {
      opts.onProgress?.('Waiting for the Canva job already running on the PC…');
      startData = { ok: true, jobId: opts.resumeJob.jobId };
      jobStartedAt = opts.resumeJob.startedAt;
    } else {
    opts.onProgress?.('Starting Brand Studio Plugin + Canva + NERDIT craft job via CLI Bridge…');
    const startRes = await fetch(`${base}/generate-plugin-pack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: cliBridgePreferredProvider === 'auto' ? undefined : cliBridgePreferredProvider,
        brandId: brand.id,
        brandName: brand.name,
        industry: brand.industryLabel,
        website: brand.website,
        cta: brand.cta,
        topicPrompt: opts.topicPrompt,
        postCount: opts.postCount,
        includeArticle: Boolean(opts.includeArticle),
        referencePhotosDir: opts.referencePhotosDir?.trim() || '',
        reelAudioMode: brand.creative.rulebook.reels.audioMode,
        bannedPhrases: brand.creative.bannedPhrases,
        maxHashtags: brand.creative.rulebook.posts.maxHashtags,
        ...(opts.coverOnly ? { coverOnly: true, articleTitle: opts.articleTitle || opts.topicPrompt } : {}),
      }),
    });
    startData = (await startRes.json().catch(() => ({}))) as typeof startData;
    // Fix 53 part 5: Canva not connected on the PC = CanvaWaitError; the design waits, nothing else makes it.
    const startErr = pluginPackStartError(startRes.status, startData);
    if (startErr) throw startErr;
    jobStartedAt = Date.now();
    await opts.onJobStarted?.(startData.jobId as string);
    }

    // Fix 40: wait until the job completes or fails, up to 45 minutes from its start; never load an unfinished pack.
    const jobId = startData.jobId as string;
    const finishedJob = await waitForPcJob({
      startedAt: jobStartedAt,
      onStep: (step) => opts.onProgress?.(step),
      fetchJob: async () => {
        const jobRes = await fetch(`${base}/jobs/${encodeURIComponent(jobId)}`);
        const jobData = (await jobRes.json().catch(() => ({}))) as { job?: { status: string; step?: string; packDir?: string; error?: string } };
        return jobData.job ?? null;
      },
    });
    const finishedPackDir = finishedJob.packDir || startData.packDir || '';

    opts.onProgress?.('Loading generated Canva/FFmpeg assets from CLI Bridge…');
    const loadRes = await fetch(`${base}/load-pack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packDir: finishedPackDir }),
    });
    const loadData = (await loadRes.json()) as {
      ok?: boolean;
      pack?: unknown;
      files?: { key: string; relPath: string; contentType: string }[];
      error?: string;
    };
    if (!loadRes.ok || !loadData.ok || !loadData.pack) {
      throw new Error(loadData.error || 'Could not load generated social-pack.json.');
    }

    const fileMap = new Map<string, File>();
    for (const fMeta of loadData.files ?? []) {
      const binRes = await fetch(`${base}/load-pack-file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packDir: finishedPackDir, file: fMeta.relPath }),
      });
      if (!binRes.ok) continue;
      const blob = await binRes.blob();
      const filename = fMeta.key.split('/').pop() || 'asset';
      const fileObj = new File([blob], filename, { type: fMeta.contentType });
      fileMap.set(fMeta.key, fileObj);
      fileMap.set(filename, fileObj);
    }

    if (opts.coverOnly) {
      // Fix 42: a cover-only pack holds one 16:9 cover and no posts.
      const coverRel = normalizePackMediaPath(String((loadData.pack as { cover?: { file?: string } }).cover?.file || ''));
      const coverFile = coverRel ? fileMap.get(coverRel) ?? fileMap.get(coverRel.split('/').pop() || '') : undefined;
      if (!coverFile) throw new Error('The cover job finished without a cover image.');
      const coverUrl = await uploadMedia(brand.id, coverFile);
      return { provider: startData.provider || 'local', postsCount: 0, articlesCount: 0, firstTitle: opts.articleTitle, firstMediaUrl: coverUrl };
    }

    const brandPosts = postsRef.current.filter((p) => p.brandId === brand.id);
    const parsedPack = parsePluginSocialPack(loadData.pack, brand.id, brand, brandPosts);
    let importedCount = 0;
    let firstTitle = '';
    let firstMediaUrl: string | undefined;
    for (const entry of parsedPack.entries) {
      const entryTitleSlug = toSlug(entry.draft.title);
      const existingDup = postsRef.current.find(
        (p) =>
          p.brandId === brand.id &&
          p.status !== 'skipped' &&
          entry.draft.packId &&
          p.packId === entry.draft.packId &&
          toSlug(p.title) === entryTitleSlug,
      );
      if (existingDup) {
        if (!firstTitle) firstTitle = existingDup.title;
        if (!firstMediaUrl && existingDup.mediaUrls[0]) firstMediaUrl = existingDup.mediaUrls[0];
        continue;
      }
      const mediaUrls: string[] = [];
      for (const rel of entry.mediaFiles) {
        const cleanRel = normalizePackMediaPath(rel);
        const matched = fileMap.get(cleanRel) ?? fileMap.get(cleanRel.split('/').pop() || '');
        if (matched) {
          const uploadedUrl = await uploadMedia(brand.id, matched);
          mediaUrls.push(uploadedUrl);
          if (!firstMediaUrl) firstMediaUrl = uploadedUrl;
        }
      }
      if (!firstTitle) firstTitle = entry.draft.title;
      createPost({
        ...entry.draft,
        brandId: brand.id,
        status: 'pending',
        mediaUrls,
        generatedBy: opts.generatedByOverride ?? cleanMadeByTool(startData.provider) ?? 'plugin_pack',
        ...(opts.scheduledAtOverride ? { scheduledAt: opts.scheduledAtOverride } : {}),
        ...(opts.captionsOverride?.instagramCaption ? { instagramCaption: opts.captionsOverride.instagramCaption } : {}),
        ...(opts.captionsOverride?.facebookText ? { facebookText: opts.captionsOverride.facebookText } : {}),
        ...(opts.captionsOverride?.linkedinText ? { linkedinText: opts.captionsOverride.linkedinText } : {}),
        ...(opts.audioCueOverride ? { manualMusicCue: opts.audioCueOverride } : {}),
      });
      importedCount += 1;
    }

    let articlesCount = 0;
    const rawPack = loadData.pack as {
      article?: {
        title?: string;
        kind?: string;
        targetKeyword?: string;
        secondaryKeywords?: string[];
        coverFile?: string;
        visualFiles?: CliVisualFile[];
        markdown?: string;
      };
    };
    if (rawPack?.article?.title && rawPack?.article?.markdown) {
      let coverUrl: string | undefined;
      if (rawPack.article.coverFile) {
        const cleanCover = normalizePackMediaPath(rawPack.article.coverFile);
        const coverFileObj = fileMap.get(cleanCover) ?? fileMap.get(cleanCover.split('/').pop() || '');
        if (coverFileObj) {
          coverUrl = await uploadMedia(brand.id, coverFileObj);
        }
      }
      const { markdown: enrichedMd, motionVisuals: packMotions } = await uploadCliVisualFilesToArticleMarkdown(
        brand,
        finishedPackDir,
        rawPack.article.markdown,
        rawPack.article.visualFiles,
        `${rawPack.article.title} ${rawPack.article.targetKeyword || ''}`,
      );
      createArticle({
        brandId: brand.id,
        title: rawPack.article.title.trim(),
        slug: toSlug(rawPack.article.title),
        kind: rawPack.article.kind || 'career roadmap',
        targetKeyword: rawPack.article.targetKeyword || rawPack.article.title,
        secondaryKeywords: rawPack.article.secondaryKeywords ?? [],
        ...(coverUrl ? { coverImageUrl: coverUrl } : {}),
        researchSources: brand.website ? [{ url: brand.website, quote: `${brand.name} reference` }] : [],
        markdown: enrichedMd,
        ...(packMotions.length ? { motionVisuals: packMotions } : {}),
        generatedBy: cleanMadeByTool(startData.provider) ?? 'plugin_pack',
        status: 'proposed',
        rulebookVersion: brand.creative.rulebook.version,
      });
      articlesCount = 1;
    }
    return { provider: startData.provider || 'local', postsCount: importedCount, articlesCount, firstTitle, firstMediaUrl };
  }

  // Fix 40: Canva PC jobs this page is already waiting for (pressed here, or resumed after a reload).
  const activeDesignJobsRef = useRef(new Set<string>());

  // Fix 53 part 5: while designs wait for Canva, ask the PC every 5 minutes whether Canva is signed in.
  // When it is, the oldest waiting design runs (inside PC hours, one at a time); the rest follow as each finishes.
  const [canvaConnected, setCanvaConnected] = useState<boolean | null>(null);
  const hasCanvaWaiting = designRequests.some((d) => d.status === 'waiting_for_canva');
  // Final review: re-checked every minute, so waiting designs start when 11:00 IST comes.
  const inPcHours = usePcHoursIst();
  useEffect(() => {
    if (!cliBridgeOnline || !cliBridgeUrl || !hasCanvaWaiting) return;
    const base = cliBridgeUrl.replace(/\/$/, '');
    let stopped = false;
    const ask = async () => {
      try {
        const r = await fetch(`${base}/canva-status`);
        const d = (await r.json().catch(() => ({}))) as { canvaConnected?: boolean };
        if (!stopped) setCanvaConnected(Boolean(d.canvaConnected));
      } catch {
        // the bridge is unreachable: keep waiting
      }
    };
    void ask();
    const t = window.setInterval(() => void ask(), 5 * 60 * 1000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [cliBridgeOnline, cliBridgeUrl, hasCanvaWaiting]);
  useEffect(() => {
    if (!canvaConnected || !inPcHours || !cliBridgeOnline || !cliBridgeUrl || activeDesignJobsRef.current.size > 0) return;
    if (pcStatus.autoQueuePaused) return;
    const pausedSet = new Set(pcStatus.pausedBrands ?? []);
    const eligibleRequests =
      pausedSet.size > 0
        ? designRequests.filter((r) => r.status === 'in_progress' || !pausedSet.has(r.brandId))
        : designRequests;
    const next = nextCanvaWaitingJob(eligibleRequests);
    if (!next) return;
    void processDesignRequestWithPc(next.id)
      .then((r) => showToast({ message: `Canva is connected: made "${r.title}".` }))
      .catch((err) => {
        if (!(err instanceof CanvaWaitError)) showToast({ message: err instanceof Error ? err.message : 'The Canva PC job failed.' });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvaConnected, inPcHours, designRequests, cliBridgeOnline, cliBridgeUrl, pcStatus.autoQueuePaused, pcStatus.pausedBrands]);
  useEffect(() => {
    if (!cliBridgeOnline || !cliBridgeUrl) return;
    for (const dr of designRequests) {
      if (dr.status !== 'in_progress' || !dr.jobId || activeDesignJobsRef.current.has(dr.id)) continue;
      // Fix 53 part 6: a queued PC job (pcj-…) is run and finished by the PC itself, not followed from here.
      if (dr.jobId.startsWith('pcj-')) continue;
      // Final review: a tab claimed it (app-…) but closed before the PC job started: after 5 minutes, hand it back.
      if (dr.jobId.startsWith('app-')) {
        if (Date.now() - (Date.parse(dr.jobStartedAt || '') || 0) > 5 * 60_000) {
          void setDesignRequestJob(dr, 'waiting_for_pc', undefined, dr.jobId).catch(() => undefined);
        }
        continue;
      }
      // Prevent two open browser tabs on the same PC from both resuming and double-uploading the same job.
      const claimStorageKey = `brand-studio:pc-resume:${dr.id}`;
      try {
        const lastClaim = Number(window.localStorage.getItem(claimStorageKey) || 0);
        if (lastClaim && Date.now() - lastClaim < 120_000) continue;
        window.localStorage.setItem(claimStorageKey, String(Date.now()));
      } catch {
        // ignore storage errors
      }
      void processDesignRequestWithPc(dr.id, undefined, { resume: true })
        .then((r) => showToast({ message: `Finished "${r.title}" on the PC.` }))
        .catch((err) => showToast({ message: err instanceof Error ? err.message : 'The Canva PC job failed.' }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designRequests, cliBridgeOnline, cliBridgeUrl]);

  async function setDesignRequestJob(
    reqItem: DesignRequest,
    status: 'waiting_for_pc' | 'waiting_for_canva' | 'in_progress',
    jobId?: string,
    fromJobId?: string,
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    setDesignRequests((prev) =>
      prev.map((d) => {
        if (d.id !== reqItem.id) return d;
        const { jobId: _oldJob, jobStartedAt: _oldStart, ...rest } = d;
        return status === 'in_progress' && jobId
          ? { ...rest, status, jobId, jobStartedAt: nowIso, updatedAt: nowIso }
          : { ...rest, status, updatedAt: nowIso };
      }),
    );
    if (isFirebaseConfigured) {
      await cloudUpdateDesignRequestStatus(reqItem.brandId, reqItem.id, status, jobId, fromJobId);
    }
  }

  async function processDesignRequestWithPc(
    requestId: string,
    onProgress?: (step: string) => void,
    runOpts?: { resume?: boolean },
  ): Promise<{ title: string }> {
    const reqItem = designRequests.find((d) => d.id === requestId);
    if (!reqItem) throw new Error('Design request not found.');
    const brand = brands.find((b) => b.id === reqItem.brandId);
    if (!brand) throw new Error('Brand not found for design request.');
    // Fix 40: one Canva job per request; a reload resumes the running one instead of starting a second.
    const resumeJob =
      runOpts?.resume && reqItem.status === 'in_progress' && reqItem.jobId
        ? { jobId: reqItem.jobId, startedAt: Date.parse(reqItem.jobStartedAt || '') || Date.now() }
        : undefined;
    if ((reqItem.status === 'in_progress' && !resumeJob) || activeDesignJobsRef.current.has(requestId)) {
      throw new Error('This design is already being made on the PC.');
    }
    activeDesignJobsRef.current.add(requestId);
    // Final review: claim the request on the server BEFORE starting the PC job (compare-and-set), so another tab
    // or the PC queue can never start the same design. Losing the claim changes nothing and starts nothing.
    let heldBy = resumeJob?.jobId;
    if (!resumeJob && isFirebaseConfigured) {
      const claimId = `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        await cloudUpdateDesignRequestStatus(reqItem.brandId, reqItem.id, 'in_progress', claimId);
      } catch (err) {
        activeDesignJobsRef.current.delete(requestId);
        throw err instanceof Error && /already being made/i.test(err.message) ? err : new Error('This design is already being made on the PC.');
      }
      heldBy = claimId;
    }
    try {

    const isArticleCoverReq = reqItem.kind === 'article_cover' || /^16:9 Canva Blog Cover:\s*/i.test(reqItem.topic);
    const articleTitle = reqItem.topic.replace(/^16:9 Canva Blog Cover:\s*/i, '').trim();
    const topicHint = reqItem.targetKeyword
      ? `${reqItem.topic} (${reqItem.format}; search keyword: ${reqItem.targetKeyword})`
      : reqItem.topic;
    let packRes: Awaited<ReturnType<typeof runLocalPluginPackJob>>;
    try {
      packRes = await runLocalPluginPackJob({
        brand,
        topicPrompt: topicHint,
        postCount: 1,
        scheduledAtOverride: reqItem.scheduledAt,
        captionsOverride: reqItem.captions,
        ...(reqItem.generatedBy ? { generatedByOverride: reqItem.generatedBy } : {}),
        audioCueOverride: reqItem.audioCue,
        onProgress,
        ...(isArticleCoverReq ? { coverOnly: true, articleTitle } : {}),
        onJobStarted: async (jobId) => {
          await setDesignRequestJob(reqItem, 'in_progress', jobId, heldBy);
          heldBy = jobId;
        },
        ...(resumeJob ? { resumeJob } : {}),
      });
    } catch (err) {
      if (err instanceof CanvaWaitError) {
        // Fix 53 part 5: no work was done. The design waits for Canva and runs once when Canva connects.
        setCanvaConnected(false);
        await setDesignRequestJob(reqItem, 'waiting_for_canva', undefined, heldBy).catch(() => undefined);
        if (isFirebaseConfigured) void cloudCanvaWaitingAlert(reqItem.brandId).catch(() => undefined);
      } else {
        await setDesignRequestJob(reqItem, 'waiting_for_pc', undefined, heldBy).catch(() => undefined);
      }
      throw err;
    }
    if (isArticleCoverReq && packRes.firstMediaUrl) {
      // Fix 42: attach by articleId; the title match is kept only for requests made before the id existed.
      // Fix 53: by id even when this browser has not loaded the article (the PC's daily article).
      const targetId = coverTargetArticleId(reqItem, articles);
      if (targetId) {
        updateArticle(targetId, { coverImageUrl: packRes.firstMediaUrl });
      }
    }
    const nowIso = new Date().toISOString();
    setDesignRequests((prev) =>
      prev.map((d) => {
        if (d.id !== requestId) return d;
        const { jobId: _j, jobStartedAt: _s, ...rest } = d;
        return { ...rest, status: 'completed', updatedAt: nowIso };
      }),
    );
    if (isFirebaseConfigured) {
      await cloudUpdateDesignRequestStatus(reqItem.brandId, reqItem.id, 'completed', undefined, heldBy);
    }
    return { title: packRes.firstTitle || reqItem.topic };
    } finally {
      activeDesignJobsRef.current.delete(requestId);
    }
  }

  async function dismissDesignRequest(requestId: string): Promise<void> {
    const reqItem = designRequests.find((d) => d.id === requestId);
    if (!reqItem) return;
    const nowIso = new Date().toISOString();
    setDesignRequests((prev) =>
      prev.map((d) => (d.id === requestId ? { ...d, status: 'failed', updatedAt: nowIso } : d)),
    );
    if (isFirebaseConfigured) {
      await cloudUpdateDesignRequestStatus(reqItem.brandId, reqItem.id, 'failed');
    }
  }

  async function autoGenerateCampaign(
    brandId: string,
    input: {
      topicPrompt?: string;
      postCount?: number;
      startAt?: string;
      includeArticle?: boolean;
      mode?: 'cli_bridge' | 'plugin_pack';
      referencePhotosDir?: string;
      onProgress?: (step: string) => void;
    },
  ): Promise<{ engine: string; postsCount: number; designRequestsCount?: number; articlesCount: number }> {
    const brand = brands.find((b) => b.id === brandId);
    if (!brand) throw new Error('Brand not found.');
    const count = Math.min(Math.max(Number(input.postCount) || 3, 1), 10);
    const includeArticle = input.includeArticle !== false;

    if (input.mode === 'plugin_pack') {
      const packRes = await runLocalPluginPackJob({
        brand,
        topicPrompt: input.topicPrompt || '',
        postCount: count,
        includeArticle,
        referencePhotosDir: input.referencePhotosDir,
        onProgress: input.onProgress,
      });
      return {
        engine: `plugin_pack:${packRes.provider}`,
        postsCount: packRes.postsCount,
        articlesCount: packRes.articlesCount,
      };
    }

    if (input.mode === 'cli_bridge') {
      if (!cliBridgeOnline || !cliBridgeUrl) {
        void reportBridgeOffline(brandId, 'auto-generate posts and an article').catch(() => undefined);
        throw new Error("The CLI Bridge is offline. It starts by itself when the owner's PC is logged in; ask the owner to turn the PC on.");
      }
      const res = await fetch(`${cliBridgeUrl.replace(/\/$/, '')}/auto-generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: cliBridgePreferredProvider === 'auto' ? undefined : cliBridgePreferredProvider,
          brandId: brand.id,
          brandName: brand.name,
          industry: brand.industryLabel,
          website: brand.website,
          cta: brand.cta,
          topicPrompt: input.topicPrompt || '',
          postCount: count,
          includeArticle,
          reelAudioMode: brand.creative.rulebook.reels.audioMode,
          bannedPhrases: brand.creative.bannedPhrases,
          maxHashtags: brand.creative.rulebook.posts.maxHashtags,
          minWords: brand.creative.rulebook.articles.minWords,
          colors: brandColors(brand),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        provider?: string;
        packDir?: string;
        visualFiles?: CliVisualFile[];
        posts?: {
          title?: string;
          format?: SocialFormat;
          instagramCaption?: string;
          facebookText?: string;
          linkedinText?: string;
          manualMusicCue?: string;
        }[];
        article?: { title?: string; kind?: string; targetKeyword?: string; secondaryKeywords?: string[]; markdown?: string } | null;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'CLI Bridge campaign auto-generation failed.');
      }
      const items = data.posts ?? [];
      const times = brand.creative.rulebook.schedule.exactTimes.length
        ? brand.creative.rulebook.schedule.exactTimes
        : ['11:30', '19:00'];
      const baseMs = input.startAt && Number.isFinite(Date.parse(input.startAt)) ? Date.parse(input.startAt) : Date.now() + 86_400_000;
      const nowIso = new Date().toISOString();
      const createdReqs: DesignRequest[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const fmt: SocialFormat =
          item.format && ['feed', 'carousel', 'reel', 'story'].includes(item.format) ? item.format : 'carousel';
        const needsManual = shouldRouteToManualQueue({ format: fmt, requiresManualPost: false }, brand);
        const scheduledAt =
          i === 0 && input.startAt
            ? input.startAt
            : toIstIsoString(`${new Date(baseMs + i * 86_400_000).toISOString().slice(0, 10)}T${times[i % times.length]}`);
        const reqItem: DesignRequest = {
          id: `dr-cli-${Date.now().toString(36)}-${i}`,
          brandId: brand.id,
          topic: (item.title || `${input.topicPrompt || brand.name} #${i + 1}`).trim(),
          format: fmt,
          targetKeyword: (input.topicPrompt || brand.name).trim(),
          ...(fmt === 'reel' && needsManual
            ? { audioCue: item.manualMusicCue?.trim() || 'Trending Instagram Reels audio (attach before publishing)' }
            : {}),
          captions: {
            instagramCaption: item.instagramCaption || '',
            facebookText: item.facebookText || item.instagramCaption || '',
            linkedinText: item.linkedinText || item.instagramCaption || '',
          },
          status: 'waiting_for_pc',
          scheduledAt,
          source: 'auto_generate',
          ...(cleanMadeByTool(data.provider) ? { generatedBy: cleanMadeByTool(data.provider) } : {}),
          createdBy: currentUser.uid,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        createdReqs.push(reqItem);
        if (isFirebaseConfigured) {
          await cloudCreateDesignRequest(reqItem);
        }
      }
      if (createdReqs.length) {
        setDesignRequests((prev) => [...createdReqs, ...prev]);
      }
      let artCount = 0;
      if (includeArticle && data.article?.title && data.article?.markdown) {
        const { markdown: enrichedMarkdown, motionVisuals: autoMotions } = await uploadCliVisualFilesToArticleMarkdown(
          brand,
          data.packDir,
          data.article.markdown,
          data.visualFiles,
          `${data.article.title} ${data.article.targetKeyword || ''}`,
        );
        createArticle({
          brandId: brand.id,
          title: data.article.title.trim(),
          slug: toSlug(data.article.title),
          kind: data.article.kind || 'buying guide',
          targetKeyword: data.article.targetKeyword || data.article.title,
          secondaryKeywords: data.article.secondaryKeywords ?? [],
          researchSources: brand.website ? [{ url: brand.website, quote: `${brand.name} reference` }] : [],
          markdown: enrichedMarkdown,
          ...(autoMotions.length ? { motionVisuals: autoMotions } : {}),
          ...(cleanMadeByTool(data.provider) ? { generatedBy: cleanMadeByTool(data.provider) } : {}),
          status: 'proposed',
          rulebookVersion: brand.creative.rulebook.version,
        });
        artCount = 1;
      }
      return {
        engine: `cli:${data.provider || 'local'}`,
        postsCount: 0,
        designRequestsCount: createdReqs.length,
        articlesCount: artCount,
      };
    }

    // Fix 53: no cloud writing and no template text. Only the CLI Bridge or the plugin pack write content.
    throw new Error('Choose the Local CLI Bridge or the plugin pack: cloud writing was removed.');
  }

  async function draftArticleWithCliVisuals(
    brandId: string,
    input: { title: string; kind?: string; targetKeyword?: string; queueCanvaCover?: boolean },
  ) {
    const brand = brands.find((b) => b.id === brandId);
    if (!brand) throw new Error('Brand not found.');
    if (!cliBridgeOnline || !cliBridgeUrl) {
      throw new Error('Local CLI Bridge is offline. Start npm run cli-bridge on your PC first.');
    }
    const base = cliBridgeUrl.replace(/\/$/, '');
    const res = await fetch(`${base}/draft-article`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: cliBridgePreferredProvider === 'auto' ? undefined : cliBridgePreferredProvider,
        brandId: brand.id,
        brandName: brand.name,
        industry: brand.industryLabel,
        website: brand.website,
        title: input.title,
        kind: input.kind || 'career roadmap',
        targetKeyword: input.targetKeyword || input.title,
        minWords: brand.creative.rulebook.articles.minWords,
        maxWords: brand.creative.rulebook.articles.maxWords,
        colors: brandColors(brand),
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      provider?: string;
      packDir?: string;
      markdown?: string;
      secondaryKeywords?: string[];
      visualFiles?: CliVisualFile[];
      visualsError?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.markdown) {
      throw new Error(data.error || 'CLI Bridge failed to draft article.');
    }
    const { markdown, uploadedCount, motionVisuals } = await uploadCliVisualFilesToArticleMarkdown(
      brand,
      data.packDir,
      data.markdown,
      data.visualFiles,
      `${input.title} ${input.targetKeyword || ''}`,
    );
    if (input.queueCanvaCover) {
      await queueArticleCanvaCover(brand.id, {
        title: input.title,
        targetKeyword: input.targetKeyword || input.title,
      });
    }
    return {
      provider: data.provider || 'local',
      markdown,
      secondaryKeywords: data.secondaryKeywords ?? [],
      uploadedGraphsCount: uploadedCount,
      motionVisuals,
      ...(data.visualsError ? { visualsError: data.visualsError } : {}),
    };
  }

  async function queueArticleCanvaCover(
    brandId: string,
    input: { title: string; targetKeyword?: string; articleId?: string },
  ): Promise<{ queued: boolean; requestId: string }> {
    const brand = brands.find((b) => b.id === brandId);
    if (!brand) throw new Error('Brand not found.');
    // Waiting, waiting for Canva, or running: never overwrite it (a cover queued while drafting counts by title).
    const existing = existingCoverRequest({ id: input.articleId || '', brandId: brand.id, title: input.title }, designRequestsRef.current);
    if (existing) {
      return { queued: false, requestId: existing.id };
    }
    // Fix 42: a cover-only request tied to its article by id (no captions: it never becomes a social post).
    const reqItem: DesignRequest = articleCoverRequest(
      brand,
      { id: input.articleId, title: input.title, targetKeyword: input.targetKeyword },
      currentUser.uid,
      new Date().toISOString(),
    );
    // Seen at once by the next check, before React re-renders (owner 2026-12-14: two jobs for one article).
    designRequestsRef.current = [reqItem, ...designRequestsRef.current];
    if (isFirebaseConfigured) {
      await cloudCreateDesignRequest(reqItem);
    }
    setDesignRequests((prev) => [reqItem, ...prev]);
    return { queued: true, requestId: reqItem.id };
  }

  async function illustrateArticleWithPlugin(
    brandId: string,
    input: {
      articleId?: string;
      title: string;
      targetKeyword?: string;
      markdown: string;
      queueCanvaCover?: boolean;
    },
  ): Promise<{
    provider: string;
    markdown: string;
    uploadedGraphsCount: number;
    motionVisuals: ArticleMotionVisual[];
    queuedCanvaCover: boolean;
  }> {
    const brand = brands.find((b) => b.id === brandId);
    if (!brand) throw new Error('Brand not found.');
    if (!cliBridgeOnline || !cliBridgeUrl) {
      throw new Error('Local CLI Bridge is offline. Start npm run cli-bridge on your PC first.');
    }
    const base = cliBridgeUrl.replace(/\/$/, '');
    const res = await fetch(`${base}/illustrate-article`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: cliBridgePreferredProvider === 'auto' ? undefined : cliBridgePreferredProvider,
        brandId: brand.id,
        brandName: brand.name,
        industry: brand.industryLabel,
        website: brand.website,
        title: input.title,
        targetKeyword: input.targetKeyword || input.title,
        markdown: input.markdown,
        colors: brandColors(brand),
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      provider?: string;
      packDir?: string;
      visualFiles?: CliVisualFile[];
      error?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'CLI Bridge failed to illustrate article.');
    }
    const { markdown, uploadedCount, motionVisuals: newMotions } = await uploadCliVisualFilesToArticleMarkdown(
      brand,
      data.packDir,
      input.markdown,
      data.visualFiles,
      `${input.title} ${input.targetKeyword || ''}`,
    );
    // Keep the earlier visuals still in the text, then add the new ones.
    const prevMotions = input.articleId ? articles.find((a) => a.id === input.articleId)?.motionVisuals ?? [] : [];
    const motionVisuals = [...prevMotions.filter((v) => markdown.includes(v.gif)), ...newMotions];
    if (input.articleId && uploadedCount > 0) {
      updateArticle(input.articleId, { markdown, motionVisuals });
    }
    let queuedCanvaCover = false;
    if (input.queueCanvaCover) {
      const q = await queueArticleCanvaCover(brand.id, {
        title: input.title,
        targetKeyword: input.targetKeyword || input.title,
        ...(input.articleId ? { articleId: input.articleId } : {}),
      });
      queuedCanvaCover = q.queued;
    }
    return {
      provider: data.provider || 'plugin',
      markdown,
      uploadedGraphsCount: uploadedCount,
      motionVisuals,
      queuedCanvaCover,
    };
  }

  async function upsertUser(
    input: Omit<UserProfile, 'uid' | 'createdAt'> & { uid?: string },
  ): Promise<{ passwordSetupLink?: string }> {
    const now = new Date().toISOString();
    if (isFirebaseConfigured) {
      setCloudError(null);
      const res = await cloudUpsertUser({
        uid: input.uid,
        email: input.email,
        displayName: input.displayName,
        globalRole: input.globalRole ?? null,
        brandRoles: input.brandRoles,
        status: input.status,
      });
      return { passwordSetupLink: res.passwordSetupLink };
    }
    if (input.uid) {
      setUsers((prev) => prev.map((u) => (u.uid === input.uid ? { ...u, ...input } : u)));
      return {};
    }
    const created: UserProfile = {
      uid: `u-${Date.now().toString(36)}`,
      email: input.email,
      displayName: input.displayName,
      globalRole: input.globalRole,
      brandRoles: input.brandRoles,
      status: input.status,
      createdAt: now,
    };
    setUsers((prev) => [...prev, created]);
    return {};
  }

  async function generateMemberInviteLink(email: string): Promise<string> {
    if (isFirebaseConfigured) {
      return cloudGenerateInviteLink(email);
    }
    return `${window.location.origin}/?invite=${encodeURIComponent(email)}`;
  }

  function splitMarkers(raw: string[] | string | undefined, fallback: string[]): string[] {
    if (Array.isArray(raw)) return raw.map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (typeof raw === 'string') {
      return raw
        .split(/[\n,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    }
    return fallback;
  }

  async function saveWhatsAppConfig(
    brandId: string,
    input: Parameters<StudioContextValue['saveWhatsAppConfig']>[1],
  ): Promise<{ whatsapp: BrandWhatsAppConfig; verifyToken?: string }> {
    if (isFirebaseConfigured) {
      const res = await cloudSaveWhatsAppConfig(brandId, input);
      setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, whatsapp: res.whatsapp } : b)));
      return res;
    }
    const existing = brands.find((b) => b.id === brandId)?.whatsapp;
    const whatsapp: BrandWhatsAppConfig = {
      ...existing,
      mode: input.mode,
      personalFilter: input.personalFilter !== undefined ? input.personalFilter : existing?.personalFilter !== false,
      businessMarkers: {
        enquiry: splitMarkers(input.enquiryMarkers, existing?.businessMarkers?.enquiry ?? ['enq', 'enquiry']),
        student: splitMarkers(
          input.studentMarkers,
          existing?.businessMarkers?.student ?? ['student', 'citylight', 'city light', 'vesu', 'pal'],
        ),
      },
      ...(input.labelTitles ? { labelTitles: input.labelTitles } : existing?.labelTitles ? { labelTitles: existing.labelTitles } : {}),
      ...(input.enquiryKeywords !== undefined
        ? { enquiryKeywords: splitMarkers(input.enquiryKeywords, []) }
        : existing?.enquiryKeywords
          ? { enquiryKeywords: existing.enquiryKeywords }
          : {}),
      ...(input.marketingKeywords !== undefined
        ? { marketingKeywords: splitMarkers(input.marketingKeywords, []) }
        : existing?.marketingKeywords
          ? { marketingKeywords: existing.marketingKeywords }
          : {}),
      blockedPhones: splitMarkers(input.blockedPhones, existing?.blockedPhones ?? []),
      ...(input.linkedScannerPhone !== undefined ? { linkedScannerPhone: input.linkedScannerPhone } : {}),
      ...(input.phoneNumberId !== undefined ? { phoneNumberId: input.phoneNumberId } : {}),
      ...(input.wabaId !== undefined ? { wabaId: input.wabaId } : {}),
      ...(input.displayPhone !== undefined ? { displayPhone: input.displayPhone } : {}),
      configured: input.clearAccessToken
        ? false
        : Boolean(input.accessToken?.trim()) || Boolean(existing?.configured),
      ...(input.accessToken?.trim()
        ? { lastFour: input.accessToken.trim().slice(-4) }
        : input.clearAccessToken
          ? { lastFour: undefined }
          : {}),
      ...(input.verifyToken?.trim() ? { verifyTokenLastFour: input.verifyToken.trim().slice(-4) } : {}),
      appSecretConfigured: input.clearAppSecret
        ? false
        : Boolean(input.appSecret?.trim()) || Boolean(existing?.appSecretConfigured),
      chatbotMode: input.chatbotMode ?? existing?.chatbotMode ?? 'draft_only',
      factSheet: input.factSheet ?? existing?.factSheet ?? '',
      workingHoursStart: input.workingHoursStart ?? existing?.workingHoursStart ?? '09:00',
      workingHoursEnd: input.workingHoursEnd ?? existing?.workingHoursEnd ?? '20:00',
      afterHoursMessage: input.afterHoursMessage ?? existing?.afterHoursMessage ?? '',
      dailyCap: input.dailyCap ?? existing?.dailyCap ?? 150,
      autoReplyCooldownHours: input.autoReplyCooldownHours ?? existing?.autoReplyCooldownHours ?? 4,
      messagesPerChat: input.messagesPerChat ?? existing?.messagesPerChat ?? 10,
      maxChatsPerSync: input.maxChatsPerSync ?? existing?.maxChatsPerSync ?? 250,
      includeMedia: input.includeMedia !== undefined ? input.includeMedia : Boolean(existing?.includeMedia),
      ...(input.followUpTemplates ? { followUpTemplates: input.followUpTemplates } : existing?.followUpTemplates ? { followUpTemplates: existing.followUpTemplates } : {}),
      updatedAt: new Date().toISOString(),
    };
    setBrands((prev) => prev.map((b) => (b.id === brandId ? { ...b, whatsapp } : b)));
    return { whatsapp };
  }

  async function generateWhatsAppScannerReport(
    brandId: string,
    input: Parameters<StudioContextValue['generateWhatsAppScannerReport']>[1],
  ): Promise<{ report: WhatsAppActionReport; syncedEnquiries: number }> {
    if (isFirebaseConfigured) {
      return cloudGenerateWhatsAppScannerReport(brandId, input);
    }
    const brand = brands.find((b) => b.id === brandId);
    const report = buildScannerActionReportFallback({
      brandId,
      brandName: brand?.name ?? brandId,
      website: brand?.website,
      chats: input.chats,
      sourceType: input.sourceType ?? 'uploaded_chats',
      cfg: brand?.whatsapp,
    });
    return { report, syncedEnquiries: 0 };
  }

  async function sendWhatsAppReply(brandId: string, chatId: string, text: string): Promise<{ waMessageId: string }> {
    if (isFirebaseConfigured) {
      return cloudSendWhatsAppReply(brandId, chatId, text);
    }
    return { waMessageId: `demo-${Date.now().toString(36)}` };
  }

  async function approveWhatsAppDraft(
    brandId: string,
    outboxId: string,
    text?: string,
  ): Promise<{ waMessageId: string }> {
    if (isFirebaseConfigured) {
      return cloudApproveWhatsAppDraft(brandId, outboxId, text);
    }
    return { waMessageId: `demo-${Date.now().toString(36)}` };
  }

  async function discardWhatsAppDraft(brandId: string, outboxId: string): Promise<void> {
    if (isFirebaseConfigured) {
      await cloudDiscardWhatsAppDraft(brandId, outboxId);
    }
  }

  async function markWhatsAppDone(brandId: string, chatId: string, status: 'open' | 'done'): Promise<void> {
    if (isFirebaseConfigured) {
      await cloudMarkWhatsAppDone(brandId, chatId, status);
    }
  }

  async function clearWhatsAppData(brandId: string, chatId?: string): Promise<void> {
    if (isFirebaseConfigured) {
      await cloudClearWhatsAppData(brandId, chatId);
    }
  }

  async function startWhatsAppCloudScanner(
    brandId: string,
    opts?: string | { pairingPhone?: string; accountId?: string; label?: string },
  ): Promise<WhatsAppSessionState> {
    if (isFirebaseConfigured) {
      const s = await cloudStartWhatsAppCloudScanner(brandId, opts);
      setBrands((prev) =>
        prev.map((b) =>
          b.id === brandId
            ? {
                ...b,
                whatsapp: {
                  ...(b.whatsapp ?? { mode: 'scanner_readonly' }),
                  mode: 'scanner_readonly',
                  configured: true,
                  scannerState: s.state,
                },
              }
            : b,
        ),
      );
      return s;
    }
    return {
      brandId,
      state: 'offline',
      lastError: 'Cloud QR Scanner runs against live Firebase Cloud Run.',
      updatedAt: new Date().toISOString(),
    };
  }

  async function getWhatsAppScannerStatus(brandId: string, accountId?: string): Promise<WhatsAppSessionState> {
    if (isFirebaseConfigured) {
      return cloudGetWhatsAppScannerStatus(brandId, accountId);
    }
    return { brandId, state: 'idle', updatedAt: new Date().toISOString() };
  }

  async function logoutWhatsAppScanner(brandId: string, accountId?: string): Promise<WhatsAppSessionState> {
    if (isFirebaseConfigured) {
      return cloudLogoutWhatsAppScanner(brandId, accountId);
    }
    return { brandId, state: 'idle', updatedAt: new Date().toISOString() };
  }

  async function deleteWhatsAppAccount(brandId: string, accountId: string): Promise<void> {
    if (isFirebaseConfigured) {
      await cloudDeleteWhatsAppAccount(brandId, accountId);
    }
  }

  async function syncWhatsAppScannerReport(
    brandId: string,
    input?: {
      sinceDays?: number;
      syncEnquiries?: boolean;
      accountId?: string;
      force?: boolean;
      messagesPerChat?: 1 | 5 | 10 | 20;
      maxChatsPerSync?: number;
      includeMedia?: boolean;
    },
  ): Promise<{ report: WhatsAppActionReport; syncedEnquiries: number; scannerLinked?: boolean }> {
    if (isFirebaseConfigured) {
      return cloudSyncWhatsAppScannerReport(brandId, input);
    }
    const brand = brands.find((b) => b.id === brandId);
    const report = buildScannerActionReportFallback({
      brandId,
      brandName: brand?.name ?? brandId,
      website: brand?.website,
      chats: [],
      cfg: brand?.whatsapp,
      sourceType: 'cloud_sync',
    });
    return { report, syncedEnquiries: 0 };
  }

  async function updateWhatsAppThread(
    brandId: string,
    chatId: string,
    patch: {
      stage?: string;
      customerType?: string;
      nextFollowUpAt?: string;
      notes?: string;
      status?: 'open' | 'done';
      isSavedEnq?: boolean;
      label?:
        | 'new'
        | 'enquiry'
        | 'inquiry'
        | 'follow_up_1'
        | 'follow_up_2'
        | 'follow_up_3'
        | 'marketing'
        | 'personal'
        | 'other'
        | 'student';
      manualCategory?: boolean;
      followUpStep?: 1 | 2 | 3 | 4;
    },
  ): Promise<void> {
    if (isFirebaseConfigured) {
      await cloudUpdateWhatsAppThread(brandId, chatId, patch);
    }
  }

  async function getWhatsAppMcpToken(
    brandId: string,
  ): Promise<{ hasMcpToken: boolean; mcpToken: string | null; mcpTokenLastFour: string | null }> {
    if (isFirebaseConfigured) {
      return cloudGetWhatsAppMcpToken(brandId);
    }
    return { hasMcpToken: false, mcpToken: null, mcpTokenLastFour: null };
  }

  async function rotateWhatsAppMcpToken(brandId: string): Promise<{ mcpToken: string; mcpTokenLastFour: string }> {
    if (isFirebaseConfigured) {
      const res = await cloudRotateWhatsAppMcpToken(brandId);
      setBrands((prev) =>
        prev.map((b) =>
          b.id === brandId
            ? {
                ...b,
                whatsapp: {
                  ...(b.whatsapp ?? { mode: 'none' }),
                  hasMcpToken: true,
                  mcpTokenLastFour: res.mcpTokenLastFour,
                },
              }
            : b,
        ),
      );
      return res;
    }
    const demoTok = `bs_mcp_demo_${brandId}_local123456`;
    return { mcpToken: demoTok, mcpTokenLastFour: demoTok.slice(-4) };
  }

  function resetLocalDemo() {
    const fresh = defaultState();
    setUsers(fresh.users);
    setCurrentUid(fresh.currentUid);
    setBrands(fresh.brands);
    setActiveBrandId(fresh.activeBrandId);
    setConnections(fresh.connections);
    setPosts(fresh.posts);
    setArticles(fresh.articles);
    setTrackedLinks(fresh.trackedLinks);
    setEnquiries(fresh.enquiries);
    setFestivals(fresh.festivals);
    setReportSnapshots(fresh.reportSnapshots);
    window.localStorage.removeItem(STORAGE_KEY);
  }

  return (
    <StudioContext.Provider
      value={{
        currentUser,
        users,
        visibleBrands,
        allBrands: brands,
        activeBrandId: resolvedBrandId,
        activeBrand,
        activeBrandRole,
        connections,
        posts: visiblePosts,
        articles: visibleArticles,
        trackedLinks: visibleLinks,
        enquiries: visibleEnquiries,
        festivals: visibleFestivals,
        reportSnapshots: visibleReportSnapshots,
        activeTab,
        settingsSection,
        showHelpIcons,
        toast,
        cliBridgeOnline,
        pcOnline,
        pcStatus,
        savePcQueueConfig,
        queuePcJob,
        cliBridgeUrl,
        cliBridgeProvider,
        cliBridgeAvailableProviders,
        cliBridgePreferredProvider,
        setCliBridgeUrl,
        setCliBridgePreferredProvider,
        checkCliBridge,
        firebaseReady: isFirebaseConfigured,
        authStatus,
        cloudUserMeta: { email: fbUser?.email ?? undefined, uid: fbUser?.uid ?? undefined },
        cloudError,
        clearCloudError: () => setCloudError(null),
        editingPostId,
        setActiveTab,
        customerSection,
        setCustomerSection,
        setSettingsSection,
        setShowHelpIcons,
        showToast,
        dismissToast,
        setActiveBrandId,
        switchDemoUser,
        can,
        uploadMedia,
        signOutCloud,
        bootstrapFirstAdmin,
        seedStarterWorkspace,
        addBrand,
        updateBrand,
        saveBrandPatch,
        connectSocial,
        disconnectSocial,
        createPost,
        startEditingPost,
        clearEditingPost,
        updatePost,
        approvePost,
        publishPostNow,
        resolveStartedPlatform,
        markManualPosted,
        toggleFbGroupShare,
        skipPost,
        restorePost,
        recycleWinnerPost,
        createArticle,
        updateArticle,
        approveArticle,
        publishArticleToSite,
        syndicateArticle,
        checkArticleLive,
        saveSyndicationConfig,
        startSyndicationOAuth,
        reportBridgeOffline,
        connectPcWriter,
        generateDailyPost,
        testDmPermissions,
        triggerGithubCrosspost,
        saveCmsConfig,
        addSyndicationLink,
        createTrackedLink,
        toggleTrackedLinkInBio,
        recordTrackedClick,
        addEnquiry,
        updateEnquiryStatus,
        addFestivalEvent,
        importShopifyArrival,
        saveShopifyWebhook,
        syncBrandInsights,
        generateMonthlyReport,
        saveReportEmailConfig,
        testMailConfig,
        listMailData,
        upsertSubscribers,
        toggleSubscriberStatus,
        sendNewsletterCampaign,
        savePaidAnalyticsConfig,
        loadPaidAnalyticsReports,
        runTrackingAudit,
        syncPaidAnalytics,
        saveGoogleWorkspaceConfig,
        provisionGoogleSheet,
        disconnectGoogleWorkspace,
        syncBrandToGoogleSheets,
        backupBrandMediaToGoogleDrive,
        designRequests,
        autoGenerateCampaign,
        draftArticleWithCliVisuals,
        illustrateArticleWithPlugin,
        queueArticleCanvaCover,
        autoRunLocalPosterOnPublish,
        setAutoRunLocalPosterOnPublish,
        triggerLocalArticlePoster,
        deletePost,
        deleteArticle,
        syncArticleStats,
        emailArticleCrossPostReport,
        processDesignRequestWithPc,
        dismissDesignRequest,
        upsertUser,
        generateMemberInviteLink,
        saveWhatsAppConfig,
        generateWhatsAppScannerReport,
        sendWhatsAppReply,
        approveWhatsAppDraft,
        discardWhatsAppDraft,
        markWhatsAppDone,
        clearWhatsAppData,
        startWhatsAppCloudScanner,
        getWhatsAppScannerStatus,
        logoutWhatsAppScanner,
        deleteWhatsAppAccount,
        syncWhatsAppScannerReport,
        updateWhatsAppThread,
        getWhatsAppMcpToken,
        rotateWhatsAppMcpToken,
        resetLocalDemo,
      }}
    >
      {children}
    </StudioContext.Provider>
  );
}

export function useStudio() {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio must be used inside StudioProvider');
  return ctx;
}
