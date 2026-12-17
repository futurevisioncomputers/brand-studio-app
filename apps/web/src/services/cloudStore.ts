import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import type { User as FirebaseUser } from 'firebase/auth';
import type {
  ArticleStatus,
  ArticleSyndicationTarget,
  BrandArticle,
  BrandProfile,
  BrandScopedRole,
  DesignRequest,
  Enquiry,
  EnquiryStatus,
  FestivalEvent,
  GlobalRole,
  GoogleWorkspaceConfig,
  MailCampaign,
  MailSubscriber,
  PaidAnalyticsConfig,
  PaidPerformanceSnapshot,
  ReportSnapshot,
  TrackingAuditResult,
  SocialConnectionSummary,
  SocialPlatform,
  SocialPost,
  SyndicationTargetSummary,
  TrackedLink,
  UserProfile,
  UserStatus,
  WebsiteCmsType,
  BrandWhatsAppConfig,
  ScannerChatInput,
  WhatsAppAccountSummary,
  WhatsAppActionReport,
  WhatsAppChatbotMode,
  WhatsAppMessage,
  WhatsAppMode,
  WhatsAppOutboxItem,
  WhatsAppSessionState,
  WhatsAppThread,
} from '@brand-studio/shared';
import { functionsBaseUrl, getFirebaseClients } from '../firebase';

export interface CloudWorkspaceData {
  brands: BrandProfile[];
  connections: Record<string, SocialConnectionSummary[]>;
  posts: SocialPost[];
  designRequests: DesignRequest[];
  articles: BrandArticle[];
  trackedLinks: TrackedLink[];
  enquiries: Enquiry[];
  festivals: FestivalEvent[];
  reportSnapshots: ReportSnapshot[];
  users: UserProfile[];
}

export function emptyCloudWorkspaceData(): CloudWorkspaceData {
  return {
    brands: [],
    connections: {},
    posts: [],
    designRequests: [],
    articles: [],
    trackedLinks: [],
    enquiries: [],
    festivals: [],
    reportSnapshots: [],
    users: [],
  };
}

/** Resolves which brand IDs a signed-in Firestore profile can subscribe to. */
export function resolveQueryMode(profile: UserProfile): {
  isGlobal: boolean;
  scopedBrandIds: string[];
} {
  if (profile.status !== 'active') return { isGlobal: false, scopedBrandIds: [] };
  if (profile.globalRole === 'admin' || profile.globalRole === 'manager') {
    return { isGlobal: true, scopedBrandIds: [] };
  }
  return {
    isGlobal: false,
    scopedBrandIds: Object.keys(profile.brandRoles ?? {}).filter(Boolean),
  };
}

/** Recursively removes `undefined` properties so Firestore setDoc/updateDoc never throw. */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

/** Sanitizes a filename before writing to `brands/{brandId}/media/...` in Cloud Storage. */
export function buildBrandMediaStoragePath(brandId: string, filename: string, nowMs = Date.now()): string {
  const cleanBrand = brandId.replace(/[^a-z0-9-_]/gi, '') || 'brand';
  const cleanName = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'asset';
  return `brands/${cleanBrand}/media/${nowMs}-${cleanName}`;
}

export async function callCloudFunction<T = Record<string, unknown>>(
  endpoint: 'brandApi' | 'socialApi' | 'teamApi' | 'insightsApi' | 'workspaceApi' | 'submitEnquiry',
  body: Record<string, unknown>,
  requireAuth = true,
): Promise<T> {
  if (!functionsBaseUrl) {
    throw new Error('VITE_FUNCTIONS_BASE_URL is not configured.');
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (requireAuth) {
    const clients = getFirebaseClients();
    const currentUser = clients?.auth.currentUser;
    if (!currentUser) throw new Error('You must sign in first.');
    const token = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${functionsBaseUrl}/${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function compressImageIfHelpful(file: File): Promise<File> {
  if (
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function' ||
    !/^image\/(jpeg|jpg|png|webp)$/i.test(file.type) ||
    file.size < 700 * 1024
  ) {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 1920;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close?.();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const outType = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outType, 0.85));
    if (!blob || blob.size >= file.size * 0.92) return file;
    const ext = outType === 'image/webp' ? 'webp' : 'jpg';
    const base = file.name.replace(/\.[^.]+$/, '');
    return new File([blob], `${base}.${ext}`, { type: outType });
  } catch {
    return file;
  }
}

export async function uploadBrandMediaToStorage(brandId: string, file: File): Promise<string> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  if (!/^(image|video)\//.test(file.type)) {
    throw new Error('Only image or video files can be uploaded to Brand Media.');
  }
  if (file.size >= 100 * 1024 * 1024) {
    throw new Error('File must be under 100 MB.');
  }
  const uploadFile = await compressImageIfHelpful(file);
  const path = buildBrandMediaStoragePath(brandId, uploadFile.name);
  const storageRef = ref(clients.storage, path);
  await uploadBytes(storageRef, uploadFile, { contentType: uploadFile.type });
  return getDownloadURL(storageRef);
}

/**
 * Subscribes to the signed-in user's `users/{uid}` document and returns a cleanup callback.
 */
export function subscribeToOwnUserProfile(
  fbUser: FirebaseUser,
  onProfile: (profile: UserProfile | null) => void,
  onError: (err: string) => void,
): Unsubscribe {
  const clients = getFirebaseClients();
  if (!clients) return () => {};
  return onSnapshot(
    doc(clients.db, 'users', fbUser.uid),
    (snap) => {
      if (!snap.exists()) {
        onProfile(null);
        return;
      }
      onProfile({ uid: snap.id, ...(snap.data() as Omit<UserProfile, 'uid'>) });
    },
    (err) => onError(err.message),
  );
}

export interface CloudWorkspaceListeners {
  onBrands: (brands: BrandProfile[]) => void;
  onPosts: (posts: SocialPost[]) => void;
  onDesignRequests?: (designRequests: DesignRequest[]) => void;
  onArticles: (articles: BrandArticle[]) => void;
  onTrackedLinks: (trackedLinks: TrackedLink[]) => void;
  onEnquiries: (enquiries: Enquiry[]) => void;
  onFestivals: (festivals: FestivalEvent[]) => void;
  onReportSnapshots?: (snapshots: ReportSnapshot[]) => void;
  onUsers: (users: UserProfile[]) => void;
}

export const DEFAULT_WORKSPACE_WINDOW_DAYS = 60;

/** Computes the ISO cutoff timestamp for bounding live Firestore collection listeners (free-tier guard). */
export function workspaceWindowStartIso(days = DEFAULT_WORKSPACE_WINDOW_DAYS, now = new Date()): string {
  const safeDays = Math.max(1, Math.min(365, Math.floor(days)));
  return new Date(now.getTime() - safeDays * 86_400_000).toISOString();
}

/**
 * Picks the narrowest Firestore `brandId` filter permitted for `profile` and `activeBrandId`.
 * Scoping live lists to the active brand avoids reading every brand's documents on every open tab.
 */
export function resolveWorkspaceBrandScope(
  mode: { isGlobal: boolean; scopedBrandIds: string[] },
  activeBrandId?: string,
): { empty: boolean; brandIds: string[] | null; singleBrandId: string | null } {
  if (!mode.isGlobal && mode.scopedBrandIds.length === 0) {
    return { empty: true, brandIds: [], singleBrandId: null };
  }
  const cleanActive = String(activeBrandId || '').trim();
  if (cleanActive && cleanActive !== 'all') {
    if (mode.isGlobal || mode.scopedBrandIds.includes(cleanActive)) {
      return { empty: false, brandIds: [cleanActive], singleBrandId: cleanActive };
    }
  }
  if (mode.isGlobal) {
    return { empty: false, brandIds: null, singleBrandId: null };
  }
  return { empty: false, brandIds: mode.scopedBrandIds.slice(0, 30), singleBrandId: null };
}

export interface WorkspaceSubscribeOptions {
  activeBrandId?: string;
  windowDays?: number;
}

/**
 * Subscribes only to `brands` and `users` metadata so switching the active brand never re-reads them.
 */
export function subscribeToWorkspaceMeta(
  profile: UserProfile,
  listeners: Pick<CloudWorkspaceListeners, 'onBrands' | 'onUsers'>,
  onError: (err: string) => void,
): Unsubscribe {
  const clients = getFirebaseClients();
  if (!clients) return () => {};
  const { db } = clients;
  const mode = resolveQueryMode(profile);
  const unsubs: Unsubscribe[] = [];

  if (!mode.isGlobal && mode.scopedBrandIds.length === 0) {
    listeners.onBrands([]);
    listeners.onUsers([profile]);
    return () => {};
  }

  if (mode.isGlobal) {
    unsubs.push(
      onSnapshot(
        collection(db, 'brands'),
        (snap) => {
          listeners.onBrands(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandProfile, 'id'>) })));
        },
        (err) => onError(err.message),
      ),
    );
    unsubs.push(
      onSnapshot(
        collection(db, 'users'),
        (snap) => {
          listeners.onUsers(snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<UserProfile, 'uid'>) })));
        },
        (err) => onError(err.message),
      ),
    );
  } else {
    listeners.onUsers([profile]);
    const brandMap: Record<string, BrandProfile> = {};
    for (const brandId of mode.scopedBrandIds) {
      unsubs.push(
        onSnapshot(
          doc(db, 'brands', brandId),
          (snap) => {
            if (snap.exists()) {
              brandMap[brandId] = { id: snap.id, ...(snap.data() as Omit<BrandProfile, 'id'>) };
            } else {
              delete brandMap[brandId];
            }
            listeners.onBrands(Object.values(brandMap));
          },
          (err) => onError(err.message),
        ),
      );
    }
  }

  return () => {
    for (const unsub of unsubs) unsub();
  };
}

