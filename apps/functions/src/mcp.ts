import { getFirestore } from 'firebase-admin/firestore';
import {
  answerWhatsAppReportQuestion,
  formatIstDateTime,
  isPersonalContactNameHidden,
  normalizePhoneDigits,
  resolveThreadFollowUpInfo,
  suggestedFollowUpMessageForThread,
  type BrandProfile,
  type WhatsAppFollowUpStep,
  type WhatsAppThread,
} from '@brand-studio/shared';
import {
  brandWaChatRef,
  brandWaChatsCol,
  brandWaOutboxRef,
  getOrBuildCachedBrandWaReport,
  matchesAccountFilter,
  rebuildAndSaveBrandWaReport,
  sendWhatsAppCloudTextMessage,
  timingSafeTokenEqual,
  type WhatsAppSecretDoc,
} from './whatsapp';
import { getBrandAnalyticsDigest } from './analyticsDigest';
import { getAdminUsageAndErrorReport, getBrandActivityReport } from './mcpLogReport';
import {
  getBrandArticleReads,
  getBrandEnquirySources,
  getBrandPostPerformance,
  getBrandPostQueue,
} from './mcpAnalyticsTools';

const db = () => getFirestore();

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const BRAND_STUDIO_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'whatsapp_ask_report',
    description:
      'LOW-TOKEN Q&A: Answer a specific WhatsApp question from the pre-aggregated DB report without loading all chats (e.g. unsaved numbers to save as ENQ, Step 1/2/3/4 follow-up queues, >24h urgent unanswered, top courses/topics, Click-to-WhatsApp ads, per-number stats, response SLA).',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        question: { type: 'string', description: 'Natural question (e.g. "unsaved numbers", "who needs step 2 follow-up", "top courses", "urgent").' },
        intent: {
          type: 'string',
          enum: ['overview', 'unsaved_to_save', 'step_queue', 'urgent_unanswered', 'by_topic', 'by_ad', 'by_account', 'response_sla'],
        },
        step: { type: 'number', description: 'Follow-up step (1=Brochure, 2=2nd, 3=3rd, 4=Last).' },
        accountId: { type: 'string', description: 'Optional WhatsApp number accountId or "all".' },
        limit: { type: 'number', description: 'Max rows (default 12, max 30).' },
        refresh: { type: 'boolean', description: 'Force recompute cached DB report (default false).' },
      },
    },
  },
  {
    name: 'whatsapp_get_followup_report',
    description:
      'Read cached DB WhatsApp Follow-Up & Advanced Analytics Report (1 DB read, low token usage). Use section="summary" (default) or request a specific slice (unsaved, step1..step4, urgent, analytics).',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        accountId: { type: 'string', description: 'Optional WhatsApp number accountId or phone ("all" mixes all numbers).' },
        section: {
          type: 'string',
          enum: ['summary', 'unsaved', 'step1', 'step2', 'step3', 'step4', 'urgent', 'analytics', 'all'],
          description: 'Which slice to return (default "summary" to save tokens).',
        },
        limit: { type: 'number', description: 'Max rows per queue (default 10, max 30).' },
        refresh: { type: 'boolean', description: 'Force rebuild report in DB from stored chats (default false).' },
      },
    },
  },
  {
    name: 'whatsapp_list_chats',
    description:
      'Filter & list compact WhatsApp leads stored for this brand (no heavy blobs). Supports Unsaved vs Saved ENQ and Follow-Up Steps 1-4.',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        accountId: { type: 'string', description: 'Optional accountId or phone filter ("all" mixes all numbers).' },
        savedStatus: { type: 'string', enum: ['all', 'unsaved', 'saved_enq', 'student'], description: 'Filter Unsaved numbers vs Saved ENQ vs Students.' },
        followUpStep: { type: 'number', description: 'Filter Follow-Up Step 1, 2, 3, or 4.' },
        stage: {
          type: 'string',
          enum: ['unanswered', 'followup_1', 'followup_2', 'followup_3', 'followup_4', 'quoted', 'follow_up_due', 'student_active', 'converted', 'closed'],
        },
        unansweredOnly: { type: 'boolean' },
        followUpDueOnly: { type: 'boolean' },
        search: { type: 'string' },
        limit: { type: 'number', description: 'Default 15, max 50 to save tokens.' },
        includeFull: { type: 'boolean', description: 'Include full thread metadata (default false).' },
      },
    },
  },
  {
    name: 'whatsapp_search_messages',
    description: 'Search stored WhatsApp leads by course/keyword/ad (e.g. "python", "fees", "tally", "demo") using minimal tokens.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        brandId: { type: 'string' },
        query: { type: 'string', description: 'Keyword, course name, phone digits, or ENQ label.' },
        accountId: { type: 'string' },
        limit: { type: 'number', description: 'Default 15, max 40.' },
      },
    },
  },
  {
    name: 'whatsapp_get_thread',
    description: 'Fetch one contact profile, 4-step follow-up status, suggested brochure/follow-up message, and recent messages inside this brand.',
    inputSchema: {
      type: 'object',
      required: ['phone'],
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        accountId: { type: 'string' },
        phone: { type: 'string', description: 'Customer WhatsApp phone number (digits or +91...).' },
        limit: { type: 'number', description: 'Number of messages (default 15, max 50).' },
      },
    },
  },
  {
    name: 'whatsapp_update_followup',
    description: 'Update Saved ENQ flag, Follow-Up Step (1-4), stage, customer type, nextFollowUpAt, or notes for a WhatsApp chat.',
    inputSchema: {
      type: 'object',
      required: ['phone'],
      properties: {
        brandId: { type: 'string' },
        phone: { type: 'string' },
        isSavedEnq: { type: 'boolean', description: 'True when number is saved as ENQ in contacts.' },
        followUpStep: { type: 'number', description: '1=Brochure, 2=2nd Follow-Up, 3=3rd Follow-Up, 4=Last Follow-Up.' },
        stage: {
          type: 'string',
          enum: ['unanswered', 'followup_1', 'followup_2', 'followup_3', 'followup_4', 'quoted', 'follow_up_due', 'student_active', 'converted', 'closed'],
        },
        customerType: { type: 'string', enum: ['new_enquiry', 'repeat_customer', 'student'] },
        nextFollowUpAt: { type: 'string', description: 'ISO date/time for scheduled follow-up reminder.' },
        notes: { type: 'string' },
      },
    },
  },
  {
    name: 'whatsapp_draft_or_send_reply',
    description:
      'Save a follow-up reply draft in Brand Studio outbox (always safe in QR Scanner mode) or send live in WhatsApp Cloud API mode when sendNow=true. Pass useStepTemplate=true to auto-fill Step 1 Brochure or Step 2-4 Follow-Up text.',
    inputSchema: {
      type: 'object',
      required: ['phone'],
      properties: {
        brandId: { type: 'string' },
        phone: { type: 'string' },
        text: { type: 'string' },
        useStepTemplate: { type: 'boolean', description: 'Auto-use brand Step 1 Brochure (for unsaved) or active Step 1-4 follow-up template.' },
        sendNow: {
          type: 'boolean',
          description: 'Only sends in cloud_api mode; QR Scanner mode is strictly read-only and saves a copyable draft.',
        },
      },
    },
  },
  {
    name: 'brand_list_enquiries',
    description: 'List compact CRM enquiries stored for this brand across Website, Bio Link, WhatsApp Cloud API, and QR Scanner.',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string' },
        status: { type: 'string', enum: ['new', 'contacted', 'converted'] },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'brand_analytics_digest',
    description:
      'READ-ONLY ANALYTICAL REPORT DIGEST (no PII, no live external API calls): returns period-over-period KPI deltas, monthly package quota, audience/hook/timing learnings (learnReport, askSignals, audience), paid ads + wasted-spend cuts (paidSnapshot), website tracking audit grade (trackingAudit), AI referrer funnel, and multi-month snapshots. Use section="overview" (default) or audience_creative | paid_tracking | funnel_trends | all.',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        period_days: {
          type: 'number',
          enum: [7, 30, 90],
          description: 'Rolling comparison window in days (7, 30, or 90; default 30).',
        },
        months_back: {
          type: 'number',
          description: 'Number of recent monthly reportSnapshots to include in funnel_trends/all (1-6, default 3).',
        },
        section: {
          type: 'string',
          enum: ['overview', 'audience_creative', 'paid_tracking', 'funnel_trends', 'all'],
          description: 'Which report section to return (default "overview" to save tokens).',
        },
        refresh: {
          type: 'boolean',
          description: 'Rebuild the Firestore-backed mcpDigest window cache from stored brand records (default false).',
        },
      },
    },
  },
  {
    name: 'brand_activity_report',
    description:
      'READ-ONLY ACTIVITY & ERROR LOG REPORT (no secrets/PII for brand tokens): returns grouped failure counts, Canva/AI/MCP tool health (success rate + avg duration), and compact recent activity entries for this brand (or any/all brands with an Admin MCP token). Use section="summary" (default) or "errors" | "recent" | "all".',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional for brand tokens (must match token scope); brandId or "all" for Admin MCP tokens.' },
        days: { type: 'number', description: 'Lookback window in days (1-30, default 7).' },
        category: {
          type: 'string',
          enum: ['all', 'auth', 'content', 'publish', 'whatsapp', 'tools', 'team', 'settings', 'access', 'data', 'system'],
        },
        result: { type: 'string', enum: ['all', 'ok', 'failed', 'denied'] },
        errors_only: { type: 'boolean', description: 'Only include failed or denied entries (default false).' },
        section: { type: 'string', enum: ['summary', 'errors', 'recent', 'all'], description: 'Default "summary" to save tokens.' },
        limit: { type: 'number', description: 'Max entries when section is errors/recent/all (default 20, max 50).' },
      },
    },
  },
  {
    name: 'brand_post_queue',
    description:
      'READ-ONLY QUEUE REPORT: returns counts by status and up to 50 social posts + articles in the window, including platform results (masked errors) and what each item is waiting on (approval, PC design, Canva sign-in, manual post music cue, or website going live).',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        status: {
          type: 'string',
          enum: ['all', 'drafted', 'scheduled', 'manual_post', 'posting', 'posted', 'partly_posted', 'failed', 'skipped'],
        },
        days_back: { type: 'number', description: 'Days back from now (0-90, default 7).' },
        days_ahead: { type: 'number', description: 'Days ahead from now (0-90, default 7).' },
        include_articles: { type: 'boolean', description: 'Include articles in queue (default true).' },
        limit: { type: 'number', description: 'Max items to return (1-50, default 25).' },
      },
    },
  },
  {
    name: 'brand_post_performance',
    description:
      'READ-ONLY POST PERFORMANCE & OUTLIER REPORT (from cached daily summary of Brand Studio posts + imported postHistory, deduplicated by platform post ID): returns format baselines (median views, reach, saves+shares/100 reach) and per-post outlier scores (3x+ = outlier, <=0.3x = low, omitted when <10 prior posts).',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        days_back: { type: 'number', description: 'Window in days (7-90, default 28).' },
        platform: { type: 'string', enum: ['all', 'instagram', 'facebook', 'youtube'] },
        format: { type: 'string', enum: ['all', 'reel', 'carousel', 'feed'] },
        limit: { type: 'number', description: 'Max posts to return (1-50, default 25).' },
        refresh: { type: 'boolean', description: 'Rebuild cached summary from stored posts/postHistory (default false).' },
      },
    },
  },
  {
    name: 'brand_enquiry_sources',
    description:
      'READ-ONLY ENQUIRY ATTRIBUTION REPORT (counts only, zero PII — never returns names, phones, emails, or messages): groups enquiries by post, ad (from WhatsApp Cloud referral), or channel with contacted/converted counts, conversion rates, top 10 posts, top 10 ads, and unknown-source share.',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        days_back: { type: 'number', description: 'Lookback window in days (7-90, default 30).' },
        group_by: { type: 'string', enum: ['channel', 'post', 'ad'] },
        status: { type: 'string', enum: ['all', 'new', 'contacted', 'converted', 'lost'] },
      },
    },
  },
  {
    name: 'brand_article_reads',
    description:
      'READ-ONLY ARTICLE READS REPORT (cached daily GA4 per-page report + Brand Studio live articles + cross-post stats + tracked link clicks): returns page views, visitors, avg engagement time (sec), engagement rate, top 5 traffic sources, search share, and top 3 articles by engagement time.',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        days_back: { type: 'number', description: 'Window in days (7-90, default 28).' },
        article: { type: 'string', description: 'Optional article ID, slug, or title filter.' },
        limit: { type: 'number', description: 'Max live articles to return (1-30, default 20).' },
        refresh: { type: 'boolean', description: 'Refresh cached GA4 article summary (default false).' },
      },
    },
  },
];

