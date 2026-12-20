// Checks AnthropicRouter against a fake Messages API: request shape, streaming, tool calls,
// thinking-block replay, refusal and key errors. No real key or network is used.
import assert from "node:assert/strict";
import { AnthropicRouter, toAnthropicMessages, RuntimeError, type ChatMessage, type ModelChunk } from "../../../packages/core/src/index.ts";

const KEY = "sk-ant-test-key";
const sse = (events: object[]) =>
  events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join("");

function stream(content: object[], stop: string): string {
  const events: object[] = [
    { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 42, output_tokens: 1 } } },
  ];
  content.forEach((block, index) => {
    const b = block as Record<string, unknown>;
    if (b["type"] === "thinking") {
      events.push({ type: "content_block_start", index, content_block: { type: "thinking", thinking: "", signature: "" } });
      events.push({ type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: b["thinking"] } });
      events.push({ type: "content_block_delta", index, delta: { type: "signature_delta", signature: b["signature"] } });
    } else if (b["type"] === "fallback") {
      events.push({ type: "content_block_start", index, content_block: b });
    } else if (b["type"] === "text") {
      events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
      for (const part of String(b["text"]).match(/.{1,5}/g) ?? []) events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: part } });
    } else {
      events.push({ type: "content_block_start", index, content_block: { type: "tool_use", id: b["id"], name: b["name"], input: {} } });
      events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b["input"]) } });
    }
    events.push({ type: "content_block_stop", index });
  });
  events.push({ type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 17 } });
  events.push({ type: "message_stop" });
  return sse(events);
}

const requests: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
let next: () => Response = () => new Response("no response queued", { status: 500 });
const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  requests.push({ url: String(input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
  return next();
}) as typeof fetch;
const ok = (text: string) => () => new Response(text, { headers: { "content-type": "text/event-stream" } });

async function collect(gen: AsyncIterable<ModelChunk>): Promise<ModelChunk[]> {
  const out: ModelChunk[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

const router = new AnthropicRouter(
  { mode: "byok", provider: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-opus-5-5", apiKey: KEY },
  { fetch: fakeFetch },
);
const tools = [{ type: "function" as const, function: { name: "recompute_p", description: "Recompute a p-value.", parameters: { type: "object", properties: { t: { type: "number" } }, required: ["t"] } } }];

// 1. Conversion: tool results for one turn are merged; system becomes the system param.
{
  const history: ChatMessage[] = [
    { role: "system", content: "Be exact." },
    { role: "user", content: "Check C1." },
    { role: "assistant", content: null, tool_calls: [
      { id: "call_a", type: "function", function: { name: "recompute_p", arguments: '{"t":2.1}' } },
      { id: "call_b", type: "function", function: { name: "recompute_p", arguments: "not json" } },
    ] },
    { role: "tool", tool_call_id: "call_a", content: "p=0.04" },
    { role: "tool", tool_call_id: "call_b", content: "p=0.5" },
  ];
  const { system, messages } = toAnthropicMessages(history);
  assert.equal(system, "Be exact.");
  assert.equal(messages.length, 3);
  assert.deepEqual(messages[1], { role: "assistant", content: [
    { type: "tool_use", id: "call_a", name: "recompute_p", input: { t: 2.1 } },
    { type: "tool_use", id: "call_b", name: "recompute_p", input: {} },
  ] });
  assert.deepEqual(messages[2], { role: "user", content: [
    { type: "tool_result", tool_use_id: "call_a", content: "p=0.04" },
    { type: "tool_result", tool_use_id: "call_b", content: "p=0.5" },
  ] });
  console.log("PASS conversion");
}

// 2. Streaming turn with thinking, text and a tool call.
const thinking = { type: "thinking", thinking: "Recompute first.", signature: "sig-abc" };
next = ok(stream([thinking, { type: "text", text: "Checking the t-test." }, { type: "tool_use", id: "toolu_1", name: "recompute_p", input: { t: 2.1 } }], "tool_use"));
const messages: ChatMessage[] = [{ role: "system", content: "Be exact." }, { role: "user", content: "Check C1." }];
const chunks = await collect(router.complete({ model: "claude-opus-5-5", messages, tools }, new AbortController().signal));
{
  const req = requests.at(-1)!;
  assert.equal(req.url, "https://api.anthropic.com/v1/messages");
  assert.equal(req.headers.get("authorization"), `Bearer ${KEY}`);
  assert.equal(req.headers.get("x-api-key"), null);
  assert.match(req.headers.get("anthropic-beta") ?? "", /server-side-fallback-2026-07-01/);
  assert.equal(req.headers.get("anthropic-dangerous-direct-browser-access"), "true");
  assert.equal(req.body["fallbacks"], "default");
  assert.equal(req.body["system"], "Be exact.");
  assert.equal(req.body["stream"], true);
  assert.equal(req.body["temperature"], undefined);
  assert.equal(req.body["thinking"], undefined);
  assert.deepEqual(req.body["tools"], [{ name: "recompute_p", description: "Recompute a p-value.", input_schema: tools[0]!.function.parameters }]);
  const text = chunks.filter((c) => c.type === "text").map((c) => (c as { delta: string }).delta).join("");
  assert.equal(text, "Checking the t-test.");
  const calls = chunks.filter((c) => c.type === "tool_call");
  assert.deepEqual(calls, [{ type: "tool_call", call: { id: "toolu_1", type: "function", function: { name: "recompute_p", arguments: '{"t":2.1}' } } }]);
  const done = chunks.at(-1) as Extract<ModelChunk, { type: "done" }>;
  assert.equal(done.finishReason, "tool_calls");
  assert.deepEqual(done.usage, { inputTokens: 42, outputTokens: 17 });
  const blocks = (done.providerContent as { anthropic: Array<Record<string, unknown>> }).anthropic;
  assert.deepEqual(blocks[0], thinking);
  assert.ok(!JSON.stringify(blocks).includes("parsed_output"));
  console.log("PASS streaming turn");

  // 3. Replay: the engine appends the assistant turn with providerContent; it goes back unchanged.
  messages.push({ role: "assistant", content: "Checking the t-test.", tool_calls: [(calls[0] as { call: never }).call], providerContent: done.providerContent! });
  messages.push({ role: "tool", tool_call_id: "toolu_1", content: "p=0.04" });
  next = ok(stream([{ type: "text", text: "C1 is supported." }], "end_turn"));
  const second = await collect(router.complete({ model: "claude-opus-5-5", messages, tools }, new AbortController().signal));
  const sent = requests.at(-1)!.body["messages"] as Array<{ role: string; content: unknown }>;
  assert.deepEqual(sent[1], { role: "assistant", content: blocks });
  assert.deepEqual(sent[2], { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "p=0.04" }] });
  assert.equal((second.at(-1) as { finishReason: string }).finishReason, "stop");
  console.log("PASS thinking replay");
}

// 4. Refusal: no tool calls are run even if one started.
next = ok(stream([{ type: "tool_use", id: "toolu_2", name: "recompute_p", input: { t: 1 } }], "refusal"));
{
  const out = await collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }], tools }, new AbortController().signal));
  assert.equal(out.filter((c) => c.type === "tool_call").length, 0);
  assert.equal((out.at(-1) as { finishReason: string }).finishReason, "refusal");
  console.log("PASS refusal");
}

