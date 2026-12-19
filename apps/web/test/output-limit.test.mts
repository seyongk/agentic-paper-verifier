// A model turn cut off at the output limit is never used as a complete answer.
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
type Turn = (req: ModelRequest) => ModelChunk[];
function router(turn: Turn): LlmRouter {
  return { profile: { provider: "x", model: "m", baseUrl: `${ORIGIN}/v1`, mode: "byok" } as any, origin: ORIGIN, async *complete(req) { for (const c of turn(req)) yield c; } };
}
const who = (req: ModelRequest) => (String(req.messages[0]?.content).startsWith("LEAD") ? "lead" : "helper");
const run = (r: LlmRouter, events: any[] = []) =>
  new AgentRuntime({ pageOrigin: ORIGIN, router: r, consent: { request: async () => ({ approved: true, scope: "once" }) }, limits: resolveLimits(), peerPolicy: { mode: "closed" }, allowedPeers: [], onEvent: (e) => events.push(e) }).run({ network: net(), input: "go" });

// 1. The front man's final text is cut off: the run fails instead of answering.
{
  const res = await run(router(() => [{ type: "text", delta: "The answer is the following list: 1." }, { type: "done", finishReason: "length" }]));
  assert.equal(res.status, "failed");
  assert.equal(res.error?.code, "model_error");
  assert.match(res.error!.message, /output or context-window limit/);
  assert.equal(res.answer, "");
  console.log("PASS cut-off final answer fails the run:", res.error!.message);
}
// 2. A sub-agent's output is cut off: the lead gets a tool error, not the half-written text.
{
  let seenByLead = "";
  const r = router((req) => {
    if (who(req) === "helper") return [{ type: "text", delta: '[{"claim_id": "C1", "status": "suppor' }, { type: "done", finishReason: "length" }];
    const tool = req.messages.find((m) => m.role === "tool");
    if (!tool) return [{ type: "tool_call", call: { id: "c1", type: "function", function: { name: "helper", arguments: '{"inquiry":"check"}' } } }, { type: "done", finishReason: "tool_calls" }];
    seenByLead = String(tool.content);
    return [{ type: "text", delta: "The helper could not finish." }, { type: "done", finishReason: "stop" }];
  });
  const res = await run(r);
  assert.equal(res.status, "completed");
  assert.match(seenByLead, /^Error from n\/helper: .*output or context-window limit/);
  assert.doesNotMatch(seenByLead, /suppor/);
  console.log("PASS cut-off sub-agent reaches the lead as an error:", seenByLead.slice(0, 90));
}
// 3. OpenAI-compatible SSE: a tool call cut off at the limit is never executed.
{
  const sse = [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "t1", type: "function", function: { name: "helper", arguments: '{"inqu' } }] } }] },
    { choices: [{ delta: {}, finish_reason: "length" }] },
  ].map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
  const fetchFake = (async () => new Response(sse, { headers: { "content-type": "text/event-stream" } })) as typeof fetch;
  const events: any[] = [];
  const res = await run(new OpenAICompatibleRouter({ provider: "x", model: "m", baseUrl: `${ORIGIN}/v1`, mode: "byok", apiKey: "test-key" } as any, { fetch: fetchFake }), events);
  assert.equal(res.status, "failed");
  assert.match(res.error!.message, /output or context-window limit/);
  assert.equal(events.filter((e) => e.type === "tool.called").length, 0);
  console.log("PASS cut-off tool call is not executed");
}
// 4. A normal stop still answers.
{
  const res = await run(router(() => [{ type: "text", delta: "Done." }, { type: "done", finishReason: "stop" }]));
  assert.equal(res.status, "completed");
  assert.equal(res.answer, "Done.");
  console.log("PASS normal answer unchanged");
}
console.log("ALL PASS");
