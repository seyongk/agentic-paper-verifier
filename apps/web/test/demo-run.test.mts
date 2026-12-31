import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { CodedToolSandbox, type CodedToolExecutor, AgentRuntime, ScriptedRouter, loadSite, loadNetwork, resolveLimits, type RuntimeEvent, type SharedActionsRunner } from "../../../packages/core/src/index.ts";
import { createVerifierActions, VERIFIER_ACTIONS } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../../../apps/web/src/demo/paper.ts";
import { createDemoPolicy } from "../../../apps/web/src/demo/script.ts";
import { registerActions as registerBridge } from "../../peer-methods-critic/src/bridge-actions.ts";
import { deriveTrace } from "../../../apps/web/src/lib/trace.ts";

const ROOT = fileURLToPath(new URL("../../../apps", import.meta.url));
const files: Record<string, string> = {
  "http://localhost:5173/agent-manifest.json": `${ROOT}/web/public/agent-manifest.json`,
  "http://localhost:5173/paper_verifier.network.json": `${ROOT}/web/public/paper_verifier.network.json`,
  "http://localhost:5173/verifier-tools.js": `${ROOT}/web/public/verifier-tools.js`,
  "http://localhost:5174/agent-manifest.json": `${ROOT}/peer-methods-critic/public/agent-manifest.json`,
  "http://localhost:5174/methods_critic.network.json": `${ROOT}/peer-methods-critic/public/methods_critic.network.json`,
  "http://localhost:5174/links.json": `${ROOT}/peer-methods-critic/public/links.json`,
};
const fakeFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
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
const purposes: string[] = [];
const counts: Record<string, number> = {};
const order: string[] = [];
const runtime = new AgentRuntime({
  pageOrigin: "http://localhost:5173",
  router: new ScriptedRouter(createDemoPolicy(() => DEMO_PAPER), { thinkMs: 0, chunkDelayMs: 0 }),
  consent: { request: async (r) => { purposes.push(r.purpose); console.log("  [consent]", r.kind, r.origin, "|", r.purpose.slice(0, 90)); return { approved: true, scope: "once" }; } },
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
console.log("coded tool runs:", codedRuns, "bundle:", network.codedTools);

// The sample paper's planted errors, found by the scripted demo; then the partner call.
assert.deepEqual(runs.map((r) => r.status), ["completed", "completed"]);
assert.equal((report as any)?.verdicts?.map((v: any) => `${v.claim_id}:${v.status}`).join(" "), "C1:contradicted C2:contradicted C3:supported C4:contradicted C5:contradicted C6:contradicted C7:inconclusive C8:unverifiable");
// The demo quotes the paper word for word, so the page flags none of its evidence (it once paraphrased C6-C8).
{
  const { evidenceQuoteFound } = await import("../src/lib/evidence.ts");
  const flagged = (report as any).verdicts.flatMap((v: any) => v.evidence.filter((ev: string) => evidenceQuoteFound(ev, DEMO_PAPER) === false));
  assert.deepEqual(flagged, []);
  assert.ok((report as any).verdicts.flatMap((v: any) => v.evidence).filter((ev: string) => evidenceQuoteFound(ev, DEMO_PAPER) === true).length >= 3, "the Methods, waiting-list and availability quotes are checked");
  // The row the report opens with offers the question for the authors.
  const { groupVerdicts, problemsFirst } = await import("../src/lib/report-groups.ts");
  const { authorQuestion } = await import("../src/lib/plain.ts");
  const { first } = problemsFirst(groupVerdicts((report as any).verdicts));
  assert.equal(first?.claim_id, "C1");
  assert.match(authorQuestion(first!, DEMO_PAPER) ?? "", /two-tailed independent-samples t tests[\s\S]*analysis\/main\.py, line 16 reads: .*alternative="greater"/);
}
assert.equal(codedRuns, 5, "coded tool runs");
// The Zero-Key demo has no AI model; the partner consent once said "with your current AI model" (judge-view review 7).
const peerPurpose = purposes.find((p) => p.includes("methods_critic"));
assert.ok(peerPurpose && !/\bmodel\b/i.test(peerPurpose), String(peerPurpose));
assert.match(runs[1]!.answer, /^Methods Critic, a partner agent site, reviewed the design/);
// The partner network is loaded only after the visitor agreed to contact it.
const asked = order.indexOf("consent peer_network http://localhost:5174");
assert.ok(asked >= 0 && asked < order.indexOf("loaded http://localhost:5174"), order.join(" | "));

// When the check of the headline result fails, the answer does not call it a finding (review of 2026-12-26).
assert.match(runs[0]!.answer, /C1 is the headline result, whose p value is one-tailed/);
const runWithout = (stopped: (test: string | undefined) => boolean) => {
  const failing: CodedToolExecutor = { execute: async (job) => { if (stopped((job.args as { test?: string }).test)) throw new Error("the tool stopped"); return nodeExecutor.execute(job); } };
  return new AgentRuntime({
    pageOrigin: "http://localhost:5173",
    router: new ScriptedRouter(createDemoPolicy(() => DEMO_PAPER), { thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async () => ({ approved: true, scope: "once" }) },
    limits: resolveLimits({ maxStepsPerAgent: 12 }),
    actions,
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: site.manifest.allowed_peers ?? [],
    fetch: fakeFetch,
    codedTools: new CodedToolSandbox(failing, { fetch: fakeFetch }),
    onEvent: () => {},
  }).run({ network, input: "Verify the key claims of this paper." });
};
{
  const r = await runWithout((test) => test === "t");
  const [first, , third, , , , seventh] = (report as any).verdicts;
  assert.equal(first.status, "inconclusive");
  assert.match(first.rationale, /not recomputed/);
  assert.doesNotMatch(first.rationale + first.evidence.join(), /one-tailed|p = /);
  assert.match(third.rationale, /matches the reported p = \.016/);
  assert.doesNotMatch(seventh.rationale + seventh.evidence.join(), /C1/);
  assert.match(r.answer, /4 are contradicted by the paper's own numbers or code \(C2, C4, C5, C6\)\. /);
  assert.doesNotMatch(r.answer, /headline|one-tailed/);
  assert.match(r.answer, /waiting-list control \(C7\).* The statistics tool gave no result for C1\. /);
}
assert.match(
  (await runWithout(() => true)).answer,
  /1 is contradicted by the paper's own numbers or code \(C6\)\. The causal claim is inconclusive given a waiting-list control \(C7\), and the preregistration cannot be verified \(C8\)\. The statistics tool gave no result for C1, C2, C3, C4, C5\. /,
);

// A closed peer policy refuses a partner that is not listed, before any consent or request; a listed one is used.
async function partnerRun(allowedPeers: string[], mode: "open" | "closed" = "closed", answer: "yes" | "no" | "unreachable" = "yes", sharedActions?: SharedActionsRunner) {
  const seen: string[] = [];
  const contacted: string[] = [];
  const events: RuntimeEvent[] = [];
  const r = await new AgentRuntime({
    pageOrigin: "http://localhost:5173",
    router: new ScriptedRouter(createDemoPolicy(() => DEMO_PAPER), { thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async () => ({ approved: answer !== "no", scope: "once" }) },
    limits: resolveLimits({ maxStepsPerAgent: 12 }),
    actions,
    peerPolicy: { ...site.manifest.peer_policy, mode },
    allowedPeers,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).startsWith("http://localhost:5174")) return fakeFetch(input, init);
      contacted.push(String(input));
      return answer === "unreachable" ? new Response("down", { status: 503 }) : fakeFetch(input, init);
    }) as typeof fetch,
    codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }),
    ...(sharedActions ? { sharedActions } : {}),
    onEvent: (e) => {
      events.push(e);
      if (e.type === "consent.requested") seen.push(`consent ${e.request.origin}`);
      if (e.type === "tool.failed") seen.push(`failed ${e.error.code}`);
      if (e.type === "network.loaded") seen.push(`loaded ${e.origin}`);
    },
  }).run({ network, input: "Ask the methods critic whether the study design supports the causal claim." });
  return { status: r.status, answer: r.answer, seen, contacted, events };
}
const closed = await partnerRun([]);
assert.ok(closed.seen.includes("failed origin_denied") && !closed.seen.some((x) => x.includes("5174")) && closed.contacted.length === 0, JSON.stringify(closed));
const listed = await partnerRun(["http://localhost:5174"]);
assert.ok(listed.seen.includes("consent http://localhost:5174") && listed.seen.includes("loaded http://localhost:5174"), JSON.stringify(listed));
// After a no, nothing reaches the partner and the answer says so; after a yes to a site that is down, it must not say so.
const declined = await partnerRun([], "open", "no");
assert.ok(declined.status === "completed" && declined.contacted.length === 0 && /^You declined, .*nothing was sent to its site/.test(declined.answer), JSON.stringify(declined));
const down = await partnerRun([], "open", "unreachable");
assert.ok(down.contacted.length > 0 && /^I could not consult Methods Critic: /.test(down.answer) && !/nothing was sent/i.test(down.answer), JSON.stringify(down));

