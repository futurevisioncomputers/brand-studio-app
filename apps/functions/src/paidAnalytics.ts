import {
  analyzeWebsiteTrackingHtml,
  computeBlendedPaidSummary,
  type AdCampaignPerformance,
  type AdChannelMetrics,
  type BrandProfile,
  type Enquiry,
  type PaidAnalyticsConfig,
  type PaidPerformanceSnapshot,
  type TrackingAuditResult,
} from '@brand-studio/shared';
import { FACEBOOK_GRAPH, type FetchLike } from './livePublisher';
import { resolveGoogleWorkspaceAccessToken, type GoogleWorkspaceSecret } from './googleWorkspace';

export interface PaidAnalyticsSecret {
  metaAdAccountId?: string;
  metaAccessToken?: string;
  googleAdsCustomerId?: string;
  googleAdsLoginCustomerId?: string;
  googleAdsDeveloperToken?: string;
  ga4PropertyId?: string;
  gtmContainerId?: string;
  gtmContainerPath?: string;
  googleAccessToken?: string;
  googleRefreshToken?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  googleExpiresAt?: string;
  updatedAt: string;
}

function maskPaidSecrets(text: string, secret?: PaidAnalyticsSecret | null): string {
  let out = String(text || '');
  if (!secret) return out;
  for (const val of [
    secret.metaAccessToken,
    secret.googleAdsDeveloperToken,
    secret.googleAccessToken,
    secret.googleRefreshToken,
    secret.googleClientSecret,
  ]) {
    if (val && val.length > 4) out = out.split(val).join('***');
  }
  return out;
}

async function readJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const raw = await res.text();
  try {
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return { message: raw.slice(0, 240) };
  }
}

