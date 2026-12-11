import dns from 'node:dns';
import net from 'node:net';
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

export const GOOGLE_ADS_API_VERSION = 'v26';

export type DnsLookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>;

const GTM_CONTAINER_PATH_RE = /^accounts\/\d{1,20}\/containers\/\d{1,20}$/;

/** Strictly normalizes & validates a GTM API path (`accounts/<id>/containers/<id>`). */
export function normalizeGtmContainerPath(raw?: string): string {
  const clean = String(raw || '').replace(/^\/+/, '').trim();
  if (!clean) return '';
  if (!GTM_CONTAINER_PATH_RE.test(clean)) {
    throw new Error('Invalid GTM Container API Path. Expected format: accounts/123456/containers/789012');
  }
  return clean;
}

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

/** Returns true for loopback, RFC1918 private, link-local, metadata, CGNAT, or reserved IPs. */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const cleaned = String(ipRaw || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleaned) return true;
  if (cleaned.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(cleaned.slice('::ffff:'.length));
  }
  const ipKind = net.isIP(cleaned);
  if (ipKind === 4) {
    const parts = cleaned.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipKind === 6) {
    if (cleaned === '::' || cleaned === '::1') return true;
    const firstHextet = cleaned.split(':')[0] || '';
    if (/^(fc|fd)/i.test(firstHextet)) return true; // Unique Local Address fc00::/7
    if (/^fe[89ab]/i.test(firstHextet)) return true; // Link-local fe80::/10
    if (/^ff/i.test(firstHextet)) return true; // Multicast
    return false;
  }
  return true;
}

/** Ensures only public HTTP(S) websites without internal hostnames, credentials, or private IPs are scanned. */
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
  if (parsed.username || parsed.password) {
    throw new Error('Website URL cannot contain embedded credentials.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    (net.isIP(host) !== 0 && isPrivateOrReservedIp(host))
  ) {
    throw new Error('Private or internal hostnames/IPs cannot be scanned.');
  }
  return parsed.toString();
}

async function resolveAndValidatePublicUrl(urlStr: string, lookupFn?: DnsLookupFn): Promise<string> {
  const safeUrl = assertSafePublicWebsiteUrl(urlStr);
  const parsed = new URL(safeUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) === 0) {
    const resolveHosts: DnsLookupFn =
      lookupFn ?? (async (h: string) => dns.promises.lookup(h, { all: true }));
    const records = await resolveHosts(host);
    if (!records || records.length === 0) {
      throw new Error(`Website hostname ${host} did not resolve to any public IP.`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error(`Blocked website scan: ${host} resolves to private/internal IP.`);
      }
    }
  }
  return safeUrl;
}

