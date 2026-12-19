// Simulated call from another site: the caller network uses paper_verifier as a tool; no site
// actions, so only the coded statistics tools run (in the sandbox), as in the Inspector simulator.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { CodedToolSandbox, type CodedToolExecutor, AgentRuntime, ScriptedRouter, loadSite, resolveLimits, validateNetworkDefinition, type LoadedNetwork } from "../../../packages/core/src/index.ts";
import { createDemoPolicy, CALLER_MARKER } from "../../../apps/web/src/demo/script.ts";

const ROOT = fileURLToPath(new URL("../../../apps/web/public", import.meta.url));
const files: Record<string, string> = {
  "http://localhost:5173/agent-manifest.json": `${ROOT}/agent-manifest.json`,
  "http://localhost:5173/paper_verifier.network.json": `${ROOT}/paper_verifier.network.json`,
  "http://localhost:5173/verifier-tools.js": `${ROOT}/verifier-tools.js`,
};
const fakeFetch = (async (input: RequestInfo | URL) => {
  const f = files[String(input)];
  if (!f) return new Response("not found", { status: 404 });
  return new Response(await readFile(f, "utf8"));
}) as typeof fetch;

const SIM = "https://caller.example";
function callerNetwork(target: string): LoadedNetwork {
  const r = validateNetworkDefinition({ tools: [{ name: "caller_assistant", function: { description: "Assistant of a simulated caller site." }, instructions: `${CALLER_MARKER} (${SIM}). Hand paper questions to paper_verifier.`, tools: [target] }] }, { frontMan: "caller_assistant" });
  if (!r.ok || !r.value) throw new Error(JSON.stringify(r.issues));
  return { name: "external_caller", siteBase: `${SIM}/`, origin: SIM, definitionUrl: `${SIM}/x.json`, definition: r.value, frontMan: "caller_assistant", agents: new Map(r.value.tools.map((a) => [a.name, a])), links: {} };
}
let codedRuns = 0;
const nodeExecutor: CodedToolExecutor = {
  async execute(job) {
    codedRuns++;
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    return JSON.parse(JSON.stringify(new mod[job.className.split(".").pop()!]().invoke(job.args)));
  },
};
const site = await loadSite("http://localhost:5173/", fakeFetch);
const results: Array<{ status: string; answer: string; tools: string[] }> = [];
for (const [q, withSandbox] of [
  ["Is “t(58) = 2.10, p = .02” reported correctly in the paper I am reading?", true],
  ["Is r(58) = −.31, p = .016 right?", true],
  ["Can you check the statistics in the paper I am reading?", true],
  ["Is t(58) = 2.10, p = .02 right?", false],
] as const) {
  const tools: string[] = [];
  const runtime = new AgentRuntime({
    pageOrigin: SIM,
    router: new ScriptedRouter(createDemoPolicy(() => null), { thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async () => ({ approved: true, scope: "once" }) },
    limits: resolveLimits({ maxStepsPerAgent: 12 }),
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: [],
    fetch: fakeFetch,
    ...(withSandbox ? { codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }) } : {}),
    onEvent: (e) => {
      if (e.type === "tool.called") tools.push(`${e.ref.agent}→${e.tool}`);
      if (e.type === "tool.failed") tools.push(`FAILED ${e.tool}: ${e.error.message}`);
      if (e.type === "runtime.note" || (e as any).type === "note") tools.push(`note: ${JSON.stringify(e).slice(0, 160)}`);
    },
  });
  const res = await runtime.run({ network: callerNetwork("http://localhost:5173/paper_verifier"), input: q });
  results.push({ status: res.status, answer: res.answer, tools });
  console.log(`\n=== ${q} (sandbox ${withSandbox})\n${res.status} ${res.error ?? ""}\n${tools.join("\n")}\n--- answer:\n${res.answer}`);
}
console.log("\ncoded runs:", codedRuns);

// Recomputed in the caller's browser with the published coded tool; paper reads refused off-site; no sandbox, no partner.
const [wrong, right, paper, noSandbox] = results;
assert.ok(results.slice(0, 3).every((r) => r.status === "completed"));
assert.ok(wrong!.tools.includes("evidence_verifier→check_p_value") && /inconsistent with reported p = \.02\./.test(wrong!.answer));
assert.ok(/, consistent with reported p = \.016\./.test(right!.answer));
assert.match(paper!.answer, /cannot read a paper from here/);
assert.ok(noSandbox!.tools.some((t) => t.startsWith("FAILED paper_verifier:")) && noSandbox!.answer.startsWith("I could not use the partner network."));
assert.equal(codedRuns, 2, "coded tool runs");