/** Ensures only public HTTPS websites are scanned by the Conversion Tracking Auditor (SSRF guard). */
export function assertSafePublicWebsiteUrl(rawUrl: string): string {
  const clean = String(rawUrl || '').trim();
  if (!clean) throw new Error('Brand website URL is required to run a tracking audit.');
  const normalized = clean.startsWith('http://') || clean.startsWith('https://') ? clean : `https://${clean}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Invalid brand website URL.');
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error('Website URL must use http:// or https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\.\d+\.\d+\.\d+$/.test(host) ||
    /^192\.168\.\d+\.\d+$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)
  ) {
    throw new Error('Private or internal hostnames cannot be scanned.');
  }
  return parsed.toString();
}

export function maskPaidAnalyticsSummary(
  brandConfig: PaidAnalyticsConfig | undefined,
  secret: PaidAnalyticsSecret | null,
  hasFacebookFallback: boolean,
  hasGoogleFallback: boolean,
): PaidAnalyticsConfig {
  const metaAdAccountId = secret?.metaAdAccountId || brandConfig?.metaAdAccountId;
  const googleAdsCustomerId = secret?.googleAdsCustomerId || brandConfig?.googleAdsCustomerId;
  const ga4PropertyId = secret?.ga4PropertyId || brandConfig?.ga4PropertyId;
  const gtmContainerId = secret?.gtmContainerId || brandConfig?.gtmContainerId;
  const gtmContainerPath = secret?.gtmContainerPath || brandConfig?.gtmContainerPath;

  return {
    ...(metaAdAccountId ? { metaAdAccountId } : {}),
    metaConnected: Boolean(metaAdAccountId && (secret?.metaAccessToken || hasFacebookFallback)),
    ...(googleAdsCustomerId ? { googleAdsCustomerId } : {}),
    googleAdsConnected: Boolean(
      googleAdsCustomerId &&
        secret?.googleAdsDeveloperToken &&
        (secret?.googleRefreshToken || secret?.googleAccessToken || hasGoogleFallback),
    ),
    ...(ga4PropertyId ? { ga4PropertyId } : {}),
    ga4Connected: Boolean(ga4PropertyId && (secret?.googleRefreshToken || secret?.googleAccessToken || hasGoogleFallback)),
    ...(gtmContainerId ? { gtmContainerId } : {}),
    ...(gtmContainerPath ? { gtmContainerPath } : {}),
    gtmConnected: Boolean(
      (gtmContainerPath || gtmContainerId) && (secret?.googleRefreshToken || secret?.googleAccessToken || hasGoogleFallback),
    ),
    currency: brandConfig?.currency || 'INR',
    ...(brandConfig?.targetCpa ? { targetCpa: brandConfig.targetCpa } : {}),
    ...(brandConfig?.wasteMinSpend ? { wasteMinSpend: brandConfig.wasteMinSpend } : {}),
    updatedAt: secret?.updatedAt || brandConfig?.updatedAt || new Date().toISOString(),
  };
}

async function resolvePaidGoogleToken(
  secret: PaidAnalyticsSecret | null,
  googleFallback: GoogleWorkspaceSecret | null,
  f: FetchLike,
  onPaidGoogleRefresh?: (patch: Partial<PaidAnalyticsSecret>) => Promise<void>,
): Promise<string | null> {
  if (secret?.googleRefreshToken || secret?.googleAccessToken) {
    const wsLike: GoogleWorkspaceSecret = {
      accessToken: secret.googleAccessToken,
      refreshToken: secret.googleRefreshToken,
      clientId: secret.googleClientId || googleFallback?.clientId,
      clientSecret: secret.googleClientSecret || googleFallback?.clientSecret,
      expiresAt: secret.googleExpiresAt,
      updatedAt: secret.updatedAt,
    };
    return resolveGoogleWorkspaceAccessToken(wsLike, {
      fetch: f,
      onSecretRefresh: async (patch) => {
        await onPaidGoogleRefresh?.({
          ...(patch.accessToken ? { googleAccessToken: patch.accessToken } : {}),
          ...(patch.expiresAt ? { googleExpiresAt: patch.expiresAt } : {}),
          updatedAt: new Date().toISOString(),
        });
      },
    });
  }
  if (googleFallback && (googleFallback.accessToken || googleFallback.refreshToken)) {
    return resolveGoogleWorkspaceAccessToken(googleFallback, { fetch: f });
  }
  return null;
}

/** Crawls the brand's live website HTML + queries GA4/GTM APIs (if connected) to grade conversion tracking. */
export async function runLiveConversionTrackingAudit(
  brand: Pick<BrandProfile, 'id' | 'website' | 'paidAnalytics'>,
  opts: {
    secret?: PaidAnalyticsSecret | null;
    googleWorkspaceFallback?: GoogleWorkspaceSecret | null;
    onPaidGoogleRefresh?: (patch: Partial<PaidAnalyticsSecret>) => Promise<void>;
    fetch?: FetchLike;
    nowIso?: string;
  } = {},
): Promise<TrackingAuditResult> {
  const f = opts.fetch ?? fetch;
  const targetUrl = assertSafePublicWebsiteUrl(brand.website);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl?.abort(), 12_000);
  let html = '';
  try {
    const pageRes = await f(targetUrl, {
      headers: { 'User-Agent': 'BrandStudio-TrackingAudit/1.0' },
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    if (!pageRes.ok) {
      throw new Error(`Website returned HTTP ${pageRes.status} while scanning ${targetUrl}.`);
    }
    html = await pageRes.text();
  } finally {
    clearTimeout(timer);
  }

  let ga4ApiKeyEvents: number | undefined;
  let gtmTagCount: number | undefined;
  const googleToken = await resolvePaidGoogleToken(
    opts.secret ?? null,
    opts.googleWorkspaceFallback ?? null,
    f,
    opts.onPaidGoogleRefresh,
  ).catch(() => null);

  const ga4Prop = (opts.secret?.ga4PropertyId || brand.paidAnalytics?.ga4PropertyId || '').replace(/^properties\//, '').trim();
  if (googleToken && ga4Prop) {
    try {
      const keRes = await f(
        `https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(ga4Prop)}/keyEvents`,
        { headers: { Authorization: `Bearer ${googleToken}` } },
      );
      if (keRes.ok) {
        const keBody = await readJsonSafe(keRes);
        const list = Array.isArray(keBody.keyEvents) ? keBody.keyEvents : [];
        ga4ApiKeyEvents = list.length;
      }
    } catch {
      // Non-fatal if analytics.readonly wasn't granted yet; HTML check still finishes cleanly.
    }
  }

  const gtmPath = (opts.secret?.gtmContainerPath || brand.paidAnalytics?.gtmContainerPath || '').replace(/^\/+/, '').trim();
  if (googleToken && gtmPath && /^accounts\/[^/]+\/containers\/[^/]+/.test(gtmPath)) {
    try {
      const verRes = await f(
        `https://www.googleapis.com/tagmanager/v2/${gtmPath}/versions:live`,
        { headers: { Authorization: `Bearer ${googleToken}` } },
      );
      if (verRes.ok) {
        const verBody = await readJsonSafe(verRes);
        const tags = Array.isArray(verBody.tag) ? verBody.tag : [];
        gtmTagCount = tags.length;
      }
    } catch {
      // Non-fatal if tagmanager.readonly wasn't granted yet.
    }
  }

  return analyzeWebsiteTrackingHtml(brand.id, targetUrl, html, {
    ga4ApiKeyEvents,
    gtmTagCount,
    nowIso: opts.nowIso,
  });
}

