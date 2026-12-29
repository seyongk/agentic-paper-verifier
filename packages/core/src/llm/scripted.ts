import type { ChatToolCall, JsonObject, LlmRouter, ModelChunk, ModelRequest, RouterProfile } from "../types.ts";
import { sleep } from "../util.ts";

/** One scripted model reply: text, tool calls, or both. */
export interface ScriptedTurn {
  text?: string;
  toolCalls?: Array<{ id?: string; name: string; arguments: JsonObject }>;
  /** Pause before this reply, in place of the router's own. */
  thinkMs?: number;
  /** How long this reply takes to write, in place of the router's pace. */
  writeMs?: number;
}

/** Decides the reply from the request the runtime sent (system prompt, history, tools). */
export type ScriptPolicy = (request: ModelRequest) => ScriptedTurn | Promise<ScriptedTurn>;

export interface ScriptedRouterOptions {
  model?: string;
  /** Pause before the first token, to read like a model. */
  thinkMs?: number;
  /** Delay between streamed text chunks. */
  chunkDelayMs?: number;
}

let callCounter = 0;

/**
 * An in-page router that replays scripted replies. It sends nothing over the network, so it
 * is never a site's published default router (the conformance check treats an in-browser
 * model as no model); it powers the zero-key demo, where the runtime, site actions, consent
 * and peer loading still run for real.
 */
export class ScriptedRouter implements LlmRouter {
  readonly profile: Omit<RouterProfile, "apiKey">;
  readonly origin = null;
  private readonly policy: ScriptPolicy;
  private readonly thinkMs: number;
  private readonly chunkDelayMs: number;

  constructor(policy: ScriptPolicy, options: ScriptedRouterOptions = {}) {
    this.policy = policy;
    this.profile = { mode: "demo", provider: "demo", baseUrl: "", model: options.model ?? "scripted-demo" };
    this.thinkMs = options.thinkMs ?? 450;
    this.chunkDelayMs = options.chunkDelayMs ?? 18;
  }

  async *complete(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelChunk> {
    const turn = await this.policy(request);
    await sleep(turn.thinkMs ?? this.thinkMs, signal);
    const parts = turn.text?.match(/[\s\S]{1,14}/g) ?? [];
    if (!parts.length && turn.writeMs) await sleep(turn.writeMs, signal);
    // Against the clock, not a sum of pauses: a browser's timers are never early and often late.
    const start = Date.now();
    for (const [i, part] of parts.entries()) {
      yield { type: "text", delta: part };
      const pause = turn.writeMs === undefined ? this.chunkDelayMs : start + (turn.writeMs * (i + 1)) / parts.length - Date.now();
      if (pause > 0) await sleep(pause, signal);
    }
    for (const tc of turn.toolCalls ?? []) {
      const call: ChatToolCall = {
        id: tc.id ?? `call_demo_${++callCounter}`,
        type: "function",
        function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
      };
      yield { type: "tool_call", call };
    }
    yield { type: "done", finishReason: turn.toolCalls?.length ? "tool_calls" : "stop" };
  }
}
