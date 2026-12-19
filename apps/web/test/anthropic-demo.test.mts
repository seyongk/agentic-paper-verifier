import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { CodedToolSandbox, type CodedToolExecutor, AgentRuntime, AnthropicRouter, ScriptedRouter, loadSite, loadNetwork, resolveLimits, type ChatMessage, type ModelChunk } from "../../../packages/core/src/index.ts";
import { createVerifierActions, VERIFIER_ACTIONS } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../../../apps/web/src/demo/paper.ts";
import { createDemoPolicy } from "../../../apps/web/src/demo/script.ts";

const ROOT = fileURLToPath(new URL("../../../apps", import.meta.url));
const files: Record<string, string> = {
  "http://localhost:5173/agent-manifest.json": `${ROOT}/web/public/agent-manifest.json`,
  "http://localhost:5173/paper_verifier.network.json": `${ROOT}/web/public/paper_verifier.network.json`,
  "http://localhost:5173/verifier-tools.js": `${ROOT}/web/public/verifier-tools.js`,
  "http://localhost:5174/agent-manifest.json": `${ROOT}/peer-methods-critic/public/agent-manifest.json`,
  "http://localhost:5174/methods_critic.network.json": `${ROOT}/peer-methods-critic/public/methods_critic.network.json`,
  "http://localhost:5174/links.json": `${ROOT}/peer-methods-critic/public/links.json`,
};

// Fake Anthropic Messages API: turns the request back into chat messages, asks the demo
// script what the model would do, and answers as an Anthropic SSE stream with a signed
// thinking block, so the whole demo runs through AnthropicRouter.
const scripted = new ScriptedRouter(createDemoPolicy(() => DEMO_PAPER), { thinkMs: 0, chunkDelayMs: 0 });
let apiCalls = 0, replayedThinking = 0, nameProblems = 0;
function toChat(body: any): ChatMessage[] {
  const out: ChatMessage[] = [];
  if (body.system) out.push({ role: "system", content: body.system });
  for (const m of body.messages) {
    if (typeof m.content === "string") { out.push({ role: m.role, content: m.content } as ChatMessage); continue; }
    if (m.role === "user") { for (const b of m.content) out.push({ role: "tool", tool_call_id: b.tool_use_id, content: b.content }); continue; }
    if (m.content.some((b: any) => b.type === "thinking" && b.signature?.startsWith("sig-"))) replayedThinking++;
    const text = m.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    const calls = m.content.filter((b: any) => b.type === "tool_use").map((b: any) => ({ id: b.id, type: "function" as const, function: { name: b.name, arguments: JSON.stringify(b.input) } }));
    out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
  }
  return out;
}
async function anthropicApi(init: RequestInit): Promise<Response> {
  apiCalls++;
  const body = JSON.parse(String(init.body));
  for (const t of body.tools ?? []) if (!/^[a-zA-Z0-9_-]{1,128}$/.test(t.name) || t.input_schema?.type !== "object") nameProblems++;
  const chunks: ModelChunk[] = [];
  for await (const c of scripted.complete({ model: body.model, messages: toChat(body), tools: (body.tools ?? []).map((t: any) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) }, new AbortController().signal)) chunks.push(c);
  const text = chunks.filter((c) => c.type === "text").map((c: any) => c.delta).join("");
  const calls = chunks.filter((c) => c.type === "tool_call").map((c: any) => c.call);
  const ev: object[] = [{ type: "message_start", message: { id: `msg_${apiCalls}`, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }];
  let i = 0;
  ev.push({ type: "content_block_start", index: i, content_block: { type: "thinking", thinking: "", signature: "" } }, { type: "content_block_delta", index: i, delta: { type: "signature_delta", signature: `sig-${apiCalls}` } }, { type: "content_block_stop", index: i }); i++;
  if (text) { ev.push({ type: "content_block_start", index: i, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: i, delta: { type: "text_delta", text } }, { type: "content_block_stop", index: i }); i++; }
  for (const c of calls) { ev.push({ type: "content_block_start", index: i, content_block: { type: "tool_use", id: c.id.replace(/[^a-zA-Z0-9_-]/g, "_"), name: c.function.name, input: {} } }, { type: "content_block_delta", index: i, delta: { type: "input_json_delta", partial_json: c.function.arguments } }, { type: "content_block_stop", index: i }); i++; }
  ev.push({ type: "message_delta", delta: { stop_reason: calls.length ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } }, { type: "message_stop" });
  return new Response(ev.map((e: any) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}
const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url === "https://api.anthropic.com/v1/messages") return anthropicApi(init!);
  if (url === "http://localhost:5173/links.json") return new Response(JSON.stringify({ version: 1, networks: { paper_verifier: { methods_critic: "http://localhost:5174/methods_critic" } } }));
  if (url.startsWith("https://api.openalex.org/")) return new Response("{}", { status: 404 });
  const f = files[url];
  if (!f) return new Response("not found", { status: 404 });
  return new Response(await readFile(f, "utf8"));
}) as typeof fetch;