const LEAD_OR_CONVERSION_ACTIONS = new Set([
  'lead',
  'onsite_conversion.lead_grouped',
  'offsite_conversion.fb_pixel_lead',
  'offsite_conversion.fb_pixel_purchase',
  'purchase',
  'omni_purchase',
  'contact_total',
  'onsite_conversion.messaging_conversation_started_7d',
]);

function extractMetaActionStats(actionsRaw: unknown, actionValuesRaw: unknown): { conversions: number; value: number } {
  let conversions = 0;
  let value = 0;
  if (Array.isArray(actionsRaw)) {
    for (const entry of actionsRaw as { action_type?: string; value?: string | number }[]) {
      if (entry.action_type && LEAD_OR_CONVERSION_ACTIONS.has(entry.action_type)) {
        conversions += Number(entry.value) || 0;
      }
    }
  }
  if (Array.isArray(actionValuesRaw)) {
    for (const entry of actionValuesRaw as { action_type?: string; value?: string | number }[]) {
      if (entry.action_type && LEAD_OR_CONVERSION_ACTIONS.has(entry.action_type)) {
        value += Number(entry.value) || 0;
      }
    }
  }
  return {
    conversions: Math.round(conversions * 100) / 100,
    value: Math.round(value * 100) / 100,
  };
}

/** Fetches Meta Ads campaign-level spend, clicks, conversions & ROAS (`last_7d` | `last_30d` | `last_90d`). */
export async function fetchMetaAdsPerformance(
  secret: PaidAnalyticsSecret,
  periodDays: 7 | 30 | 90,
  f: FetchLike = fetch,
): Promise<{ channel: AdChannelMetrics; campaigns: AdCampaignPerformance[] }> {
  const rawAcct = String(secret.metaAdAccountId || '').trim();
  const token = String(secret.metaAccessToken || '').trim();
  if (!rawAcct || !token) {
    throw new Error('Meta Ad Account ID (`act_...`) and access token with `ads_read` are required.');
  }
  const actId = rawAcct.startsWith('act_') ? rawAcct : `act_${rawAcct}`;
  const datePreset = periodDays === 7 ? 'last_7d' : periodDays === 90 ? 'last_90d' : 'last_30d';

  const url =
    `${FACEBOOK_GRAPH}/${encodeURIComponent(actId)}/insights` +
    `?level=campaign&date_preset=${datePreset}` +
    `&fields=campaign_id,campaign_name,spend,impressions,clicks,actions,action_values` +
    `&limit=100&access_token=${encodeURIComponent(token)}`;

  const res = await f(url);
  const body = await readJsonSafe(res);
  if (!res.ok) {
    const errMsg = (body.error as { message?: string } | undefined)?.message || body.message || res.statusText;
    throw new Error(maskPaidSecrets(`Meta Ads ${res.status}: ${String(errMsg || 'insights failed')}`, secret));
  }

  const rows = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
  let spend = 0;
  let impressions = 0;
  let clicks = 0;
  let conversions = 0;
  let conversionValue = 0;

  const campaigns: AdCampaignPerformance[] = rows.map((row, idx) => {
    const rowSpend = Math.round((Number(row.spend) || 0) * 100) / 100;
    const rowImp = Number(row.impressions) || 0;
    const rowClicks = Number(row.clicks) || 0;
    const { conversions: rowConv, value: rowVal } = extractMetaActionStats(row.actions, row.action_values);

    spend += rowSpend;
    impressions += rowImp;
    clicks += rowClicks;
    conversions += rowConv;
    conversionValue += rowVal;

    return {
      id: String(row.campaign_id || `meta-${idx}`),
      channel: 'meta_ads',
      name: String(row.campaign_name || `Meta Campaign #${idx + 1}`),
      type: 'campaign',
      spend: rowSpend,
      impressions: rowImp,
      clicks: rowClicks,
      conversions: rowConv,
      conversionValue: rowVal,
      cpa: rowConv > 0 ? Math.round((rowSpend / rowConv) * 100) / 100 : null,
    };
  });

  const cleanSpend = Math.round(spend * 100) / 100;
  const cleanConv = Math.round(conversions * 100) / 100;
  const cleanVal = Math.round(conversionValue * 100) / 100;

  return {
    channel: {
      channel: 'meta_ads',
      label: 'Meta Ads (IG + FB)',
      spend: cleanSpend,
      impressions,
      clicks,
      conversions: cleanConv,
      conversionValue: cleanVal,
      cpa: cleanConv > 0 ? Math.round((cleanSpend / cleanConv) * 100) / 100 : null,
      roas: cleanSpend > 0 && cleanVal > 0 ? Math.round((cleanVal / cleanSpend) * 100) / 100 : null,
    },
    campaigns,
  };
}

