import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_WA_BUSINESS_MARKERS = {
  enquiry: ['enq', 'enquiry'],
  student: ['student', 'citylight', 'city light', 'vesu', 'pal'],
};

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesMarkerWord(savedName, markers, allowSubstring = false) {
  const clean = savedName.trim();
  if (!clean) return false;
  const cleanLower = clean.toLowerCase();
  return markers.some((raw) => {
    const marker = String(raw || '').trim();
    if (!marker) return false;
    if (allowSubstring && marker.length >= 3) {
      return cleanLower.includes(marker.toLowerCase());
    }
    const rx = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(marker)}(?:$|[^a-z])`, 'i');
    return rx.test(clean);
  });
}

function normalizePhoneDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

/** Classifies a WhatsApp contact using block list + business markers so personal contacts never leave the PC. */
function classifyScannerContact(input, cfg) {
  if (input.isGroup) return { allowed: false, reason: 'group' };

  const targetDigits = normalizePhoneDigits(input.phone || '');
  const blocked = (cfg?.blockedPhones ?? []).map(normalizePhoneDigits).filter(Boolean);
  if (targetDigits && blocked.some((b) => targetDigits === b || targetDigits.endsWith(b) || b.endsWith(targetDigits))) {
    return { allowed: false, reason: 'blocked' };
  }

  const name = String(input.name || '').trim();
  const isUnknownOrPhoneOnly = !name || /^\+?[\d\s\-()]+$/.test(name);
  if (isUnknownOrPhoneOnly) {
    return { allowed: true, label: 'new' };
  }

  const markers = cfg?.businessMarkers ?? DEFAULT_WA_BUSINESS_MARKERS;
  if (matchesMarkerWord(name, markers.enquiry, true)) {
    return { allowed: true, label: 'enquiry' };
  }
  if (matchesMarkerWord(name, markers.student, false)) {
    return { allowed: true, label: 'student' };
  }
  if (cfg?.personalFilter !== false) {
    return { allowed: false, reason: 'personal' };
  }
  return { allowed: true, label: 'enquiry' };
}

const HERE = dirname(fileURLToPath(import.meta.url));
export const WA_SCANNER_CONFIG_PATH = resolve(HERE, '..', '.wa-scanner.json');

export function readScannerConfig(configPath = WA_SCANNER_CONFIG_PATH) {
  let fileCfg = {};
  if (existsSync(configPath)) {
    try {
      fileCfg = JSON.parse(readFileSync(configPath, 'utf8'));
    } catch {
      fileCfg = {};
    }
  }
  return {
    mcpUrl: String(process.env.WHATSAPP_MCP_URL || fileCfg.mcpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, ''),
    mcpToken: String(process.env.WHATSAPP_MCP_TOKEN || fileCfg.mcpToken || '').trim(),
  };
}

export function saveScannerConfig(patch, configPath = WA_SCANNER_CONFIG_PATH) {
  const prev = readScannerConfig(configPath);
  const next = {
    mcpUrl: String(patch?.mcpUrl || prev.mcpUrl || 'http://127.0.0.1:3000').replace(/\/+$/, ''),
    mcpToken: patch?.mcpToken !== undefined ? String(patch.mcpToken || '').trim() : prev.mcpToken,
  };
  writeFileSync(configPath, JSON.stringify({ mcpUrl: next.mcpUrl, mcpToken: next.mcpToken }, null, 2), 'utf8');
  return next;
}

async function callMcpTool(cfg, name, args, f = fetch) {
  if (!cfg.mcpToken) return null;
  const res = await f(`${cfg.mcpUrl}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.mcpToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  if (!res.ok) return null;
  const raw = await res.text();
  let rpc = null;
  if (raw.trim().startsWith('{')) {
    rpc = JSON.parse(raw);
  } else {
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith('data: ')) {
        try {
          rpc = JSON.parse(line.slice(6));
        } catch {
          // skip non-JSON SSE line
        }
      }
    }
  }
  const text = rpc?.result?.content?.[0]?.text;
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function getScannerStatus(cfg, f = fetch) {
  const tokenConfigured = Boolean(cfg.mcpToken && cfg.mcpToken.length >= 12);
  let health = null;
  try {
    const hr = await f(`${cfg.mcpUrl}/health`);
    if (hr.ok) health = await hr.json();
  } catch (err) {
    return {
      reachable: false,
      tokenConfigured,
      state: 'offline',
      error: `WhatsApp MCP is not reachable at ${cfg.mcpUrl} (${err instanceof Error ? err.message : 'offline'}).`,
    };
  }
  if (!health) {
    return { reachable: false, tokenConfigured, state: 'offline', error: `WhatsApp MCP health failed at ${cfg.mcpUrl}.` };
  }
  if (!tokenConfigured) {
    return {
      reachable: true,
      tokenConfigured: false,
      state: String(health.whatsapp || 'unknown'),
      error: 'Save your MCP_AUTH_TOKEN in Brand Studio to read QR status and chats.',
    };
  }

  const mcpStatus = await callMcpTool(cfg, 'whatsapp_status', {}, f);
  const state = String(mcpStatus?.state || health.whatsapp || 'unknown');
  let qrDataUrl = null;
  if (state === 'waiting_for_qr') {
    const qrRes = await f(`${cfg.mcpUrl}/qr`, { headers: { Authorization: `Bearer ${cfg.mcpToken}` } }).catch(() => null);
    if (qrRes?.ok) {
      const html = await qrRes.text();
      const m = /src="(data:image\/png;base64,[^"]+)"/i.exec(html);
      if (m) qrDataUrl = m[1];
    }
  }

  return {
    reachable: true,
    tokenConfigured: true,
    state,
    linkedNumber: mcpStatus?.linked_number ?? null,
    qrDataUrl,
    pairingCode: mcpStatus?.pairing_code ?? null,
    storedChats: typeof mcpStatus?.stored_chats === 'number' ? mcpStatus.stored_chats : undefined,
    sendingEnabled: Boolean(mcpStatus?.sending_enabled),
  };
}

