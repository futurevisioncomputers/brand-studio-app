export type GlobalRole = 'admin' | 'manager';
export type BrandScopedRole = 'manager' | 'brand_manager' | 'poster';
export type UserRole = GlobalRole | BrandScopedRole;

export type UserStatus = 'active' | 'invited' | 'disabled';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  /** Optional global role: 'admin' sees/manages everything; 'manager' manages all brands cleanly. */
  globalRole?: GlobalRole | null;
  /** Per-brand role assignment used when globalRole is null (e.g. brand_manager on A, poster on B). */
  brandRoles: Record<string, BrandScopedRole>;
  status: UserStatus;
  createdAt: string;
}

export type SocialPlatform =
  | 'instagram'
  | 'linkedin'
  | 'facebook'
  | 'pinterest'
  | 'youtube'
  | 'google_business'
  | 'threads'
  | 'bluesky';
export const SOCIAL_PLATFORMS: SocialPlatform[] = [
  'instagram',
  'linkedin',
  'facebook',
  'pinterest',
  'youtube',
  'google_business',
  'threads',
  'bluesky',
];

export interface CommentDmRule {
  id: string;
  keyword: string;
  replyDmText: string;
  trackedLinkCode?: string;
  commentReplyText?: string;
  active: boolean;
}

export type DayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
export const DAYS_OF_WEEK: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export type SocialFormat = 'feed' | 'carousel' | 'story' | 'reel';
export type SocialPostStatus =
  | 'pending'
  | 'scheduled'
  | 'manual_queue'
  | 'posting'
  | 'posted'
  | 'partial'
  | 'failed'
  | 'skipped';

export type DesignToolType = 'canva' | 'product_frame' | 'figma' | 'video_studio';
export type ColorMode = 'rotating_looks' | 'fixed_palette';
export type IndustryInterest =
  | 'interest-edtech-career'
  | 'interest-fashion-ethnic'
  | 'interest-local-retail-d2c'
  | 'interest-b2b-tech-services';

export type WebsiteCmsType = 'none' | 'nerdit_firestore' | 'github_pages' | 'shopify_blog' | 'wordpress_rest' | 'custom_webhook';
export type ArticleSyndicationTarget =
  | 'hashnode'
  | 'devto'
  | 'medium'
  | 'wordpress'
  | 'blogger'
  | 'tumblr'
  | 'telegraph'
  | 'gist'
  | 'linkedin'
  | 'pinterest';

export const ARTICLE_SYNDICATION_TARGETS: ArticleSyndicationTarget[] = [
  'hashnode',
  'devto',
  'wordpress',
  'blogger',
  'tumblr',
  'telegraph',
  'gist',
  'medium',
  'linkedin',
  'pinterest',
];

export interface SyndicationTargetSummary {
  target: ArticleSyndicationTarget;
  configured: boolean;
  mode: 'api' | 'browser_import';
  autoPostOnPublish?: boolean;
  accountLabel?: string;
  lastFour?: string;
  detailLabel?: string;
  /** Fix 52: the shared account for this site, or this brand's own. */
  account?: 'shared' | 'own';
  updatedAt?: string;
}

export type RuleSeverity = 'hard' | 'soft';

export interface ChecklistItem {
  id: string;
  text: string;
  severity: RuleSeverity;
}

export interface AutoCheckRule {
  id: string;
  label: string;
  severity: RuleSeverity;
  enabled: boolean;
}

export interface PlatformRulebook {
  enabled: boolean;
  maxCaptionChars?: number;
  exactTimes?: string[];
  autoChecks: AutoCheckRule[];
  manualChecklist: ChecklistItem[];
}

