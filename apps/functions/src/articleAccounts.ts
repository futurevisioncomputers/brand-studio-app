import { articleSitesFor, type ArticleSyndicationTarget, type SyndicationTargetSummary } from '@brand-studio/shared';
import { maskSyndicationSummary, type BrandSyndicationSecretsMap, type SyndicationTargetSecret } from './articleSyndication';

/**
 * Fix 52: one account per article site, shared by all brands (`systemSecrets/articleAccounts`, Admin SDK only),
 * unless a brand connects its own. The brand's own row keeps the per-brand switches (on/off, post on publish).
 */
export type AccountSource = 'shared' | 'own';

export const SHARED_ARTICLE_ACCOUNTS_DOC = 'systemSecrets/articleAccounts';

/** The account fields: keys, tokens and the account's own ids. Everything else on a row is the brand's choice. */
export const ACCOUNT_FIELDS = [
  'apiKey',
  'accessToken',
  'refreshToken',
  'clientId',
  'clientSecret',
  'publicationId',
  'siteUrl',
  'blogId',
  'username',
  'appPassword',
  'accountLabel',
] as const satisfies ReadonlyArray<keyof SyndicationTargetSecret>;

export function hasAccountKeys(entry?: Partial<SyndicationTargetSecret>): boolean {
  return Boolean(entry && (entry.apiKey || entry.accessToken || entry.refreshToken || entry.appPassword));
}

/** Which account a brand's row uses. Rows saved before fix 52 with their own keys stay on their own account. */
export function accountSourceFor(entry?: SyndicationTargetSecret): AccountSource {
  if (entry?.useOwnAccount === true) return 'own';
  if (entry?.useOwnAccount === false) return 'shared';
  return hasAccountKeys(entry) ? 'own' : 'shared';
}

export function pickAccountFields(entry?: Partial<SyndicationTargetSecret>): Partial<SyndicationTargetSecret> {
  const out: Partial<SyndicationTargetSecret> = {};
  if (!entry) return out;
  for (const k of ACCOUNT_FIELDS) {
    if (entry[k] !== undefined) (out as Record<string, unknown>)[k] = entry[k];
  }
  return out;
}

/** What a post or a token refresh may write back to the shared account: its account fields only. */
export function sharedAccountPatch(patch: Partial<SyndicationTargetSecret>): Partial<SyndicationTargetSecret> {
  return { ...pickAccountFields(patch), ...(patch.updatedAt ? { updatedAt: patch.updatedAt } : {}) };
}

/**
 * The secrets each site posts with: the brand's own row, or the shared account's keys under the brand's own
 * switches. A site the brand has not turned on is never posted, whatever the shared account holds.
 */
export function effectiveSecretsMap(
  brandMap: BrandSyndicationSecretsMap,
  sharedMap: BrandSyndicationSecretsMap,
): { map: BrandSyndicationSecretsMap; sources: Partial<Record<ArticleSyndicationTarget, AccountSource>> } {
  const map: BrandSyndicationSecretsMap = {};
  const sources: Partial<Record<ArticleSyndicationTarget, AccountSource>> = {};
  for (const t of Object.keys(brandMap) as ArticleSyndicationTarget[]) {
    const own = brandMap[t];
    if (!own) continue;
    const source = accountSourceFor(own);
    sources[t] = source;
    if (source === 'own') {
      map[t] = own;
      continue;
    }
    const shared = sharedMap[t];
    map[t] = {
      ...pickAccountFields(shared),
      target: t,
      enabled: own.enabled,
      autoPostOnPublish: own.autoPostOnPublish,
      useOwnAccount: false,
      updatedAt: shared?.updatedAt || own.updatedAt,
    };
  }
  return { map, sources };
}

/** The account fields a Settings save carries: keys only when typed (blank keeps the saved one), ids as given. */
export function accountFieldsFromBody(body: Record<string, unknown> | undefined): Partial<SyndicationTargetSecret> {
  const out: Record<string, string> = {};
  for (const k of ['apiKey', 'accessToken', 'appPassword', 'clientId', 'clientSecret', 'refreshToken'] as const) {
    if (body?.[k]) out[k] = String(body[k]).trim();
  }
  for (const k of ['publicationId', 'siteUrl', 'blogId', 'username', 'accountLabel'] as const) {
    if (body?.[k] !== undefined) out[k] = String(body[k]).trim();
  }
  return out as Partial<SyndicationTargetSecret>;
}

/** The masked row Settings shows for one brand's site, saying which account it uses. */
export function rowSummary(
  target: ArticleSyndicationTarget,
  brandEntry: SyndicationTargetSecret,
  sharedMap: BrandSyndicationSecretsMap,
): SyndicationTargetSummary {
  const { map, sources } = effectiveSecretsMap({ [target]: brandEntry }, sharedMap);
  return { ...maskSyndicationSummary(target, map[target] as SyndicationTargetSecret), account: sources[target] ?? 'shared' };
}

/** Fix 26: only the sites this brand is offered (no Telegraph or Medium; Dev.to, Hashnode and Gist for tech brands only). */
export function offeredSecretsMap<T>(
  brand: { id: string; techBrand?: boolean },
  map: Partial<Record<ArticleSyndicationTarget, T>>,
): Partial<Record<ArticleSyndicationTarget, T>> {
  const offered = new Set(articleSitesFor(brand));
  const out: Partial<Record<ArticleSyndicationTarget, T>> = {};
  for (const [t, v] of Object.entries(map) as [ArticleSyndicationTarget, T][]) {
    if (offered.has(t)) out[t] = v;
  }
  return out;
}