// With the partner's action bridge, its agent runs the tool its own site shares, and the number in its answer is that tool's.
{
  const registered: any[] = [];
  registerBridge({ register: (a) => registered.push(a) });
  const calls: unknown[] = [];
  const bridge: SharedActionsRunner = {
    list: async (url) => (calls.push(url), registered.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))),
    run: async (r) => (calls.push(r.args), registered.find((a) => a.name === r.name).execute(r.args)),
  };
  const withTool = await partnerRun([], "open", "yes", bridge);
  assert.deepEqual(calls, ["http://localhost:5174/bridge/action-bridge.html", { design: "independent", n1: 30, n2: 30 }]);
  assert.match(withTool.answer, /80% power only for effects of d = 0\.74 or larger \(computed by my site's own tool\)/);
  // Without it, as before, the critic names no number.
  const without = await partnerRun([], "open");
  assert.ok(/low power/.test(without.answer) && !/80%/.test(without.answer), without.answer);
}

// The graph marks the partner the visitor refused, and only that one; a later call that is allowed clears the mark.
const partnerNode = (events: RuntimeEvent[]) => deriveTrace(events, network).nodes.get("net:methods_critic@http://localhost:5174");
assert.deepEqual([partnerNode(declined.events)?.status, partnerNode(declined.events)?.declined], ["failed", true]);
assert.ok(!partnerNode(down.events)?.declined && !partnerNode(closed.events)?.declined);
const agreed = await partnerRun([], "open");
assert.deepEqual([partnerNode([...declined.events, ...agreed.events])?.status, partnerNode([...declined.events, ...agreed.events])?.declined], ["done", false]);
// Two open calls to one server, one refused and one allowed: the server was used, whichever ends last and whoever called.
const call = (type: string, callId: string, invocationId = "a", more = {}) =>
  ({ type, callId, tool: "power_t_test", kind: "mcp", target: "https://mcp.example · power_t_test", ref: { network: network.name, networkOrigin: network.origin, agent: "effect_size_checker", invocationId }, ...more }) as unknown as RuntimeEvent;
const refused = { error: { code: "consent_declined", message: "" } };
const server = (events: RuntimeEvent[]) => { const n = deriveTrace(events, network).nodes.get("mcp:https://mcp.example"); return [n?.status, !!n?.declined]; };
const two = [call("tool.called", "1"), call("tool.called", "2")];
assert.deepEqual(server([...two, call("tool.failed", "1", "a", refused), call("tool.completed", "2")]), ["done", false]);
assert.equal(server([...two, call("tool.failed", "1", "a", refused)])[1], false);
assert.deepEqual(server([...two, call("tool.failed", "1", "a", refused), call("tool.failed", "2", "a", refused)]), ["failed", true]);
assert.equal(server([...two, call("tool.completed", "2"), call("tool.failed", "1", "a", refused)])[1], false);
const fromTwo = [call("tool.called", "1"), call("tool.called", "1", "b", { ref: { network: network.name, networkOrigin: network.origin, agent: "evidence_verifier", invocationId: "b" } })];
assert.equal(server([...fromTwo, call("tool.failed", "1", "a", refused)])[1], false);
assert.deepEqual(server([...two, call("tool.failed", "1", "a", refused), call("tool.completed", "2"), call("tool.called", "3"), call("tool.failed", "3", "a", refused)]), ["failed", true]);
// The same call id in another invocation is another call.
const stats = call("tool.called", "1", "b", { tool: "check_p_value", kind: "coded_tool", target: "check_p_value" });
const mixed = deriveTrace([call("tool.called", "1"), stats, call("tool.failed", "1", "a", refused)], network).nodes;
assert.deepEqual([mixed.get("mcp:https://mcp.example")?.declined, !!mixed.get("tool:stats")?.declined], [true, false]);
// Also when the provider repeats an id within one invocation, for calls to two servers.
const other = { tool: "p_t_test", target: "https://other.example · p_t_test" };
const twins = deriveTrace([call("tool.called", "1"), call("tool.called", "1", "a", other), call("tool.failed", "1", "a", refused), call("tool.completed", "1", "a", other)], network).nodes;
assert.deepEqual([twins.get("mcp:https://mcp.example")?.declined, !!twins.get("mcp:https://other.example")?.declined], [true, false]);
// A call that a stopped run never ended does not hide a refusal in the next run.
assert.deepEqual(server([call("tool.called", "1"), call("run.started", ""), call("tool.called", "2"), call("tool.failed", "2", "a", refused)]), ["failed", true]);
// Nor does a call that failed before it started, under the id of an open call: the open one ends allowed.
assert.deepEqual(server([call("tool.called", "1"), call("tool.failed", "1", "a", { error: { code: "invalid_arguments", message: "" } }), call("tool.called", "2"), call("tool.failed", "2", "a", refused), call("tool.completed", "1")]), ["done", false]);
