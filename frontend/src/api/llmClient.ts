/** OpenAI-compatible chat client that works inside Tauri (plugin-http) and in the browser. */

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  timeoutS: number;
  stream: boolean;
  proxy?: string;
  acceptInvalidCerts?: boolean;
  reasoningEffort?: string;
  /** Optional per-model output ceiling reported by /models (max_output_tokens). */
  modelMaxTokens?: number;
}

/** Fallback ceiling when the provider does not report an output limit. */
export const MAX_TOKENS_CEILING = 65536;
/** Hard sanity bound so a bogus /models value can never be sent. */
export const MAX_TOKENS_ABSOLUTE = 1_000_000;
/** Floor used when escalating a retry after a reasoning-only reply. */
export const MAX_TOKENS_RETRY_FLOOR = 32000;

/**
 * Resolve the effective `max_tokens`.
 *
 * `max_tokens` is an upper bound, not a reservation: unused budget costs nothing, so being
 * generous only prevents truncation (reasoning models spend most of it on hidden reasoning).
 * `<= 0` means "use the model ceiling".
 */
export function resolveMaxTokens(configured: number, modelMaxTokens?: number): number {
  const reported = Number(modelMaxTokens);
  const limit =
    Number.isFinite(reported) && reported > 0
      ? Math.min(reported, MAX_TOKENS_ABSOLUTE)
      : MAX_TOKENS_CEILING;
  if (!Number.isFinite(configured) || configured <= 0) return limit;
  return Math.max(64, Math.min(Math.round(configured), limit));
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface ChatUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export interface ChatResult {
  content: string;
  usage?: ChatUsage;
  model?: string;
  toolCalls?: ToolCall[];
  finishReason?: string;
}

export class LlmError extends Error {
  status?: number;
  detail?: string;
  kind: "auth" | "rate" | "timeout" | "network" | "bad-response" | "aborted";

  constructor(kind: LlmError["kind"], message: string, status?: number, detail?: string) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.detail = detail;
  }
}

function isTauri(): boolean {
  return Boolean((globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
}

async function resolveFetch(): Promise<typeof fetch> {
  if (isTauri()) {
    const mod = await import("@tauri-apps/plugin-http");
    return mod.fetch as unknown as typeof fetch;
  }
  const globalFetch = (globalThis as { fetch?: typeof fetch }).fetch;
  if (!globalFetch) throw new LlmError("network", "no fetch implementation available");
  return globalFetch.bind(globalThis) as typeof fetch;
}

export function normalizeBaseUrl(baseUrl: string): string {
  return (baseUrl || "").trim().replace(/\/+$/, "");
}

export function authHeaders(config: LlmConfig): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
  return headers;
}

type CompletionChoice = { message?: { content?: string }; delta?: { content?: string | null }; finish_reason?: string };

/** Recover a plain (non-SSE) completion body when a gateway ignores `stream: true`. */
function recoverContentFromBody(raw: string): { content: string; usage?: ChatUsage; model?: string } {
  const tryParse = (text: string) => {
    try {
      const json = JSON.parse(text) as { choices?: CompletionChoice[]; usage?: ChatUsage; model?: string };
      const content = json.choices?.[0]?.message?.content || "";
      return content ? { content, usage: json.usage, model: json.model } : null;
    } catch {
      return null;
    }
  };
  const whole = tryParse(raw.trim());
  if (whole) return whole;
  const payloads = raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim())
    .filter((p) => p && p !== "[DONE]");
  for (const payload of payloads.reverse()) {
    const parsed = tryParse(payload);
    if (parsed) return parsed;
  }
  return { content: "" };
}

export interface ModelInfo {
  id: string;
  label?: string;
  /** Output token ceiling reported by the provider (max_output_tokens / max_completion_tokens). */
  maxOutputTokens?: number;
  /** Context window when reported. */
  contextLength?: number;
}

export async function listModels(config: LlmConfig): Promise<ModelInfo[]> {
  const doFetch = await resolveFetch();
  const url = `${normalizeBaseUrl(config.baseUrl)}/models`;
  const res = await doFetch(url, { method: "GET", headers: authHeaders(config) });
  if (!res.ok) {
    const kind = res.status === 401 || res.status === 403 ? "auth" : "bad-response";
    throw new LlmError(kind, `models HTTP ${res.status}`, res.status);
  }
  const data = (await res.json()) as {
    data?: {
      id: string;
      display_name?: string;
      max_output_tokens?: number;
      max_completion_tokens?: number;
      context_length?: number;
      context_window?: number;
    }[];
  };
  return (data.data || []).map((m) => ({
    id: m.id,
    label: m.display_name,
    maxOutputTokens: m.max_output_tokens ?? m.max_completion_tokens,
    contextLength: m.context_length ?? m.context_window,
  }));
}

/** Connectivity probe: model count + a tiny completion latency. */
export async function testConnection(
  config: LlmConfig
): Promise<{ ok: boolean; modelCount?: number; latencyMs?: number; detail?: string }> {
  const started = Date.now();
  try {
    const models = await listModels(config).catch(() => null);
    const t0 = Date.now();
    await chatCompletion(
      { ...config, maxTokens: Math.max(300, config.maxTokens), stream: false },
      [{ role: "user", content: "ok" }],
      { signal: new AbortController().signal }
    );
    return { ok: true, modelCount: models?.length, latencyMs: Date.now() - t0 };
  } catch (err) {
    const e = err as LlmError;
    return { ok: false, detail: `${e.message}${e.detail ? ` (${e.detail})` : ""}`, latencyMs: Date.now() - started };
  }
}