export const ADMIN_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'admin_usage_and_error_report',
    description:
      'ADMIN-ONLY SERVER USAGE & SYSTEM ERROR DIGEST: returns Google Cloud free-tier usage meters, daily/monthly/yearly usage history, PC bridge + CLI provider health, system-wide activity errors, and actionable recommendations.',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'Activity error lookback in days (1-30, default 7).' },
        history_days: { type: 'number', description: 'Daily usage history rows to include (1-30, default 14).' },
      },
    },
  },
];

export type McpCaller = { kind: 'admin' } | { kind: 'brand'; brand: BrandProfile };

export async function resolveBrandMcpToken(token: string): Promise<{ brand: BrandProfile } | null> {
  const clean = String(token || '').trim();
  if (!clean || clean.length < 16) return null;
  const brandsSnap = await db().collection('brands').get();
  for (const bDoc of brandsSnap.docs) {
    const secSnap = await db().doc(`brands/${bDoc.id}/integrationSecrets/mcp`).get();
    const stored = String(secSnap.data()?.mcpToken || '').trim();
    if (stored && timingSafeTokenEqual(clean, stored)) {
      return { brand: { id: bDoc.id, ...(bDoc.data() as Omit<BrandProfile, 'id'>) } };
    }
  }
  return null;
}