/**
 * Subscribes to workspace content collections bounded to the active brand (when set) and last 60 days,
 * keeping daily Firestore reads inside Google's free tier across open tabs and page reloads.
 */
export function subscribeToWorkspaceCollections(
  profile: UserProfile,
  listeners: Omit<CloudWorkspaceListeners, 'onBrands' | 'onUsers'>,
  onError: (err: string) => void,
  opts: WorkspaceSubscribeOptions = {},
): Unsubscribe {
  const clients = getFirebaseClients();
  if (!clients) return () => {};
  const { db } = clients;
  const mode = resolveQueryMode(profile);
  const scope = resolveWorkspaceBrandScope(mode, opts.activeBrandId);
  const unsubs: Unsubscribe[] = [];

  if (scope.empty) {
    listeners.onPosts([]);
    listeners.onDesignRequests?.([]);
    listeners.onArticles([]);
    listeners.onTrackedLinks([]);
    listeners.onEnquiries([]);
    listeners.onFestivals([]);
    listeners.onReportSnapshots?.([]);
    return () => {};
  }

  const brandFilter = scope.singleBrandId
    ? [where('brandId', '==', scope.singleBrandId)]
    : scope.brandIds
      ? [where('brandId', 'in', scope.brandIds)]
      : [];
  const cutoffIso = workspaceWindowStartIso(opts.windowDays ?? DEFAULT_WORKSPACE_WINDOW_DAYS);

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'socialPosts'),
        ...brandFilter,
        where('updatedAt', '>=', cutoffIso),
        orderBy('updatedAt', 'desc'),
        limit(250),
      ),
      (snap) => {
        listeners.onPosts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) })));
      },
      (err) => onError(err.message),
    ),
  );
  if (listeners.onDesignRequests) {
    const onReqs = listeners.onDesignRequests;
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'designRequests'),
          ...brandFilter,
          where('updatedAt', '>=', cutoffIso),
          orderBy('updatedAt', 'desc'),
          limit(150),
        ),
        (snap) => {
          onReqs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DesignRequest, 'id'>) })));
        },
        (err) => onError(err.message),
      ),
    );
  }
  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'articles'),
        ...brandFilter,
        where('updatedAt', '>=', cutoffIso),
        orderBy('updatedAt', 'desc'),
        limit(200),
      ),
      (snap) => {
        listeners.onArticles(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BrandArticle, 'id'>) })));
      },
      (err) => onError(err.message),
    ),
  );
  let stopped = false;
  const loadSecondaryWorkspaceData = () => {
    void Promise.all([
      getDocs(query(collection(db, 'trackedLinks'), ...brandFilter, limit(250)))
        .then((snap) => {
          if (!stopped) {
            listeners.onTrackedLinks(snap.docs.map((d) => ({ code: d.id, ...(d.data() as Omit<TrackedLink, 'code'>) })));
          }
        })
        .catch((err) => !stopped && onError(err instanceof Error ? err.message : 'Failed to load links')),
      getDocs(query(collection(db, 'enquiries'), ...brandFilter, limit(250)))
        .then((snap) => {
          if (!stopped) {
            listeners.onEnquiries(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Enquiry, 'id'>) })));
          }
        })
        .catch((err) => !stopped && onError(err instanceof Error ? err.message : 'Failed to load enquiries')),
      getDocs(query(collection(db, 'festivals'), ...brandFilter, limit(100)))
        .then((snap) => {
          if (!stopped) {
            listeners.onFestivals(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FestivalEvent, 'id'>) })));
          }
        })
        .catch((err) => !stopped && onError(err instanceof Error ? err.message : 'Failed to load festivals')),
      listeners.onReportSnapshots
        ? getDocs(query(collection(db, 'reportSnapshots'), ...brandFilter, limit(100)))
            .then((snap) => {
              if (!stopped) {
                listeners.onReportSnapshots?.(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReportSnapshot, 'id'>) })),
                );
              }
            })
            .catch((err) => !stopped && onError(err instanceof Error ? err.message : 'Failed to load report snapshots'))
        : Promise.resolve(),
    ]);
  };
  loadSecondaryWorkspaceData();
  const secondaryTimer = window.setInterval(loadSecondaryWorkspaceData, 5 * 60_000);

  return () => {
    stopped = true;
    window.clearInterval(secondaryTimer);
    for (const unsub of unsubs) unsub();
  };
}

/**
 * Subscribes to all workspace collections permitted for `profile`.
 * Global Admin/Manager listens across all brands (or `opts.activeBrandId`); brand-scoped users query only their assigned brands.
 */
