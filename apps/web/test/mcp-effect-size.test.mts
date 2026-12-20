// The Effect Size MCP server through the real runtime: evidence_verifier hands a d to
// effect_size_checker, whose tools come from the MCP server after the visitor agrees. The
// server is the Worker's own fetch handler, reached through a fake fetch (no network).
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { AgentRuntime, ScriptedRouter, loadNetwork, loadSite, resolveLimits, type ConsentRequest, type ModelRequest } from "../../../packages/core/src/index.ts";
import { createVerifierActions, VERIFIER_ACTIONS } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../../../apps/web/src/demo/paper.ts";
import worker from "../../../apps/mcp-effect-size/src/index.ts";
import { createDemoPolicy } from "../../../apps/web/src/demo/script.ts";

const ROOT = fileURLToPath(new URL("../../../apps/web/public", import.meta.url));
const files: Record<string, string> = {
  "http://localhost:5173/agent-manifest.json": `${ROOT}/agent-manifest.json`,
  "http://localhost:5173/paper_verifier.network.json": `${ROOT}/paper_verifier.network.json`,
  "http://localhost:5173/verifier-tools.js": `${ROOT}/verifier-tools.js`,
};
const definition = JSON.parse(await readFile(files["http://localhost:5173/paper_verifier.network.json"]!, "utf8"));
const MCP_URL: string = definition.tools.find((a: { name: string }) => a.name === "effect_size_checker").tools[0];
const MCP_ORIGIN = new URL(MCP_URL).origin;

let mcpRequests = 0;
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as never;
const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url === "http://localhost:5173/links.json") return new Response(JSON.stringify({ version: 1, networks: {} }));
  if (url === MCP_URL) {
    mcpRequests++;
    // The Workers runtime sets Host and the browser sets Origin; Node's Request does neither.
    const headers = new Headers(init?.headers);
    headers.set("Host", new URL(url).host);
    headers.set("Origin", "http://localhost:5173");
    return worker.fetch(new Request(url, { ...init, headers }), {}, ctx);
  }
  const f = files[url];
  if (!f) return new Response("not found", { status: 404 });
  return new Response(await readFile(f, "utf8"));
}) as typeof fetch;

const system = (req: ModelRequest) => (req.messages[0]?.role === "system" ? String(req.messages[0].content) : "");
const lastTool = (req: ModelRequest) => [...req.messages].reverse().find((m) => m.role === "tool");
const offered: string[][] = [];
const policy = (req: ModelRequest) => {
  const s = system(req);
  const done = lastTool(req);
  if (s.includes("You lead the verification desk")) return done ? { text: String(done.content) } : { toolCalls: [{ name: "evidence_verifier", arguments: { claims: "C1: t(58) = 2.10, d = 0.54, two groups of 30" } }] };
  if (s.includes("You verify claims")) return done ? { text: String(done.content) } : { toolCalls: [{ name: "effect_size_checker", arguments: { request: "independent groups, t = 2.10, n1 = 30, n2 = 30, reported d = 0.54" } }] };
  if (s.includes("You check effect sizes")) {
    offered.push((req.tools ?? []).map((t) => t.function.name));
    if (done) return { text: `check_effect_size: ${String(done.content)}` };
    if (!(req.tools ?? []).some((t) => t.function.name === "check_effect_size")) return { text: "The Effect Size MCP server is not available in this run." };
    return { toolCalls: [{ name: "check_effect_size", arguments: { design: "independent", t: "2.10", n1: 30, n2: 30, reported_d: "0.54" } }] };
  }
  return { text: "?" };
};

