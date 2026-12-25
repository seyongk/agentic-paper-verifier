// Only a model turn the provider says it finished is used (OpenAI-compatible router + engine).
import assert from "node:assert/strict";
import { AgentRuntime, OpenAICompatibleRouter, resolveLimits, validateNetworkDefinition, type LlmRouter, type LoadedNetwork, type ModelChunk, type ModelRequest } from "../../../packages/core/src/index.ts";

const ORIGIN = "https://site.example";
function net(): LoadedNetwork {
  const r = validateNetworkDefinition(
    { tools: [
      { name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["helper"] },
      { name: "helper", function: { description: "Helper." }, instructions: "HELPER" },
    ] },
    { frontMan: "lead" },
  );
  if (!r.ok || !r.value) throw new Error(JSON.stringify(r.issues));
  return { name: "n", siteBase: `${ORIGIN}/`, origin: ORIGIN, definitionUrl: `${ORIGIN}/n.json`, definition: r.value, frontMan: "lead", agents: new Map(r.value.tools.map((a) => [a.name, a])), links: {} };
}
const run = (r: LlmRouter, events: any[] = []) =>
  new AgentRuntime({ pageOrigin: ORIGIN, router: r, consent: { request: async () => ({ approved: true, scope: "once" }) }, limits: resolveLimits(), peerPolicy: { mode: "closed" }, allowedPeers: [], onEvent: (e) => events.push(e) }).run({ network: net(), input: "go" });

const sse = (chunks: unknown[], done = true) => chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + (done ? "data: [DONE]\n\n" : "");
const text = (t: string, finish: string | null = null) => ({ choices: [{ index: 0, delta: { content: t }, finish_reason: finish }] });
const fin = (finish: string) => ({ choices: [{ index: 0, delta: {}, finish_reason: finish }] });
const toolDelta = (name: string, args: string) => ({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "t1", type: "function", function: { name, arguments: args } }] }, finish_reason: null }] });
const usage = { choices: [], usage: { prompt_tokens: 5, completion_tokens: 3 } };

/** Router whose lead turns come from `leadTurns` in order; the helper always answers "ok". */
function openai(leadTurns: Array<{ body: string; type?: string }>) {
  let i = 0;
  const fetchFake = (async (_url: string, init: RequestInit) => {
    const isHelper = String(JSON.parse(String(init.body)).messages[0].content).startsWith("HELPER");
    const t = isHelper ? { body: sse([text("ok"), fin("stop")]) } : leadTurns[i++]!;
    return new Response(t.body, { headers: { "content-type": t.type ?? "text/event-stream" } });
  }) as unknown as typeof fetch;
  return new OpenAICompatibleRouter({ provider: "x", model: "m", baseUrl: `${ORIGIN}/v1`, mode: "byok", apiKey: "test-key" } as any, { fetch: fetchFake });
}
const toolsRun = (events: any[]) => events.filter((e) => e.type === "tool.called").length;
let n = 0;
async function expectFail(name: string, router: LlmRouter, pattern: RegExp) {
  const events: any[] = [];
  const res = await run(router, events);
  assert.equal(res.status, "failed", `${name}: ${res.answer}`);
  assert.equal(res.error?.code, "model_error");
  assert.match(res.error!.message, pattern);
  assert.equal(toolsRun(events), 0, `${name}: a tool ran`);
  assert.equal(res.answer, "");
  console.log(`PASS ${name}: ${res.error!.message}`);
  n++;
}
async function expectAnswer(name: string, router: LlmRouter, answer: string, tools = 0) {
  const events: any[] = [];
  const res = await run(router, events);
  assert.equal(res.status, "completed", `${name}: ${res.error?.message}`);
  assert.equal(res.answer, answer);
  assert.equal(toolsRun(events), tools);
  console.log(`PASS ${name}`);
  n++;
}