export function subscribeToCloudWorkspace(
  profile: UserProfile,
  listeners: CloudWorkspaceListeners,
  onError: (err: string) => void,
  opts: WorkspaceSubscribeOptions = {},
): Unsubscribe {
  const unsubMeta = subscribeToWorkspaceMeta(profile, listeners, onError);
  const unsubCollections = subscribeToWorkspaceCollections(profile, listeners, onError, opts);
  return () => {
    unsubMeta();
    unsubCollections();
  };
}

const brandConnectionsCache = new Map<string, { fetchedAt: number; data: Record<string, SocialConnectionSummary[]> }>();

/** Reads `brands/{brandId}/socialConnectionStatus` on a 5-min cache rather than holding permanent listeners per brand. */
export function subscribeToBrandConnections(
  brandIds: string[],
  onConnections: (connections: Record<string, SocialConnectionSummary[]>) => void,
  onError: (err: string) => void,
): Unsubscribe {
  const clients = getFirebaseClients();
  if (!clients || brandIds.length === 0) {
    onConnections({});
    return () => {};
  }
  const cacheKey = [...brandIds].sort().join(',');
  const cached = brandConnectionsCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60_000) {
    onConnections(cached.data);
  }
  const { db } = clients;
  let stopped = false;
  const load = (force = false) => {
    const latest = brandConnectionsCache.get(cacheKey);
    if (!force && latest && Date.now() - latest.fetchedAt < 5 * 60_000) return;
    void Promise.all(
      brandIds.map(async (brandId) => {
        const snap = await getDocs(collection(db, 'brands', brandId, 'socialConnectionStatus'));
        return [brandId, snap.docs.map((d) => d.data() as SocialConnectionSummary)] as const;
      }),
    )
      .then((entries) => {
        if (stopped) return;
        const map: Record<string, SocialConnectionSummary[]> = {};
        for (const [id, list] of entries) map[id] = list;
        brandConnectionsCache.set(cacheKey, { fetchedAt: Date.now(), data: map });
        onConnections(map);
      })
      .catch((err) => {
        if (!stopped) onError(err instanceof Error ? err.message : 'Failed to load social connections.');
      });
  };
  load(false);
  const timer = window.setInterval(() => load(true), 5 * 60_000);
  return () => {
    stopped = true;
    window.clearInterval(timer);
  };
}

export async function cloudCreateBrand(brand: BrandProfile): Promise<void> {
  if (functionsBaseUrl) {
    await callCloudFunction('brandApi', { action: 'create', name: brand.name, slug: brand.slug, brand });
    return;
  }
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await setDoc(doc(clients.db, 'brands', brand.id), stripUndefined(brand));
}

export async function cloudUpdateBrand(brandId: string, patch: Partial<BrandProfile>): Promise<void> {
  if (functionsBaseUrl) {
    await callCloudFunction('brandApi', { brandId, patch: stripUndefined(patch) });
    return;
  }
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'brands', brandId), stripUndefined({ ...patch, updatedAt: new Date().toISOString() }));
}

export async function cloudConnectSocial(
  brandId: string,
  platform: SocialPlatform,
  payload: {
    accessToken: string;
    accountId: string;
    accountLabel: string;
    expiresAt?: string;
    mode?: string;
    boardId?: string;
    refreshToken?: string;
    clientId?: string;
    clientSecret?: string;
  },
): Promise<void> {
  await callCloudFunction('socialApi', {
    action: 'set-connection',
    brandId,
    platform,
    ...stripUndefined(payload),
  });
}

export async function cloudDisconnectSocial(brandId: string, platform: SocialPlatform): Promise<void> {
  await callCloudFunction('socialApi', {
    action: 'disconnect',
    brandId,
    platform,
  });
}

export async function cloudPublishPostNow(brandId: string, postId: string): Promise<void> {
  await callCloudFunction('socialApi', {
    action: 'publish-now',
    brandId,
    postId,
  });
}

export async function cloudResolveStartedPlatform(
  brandId: string,
  postId: string,
  platform: SocialPlatform,
  resolution: 'not_posted' | 'mark_posted',
  livePostId?: string,
): Promise<{ patch: Partial<SocialPost> }> {
  return callCloudFunction<{ patch: Partial<SocialPost> }>('socialApi', {
    action: 'resolve-started-platform',
    brandId,
    postId,
    platform,
    resolution,
    ...(livePostId?.trim() ? { livePostId: livePostId.trim() } : {}),
  });
}

export async function cloudSyncPublicBio(brandId: string): Promise<void> {
  if (!functionsBaseUrl) return;
  await callCloudFunction('brandApi', {
    action: 'sync-public-bio',
    brandId,
  });
}

export async function cloudCreatePost(post: SocialPost): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await setDoc(doc(clients.db, 'socialPosts', post.id), stripUndefined(post));
}

export async function cloudApprovePost(
  brandId: string,
  postId: string,
  patch: Partial<SocialPost>,
  scheduledAt?: string,
  platforms?: SocialPlatform[],
  forceManualQueue?: boolean,
): Promise<{ patch?: Partial<SocialPost> }> {
  if (functionsBaseUrl) {
    return callCloudFunction<{ ok: boolean; patch?: Partial<SocialPost> }>('socialApi', {
      action: 'approve-post',
      brandId,
      postId,
      scheduledAt,
      platforms,
      forceManualQueue,
    });
  }
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'socialPosts', postId), patch);
  return { patch };
}

export async function cloudMarkManualPosted(
  brandId: string,
  postId: string,
  patch: Partial<SocialPost>,
  liveUrl: string,
  note?: string,
): Promise<void> {
  if (functionsBaseUrl) {
    await callCloudFunction('socialApi', {
      action: 'mark-manual-posted',
      brandId,
      postId,
      liveUrl,
      note,
    });
    return;
  }
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'socialPosts', postId), stripUndefined(patch));
}

export async function cloudToggleFbGroupShare(
  brandId: string,
  postId: string,
  groupId: string,
  groupName: string,
  shared: boolean,
  nextShares: NonNullable<SocialPost['fbGroupShares']>,
): Promise<void> {
  if (functionsBaseUrl) {
    await callCloudFunction('socialApi', {
      action: 'mark-fb-group-shared',
      brandId,
      postId,
      groupId,
      groupName,
      shared,
    });
    return;
  }
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'socialPosts', postId), {
    fbGroupShares: nextShares,
    updatedAt: new Date().toISOString(),
  });
}

export async function cloudUpdatePost(postId: string, patch: Partial<SocialPost>): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'socialPosts', postId), stripUndefined(patch));
}

export async function cloudSaveArticle(article: BrandArticle): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await setDoc(doc(clients.db, 'articles', article.id), stripUndefined(article));
}

export async function cloudUpdateArticle(articleId: string, patch: Partial<BrandArticle>): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'articles', articleId), stripUndefined(patch));
}

export async function cloudDeletePost(postId: string): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await deleteDoc(doc(clients.db, 'socialPosts', postId));
}

export async function cloudDeleteArticle(articleId: string): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await deleteDoc(doc(clients.db, 'articles', articleId));
}

export async function cloudDeleteDesignRequest(requestId: string): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await deleteDoc(doc(clients.db, 'designRequests', requestId));
}

/** Owner 2026-12-14: ties a cover job queued while drafting (by title) to its new article, so it is not doubled. */
export async function cloudLinkCoverRequest(requestId: string, articleId: string): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'designRequests', requestId), { articleId, updatedAt: new Date().toISOString() });
}

