import { RuntimeError } from "../errors.ts";
import type { ChatToolCall, JsonValue, LlmRouter, ModelChunk, ModelRequest, RouterProfile } from "../types.ts";
import { isPlainObject } from "../util.ts";

interface ToolCallDelta {
  index?: number | null;
  id?: string | null;
  type?: string;
  function?: { name?: string | null; arguments?: string | null };
  extra_content?: JsonValue;
}

interface PendingCall {
  id: string;
  name: string;
  args: string;
  extra?: JsonValue;
}

/**
 * Assembles streamed tool-call fragments into whole calls. Providers disagree on how they
 * label fragments: OpenAI uses `index`; Gemini may send no index and empty ids; LiteLLM and
 * older Ollama send every call at index 0. A new non-empty id always starts a new call; a
 * seen id joins its call; otherwise `index`, and with no index a second function name, decide.
 */
export class ToolCallAssembler {
  private readonly calls: PendingCall[] = [];
  private readonly byId = new Map<string, PendingCall>();
  private readonly byIndex = new Map<number, PendingCall>();

  add(delta: ToolCallDelta): void {
    const id = delta.id ? delta.id : "";
    const name = delta.function?.name ?? "";
    const index = typeof delta.index === "number" ? delta.index : null;
    let target: PendingCall | undefined;
    if (id && this.byId.has(id)) target = this.byId.get(id);
    else if (!id && index !== null) target = this.byIndex.get(index);
    else if (!id && index === null) {
      const last = this.calls.at(-1);
      if (last && !(name && last.name)) target = last;
    }
    if (!target) {
      target = { id, name: "", args: "" };
      this.calls.push(target);
    }
    if (id) {
      if (!target.id) target.id = id;
      this.byId.set(id, target);
    }
    if (index !== null) this.byIndex.set(index, target);
    if (name && !target.name) target.name = name;
    if (delta.function?.arguments) target.args += delta.function.arguments;
    if (delta.extra_content !== undefined && delta.extra_content !== null) target.extra = delta.extra_content;
  }

  finish(): ChatToolCall[] {
    return this.calls
      .filter((c) => c.name)
      .map((c, i) => ({
        id: c.id || `call_${i}`,
        type: "function" as const,
        function: { name: c.name, arguments: c.args.trim() === "" ? "{}" : c.args },
        ...(c.extra === undefined ? {} : { extra_content: c.extra }),
      }));
  }
}

