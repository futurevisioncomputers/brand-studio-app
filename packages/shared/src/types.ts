export type UserRole = 'admin' | 'manager' | 'brand_manager' | 'poster';

export type UserStatus = 'active' | 'invited' | 'disabled';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  /** Empty for admin/manager with global access; explicit IDs for scoped roles. */
  assignedBrandIds: string[];
  status: UserStatus;
  createdAt: string;
}

export type SocialPlatform = 'instagram' | 'linkedin' | 'facebook' | 'pinterest' | 'youtube';
export const SOCIAL_PLATFORMS: SocialPlatform[] = ['instagram', 'linkedin', 'facebook', 'pinterest', 'youtube'];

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

export interface BrandRulebook {
  posts: {
    aspectRatio: '4:5' | '1:1';
    requireLogo: boolean;
    requireFooter: boolean;
    maxHashtags: number;
    notes: string[];
  };
  reels: {
    aspectRatio: '9:16';
    maxSeconds: number;
    audioMode: 'manual_instagram_music' | 'royalty_free_mux' | 'voiceover';
    hookWindowSeconds: number;
    notes: string[];
  };
  stories: {
    aspectRatio: '9:16';
    safeZoneNote: string;
    ctaLabel: string;
    notes: string[];
  };
  schedule: {
    timezone: string;
    preferredDays: string[];
    preferredWindows: string[];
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
  syndicationLinks: Partial<Record<ArticleSyndicationTarget, string>>;
  humanScore?: number;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BrandReportMetrics {
  brandId: string;
  periodLabel: string;
  isSamplePreview?: boolean;
  totalPosts: number;
  totalReach: number;
  totalEngagement: number;
  articleViews: number;
  backlinksCount: number;
  byFormat: { format: SocialFormat; posts: number; avgReach: number; engagementRate: number }[];
  byPlatform: { platform: SocialPlatform; reach: number; clicks: number }[];
  weeklyReach: { week: string; reach: number }[];
  topPosts: { title: string; format: SocialFormat; reach: number; saves: number }[];
}