export async function cloudSyncArticleStats(
  brandId: string,
  articleId?: string,
): Promise<{ ok: boolean; updatedArticles: number; rows: Array<Record<string, unknown>> }> {
  return callCloudFunction('brandApi', {
    action: 'sync-article-stats',
    brandId,
    ...(articleId ? { articleId } : {}),
  });
}

export async function cloudEmailArticleReport(
  brandId: string,
  articleId: string,
): Promise<{ ok: boolean; message?: string; rows?: Array<Record<string, unknown>> }> {
  return callCloudFunction('brandApi', {
    action: 'email-article-report',
    brandId,
    articleId,
  });
}

export async function cloudCreateTrackedLink(link: TrackedLink): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await setDoc(doc(clients.db, 'trackedLinks', link.code), stripUndefined(link));
  if (link.showInBio && functionsBaseUrl) {
    await cloudSyncPublicBio(link.brandId);
  }
}

export async function cloudUpdateTrackedLinkShowInBio(
  code: string,
  brandId: string,
  showInBio: boolean,
): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'trackedLinks', code), { showInBio });
  if (functionsBaseUrl) {
    await cloudSyncPublicBio(brandId);
  }
}

export async function cloudCreateEnquiry(enquiry: Enquiry): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await setDoc(doc(clients.db, 'enquiries', enquiry.id), stripUndefined(enquiry));
}

export async function cloudUpdateEnquiryStatus(enquiryId: string, status: EnquiryStatus): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await updateDoc(doc(clients.db, 'enquiries', enquiryId), { status });
}

export async function cloudAddFestival(festival: FestivalEvent): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await setDoc(doc(clients.db, 'festivals', festival.id), stripUndefined(festival));
}

export async function cloudSaveShopifyWebhook(
  brandId: string,
  shopDomain: string,
  webhookSecret: string,
): Promise<{ connected: boolean; lastFour?: string; shopDomain?: string; updatedAt?: string }> {
  const res = await callCloudFunction<{
    shopifyIntegration: { connected: boolean; lastFour?: string; shopDomain?: string; updatedAt?: string };
  }>('brandApi', {
    action: 'set-shopify-webhook',
    brandId,
    shopDomain,
    webhookSecret,
  });
  return res.shopifyIntegration;
}

export async function cloudSaveCmsConfig(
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
): Promise<{
  type: WebsiteCmsType;
  autoCanonical: boolean;
  configured?: boolean;
  lastFour?: string;
  detailLabel?: string;
  endpointUrl?: string;
}> {
  const res = await callCloudFunction<{
    websiteCms: {
      type: WebsiteCmsType;
      autoCanonical: boolean;
      configured?: boolean;
      lastFour?: string;
      detailLabel?: string;
      endpointUrl?: string;
    };
  }>('brandApi', {
    action: 'set-cms-config',
    brandId,
    ...input,
  });
  return res.websiteCms;
}

export async function cloudApproveArticle(
  brandId: string,
  articleId: string,
  scheduledPublishAt?: string,
): Promise<{
  status: ArticleStatus;
  nerditSynced?: boolean;
  scheduledPublishAt?: string;
  canonicalUrl?: string;
  message: string;
}> {
  return callCloudFunction('brandApi', {
    action: 'approve-article',
    brandId,
    articleId,
    ...(scheduledPublishAt ? { scheduledPublishAt } : {}),
  });
}

export async function cloudPublishArticleToSite(
  brandId: string,
  articleId: string,
): Promise<{
  status?: ArticleStatus;
  canonicalUrl: string;
  viaDraftImport?: boolean;
  syndicationLinks?: Partial<Record<ArticleSyndicationTarget, string>>;
  syndicationMeta?: BrandArticle['syndicationMeta'];
  message: string;
  promoPostId?: string;
}> {
  return callCloudFunction('brandApi', {
    action: 'publish-article',
    brandId,
    articleId,
  });
}

