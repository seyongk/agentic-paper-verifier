// The Effect Size MCP server through the real runtime: evidence_verifier hands a d to
// effect_size_checker, whose tools come from the MCP server after the visitor agrees. The
// server is the Worker's own fetch handler, reached through a fake fetch (no network).
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { AgentRuntime, CodedToolSandbox, ScriptedRouter, type CodedToolExecutor, loadNetwork, loadSite, resolveLimits, type ConsentRequest, type ModelRequest } from "../../../packages/core/src/index.ts";
import { CheckPValue, createVerifierActions, parsePlainTextPaper, VERIFIER_ACTIONS, type PaperDocument } from "../../../packages/core/src/verifier/index.ts";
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
    assert.match(res.answer, /power_t_test: A 2-tailed independent t test .* detects effects of d = 0\.736 or larger with 80% power \(its sensitivity\)\. Its power for d = 0\.54 is 53\.9%\. About 55 per group/);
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
    const { report, res } = await run(false, true, "Verify the key claims of this paper.", pasted);
    assert.equal(mcpRequests, 0);
    // Until 2026-12-26 the answer said these two "need a reader's judgement" and that none is contradicted.
    // Until 2026-12-27 it counted them twice: "the other 2 … were not checked." and "2 checks could not run (C2, C4)."
    assert.match(res.answer, /I checked 2 of the 4 numbers I found; the other 2, in “Results”, were not checked because their checks could not run \(C2, C4\)\./);
    assert.equal(res.answer.match(/could not run/g)!.length, 1);
    assert.doesNotMatch(res.answer, /judgement|None is contradicted/);
    assert.deepEqual(status(report), { C1: "supported", C2: "inconclusive", C3: "supported", C4: "inconclusive" });
    assert.match(report!.verdicts[1]!.rationale, /^The check could not run: The Effect Size MCP server is not available/);
    assert.match(report!.summary, /It checked 2 of the 4 numbers it found; the other 2, in “Results”, were not checked because their checks could not run\./);
    assert.equal(report!.summary.match(/could not run/g)!.length, 1);
  }],
  ["rule-based check: a Welch F with whole df and a larger eta squared is left to the reader with the words quoted", async () => {
    const welch = parsePlainTextPaper(["Recall", "Results", "Variances differed, so we used Welch's ANOVA: F(2, 40) = 3.10, p = .056, η² = .20."].join("\n"));
    const { report } = await run(true, true, "Verify the key claims of this paper.", welch);
    assert.deepEqual(status(report), { C1: "supported", C2: "inconclusive" });
    assert.match(report!.verdicts[1]!.rationale, /less than the reported \.20.*Its sentence has the words “Welch”; check whether this F is such a test/);
  }],
  // A multivariate F's partial η² follows from F the same way (Wilks: 1 − √.640 = .200 = 20/(20 + 80)), so naming
  // MANOVA or Wilks' Λ does not excuse a larger one: here .30 is an error.
  // Λ = .900 backs p = .005 and η² = .100, but F(2, 100) = 5.500 also gives p = .005: no F finding names the F, so the η² stays contradicted.
  ["rule-based check: a MANOVA eta squared that only Λ backs stays contradicted when the F agrees with its p", async () => {
    const manova = parsePlainTextPaper(["Groups", "Results", "A MANOVA on two outcomes yielded Wilks’ Λ = .900, F(2, 100) = 5.500, p = .005, partial η² = .100."].join("\n"));
    const { report } = await run(true, true, "Verify the key claims of this paper.", manova);
    assert.deepEqual([status(report).C1, status(report).C2], ["supported", "contradicted"]);
  }],
  ["rule-based check: a MANOVA's eta squared larger than its F allows is still contradicted", async () => {
    const manova = parsePlainTextPaper(["Groups", "Results", "A MANOVA comparing three groups on two outcomes yielded Wilks’ Λ = .640, F(4, 80) = 5.00, p = .001, partial η² = .30."].join("\n"));
    const { report } = await run(true, true, "Verify the key claims of this paper.", manova);
    assert.equal(status(report).C2, "contradicted");
  }],
  // The "Real paper" button's excerpt (doi:10.3389/fpsyg.2025.1612768, listed at /real-papers) through the keyless check.
  ["rule-based check on the real-paper excerpt: its two printed mismatches, and an eta squared that only the misprinted F disagrees with", async () => {
    const { report, res } = await run(true, true, "Verify the key claims of this paper.", REAL_PAPER);
    assert.match(res.answer, /checked (?:4 items\. 2 have printed numbers that disagree with each other \(C1, C2\)\. 1 needs a reader's judgement \(C3\)\. 1 is consistent|3 items\. 2 have printed numbers that disagree with each other \(C1, C2\)\. 1 needs a reader's judgement \(C3\)\. 1 could not be checked) \(R1\)\./, res.answer);
    const v = Object.fromEntries(report!.verdicts.map((x) => [x.claim_id, x]));
    assert.equal(v["C1"]!.status, "contradicted");
    assert.match(v["C1"]!.rationale, /chi2\(1\) = 2\.47 gives p = 0\.1160/);
    assert.equal(v["C2"]!.status, "contradicted");
    // The sentence's Wilks' Λ = 0.957 gives Rao's F(4, 436) = 2.42, p = .048 and η² = .022: the printed F is the misprint,
    // so the finding names it and does not say significance changes.
    assert.match(v["C2"]!.rationale, /F\(4, 436\) = 2\.304 gives p = 0\.0577 .*reported p = 0\.049\. The sentence also prints Wilks’ Λ = 0\.957.*If the design has 2 outcomes and an effect with 2 df, Rao's F\(4, 436\) = 2\.42 and p = 0\.0477; as Λ is rounded, p can be anywhere from 0\.0455 to 0\.0500, which fits the printed p = 0\.049.*printed F is the number that disagrees/);
    assert.doesNotMatch(v["C2"]!.rationale, /changes significance/);
    assert.doesNotMatch(v["C2"]!.evidence.join(" "), /changes significance/);
    // A live model has only the tool: given the same printed numbers, it says what the rules say.
    const printed = { test: "F", value: "2.304", df1: 4, df2: 436, reported_p: "0.049", comparator: "=" };
    const tool = (more: Record<string, unknown>) => new CheckPValue().invoke({ ...printed, ...more });
    const misprint = (more: Record<string, unknown>) => (tool(more) as { possibleMisprint?: string }).possibleMisprint;
    assert.equal(tool({ wilks_lambda: "0.957", partial_eta_squared: "0.022" }).explanation, v["C2"]!.rationale);
    assert.equal(tool({ wilks_lambda: "0.957", partial_eta_squared: "0.022" }).decisionError, null, "F alone does not settle significance");
    assert.equal(misprint({ wilks_lambda: "0.957", partial_eta_squared: "0.022" }), "F = 2.304");
    for (const other of [{ wilks_lambda: "0.957", partial_eta_squared: "0.021" }, {}, { reported_p: "0.058", wilks_lambda: "0.957" }]) assert.equal(misprint(other), undefined);
    // An η² that fits the F, not Λ, leaves open which number is wrong.
    assert.match(tool({ wilks_lambda: "0.957", partial_eta_squared: "0.021" }).explanation, /which printed number is wrong needs reading/);
    assert.match(tool({ wilks_lambda: null, partial_eta_squared: "" }).explanation, /p = 0\.049; this changes significance at α = 0\.05\.$/);
    assert.throws(() => tool({ wilks_lambda: "Λ = 0.957" }), /Cannot check: wilks_lambda must be the number alone/);
    // The η² disagrees only with the F that C2 already names as the misprint, and agrees with Λ: one misprint, not two (judge panel 4, 2026-12-21).
    assert.equal(v["C3"]!.status, "inconclusive");
    assert.match(v["C3"]!.rationale, /partial η² = 0\.021.*less than the reported 0\.022.*Wilks’ Λ = 0\.957 if the design has 2 outcomes and an effect with 2 df: 1 − Λ\^\(1\/2\) = 0\.0217/);
    assert.doesNotMatch(report!.summary, /changes? significance/);
    assert.ok(report!.verdicts.filter((x) => x.claim_id.startsWith("C")).every((x) => x.checks), "every number verdict names its numbers");
  }],
  ["rule-based check: a Wilks' Λ that does not give the printed p, or another multivariate criterion, leaves which number is wrong to the reader", async () => {
    const paper = parsePlainTextPaper(["Recall", "Results", "The interaction was significant, Wilks’ Λ = 0.80, F(4, 436) = 2.304, p = .049. The group effect was significant, Pillai’s trace = 0.05, F(2, 120) = 2.10, p = .02."].join("\n"));
    const { report } = await run(true, true, "Verify the key claims of this paper.", paper);
    const [wilks, pillai] = report!.verdicts.filter((x) => x.claim_id.startsWith("C"));
    assert.equal(wilks!.status, "contradicted");
    assert.match(wilks!.rationale, /prints “Wilks’ Λ = 0\.80”, which F is converted from; which printed number is wrong needs reading/);
    assert.match(pillai!.rationale, /prints “Pillai’s trace”, which F is converted from; which printed number is wrong needs reading/);
    for (const x of [wilks!, pillai!]) assert.doesNotMatch(x.rationale, /changes significance/);
  }],
  ["rule-based check: the F is named only when Λ backs the p and no split of df1 gives the printed F, each F read with its own Λ", async () => {
    const sentences = [
      // 1 × 4 gives p = .0007 (the printed p), but 2 × 2 gives the printed F: either could be the misprint.
      "A: Wilks’ Λ = .957, F(4, 436) = 2.422, p = .001.",
      // Λ rounded to two decimals gives p from .039 to .100 for 2 × 2: significance is not settled by Λ.
      "B: Wilks’ Λ = .96, F(4, 436) = 2.304, p = .049.",
      // Two results: the second F fits its own Λ = .959, not the first sentence's .957.
      "C: Wilks’ Λ = .957, F(4, 436) = 2.422, p = .048, and Wilks’ Λ = .959, F(4, 436) = 2.304, p = .049.",
      // A univariate follow-up after a multivariate result is read as a plain F test.
      "D: Wilks’ Λ = .957, F(4, 436) = 2.422, p = .048; the univariate test was F(1, 145) = 3.00, p = .02.",
    ];
    const paper = parsePlainTextPaper(["Recall", "Results", sentences.join(" ")].join("\n"));
    const { report } = await run(true, true, "Verify the key claims of this paper.", paper);
    const v = report!.verdicts.filter((x) => x.claim_id.startsWith("C"));
    const [a, b, , c2, , d2] = v;
    for (const x of [a!, b!]) assert.match(x.rationale, /“Wilks’ Λ = \.9(?:57|6)”, which F is converted from; which printed number is wrong needs reading/, x.rationale);
    assert.match(c2!.rationale, /“Wilks’ Λ = \.959”, which F is converted from; which printed number/, c2!.rationale);
    assert.doesNotMatch(d2!.rationale, /Wilks|converted/, d2!.rationale);
    assert.match(d2!.rationale, /changes significance/, d2!.rationale);
    for (const x of v) assert.doesNotMatch(x.rationale, /printed F is the number that disagrees/, x.rationale);
  }],
  ["a Wilks' Λ names the F as the misprint only for a design where F is exact and can have the printed df2, and not for an F that rounding explains", async () => {
    const said = (lambda: string, value: string, df1: number, df2: number, reported_p: string) => new CheckPValue().invoke({ test: "F", value, df1, df2, reported_p, comparator: "=", wilks_lambda: lambda }).explanation;
    const open = /which printed number is wrong needs reading/;
    // 2 outcomes and an effect with 2 df give df2 = 2v − 2, which is never 5; the other splits do not give the p.
    assert.match(said(".250", "2.00", 4, 5, ".398"), open);
    assert.match(said(".250", "2.00", 4, 6, ".313"), /2 outcomes and an effect with 2 df.*the printed F is the number that disagrees/);
    // Λ = .15 rounds to .2 and gives F = 25.5, which rounds to 26.
    assert.match(said(".2", "26", 2, 9, ".00072"), open);
    // For 3 outcomes and 4 effect df Rao's F is an approximation and its df2 is not whole: 141 stands for 140.52.
    assert.match(said(".850", "1.20", 12, 141, ".706"), open);
    // With 4 error df that df2 is 5.58, printed as 6, and gives F = .465; from 6 it would be .500.
    assert.match(said(".15979", ".465", 12, 6, ".684"), open);
    assert.match(said(".15979", ".300", 12, 6, ".684"), /2 outcomes and an effect with 6 df.*the printed F is the number that disagrees/);
    // An η² printed before Λ that fits the F.
    const beside = async (sentence: string) => (await run(true, true, "Verify the key claims of this paper.", parsePlainTextPaper(["Study", "Results", sentence].join("\n\n")))).report!.verdicts.filter((v) => /^C\d/.test(v.claim_id) && /F\(2, 2\) = 1\.00/.test(v.rationale))[0]!.rationale;
    assert.match(await beside("Partial η² = .50, Wilks’ Λ = .04, F(2, 2) = 1.00, p = .04."), open);
    assert.match(await beside("For group, Wilks’ Λ = .25, F(2, 2) = 3.00, p = .25, whereas for time, partial η² = .50, Wilks’ Λ = .04, F(2, 2) = 1.00, p = .04."), open);
    // The earlier result's own η² says nothing about this F.
    assert.match(await beside("For group, Wilks’ Λ = .25, F(2, 2) = 3.00, p = .25, partial η² = .75, and for time, Wilks’ Λ = .04, F(2, 2) = 1.00, p = .04."), /the printed F is the number that disagrees/);
    // A Λ that rounds to 1 is a printed value like any other.
    assert.match(said("1.000", "0.02", 2, 100, ".980"), /consistent with reported/);
  }],
  ["rule-based check, Wilks' Λ edge cases: a repeated η² reads its own Λ, p and η² must fit one split, Pillai above 1, p > .01, p = .00", async () => {
    const sentences = [
      // Two identical results with different Λ: the second Λ = .959 gives the printed F, so the second η² does not blame F.
      "A: Wilks’ Λ = .957, F(4, 436) = 2.304, p = .049, η²p = .022, and Wilks’ Λ = .959, F(4, 436) = 2.304, p = .049, η²p = .022.",
      // Only 1 × 4 fits p = .001 and only 2 × 2 fits η² = .022: no single correction of F reconciles them.
      "B: Wilks’ Λ = .957, F(4, 436) = 2.304, p = .001, η²p = .022.",
      // A Pillai's trace above 1 is still the statistic this F comes from.
      "C: Pillai’s trace = 1.20, F(4, 436) = 2.304, p < .001.",
      // p > .01 does not say which side of .05 the result is on.
      "D: Wilks’ Λ = .960, F(2, 120) = 6.00, p > .01.",
    ];
    const paper = parsePlainTextPaper(["Recall", "Results", sentences.join(" ")].join("\n"));
    const { report } = await run(true, true, "Verify the key claims of this paper.", paper);
    const by = (re: RegExp) => report!.verdicts.filter((x) => re.test(x.claim) && x.claim_id.startsWith("C"));
    const [, , , a4] = by(/^A:/);
    assert.ok(a4 && /eta squared/.test(a4.checks ?? ""), JSON.stringify(by(/^A:/).map((x) => x.checks)));
    assert.doesNotMatch(a4!.rationale, /printed F is the number that disagrees/, a4!.rationale);
    for (const x of by(/^B:/)) assert.doesNotMatch(x.rationale, /printed F is the number that disagrees/, x.rationale);
    const [c1] = by(/^C:/);
    assert.match(c1!.rationale, /“Pillai’s trace”, which F is converted from/, c1!.rationale);
    assert.doesNotMatch(c1!.rationale, /changes significance/);
    const [d1] = by(/^D:/);
    assert.doesNotMatch(d1!.rationale, /printed F is the number that disagrees|whether it is significant, agree/, d1!.rationale);
    // Codex round 3: p and η² that no single Λ gives together; p < .02 (an inequality); ".04" after ".048"; p = .000 beside Λ; z = 2.8, p = .00.
    const more = parsePlainTextPaper(["Recall", "Results", [
      "E: Wilks’ Λ = .95, F(4, 436) = 2.304, p = .016, η²p = .023.",
      "F: Wilks’ Λ = .95, F(4, 436) = 2.304, p < .02, η²p = .027.",
      "G: Wilks’ Λ = .957, F(4, 436) = 2.304, p = .048, and F(4, 436) = 2.304, p = .04.",
      "H: Wilks’ Λ = .900, F(4, 436) = 2.304, p = .000, η²p = .051.",
    ].join(" ")].join("\n"));
    const mv = (await run(true, true, "Verify the key claims of this paper.", more)).report!.verdicts.filter((x) => x.claim_id.startsWith("C"));
    for (const x of mv.filter((v) => /^[EFH]:/.test(v.claim))) assert.doesNotMatch(x.rationale, /printed F is the number that disagrees/, `${x.claim_id} ${x.rationale}`);
    const g2 = mv.filter((x) => /^G:/.test(x.claim))[1]!;
    assert.doesNotMatch(g2.rationale, /Wilks/, g2.rationale);
    const h = mv.find((x) => /^H:/.test(x.claim) && !/eta/.test(x.checks ?? ""))!;
    assert.match(h.rationale, /cannot be exactly 0.*“Wilks’ Λ = \.900”, which F is converted from; which printed number is wrong needs reading/, h.rationale);
    // Codex round 4: the same two-result sentence in two sections; η² after a semicolon; p = .000 whose F is far off.
    const twice = "Wilks’ Λ = .9300, F(2, 100) = 2.00, p = .027, and Wilks’ Λ = .9615, F(2, 100) = 2.00, p = .027.";
    const r4 = parsePlainTextPaper(["Recall", "Results", twice, "Discussion", twice, "Notes", "I: Wilks’ Λ = .9300, F(2, 100) = 2.00, p = .027; partial η² = .038. J: Wilks’ Λ = .8000, F(2, 100) = 2.00, p = .000."].join("\n"));
    const v4 = (await run(true, true, "Verify the key claims of this paper.", r4)).report!.verdicts.filter((x) => x.claim_id.startsWith("C"));
    const blamed = v4.filter((x) => /printed F is the number that disagrees/.test(x.rationale));
    assert.equal(blamed.length, 2, "the first result of the sentence, in each section");
    assert.ok(blamed.every((x) => /If the design has \d outcomes?/.test(x.rationale) && /Λ = \.9300/.test(x.rationale) && !/^I:/.test(x.claim)), JSON.stringify(blamed.map((x) => [x.claim_id, x.rationale])));
    const j = v4.find((x) => /^I:.*J:/.test(x.claim) || /J: Wilks/.test(x.claim))!;
    const jv = v4.filter((x) => /p = \.000/.test(x.checks ?? x.claim));
    for (const x of jv) for (const t of [x.rationale, ...x.evidence]) assert.doesNotMatch(t, /changes significance|needs more decimals/, t);
    assert.ok(j);
    const zz = parsePlainTextPaper(["Recall", "Results", "The effect was z = 2.8, p = .00."].join("\n"));
    const zr = (await run(true, true, "Verify the key claims of this paper.", zz)).report!;
    assert.match(zr.verdicts.find((x) => x.claim_id === "C1")!.rationale, /is consistent, allowing for rounding of the printed statistic, with \.00/);
    assert.match(zr.summary, /the printed statistic allows a p that rounds to it/);
    const zero = parsePlainTextPaper(["Recall", "Results", "The effect was F(2, 120) = 6.00, p = .00."].join("\n"));
    const z = (await run(true, true, "Verify the key claims of this paper.", zero)).report!.verdicts.find((x) => x.claim_id === "C1")!;
    assert.match(z.rationale, /needs more decimals, such as p = 0\.003/, z.rationale);
    assert.doesNotMatch(z.rationale, /p < \.001/, z.rationale);
  }],
  ["rule-based check: a p printed as 0 that its statistic rounds to is a reporting error, not numbers that disagree", async () => {
    const paper = parsePlainTextPaper(["Recall", "Results", "The effect was large, F(2, 120) = 10.00, p = .000."].join("\n"));
    const { report, res } = await run(true, true, "Verify the key claims of this paper.", paper);
    const c1 = report!.verdicts.find((x) => x.claim_id === "C1")!;
    assert.equal(c1.status, "contradicted");
    assert.equal(c1.checks, undefined, "no checks label, so the page does not show it as numbers that disagree");
    assert.match(report!.summary, /1 p value is printed as exactly 0, a reporting error, though the printed statistic allows a p that rounds to it \(C1\)/);
    assert.match(c1.rationale, /APA style writes p < \.001/);
    assert.doesNotMatch(report!.summary + res.answer, /disagree/);
    assert.match(res.answer, /1 is contradicted \(C1\)/);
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
  ["/statistics/mcp serves the statistics checks to any origin, and /mcp does not offer them", async () => {
    const post = (path: string, method: string, params: unknown) => worker.fetch(new Request(new URL(path, MCP_ORIGIN), { method: "POST", headers: { Host: new URL(MCP_URL).host, Origin: "https://another-site.example", "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 3, method, params }) }), {}, ctx);
    const names = async (path: string) => [...(await (await post(path, "tools/list", {})).text()).matchAll(/"name":"([a-z_]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(await names("/statistics/mcp"), ["check_p_value", "check_percentage", "check_ratio_ci", "grim_check"]);
    assert.ok(!(await names("/mcp")).includes("check_p_value"));
    const call = async (name: string, args: unknown) => {
      const res = await post("/statistics/mcp", "tools/call", { name, arguments: args });
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
      return (await res.text()).replaceAll('\\"', '"');
    };
    const p = await call("check_p_value", { test: "t", value: "1.301", df1: 149, reported_p: "0.044", comparator: "=" });
    assert.match(p, /"consistent":false/, p);
    assert.match(p, /"recomputedP":0\.195/, p);
    assert.match(await call("grim_check", { mean: "20.45", n: 30 }), /impossible for n = 30/);
    assert.match(await call("check_percentage", { count: 41, total: 60, reported_percent: "73.2" }), /"consistent":false/);
    assert.match(await call("check_ratio_ci", { ratio: "1.90", ci_lower: "1.14", ci_upper: "3.16", reported_p: ".014" }), /"status":"consistent"/);
    // Out-of-range or malformed numbers fail closed.
    for (const args of [{ test: "t", value: "abc", df1: 10, reported_p: ".05", comparator: "=" }, { test: "t", value: "2", reported_p: ".05", comparator: "=" }, { test: "chi2", value: "2", df1: 1e12, reported_p: ".05", comparator: "=" }, { test: "t", value: "1".repeat(100), df1: 10, reported_p: ".05", comparator: "=" }])
      assert.match(await call("check_p_value", args), /"isError":true|"error":/, JSON.stringify(args).slice(0, 80));
  }],
  ["a browser opening the server's address gets a page, an MCP client still gets JSON-RPC", async () => {
    for (const path of ["/", "/mcp"]) {
      const res = await worker.fetch(new Request(new URL(path, MCP_ORIGIN), { headers: { Accept: "text/html,application/xhtml+xml" } }), {}, ctx);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("Content-Type")!, /^text\/html/);
      assert.match(res.headers.get("Content-Security-Policy")!, /default-src 'none'/);
      const html = await res.text();
      for (const tool of ["check_effect_size", "check_eta_squared", "check_cramers_v", "power_t_test", "check_p_value", "check_ratio_ci"]) assert.ok(html.includes(tool), tool);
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
