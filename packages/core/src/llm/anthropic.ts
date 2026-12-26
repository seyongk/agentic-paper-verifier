import type Anthropic from "@anthropic-ai/sdk";
import { RuntimeError } from "../errors.ts";
import type { ChatMessage, ChatToolCall, JsonValue, LlmRouter, ModelChunk, ModelRequest, RouterProfile } from "../types.ts";
import { closed, isPlainObject, sleep } from "../util.ts";

/** As in OpenAICompatibleRouter: a stream that drops mid-answer is sent once more, without SDK retries. */
const MAX_STREAM_RESTARTS = 1;
class StreamDropped extends Error {}

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ContentBlockParam = Anthropic.Beta.BetaContentBlockParam;
type ToolResultBlockParam = Anthropic.Beta.BetaToolResultBlockParam;

// Thinking counts against max_tokens, so leave ample room; 32000 stays within the output
// limit of older Claude models a visitor may type.
const DEFAULT_MAX_TOKENS = 32000;
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

// Loaded on first use so pages that never call Anthropic (Zero-Key Demo, other providers)
// do not download the SDK.
let sdk: Promise<typeof Anthropic> | undefined;
function loadSdk(): Promise<typeof Anthropic> {
  sdk ??= import("@anthropic-ai/sdk").then(
    (m) => m.default,
    (err: unknown) => {
      sdk = undefined; // a failed chunk load (e.g. after a redeploy) may succeed on the next run
      throw err;
    },
  );
  return sdk;
}

/** Assistant turns this router produced carry their native content blocks under this key. */
function nativeBlocks(providerContent: JsonValue | undefined): ContentBlockParam[] | null {
  if (!isPlainObject(providerContent)) return null;
  const blocks = providerContent["anthropic"];
  return Array.isArray(blocks) ? (blocks as unknown as ContentBlockParam[]) : null;
}

