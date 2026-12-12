/**
 * Multi-provider Cloud LLM client ported from NERDIT Admin's OpenAI-compatible NIM waterfall:
 * - Tries brand Gemini API key first when provided
 * - Falls back automatically to free-tier NVIDIA NIM endpoints (multi-model fallback across Kimi, GLM, MiniMax, Nemotron)
 * - Strips `<think>...</think>` reasoning blocks and markdown code fences before JSON parsing
 */
import type { FetchLike } from './livePublisher';

export const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';

export const NVIDIA_ARTICLE_MODELS: readonly { model: string; label: string }[] = [
  { model: 'nvidia/nemotron-3-ultra-550b-a55b', label: 'Nemotron 3 Ultra' },
  { model: 'moonshotai/kimi-k3.1-pro', label: 'Kimi K3.1 Pro' },
  { model: 'minimaxai/minimax-m3.1-flash', label: 'MiniMax M3.1 Flash' },
  { model: 'z-ai/glm-5.3-flash', label: 'GLM 5.3 Flash' },
];

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmTextResponse {
  ok: true;
  content: string;
  model: string;
  provider: 'gemini_cloud' | 'nvidia_cloud';
}

export interface LlmErrorResponse {
  ok: false;
  error: string;
}

export const shouldTryNextNvidiaModel = (status: number): boolean =>
  status === 404 || status === 410 || status === 429 || status >= 500;

/** Extracts clean JSON/text from reasoning model outputs (`<think>` blocks & ```json fences). */
export function extractCleanJsonText(raw: string): string {
  const noThink = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = /```(?:json)?\s*\r?\n([\s\S]*?)\r?\n?```/i.exec(noThink);
  const body = (fenced?.[1] ?? noThink).trim();
  if (body.startsWith('{') || body.startsWith('[')) return body;
  const firstBrace = body.indexOf('{');
  const lastBrace = body.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return body.slice(firstBrace, lastBrace + 1);
  }
  return body;
}