async function fetchPublicWebsiteHtmlSafely(
  initialUrl: string,
  f: FetchLike,
  lookupFn?: DnsLookupFn,
): Promise<{ finalUrl: string; html: string }> {
  let currentUrl = await resolveAndValidatePublicUrl(initialUrl, lookupFn);
  const maxRedirects = 3;
  const maxBytes = 2 * 1024 * 1024;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => ctrl?.abort(), 12_000);
    try {
      const pageRes = await f(currentUrl, {
        headers: { 'User-Agent': 'BrandStudio-TrackingAudit/1.0' },
        redirect: 'manual',
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (pageRes.status >= 300 && pageRes.status < 400) {
        const location = pageRes.headers?.get?.('location') || '';
        if (!location || hop === maxRedirects) {
          throw new Error(`Website returned too many redirects while scanning ${currentUrl}.`);
        }
        const nextCandidate = new URL(location, currentUrl).toString();
        currentUrl = await resolveAndValidatePublicUrl(nextCandidate, lookupFn);
        continue;
      }
      if (!pageRes.ok) {
        throw new Error(`Website returned HTTP ${pageRes.status} while scanning ${currentUrl}.`);
      }
      const contentLen = Number(pageRes.headers?.get?.('content-length') || 0);
      if (contentLen > maxBytes) {
        throw new Error('Website HTML exceeded 2MB scan safety limit.');
      }
      const rawHtml = await pageRes.text();
      return { finalUrl: currentUrl, html: rawHtml.slice(0, maxBytes) };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Website redirect loop exceeded safety limit.');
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
    lookup?: DnsLookupFn;
    nowIso?: string;
  } = {},
): Promise<TrackingAuditResult> {
  const f = opts.fetch ?? fetch;
  const { finalUrl: targetUrl, html } = await fetchPublicWebsiteHtmlSafely(brand.website, f, opts.lookup);

  let ga4ApiKeyEvents: number | undefined;
  let gtmTagCount: number | undefined;
  let ga4PermissionError: string | undefined;
  let gtmPermissionError: string | undefined;

  let googleTokenError = '';
  const googleToken = await resolvePaidGoogleToken(
    opts.secret ?? null,
    opts.googleWorkspaceFallback ?? null,
    f,
    opts.onPaidGoogleRefresh,
  ).catch((err) => {
    googleTokenError = err instanceof Error ? err.message : 'Google OAuth token unavailable.';
    return null;
  });

  const ga4Prop = (opts.secret?.ga4PropertyId || brand.paidAnalytics?.ga4PropertyId || '').replace(/^properties\//, '').trim();
  if (ga4Prop) {
    if (!googleToken) {
      ga4PermissionError = googleTokenError || 'Google OAuth not connected — connect Google Analytics permission in Settings.';
    } else {
      try {
        const keRes = await f(
          `https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(ga4Prop)}/keyEvents`,
          { headers: { Authorization: `Bearer ${googleToken}` } },
        );
        if (keRes.ok) {
          const keBody = await readJsonSafe(keRes);
          const list = Array.isArray(keBody.keyEvents) ? keBody.keyEvents : [];
          ga4ApiKeyEvents = list.length;
        } else if (keRes.status === 401 || keRes.status === 403) {
          ga4PermissionError = `Google sign-in lacks Analytics permission (HTTP ${keRes.status}) — reconnect Google with analytics.readonly scope.`;
        } else {
          ga4PermissionError = `GA4 Admin API returned HTTP ${keRes.status} for property ${ga4Prop}.`;
        }
      } catch (err) {
        ga4PermissionError = err instanceof Error ? err.message : 'GA4 Admin API lookup failed.';
      }
    }
  }

  const rawGtmPath = (opts.secret?.gtmContainerPath || brand.paidAnalytics?.gtmContainerPath || '').trim();
  if (rawGtmPath) {
    let validGtmPath = '';
    try {
      validGtmPath = normalizeGtmContainerPath(rawGtmPath);
    } catch (err) {
      gtmPermissionError = err instanceof Error ? err.message : 'Invalid GTM Container API Path.';
    }
    if (validGtmPath) {
      if (!googleToken) {
        gtmPermissionError = googleTokenError || 'Google OAuth not connected — connect Google Tag Manager permission in Settings.';
      } else {
        try {
          const gtmUrl = new URL(`https://www.googleapis.com/tagmanager/v2/${validGtmPath}/versions:live`);
          if (gtmUrl.hostname !== 'www.googleapis.com') {
            throw new Error('Unexpected GTM host.');
          }
          const verRes = await f(gtmUrl.toString(), { headers: { Authorization: `Bearer ${googleToken}` } });
          if (verRes.ok) {
            const verBody = await readJsonSafe(verRes);
            const tags = Array.isArray(verBody.tag) ? verBody.tag : [];
            gtmTagCount = tags.length;
          } else if (verRes.status === 401 || verRes.status === 403) {
            gtmPermissionError = `Google sign-in lacks Tag Manager permission (HTTP ${verRes.status}) — reconnect Google with tagmanager.readonly scope.`;
          } else {
            gtmPermissionError = `GTM API returned HTTP ${verRes.status} for ${validGtmPath}.`;
          }
        } catch (err) {
          gtmPermissionError = err instanceof Error ? err.message : 'GTM live version lookup failed.';
        }
      }
    }
  }

  return analyzeWebsiteTrackingHtml(brand.id, targetUrl, html, {
    ga4ApiKeyEvents,
    gtmTagCount,
    ga4PermissionError,
    gtmPermissionError,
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
    const errMsg = String((body.error as { message?: string } | undefined)?.message || body.message || res.statusText || 'insights failed');
    const isPageOrPermError =
      /\(#200\)|\(#10\)|ads_read|Permissions error|Page access token|Unsupported get request/i.test(errMsg);
    const hint = isPageOrPermError
      ? ' (Facebook Page tokens usually cannot read Ad Accounts — paste a Meta User or System User token with `ads_read` permission in Settings -> Ads & Tracking.)'
      : '';
    throw new Error(maskPaidSecrets(`Meta Ads ${res.status}: ${errMsg}${hint}`, secret));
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

  const res = await f(`https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${custId}/googleAds:search`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query }),
  });
  const body = await readJsonSafe(res);
  if (!res.ok) {
    const errMsg = String((body.error as { message?: string } | undefined)?.message || body.message || res.statusText || 'query failed');
    const devTokenHint = /developer token|DEVELOPER_TOKEN_NOT_APPROVED|test account/i.test(errMsg)
      ? ' (A Google Ads developer token needs Basic Access approval from Google before it can read live ad accounts.)'
      : '';
    throw new Error(maskPaidSecrets(`Google Ads ${res.status}: ${errMsg}${devTokenHint}`, secret));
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