export async function cloudSaveSyndicationConfig(
  brandId: string,
  input: {
    target?: ArticleSyndicationTarget;
    enabled?: boolean;
    /** Fix 52: the shared account (default) or this brand's own. */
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
): Promise<{
  syndicationTargets: Partial<Record<ArticleSyndicationTarget, SyndicationTargetSummary>>;
  autoCrossPostOnPublish: boolean;
  autoGenerateDailyArticle?: boolean;
  dailyArticleTimeIst?: string;
  dailyArticleTopics?: string[];
  githubActionsRepo?: string;
  indexNowKey?: string;
}> {
  return callCloudFunction('brandApi', {
    action: 'set-syndication-config',
    brandId,
    ...input,
  });
}

export async function cloudStartSyndicationOAuth(
  brandId: string,
  target: 'blogger' | 'wordpress' | 'tumblr',
  input?: { clientId?: string; clientSecret?: string; redirectUri?: string; account?: 'shared' | 'own' },
): Promise<{ url: string }> {
  return callCloudFunction('brandApi', {
    action: 'oauth-start-syndication',
    brandId,
    target,
    ...(input?.account ? { account: input.account } : {}),
    ...(input?.clientId ? { clientId: input.clientId } : {}),
    ...(input?.clientSecret ? { clientSecret: input.clientSecret } : {}),
    ...(input?.redirectUri ? { redirectUri: input.redirectUri } : {}),
  });
}

export async function cloudGenerateDailyPost(
  brandId: string,
): Promise<{ post?: SocialPost; designRequest?: { id: string; topic: string }; message: string }> {
  return callCloudFunction('brandApi', {
    action: 'generate-daily-post',
    brandId,
  });
}

export async function cloudTriggerGithubCrosspost(
  brandId: string,
  workflows?: string[],
): Promise<{ ok: boolean; dispatched: string[]; message: string }> {
  return callCloudFunction('brandApi', {
    action: 'trigger-github-crosspost',
    brandId,
    ...(workflows ? { workflows } : {}),
  });
}

export async function cloudTestDmPermissions(brandId: string): Promise<{
  ok: boolean;
  username?: string;
  hasCommentsAccess?: boolean;
  hasMessagingAccess?: boolean;
  message: string;
}> {
  return callCloudFunction('brandApi', {
    action: 'test-dm-permissions',
    brandId,
  });
}

export async function cloudSyndicateArticle(
  brandId: string,
  articleId: string,
  target: ArticleSyndicationTarget | 'all' = 'all',
  force = false,
): Promise<{
  status?: ArticleStatus;
  syndicationLinks: Partial<Record<ArticleSyndicationTarget, string>>;
  syndicationMeta?: BrandArticle['syndicationMeta'];
  results: Array<{ target: ArticleSyndicationTarget; ok: boolean; url?: string; skipped?: boolean; message: string }>;
  message: string;
}> {
  return callCloudFunction('brandApi', {
    action: 'syndicate-article',
    brandId,
    articleId,
    target,
    force,
  });
}

/** Fix 43: checks a waiting article's URL now (HTTP 200 + canonical); when live, copies start. */
export async function cloudCheckArticleLive(
  brandId: string,
  articleId: string,
): Promise<{
  live: boolean;
  status?: ArticleStatus;
  reason: string;
  liveCheckedAt?: string;
  liveCheckResult?: string;
  syndicationLinks?: Partial<Record<ArticleSyndicationTarget, string>>;
  syndicationMeta?: BrandArticle['syndicationMeta'];
  message: string;
}> {
  return callCloudFunction('brandApi', { action: 'check-article-live', brandId, articleId });
}

export async function cloudUpsertUser(input: {
  uid?: string;
  email: string;
  displayName: string;
  globalRole: GlobalRole | null;
  brandRoles: Record<string, BrandScopedRole>;
  status: UserStatus;
}): Promise<{ user?: UserProfile; authCreated?: boolean; passwordSetupLink?: string }> {
  if (functionsBaseUrl) {
    return callCloudFunction<{ user: UserProfile; authCreated?: boolean; passwordSetupLink?: string }>('teamApi', {
      action: 'upsert-user',
      ...input,
    });
  }
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  const uid = input.uid || `u-${input.email.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  await setDoc(
    doc(clients.db, 'users', uid),
    { ...input, uid, createdAt: new Date().toISOString() },
    { merge: true },
  );
  return {};
}

export async function cloudGenerateInviteLink(email: string): Promise<string> {
  const res = await callCloudFunction<{ passwordSetupLink: string }>('teamApi', {
    action: 'generate-invite-link',
    email,
  });
  return res.passwordSetupLink;
}

export async function cloudBootstrapFirstAdmin(): Promise<UserProfile> {
  const res = await callCloudFunction<{ user: UserProfile }>('teamApi', {
    action: 'bootstrap-first-admin',
  });
  return res.user;
}

export async function cloudSeedStarterWorkspace(): Promise<{ seeded: boolean }> {
  return callCloudFunction<{ seeded: boolean }>('teamApi', {
    action: 'seed-starter-workspace',
  });
}

export async function cloudSyncInsights(brandId: string): Promise<{
  summary: {
    scannedPosts: number;
    updatedPosts: number;
    metricsSynced: number;
    skippedMockOrUnposted: number;
    errors: { postId: string; platform: SocialPlatform; error: string }[];
  };
}> {
  return callCloudFunction('insightsApi', {
    action: 'sync-insights',
    brandId,
  });
}

export async function cloudGenerateMonthlyReport(
  brandId: string,
  month: string,
  sendEmail = false,
): Promise<{ snapshot: ReportSnapshot; emailError?: string }> {
  return callCloudFunction('insightsApi', {
    action: 'generate-monthly-report',
    brandId,
    month,
    sendEmail,
  });
}

export interface ReportEmailInput {
  recipients?: string[];
  mode?: 'godaddy_smtp' | 'resend' | 'webhook';
  endpointUrl?: string;
  apiKey?: string;
  fromEmail?: string;
  fromName?: string;
  replyTo?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  signatureHtml?: string;
  applyToAllBrands?: boolean;
  weeklyReportEnabled?: boolean;
  dailyDigestEnabled?: boolean;
  monthlyReportEnabled?: boolean;
  /** Fix 31: most mails this brand sends a day across all its mail. */
  dailyCap?: number;
}

export async function cloudSaveReportEmailConfig(
  brandId: string,
  input: ReportEmailInput,
): Promise<{ recipientsCount?: number; mode?: string; mailConfig?: BrandProfile['mailConfig']; appliedBrandIds?: string[] }> {
  return callCloudFunction('insightsApi', {
    action: 'set-report-email-config',
    brandId,
    ...input,
  });
}

export async function cloudTestMailConfig(
  brandId: string,
  toEmail?: string,
): Promise<{ sentTo: string[] }> {
  return callCloudFunction('insightsApi', {
    action: 'test-mail-config',
    brandId,
    ...(toEmail ? { toEmail } : {}),
  });
}

export async function cloudListMailData(
  brandId: string,
): Promise<{ subscribers: MailSubscriber[]; campaigns: MailCampaign[] }> {
  return callCloudFunction('insightsApi', {
    action: 'list-mail-data',
    brandId,
  });
}

export async function cloudUpsertSubscribers(
  brandId: string,
  entries: { email: string; name?: string; tags?: string[] }[],
): Promise<{ added: number }> {
  return callCloudFunction('insightsApi', {
    action: 'upsert-subscribers',
    brandId,
    entries,
    // Fix 30: the page sends this only after the owner's consent tick.
    consent: true,
  });
}

export async function cloudToggleSubscriberStatus(
  brandId: string,
  subscriberId: string,
  status: 'subscribed' | 'unsubscribed',
): Promise<{ ok: boolean }> {
  return callCloudFunction('insightsApi', {
    action: 'toggle-subscriber-status',
    brandId,
    subscriberId,
    status,
  });
}

export async function cloudSendNewsletterCampaign(
  brandId: string,
  input: { subject: string; preheader?: string; htmlBody: string; tagFilter?: string },
): Promise<{ campaign: MailCampaign; errors: string[] }> {
  return callCloudFunction('insightsApi', {
    action: 'send-newsletter-campaign',
    brandId,
    ...input,
  });
}

export interface PaidAnalyticsSaveInput {
  metaAdAccountId?: string;
  metaAccessToken?: string;
  googleAdsCustomerId?: string;
  googleAdsLoginCustomerId?: string;
  googleAdsDeveloperToken?: string;
  ga4PropertyId?: string;
  gtmContainerId?: string;
  gtmContainerPath?: string;
  googleRefreshToken?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  clearMetaAccessToken?: boolean;
  clearGoogleAdsDeveloperToken?: boolean;
  clearGoogleRefreshToken?: boolean;
  currency?: string;
  targetCpa?: number | null;
  wasteMinSpend?: number;
}

export async function cloudGetPaidAnalyticsReports(
  brandId: string,
): Promise<{ audit: TrackingAuditResult | null; snapshot: PaidPerformanceSnapshot | null }> {
  return callCloudFunction('insightsApi', {
    action: 'get-paid-analytics-reports',
    brandId,
  });
}

export async function cloudSavePaidAnalyticsConfig(
  brandId: string,
  input: PaidAnalyticsSaveInput,
): Promise<{ paidAnalytics: PaidAnalyticsConfig }> {
  return callCloudFunction('insightsApi', {
    action: 'save-paid-analytics-config',
    brandId,
    ...input,
  });
}

export async function cloudRunTrackingAudit(brandId: string): Promise<{ audit: TrackingAuditResult }> {
  return callCloudFunction('insightsApi', {
    action: 'run-tracking-audit',
    brandId,
  });
}

export async function cloudSyncPaidAnalytics(
  brandId: string,
  periodDays: 7 | 30 | 90 = 30,
): Promise<{ snapshot: PaidPerformanceSnapshot }> {
  return callCloudFunction('insightsApi', {
    action: 'sync-paid-analytics',
    brandId,
    periodDays,
  });
}

export async function cloudSaveGoogleWorkspaceConfig(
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
): Promise<{ googleWorkspace: GoogleWorkspaceConfig }> {
  return callCloudFunction('workspaceApi', {
    action: 'save-google-workspace',
    brandId,
    ...input,
  });
}

export async function cloudProvisionGoogleSheet(
  brandId: string,
  shareEmails?: string[],
): Promise<{
  googleWorkspace: GoogleWorkspaceConfig;
  sharedWith?: string[];
  synced?: { reportsRows: number; postsRows: number; articlesRows: number };
}> {
  return callCloudFunction('workspaceApi', {
    action: 'provision-google-sheet',
    brandId,
    ...(shareEmails ? { shareEmails } : {}),
  });
}

export async function cloudDisconnectGoogleWorkspace(brandId: string): Promise<void> {
  await callCloudFunction('workspaceApi', {
    action: 'disconnect-google-workspace',
    brandId,
  });
}

export async function cloudSyncGoogleSheets(brandId: string): Promise<{
  summary: { syncedTabs: string[]; reportsRows: number; postsRows: number; articlesRows: number; syncedAt: string };
}> {
  return callCloudFunction('workspaceApi', {
    action: 'sync-sheets',
    brandId,
  });
}

export async function cloudBackupMediaToDrive(brandId: string): Promise<{
  summary: {
    uploadedCount: number;
    skippedCount: number;
    patches: { postId: string; driveFileId: string; driveWebViewLink: string }[];
    errors: { postId: string; error: string }[];
    backedUpAt: string;
  };
}> {
  return callCloudFunction('workspaceApi', {
    action: 'backup-drive',
    brandId,
  });
}

/** Fix 53 part 6: the PC's own on-signal (fresh = seen in the last 10 minutes). */
export async function cloudPcBridgeStatus(
  brandId: string,
): Promise<{
  online: boolean;
  seenAt: string | null;
  canvaConnected: boolean;
  providers: string[];
  autoQueuePaused?: boolean;
  pausedBrands?: string[];
}> {
  return callCloudFunction('brandApi', { action: 'pc-bridge-status', brandId });
}

/** Save unattended auto-queue pause settings (`system/pcQueueConfig`). */
export async function cloudSavePcQueueConfig(
  brandId: string,
  input: { autoQueuePaused: boolean; pausedBrands: string[] },
): Promise<{ autoQueuePaused: boolean; pausedBrands: string[]; updatedAt: string }> {
  return callCloudFunction('brandApi', { action: 'pc-queue-config', brandId, ...input });
}

/** Fix 53 part 6: queues a job for the PC (it claims it within a minute while on). */
export async function cloudQueuePcJob(
  brandId: string,
  type: 'write_article' | 'write_post' | 'article_visuals' | 'cover' | 'design_request',
  input: Record<string, string>,
): Promise<{ job: { id: string; status: string }; message: string }> {
  return callCloudFunction('brandApi', { action: 'pc-job-create', brandId, type, input });
}

/** Fix 53 part 5: a design found Canva not connected; the owner gets ONE mail per IST day with the waiting count. */
export async function cloudCanvaWaitingAlert(brandId: string): Promise<{ sent: boolean; waiting?: number }> {
  return callCloudFunction('brandApi', { action: 'canva-waiting-alert', brandId });
}

/** Fix 53: tells the owner (one mail per brand per IST day) that someone tried to write while the bridge was offline. */
export async function cloudBridgeOfflineAlert(brandId: string, what: string): Promise<{ sent: boolean; message: string }> {
  return callCloudFunction('brandApi', { action: 'bridge-offline-alert', brandId, what });
}

/** Fix 53: a new PC writer token (admins only). Returned once; the server keeps only its hash. */
export async function cloudCreateBridgeToken(): Promise<{ token: string }> {
  return callCloudFunction('brandApi', { action: 'create-bridge-token' });
}

export async function cloudCreateDesignRequest(reqItem: DesignRequest): Promise<void> {
  const clients = getFirebaseClients();
  if (!clients) throw new Error('Firebase is not configured.');
  await setDoc(doc(clients.db, 'designRequests', reqItem.id), stripUndefined(reqItem));
}

export async function cloudUpdateDesignRequestStatus(
  brandId: string,
  requestId: string,
  status: 'waiting_for_pc' | 'waiting_for_canva' | 'in_progress' | 'completed' | 'failed',
  jobId?: string,
  /** The job that holds the request now: the server refuses the change if another job holds it. */
  fromJobId?: string,
): Promise<void> {
  await callCloudFunction('workspaceApi', {
    action: 'update-design-request',
    brandId,
    requestId,
    status,
    ...(jobId ? { jobId } : {}),
    ...(fromJobId ? { fromJobId } : {}),
  });
}

/** Part G: the brand's learning summaries (3 small docs, built daily by the scheduler). */
export async function cloudLoadLearning(brandId: string): Promise<{
  learn?: Record<string, unknown>;
  ask?: { signals?: { kind: string; count: number; examples: string[] }[]; commentCount?: number; updatedAt?: string };
  audience?: { ages?: { name: string; value: number }[]; genders?: { name: string; value: number }[]; cities?: { name: string; value: number }[]; onlineHours?: number[]; fetchedAt?: string };
}> {
  const clients = getFirebaseClients();
  if (!clients) return {};
  const read = async (id: string) => {
    try {
      const snap = await getDoc(doc(clients.db, 'brands', brandId, 'meta', id));
      return snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    } catch {
      return undefined;
    }
  };
  const [learn, ask, audience] = await Promise.all([read('learnReport'), read('askSignals'), read('audience')]);
  return { learn, ask: ask as never, audience: audience as never };
}

export const WA_REFRESH_INTERVAL_MS = 5 * 60_000;

interface CachedWhatsAppBrandSnapshot {
  fetchedAt: number;
  threads: WhatsAppThread[];
  outbox: WhatsAppOutboxItem[];
  report: WhatsAppActionReport | null;
  session: WhatsAppSessionState | null;
  accounts: WhatsAppAccountSummary[];
}

const waBrandCache = new Map<string, CachedWhatsAppBrandSnapshot>();
const waAccountsCache = new Map<string, { fetchedAt: number; accounts: WhatsAppAccountSummary[] }>();
const waMessagesCache = new Map<string, { fetchedAt: number; messages: WhatsAppMessage[] }>();

export function invalidateWhatsAppBrandCache(brandId: string): void {
  waBrandCache.delete(brandId);
  waAccountsCache.delete(brandId);
  for (const key of waMessagesCache.keys()) {
    if (key.startsWith(`${brandId}::`)) waMessagesCache.delete(key);
  }
}

/**
 * Fetches WhatsApp report, threads (capped at 150), outbox, session & accounts once,
 * enforcing a 5-minute cooldown unless `force = true` (explicit button click).
 * Eliminates real-time `onSnapshot` read explosions across every message/tab switch.
 */
export async function fetchWhatsAppBrandData(
  brandId: string,
  opts: { force?: boolean } = {},
): Promise<{
  fetchedAt: number;
  threads: WhatsAppThread[];
  outbox: WhatsAppOutboxItem[];
  report: WhatsAppActionReport | null;
  session: WhatsAppSessionState | null;
  accounts: WhatsAppAccountSummary[];
}> {
  const clients = getFirebaseClients();
  if (!clients || !brandId) {
    return { fetchedAt: Date.now(), threads: [], outbox: [], report: null, session: null, accounts: [] };
  }
  const existing = waBrandCache.get(brandId);
  if (!opts.force && existing && Date.now() - existing.fetchedAt < WA_REFRESH_INTERVAL_MS) {
    return existing;
  }
  if (opts.force) {
    for (const key of waMessagesCache.keys()) {
      if (key.startsWith(`${brandId}::`)) waMessagesCache.delete(key);
    }
  }

  const { db } = clients;
  const [chatsSnap, personalSnap, outboxSnap, reportSnap, sessionSnap, accountsSnap] = await Promise.all([
    getDocs(query(collection(db, 'brands', brandId, 'waChats'), orderBy('lastMessageAt', 'desc'), limit(250))),
    getDocs(query(collection(db, 'brands', brandId, 'waChats'), where('label', '==', 'personal'), limit(250))),
    getDocs(query(collection(db, 'brands', brandId, 'waOutbox'), limit(40))),
    getDoc(doc(db, 'brands', brandId, 'waReports', 'latest')),
    getDoc(doc(db, 'brands', brandId, 'waSession', 'state')),
    getDocs(collection(db, 'brands', brandId, 'waAccounts')),
  ]);

  const threadMap = new Map<string, WhatsAppThread>();
  for (const d of chatsSnap.docs) {
    threadMap.set(d.id, { id: d.id, ...(d.data() as Omit<WhatsAppThread, 'id'>) });
  }
  for (const d of personalSnap.docs) {
    if (!threadMap.has(d.id)) {
      threadMap.set(d.id, { id: d.id, ...(d.data() as Omit<WhatsAppThread, 'id'>) });
    }
  }
  const threads = [...threadMap.values()];
  threads.sort((a, b) =>
    String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')) ||
    String(a.customerName || a.phone || '').localeCompare(String(b.customerName || b.phone || '')),
  );

  const outbox = outboxSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WhatsAppOutboxItem, 'id'>) }));
  outbox.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  const report = reportSnap.exists()
    ? { id: reportSnap.id, ...(reportSnap.data() as Omit<WhatsAppActionReport, 'id'>) }
    : null;
  const session = sessionSnap.exists() ? { ...(sessionSnap.data() as WhatsAppSessionState), brandId } : null;
  const accounts = accountsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WhatsAppAccountSummary, 'id'>) }));
  accounts.sort((a, b) => (a.id === 'default' ? -1 : b.id === 'default' ? 1 : a.label.localeCompare(b.label)));

  const next: CachedWhatsAppBrandSnapshot = {
    fetchedAt: Date.now(),
    threads,
    outbox,
    report,
    session,
    accounts,
  };
  waBrandCache.set(brandId, next);
  waAccountsCache.set(brandId, { fetchedAt: next.fetchedAt, accounts });
  return next;
}

/** Lightweight account-only fetch for Settings (never reads `waChats` or `waReports`). */
export async function fetchWhatsAppAccountsData(
  brandId: string,
  opts: { force?: boolean } = {},
): Promise<WhatsAppAccountSummary[]> {
  const clients = getFirebaseClients();
  if (!clients || !brandId) return [];
  const cached = waAccountsCache.get(brandId);
  if (!opts.force && cached && Date.now() - cached.fetchedAt < WA_REFRESH_INTERVAL_MS) {
    return cached.accounts;
  }
  const snap = await getDocs(collection(clients.db, 'brands', brandId, 'waAccounts'));
  const accounts = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WhatsAppAccountSummary, 'id'>) }));
  accounts.sort((a, b) => (a.id === 'default' ? -1 : b.id === 'default' ? 1 : a.label.localeCompare(b.label)));
  waAccountsCache.set(brandId, { fetchedAt: Date.now(), accounts });
  return accounts;
}

export function subscribeToWhatsAppBrandData(
  brandId: string,
  callbacks: {
    onThreads: (threads: WhatsAppThread[]) => void;
    onOutbox: (outbox: WhatsAppOutboxItem[]) => void;
    onReport: (report: WhatsAppActionReport | null) => void;
    onSession?: (session: WhatsAppSessionState | null) => void;
    onAccounts?: (accounts: WhatsAppAccountSummary[]) => void;
    onFetchedAt?: (ts: number) => void;
  },
  onError: (err: string) => void,
): Unsubscribe {
  if (!getFirebaseClients() || !brandId) {
    callbacks.onThreads([]);
    callbacks.onOutbox([]);
    callbacks.onReport(null);
    callbacks.onSession?.(null);
    callbacks.onAccounts?.([]);
    return () => {};
  }
  let cancelled = false;
  const run = (force = false) => {
    void fetchWhatsAppBrandData(brandId, { force })
      .then((data) => {
        if (cancelled) return;
        callbacks.onThreads(data.threads);
        callbacks.onOutbox(data.outbox);
        callbacks.onReport(data.report);
        callbacks.onSession?.(data.session);
        callbacks.onAccounts?.(data.accounts);
        callbacks.onFetchedAt?.(data.fetchedAt);
      })
      .catch((err) => {
        if (!cancelled) onError(err instanceof Error ? err.message : 'Failed to fetch WhatsApp data.');
      });
  };
  run(false);
  const timer = window.setInterval(() => run(true), WA_REFRESH_INTERVAL_MS);
  return () => {
    cancelled = true;
    window.clearInterval(timer);
  };
}

export function subscribeToWhatsAppMessages(
  brandId: string,
  chatId: string,
  onMessages: (msgs: WhatsAppMessage[]) => void,
  onError: (err: string) => void,
  opts: { force?: boolean } = {},
): Unsubscribe {
  const clients = getFirebaseClients();
  if (!clients || !brandId || !chatId) {
    onMessages([]);
    return () => {};
  }
  const cacheKey = `${brandId}::${chatId}`;
  const cached = waMessagesCache.get(cacheKey);
  if (!opts.force && cached && Date.now() - cached.fetchedAt < WA_REFRESH_INTERVAL_MS) {
    onMessages(cached.messages);
    return () => {};
  }
  let cancelled = false;
  void getDocs(query(collection(clients.db, 'brands', brandId, 'waChats', chatId, 'messages'), orderBy('ts', 'desc'), limit(100)))
    .then((snap) => {
      if (cancelled) return;
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WhatsAppMessage, 'id'>) })).reverse();
      waMessagesCache.set(cacheKey, { fetchedAt: Date.now(), messages: list });
      onMessages(list);
    })
    .catch((err) => {
      if (!cancelled) onError(err instanceof Error ? err.message : 'Failed to load messages.');
    });
  return () => {
    cancelled = true;
  };
}

export async function cloudSaveWhatsAppConfig(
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
): Promise<{ whatsapp: BrandWhatsAppConfig; verifyToken?: string }> {
  return callCloudFunction('brandApi', {
    action: 'set-whatsapp-config',
    brandId,
    ...stripUndefined(input),
  });
}

export async function cloudGenerateWhatsAppScannerReport(
  brandId: string,
  input: {
    chats: ScannerChatInput[];
    sourceType?: 'whatsapp_mcp' | 'uploaded_chats' | 'cloud_sync';
    linkedPhone?: string;
    syncEnquiries?: boolean;
  },
): Promise<{ report: WhatsAppActionReport; syncedEnquiries: number; scannerLinked?: boolean }> {
  return callCloudFunction('brandApi', {
    action: 'wa-generate-scanner-report',
    brandId,
    ...stripUndefined(input),
  });
}

export async function cloudSendWhatsAppReply(
  brandId: string,
  chatId: string,
  text: string,
): Promise<{ waMessageId: string }> {
  return callCloudFunction('brandApi', { action: 'wa-send-reply', brandId, chatId, text });
}

export async function cloudApproveWhatsAppDraft(
  brandId: string,
  outboxId: string,
  text?: string,
): Promise<{ waMessageId: string }> {
  return callCloudFunction('brandApi', {
    action: 'wa-approve-draft',
    brandId,
    outboxId,
    ...(text !== undefined ? { text } : {}),
  });
}

export async function cloudDiscardWhatsAppDraft(brandId: string, outboxId: string): Promise<void> {
  await callCloudFunction('brandApi', { action: 'wa-discard-draft', brandId, outboxId });
}

export async function cloudMarkWhatsAppDone(brandId: string, chatId: string, status: 'open' | 'done'): Promise<void> {
  await callCloudFunction('brandApi', { action: 'wa-mark-done', brandId, chatId, status });
}

export async function cloudClearWhatsAppData(brandId: string, chatId?: string): Promise<void> {
  await callCloudFunction('brandApi', { action: 'wa-clear-data', brandId, ...(chatId ? { chatId } : {}) });
}

export async function cloudStartWhatsAppCloudScanner(
  brandId: string,
  opts?: string | { pairingPhone?: string; accountId?: string; label?: string },
): Promise<WhatsAppSessionState> {
  const norm = typeof opts === 'string' ? { pairingPhone: opts } : opts ?? {};
  return callCloudFunction('brandApi', {
    action: 'wa-scanner-start',
    brandId,
    ...(norm.accountId?.trim() ? { accountId: norm.accountId.trim() } : {}),
    ...(norm.label?.trim() ? { label: norm.label.trim() } : {}),
    ...(norm.pairingPhone?.trim() ? { pairingPhone: norm.pairingPhone.trim() } : {}),
  });
}

export async function cloudGetWhatsAppScannerStatus(
  brandId: string,
  accountId?: string,
): Promise<WhatsAppSessionState> {
  return callCloudFunction('brandApi', {
    action: 'wa-scanner-status',
    brandId,
    ...(accountId?.trim() ? { accountId: accountId.trim() } : {}),
  });
}

export async function cloudLogoutWhatsAppScanner(
  brandId: string,
  accountId?: string,
): Promise<WhatsAppSessionState> {
  return callCloudFunction('brandApi', {
    action: 'wa-scanner-logout',
    brandId,
    ...(accountId?.trim() ? { accountId: accountId.trim() } : {}),
  });
}

export async function cloudDeleteWhatsAppAccount(brandId: string, accountId: string): Promise<void> {
  await callCloudFunction('brandApi', { action: 'wa-delete-account', brandId, accountId });
}

export async function cloudSyncWhatsAppScannerReport(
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
  return callCloudFunction('brandApi', {
    action: 'wa-scanner-sync-report',
    brandId,
    sinceDays: input?.sinceDays ?? 30,
    syncEnquiries: Boolean(input?.syncEnquiries),
    ...(input?.force ? { force: true } : {}),
    ...(input?.accountId ? { accountId: input.accountId } : {}),
    ...(input?.messagesPerChat ? { messagesPerChat: input.messagesPerChat } : {}),
    ...(input?.maxChatsPerSync ? { maxChatsPerSync: input.maxChatsPerSync } : {}),
    ...(input?.includeMedia !== undefined ? { includeMedia: input.includeMedia } : {}),
  });
}

export async function cloudUpdateWhatsAppThread(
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
  await callCloudFunction('brandApi', {
    action: 'wa-update-thread',
    brandId,
    chatId,
    ...stripUndefined(patch),
  });
}

export async function cloudGetWhatsAppMcpToken(
  brandId: string,
): Promise<{ hasMcpToken: boolean; mcpToken: string | null; mcpTokenLastFour: string | null }> {
  return callCloudFunction('brandApi', { action: 'wa-get-mcp-token', brandId });
}

export async function cloudRotateWhatsAppMcpToken(
  brandId: string,
): Promise<{ mcpToken: string; mcpTokenLastFour: string }> {
  return callCloudFunction('brandApi', { action: 'wa-rotate-mcp-token', brandId });
}

export async function cloudGetAdminMcpToken(): Promise<{
  hasToken: boolean;
  mcpToken: string | null;
  mcpTokenLastFour: string | null;
}> {
  return callCloudFunction('teamApi', { action: 'admin-mcp-token' });
}

export async function cloudRotateAdminMcpToken(): Promise<{
  hasToken: boolean;
  mcpToken: string;
  mcpTokenLastFour: string;
}> {
  return callCloudFunction('teamApi', { action: 'admin-mcp-rotate-token' });
}

/* ---------- Free-plan usage report (owner 2026-12-15, Admins only) ---------- */

export interface ServerUsageReport {
  checkedAt: string;
  projectId: string;
  storageBucket?: string;
  storageLocation?: string;
  storageBucketFree?: boolean;
  statuses: import('@brand-studio/shared').UsageMetricStatus[];
  worstLevel: import('@brand-studio/shared').UsageLevel;
  lastAlert?: { at: string; lines: string[]; levels: Array<{ id: string; level: string }> };
}

export interface ServerUsageResponse {
  report: ServerUsageReport | null;
  recipients: import('@brand-studio/shared').UsageAlertRecipient[];
  recipientsSaved: boolean;
  brands: Array<{ id: string; name: string }>;
}

export async function loadServerUsage(): Promise<ServerUsageResponse> {
  return callCloudFunction<ServerUsageResponse>('teamApi', { action: 'usage-report' });
}

export async function checkServerUsageNow(): Promise<{ report: ServerUsageReport; alerted: string[]; mailsSent: number }> {
  return callCloudFunction('teamApi', { action: 'usage-check-now' });
}

export async function saveServerUsageRecipients(
  recipients: import('@brand-studio/shared').UsageAlertRecipient[],
): Promise<{ recipients: import('@brand-studio/shared').UsageAlertRecipient[] }> {
  return callCloudFunction('teamApi', { action: 'usage-alert-settings', recipients });
}

/** Server use history (owner ask, 2026-12-17): India days of one month, months of one year, and every year. */
export interface ServerUsageHistory {
  month: string;
  year: string;
  lastRunAt: string | null;
  lastError: string | null;
  days: import('@brand-studio/shared').UsageDayRecord[];
  months: import('@brand-studio/shared').UsageRollupRecord[];
  years: import('@brand-studio/shared').UsageRollupRecord[];
}

export async function loadServerUsageHistory(month?: string, year?: string): Promise<ServerUsageHistory> {
  return callCloudFunction<ServerUsageHistory>('teamApi', { action: 'usage-history', month, year });
}

/** One read per session for the Admin banner (no live listener). */
export async function readServerUsageBanner(): Promise<Pick<ServerUsageReport, 'worstLevel' | 'checkedAt' | 'statuses'> | null> {
  const clients = getFirebaseClients();
  if (!clients) return null;
  const snap = await getDoc(doc(clients.db, 'platformUsage/latest'));
  if (!snap.exists()) return null;
  const d = snap.data() as Partial<ServerUsageReport>;
  if (!d.worstLevel || !Array.isArray(d.statuses)) return null;
  return { worstLevel: d.worstLevel, checkedAt: String(d.checkedAt || ''), statuses: d.statuses };
}