// 5. Truncated tool call at max_tokens fails instead of running.
next = ok(stream([{ type: "tool_use", id: "toolu_3", name: "recompute_p", input: { t: 1 } }], "max_tokens"));
await assert.rejects(collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }] }, new AbortController().signal)), (e: unknown) => e instanceof RuntimeError && e.code === "model_error");
console.log("PASS max_tokens tool call");

// 6. A rejected key maps to missing_key; no retries for 401.
const before = requests.length;
next = () => new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), { status: 401, headers: { "content-type": "application/json" } });
await assert.rejects(collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }] }, new AbortController().signal)), (e: unknown) => e instanceof RuntimeError && e.code === "missing_key" && /invalid x-api-key/.test(e.message));
assert.equal(requests.length - before, 1);
console.log("PASS rejected key");

// 7. No key: fails before any request.
const keyless = new AnthropicRouter({ mode: "byok", provider: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-opus-5-5" }, { fetch: fakeFetch });
const n = requests.length;
await assert.rejects(collect(keyless.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }] }, new AbortController().signal)), (e: unknown) => e instanceof RuntimeError && e.code === "missing_key");
assert.equal(requests.length, n);
console.log("PASS no key");

// 8. Abort mid-request surfaces the abort reason.
{
  const ac = new AbortController();
  next = () => { ac.abort(new DOMException("stopped", "AbortError")); return new Response(stream([{ type: "text", text: "late" }], "end_turn"), { headers: { "content-type": "text/event-stream" } }); };
  await assert.rejects(collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }] }, ac.signal)), (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  console.log("PASS abort");
}
// 9. Mid-output fallback: the declined model's thinking and tool call before the last
// fallback block neither run nor go back; text and the fallback block stay in place.
{
  const fb = { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-4-8" }, trigger: { type: "refusal", category: "bio" } };
  next = ok(stream([
    { type: "text", text: "Partial." },
    { type: "thinking", thinking: "declined", signature: "sig-declined" },
    { type: "text", text: "" },
    { type: "tool_use", id: "toolu_declined", name: "recompute_p", input: { t: 9 } },
    fb,
    { type: "thinking", thinking: "fallback", signature: "sig-ok" },
    { type: "tool_use", id: "toolu_ok", name: "recompute_p", input: { t: 2 } },
  ], "tool_use"));
  const out = await collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }], tools }, new AbortController().signal));
  const ids = out.filter((c) => c.type === "tool_call").map((c) => (c as { call: { id: string } }).call.id);
  assert.deepEqual(ids, ["toolu_ok"]);
  const kept = ((out.at(-1) as { providerContent: { anthropic: Array<Record<string, unknown>> } }).providerContent.anthropic).map((b) => b["type"] === "thinking" ? `thinking:${b["signature"]}` : b["type"] === "tool_use" ? `tool_use:${b["id"]}` : String(b["type"]));
  assert.deepEqual(kept, ["text", "fallback", "thinking:sig-ok", "tool_use:toolu_ok"]);
  console.log("PASS mid-output fallback");
}