/** Resolves either an Admin MCP token (`systemSecrets/adminMcp`) or a per-brand MCP token. */
export async function resolveMcpCaller(token: string): Promise<McpCaller | null> {
  const clean = String(token || '').trim();
  if (!clean || clean.length < 16) return null;
  const adminSnap = await db().doc('systemSecrets/adminMcp').get();
  const adminToken = String(adminSnap.data()?.mcpToken || '').trim();
  if (adminToken && timingSafeTokenEqual(clean, adminToken)) {
    return { kind: 'admin' };
  }
  const brandRes = await resolveBrandMcpToken(clean);
  return brandRes ? { kind: 'brand', brand: brandRes.brand } : null;
}

function extractToken(req: {
  path?: string;
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
}): string {
  const auth = String(req.headers?.authorization || req.headers?.Authorization || '');
  const bearer = auth.replace(/^Bearer\s+/i, '').trim();
  if (bearer) return bearer;
  if (typeof req.query?.token === 'string' && req.query.token.trim()) return req.query.token.trim();
  const pathParts = String(req.path || '')
    .split('/')
    .filter(Boolean);
  // Supports /api/mcp/<token> or /<token>
  const last = pathParts[pathParts.length - 1] || '';
  if (last && last !== 'mcp') return last;
  return '';
}

function assertScopedBrand(brand: BrandProfile, args: Record<string, unknown> | undefined) {
  const requested = typeof args?.brandId === 'string' ? args.brandId.trim() : '';
  if (requested && requested !== brand.id) {
    throw new Error(`Access denied: this MCP token is isolated strictly to brand "${brand.id}", not "${requested}".`);
  }
}