const site = await loadSite("http://localhost:5173/", fakeFetch);
async function run(approve: boolean, scripted = false, input = "Is the effect size right?") {
  const asked: ConsentRequest[] = [];
  const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const runtime = new AgentRuntime({
    pageOrigin: "http://localhost:5173",
    router: new ScriptedRouter(scripted ? createDemoPolicy(() => DEMO_PAPER) : policy, { thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async (r) => (asked.push(r), { approved: approve, scope: "once" }) },
    limits: resolveLimits({}),
    actions: createVerifierActions({ origin: "http://localhost:5173", getPaper: () => DEMO_PAPER, onReport: () => {}, fetch: fakeFetch }),
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: site.manifest.allowed_peers ?? [],
    fetch: fakeFetch,
  });
  return { res: await runtime.run({ network, input }), asked };
}

const cases: [string, () => Promise<void>][] = [
  ["the verifier reaches the MCP tools after two consents and gets the recomputed d", async () => {
    mcpRequests = 0;
    offered.length = 0;
    const { res, asked } = await run(true);
    assert.equal(res.status, "completed");
    assert.deepEqual(asked.map((a) => `${a.kind} ${a.origin}`), [`mcp_discovery ${MCP_ORIGIN}`, `mcp_call ${MCP_ORIGIN}`]);
    assert.ok(["check_effect_size", "check_eta_squared", "check_cramers_v", "power_t_test"].every((t) => offered[0]!.includes(t)), offered[0]!.join(","));
    assert.match(res.answer, /t = 2\.10 gives d = 0\.541–0\.544 .*consistent with the reported d = 0\.54/);
    assert.ok(mcpRequests >= 3, `${mcpRequests} MCP requests`);
  }],
  ["declined: the server is never contacted and the agent runs without its tools", async () => {
    mcpRequests = 0;
    offered.length = 0;
    const { res, asked } = await run(false);
    assert.equal(res.status, "completed");
    assert.deepEqual(asked.map((a) => a.kind), ["mcp_discovery"]);
    assert.equal(mcpRequests, 0);
    assert.ok(!offered[0]!.includes("check_effect_size"));
    assert.match(res.answer, /not available/);
  }],
  ["Zero-Key Demo: the fifth sample query reaches the real MCP tools and quotes their results", async () => {
    const query = (definition.metadata.sample_queries as string[]).find((q) => /effect size/i.test(q));
    assert.ok(query, "no effect size sample query");
    mcpRequests = 0;
    const { res, asked } = await run(true, true, query);
    assert.equal(res.status, "completed");
    assert.deepEqual(asked.map((a) => a.kind), ["mcp_discovery", "mcp_call", "mcp_call"]);
    assert.match(res.answer, /check_effect_size: t = 2\.10 gives d = 0\.541–0\.544 .*consistent with the reported d = 0\.54/);
    assert.match(res.answer, /power_t_test: A 2-tailed independent t test .* has 53\.9% power to detect d = 0\.54\. About 55 per group/);
  }],
  ["Zero-Key Demo: declining the MCP server says nothing was checked", async () => {
    const query = (definition.metadata.sample_queries as string[]).find((q) => /effect size/i.test(q))!;
    mcpRequests = 0;
    const { res } = await run(false, true, query);
    assert.equal(mcpRequests, 0);
    assert.match(res.answer, /not available in this run .* nothing was checked/);
  }],
  ["the server refuses an opaque Origin and answers a web Origin with CORS", async () => {
    const post = (origin: string) => worker.fetch(new Request(MCP_URL, { method: "POST", headers: { Host: new URL(MCP_URL).host, Origin: origin, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) }), {}, ctx);
    assert.equal((await post("null")).status, 403);
    const ok = await post("https://another-site.example");
    assert.equal(ok.headers.get("access-control-allow-origin"), "*");
  }],
  ["check_eta_squared over MCP takes fractional df as printed", async () => {
    const call = (args: Record<string, unknown>) => worker.fetch(new Request(MCP_URL, { method: "POST", headers: { Host: new URL(MCP_URL).host, Origin: "https://another-site.example", "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "check_eta_squared", arguments: args } }) }), {}, ctx).then((r) => r.text());
    const body = await call({ f: "4.41", df1: 1.67, df2: 48.43, reported: ".13" });
    assert.match(body, /consistent with the reported \.13/, body);
    assert.doesNotMatch(body, /isError/, body);
  }],
];
let failed = 0;
for (const [name, fn] of cases) {
  try {
    await fn();
    console.log("PASS", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, (e as Error).message);
  }
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