/** Parse a Server-Sent Events byte stream into `data:` payloads. */
export async function* sseData(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<string> {
  const reader = body.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
  let buffer = "";
  const onAbort = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let sep: number;
      while ((sep = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const event = buffer.slice(0, sep);
        buffer = buffer.slice(sep).replace(/^\r?\n\r?\n/, "");
        const data = event
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).replace(/^ /, ""))
          .join("\n");
        if (data) yield data;
      }
    }
    if (buffer.trim().startsWith("data:")) yield buffer.trim().slice(5).trim();
  } finally {
    signal.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
  if (signal.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
}

function providerMessage(status: number, host: string, body: string): string {
  let detail = body.trim();
  try {
    const parsed: unknown = JSON.parse(body);
    if (isPlainObject(parsed)) {
      const err = parsed["error"];
      if (isPlainObject(err) && typeof err["message"] === "string") detail = err["message"];
      else if (typeof err === "string") detail = err;
      else if (typeof parsed["message"] === "string") detail = parsed["message"];
    }
  } catch {
    /* plain-text error body */
  }
  if (detail.length > 300) detail = `${detail.slice(0, 300)}…`;
  if (status === 401 || status === 403) return `The AI provider at ${host} did not accept the key (HTTP ${status}). ${detail}`;
  if (status === 402) return `The AI provider at ${host} needs credit on this account before it will answer (HTTP 402). ${detail}`;
  if (status === 429) return `The AI provider at ${host} is rate-limiting or out of credit (HTTP 429). ${detail}`;
  return `The AI provider at ${host} returned HTTP ${status}. ${detail}`;
}

/**
 * Finish reasons as OpenAI-compatible providers and the proxies in front of them spell them,
 * mapped to the engine's `stop`, `tool_calls`, `length` and `refusal` (the other spellings are
 * ones LiteLLM's map_finish_reason maps to stop, tool_calls, length or content_filter). Matching
 * ignores case: Gemini's endpoint can pass native uppercase values through. Any other value, such
 * as OpenRouter's or Mistral's `error`, vLLM's `abort`, Gemini's `MALFORMED_FUNCTION_CALL` or the
 * legacy `function_call` (this router reads only `tool_calls`), passes through unchanged, and the
 * engine fails the agent on it.
 */
const FINISH: Record<string, string> = {
  stop: "stop",
  end_turn: "stop",
  stop_sequence: "stop",
  eos: "stop",
  eos_token: "stop",
  complete: "stop",
  tool_calls: "tool_calls",
  tool_use: "tool_calls",
  tool_call: "tool_calls",
  length: "length",
  max_tokens: "length",
  model_length: "length",
  model_context_window_exceeded: "length",
  content_filter: "refusal",
  content_filtered: "refusal",
  refusal: "refusal",
  safety: "refusal",
  recitation: "refusal",
  blocklist: "refusal",
  prohibited_content: "refusal",
  spii: "refusal",
  sensitive: "refusal",
  guardrail_intervened: "refusal",
};

/** The chunk's finish reason, mapped; undefined for none (some servers send the string "null"). */
function finishReasonOf(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "" || value === "null") return undefined;
  return FINISH[value.toLowerCase()] ?? value;
}

const finished = (reason: string | undefined) => reason === "stop" || reason === "tool_calls";

function errorText(error: unknown): string {
  if (typeof error === "string" && error.trim()) return error;
  if (isPlainObject(error) && typeof error["message"] === "string") return error["message"];
  return "an error";
}

export interface OpenAICompatibleOptions {
  fetch?: typeof fetch;
}

/**
 * OpenAI-compatible chat-completions router (`POST {baseUrl}/chat/completions`, SSE
 * streaming, tool calls). Covers OpenAI, Gemini's OpenAI endpoint, OpenRouter, Otari and a
 * publisher-funded default router. The BYOK key goes only in the Authorization header of
 * requests to `baseUrl` (spec §4); a publisher-funded router gets no key at all.
 */
export class OpenAICompatibleRouter implements LlmRouter {
  readonly profile: Omit<RouterProfile, "apiKey">;
  readonly origin: string;
  private readonly apiKey: string | undefined;
  private readonly doFetch: typeof fetch;
  private readonly keyRequired: boolean;

  constructor(profile: RouterProfile, options: OpenAICompatibleOptions & { keyRequired?: boolean } = {}) {
    const { apiKey, ...rest } = profile;
    this.profile = rest;
    this.apiKey = apiKey;
    this.origin = new URL(profile.baseUrl).origin;
    this.doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.keyRequired = options.keyRequired ?? profile.mode === "byok";
  }