function parseInput(args: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(args);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Chat-completions history to Messages API `system` + `messages`. */
export function toAnthropicMessages(messages: ChatMessage[]): { system: string; messages: MessageParam[] } {
  const system: string[] = [];
  const out: MessageParam[] = [];
  let pendingResults: ToolResultBlockParam[] = [];
  const flushResults = () => {
    if (pendingResults.length) out.push({ role: "user", content: pendingResults });
    pendingResults = [];
  };
  for (const m of messages) {
    if (m.role === "tool") {
      // All results for one assistant turn go back in a single user message.
      pendingResults.push({ type: "tool_result", tool_use_id: m.tool_call_id, content: m.content });
      continue;
    }
    flushResults();
    if (m.role === "system") system.push(m.content);
    // An agent call with an empty request would otherwise send an empty user turn.
    else if (m.role === "user") out.push({ role: "user", content: m.content.trim() ? m.content : "(empty request)" });
    else {
      // Thinking blocks must come back unchanged, so a turn this router produced is replayed as-is.
      const native = nativeBlocks(m.providerContent);
      if (native) {
        out.push({ role: "assistant", content: native });
        continue;
      }
      const content: ContentBlockParam[] = [];
      if (m.content) content.push({ type: "text", text: m.content });
      for (const call of m.tool_calls ?? []) {
        content.push({ type: "tool_use", id: call.id, name: call.function.name, input: parseInput(call.function.arguments) });
      }
      if (content.length) out.push({ role: "assistant", content });
    }
  }
  flushResults();
  return { system: system.join("\n\n"), messages: out };
}

/** The provider's own error sentence, without the SDK's status and request-id decorations. */
function providerDetail(err: { error?: unknown; message: string }): string {
  const inner = isPlainObject(err.error) ? err.error["error"] : undefined;
  return closed(isPlainObject(inner) && typeof inner["message"] === "string" ? inner["message"] : err.message);
}

/**
 * After a mid-output fallback the turn's content keeps the declined model's partial output
 * before the last `fallback` block. Its thinking and tool calls must not run and must be left
 * out when the turn is sent back; text and the `fallback` blocks stay where they are. This
 * router sends no server tools, so there are no paired server-tool blocks to keep.
 */
export function withoutDeclinedPartial(content: Anthropic.Beta.BetaContentBlock[]): Anthropic.Beta.BetaContentBlock[] {
  const cut = content.findLastIndex((b) => b.type === "fallback");
  if (cut < 0) return content;
  return content.filter((b, i) => i >= cut || (b.type === "text" && b.text !== "") || b.type === "fallback");
}

// Both limits cut the turn off mid-output, so both map to `length`, which the engine refuses to use.
const FINISH: Record<string, string> = {
  end_turn: "stop",
  stop_sequence: "stop",
  tool_use: "tool_calls",
  max_tokens: "length",
  model_context_window_exceeded: "length",
  refusal: "refusal",
};

export interface AnthropicRouterOptions {
  fetch?: typeof fetch;
}

/**
 * Native Claude Messages API router (`@anthropic-ai/sdk`, streaming, tool use). Assistant
 * turns keep their content blocks in `providerContent` so thinking blocks are replayed
 * unchanged. Requests opt into server-side refusal fallbacks (`fallbacks: "default"`); on a
 * model without them the request runs on the requested model alone. The BYOK key goes only
 * to the profile's origin, in the `Authorization` header (the SDK sends keys as bearer tokens).
 */
export class AnthropicRouter implements LlmRouter {
  readonly profile: Omit<RouterProfile, "apiKey">;
  readonly origin: string;
  private readonly apiKey: string | undefined;
  private readonly doFetch: typeof fetch;
  private client: Anthropic | undefined;

  constructor(profile: RouterProfile, options: AnthropicRouterOptions = {}) {
    const { apiKey, ...rest } = profile;
    this.profile = rest;
    this.apiKey = apiKey;
    this.origin = new URL(profile.baseUrl).origin;
    this.doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private async getClient(): Promise<Anthropic> {
    if (this.client) return this.client;
    const Sdk = await loadSdk();
    this.client = new Sdk({
      apiKey: this.apiKey ?? null,
      baseURL: this.origin,
      // The visitor's own key, typed into this page; it is sent nowhere but the provider.
      dangerouslyAllowBrowser: true,
      fetch: this.doFetch,
      fetchOptions: { credentials: "omit", referrerPolicy: "no-referrer" },
      openTelemetry: false,
      maxRetries: 2,
    });
    return this.client;
  }

  async *complete(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelChunk> {
    for (let restart = 0; ; restart++) {
      try {
        yield* this.attempt(request, signal, restart > 0);
        return;
      } catch (err) {
        if (!(err instanceof StreamDropped)) throw err;
        if (restart === MAX_STREAM_RESTARTS) throw new RuntimeError("model_error", `${err.message} Try again.`, this.origin);
        const delayMs = 500;
        yield { type: "retry", attempt: restart + 1, of: MAX_STREAM_RESTARTS, delayMs, reason: `${err.message} Sending the request again.` };
        await sleep(delayMs, signal);
      }
    }
  }

  private async *attempt(request: ModelRequest, signal: AbortSignal, resend: boolean): AsyncGenerator<ModelChunk> {
    if (!this.apiKey) {
      throw new RuntimeError("missing_key", `No API key is set for ${new URL(this.origin).host}. Add one in AI model settings.`);
    }
    const Sdk = await loadSdk();
    const client = await this.getClient();
    const { system, messages } = toAnthropicMessages(request.messages);
    const params: Anthropic.Beta.Messages.MessageCreateParamsStreaming = {
      model: request.model,
      // The limit of a turn with `effort` or `thinkMs` is sized for the one model those steer; here it would also have to hold the thinking.
      max_tokens: request.effort === undefined && request.thinkMs === undefined ? (request.maxTokens ?? DEFAULT_MAX_TOKENS) : DEFAULT_MAX_TOKENS,
      messages,
      stream: true,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
    };
    if (system) params.system = system;
    // Tool inputs here are short JSON, so eager input streaming would save nothing and would
    // drop the server's own JSON check; the engine validates arguments against the schema.
    if (request.tools?.length) {
      params.tools = request.tools.map((t) => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters as Anthropic.Beta.BetaTool.InputSchema,
      }));
    }

    const host = new URL(this.origin).host;
    let message: Anthropic.Beta.BetaMessage | undefined;
    let received = false;
    let stopped = false;
    try {
      const stream = client.beta.messages.stream(params, resend ? { signal, maxRetries: 0 } : { signal });
      try {
        for await (const event of stream) {
          received = true;
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield { type: "text", delta: event.delta.text };
          // message_delta carries the stop reason and comes after every content block has closed.
          if (event.type === "message_delta" && event.delta.stop_reason) stopped = true;
        }
        message = await stream.finalMessage();
      } catch (err) {
        // A drop after the stop reason loses only message_stop: the turn is complete, so use it.
        if (!(stopped && !signal.aborted && err instanceof Sdk.APIConnectionError && stream.currentMessage?.stop_reason)) throw err;
        message = stream.currentMessage;
      }
    } catch (err) {
      if (signal.aborted) throw signal.reason ?? err;
      // The connection broke after the answer began. The SDK raises APIConnectionError for a body
      // read failure; an error event the API sent is a plain APIError and is not resent.
      if (received && err instanceof Sdk.APIConnectionError) {
        throw new StreamDropped(`The connection to the AI provider at ${host} dropped while the model was answering, so the answer was not used.`);
      }
      if (err instanceof Sdk.AuthenticationError || err instanceof Sdk.PermissionDeniedError) {
        throw new RuntimeError("missing_key", `The AI provider at ${host} did not accept the key (HTTP ${err.status}). ${providerDetail(err)}`, this.origin);
      }
      if (err instanceof Sdk.RateLimitError) {
        throw new RuntimeError("model_error", `The AI provider at ${host} is rate-limiting or out of credit (HTTP 429). ${providerDetail(err)}`, this.origin);
      }
      if (err instanceof Sdk.APIConnectionError) {
        throw new RuntimeError("model_error", `Could not reach the AI provider at ${host}. It may not allow browser calls (CORS) or the network is down.`, this.origin);
      }
      if (err instanceof Sdk.APIError) {
        throw new RuntimeError("model_error", `The AI provider at ${host} returned HTTP ${err.status ?? "error"}. ${providerDetail(err)}`, this.origin);
      }
      throw new RuntimeError("model_error", `The stream from the AI provider at ${host} ended unexpectedly.`, this.origin);
    }

    const stop = message.stop_reason;
    if (!stop) throw new RuntimeError("model_error", `The answer from the AI provider at ${host} ended before the model finished (no stop reason), so it was not used. Try again.`, this.origin);
    const content = withoutDeclinedPartial(message.content);
    const toolUses = content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    // A refusal, the output limit or the context window can cut a tool_use off mid-input; never run that turn's tools.
    if (FINISH[stop] === "length" && toolUses.length) {
      const limit = stop === "max_tokens" ? `the ${params.max_tokens}-token output limit` : "the model's context window";
      throw new RuntimeError("model_error", `The model's tool call was cut off at ${limit}.`, this.origin);
    }
    if (stop !== "refusal") {
      for (const block of toolUses) {
        const call: ChatToolCall = { id: block.id, type: "function", function: { name: block.name, arguments: JSON.stringify(block.input ?? {}) } };
        yield { type: "tool_call", call };
      }
    }
    const usage = { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };
    const providerContent = { anthropic: JSON.parse(JSON.stringify(content)) as JsonValue };
    yield { type: "done", finishReason: FINISH[stop] ?? stop, usage, providerContent };
  }
}