// Cut-off and filtered streams.
await expectFail("content_filter after a partial tool call", openai([{ body: sse([toolDelta("helper", '{"inqu'), fin("content_filter")]) }]), /declined .*content filter/);
await expectFail("stream ends without finish reason or [DONE]", openai([{ body: sse([text("The answer is")], false) }, { body: sse([text("The answer")], false) }]), /dropped while the model was answering/);
await expectFail("[DONE] without a finish reason", openai([{ body: sse([text("The answer is")]) }]), /ended before the model finished/);
await expectFail("tool call streamed, then the connection ends", openai([{ body: sse([toolDelta("helper", '{"inquiry":"x"}')], false) }, { body: sse([], false) }]), /dropped while the model was answering/);
await expectAnswer("a stream closed in the middle is asked for once more", openai([{ body: sse([text("The answer is")], false) }, { body: sse([text("Done."), fin("stop")]) }]), "Done.");
await expectFail("error event then [DONE] (Ollama, vLLM, Otari)", openai([{ body: sse([text("Partial"), { error: { message: "upstream overloaded", type: "server_error" } }]) }]), /reported: upstream overloaded/);
await expectFail("OpenRouter mid-stream error with finish_reason error", openai([{ body: sse([text("Partial"), { error: { code: 502, message: "Provider disconnected" }, choices: [{ index: 0, delta: {}, finish_reason: "error" }] }]) }]), /reported: Provider disconnected/);
await expectFail("finish_reason error without an error object", openai([{ body: sse([text("Partial"), fin("error")]) }]), /provider reason: "error"/);
await expectFail("vLLM abort", openai([{ body: sse([text("Partial"), fin("abort")]) }]), /provider reason: "abort"/);
await expectFail("vLLM repetition", openai([{ body: sse([text("la la la"), fin("repetition")]) }]), /provider reason: "repetition"/);
await expectFail("Gemini MALFORMED_FUNCTION_CALL", openai([{ body: sse([toolDelta("helper", "{"), fin("MALFORMED_FUNCTION_CALL")]) }]), /provider reason: "MALFORMED_FUNCTION_CALL"/);
await expectFail("Mistral model_length", openai([{ body: sse([text("Partial"), fin("model_length")]) }]), /output or context-window limit/);
await expectFail("uppercase MAX_TOKENS", openai([{ body: sse([text("Partial"), fin("MAX_TOKENS")]) }]), /output or context-window limit/);
// Non-streaming replies (a provider that ignores stream: true).
const json = (o: unknown) => ({ body: JSON.stringify(o), type: "application/json" });
await expectFail("JSON reply without finish_reason", openai([json({ choices: [{ message: { content: "Partial" } }] })]), /ended before the model finished/);
await expectFail("JSON reply with no choices", openai([json({ choices: [] })]), /ended before the model finished/);
await expectFail("JSON 200 carrying an error", openai([json({ error: { message: "bad model" } })]), /reported: bad model/);
await expectFail("JSON content_filter", openai([json({ choices: [{ message: { content: "Part" }, finish_reason: "content_filter" }] })]), /content filter/);

// Finished turns still work.
await expectAnswer("stop with a usage chunk after it", openai([{ body: sse([text("Done."), fin("stop"), usage]) }]), "Done.");
await expectAnswer("uppercase STOP", openai([{ body: sse([text("Done."), fin("STOP")]) }]), "Done.");
await expectAnswer("end_turn from a proxy", openai([{ body: sse([text("Done."), fin("end_turn")]) }]), "Done.");
await expectAnswer("finish reason on the text chunk itself", openai([{ body: sse([text("Done.", "stop")]) }]), "Done.");
await expectAnswer("tool turn then answer", openai([{ body: sse([toolDelta("helper", '{"inquiry":"x"}'), fin("tool_calls")]) }, { body: sse([text("Helper said ok."), fin("stop")]) }]), "Helper said ok.", 1);
await expectAnswer("Gemini streams a tool turn under stop", openai([{ body: sse([toolDelta("helper", '{"inquiry":"x"}'), fin("stop")]) }, { body: sse([text("Helper said ok."), fin("stop")]) }]), "Helper said ok.", 1);
await expectAnswer("JSON reply with stop", openai([json({ choices: [{ message: { content: "Done." }, finish_reason: "stop" }] })]), "Done.");