/**
 * Retrieves read-only chats from `whatsapp-mcp`, drops personal/blocked contacts cleanly BEFORE leaving the PC,
 * and annotates whether staff or customer sent the last message so Brand Studio builds Work Done / Pending / Reply drafts.
 */
export async function scanReadOnlyChats(cfg, opts = {}, f = fetch) {
  if (!cfg.mcpToken) {
    return { ok: false, scannedRawCount: 0, filteredOutCount: 0, chats: [], error: 'MCP_AUTH_TOKEN is not configured.' };
  }

  const since = opts.since || '30d';
  const limit = Math.min(Math.max(Number(opts.limit) || 30, 5), 60);
  const reportRes = await f(`${cfg.mcpUrl}/api/report?since=${encodeURIComponent(since)}`, {
    headers: { Authorization: `Bearer ${cfg.mcpToken}` },
  }).catch(() => null);
  const reportJson = reportRes?.ok ? await reportRes.json().catch(() => null) : null;
  const reportByPhone = new Map();
  for (const p of Array.isArray(reportJson?.people) ? reportJson.people : []) {
    if (p?.phone) reportByPhone.set(String(p.phone), p);
  }

  const listed = await callMcpTool(cfg, 'list_chats', { type: 'individual', limit }, f);
  const rawChats = Array.isArray(listed?.chats) ? listed.chats : [];
  const filterCfg = {
    personalFilter: opts.personalFilter !== false,
    businessMarkers: {
      enquiry: opts.enquiryMarkers?.length ? opts.enquiryMarkers : ['enq', 'enquiry'],
      student: opts.studentMarkers?.length ? opts.studentMarkers : ['student', 'citylight', 'city light', 'vesu', 'pal'],
    },
    blockedPhones: opts.blockedPhones ?? [],
  };

  let filteredOutCount = 0;
  const chats = [];

  for (const raw of rawChats) {
    const phone = String(raw?.phone || String(raw?.chat_id || '').split('@')[0] || '').trim();
    const name = String(raw?.name || '').trim();
    const check = classifyScannerContact({ name, phone, isGroup: Boolean(raw?.is_group) }, filterCfg);
    if (!check.allowed) {
      filteredOutCount += 1;
      continue;
    }

    const threadRes = await callMcpTool(cfg, 'get_chat_messages', { chat: String(raw.chat_id || phone), limit: 6 }, f);
    const msgs = Array.isArray(threadRes?.messages) ? threadRes.messages : [];
    const mappedMsgs = msgs
      .filter((m) => m?.text)
      .map((m) => ({
        by: m.from === 'me' ? 'staff' : 'customer',
        text: String(m.text),
        ts: String(m.time || ''),
      }));
    const last = mappedMsgs[mappedMsgs.length - 1];
    const enqMeta = reportByPhone.get(phone);

    chats.push({
      phone,
      name,
      lastMessage: last?.text || String(raw?.last_message || ''),
      lastMessageBy: last?.by ?? 'customer',
      lastMessageAt: String(last?.ts || raw?.last_message || new Date().toISOString()),
      matchedKeywords: enqMeta?.matched_keywords
        ? String(enqMeta.matched_keywords).split(',').map((s) => s.trim()).filter(Boolean)
        : [],
      adTitle: enqMeta?.ad_title ? String(enqMeta.ad_title) : undefined,
      isGroup: false,
      messages: mappedMsgs,
    });
  }

  return {
    ok: true,
    linkedNumber: reportJson?.whatsapp?.linked_number ?? null,
    scannedRawCount: rawChats.length,
    filteredOutCount,
    chats,
  };
}
