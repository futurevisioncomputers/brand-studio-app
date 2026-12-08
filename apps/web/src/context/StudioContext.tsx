import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  EMPTY_CONNECTIONS,
  SEED_ARTICLES,
  SEED_BRANDS,
  SEED_POSTS,
  SEED_USERS,
  canAccessBrand,
  canPerformAction,
  filterByUserBrands,
  getRoleForBrand,
  shouldRouteToManualQueue,
  toSlug,
  type ArticleSyndicationTarget,
  type BrandAction,
  type BrandArticle,
  type BrandProfile,
  type SocialConnectionSummary,
  type SocialPlatform,
  type SocialPost,
  type UserProfile,
  type UserRole,
} from '@brand-studio/shared';
import { isFirebaseConfigured } from '../firebase';

export type NavTab =
  | 'dashboard'
  | 'calendar'
  | 'poster'
  | 'composer'
  | 'articles'
  | 'reports'
  | 'accounts'
  | 'settings'
  | 'team';

const STORAGE_KEY = 'brand-studio:local-state:v4';

interface PersistedState {
  users: UserProfile[];
  currentUid: string;
  brands: BrandProfile[];
  activeBrandId: string;
  connections: Record<string, SocialConnectionSummary[]>;
  posts: SocialPost[];
  articles: BrandArticle[];
}