let report: unknown = null;
const actions = createVerifierActions({ origin: "http://localhost:5173", getPaper: () => DEMO_PAPER, onReport: (r) => (report = r), fetch: fakeFetch });
const site = await loadSite("http://localhost:5173/", fakeFetch);
const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
// Node has no browser Worker: run the verified bundle in-process (test only; the page uses WorkerExecutor).
let codedRuns = 0;
const nodeExecutor: CodedToolExecutor = {
  async execute(job) {
    codedRuns++;
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    const Tool = mod[job.className.split(".").pop()!];
    return JSON.parse(JSON.stringify(new Tool().invoke(job.args)));
  },
};
const counts: Record<string, number> = {};
const order: string[] = [];
const runtime = new AgentRuntime({
  pageOrigin: "http://localhost:5173",
  router: new AnthropicRouter({ mode: "byok", provider: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-opus-5-5", apiKey: "sk-ant-test" }, { fetch: fakeFetch }),
  consent: { request: async (r) => { console.log("  [consent]", r.kind, r.origin, "|", r.purpose.slice(0, 90)); return { approved: true, scope: "once" }; } },
  limits: resolveLimits({ maxStepsPerAgent: 12 }),
  actions,
  peerPolicy: site.manifest.peer_policy,
  allowedPeers: site.manifest.allowed_peers ?? [],
  fetch: fakeFetch,
  codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }),
  onEvent: (e) => {
    counts[e.type] = (counts[e.type] ?? 0) + 1;
    if (e.type === "consent.requested") order.push(`consent ${e.request.kind} ${e.request.origin}`);
    if (e.type === "network.loaded") order.push(`loaded ${e.origin}`);
    if (e.type === "tool.called") console.log(`  ${"  ".repeat(e.ref.depth)}${e.ref.agent} → ${e.tool}`);
    if (e.type === "tool.failed") console.log("  FAILED", e.tool, e.error.message);
    if (e.type === "network.loaded") console.log("  [network]", e.network, e.origin);
  },
});
const runs: Array<{ status: string; answer: string }> = [];
for (const q of ["Verify the key claims of this paper.", "Ask the methods critic whether the study design supports the causal claim."]) {
  console.log(`\n=== ${q}`);
  const res = await runtime.run({ network, input: q });
  runs.push(res);
  console.log(res.status, res.elapsedMs + "ms", res.error ?? "");
  console.log(res.answer.slice(0, 700));
}
console.log("\nreport verdicts:", (report as any)?.verdicts?.map((v: any) => `${v.claim_id}:${v.status}`).join(" "));
console.log("events:", JSON.stringify(counts));
console.log("anthropic api calls:", apiCalls, "requests replaying signed thinking:", replayedThinking, "tool name/schema problems:", nameProblems);
console.log("coded tool runs:", codedRuns, "bundle:", network.codedTools);

// The sample paper's planted errors, found by the scripted demo; then the partner call.
assert.deepEqual(runs.map((r) => r.status), ["completed", "completed"]);
assert.equal((report as any)?.verdicts?.map((v: any) => `${v.claim_id}:${v.status}`).join(" "), "C1:contradicted C2:contradicted C3:supported C4:contradicted C5:contradicted C6:contradicted C7:inconclusive C8:unverifiable");
assert.equal(codedRuns, 5, "coded tool runs");
assert.match(runs[1]!.answer, /^Methods Critic, a partner agent site, reviewed the design/);
assert.ok(apiCalls > 0 && nameProblems === 0, `Anthropic requests ${apiCalls}, tool name/schema problems ${nameProblems}`);
const asked = order.indexOf("consent peer_network http://localhost:5174");
assert.ok(asked >= 0 && asked < order.indexOf("loaded http://localhost:5174"), order.join(" | "));