  async *complete(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelChunk> {
    if (this.keyRequired && !this.apiKey) {
      throw new RuntimeError("missing_key", `No API key is set for ${new URL(this.profile.baseUrl).host}. Add one in AI model settings.`);
    }
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" };
    if (this.apiKey) headers["Authorization"] = `Bearer ${this.apiKey}`;
    // Anthropic's OpenAI-compatible endpoint refuses browser CORS requests without this opt-in.
    if (this.origin === "https://api.anthropic.com") headers["anthropic-dangerous-direct-browser-access"] = "true";
    const body: Record<string, unknown> = {
      model: request.model,
      // providerContent belongs to other routers; strict providers reject unknown fields.
      messages: request.messages.map((m) => {
        if (m.role !== "assistant" || m.providerContent === undefined) return m;
        const { providerContent: _omit, ...rest } = m;
        return rest;
      }),
      stream: true,
    };
    if (request.tools && request.tools.length > 0) {
      body["tools"] = request.tools;
      body["tool_choice"] = "auto";
    }
    if (request.temperature !== undefined) body["temperature"] = request.temperature;
    if (request.maxTokens !== undefined) body["max_tokens"] = request.maxTokens;

    const url = `${this.profile.baseUrl.replace(/\/$/, "")}/chat/completions`;
    const host = new URL(url).host;
    let res: Response;
    try {
      res = await this.doFetch(url, { method: "POST", headers, body: JSON.stringify(body), signal, credentials: "omit", referrerPolicy: "no-referrer" });
    } catch (err) {
      if (signal.aborted) throw signal.reason ?? err;
      throw new RuntimeError("model_error", `Could not reach the AI provider at ${host}. It may not allow browser calls (CORS) or the network is down.`, this.origin);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new RuntimeError(res.status === 401 || res.status === 403 ? "missing_key" : "model_error", providerMessage(res.status, host, text), this.origin);
    }

    const assembler = new ToolCallAssembler();
    // Every provider surveyed sends a finish reason when it completes a turn, and `[DONE]` alone
    // proves nothing (Ollama, vLLM and Otari send it after an error too). A stream that ends
    // without a reason was cut off, so its text and tool calls are never used.
    let finishReason: string | undefined;
    const unfinished = (detail: string) =>
      new RuntimeError("model_error", `The answer from the AI provider at ${host} ended before the model finished (${detail}), so it was not used. Try again.`, this.origin);
    let usage: { inputTokens?: number; outputTokens?: number } | undefined;
    const contentType = res.headers.get("content-type") ?? "";

    if (!contentType.includes("text/event-stream") || !res.body) {
      const json = (await res.json()) as { choices?: Array<{ message?: { content?: string | null; tool_calls?: ToolCallDelta[] }; finish_reason?: unknown }>; error?: unknown };
      if (json.error) throw new RuntimeError("model_error", `The AI provider at ${host} reported: ${errorText(json.error)}`, this.origin);
      const choice = json.choices?.[0];
      const reason = finishReasonOf(choice?.finish_reason);
      if (!choice || !reason) throw unfinished("no finish reason");
      if (choice.message?.content) yield { type: "text", delta: choice.message.content };
      for (const [i, tc] of (choice.message?.tool_calls ?? []).entries()) assembler.add({ ...tc, index: i });
      for (const call of assembler.finish()) yield { type: "tool_call", call };
      yield { type: "done", finishReason: reason };
      return;
    }

    for await (const data of sseData(res.body, signal)) {
      if (data === "[DONE]") break;
      let chunk: {
        choices?: Array<{ delta?: { content?: string | null; tool_calls?: ToolCallDelta[] }; finish_reason?: unknown }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
        error?: unknown;
      };
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      if (chunk.error) throw new RuntimeError("model_error", `The AI provider at ${host} reported: ${errorText(chunk.error)}`, this.origin);
      const choice = chunk.choices?.[0];
      const delta = choice?.delta;
      if (delta?.content) yield { type: "text", delta: delta.content };
      for (const tc of delta?.tool_calls ?? []) assembler.add(tc);
      const reason = finishReasonOf(choice?.finish_reason);
      // A failure reason sticks: a later `stop` must not turn a cut-off turn into a finished one.
      if (reason && (finishReason === undefined || finished(finishReason))) finishReason = reason;
      if (chunk.usage) {
        usage = {};
        if (chunk.usage.prompt_tokens !== undefined) usage.inputTokens = chunk.usage.prompt_tokens;
        if (chunk.usage.completion_tokens !== undefined) usage.outputTokens = chunk.usage.completion_tokens;
      }
    }
    if (!finishReason) throw unfinished("the stream stopped without a finish reason");
    for (const call of assembler.finish()) yield { type: "tool_call", call };
    yield usage ? { type: "done", finishReason, usage } : { type: "done", finishReason };
  }
}