export interface ChatRequestOptions {
  onDelta?: (chunk: string) => void;
  signal?: AbortSignal;
  tools?: unknown[];
  toolChoice?: "auto" | "none";
  /** Internal: number of automatic retries already spent on "reasoning ate all tokens". */
  _retries?: number;
}

export async function chatCompletion(
  config: LlmConfig,
  messages: ChatMessage[],
  options: ChatRequestOptions = {}
): Promise<ChatResult> {
  const doFetch = await resolveFetch();
  const controller = new AbortController();
  const timeoutMs = Math.max(2, config.timeoutS) * 1000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort);

  const body: Record<string, unknown> = {
    model: config.model,
    messages,
    temperature: config.temperature,
    max_tokens: resolveMaxTokens(config.maxTokens, config.modelMaxTokens),
    stream: Boolean(config.stream),
  };
  if (options.tools?.length) {
    body.tools = options.tools;
    body.tool_choice = options.toolChoice || "auto";
  }
  if (config.reasoningEffort) body.reasoning = { effort: config.reasoningEffort };

  const init: Record<string, unknown> = {
    method: "POST",
    headers: authHeaders(config),
    body: JSON.stringify(body),
    signal: controller.signal,
    connectTimeout: timeoutMs,
  };
  if (config.proxy) init.proxy = { all: config.proxy };
  if (config.acceptInvalidCerts) init.danger = { acceptInvalidCerts: true, acceptInvalidHostnames: true };

  let res: Response;
  try {
    res = await doFetch(`${normalizeBaseUrl(config.baseUrl)}/chat/completions`, init as RequestInit);
  } catch (err) {
    clearTimeout(timer);
    if (controller.signal.aborted) throw new LlmError("timeout", "request timed out");
    throw new LlmError("network", (err as Error).message);
  }

  if (!res.ok) {
    clearTimeout(timer);
    const text = await res.text().catch(() => "");
    const kind = res.status === 401 || res.status === 403 ? "auth" : res.status === 429 ? "rate" : "bad-response";
    throw new LlmError(kind, `HTTP ${res.status}`, res.status, text.slice(0, 300));
  }

  try {
    if (!config.stream || !res.body) {
      const data = (await res.json()) as {
        choices?: { message?: { content?: string; tool_calls?: ToolCall[] }; finish_reason?: string }[];
        usage?: ChatUsage;
        model?: string;
      };
      const choice = data.choices?.[0];
      const content = choice?.message?.content || "";
      const toolCalls = choice?.message?.tool_calls;
      if (!content.trim() && !toolCalls?.length && choice?.finish_reason === "length") {
        // Reasoning models can spend the whole budget on hidden reasoning and return nothing.
        // Retry once with a larger budget before surfacing the error.
        if ((options._retries ?? 0) < 1) {
          return chatCompletion(
            {
              ...config,
              maxTokens: Math.min(
                resolveMaxTokens(0, config.modelMaxTokens),
                Math.max(config.maxTokens * 2, MAX_TOKENS_RETRY_FLOOR)
              ),
            },
            messages,
            { ...options, _retries: (options._retries ?? 0) + 1 }
          );
        }
        throw new LlmError("bad-response", "模型在思考阶段用尽了 max_tokens，请调大「短评 max_tokens」", 200);
      }
      return { content, usage: data.usage, model: data.model, toolCalls, finishReason: choice?.finish_reason };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let rawAll = "";
    let content = "";
    let usage: ChatUsage | undefined;
    let model: string | undefined;
    const toolAcc: ToolCall[] = [];

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      rawAll += text;
      buffer += text;
      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";
      for (const frame of frames) {
        for (const line of frame.split("\n")) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const json = JSON.parse(payload) as {
              choices?: {
                delta?: {
                  content?: string | null;
                  tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
                };
              }[];
              usage?: ChatUsage;
              model?: string;
            };
            const delta = json.choices?.[0]?.delta;
            if (delta?.content) {
              content += delta.content;
              options.onDelta?.(delta.content);
            }
            for (const part of delta?.tool_calls || []) {
              const index = part.index ?? toolAcc.length;
              const current = toolAcc[index] || { id: "", type: "function" as const, function: { name: "", arguments: "" } };
              if (part.id) current.id = part.id;
              if (part.function?.name) current.function.name = part.function.name;
              if (part.function?.arguments) current.function.arguments += part.function.arguments;
              toolAcc[index] = current;
            }
            if (json.usage) usage = json.usage;
            if (json.model) model = json.model;
          } catch {
            /* keep-alive or partial frame */
          }
        }
      }
    }
    const toolCalls = toolAcc.filter((t) => t.function.name);
    if (!content.trim() && !toolCalls.length) {
      // Some gateways ignore "stream": true and answer with a plain completion.
      const recovered = recoverContentFromBody(rawAll);
      if (recovered.content) {
        content = recovered.content;
        usage = usage || recovered.usage;
        model = model || recovered.model;
        options.onDelta?.(recovered.content);
      } else {
        // Same retry path for the streaming variant (empty content, no tool calls).
        if ((options._retries ?? 0) < 1) {
          return chatCompletion(
            {
              ...config,
              maxTokens: Math.min(
                resolveMaxTokens(0, config.modelMaxTokens),
                Math.max(config.maxTokens * 2, MAX_TOKENS_RETRY_FLOOR)
              ),
            },
            messages,
            { ...options, _retries: (options._retries ?? 0) + 1 }
          );
        }
        throw new LlmError("bad-response", "模型只返回了思考内容或空回复，请调大 max_tokens 或换模型", 200);
      }
    }
    return { content, usage, model, toolCalls: toolCalls.length ? toolCalls : undefined };
  } catch (err) {
    if (controller.signal.aborted) throw new LlmError("timeout", "request timed out");
    throw new LlmError("network", (err as Error).message);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
