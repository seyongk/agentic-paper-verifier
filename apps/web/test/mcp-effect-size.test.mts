// The Effect Size MCP server through the real runtime: evidence_verifier hands a d to
// effect_size_checker, whose tools come from the MCP server after the visitor agrees. The
// server is the Worker's own fetch handler, reached through a fake fetch (no network).
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { AgentRuntime, CodedToolSandbox, ScriptedRouter, type CodedToolExecutor, loadNetwork, loadSite, resolveLimits, type ConsentRequest, type ModelRequest } from "../../../packages/core/src/index.ts";
import { createVerifierActions, parsePlainTextPaper, VERIFIER_ACTIONS, type PaperDocument } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../../../apps/web/src/demo/paper.ts";
import { REAL_PAPER } from "../../../apps/web/src/demo/real-paper.ts";
import worker from "../../../apps/mcp-effect-size/src/index.ts";
import { createDemoPolicy } from "../../../apps/web/src/demo/script.ts";
import { RULE_MODEL } from "../../../apps/web/src/lib/providers.ts";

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

// The coded statistics tools run in Node here, as in rule-check.test.mts.
const nodeExecutor: CodedToolExecutor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    const Tool = mod[job.className.split(".").pop()!];
    return JSON.parse(JSON.stringify(new Tool().invoke(job.args)));
  },
};

const site = await loadSite("http://localhost:5173/", fakeFetch);
async function run(approve: boolean, scripted = false, input = "Is the effect size right?", paper: PaperDocument = DEMO_PAPER) {
  const asked: ConsentRequest[] = [];
  let report: { summary: string; verdicts: { claim_id: string; status: string; rationale: string }[] } | null = null;
  const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const runtime = new AgentRuntime({
    pageOrigin: "http://localhost:5173",
    router: new ScriptedRouter(scripted ? createDemoPolicy(() => paper) : policy, { ...(paper === DEMO_PAPER ? {} : { model: RULE_MODEL }), thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async (r) => (asked.push(r), { approved: approve, scope: "once" }) },
    limits: resolveLimits({}),
    actions: createVerifierActions({ origin: "http://localhost:5173", getPaper: () => paper, onReport: (r) => (report = r as never), fetch: fakeFetch }),
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: site.manifest.allowed_peers ?? [],
    fetch: fakeFetch,
    codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }),
  });
  const res = await runtime.run({ network, input });
  return { res, asked, report: report as typeof report };
}