export async function callOpenAiCompatible(
  opts: {
    baseUrl?: string;
    apiKey: string;
    model: string;
    messages: readonly ChatMessage[];
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
    fetch?: FetchLike;
  },
): Promise<{ ok: true; content: string; model: string } | { ok: false; status: number; error: string }> {
  const f = opts.fetch ?? fetch;
  const baseUrl = (opts.baseUrl || NVIDIA_BASE_URL).replace(/\/+$/, '');
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = opts.timeoutMs ? setTimeout(() => ctrl?.abort(), opts.timeoutMs) : null;
  try {
    const res = await f(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.apiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: opts.model,
        messages: opts.messages,
        temperature: opts.temperature ?? 0.5,
        max_tokens: opts.maxTokens ?? 4096,
      }),
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    const rawText = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      parsed = { message: rawText.slice(0, 200) };
    }
    if (!res.ok) {
      const errObj = parsed.error as { message?: string } | undefined;
      return {
        ok: false,
        status: res.status,
        error: String(errObj?.message || parsed.message || res.statusText || `HTTP ${res.status}`),
      };
    }
    const choices = Array.isArray(parsed.choices)
      ? (parsed.choices as { message?: { content?: string } }[])
      : [];
    const content = String(choices[0]?.message?.content || '').trim();
    if (!content) {
      return { ok: false, status: 502, error: 'Model returned empty content.' };
    }
    return { ok: true, content, model: opts.model };
  } catch (err) {
    return {
      ok: false,
      status: 504,
      error: err instanceof Error ? err.message : 'Network or timeout error',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Fix 27: at most this many NVIDIA models per call, and no new call with less than 2 minutes left. */
export const NVIDIA_MAX_MODELS = 2;
export const NVIDIA_MIN_BUDGET_MS = 120_000;

/** Tries NVIDIA NIM models in priority order until one returns clean text or all fail. */
export async function callNvidiaWithFallback(
  apiKey: string,
  messages: readonly ChatMessage[],
  opts: {
    models?: readonly { model: string; label: string }[];
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
    fetch?: FetchLike;
    /** Most models to try (fix 27). Default 2, so one busy call never eats the scheduler's budget. */
    maxModels?: number;
    /** Epoch ms the caller must finish by. No new model is tried with less than 2 minutes left (fix 27). */
    deadlineMs?: number;
  } = {},
): Promise<LlmTextResponse | LlmErrorResponse> {
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) return { ok: false, error: 'NVIDIA API key is missing.' };

  const candidates = (opts.models ?? NVIDIA_ARTICLE_MODELS).slice(0, Math.max(1, opts.maxModels ?? NVIDIA_MAX_MODELS));
  const failures: string[] = [];

  for (const item of candidates) {
    if (opts.deadlineMs !== undefined && opts.deadlineMs - Date.now() < NVIDIA_MIN_BUDGET_MS) {
      failures.push('Stopped: less than 2 minutes of the run budget left');
      break;
    }
    const res = await callOpenAiCompatible({
      apiKey: cleanKey,
      model: item.model,
      messages,
      temperature: opts.temperature ?? 0.5,
      maxTokens: opts.maxTokens ?? 4096,
      timeoutMs: opts.timeoutMs ?? 18_000,
      fetch: opts.fetch,
    });
    if (res.ok) {
      return {
        ok: true,
        content: res.content,
        model: res.model,
        provider: 'nvidia_cloud',
      };
    }
    failures.push(`${item.label} (${res.status}): ${res.error}`);
    if (!shouldTryNextNvidiaModel(res.status) && res.status !== 504) {
      break;
    }
  }

  return { ok: false, error: failures.join('; ') || 'All NVIDIA NIM models failed.' };
}

/** Generates and parses structured JSON using Gemini first (if configured) and NVIDIA NIM as fallback. */
export async function generateStructuredJsonWithCloudFallback<T>(
  prompt: string,
  opts: {
    geminiApiKey?: string;
    nvidiaApiKey?: string;
    fetch?: FetchLike;
    temperature?: number;
    maxTokens?: number;
  },
): Promise<{ engine: 'gemini_cloud' | 'nvidia_cloud'; model: string; data: T } | null> {
  const f = opts.fetch ?? fetch;
  const gemKey = String(opts.geminiApiKey || '').trim();
  if (gemKey) {
    try {
      const gemRes = await f(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(gemKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
        },
      );
      if (!gemRes.ok) {
        console.warn(`AI failure: provider gemini, model gemini-2.5-flash, HTTP ${gemRes.status}: ${(await gemRes.text().catch(() => '')).slice(0, 300)}`);
      }
      if (gemRes.ok) {
        const raw = await gemRes.text();
        const gemBody = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        const candidates = Array.isArray(gemBody.candidates)
          ? (gemBody.candidates as { content?: { parts?: { text?: string }[] } }[])
          : [];
        const rawText = candidates[0]?.content?.parts?.[0]?.text || '';
        const cleaned = extractCleanJsonText(rawText);
        if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
          return {
            engine: 'gemini_cloud',
            model: 'gemini-2.5-flash',
            data: JSON.parse(cleaned) as T,
          };
        }
        console.warn('AI failure: provider gemini, model gemini-2.5-flash, the reply was not JSON.');
      }
    } catch (err) {
      console.warn(`AI failure: provider gemini, model gemini-2.5-flash: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const nvKey = String(opts.nvidiaApiKey || '').trim();
  if (nvKey) {
    const nvRes = await callNvidiaWithFallback(
      nvKey,
      [
        {
          role: 'system',
          content: 'You are a concise structured JSON generator. Respond ONLY with a valid raw JSON object.',
        },
        { role: 'user', content: prompt },
      ],
      {
        fetch: f,
        temperature: opts.temperature ?? 0.5,
        maxTokens: opts.maxTokens ?? 4096,
      },
    );
    if (nvRes.ok) {
      try {
        const cleaned = extractCleanJsonText(nvRes.content);
        if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
          return {
            engine: 'nvidia_cloud',
            model: nvRes.model,
            data: JSON.parse(cleaned) as T,
          };
        }
        console.warn(`AI failure: provider nvidia, model ${nvRes.model}, the reply was not JSON.`);
      } catch (err) {
        console.warn(`AI failure: provider nvidia, model ${nvRes.model}: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      // One line per model tried: "<label> (<status>): <error>".
      console.warn(`AI failure: provider nvidia, models tried: ${nvRes.error}`);
    }
  }

  return null;
}