// 11. A stream that breaks mid-answer is sent once more, with no SDK retries; a second drop fails.
{
  const dropping = () => {
    const enc = new TextEncoder();
    const full = stream([{ type: "text", text: "partial answer" }], "end_turn");
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(full.slice(0, full.indexOf("content_block_stop"))));
        setTimeout(() => c.error(new TypeError("network error")), 20);
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
  const queue = [dropping, ok(stream([{ type: "text", text: "whole" }], "end_turn"))];
  next = () => queue.shift()!();
  const before = requests.length;
  const chunks = await collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }] }, new AbortController().signal));
  const types = chunks.map((c) => c.type);
  assert.equal(requests.length - before, 2);
  assert.ok(types.indexOf("retry") > 0 && types.indexOf("retry") < types.lastIndexOf("text"), types.join(","));
  assert.equal(chunks.slice(types.indexOf("retry")).map((c) => (c.type === "text" ? c.delta : "")).join(""), "whole");
  assert.equal(chunks.at(-1)?.type === "done" && chunks.at(-1)?.finishReason, "stop");
  console.log("PASS mid-stream drop is sent once more");
  let n = 0;
  next = () => (n++ === 0 ? dropping() : new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "busy" } }), { status: 529, headers: { "content-type": "application/json" } }));
  const before2 = requests.length;
  await assert.rejects(collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }] }, new AbortController().signal)), (e: unknown) => e instanceof RuntimeError && /529/.test(e.message));
  assert.equal(requests.length - before2, 2, "the resent request makes no SDK retries");
  console.log("PASS resent request makes no SDK retries");
  next = () => dropping();
  await assert.rejects(collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }] }, new AbortController().signal)), (e: unknown) => e instanceof RuntimeError && /dropped while the model was answering/.test(e.message));
  console.log("PASS second drop fails");
  const full = stream([{ type: "text", text: "partial answer" }], "end_turn");
  const withError = full.slice(0, full.indexOf("event: content_block_stop")) + sse([{ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }]);
  next = ok(withError);
  const before3 = requests.length;
  await assert.rejects(collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }] }, new AbortController().signal)), (e: unknown) => e instanceof RuntimeError && !/dropped/.test(e.message));
  assert.equal(requests.length - before3, 1, "an error event the API sent is not resent");
  console.log("PASS error event mid-stream is not resent");
  const done = stream([{ type: "text", text: "finished" }, { type: "tool_use", id: "tu_1", name: "recompute_p", input: { t: 2.1 } }], "tool_use");
  next = () => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(done.slice(0, done.indexOf("event: message_stop"))));
        setTimeout(() => c.error(new TypeError("network error")), 20);
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream" } });
  };
  const before4 = requests.length;
  const late = await collect(router.complete({ model: "claude-opus-5-5", messages: [{ role: "user", content: "x" }], tools }, new AbortController().signal));
  assert.equal(requests.length - before4, 1, "a turn that dropped after its stop reason is not resent");
  assert.ok(!late.some((c) => c.type === "retry"));
  const lateCalls = late.filter((c) => c.type === "tool_call");
  assert.equal(lateCalls.length, 1);
  assert.deepEqual(lateCalls[0]?.type === "tool_call" && JSON.parse(lateCalls[0].call.function.arguments), { t: 2.1 });
  assert.equal(late.at(-1)?.type === "done" && late.at(-1)?.finishReason, "tool_calls");
  console.log("PASS drop after the stop reason keeps the finished turn");
}
// 10. An empty user turn is replaced by a visible placeholder.
assert.deepEqual(toAnthropicMessages([{ role: "user", content: "  " }]).messages, [{ role: "user", content: "(empty request)" }]);
console.log("PASS empty user turn");
console.log("ALL PASS");