/** Fetches GA4 Data API v1beta sessions & key events (`conversions`). */
export async function fetchGa4Summary(
  propertyId: string,
  accessToken: string,
  periodDays: 7 | 30 | 90,
  f: FetchLike = fetch,
): Promise<{ sessions: number; keyEvents: number }> {
  const cleanProp = propertyId.replace(/^properties\//, '').trim();
  const res = await f(
    `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(cleanProp)}:runReport`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        dateRanges: [{ startDate: `${periodDays}daysAgo`, endDate: 'today' }],
        metrics: [{ name: 'sessions' }, { name: 'conversions' }],
      }),
    },
  );
  const body = await readJsonSafe(res);
  if (!res.ok) {
    const errMsg = (body.error as { message?: string } | undefined)?.message || body.message || res.statusText;
    throw new Error(`GA4 API ${res.status}: ${String(errMsg || 'report failed')}`);
  }
  const rows = Array.isArray(body.rows) ? (body.rows as { metricValues?: { value?: string }[] }[]) : [];
  let sessions = 0;
  let keyEvents = 0;
  for (const r of rows) {
    sessions += Number(r.metricValues?.[0]?.value) || 0;
    keyEvents += Number(r.metricValues?.[1]?.value) || 0;
  }
  return { sessions: Math.round(sessions), keyEvents: Math.round(keyEvents * 100) / 100 };
}

/** Fetches Google Ads REST campaign spend, clicks, conversions & ROAS when Developer Token + Customer ID are configured. */
export async function fetchGoogleAdsPerformance(
  secret: PaidAnalyticsSecret,
  accessToken: string,
  periodDays: 7 | 30 | 90,
  f: FetchLike = fetch,
): Promise<{ channel: AdChannelMetrics; campaigns: AdCampaignPerformance[] }> {
  const custId = String(secret.googleAdsCustomerId || '').replace(/[^\d]/g, '');
  const devToken = String(secret.googleAdsDeveloperToken || '').trim();
  if (!custId || !devToken) {
    throw new Error('Google Ads Customer ID and Developer Token are required.');
  }
  const rangeClause = periodDays === 7 ? 'LAST_7_DAYS' : periodDays === 90 ? 'LAST_90_DAYS' : 'LAST_30_DAYS';
  const query = `
    SELECT campaign.id, campaign.name, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value
    FROM campaign
    WHERE segments.date DURING ${rangeClause} AND metrics.impressions > 0
  `;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'developer-token': devToken,
    'Content-Type': 'application/json',
  };
  if (secret.googleAdsLoginCustomerId?.trim()) {
    headers['login-customer-id'] = secret.googleAdsLoginCustomerId.replace(/[^\d]/g, '');
  }

  const res = await f(`https://googleads.googleapis.com/v18/customers/${custId}/googleAds:search`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query }),
  });
  const body = await readJsonSafe(res);
  if (!res.ok) {
    const errMsg = (body.error as { message?: string } | undefined)?.message || body.message || res.statusText;
    throw new Error(maskPaidSecrets(`Google Ads ${res.status}: ${String(errMsg || 'query failed')}`, secret));
  }

  const rows = Array.isArray(body.results)
    ? (body.results as { campaign?: { id?: string; name?: string }; metrics?: Record<string, unknown> }[])
    : [];
  let spend = 0;
  let impressions = 0;
  let clicks = 0;
  let conversions = 0;
  let conversionValue = 0;

  const campaigns: AdCampaignPerformance[] = rows.map((row, idx) => {
    const m = row.metrics ?? {};
    const rowSpend = Math.round(((Number(m.costMicros ?? m.cost_micros) || 0) / 1_000_000) * 100) / 100;
    const rowImp = Number(m.impressions) || 0;
    const rowClicks = Number(m.clicks) || 0;
    const rowConv = Math.round((Number(m.conversions) || 0) * 100) / 100;
    const rowVal = Math.round((Number(m.conversionsValue ?? m.conversions_value) || 0) * 100) / 100;

    spend += rowSpend;
    impressions += rowImp;
    clicks += rowClicks;
    conversions += rowConv;
    conversionValue += rowVal;

    return {
      id: String(row.campaign?.id || `gads-${idx}`),
      channel: 'google_ads',
      name: String(row.campaign?.name || `Google Ads #${idx + 1}`),
      type: 'campaign',
      spend: rowSpend,
      impressions: rowImp,
      clicks: rowClicks,
      conversions: rowConv,
      conversionValue: rowVal,
      cpa: rowConv > 0 ? Math.round((rowSpend / rowConv) * 100) / 100 : null,
    };
  });

  const cleanSpend = Math.round(spend * 100) / 100;
  const cleanConv = Math.round(conversions * 100) / 100;
  const cleanVal = Math.round(conversionValue * 100) / 100;

  return {
    channel: {
      channel: 'google_ads',
      label: 'Google Ads',
      spend: cleanSpend,
      impressions,
      clicks,
      conversions: cleanConv,
      conversionValue: cleanVal,
      cpa: cleanConv > 0 ? Math.round((cleanSpend / cleanConv) * 100) / 100 : null,
      roas: cleanSpend > 0 && cleanVal > 0 ? Math.round((cleanVal / cleanSpend) * 100) / 100 : null,
    },
    campaigns,
  };
}

