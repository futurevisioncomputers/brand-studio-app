import { getFirestore } from 'firebase-admin/firestore';
import {
  buildScannerActionReportFallback,
  istDayAndTime,
  normalizePhoneDigits,
  type BrandProfile,
} from '@brand-studio/shared';
import {
  brandWaChatRef,
  brandWaChatsCol,
  brandWaOutboxRef,
  brandWaReportRef,
  loadPersistedBrandChatsAsInput,
  sendWhatsAppCloudTextMessage,
  timingSafeTokenEqual,
  type WhatsAppSecretDoc,
} from './whatsapp';

const db = () => getFirestore();

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const BRAND_STUDIO_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'whatsapp_get_followup_report',
    description:
      'Retrieve an isolated per-brand WhatsApp Follow-Up & Enquiry Report (Unanswered Enquiries, Follow-Ups Due 24h+, Existing Customers/Students, Work Done, What To Do, and Drafted Replies).',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        sinceDays: { type: 'number', description: 'Lookback window in days (1-90, default 30).' },
        stage: {
          type: 'string',
          enum: ['unanswered', 'quoted', 'follow_up_due', 'student_active', 'converted', 'closed'],
          description: 'Optional CRM stage filter.',
        },
        includeSuggestedReplies: { type: 'boolean', description: 'Include draft reply suggestions (default true).' },
      },
    },
  },
  {
    name: 'whatsapp_list_chats',
    description:
      'List WhatsApp chats stored exclusively inside this brand (never mixes with other brands), ordered by latest message.',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        stage: {
          type: 'string',
          enum: ['unanswered', 'quoted', 'follow_up_due', 'student_active', 'converted', 'closed'],
        },
        customerType: { type: 'string', enum: ['new_enquiry', 'repeat_customer', 'student'] },
        unansweredOnly: { type: 'boolean' },
        followUpDueOnly: { type: 'boolean' },
        search: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'whatsapp_get_thread',
    description: 'Fetch full chat metadata and recent message timeline for one phone inside this brand.',
    inputSchema: {
      type: 'object',
      required: ['phone'],
      properties: {
        brandId: { type: 'string', description: 'Optional; must match your token brand scope.' },
        phone: { type: 'string', description: 'Customer WhatsApp phone number (digits or +91...).' },
        limit: { type: 'number', description: 'Number of messages (default 30, max 100).' },
      },
    },
  },
  {
    name: 'whatsapp_update_followup',
    description: 'Update follow-up stage, customer type, nextFollowUpAt date/time, or notes for a WhatsApp chat.',
    inputSchema: {
      type: 'object',
      required: ['phone'],
      properties: {
        brandId: { type: 'string' },
        phone: { type: 'string' },
        stage: {
          type: 'string',
          enum: ['unanswered', 'quoted', 'follow_up_due', 'student_active', 'converted', 'closed'],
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
      'Save a follow-up reply draft in Brand Studio outbox (always safe in QR Scanner mode) or send live if brand is in WhatsApp Cloud API mode and sendNow=true.',
    inputSchema: {
      type: 'object',
      required: ['phone', 'text'],
      properties: {
        brandId: { type: 'string' },
        phone: { type: 'string' },
        text: { type: 'string' },
        sendNow: {
          type: 'boolean',
          description: 'Only sends in cloud_api mode; QR Scanner mode is strictly read-only and saves a copyable draft.',
        },
      },
    },
  },
  {
    name: 'brand_list_enquiries',
    description: 'List CRM enquiries stored for this brand across Website, Bio Link, WhatsApp Cloud API, and QR Scanner.',
    inputSchema: {
      type: 'object',
      properties: {
        brandId: { type: 'string' },
        status: { type: 'string', enum: ['new', 'contacted', 'converted'] },
        limit: { type: 'number' },
      },
    },
  },
];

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

  if (name === 'whatsapp_get_followup_report') {
    const sinceDays = Math.min(Math.max(Number(args.sinceDays || 30), 1), 90);
    const stageFilter = typeof args.stage === 'string' ? args.stage : '';
    const includeSuggestedReplies = args.includeSuggestedReplies !== false;
    const chatInputs = await loadPersistedBrandChatsAsInput(brand.id, sinceDays);
    const baseReport = buildScannerActionReportFallback({
      brandId: brand.id,
      brandName: brand.name,
      website: brand.website,
      chats: chatInputs,
      cfg: brand.whatsapp,
      sourceType: 'cloud_sync',
    });

    const threadsSnap = await brandWaChatsCol(brand.id).orderBy('lastMessageAt', 'desc').limit(150).get();
    const nowMs = Date.now();
    const allThreads = threadsSnap.docs.map((d) => d.data() as Record<string, unknown>);
    const filtered = stageFilter ? allThreads.filter((t) => String(t.stage || '') === stageFilter) : allThreads;

    const unansweredWithSla = filtered
      .filter((t) => String(t.lastMessageBy || '') === 'customer' && String(t.status || 'open') !== 'done')
      .map((t) => {
        const custAt = String(t.lastCustomerAt || t.lastMessageAt || '');
        const hoursWaiting = custAt ? Math.max(0, Math.round((nowMs - Date.parse(custAt)) / 3_600_000)) : 0;
        const slaBucket = hoursWaiting >= 24 ? '>24h_urgent' : hoursWaiting >= 2 ? '2-24h' : '<2h_fresh';
        return {
          phone: String(t.phone || ''),
          customerName: String(t.customerName || ''),
          customerType: String(t.customerType || 'new_enquiry'),
          stage: String(t.stage || 'unanswered'),
          hoursWaiting,
          slaBucket,
          lastText: String(t.lastText || ''),
          adTitle: t.adTitle ? String(t.adTitle) : undefined,
        };
      });

    const followUpsDue = filtered
      .filter((t) => {
        const st = String(t.stage || '');
        if (st === 'follow_up_due') return true;
        if (st === 'quoted' && t.lastStaffAt) {
          return nowMs - Date.parse(String(t.lastStaffAt)) >= 24 * 3_600_000;
        }
        return false;
      })
      .map((t) => ({
        phone: String(t.phone || ''),
        customerName: String(t.customerName || ''),
        stage: String(t.stage || 'quoted'),
        nextFollowUpAt: t.nextFollowUpAt ? String(t.nextFollowUpAt) : undefined,
        lastStaffAt: String(t.lastStaffAt || ''),
        lastText: String(t.lastText || ''),
        notes: t.notes ? String(t.notes) : undefined,
      }));

    const existingCustomers = filtered
      .filter((t) => t.customerType === 'repeat_customer' || t.customerType === 'student')
      .slice(0, 30)
      .map((t) => ({
        phone: String(t.phone || ''),
        customerName: String(t.customerName || ''),
        customerType: String(t.customerType),
        stage: String(t.stage || 'student_active'),
        lastText: String(t.lastText || ''),
        lastMessageAt: String(t.lastMessageAt || ''),
      }));

    const savedSnap = await brandWaReportRef(brand.id, 'latest').get();
    return {
      brandId: brand.id,
      brandName: brand.name,
      mode: brand.whatsapp?.mode ?? 'none',
      generatedAt: new Date().toISOString(),
      istDate: istDayAndTime(new Date().toISOString())?.dateKey,
      totals: {
        ...baseReport.totals,
        followUpDueCount: followUpsDue.length,
        existingCustomerCount: existingCustomers.length,
      },
      unansweredEnquiries: unansweredWithSla,
      followUpsDue,
      existingCustomers,
      workDone: baseReport.workDone,
      whatToDo: baseReport.whatToDo,
      ...(includeSuggestedReplies ? { suggestedReplies: baseReport.suggestedReplies } : {}),
      lastSavedReportAt: savedSnap.exists ? savedSnap.data()?.generatedAt : undefined,
    };
  }

  if (name === 'whatsapp_list_chats') {
    const limit = Math.min(Math.max(Number(args.limit || 40), 1), 100);
    const snap = await brandWaChatsCol(brand.id).orderBy('lastMessageAt', 'desc').limit(limit).get();
    const search = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
    const chats = snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((c) => {
        if (typeof args.stage === 'string' && args.stage && c.stage !== args.stage) return false;
        if (typeof args.customerType === 'string' && args.customerType && c.customerType !== args.customerType) {
          return false;
        }
        if (args.unansweredOnly && c.lastMessageBy !== 'customer') return false;
        if (args.followUpDueOnly && c.stage !== 'follow_up_due' && c.stage !== 'quoted') return false;
        if (search) {
          const hay = `${c.customerName || ''} ${c.phone || ''} ${c.lastText || ''} ${c.notes || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });
    return { brandId: brand.id, count: chats.length, chats };
  }

  if (name === 'whatsapp_get_thread') {
    const phone = normalizePhoneDigits(String(args.phone || ''));
    if (!phone) throw new Error('Valid phone number is required.');
    const chatRef = brandWaChatRef(brand.id, phone);
    const chatSnap = await chatRef.get();
    if (!chatSnap.exists) throw new Error(`No WhatsApp thread found for +${phone} under brand "${brand.id}".`);
    const limit = Math.min(Math.max(Number(args.limit || 30), 1), 100);
    const msgsSnap = await chatRef.collection('messages').orderBy('ts', 'desc').limit(limit).get();
    return {
      brandId: brand.id,
      thread: chatSnap.data(),
      messages: msgsSnap.docs.map((d) => d.data()).reverse(),
    };
  }

  if (name === 'whatsapp_update_followup') {
    const phone = normalizePhoneDigits(String(args.phone || ''));
    if (!phone) throw new Error('Valid phone number is required.');
    const chatRef = brandWaChatRef(brand.id, phone);
    const snap = await chatRef.get();
    if (!snap.exists) throw new Error(`Chat +${phone} not found in brand "${brand.id}".`);
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (typeof args.stage === 'string') patch.stage = args.stage;
    if (typeof args.customerType === 'string') patch.customerType = args.customerType;
    if (typeof args.nextFollowUpAt === 'string') patch.nextFollowUpAt = args.nextFollowUpAt;
    if (typeof args.notes === 'string') patch.notes = args.notes.slice(0, 1000);
    await chatRef.update(patch);
    return { ok: true, brandId: brand.id, phone: `+${phone}`, updated: patch };
  }

  if (name === 'whatsapp_draft_or_send_reply') {
    const phone = normalizePhoneDigits(String(args.phone || ''));
    const text = String(args.text || '').trim();
    if (!phone || !text) throw new Error('phone and text are required.');
    const nowIso = new Date().toISOString();
    const chatRef = brandWaChatRef(brand.id, phone);
    const chatSnap = await chatRef.get();
    const customerName = String(chatSnap.data()?.customerName || `+${phone}`);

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

  throw new Error(`Unknown MCP tool "${name}".`);
}

const SUPPORTED_PROTOCOL_VERSIONS = new Set(['2025-06-18', '2025-03-26', '2024-11-05']);

/** Handles Cloud MCP requests (Streamable HTTP + JSON-RPC 2.0) compatible with Claude, Gemini, Codex, and Brand Studio. */
export async function handleBrandMcpRequest(req: {
  method: string;
  path?: string;
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
  body?: unknown;
}): Promise<{ status: number; headers?: Record<string, string>; body?: unknown; ssePayload?: string }> {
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
  const resolved = await resolveBrandMcpToken(token);
  if (!resolved) {
    return {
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
  const { brand } = resolved;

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
            name: `brand-studio-${brand.id}`,
            version: '1.0.0',
          },
        },
      });
    }

    if (rpc.method === 'ping') {
      return formatOut({ jsonrpc: '2.0', id, result: {} });
    }

    if (rpc.method === 'tools/list') {
      return formatOut({ jsonrpc: '2.0', id, result: { tools: BRAND_STUDIO_MCP_TOOLS } });
    }

    if (rpc.method === 'tools/call') {
      const toolName = String(rpc.params?.name || '');
      const toolArgs = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
      const data = await executeBrandMcpTool(brand, toolName, toolArgs);
      return formatOut({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        },
      });
    }

    if (rpc.method === 'resources/list') {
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
          ],
        },
      });
    }

    if (rpc.method === 'resources/read') {
      const uri = String(rpc.params?.uri || '');
      if (uri !== `brand://${brand.id}/whatsapp/followup-report`) {
        throw new Error(`Resource "${uri}" is not accessible under brand "${brand.id}".`);
      }
      const data = await executeBrandMcpTool(brand, 'whatsapp_get_followup_report', {});
      return formatOut({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
        },
      });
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
