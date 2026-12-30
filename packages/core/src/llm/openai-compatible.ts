import { RuntimeError } from "../errors.ts";
import type { ChatMessage, ChatToolCall, JsonValue, LlmRouter, ModelChunk, ModelRequest, RouterProfile } from "../types.ts";
import { closed, isPlainObject, sleep } from "../util.ts";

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

/** Nothing arrived for as long as the reader of a stream allows. */
class StreamSilent extends Error {}

/**
 * Parse a Server-Sent Events byte stream into `data:` payloads. With `silentMs`, a sender that is
 * silent for that long ends it with StreamSilent. Any bytes are a sign of life, comment lines such
 * as `: OPENROUTER PROCESSING` included, and the clock runs only while a read is waiting, so a
 * slow consumer is never taken for a silent sender.
 */
export async function* sseData(body: ReadableStream<Uint8Array>, signal: AbortSignal, silentMs?: number): AsyncGenerator<string> {
  const reader = body.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
  let buffer = "";
  let silent = false;
  const onAbort = () => void reader.cancel().catch(() => {});
  const onSilent = () => {
    silent = true;
    onAbort();
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      const clock = silentMs === undefined ? undefined : setTimeout(onSilent, silentMs);
      const { value, done } = await reader.read().finally(() => clearTimeout(clock));
      if (silent) throw new StreamSilent();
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

/** Gemini answers a wrong key with HTTP 400, not 401 (seen 2026-12-27). */
function refusedKey(status: number, body: string): boolean {
  return status === 401 || status === 403 || (status === 400 && /pass a valid API key|API key not valid/i.test(errorWords(body)));
}

/**
 * OpenAI answers the preflight with CORS headers but a wrong key's 401 without them (seen
 * 2026-12-27), so a page sees a failed connection where the key was refused.
 */
function unreachable(host: string): string {
  if (host === "api.openai.com") {
    return `The AI provider at ${host} gave no answer that a web page can read. A wrong key looks like this there, so check the key first; otherwise the network may be down.`;
  }
  return `Could not reach the AI provider at ${host}. It may not allow browser calls (CORS) or the network is down.`;
}

const SHARED_UNREACHABLE =
  "The shared free model could not be reached; the network may be down. Try again, or open “Change your model or key”: “Stop using it” brings back what you had before, your own key or the checks that need no model.";

/** The provider's own words in an error body, or the whole body when it has no such field. */
function errorWords(body: string): string {
  try {
    let parsed: unknown = JSON.parse(body);
    // Gemini wraps the error object in an array.
    if (Array.isArray(parsed)) parsed = parsed[0];
    if (isPlainObject(parsed)) {
      const fromError = errorDetail(parsed["error"]);
      if (fromError) return fromError;
      if (typeof parsed["message"] === "string") return parsed["message"];
    }
  } catch {
    /* plain-text error body */
  }
  return body.trim();
}

/** The sentence our Worker (apps/free-model) answers an error with, which it marks as its own. When something in front of it answered, the visitor's key, which was not used, is not to blame. */
function sharedModelWords(body: string): string {
  try {
    const { error } = JSON.parse(body) as { error?: { type?: unknown; message?: unknown } };
    if (error?.type === "shared_free_model" && typeof error.message === "string") return closed(error.message);
  } catch {
    /* an HTML page, say */
  }
  return SHARED_UNREACHABLE;
}

function providerMessage(status: number, host: string, body: string): string {
  let detail = errorWords(body);
  detail = closed(detail.length > 300 ? `${detail.slice(0, 300)}…` : detail);
  if (refusedKey(status, body)) return `The AI provider at ${host} did not accept the key (HTTP ${status}). ${detail}`;
  if (status === 402) return `The AI provider at ${host} needs credit on this account before it will answer (HTTP 402). ${detail}`;
  if (status === 429) return `The AI provider at ${host} is rate-limiting or out of credit (HTTP 429). ${detail}`;
  // Ours comes first: a router passes on whatever its own provider wrote.
  if (status === 404) return `The AI provider at ${host} does not have this model right now (HTTP 404). Choose another model, or try again later. ${detail}`;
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

/**
 * A provider's `error` value in words: the string, or the object's message plus the upstream
 * provider's own reason that OpenRouter puts in `metadata.raw` (its message alone can be just
 * "Provider returned error"). Undefined when it has neither.
 */
function errorDetail(error: unknown): string | undefined {
  if (typeof error === "string") return error.trim() || undefined;
  if (!isPlainObject(error) || typeof error["message"] !== "string") return undefined;
  const message = error["message"];
  let raw = isPlainObject(error["metadata"]) ? error["metadata"]["raw"] : undefined;
  if (raw !== undefined && raw !== null && typeof raw !== "string") raw = JSON.stringify(raw);
  return typeof raw === "string" && raw.trim() && raw.trim() !== message ? `${message}: ${raw.trim()}` : message;
}

function errorText(error: unknown): string {
  const detail = errorDetail(error) ?? "an error";
  return detail.length > 300 ? `${detail.slice(0, 300)}…` : detail;
}

/**
 * Retries follow the official OpenAI and Anthropic SDKs (Stainless clients' `shouldRetry` and
 * `retryRequest`): up to 2 retries on a failed connection, 408, 409, 429 or 5xx, unless the server
 * sends `x-should-retry`; the wait is `retry-after-ms`, then `Retry-After` (seconds or a date),
 * else 0.5 s doubling up to 8 s less up to 25% jitter. A browser can read those headers only where
 * the provider exposes them to CORS: of the providers checked (2026-12-20), OpenRouter exposes
 * `Retry-After` alone, and OpenAI, Gemini and Otari none, so the backoff covers the rest. Unlike
 * the SDKs, a server asking for more than a minute gets no retry: a visitor is waiting.
 */
const MAX_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 60_000;
/**
 * Unlike the SDKs, a stream that drops before its finish reason is sent once more as a whole:
 * the partial answer is never used, and a long run should not fail on one network blip (a laptop
 * changing Wi-Fi gives `net::ERR_NETWORK_CHANGED` mid-answer). The engine drops the text it got.
 * The resent request makes no retries of its own, so a turn sends at most 4 requests (7 when the
 * model also thinks too long, see ThoughtTooLong).
 */
const MAX_STREAM_RESTARTS = 1;
/**
 * A stream with no bytes for this long counts as dropped, but only on OpenRouter, which sends comment
 * lines while a model thinks. Other providers may be silent for minutes while a model thinks or a
 * tool call is buffered, and dropping that would pay for the answer twice and lose it.
 */
const STALL_MS = 60_000;
/** After the finish reason only the token counts can follow, so a provider that keeps the connection open is not waited for. */
const TAIL_MS = 5_000;
/** OpenRouter can hold the response back until the model's host answers; longer than this and the request is lost. */
const HEAD_MS = 120_000;

class StreamDropped extends Error {}

/**
 * The model spent its time (`thinkMs`) or its output limit on hidden reasoning and answered
 * nothing. The request then goes out once more with reasoning off and `notes`, what it had thought.
 */
class ThoughtTooLong extends Error {
  readonly notes: string;
  constructor(message: string, notes: string) {
    super(message);
    this.notes = notes;
  }
}

/**
 * The one model that `effort` and the clock of `thinkMs` steer: its free endpoint writes 40-70
 * tokens a second, and it can think for 6,000-12,000 of them before one step.
 */
const NEMOTRON = /nemotron-3[.-]5-super/i;
/**
 * That model's shorter thinking mode. Its chat template turns the mode on by appending this text to
 * the last user message and does nothing else, so the text works on every host, and there is no
 * request field that a strict provider could refuse.
 */
const EFFICIENT = "\n\n{reasoning effort: efficient}";

function withEfficientMode(messages: ChatMessage[]): ChatMessage[] {
  const last = messages.findLastIndex((m) => m.role === "user");
  return messages.map((m, i) => (i === last ? { ...m, content: `${m.content}${EFFICIENT}` } : m));
}

function withNotes(messages: ChatMessage[], notes: string, hasTools: boolean): ChatMessage[] {
  const text = `Your notes so far, cut off before you answered:\n${notes}\n\nStop thinking and give your complete answer now, in the form you were asked for${hasTools ? ", or call the tool you need" : ""}. Use these notes, and the messages above for what they do not cover. The notes shorten and reword: copy every quotation, name and number from the messages above, word for word.`;
  const last = messages.at(-1);
  // Some chat templates refuse two user turns in a row.
  if (last?.role === "user") return [...messages.slice(0, -1), { role: "user", content: `${last.content}\n\n${text}` }];
  return [...messages, { role: "user", content: text }];
}

function shouldRetry(res: Response, body: string): boolean {
  // OpenRouter's daily quota of free requests comes back at 00:00 UTC, and refused attempts are reported to count toward it.
  if (res.status === 429 && body.includes("free-models-per-day")) return false;
  const hint = res.headers.get("x-should-retry");
  if (hint === "true") return true;
  if (hint === "false") return false;
  return res.status === 408 || res.status === 409 || res.status === 429 || res.status >= 500;
}

/** Milliseconds to wait before retry number `retry` (0-based), or null when the server asks for too long. */
function retryWait(res: Response | null, retry: number): number | null {
  let ms = Number.parseFloat(res?.headers.get("retry-after-ms") ?? "");
  const after = res?.headers.get("retry-after");
  if (!(ms > 0) && after) {
    const seconds = Number.parseFloat(after);
    ms = Number.isNaN(seconds) ? Date.parse(after) - Date.now() : seconds * 1000;
  }
  if (ms > 0 && Number.isFinite(ms)) return ms <= MAX_RETRY_WAIT_MS ? ms : null;
  return Math.min(500 * 2 ** retry, 8000) * (1 - Math.random() * 0.25);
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
    let restart = 0;
    let notes: string | undefined;
    for (;;) {
      try {
        yield* this.attempt(request, signal, restart === 0 ? MAX_RETRIES : 0, notes);
        return;
      } catch (err) {
        if (err instanceof ThoughtTooLong) {
          notes = err.notes;
          yield { type: "retry", attempt: 1, of: 1, delayMs: 0, reason: `${err.message} Asking it once more, with hidden reasoning off, to answer from its notes.` };
          continue;
        }
        if (!(err instanceof StreamDropped)) throw err;
        if (restart === MAX_STREAM_RESTARTS) throw new RuntimeError("model_error", `${err.message} Try again.`, this.origin);
        const delayMs = Math.round(retryWait(null, 0)!);
        yield { type: "retry", attempt: restart + 1, of: MAX_STREAM_RESTARTS, delayMs, reason: `${err.message} Sending the request again.` };
        await sleep(delayMs, signal);
        restart++;
      }
    }
  }

  /** One request and its retries. `notes`: the resend after ThoughtTooLong. */
  private async *attempt(request: ModelRequest, signal: AbortSignal, maxRetries: number, notes: string | undefined): AsyncGenerator<ModelChunk> {
    if (this.keyRequired && !this.apiKey) {
      throw new RuntimeError("missing_key", `No API key is set for ${new URL(this.profile.baseUrl).host}. Add one in AI model settings.`);
    }
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" };
    if (this.apiKey) headers["Authorization"] = `Bearer ${this.apiKey}`;
    // Anthropic's OpenAI-compatible endpoint refuses browser CORS requests without this opt-in.
    if (this.origin === "https://api.anthropic.com") headers["anthropic-dangerous-direct-browser-access"] = "true";
    const nemotron = NEMOTRON.test(request.model);
    // The shared free model is OpenRouter behind the site's Worker.
    const openRouter = this.origin === "https://openrouter.ai" || this.profile.provider === "publisher";
    const steered = request.effort !== undefined || request.thinkMs !== undefined;
    const thinkingOff = notes !== undefined || (request.effort === "off" && nemotron && openRouter);
    // Only OpenRouter has one switch that turns reasoning off for whichever model it serves. Models
    // other than Nemotron get no clock, only the resend when the output limit went to thinking alone.
    const canResend = request.thinkMs !== undefined && openRouter && !thinkingOff;

    // providerContent belongs to other routers; strict providers reject unknown fields.
    let messages = request.messages.map((m) => {
      if (m.role !== "assistant" || m.providerContent === undefined) return m;
      const { providerContent: _omit, ...rest } = m;
      return rest;
    });
    if (notes !== undefined) messages = withNotes(messages, notes, !!request.tools?.length);
    else if (request.effort === "medium" && nemotron) messages = withEfficientMode(messages);
    const body: Record<string, unknown> = { model: request.model, messages, stream: true };
    if (request.tools && request.tools.length > 0) {
      body["tools"] = request.tools;
      body["tool_choice"] = "auto";
    }
    if (request.temperature !== undefined) body["temperature"] = request.temperature;
    // The limit of a steered turn is sized for that one model; OpenAI's reasoning models even refuse the field.
    if (request.maxTokens !== undefined && (!steered || (nemotron && openRouter))) body["max_tokens"] = request.maxTokens;
    if (thinkingOff) body["reasoning"] = { enabled: false };

    const url = `${this.profile.baseUrl.replace(/\/$/, "")}/chat/completions`;
    const host = new URL(url).host;
    // Ends this request alone, so that the provider stops writing an answer nobody will read.
    const giveUp = new AbortController();
    const requestSignal = AbortSignal.any([signal, giveUp.signal]);
    let res: Response;
    /** The body of an error, or of an answer that is no stream. */
    let whole: string | undefined;
    // Retries happen before any of the answer is read, so nothing is yielded twice.
    for (let retry = 0; ; retry++) {
      let wait: number | null;
      let reason: string;
      let answered = false;
      const giveUpAfter = (ms: number) => (openRouter ? setTimeout(() => giveUp.abort(), ms) : undefined);
      let headClock = giveUpAfter(HEAD_MS);
      try {
        res = await this.doFetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: requestSignal, credentials: "omit", referrerPolicy: "no-referrer" });
        answered = true;
        clearTimeout(headClock);
        const isStream = res.ok && res.body !== null && (res.headers.get("content-type") ?? "").includes("text/event-stream");
        if (isStream) whole = undefined;
        else {
          // A body has a time of its own: one that ends in it is read as it stands, however late the headers came.
          headClock = giveUpAfter(res.ok ? HEAD_MS : STALL_MS);
          whole = await res.text().catch((err: unknown) => {
            if (signal.aborted || res.ok) throw err;
            return "";
          });
        }
      } catch (err) {
        clearTimeout(headClock);
        if (signal.aborted) throw signal.reason ?? err;
        if (giveUp.signal.aborted) throw new StreamDropped(`The AI provider at ${host} did not answer within ${HEAD_MS / 1000} s.`);
        // Headers that came mean the connection worked and the key was not refused out of sight.
        reason = answered ? `The connection to the AI provider at ${host} dropped while it was answering.` : this.profile.provider === "publisher" ? SHARED_UNREACHABLE : unreachable(host);
        if (retry >= maxRetries) throw new RuntimeError("model_error", reason, this.origin);
        wait = retryWait(null, retry)!;
        yield { type: "retry", attempt: retry + 1, of: MAX_RETRIES, delayMs: Math.round(wait), reason };
        await sleep(wait, signal);
        continue;
      } finally {
        clearTimeout(headClock);
      }
      if (res.ok) break;
      const text = whole ?? "";
      // The shared free model's own words say what the visitor can do; "the provider at <our Worker>" would not.
      reason = this.profile.provider === "publisher" ? sharedModelWords(text) : providerMessage(res.status, host, text);
      // An error whose body never ended can hold the reason not to try again, such as the daily quota.
      wait = retry < maxRetries && !giveUp.signal.aborted && shouldRetry(res, text) ? retryWait(res, retry) : null;
      // A model the site pays for has no key of the visitor's to check.
      if (wait === null) throw new RuntimeError(this.profile.mode === "byok" && refusedKey(res.status, text) ? "missing_key" : "model_error", reason, this.origin);
      yield { type: "retry", attempt: retry + 1, of: MAX_RETRIES, delayMs: Math.round(wait), reason };
      await sleep(wait, signal);
    }

    const assembler = new ToolCallAssembler();
    // Every provider surveyed sends a finish reason when it completes a turn, and `[DONE]` alone
    // proves nothing (Ollama, vLLM and Otari send it after an error too). A stream that ends
    // without a reason was cut off, so its text and tool calls are never used.
    let finishReason: string | undefined;
    const unfinished = (detail: string) =>
      new RuntimeError("model_error", `The answer from the AI provider at ${host} ended before the model finished (${detail}), so it was not used. Try again.`, this.origin);
    let usage: { inputTokens?: number; outputTokens?: number } | undefined;

    if (whole !== undefined || !res.body) {
      let json: { choices?: Array<{ message?: { content?: string | null; tool_calls?: ToolCallDelta[] }; finish_reason?: unknown }>; error?: unknown };
      try {
        json = JSON.parse(whole ?? "");
      } catch {
        throw unfinished("it is not in the form of a model's answer");
      }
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

    const events = sseData(res.body, requestSignal, openRouter ? STALL_MS : undefined);
    const dropped = () => new StreamDropped(`The connection to the AI provider at ${host} dropped while the model was answering, so the answer was not used.`);
    let ended = false;
    let answering = false;
    let thought = "";
    let outOfTime = false;
    let thinkClock: ReturnType<typeof setTimeout> | undefined;
    let tailClock: ReturnType<typeof setTimeout> | undefined;
    try {
      for (;;) {
        let next: IteratorResult<string>;
        try {
          next = await events.next();
        } catch (err) {
          if (signal.aborted) throw signal.reason ?? err;
          // The turn was over once its finish reason arrived, a cut-off or a refusal too: tool arguments come before it.
          if (finishReason) break;
          if (outOfTime) throw new ThoughtTooLong(`The model was still thinking after ${Math.round(request.thinkMs! / 1000)} s.`, thought);
          if (err instanceof StreamSilent) throw new StreamDropped(`The AI provider at ${host} sent nothing for ${STALL_MS / 1000} s, so the answer was not used.`);
          throw dropped();
        }
        // Closed in order, but by a proxy in the middle of the answer, say. After `[DONE]` the provider had no more to say.
        if (next.done && !finishReason) throw dropped();
        if (next.done || next.value === "[DONE]") {
          ended = true;
          break;
        }
        const data = next.value;
        let chunk: {
          choices?: Array<{ delta?: { content?: string | null; reasoning?: string | null; tool_calls?: ToolCallDelta[] }; finish_reason?: unknown }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
          error?: unknown;
        };
        try {
          chunk = JSON.parse(data);
        } catch {
          // A piece of the answer is lost, and nothing would show which.
          if (finishReason) continue;
          throw dropped();
        }
        if (chunk.error) throw new RuntimeError("model_error", `The AI provider at ${host} reported: ${errorText(chunk.error)}`, this.origin);
        const choice = chunk.choices?.[0];
        const delta = choice?.delta;
        if (canResend && !answering) {
          if (/\S/.test(delta?.content ?? "") || delta?.tool_calls?.length) {
            answering = true;
            clearTimeout(thinkClock);
          } else if (delta?.reasoning) {
            thought += delta.reasoning;
            // Counted from the first thought, not from the request: a wait in the provider's queue is not thinking.
            if (nemotron) {
              thinkClock ??= setTimeout(() => {
                outOfTime = true;
                giveUp.abort();
              }, request.thinkMs);
            }
          }
        }
        if (delta?.content) yield { type: "text", delta: delta.content };
        for (const tc of delta?.tool_calls ?? []) assembler.add(tc);
        const reason = finishReasonOf(choice?.finish_reason);
        // A failure reason sticks: a later `stop` must not turn a cut-off turn into a finished one.
        if (reason && (finishReason === undefined || finished(finishReason))) finishReason = reason;
        if (finishReason) tailClock ??= setTimeout(() => giveUp.abort(), TAIL_MS);
        if (chunk.usage) {
          usage = {};
          if (chunk.usage.prompt_tokens !== undefined) usage.inputTokens = chunk.usage.prompt_tokens;
          if (chunk.usage.completion_tokens !== undefined) usage.outputTokens = chunk.usage.completion_tokens;
        }
      }
    } finally {
      clearTimeout(thinkClock);
      clearTimeout(tailClock);
      if (!ended) giveUp.abort();
      // As `for await` would: release the body reader when the loop stops early.
      await events.return(undefined);
    }
    if (!finishReason) throw unfinished("the stream stopped without a finish reason");
    if (finishReason === "length" && thought && !answering) throw new ThoughtTooLong("The model spent its whole output limit on thinking.", thought);
    for (const call of assembler.finish()) yield { type: "tool_call", call };
    yield usage ? { type: "done", finishReason, usage } : { type: "done", finishReason };
  }
}