/** Syncs all configured native Paid Ads (Meta + Google Ads) + GA4 sources and computes Blended ROI & Wasted Spend cuts. */
export async function syncBrandPaidAnalytics(
  brand: Pick<BrandProfile, 'id' | 'paidAnalytics'>,
  secret: PaidAnalyticsSecret | null,
  enquiries: readonly Enquiry[],
  opts: {
    periodDays?: 7 | 30 | 90;
    googleWorkspaceFallback?: GoogleWorkspaceSecret | null;
    onPaidGoogleRefresh?: (patch: Partial<PaidAnalyticsSecret>) => Promise<void>;
    fetch?: FetchLike;
    nowIso?: string;
  } = {},
): Promise<PaidPerformanceSnapshot> {
  const f = opts.fetch ?? fetch;
  const periodDays = opts.periodDays ?? 30;
  const channels: AdChannelMetrics[] = [];
  const campaigns: AdCampaignPerformance[] = [];
  const warnings: string[] = [];

  if (secret?.metaAdAccountId && secret?.metaAccessToken) {
    try {
      const meta = await fetchMetaAdsPerformance(secret, periodDays, f);
      channels.push(meta.channel);
      campaigns.push(...meta.campaigns);
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : 'Meta Ads sync failed.');
    }
  }

  let totalSessions: number | undefined;
  let ga4KeyEvents: number | undefined;
  const googleToken = await resolvePaidGoogleToken(
    secret,
    opts.googleWorkspaceFallback ?? null,
    f,
    opts.onPaidGoogleRefresh,
  ).catch((err) => {
    warnings.push(err instanceof Error ? err.message : 'Google OAuth refresh failed.');
    return null;
  });

  if (googleToken && secret?.googleAdsCustomerId && secret?.googleAdsDeveloperToken) {
    try {
      const gads = await fetchGoogleAdsPerformance(secret, googleToken, periodDays, f);
      channels.push(gads.channel);
      campaigns.push(...gads.campaigns);
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : 'Google Ads sync failed.');
    }
  }

  const ga4Prop = (secret?.ga4PropertyId || brand.paidAnalytics?.ga4PropertyId || '').trim();
  if (googleToken && ga4Prop) {
    try {
      const ga4 = await fetchGa4Summary(ga4Prop, googleToken, periodDays, f);
      totalSessions = ga4.sessions;
      ga4KeyEvents = ga4.keyEvents;
    } catch (err) {
      warnings.push(err instanceof Error ? err.message : 'GA4 Data API sync failed.');
    }
  }

  return computeBlendedPaidSummary(brand, periodDays, channels, campaigns, enquiries, {
    totalSessions,
    ga4KeyEvents,
    warnings,
    nowIso: opts.nowIso,
  });
}