export async function executeBrandMcpTool(
  brand: BrandProfile,
  name: string,
  args: Record<string, unknown> = {},
): Promise<unknown> {
  assertScopedBrand(brand, args);

  if (name === 'whatsapp_ask_report') {
    const accountFilter = typeof args.accountId === 'string' && args.accountId.trim() ? args.accountId.trim() : 'all';
    const report = await getOrBuildCachedBrandWaReport(brand, accountFilter, Boolean(args.refresh));
    const stepArg = Number(args.step);
    const ans = answerWhatsAppReportQuestion(report, {
      question: typeof args.question === 'string' ? args.question : undefined,
      intent: typeof args.intent === 'string' ? (args.intent as NonNullable<Parameters<typeof answerWhatsAppReportQuestion>[1]>['intent']) : undefined,
      step: [1, 2, 3, 4].includes(stepArg) ? (stepArg as WhatsAppFollowUpStep) : undefined,
      limit: Number(args.limit || 12),
    });
    return {
      brand: brand.id,
      cachedAt: formatIstDateTime(report.generatedAt),
      headline: ans.headline,
      answer: ans.summaryText,
      items: ans.items.map((x) => ({
        phone: x.phone,
        name: x.name,
        step: x.step,
        unsaved: x.isUnsaved || false,
        ist: x.lastMessageIst,
        msg: x.lastText.slice(0, 75),
      })),
      ...(ans.metrics ? { metrics: ans.metrics } : {}),
    };
  }

  if (name === 'whatsapp_get_followup_report') {
    const accountFilter = typeof args.accountId === 'string' && args.accountId.trim() ? args.accountId.trim() : 'all';
    const section = typeof args.section === 'string' ? args.section : 'summary';
    const limit = Math.min(Math.max(Number(args.limit || 10), 1), 30);
    const report = await getOrBuildCachedBrandWaReport(brand, accountFilter, Boolean(args.refresh));

    if (section === 'all') {
      return {
        ...report,
        queues: {
          unsavedTop: report.queues?.unsavedTop.slice(0, limit) ?? [],
          step1Top: report.queues?.step1Top.slice(0, limit) ?? [],
          step2Top: report.queues?.step2Top.slice(0, limit) ?? [],
          step3Top: report.queues?.step3Top.slice(0, limit) ?? [],
          step4Top: report.queues?.step4Top.slice(0, limit) ?? [],
          urgentTop: report.queues?.urgentTop.slice(0, limit) ?? [],
        },
        workDone: report.workDone.slice(0, limit),
        pendingWork: report.pendingWork.slice(0, limit),
        suggestedReplies: report.suggestedReplies.slice(0, limit),
      };
    }

    const sectionItems =
      section === 'unsaved'
        ? report.queues?.unsavedTop
        : section === 'step1'
          ? report.queues?.step1Top
          : section === 'step2'
            ? report.queues?.step2Top
            : section === 'step3'
              ? report.queues?.step3Top
              : section === 'step4'
                ? report.queues?.step4Top
                : section === 'urgent'
                  ? report.queues?.urgentTop
                  : undefined;

    return {
      brandId: brand.id,
      cachedAtIst: formatIstDateTime(report.generatedAt),
      section,
      funnel: report.funnel,
      sla: report.sla,
      ...(section === 'analytics' || section === 'summary' ? { breakdowns: report.breakdowns } : {}),
      ...(sectionItems
        ? {
            items: sectionItems.slice(0, limit).map((x) => ({
              phone: x.phone,
              name: x.name,
              step: x.step,
              unsaved: x.isUnsaved || false,
              ist: x.lastMessageIst,
              acc: x.accountLabel || x.accountPhone || x.accountId,
              msg: x.lastText.slice(0, 80),
            })),
          }
        : {}),
      whatToDo: report.whatToDo.slice(0, 5),
    };
  }

  if (name === 'whatsapp_list_chats') {
    const limit = Math.min(Math.max(Number(args.limit || 15), 1), 50);
    const accountFilter = typeof args.accountId === 'string' && args.accountId.trim() ? args.accountId.trim() : 'all';
    const savedStatus = typeof args.savedStatus === 'string' ? args.savedStatus : 'all';
    const stepFilter = [1, 2, 3, 4].includes(Number(args.followUpStep)) ? Number(args.followUpStep) : 0;
    const includeFull = args.includeFull === true;
    const snap = await brandWaChatsCol(brand.id).orderBy('lastMessageAt', 'desc').limit(150).get();
    const search = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
    const matched = snap.docs
      .map((d) => ({ ...d.data(), id: d.id } as Record<string, unknown>))
      .filter((c) => {
        if (!matchesAccountFilter(c, accountFilter)) return false;
        const info = resolveThreadFollowUpInfo(c as unknown as Partial<WhatsAppThread>);
        if (savedStatus === 'unsaved' && !info.isUnsaved) return false;
        if (savedStatus === 'saved_enq' && !info.isSavedEnq) return false;
        if (savedStatus === 'student' && (info.isUnsaved || info.isSavedEnq)) return false;
        if (stepFilter && info.step !== stepFilter) return false;
        if (typeof args.stage === 'string' && args.stage && c.stage !== args.stage) return false;
        if (args.unansweredOnly && c.lastMessageBy !== 'customer') return false;
        if (args.followUpDueOnly && c.stage !== 'follow_up_due' && c.stage !== 'quoted') return false;
        if (search) {
          const hay = `${c.customerName || ''} ${c.phone || ''} ${c.accountLabel || ''} ${c.accountPhone || ''} ${c.lastText || ''} ${c.notes || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });
    const chats = matched.slice(0, limit).map((c) => {
      const th = c as unknown as Partial<WhatsAppThread>;
      const hidePersonal = isPersonalContactNameHidden(th, brand.whatsapp?.businessMarkers);
      if (includeFull && !hidePersonal) {
        return { ...c, lastMessageIst: formatIstDateTime(String(c.lastMessageAt || '')) };
      }
      const info = resolveThreadFollowUpInfo(th);
      return {
        phone: String(c.phone || ''),
        name: String(c.customerName || ''),
        unsaved: info.isUnsaved,
        step: info.step,
        stage: String(c.stage || (info.isUnsaved ? 'unanswered' : `followup_${info.step}`)),
        lastBy: String(c.lastMessageBy || 'customer'),
        ist: hidePersonal ? undefined : formatIstDateTime(String(c.lastMessageAt || '')),
        ...(c.accountLabel || c.accountId ? { acc: String(c.accountLabel || c.accountId) } : {}),
        preview: hidePersonal ? 'Personal contact — no messages or timing fetched' : String(c.lastText || '').slice(0, 70),
      };
    });
    return { brandId: brand.id, totalMatched: matched.length, shown: chats.length, chats };
  }

  if (name === 'whatsapp_search_messages') {
    const query = String(args.query || '').trim().toLowerCase();
    if (!query) throw new Error('query is required.');
    const limit = Math.min(Math.max(Number(args.limit || 15), 1), 40);
    const accountFilter = typeof args.accountId === 'string' && args.accountId.trim() ? args.accountId.trim() : 'all';
    const snap = await brandWaChatsCol(brand.id).orderBy('lastMessageAt', 'desc').limit(200).get();
    const hits = snap.docs
      .map((d) => ({ ...d.data(), id: d.id } as Record<string, unknown>))
      .filter((c) => {
        if (!matchesAccountFilter(c, accountFilter)) return false;
        const hay = `${c.customerName || ''} ${c.phone || ''} ${c.lastText || ''} ${c.adTitle || ''} ${(Array.isArray(c.matchedKeywords) ? c.matchedKeywords.join(' ') : '')} ${c.notes || ''}`.toLowerCase();
        return hay.includes(query);
      });
    return {
      brandId: brand.id,
      query,
      totalMatched: hits.length,
      matches: hits.slice(0, limit).map((c) => {
        const th = c as unknown as Partial<WhatsAppThread>;
        const info = resolveThreadFollowUpInfo(th);
        const hidePersonal = isPersonalContactNameHidden(th, brand.whatsapp?.businessMarkers);
        return {
          phone: String(c.phone || ''),
          name: String(c.customerName || ''),
          unsaved: info.isUnsaved,
          step: info.step,
          ist: hidePersonal ? undefined : formatIstDateTime(String(c.lastMessageAt || '')),
          snippet: hidePersonal ? 'Personal contact — no messages or timing fetched' : String(c.lastText || '').slice(0, 80),
        };
      }),
    };
  }

  if (name === 'whatsapp_get_thread') {
    const phoneRaw = String(args.phone || '').trim();
    const accId = typeof args.accountId === 'string' && args.accountId.trim() ? args.accountId.trim() : 'default';
    const phone = normalizePhoneDigits(phoneRaw);
    if (!phone && !phoneRaw) throw new Error('Valid phone number is required.');
    const docKey = phoneRaw.includes('__')
      ? phoneRaw
      : accId !== 'default'
        ? `${accId}__${phone}`
        : phone;
    let chatRef = brandWaChatRef(brand.id, docKey);
    let chatSnap = await chatRef.get();
    if (!chatSnap.exists && phone && accId === 'default') {
      const q = await brandWaChatsCol(brand.id).where('phone', '==', `+${phone}`).limit(1).get();
      if (!q.empty) {
        chatRef = q.docs[0].ref;
        chatSnap = q.docs[0];
      }
    }
    if (!chatSnap.exists) throw new Error(`No WhatsApp thread found for ${phoneRaw} under brand "${brand.id}".`);
    const limit = Math.min(Math.max(Number(args.limit || 15), 1), 50);
    const tData = chatSnap.data() as Partial<WhatsAppThread>;
    const hidePersonal = isPersonalContactNameHidden(tData, brand.whatsapp?.businessMarkers);
    const info = resolveThreadFollowUpInfo(tData);
    if (hidePersonal) {
      return {
        brandId: brand.id,
        thread: {
          chatId: chatSnap.id,
          phone: tData.phone,
          name: tData.customerName,
          label: 'personal',
          accountLabel: tData.accountLabel || tData.accountPhone || tData.accountId,
        },
        messages: [],
        note: 'Personal contact — messages and timing are never fetched or shown.',
      };
    }
    const msgsSnap = await chatRef.collection('messages').orderBy('ts', 'desc').limit(limit).get();
    const suggested = suggestedFollowUpMessageForThread(brand.name, brand.website, brand.whatsapp, tData);
    return {
      brandId: brand.id,
      thread: {
        chatId: chatSnap.id,
        phone: tData.phone,
        name: tData.customerName,
        isUnsaved: info.isUnsaved,
        isSavedEnq: info.isSavedEnq,
        step: info.step,
        stepLabel: info.stepLabel,
        stage: tData.stage,
        accountLabel: tData.accountLabel || tData.accountPhone || tData.accountId,
        lastMessageIst: formatIstDateTime(tData.lastMessageAt),
      },
      suggestedFollowUp: suggested,
      messages: msgsSnap.docs
        .map((d) => {
          const m = d.data() as { by?: string; text?: string; ts?: string };
          return { by: m.by, ist: formatIstDateTime(m.ts), text: String(m.text || '').slice(0, 400) };
        })
        .reverse(),
    };
  }

  if (name === 'whatsapp_update_followup') {
    const phoneRaw = String(args.phone || '').trim();
    const phone = normalizePhoneDigits(phoneRaw);
    if (!phone && !phoneRaw) throw new Error('Valid phone number is required.');
    let chatRef = brandWaChatRef(brand.id, phoneRaw.includes('__') ? phoneRaw : phone);
    let snap = await chatRef.get();
    if (!snap.exists && phone) {
      const q = await brandWaChatsCol(brand.id).where('phone', '==', `+${phone}`).limit(1).get();
      if (!q.empty) {
        chatRef = q.docs[0].ref;
        snap = q.docs[0];
      }
    }
    if (!snap.exists) throw new Error(`Chat ${phoneRaw} not found in brand "${brand.id}".`);
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (typeof args.isSavedEnq === 'boolean') {
      patch.isSavedEnq = args.isSavedEnq;
      patch.label = args.isSavedEnq ? 'enquiry' : 'new';
    }
    const rawStep = Number(args.followUpStep);
    if ([1, 2, 3, 4].includes(rawStep)) {
      patch.followUpStep = rawStep as WhatsAppFollowUpStep;
      if (!args.stage) patch.stage = `followup_${rawStep}`;
    }
    if (typeof args.stage === 'string') patch.stage = args.stage;
    if (typeof args.customerType === 'string') patch.customerType = args.customerType;
    if (typeof args.nextFollowUpAt === 'string') patch.nextFollowUpAt = args.nextFollowUpAt;
    if (typeof args.notes === 'string') patch.notes = args.notes.slice(0, 1000);
    await chatRef.update(patch);
    await rebuildAndSaveBrandWaReport(brand).catch(() => undefined);
    return { ok: true, brandId: brand.id, chatId: chatRef.id, updated: patch };
  }

  if (name === 'whatsapp_draft_or_send_reply') {
    const phone = normalizePhoneDigits(String(args.phone || ''));
    if (!phone) throw new Error('Valid phone number is required.');
    const nowIso = new Date().toISOString();
    const chatRef = brandWaChatRef(brand.id, phone);
    const chatSnap = await chatRef.get();
    const tData = (chatSnap.data() ?? {}) as Partial<WhatsAppThread>;
    const customerName = String(tData.customerName || `+${phone}`);
    const suggested = suggestedFollowUpMessageForThread(brand.name, brand.website, brand.whatsapp, tData);
    const text =
      args.useStepTemplate === true || !String(args.text || '').trim()
        ? String(args.text || '').trim() || suggested.text
        : String(args.text || '').trim();
    if (!text) throw new Error('text or useStepTemplate=true is required.');

    if (args.sendNow === true) {
      if (brand.whatsapp?.mode !== 'cloud_api') {
        throw new Error(
          'Cannot auto-send in QR Scanner mode (strictly read-only). Omit sendNow=true to save a copyable draft instead.',
        );
      }
      const secSnap = await db().doc(`brands/${brand.id}/integrationSecrets/whatsapp`).get();
      const sec = (secSnap.data() ?? {}) as Partial<WhatsAppSecretDoc>;
      const phoneNumberId = String(brand.whatsapp?.phoneNumberId || '').trim();
      const accessToken = String(sec.accessToken || '').trim();
      if (!phoneNumberId || !accessToken) {
        throw new Error('WhatsApp Cloud API credentials are missing.');
      }
      const { waMessageId } = await sendWhatsAppCloudTextMessage({
        phoneNumberId,
        accessToken,
        toPhone: phone,
        text,
      });
      await chatRef.collection('messages').doc(waMessageId).set({
        id: waMessageId,
        chatId: phone,
        brandId: brand.id,
        by: 'staff_app',
        text,
        ts: nowIso,
        waMessageId,
      });
      await chatRef.set(
        {
          id: phone,
          brandId: brand.id,
          lastText: text.slice(0, 200),
          lastMessageBy: 'staff',
          lastMessageAt: nowIso,
          lastStaffAt: nowIso,
          stage: 'quoted',
          updatedAt: nowIso,
        },
        { merge: true },
      );
      return { ok: true, status: 'sent', waMessageId, brandId: brand.id, phone: `+${phone}` };
    }

    const outboxId = `wa-mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    await brandWaOutboxRef(brand.id, outboxId).set({
      id: outboxId,
      brandId: brand.id,
      chatId: phone,
      toPhone: `+${phone}`,
      customerName,
      text,
      status: 'draft',
      origin: 'staff',
      createdBy: 'mcp_client',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return { ok: true, status: 'draft_saved', outboxId, brandId: brand.id, phone: `+${phone}` };
  }

  if (name === 'brand_list_enquiries') {
    const limit = Math.min(Math.max(Number(args.limit || 40), 1), 100);
    const snap = await db().collection('enquiries').where('brandId', '==', brand.id).get();
    const rows = snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((e) => !args.status || e.status === args.status)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, limit);
    return { brandId: brand.id, count: rows.length, enquiries: rows };
  }

  if (name === 'brand_analytics_digest') {
    const periodRaw = Number(args.period_days ?? args.periodDays);
    return getBrandAnalyticsDigest(brand, {
      periodDays: periodRaw === 7 ? 7 : periodRaw === 90 ? 90 : 30,
      monthsBack: Number(args.months_back ?? args.monthsBack ?? 3),
      section: typeof args.section === 'string' ? args.section : 'overview',
      refresh: args.refresh === true,
    });
  }

  if (name === 'brand_activity_report') {
    return getBrandActivityReport(brand.id, {
      isAdmin: false,
      days: Number(args.days ?? 7),
      category: typeof args.category === 'string' ? args.category : undefined,
      result: typeof args.result === 'string' ? args.result : undefined,
      errorsOnly: args.errors_only === true || args.errorsOnly === true,
      section: typeof args.section === 'string' ? args.section : 'summary',
      limit: Number(args.limit ?? 20),
    });
  }

  if (name === 'brand_post_queue') {
    return getBrandPostQueue(brand, {
      status: typeof args.status === 'string' ? args.status : 'all',
      daysBack: Number(args.days_back ?? args.daysBack ?? 7),
      daysAhead: Number(args.days_ahead ?? args.daysAhead ?? 7),
      includeArticles: args.include_articles !== false && args.includeArticles !== false,
      limit: Number(args.limit ?? 25),
    });
  }

  if (name === 'brand_post_performance') {
    return getBrandPostPerformance(brand, {
      daysBack: Number(args.days_back ?? args.daysBack ?? 28),
      platform: typeof args.platform === 'string' ? args.platform : 'all',
      format: typeof args.format === 'string' ? args.format : 'all',
      limit: Number(args.limit ?? 25),
      refresh: args.refresh === true,
    });
  }

  if (name === 'brand_enquiry_sources') {
    return getBrandEnquirySources(brand, {
      daysBack: Number(args.days_back ?? args.daysBack ?? 30),
      groupBy: typeof args.group_by === 'string' ? args.group_by : typeof args.groupBy === 'string' ? args.groupBy : 'channel',
      status: typeof args.status === 'string' ? args.status : 'all',
    });
  }

  if (name === 'brand_article_reads') {
    return getBrandArticleReads(brand, {
      daysBack: Number(args.days_back ?? args.daysBack ?? 28),
      article: typeof args.article === 'string' ? args.article : undefined,
      limit: Number(args.limit ?? 20),
      refresh: args.refresh === true,
    });
  }

  if (name === 'admin_usage_and_error_report') {
    throw new Error('Access denied: admin_usage_and_error_report requires an Admin MCP token.');
  }

  throw new Error(`Unknown MCP tool "${name}".`);
}

async function executeAdminMcpTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  if (name === 'admin_usage_and_error_report') {
    return getAdminUsageAndErrorReport({
      days: Number(args.days ?? 7),
      historyDays: Number(args.history_days ?? args.historyDays ?? 14),
    });
  }
  if (name === 'brand_activity_report') {
    const targetBrandId = typeof args.brandId === 'string' && args.brandId.trim() ? args.brandId.trim() : 'all';
    return getBrandActivityReport(targetBrandId, {
      isAdmin: true,
      days: Number(args.days ?? 7),
      category: typeof args.category === 'string' ? args.category : undefined,
      result: typeof args.result === 'string' ? args.result : undefined,
      errorsOnly: args.errors_only === true || args.errorsOnly === true,
      section: typeof args.section === 'string' ? args.section : 'summary',
      limit: Number(args.limit ?? 20),
    });
  }
  const targetBrandId = typeof args.brandId === 'string' ? args.brandId.trim() : '';
  if (!targetBrandId || targetBrandId === 'all') {
    throw new Error(`Tool "${name}" requires a specific brandId when called with an Admin MCP token.`);
  }
  const brandSnap = await db().doc(`brands/${targetBrandId}`).get();
  if (!brandSnap.exists) throw new Error(`Brand "${targetBrandId}" not found.`);
  const brand: BrandProfile = { id: brandSnap.id, ...(brandSnap.data() as Omit<BrandProfile, 'id'>) };
  return executeBrandMcpTool(brand, name, args);
}

const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2025-06-18', '2025-03-26', '2024-11-05']);

/** Handles Cloud MCP requests (Streamable HTTP + JSON-RPC 2.0) compatible with Claude, Gemini, Codex, and Brand Studio. */
/** What the activity log keeps about an MCP call (2026-12-17): never the key or the tool's text. */
export type BrandMcpAudit =
  | { kind: 'key_rejected'; hadKey: boolean }
  | { kind: 'tool_call'; brandId: string; tool: string; ok: boolean; error?: string; sendNow?: boolean; isAdmin?: boolean };

export async function handleBrandMcpRequest(req: {
  method: string;
  path?: string;
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
  body?: unknown;
}): Promise<{ status: number; headers?: Record<string, string>; body?: unknown; ssePayload?: string; audit?: BrandMcpAudit }> {
  const pathStr = String(req.path || '');
  if (pathStr.includes('/.well-known/') || pathStr.startsWith('/.well-known')) {
    return { status: 404, body: { error: 'OAuth discovery not used; pass your brand token via Bearer header or /api/mcp/<token>.' } };
  }

  if (req.method === 'OPTIONS') {
    return { status: 204, body: '' };
  }

  if (req.method === 'DELETE') {
    return { status: 405, headers: { Allow: 'POST' }, body: { error: 'Method not allowed.' } };
  }

  if (req.method === 'GET') {
    const accept = String(req.headers?.accept || req.headers?.Accept || '').toLowerCase();
    const hasPathToken = Boolean(extractToken({ path: req.path, query: req.query, headers: {} }));
    if (accept.includes('text/event-stream') || hasPathToken) {
      return {
        status: 405,
        headers: { Allow: 'POST' },
        body: { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null },
      };
    }
    return {
      status: 200,
      body: {
        ok: true,
        server: 'brand-studio-cloud-mcp',
        version: '1.0.0',
        transport: 'streamable-http',
        isolation: 'strict-per-brand (brands/{brandId}/waChats)',
        tools: BRAND_STUDIO_MCP_TOOLS.map((t) => t.name),
      },
    };
  }

  if (req.method !== 'POST') {
    return { status: 405, headers: { Allow: 'POST' }, body: { error: 'Method not allowed.' } };
  }

  const token = extractToken(req);
  const caller = await resolveMcpCaller(token);
  if (!caller) {
    return {
      audit: { kind: 'key_rejected', hadKey: Boolean(token) },
      status: 401,
      body: {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32001,
          message: 'Invalid or missing Brand Studio MCP token. Use Authorization: Bearer <token> or https://fv-brand-studio.web.app/api/mcp/<token>.',
        },
      },
    };
  }
  const scopeLabel = caller.kind === 'admin' ? 'admin' : caller.brand.id;

  const rpc = (req.body ?? {}) as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };
  const hasId = rpc.id !== undefined && rpc.id !== null;
  const id = rpc.id ?? null;

  if (rpc.method?.startsWith('notifications/') || (!hasId && rpc.method === 'initialized')) {
    return { status: 202, body: '' };
  }

  const formatOut = (payload: unknown) => {
    const accept = String(req.headers?.accept || req.headers?.Accept || '').toLowerCase();
    if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
      return {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        ssePayload: `event: message\ndata: ${JSON.stringify(payload)}\n\n`,
      };
    }
    return { status: 200, body: payload };
  };

  try {
    if (rpc.method === 'initialize') {
      const requestedVer = String(rpc.params?.protocolVersion || '').trim();
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requestedVer) ? requestedVer : '2025-03-26';
      return formatOut({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: {
            name: `brand-studio-${scopeLabel}`,
            version: '1.0.0',
          },
        },
      });
    }

    if (rpc.method === 'ping') {
      return formatOut({ jsonrpc: '2.0', id, result: {} });
    }

    if (rpc.method === 'tools/list') {
      const tools = caller.kind === 'admin' ? [...BRAND_STUDIO_MCP_TOOLS, ...ADMIN_MCP_TOOLS] : BRAND_STUDIO_MCP_TOOLS;
      return formatOut({ jsonrpc: '2.0', id, result: { tools } });
    }

    if (rpc.method === 'tools/call') {
      const toolName = String(rpc.params?.name || '');
      const toolArgs = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
      const auditBrandId =
        caller.kind === 'brand'
          ? caller.brand.id
          : typeof toolArgs.brandId === 'string' && toolArgs.brandId.trim() && toolArgs.brandId.trim() !== 'all'
            ? toolArgs.brandId.trim()
            : 'system';
      let data: unknown;
      try {
        data =
          caller.kind === 'admin'
            ? await executeAdminMcpTool(toolName, toolArgs)
            : await executeBrandMcpTool(caller.brand, toolName, toolArgs);
      } catch (err) {
        return {
          ...formatOut({ jsonrpc: '2.0', id, error: { code: -32000, message: err instanceof Error ? err.message : 'MCP execution error.' } }),
          audit: {
            kind: 'tool_call',
            brandId: auditBrandId,
            tool: toolName,
            ok: false,
            error: err instanceof Error ? err.message : 'MCP execution error.',
            sendNow: toolArgs.sendNow === true,
            isAdmin: caller.kind === 'admin',
          },
        };
      }
      return {
        ...formatOut({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(data) }],
          },
        }),
        audit: {
          kind: 'tool_call',
          brandId: auditBrandId,
          tool: toolName,
          ok: true,
          sendNow: toolArgs.sendNow === true,
          isAdmin: caller.kind === 'admin',
        },
      };
    }

    if (rpc.method === 'resources/list') {
      if (caller.kind === 'admin') {
        return formatOut({
          jsonrpc: '2.0',
          id,
          result: {
            resources: [
              {
                uri: 'system://admin/usage-and-errors',
                name: 'Brand Studio Admin Server Usage & System Errors',
                mimeType: 'application/json',
              },
              {
                uri: 'system://admin/activity/report',
                name: 'Brand Studio All-Brand Activity & Error Report',
                mimeType: 'application/json',
              },
            ],
          },
        });
      }
      const brand = caller.brand;
      return formatOut({
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: `brand://${brand.id}/whatsapp/followup-report`,
              name: `${brand.name} WhatsApp Follow-Up Report`,
              mimeType: 'application/json',
            },
            {
              uri: `brand://${brand.id}/analytics/digest`,
              name: `${brand.name} Analytics Digest`,
              mimeType: 'application/json',
            },
            {
              uri: `brand://${brand.id}/activity/report`,
              name: `${brand.name} Activity & Error Report`,
              mimeType: 'application/json',
            },
          ],
        },
      });
    }

    if (rpc.method === 'resources/read') {
      const uri = String(rpc.params?.uri || '');
      if (caller.kind === 'admin') {
        if (uri === 'system://admin/usage-and-errors') {
          const data = await executeAdminMcpTool('admin_usage_and_error_report', {});
          return formatOut({
            jsonrpc: '2.0',
            id,
            result: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }] },
          });
        }
        if (uri === 'system://admin/activity/report') {
          const data = await executeAdminMcpTool('brand_activity_report', { brandId: 'all', section: 'all' });
          return formatOut({
            jsonrpc: '2.0',
            id,
            result: { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }] },
          });
        }
        throw new Error(`Resource "${uri}" is not accessible.`);
      }
      const brand = caller.brand;
      if (uri === `brand://${brand.id}/whatsapp/followup-report`) {
        const data = await executeBrandMcpTool(brand, 'whatsapp_get_followup_report', {});
        return formatOut({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }],
          },
        });
      }
      if (uri === `brand://${brand.id}/analytics/digest`) {
        const data = await executeBrandMcpTool(brand, 'brand_analytics_digest', { section: 'all' });
        return formatOut({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }],
          },
        });
      }
      if (uri === `brand://${brand.id}/activity/report`) {
        const data = await executeBrandMcpTool(brand, 'brand_activity_report', { section: 'all' });
        return formatOut({
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }],
          },
        });
      }
      throw new Error(`Resource "${uri}" is not accessible under brand "${brand.id}".`);
    }

    return formatOut({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${String(rpc.method)}` },
    });
  } catch (err) {
    return formatOut({
      jsonrpc: '2.0',
      id,
      error: { code: -32000, message: err instanceof Error ? err.message : 'MCP execution error.' },
    });
  }
}