export interface BrandRulebook {
  version: number;
  updatedAt: string;
  updatedBy?: string;
  posts: {
    aspectRatio: '4:5' | '1:1';
    requireLogo: boolean;
    requireFooter: boolean;
    maxHashtags: number;
    autoChecks: AutoCheckRule[];
    manualChecklist: ChecklistItem[];
  };
  reels: {
    aspectRatio: '9:16';
    maxSeconds: number;
    audioMode: 'manual_instagram_music' | 'royalty_free_mux' | 'voiceover';
    hookWindowSeconds: number;
    autoChecks: AutoCheckRule[];
    manualChecklist: ChecklistItem[];
  };
  stories: {
    aspectRatio: '9:16';
    safeZoneNote: string;
    ctaLabel: string;
    autoChecks: AutoCheckRule[];
    manualChecklist: ChecklistItem[];
  };
  articles: {
    minWords: number;
    maxWords: number;
    requireSources: boolean;
    requireCanonical: boolean;
    autoChecks: AutoCheckRule[];
    manualChecklist: ChecklistItem[];
  };
  platforms: Partial<Record<SocialPlatform, PlatformRulebook>>;
  schedule: {
    timezone: string;
    exactTimes: string[];
    maxPostsPerDay: number;
    festivalExtraSlots: number;
    closedDays: DayOfWeek[];
    minGapHours: number;
  };
}

export interface BrandCreativeProfile {
  designTool: DesignToolType;
  videoTool?: 'invideo' | 'ffmpeg_bridge' | 'canva';
  colorMode: ColorMode;
  primaryColor: string;
  accentColor: string;
  backgroundColor: string;
  headingFont: string;
  bodyFont: string;
  designStyle: string;
  allowAiProductImages: boolean;
  bannedPhrases: string[];
  interestSkill: IndustryInterest;
  platformSkills: ('instagram-growth-craft' | 'facebook-community-craft' | 'linkedin-authority-craft')[];
  rulebook: BrandRulebook;
}

export interface MonthlyPackage {
  postsTarget: number;
  reelsTarget: number;
  articlesTarget: number;
}

export interface LinkInBioItem {
  id: string;
  title: string;
  tag?: string;
  priceLabel?: string;
  url?: string;
  whatsappText?: string;
}

export interface LinkInBioConfig {
  published?: boolean;
  headline: string;
  bio: string;
  whatsappCtaLabel: string;
  items: LinkInBioItem[];
}

export interface FacebookGroupTarget {
  id: string;
  name: string;
  url: string;
  note?: string;
}

export interface FacebookGroupShareLog {
  groupId: string;
  groupName: string;
  sharedAt: string;
  sharedBy: string;
}