// Engine rule for any router: refusal never runs the turn's tool calls; unknown reasons fail.
const fake = (chunks: ModelChunk[]): LlmRouter => ({ profile: { provider: "x", model: "m", baseUrl: `${ORIGIN}/v1`, mode: "byok" } as any, origin: ORIGIN, async *complete(_req: ModelRequest) { for (const c of chunks) yield c; } });
await expectFail("refusal with a tool call", fake([{ type: "tool_call", call: { id: "c", type: "function", function: { name: "helper", arguments: '{"inquiry":"x"}' } } }, { type: "done", finishReason: "refusal" }]), /declined/);
await expectFail("Anthropic pause_turn passed through", fake([{ type: "text", delta: "Partial" }, { type: "done", finishReason: "pause_turn" }]), /provider reason: "pause_turn"/);

// Review follow-ups.
await expectFail("length then a later stop", openai([{ body: sse([text("Partial"), fin("length"), fin("stop")]) }]), /output or context-window limit/);
await expectFail("content_filter then a later stop", openai([{ body: sse([toolDelta("helper", '{"in'), fin("content_filter"), fin("stop")]) }]), /content filter/);
await expectAnswer("stop then a trailing \"null\" string", openai([{ body: sse([text("Done."), fin("stop"), fin("null")]) }]), "Done.");
await expectFail("only \"null\" reasons", openai([{ body: sse([text("Partial", "null")]) }]), /ended before the model finished/);
await expectFail("error sent as a plain string", openai([{ body: sse([text("Partial"), { error: "model crashed" }]) }]), /reported: model crashed/);
await expectFail("Gemini SAFETY passed through", openai([{ body: sse([text("Partial"), fin("SAFETY")]) }]), /content filter/);
await expectFail("legacy function_call finish", openai([{ body: sse([text("Let me ask the helper."), fin("function_call")]) }]), /provider reason: "function_call"/);
await expectFail("tool_calls finish with no readable call", openai([{ body: sse([text("Let me ask the helper."), { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: "{}" } }] }, finish_reason: null }] }, fin("tool_calls")]) }]), /could not be read/);
await expectAnswer("non-streaming tool turn", openai([json({ choices: [{ message: { content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "helper", arguments: '{"inquiry":"x"}' } }] }, finish_reason: "tool_calls" }] }), { body: sse([text("Helper said ok."), fin("stop")]) }]), "Helper said ok.", 1);
await expectAnswer("OpenRouter keep-alive comments", openai([{ body: ": OPENROUTER PROCESSING\n\n" + sse([text("Done."), fin("stop")]) }]), "Done.");
await expectFail("router ends without done (text)", fake([{ type: "text", delta: "Partial" }]), /ended before the model finished/);
await expectFail("router ends without done (tool call)", fake([{ type: "tool_call", call: { id: "c", type: "function", function: { name: "helper", arguments: '{"inquiry":"x"}' } } }]), /ended before the model finished/);
// A failing sub-agent reaches the lead as a tool error, as before.
{
  let seen = "";
  const r: LlmRouter = { profile: { provider: "x", model: "m", baseUrl: `${ORIGIN}/v1`, mode: "byok" } as any, origin: ORIGIN, async *complete(req) {
    if (String(req.messages[0]?.content).startsWith("HELPER")) { yield { type: "text", delta: '{"status":"suppor' }; yield { type: "done", finishReason: "content_filter_blocked" }; return; }
    const tool = req.messages.find((m) => m.role === "tool");
    if (!tool) { yield { type: "tool_call", call: { id: "c1", type: "function", function: { name: "helper", arguments: '{"inquiry":"x"}' } } }; yield { type: "done", finishReason: "tool_calls" }; return; }
    seen = String(tool.content);
    yield { type: "text", delta: "Helper failed." }; yield { type: "done", finishReason: "stop" };
  } };
  const res = await run(r);
  assert.equal(res.status, "completed");
  assert.match(seen, /^Error from n\/helper: .*provider reason: "content_filter_blocked"/);
  assert.doesNotMatch(seen, /suppor/);
  console.log("PASS sub-agent with an unknown reason reaches the lead as an error");
  n++;
}
console.log(`ALL PASS (${n})`);