// A pasted paper for the rule-based check. 4.41/62.41 = .0707 fits η²p = .07; 5.82/121.82 = .0478 does not fit .12.
const pasted = parsePlainTextPaper(
  ["Breathing and recall", "Results", "Recall improved, F(1, 58) = 4.41, p = .040, η²p = .07. Group by session was not significant, F(2, 116) = 2.91, p = .059, η²p = .12."].join("\n"),
);
const status = (r: Awaited<ReturnType<typeof run>>["report"]) => Object.fromEntries((r?.verdicts ?? []).map((v) => [v.claim_id, v.status]));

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
  ["rule-based check: a partial eta squared after an F test is checked on the MCP server after consent", async () => {
    mcpRequests = 0;
    const { res, asked, report } = await run(true, true, "Verify the key claims of this paper.", pasted);
    assert.equal(res.status, "completed");
    assert.deepEqual(asked.map((a) => a.kind), ["mcp_discovery", "mcp_call", "mcp_call"], "consent before discovery and before each call (scope once)");
    assert.deepEqual(status(report), { C1: "supported", C2: "supported", C3: "supported", C4: "contradicted" });
    assert.match(report!.verdicts[3]!.rationale, /F\(2, 116\) = 2\.91 gives partial η² = 0\.048.*less than the reported \.12/);
    const rows = report!.verdicts as unknown as { claim: string; checks?: string }[];
    assert.equal(rows[1]!.checks, "eta squared .07 against F(1, 58) = 4.41");
    assert.equal(rows[0]!.checks, "F(1, 58) = 4.41, p = .040");
    assert.equal(rows[0]!.claim, rows[1]!.claim, "the sentence itself stays as printed");
    assert.match(report!.summary, /2 eta squared values found by pattern with this site's statistics tools and the Effect Size MCP server/);
  }],
  ["rule-based check: declined, the eta squared items say the check could not run and the rest still runs", async () => {
    mcpRequests = 0;
    const { report } = await run(false, true, "Verify the key claims of this paper.", pasted);
    assert.equal(mcpRequests, 0);
    assert.deepEqual(status(report), { C1: "supported", C2: "inconclusive", C3: "supported", C4: "inconclusive" });
    assert.match(report!.verdicts[1]!.rationale, /^The check could not run: The Effect Size MCP server is not available/);
    assert.match(report!.summary, /\(2 checks could not run\)/);
  }],
  ["rule-based check: a Welch F with whole df and a larger eta squared is left to the reader with the words quoted", async () => {
    const welch = parsePlainTextPaper(["Recall", "Results", "Variances differed, so we used Welch's ANOVA: F(2, 40) = 3.10, p = .056, η² = .20."].join("\n"));
    const { report } = await run(true, true, "Verify the key claims of this paper.", welch);
    assert.deepEqual(status(report), { C1: "supported", C2: "inconclusive" });
    assert.match(report!.verdicts[1]!.rationale, /less than the reported \.20.*Its sentence has the words “Welch”; check whether this F is such a test/);
  }],
  // A multivariate F's partial η² follows from F the same way (Wilks: 1 − √.640 = .200 = 20/(20 + 80)), so naming
  // MANOVA or Wilks' Λ does not excuse a larger one: here .30 is an error.
  ["rule-based check: a MANOVA's eta squared larger than its F allows is still contradicted", async () => {
    const manova = parsePlainTextPaper(["Groups", "Results", "A MANOVA comparing three groups on two outcomes yielded Wilks’ Λ = .640, F(4, 80) = 5.00, p = .001, partial η² = .30."].join("\n"));
    const { report } = await run(true, true, "Verify the key claims of this paper.", manova);
    assert.equal(status(report).C2, "contradicted");
  }],
  // The "Real paper" button's excerpt (doi:10.3389/fpsyg.2025.1612768, listed at /real-papers) through the keyless check.
  ["rule-based check on the real-paper excerpt: its two printed mismatches and the eta squared its F does not allow", async () => {
    const { report } = await run(true, true, "Verify the key claims of this paper.", REAL_PAPER);
    const v = Object.fromEntries(report!.verdicts.map((x) => [x.claim_id, x]));
    assert.equal(v["C1"]!.status, "contradicted");
    assert.match(v["C1"]!.rationale, /chi2\(1\) = 2\.47 gives p = 0\.1160/);
    assert.equal(v["C2"]!.status, "contradicted");
    assert.match(v["C2"]!.rationale, /F\(4, 436\) = 2\.304 gives p = 0\.0577.*this changes significance/);
    assert.equal(v["C3"]!.status, "contradicted");
    assert.match(v["C3"]!.rationale, /partial η² = 0\.021.*less than the reported 0\.022/);
  }],
  ["rule-based check: at most 8 eta squared values go to the server, and the DOI lookup still runs", async () => {
    const many = parsePlainTextPaper(["Recall", "doi:10.1234/abcd.5678", "Results", Array.from({ length: 9 }, (_, i) => `Effect ${i + 1}: F(1, 58) = 4.41, p = .040, η²p = .07.`).join(" ")].join("\n"));
    mcpRequests = 0;
    const { report } = await run(true, true, "Verify the key claims of this paper.", many);
    const etaVerdicts = report!.verdicts.filter((v) => Number(v.claim_id.slice(1)) % 2 === 0);
    assert.equal(etaVerdicts.filter((v) => v.status === "supported").length, 8);
    assert.match(etaVerdicts[8]!.rationale, /^The check could not run: a run sends at most 8 eta squared values/);
    assert.ok(report!.verdicts.some((v) => v.claim_id === "R1" && !/Remote call limit/.test(v.rationale)), "the DOI lookup is not starved");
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
  ["a browser opening the server's address gets a page, an MCP client still gets JSON-RPC", async () => {
    for (const path of ["/", "/mcp"]) {
      const res = await worker.fetch(new Request(new URL(path, MCP_ORIGIN), { headers: { Accept: "text/html,application/xhtml+xml" } }), {}, ctx);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("Content-Type")!, /^text\/html/);
      assert.match(res.headers.get("Content-Security-Policy")!, /default-src 'none'/);
      const html = await res.text();
      for (const tool of ["check_effect_size", "check_eta_squared", "check_cramers_v", "power_t_test"]) assert.ok(html.includes(tool), tool);
    }
    const rpc = await worker.fetch(new Request(MCP_URL, { headers: { Host: new URL(MCP_URL).host, Accept: "text/event-stream" } }), {}, ctx);
    assert.doesNotMatch(rpc.headers.get("Content-Type") ?? "", /text\/html/);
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