export interface BrandProfile {
  id: string;
  name: string;
  slug: string;
  industryLabel: string;
  website: string;
  handle: string;
  cta: string;
  branches?: string;
  whatsappNumber?: string;
  locations?: string[];
  leadKeywords: string[];
  monthlyPackage: MonthlyPackage;
  linkInBio: LinkInBioConfig;
  logoLightUrl?: string;
  logoDarkUrl?: string;
  creative: BrandCreativeProfile;
  websiteCms: {
    type: WebsiteCmsType;
    endpointUrl?: string;
    autoCanonical: boolean;
    configured?: boolean;
    lastFour?: string;
    detailLabel?: string;
  };
  /** Weekly manual Google Business Profile checklist completion per branch/location until GBP API opens. */
  gbpChecklist?: Record<string, string[]>;
  /** Curated Facebook Groups for the manual Safe Share Queue (Meta deprecated the Groups API in 2024). */
  facebookGroups?: FacebookGroupTarget[];
  shopifyIntegration?: {
    connected: boolean;
    lastFour?: string;
    shopDomain?: string;
    updatedAt?: string;
  };
  articleTargets: ArticleSyndicationTarget[];
  /** True for a brand that teaches or sells tech (Dev.to, Hashnode, Gist). Unset: NERDIT and Future Vision only. */
  techBrand?: boolean;
  /** When true, publishing an article to the website automatically cross-posts to enabled API syndication targets. */
  autoCrossPostOnPublish?: boolean;
  /** Public-safe non-secret summary of each configured syndication connector. */
  syndicationTargets?: Partial<Record<ArticleSyndicationTarget, SyndicationTargetSummary>>;
  /** Optional IndexNow key used to notify Bing/Yandex/AI engines instantly on article publish. */
  indexNowKey?: string;
  /** When true, the existing daily scheduler creates 1 fresh SEO article per day as `proposed` for approval. */
  autoGenerateDailyArticle?: boolean;
  /** Preferred IST publish slot (HH:mm) assigned to daily auto-generated articles awaiting approval. */
  dailyArticleTimeIst?: string;
  /** IST date (YYYY-MM-DD) of the last "today's article was not written" mail (fix 53, once per brand per day). */
  bridgeOfflineMailSentAt?: string;
  /** IST date of the last "someone tried to write while the CLI Bridge was offline" mail (fix 53). */
  bridgeOfflineAlertSentAt?: string;
  /** Fix 53: what the PC daily writer reported today (IST day key), counted in the 13:00 IST offline mail. */
  dailyWriterFailure?: {
    day: string;
    count: number;
    error: string;
    /** The PC's AI tool for the last error (gemini, claude, codex); absent from older PC writers. */
    tool?: string;
    /** Where it failed: the AI tool writing or Brand Studio saving; absent from older PC writers. */
    stage?: 'write' | 'save';
  };
  /** Rotating topic queue used by the daily auto-article generator (never repeats recent topics). */
  dailyArticleTopics?: string[];
  /** When true, the daily scheduler also prepares 1 daily social post queued as `pending` for Manager approval. */
  autoGenerateDailyPosts?: boolean;
  /** Preferred IST publish slot (HH:mm) assigned to daily auto-generated social posts. */
  dailyPostTimeIst?: string;
  /** Rotating topic queue used by the daily auto-post generator. */
  dailyPostTopics?: string[];
  /** Optional GitHub Actions repo (`owner/repo`) handling headless browser/cloud cross-posting. */
  githubActionsRepo?: string;
  /** Default template dropped as first comment when moving tracked links out of main captions. */
  defaultFirstCommentTemplate?: string;
  /** Auto-include Pinterest Pin in teaser drafts created on article website publish. */
  autoQueueArticlePinterest?: boolean;
  /** Keyword -> DM automation rules evaluated inside the 15-min scheduler for IG comments. */
  commentAutomationRules?: CommentDmRule[];
  /** Last Comment-to-DM automation summary & error message surfaced in Settings. */
  commentAutomationStatus?: {
    lastRunAt: string;
    checkedComments: number;
    sentDms: number;
    skippedSelf?: number;
    errors: string[];
  };
  /** Timestamp when Instagram comment & messaging permissions were last verified via Test button. */
  dmPermissionsVerifiedAt?: string;
  reportRecipients?: string[];
  /** Owner-approved numeric facts allowlist (one fact per line) used to verify article numbers. */
  approvedFacts?: string[];
  /** Domain email automation configuration (GoDaddy SMTP / Resend / Webhook) for reports & newsletters. */
  mailConfig?: {
    provider: 'godaddy_smtp' | 'resend' | 'webhook';
    fromEmail: string;
    fromName?: string;
    replyTo?: string;
    smtpUser?: string;
    smtpHost?: string;
    smtpPort?: number;
    signatureHtml?: string;
    weeklyReportEnabled?: boolean;
    dailyDigestEnabled?: boolean;
    monthlyReportEnabled?: boolean;
    /** Fix 31: most mails this brand sends a day across reports, alerts and newsletters (default 200). */
    dailyCap?: number;
    configured?: boolean;
    lastSentAt?: string;
  };
  /** Paid Ads, GA4 & Tag Manager native analytics configuration (secrets stay in integrationSecrets/paidAnalytics). */
  paidAnalytics?: PaidAnalyticsConfig;
  /** Latest website conversion tracking audit result (Meta Pixel, GA4, GTM, Google Ads, UTMs). */
  latestTrackingAudit?: TrackingAuditResult;
  /** Latest synced 30d channel spend, conversions, CPA, ROAS & wasted-spend suggestions. */
  latestPaidSnapshot?: PaidPerformanceSnapshot;
  googleWorkspace?: GoogleWorkspaceConfig;
  /** Dual-mode WhatsApp integration: QR Scanner (read-only action reports) or Official Meta Cloud API (read/reply/chatbot). */
  whatsapp?: import('./whatsapp').BrandWhatsAppConfig;
  /** When true, both 15-min auto-scheduler and Publish Now refuse to post for this brand. */
  publishingPaused?: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GoogleWorkspaceConfig {
  connected: boolean;
  authMode?: 'oauth' | 'service_account';
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  driveFolderId?: string;
  driveFolderUrl?: string;
  accountEmail?: string;
  autoBackupMediaToDrive?: boolean;
  autoSyncToSheets?: boolean;
  autoGenerateFromBriefs?: boolean;
  cloudAiConfigured?: boolean;
  lastFourRefresh?: string;
  lastSyncedAt?: string;
  lastDriveBackupAt?: string;
  updatedAt?: string;
}

export interface SocialConnectionSummary {
  platform: SocialPlatform;
  connected: boolean;
  accountLabel?: string;
  accountId?: string;
  lastFour?: string;
  expiresAt?: string;
  daysLeft?: number | null;
  mode?: 'trial' | 'standard' | 'test' | 'live';
  boardId?: string;
  updatedAt?: string;
}

/** Part G: one past post on a platform, with its stats, read-only from the platform (Task 17). */
export interface HistoryPost {
  /** `${brandId}_${platform}_${mediaId}`: stable, so a re-import overwrites instead of duplicating. */
  id: string;
  brandId: string;
  platform: 'instagram' | 'facebook' | 'youtube' | 'pinterest';
  mediaId: string;
  type: 'reel' | 'carousel' | 'image' | 'video' | 'text' | 'pin';
  postedAt: string;
  /** The caption's first 500 characters. */
  captionHead: string;
  permalink: string;
  likes: number;
  comments: number;
  shares?: number;
  saves?: number;
  reach?: number;
  views?: number;
  /** Reels only: average watch time in seconds. */
  avgWatchSec?: number;
  syncedAt: string;
}

export interface PostInsightsMetrics {
  reach?: number;
  impressions?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  views?: number;
  syncedAt?: string;
  warning?: string;
}

export interface PlatformResult {
  status: 'started' | 'posted' | 'failed';
  postId?: string;
  postUrl?: string;
  firstCommentId?: string;
  firstCommentWarning?: string;
  error?: string;
  at: string;
  insights?: PostInsightsMetrics;
}

export interface MediaMeta {
  kind: 'image' | 'video';
  width: number;
  height: number;
  durationSec?: number;
  hasAudio?: boolean;
  filename: string;
}

export interface SocialPost {
  id: string;
  brandId: string;
  title: string;
  format: SocialFormat;
  status: SocialPostStatus;
  platforms: SocialPlatform[];
  scheduledPlatforms?: SocialPlatform[];
  requiresManualPost?: boolean;
  /** Owner 2026-12-14: this post posts automatically even when the brand's Reel rule says "Manual IG Trending Music". */
  autoPostOverride?: boolean;
  manualMusicCue?: string;
  manualLiveUrl?: string;
  posterNote?: string;
  isFestivalSlot?: boolean;
  rulebookVersion?: number;
  checkedChecklistIds?: string[];
  trackedLinkCode?: string;
  recycledFromPostId?: string;
  /** Owner 2026-12-14: the daily post design request the PC made this post from. */
  designRequestId?: string;
  externalProductId?: string;
  mediaMeta?: MediaMeta;
  instagramCaption: string;
  facebookText: string;
  linkedinText: string;
  pinterestTitle?: string;
  pinterestText?: string;
  youtubeTitle?: string;
  youtubeText?: string;
  /** Discloses altered/synthetic media when uploading YouTube Shorts (`containsSyntheticMedia`). */
  youtubeSyntheticMedia?: boolean;
  /** BCP-47 spoken language code for YouTube uploads (e.g. 'en', 'hi'). */
  youtubeSpokenLanguage?: string;
  googleBusinessText?: string;
  threadsText?: string;
  blueskyText?: string;
  /** Optional comment dropped automatically after IG/FB/LinkedIn publish (keeps links out of caption). */
  firstComment?: string;
  /** Optional SEO focus keyword checked across line 1, alt text, Pinterest & GBP copy. */
  searchKeyword?: string;
  /** Accessible / SEO alt descriptions paired with mediaUrls. */
  imageAltTexts?: string[];
  /** Up to 3 Instagram collaborator handles (@partner) invited on publish/manual checklist. */
  collaborators?: string[];
  /** Marks Reel as non-follower-first Trial Reel (API trial params or Poster checklist cue). */
  isTrialReel?: boolean;
  promotedFromTrialAt?: string;
  /** Optional multi-slide PDF URL & title for LinkedIn PDF Document Carousels. */
  documentUrl?: string;
  documentTitle?: string;
  mediaUrls: string[];
  coverUrl?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  url?: string;
  isAiGeneratedImage?: boolean;
  packId?: string;
  scheduledAt?: string;
  postingStartedAt?: string;
  errorAlert?: string;
  results: Partial<Record<SocialPlatform, PlatformResult>>;
  /** Manual share log across brand-curated Facebook Groups. */
  fbGroupShares?: FacebookGroupShareLog[];
  /** Owner 2026-12-14: the tool that wrote it (Claude, Codex, Gemini, plugin pack, by hand); missing on older items. */
  generatedBy?: import('./madeBy').MadeByTool;
  createdBy: string;
  approvedBy?: string;
  postedBy?: string;
  insightsSyncedAt?: string;
  newsSourceUrl?: string;
  approvalReminderSentAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** `waiting_live`: sent to the website, not live yet; only the live check moves it on (fix 43). */
export type ArticleStatus = 'draft' | 'proposed' | 'approved' | 'waiting_live' | 'published_site' | 'syndicated';

export interface BrandArticle {
  id: string;
  /** Fix 53: the PC's animated teaching visuals (GIF in the text + PNG still); the picture gate counts them. */
  motionVisuals?: import('./articlePictures').ArticleMotionVisual[];
  brandId: string;
  title: string;
  slug: string;
  kind: string;
  targetKeyword: string;
  secondaryKeywords: string[];
  researchSources: { url: string; quote: string }[];
  markdown: string;
  coverImageUrl?: string;
  /** Who made the cover: Canva, or the CLI image AI after two Canva fails (owner 2026-12-14). */
  coverMaker?: 'canva' | 'ai';
  driveFileId?: string;
  driveWebViewLink?: string;
  canonicalUrl?: string;
  /** Optional target ISO timestamp when an approved article auto-publishes to website & cross-post targets. */
  scheduledPublishAt?: string;
  shopifyArticleId?: string;
  status: ArticleStatus;
  /** Last live check while `waiting_live` (fix 43): at most once an hour from the scheduler. */
  liveCheckedAt?: string;
  liveCheckResult?: string;
  /** Flagged when AI/fallback draft did not reach rulebook minimum word count (no boilerplate padding). */
  needsWriting?: boolean;
  needsWritingReason?: string;
  rulebookVersion?: number;
  syndicationLinks: Partial<Record<ArticleSyndicationTarget, string>>;
  /** Per-target remote post IDs, uploaded media cache, delivery status & engagement stats. */
  syndicationMeta?: Partial<
    Record<
      ArticleSyndicationTarget,
      {
        externalId?: string;
        url?: string;
        /** `posting`: claimed by a run that is posting it now (fix 47); skipped by others for 15 minutes. */
        status?: 'posted' | 'posting' | 'failed' | 'pending_local_chrome' | 'manual_only' | 'skipped';
        error?: string;
        postedAt?: string;
        claimedAt?: string;
        media?: Record<string, { id: number; url: string }>;
        updatedAt?: string;
        stats?: {
          views?: number;
          likes?: number;
          comments?: number;
          clicks?: number;
          fetchedAt?: string;
        };
      }
    >
  >;
  approvalReminderSentAt?: string;
  crossPostReportSentAt?: string;
  factCheckStatus?: 'ready' | 'held';
  factCheckProblems?: string[];
  humanScore?: number;
  /** Owner 2026-12-14: the tool that wrote it (Claude, Codex, Gemini, plugin pack, by hand); missing on older items. */
  generatedBy?: import('./madeBy').MadeByTool;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrackedLink {
  code: string;
  brandId: string;
  label: string;
  postId?: string;
  platform?: SocialPlatform;
  targetType: 'url' | 'whatsapp';
  destinationUrl: string;
  whatsappPhone?: string;
  prefillMessage?: string;
  utmCampaign: string;
  showInBio?: boolean;
  clicks: number;
  /** Breakdown of tracked link referrers (e.g., chatgpt, perplexity, claude, gemini, google, direct). */
  referrerCounts?: Record<string, number>;
  createdAt: string;
}

export interface MailSubscriber {
  id: string;
  brandId: string;
  email: string;
  name?: string;
  tags: string[];
  source: 'manual' | 'enquiry' | 'import' | 'bio_form';
  status: 'subscribed' | 'unsubscribed';
  unsubscribeToken: string;
  subscribedAt: string;
  unsubscribedAt?: string;
  /** Fix 30: how and when consent to marketing mail was recorded (DPDP). */
  consentSource?: 'import_confirmed';
  consentAt?: string;
  consentBy?: string;
}

export interface MailCampaign {
  id: string;
  brandId: string;
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody?: string;
  tagFilter?: string;
  status: 'draft' | 'sending' | 'sent' | 'partial';
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  sentAt?: string;
  createdBy: string;
  createdAt: string;
}

export interface PaidAnalyticsConfig {
  metaAdAccountId?: string;
  metaConnected?: boolean;
  googleAdsCustomerId?: string;
  googleAdsConnected?: boolean;
  ga4PropertyId?: string;
  ga4Connected?: boolean;
  gtmContainerId?: string;
  gtmContainerPath?: string;
  gtmConnected?: boolean;
  currency?: string;
  targetCpa?: number;
  wasteMinSpend?: number;
  updatedAt?: string;
}

export interface AdChannelMetrics {
  channel: 'meta_ads' | 'google_ads' | 'ga4_organic_paid';
  label: string;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  cpa: number | null;
  roas: number | null;
}

export interface AdCampaignPerformance {
  id: string;
  channel: 'meta_ads' | 'google_ads';
  name: string;
  type: 'campaign' | 'adset' | 'search_term';
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  cpa: number | null;
}

export interface WastedSpendSuggestion {
  campaignId: string;
  channel: 'meta_ads' | 'google_ads';
  name: string;
  type: 'campaign' | 'adset' | 'search_term';
  spend: number;
  clicks: number;
  conversions: number;
  action: 'pause' | 'tighten_targeting' | 'add_negative_keyword';
  reason: string;
  estimatedSavings: number;
}

export interface PaidPerformanceSnapshot {
  brandId: string;
  periodDays: 7 | 30 | 90;
  currency: string;
  generatedAt: string;
  blended: {
    totalSpend: number;
    totalConversions: number;
    totalConversionValue: number;
    offlineConvertedEnquiries: number;
    blendedCpa: number | null;
    blendedRoas: number | null;
    totalSessions?: number;
    ga4KeyEvents?: number;
  };
  channels: AdChannelMetrics[];
  wasteSuggestions: WastedSpendSuggestion[];
  estimatedMonthlyWaste: number;
  warnings: string[];
}

export interface TrackingAuditCheck {
  id: string;
  label: string;
  passed: boolean;
  detectedValue?: string;
  detail: string;
  severity: 'critical' | 'recommended';
}

export interface TrackingAuditResult {
  brandId: string;
  websiteUrl: string;
  auditedAt: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  detected: {
    metaPixelIds: string[];
    ga4Ids: string[];
    gtmIds: string[];
    googleAdsIds: string[];
    hasCanonical: boolean;
    hasWhatsappCta: boolean;
    hasLeadForm: boolean;
  };
  checks: TrackingAuditCheck[];
  recommendations: string[];
}

export type EnquiryStatus = 'new' | 'contacted' | 'converted' | 'lost';
export type EnquirySource =
  | 'link_in_bio'
  | 'web_form'
  | 'whatsapp_click'
  | 'whatsapp_cloud'
  | 'whatsapp_scanner'
  | 'ig_comment'
  | 'ig_dm'
  | 'fb_comment';

export interface Enquiry {
  id: string;
  brandId: string;
  source: EnquirySource;
  sourcePostId?: string;
  sourceAdId?: string;
  sourceAdName?: string;
  referralUrl?: string;
  platform?: SocialPlatform;
  customerName: string;
  contact: string;
  message: string;
  matchedKeywords: string[];
  status: EnquiryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FestivalEvent {
  id: string;
  brandId: string;
  name: string;
  date: string; // YYYY-MM-DD
  category: 'festival' | 'admission' | 'batch' | 'sale';
  extraSlots: number;
  notes?: string;
}

export interface ShopifyProductInput {
  id: string;
  title: string;
  handle: string;
  priceInr: string;
  fabricOrTag?: string;
  imageUrl?: string;
  inStock: boolean;
}

export interface ReportTopPost {
  postId: string;
  title: string;
  format: SocialFormat;
  score: number;
  reach: number;
  engagement: number;
  saves?: number;
  shares?: number;
  sendsPer100Reach?: number;
  savesPer100Reach?: number;
  rewardScore?: number;
  hookLine?: string;
}

export interface ReportSnapshot {
  id: string;
  brandId: string;
  month: string; // YYYY-MM
  generatedAt: string;
  totalPosts: number;
  totalReels: number;
  totalArticles: number;
  totalBacklinks: number;
  totalTrackedClicks: number;
  totalEnquiries: number;
  convertedEnquiries: number;
  totalReach: number;
  totalEngagement: number;
  totalViews: number;
  bestFormat: SocialFormat | null;
  bestTimeSlot: string | null;
  recommendationNote: string;
  topPosts: ReportTopPost[];
  emailStatus?: 'not_configured' | 'sent' | 'failed' | 'capped';
  emailedTo?: string[];
}

export interface PublicBioData {
  id: string;
  name: string;
  slug: string;
  published: boolean;
  industryLabel: string;
  website: string;
  handle: string;
  cta: string;
  whatsappNumber?: string;
  locations?: string[];
  logoLightUrl?: string;
  logoDarkUrl?: string;
  linkInBio: LinkInBioConfig;
  creative: {
    primaryColor: string;
    accentColor: string;
    backgroundColor: string;
    headingFont: string;
    bodyFont: string;
  };
  trackedLinks: {
    code: string;
    label: string;
    targetType: 'url' | 'whatsapp';
  }[];
}

export interface DesignRequest {
  id: string;
  brandId: string;
  topic: string;
  format: SocialFormat;
  targetKeyword: string;
  promptBrief?: string;
  newsSourceUrl?: string;
  audioCue?: string;
  mediaUrl?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  captions?: {
    instagramCaption: string;
    facebookText: string;
    linkedinText: string;
  };
  /** in_progress (fix 40): a Canva PC job runs for it now (jobId), so it cannot be started twice.
   * waiting_for_canva (fix 53): Canva was not connected on the PC; no work was done; it runs once when Canva connects. */
  status: 'waiting_for_pc' | 'waiting_for_canva' | 'in_progress' | 'completed' | 'failed';
  jobId?: string;
  jobStartedAt?: string;
  /** Fix 42: an article cover is a cover-only job (one 16:9 1600x900 export, no post), attached by articleId. */
  kind?: 'social' | 'article_cover';
  articleId?: string;
  scheduledAt?: string;
  /** post_picture (owner 2026-12-14): the Canva picture for a daily post, made by the PC on its own. */
  source: 'sheet_brief' | 'daily_post' | 'auto_generate' | 'post_picture';
  /** Owner 2026-12-14: the tool that wrote it (Claude, Codex, Gemini, plugin pack, by hand); missing on older items. */
  generatedBy?: import('./madeBy').MadeByTool;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PluginPackPostInput {
  title: string;
  format: SocialFormat;
  platforms: SocialPlatform[];
  instagramCaption: string;
  facebookText?: string;
  linkedinText?: string;
  pinterestTitle?: string;
  pinterestText?: string;
  youtubeTitle?: string;
  youtubeText?: string;
  /** Discloses altered/synthetic media when uploading YouTube Shorts (`containsSyntheticMedia`). */
  youtubeSyntheticMedia?: boolean;
  /** BCP-47 spoken language code for YouTube uploads (e.g. 'en', 'hi'). */
  youtubeSpokenLanguage?: string;
  googleBusinessText?: string;
  mediaFiles?: string[];
  coverFile?: string;
  scheduledAt?: string;
  trackedLinkCode?: string;
  requiresManualPost?: boolean;
  manualMusicCue?: string;
  isFestivalSlot?: boolean;
  isAiGeneratedImage?: boolean;
  checkedChecklistIds?: string[];
  templateId?: string;
  packId?: string;
}

export interface PluginSocialPack {
  version?: number;
  packId?: string;
  brandId?: string;
  templateSource?: string;
  posts: PluginPackPostInput[];
}