function defaultState(): PersistedState {
  return {
    users: SEED_USERS,
    currentUid: SEED_USERS[0].uid,
    brands: SEED_BRANDS,
    activeBrandId: SEED_BRANDS[0].id,
    connections: EMPTY_CONNECTIONS,
    posts: SEED_POSTS,
    articles: SEED_ARTICLES,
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
      articles: Array.isArray(parsed.articles) ? parsed.articles : SEED_ARTICLES,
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
  articles: BrandArticle[];
  activeTab: NavTab;
  cliBridgeOnline: boolean;
  firebaseReady: boolean;
  setActiveTab: (tab: NavTab) => void;
  setActiveBrandId: (id: string) => void;
  switchDemoUser: (uid: string) => void;
  can: (action: BrandAction, brandId?: string) => boolean;
  addBrand: (input: NewBrandInput) => BrandProfile;
  updateBrand: (brandId: string, patch: Partial<BrandProfile>) => void;
  connectSocial: (brandId: string, platform: SocialPlatform, accountLabel: string, accountId: string, token: string) => void;
  disconnectSocial: (brandId: string, platform: SocialPlatform) => void;
  createPost: (draft: Omit<SocialPost, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'results'>) => SocialPost;
  approvePost: (postId: string, scheduledAt?: string, forceManualQueue?: boolean) => void;
  markManualPosted: (postId: string, liveUrl?: string, note?: string) => void;
  skipPost: (postId: string) => void;
  createArticle: (draft: Omit<BrandArticle, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'syndicationLinks'>) => void;
  approveArticle: (articleId: string) => void;
  publishArticleToSite: (articleId: string) => void;
  addSyndicationLink: (articleId: string, target: ArticleSyndicationTarget, url: string) => void;
  upsertUser: (user: Omit<UserProfile, 'uid' | 'createdAt'> & { uid?: string }) => void;
  resetLocalDemo: () => void;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(() => loadState(), []);
  const [users, setUsers] = useState<UserProfile[]>(initial.users);
  const [currentUid, setCurrentUid] = useState<string>(initial.currentUid);
  const [brands, setBrands] = useState<BrandProfile[]>(initial.brands);
  const [activeBrandId, setActiveBrandId] = useState<string>(initial.activeBrandId);
  const [connections, setConnections] = useState<Record<string, SocialConnectionSummary[]>>(initial.connections);
  const [posts, setPosts] = useState<SocialPost[]>(initial.posts);
  const [articles, setArticles] = useState<BrandArticle[]>(initial.articles);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [cliBridgeOnline, setCliBridgeOnline] = useState(false);

  useEffect(() => {
    try {
      const payload: PersistedState = {
        users,
        currentUid,
        brands,
        activeBrandId,
        connections,
        posts,
        articles,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [users, currentUid, brands, activeBrandId, connections, posts, articles]);

  useEffect(() => {
    const bridgeUrl = import.meta.env.VITE_CLI_BRIDGE_URL;
    if (!bridgeUrl) {
      setCliBridgeOnline(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1200);
    fetch(`${String(bridgeUrl).replace(/\/$/, '')}/health`, { signal: ctrl.signal })
      .then((r) => setCliBridgeOnline(r.ok))
      .catch(() => setCliBridgeOnline(false))
      .finally(() => window.clearTimeout(timer));
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, []);

  const currentUser = useMemo(
    () => users.find((u) => u.uid === currentUid) ?? users[0],
    [users, currentUid],
  );

  const visibleBrands = useMemo(
    () => filterByUserBrands(brands, currentUser),
    [brands, currentUser],
  );

  const resolvedBrandId = useMemo(() => {
    if (activeBrandId === 'all') return visibleBrands.length > 0 ? 'all' : '';
    if (visibleBrands.some((b) => b.id === activeBrandId)) return activeBrandId;
    return visibleBrands[0]?.id ?? '';
  }, [activeBrandId, visibleBrands]);

  const activeBrand = useMemo(
    () => (!resolvedBrandId || resolvedBrandId === 'all' ? undefined : visibleBrands.find((b) => b.id === resolvedBrandId)),
    [resolvedBrandId, visibleBrands],
  );

  const activeBrandRole = useMemo(
    () => (activeBrand ? getRoleForBrand(currentUser, activeBrand.id) : currentUser.globalRole ?? null),
    [activeBrand, currentUser],
  );

  const visiblePosts = useMemo(
    () => filterByUserBrands(posts, currentUser),
    [posts, currentUser],
  );

  const visibleArticles = useMemo(
    () => filterByUserBrands(articles, currentUser),
    [articles, currentUser],
  );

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
            linkedin: { enabled: false, autoChecks: [], manualChecklist: [] },
            pinterest: { enabled: false, autoChecks: [], manualChecklist: [] },
            youtube: { enabled: false, autoChecks: [], manualChecklist: [] },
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
      ],
    }));
    setActiveBrandId(id);
    return created;
  }

  function updateBrand(brandId: string, patch: Partial<BrandProfile>) {
    setBrands((prev) =>
      prev.map((b) => (b.id === brandId ? { ...b, ...patch, updatedAt: new Date().toISOString() } : b)),
    );
  }

  function connectSocial(brandId: string, platform: SocialPlatform, accountLabel: string, accountId: string, token: string) {
    const expiresAt = platform === 'facebook' ? undefined : new Date(Date.now() + 60 * 86_400_000).toISOString();
    setConnections((prev) => {
      const list = prev[brandId] ?? [];
      const next: SocialConnectionSummary = {
        platform,
        connected: true,
        accountLabel: accountLabel || accountId,
        accountId,
        lastFour: token.slice(-4),
        expiresAt,
        daysLeft: expiresAt ? 60 : null,
        mode: platform === 'pinterest' ? 'standard' : platform === 'youtube' ? 'live' : undefined,
        updatedAt: new Date().toISOString(),
      };
      const exists = list.some((c) => c.platform === platform);
      return {
        ...prev,
        [brandId]: exists ? list.map((c) => (c.platform === platform ? next : c)) : [...list, next],
      };
    });
  }

  function disconnectSocial(brandId: string, platform: SocialPlatform) {
    setConnections((prev) => ({
      ...prev,
      [brandId]: (prev[brandId] ?? []).map((c) => (c.platform === platform ? { platform, connected: false } : c)),
    }));
  }

  function createPost(draft: Omit<SocialPost, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'results'>): SocialPost {
    const now = new Date().toISOString();
    const post: SocialPost = {
      ...draft,
      status: 'pending',
      id: `post-${Date.now().toString(36)}`,
      results: {},
      createdBy: currentUser.uid,
      createdAt: now,
      updatedAt: now,
    };
    setPosts((prev) => [post, ...prev]);
    return post;
  }

  function approvePost(postId: string, scheduledAt?: string, forceManualQueue?: boolean) {
    const now = new Date().toISOString();
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const brand = brands.find((b) => b.id === p.brandId);
        const manual = forceManualQueue ?? (brand ? shouldRouteToManualQueue(p, brand) : Boolean(p.requiresManualPost));
        return {
          ...p,
          status: manual ? 'manual_queue' : 'scheduled',
          requiresManualPost: manual,
          scheduledAt: scheduledAt ?? p.scheduledAt ?? now,
          scheduledPlatforms: p.platforms,
          approvedBy: currentUser.uid,
          updatedAt: now,
        };
      }),
    );
  }

  function markManualPosted(postId: string, liveUrl?: string, note?: string) {
    const now = new Date().toISOString();
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              status: 'posted',
              postedBy: currentUser.uid,
              manualLiveUrl: liveUrl?.trim() || undefined,
              posterNote: note?.trim() || undefined,
              updatedAt: now,
            }
          : p,
      ),
    );
  }

  function skipPost(postId: string) {
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, status: 'skipped', updatedAt: new Date().toISOString() } : p)),
    );
  }

  function createArticle(draft: Omit<BrandArticle, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'syndicationLinks'>) {
    const now = new Date().toISOString();
    const article: BrandArticle = {
      ...draft,
      id: `art-${Date.now().toString(36)}`,
      status: 'proposed',
      syndicationLinks: {},
      createdBy: currentUser.uid,
      createdAt: now,
      updatedAt: now,
    };
    setArticles((prev) => [article, ...prev]);
  }

  function approveArticle(articleId: string) {
    setArticles((prev) =>
      prev.map((a) =>
        a.id === articleId ? { ...a, status: 'approved', approvedBy: currentUser.uid, updatedAt: new Date().toISOString() } : a,
      ),
    );
  }

  function publishArticleToSite(articleId: string) {
    setArticles((prev) =>
      prev.map((a) => {
        if (a.id !== articleId) return a;
        const brand = brands.find((b) => b.id === a.brandId);
        const canonical = brand?.website ? `${brand.website.replace(/\/$/, '')}/blog/${a.slug}` : a.canonicalUrl;
        return {
          ...a,
          status: 'published_site',
          canonicalUrl: canonical,
          approvedBy: currentUser.uid,
          updatedAt: new Date().toISOString(),
        };
      }),
    );
  }

  function addSyndicationLink(articleId: string, target: ArticleSyndicationTarget, url: string) {
    setArticles((prev) =>
      prev.map((a) =>
        a.id === articleId
          ? {
              ...a,
              status: 'syndicated',
              syndicationLinks: { ...a.syndicationLinks, [target]: url.trim() },
              updatedAt: new Date().toISOString(),
            }
          : a,
      ),
    );
  }

  function upsertUser(input: Omit<UserProfile, 'uid' | 'createdAt'> & { uid?: string }) {
    const now = new Date().toISOString();
    if (input.uid) {
      setUsers((prev) => prev.map((u) => (u.uid === input.uid ? { ...u, ...input } : u)));
      return;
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
        activeTab,
        cliBridgeOnline,
        firebaseReady: isFirebaseConfigured,
        setActiveTab,
        setActiveBrandId,
        switchDemoUser,
        can,
        addBrand,
        updateBrand,
        connectSocial,
        disconnectSocial,
        createPost,
        approvePost,
        markManualPosted,
        skipPost,
        createArticle,
        approveArticle,
        publishArticleToSite,
        addSyndicationLink,
        upsertUser,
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
