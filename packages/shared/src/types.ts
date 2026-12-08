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

export type SocialPlatform = 'instagram' | 'linkedin' | 'facebook' | 'pinterest' | 'youtube';
export const SOCIAL_PLATFORMS: SocialPlatform[] = ['instagram', 'linkedin', 'facebook', 'pinterest', 'youtube'];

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
  | 'substack'
  | 'medium'
  | 'wordpress'
  | 'blogger'
  | 'linkedin'
  | 'pinterest'
  | 'dailydev'
  | 'tumblr'
  | 'quora';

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

export interface BrandProfile {
  id: string;
  name: string;
  slug: string;
  industryLabel: string;
  website: string;
  handle: string;
  cta: string;
  branches?: string;
  logoLightUrl?: string;
  logoDarkUrl?: string;
  creative: BrandCreativeProfile;
  websiteCms: {
    type: WebsiteCmsType;
    endpointUrl?: string;
    autoCanonical: boolean;
  };
  articleTargets: ArticleSyndicationTarget[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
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
  updatedAt?: string;
}

export interface PlatformResult {
  status: 'posted' | 'failed';
  postId?: string;
  postUrl?: string;
  error?: string;
  at: string;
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
  manualMusicCue?: string;
  manualLiveUrl?: string;
  posterNote?: string;
  isFestivalSlot?: boolean;
  rulebookVersion?: number;
  checkedChecklistIds?: string[];
  instagramCaption: string;
  facebookText: string;
  linkedinText: string;
  pinterestTitle?: string;
  pinterestText?: string;
  youtubeTitle?: string;
  youtubeText?: string;
  mediaUrls: string[];
  coverUrl?: string;
  url?: string;
  isAiGeneratedImage?: boolean;
  packId?: string;
  scheduledAt?: string;
  results: Partial<Record<SocialPlatform, PlatformResult>>;
  createdBy: string;
  approvedBy?: string;
  postedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type ArticleStatus = 'draft' | 'proposed' | 'approved' | 'published_site' | 'syndicated';

export interface BrandArticle {
  id: string;
  brandId: string;
  title: string;
  slug: string;
  kind: string;
  targetKeyword: string;
  secondaryKeywords: string[];
  researchSources: { url: string; quote: string }[];
  markdown: string;
  coverImageUrl?: string;
  canonicalUrl?: string;
  status: ArticleStatus;
  rulebookVersion?: number;
  syndicationLinks: Partial<Record<ArticleSyndicationTarget, string>>;
  humanScore?: number;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}
