// Whole runs of the published network on "does the code do what the paper says?": lead, code_checker
// and its two readers through the real router, against a fake model API that answers by agent. How
// many requests a run sends matters as much as its answer: a free model gives 50 a day.
// The paper, the script and the rows are invented.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { AgentRuntime, OpenAICompatibleRouter, loadNetwork, loadSite, resolveLimits, type ChatMessage, type JsonObject, type LoadedNetwork, type RuntimeEvent } from "../../../packages/core/src/index.ts";
import { buildPack, compareTexts, createVerifierActions, parsePlainTextPaper, VERIFIER_ACTIONS, type PaperDocument, type PublishedReport } from "../../../packages/core/src/verifier/index.ts";
import { answerParts } from "../src/lib/answer-parts.ts";
import { liveReadings } from "../src/lib/live-checks.ts";
import { deriveTrace, groupOfTool } from "../src/lib/trace.ts";

const PAGE = "https://page.example";
const PUBLIC = new URL("../public/", import.meta.url);
const files = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url === `${PAGE}/links.json`) return new Response(JSON.stringify({ version: 1, networks: { paper_verifier: {} } }));
  return url.startsWith(`${PAGE}/`) ? new Response(await readFile(new URL(url.slice(PAGE.length + 1), PUBLIC), "utf8")) : new Response("", { status: 404 });
}) as typeof fetch;
const site = await loadSite(`${PAGE}/`, files);
const network = await loadNetwork(site, "paper_verifier", { fetch: files, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });

const QUESTION = "Ask the Evidence & Code Verifier one thing: does the attached code do what this paper says was done? List every difference, each with the file, the line number and the paper's sentence.";
const PAPER: PaperDocument = {
  ...parsePlainTextPaper(
    [
      "Snails on two walls",
      "Methods",
      "Snails lighter than 3 g were left out.", // S1
      "Speed was compared between the walls with a Wilcoxon rank-sum test.", // S2
      "Two observers timed every snail.", // S3
      "Results",
      "Snails on the north wall were faster, p = .02.", // S4
    ].join("\n"),
  ),
  code: [{ path: "snails.R", language: "r", content: ['d <- read.csv("snails.csv")', "d <- d[d$mass > 5, ]", "d$speed <- log(d$speed)", "t.test(speed ~ wall, data = d)"].join("\n") }],
};
const PACK = buildPack(PAPER);
const ROWS = {
  code_reader: [
    "A2 | d$mass > 5 | S1 | lighter than 3 g | the code keeps snails over 5, the paper says 3 g | DIFFERENT",
    "A3 | log(d$speed) | - | - | speed is log-transformed and no sentence says so | NOT_IN_PAPER",
    "A4 | t.test(speed ~ wall | S2 | Wilcoxon rank-sum test | the code runs a t test, the paper names a Wilcoxon test | DIFFERENT",
  ].join("\n"),
  methods_reader: [
    "S1 | lighter than 3 g | A2 | d$mass > 5 | the code keeps snails over 5, the paper says 3 g | DIFFERENT",
    "S2 | Wilcoxon rank-sum test | A4 | t.test(speed ~ wall | the code runs a t test, the paper names a Wilcoxon test | DIFFERENT",
    "S3 | Two observers timed every snail | - | - | no line reads two timings | NOT_IN_CODE",
  ].join("\n"),
};
const EXPECTED = compareTexts({ code_to_paper: ROWS.code_reader, paper_to_code: ROWS.methods_reader }, PACK);

interface Sent {
  agent: string;
  body: { messages: ChatMessage[]; tools?: Array<{ function: { name: string } }>; max_tokens?: number };
}
type Reply = { text?: string; call?: [tool: string, args: JsonObject]; finish?: string; status?: number };

const agentOf = (messages: ChatMessage[], net: LoadedNetwork) => {
  const system = String(messages[0]!.content);
  return net.definition.tools.find((a) => "instructions" in a && system.startsWith(a.instructions.replace(/\{\w+\}/g, "Paper & Pipeline Verifier").slice(0, 60)))!.name;
};
const lastTool = (messages: ChatMessage[]) => messages.findLast((m) => m.role === "tool")?.content;

/** One run. `model` answers for an agent; without a reply of its own the lead calls code_checker and the readers write their rows. */
async function run(model: (agent: string, sent: Sent, all: Sent[]) => Reply | undefined | Promise<Reply | undefined>, o: { paper?: PaperDocument; elsewhere?: boolean } = {}) {
  const sent: Sent[] = [];
  const events: RuntimeEvent[] = [];
  const reports: PublishedReport[] = [];
  let open = 0;
  let mostOpen = 0;
  const fetchModel = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init!.body)) as Sent["body"];
    const s: Sent = { agent: agentOf(body.messages, network), body };
    sent.push(s);
    mostOpen = Math.max(mostOpen, ++open);
    try {
      const { text, call, finish, status } = (await model(s.agent, s, sent)) ?? (s.agent in ROWS ? { text: ROWS[s.agent as keyof typeof ROWS] } : { call: ["code_checker", { question: QUESTION }] as [string, JsonObject] });
      if (status) return new Response(JSON.stringify({ error: { message: "refused" } }), { status });
      const delta = call ? { tool_calls: [{ index: 0, id: `c${sent.length}`, type: "function", function: { name: call[0], arguments: JSON.stringify(call[1]) } }] } : { content: text };
      const chunks = [{ choices: [{ delta }] }, { choices: [{ delta: {}, finish_reason: finish ?? (call ? "tool_calls" : "stop") }] }];
      return new Response(`${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
    } finally {
      open--;
    }
  }) as typeof fetch;
  const paper = o.paper ?? PAPER;
  const runtime = new AgentRuntime({
    pageOrigin: o.elsewhere ? "https://other.example" : PAGE,
    router: new OpenAICompatibleRouter({ mode: "byok", provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "nvidia/nemotron-3.5-super-vl:free", apiKey: "k" }, { fetch: fetchModel }),
    consent: { request: async (r) => assert.fail(`asked: ${r.purpose}`) },
    limits: resolveLimits(),
    actions: o.elsewhere ? [] : createVerifierActions({ origin: PAGE, getPaper: () => paper, onReport: (r) => reports.push(r), fetch: files }),
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: [],
    fetch: files,
    codedTools: { run: async () => assert.fail("no statistics tool is needed") },
    onEvent: (e) => events.push(e),
  });
  const res = await runtime.run({ network, input: QUESTION });
  return { res, sent, events, reports, mostOpen: () => mostOpen, agents: sent.map((s) => s.agent) };
}

test("the manifest lists the page's actions with the effects they have", () => {
  const actions = createVerifierActions({ origin: PAGE, getPaper: () => null, onReport: () => {} });
  const { agentTools, effects } = site.manifest.actions!;
  assert.deepEqual([...agentTools].sort(), actions.map((a) => a.name).sort());
  for (const effect of ["read", "reversible", "irreversible"] as const) assert.deepEqual([...effects![effect]!].sort(), actions.filter((a) => a.effect === effect).map((a) => a.name).sort());
  for (const a of actions) assert.ok(groupOfTool(`website_${a.name}`), `${a.name} belongs to a node of the agent graph`);
});

test("the question that names the Evidence & Code Verifier takes three requests, two of them at once", async () => {
  // Neither reader is answered before both have asked; one after the other would wait here for good.
  let arrive!: () => void;
  const both = new Promise<void>((resolve) => (arrive = resolve));
  const r = await run(async (agent, _s, all) => {
    if (agent in ROWS) {
      if (all.filter((s) => s.agent in ROWS).length === 2) arrive();
      await both;
    }
    return undefined;
  });
  assert.equal(r.res.status, "completed", r.res.error?.message);
  assert.deepEqual([...r.agents].sort(), ["code_reader", "methods_reader", "verification_lead"]);
  assert.equal(r.agents[0], "verification_lead");
  assert.equal(r.mostOpen(), 2);
  assert.equal(r.res.answer, EXPECTED.answer);
  assert.match(r.res.answer, /snails\.R line 2: .*\n.*d\$mass > 5.*\n.*Methods: “Snails lighter than 3 g were left out\.”/);
  assert.match(r.res.answer, /snails\.R line 4/);
  assert.deepEqual(r.reports, [EXPECTED.report]);
  // The page folds the list, which the report repeats, and nothing else.
  const parts = answerParts(r.res.answer!, r.events)!;
  assert.equal([parts.before, parts.listed, parts.after].join("\n\n"), r.res.answer);
  assert.match(parts.before, /^2 differences found between the code and the paper, [^\n]*\.$/);
  assert.match(parts.listed, /^\*\*The code differs from the paper\*\*\n\n1\. snails\.R line 2: /);
  assert.match(parts.after, /^\d+ steps? \S+ read as the same in both\..*not a confirmed match\.$/);
  assert.equal(answerParts(`In short: ${r.res.answer}`, r.events), null, "a model's own words stay whole");
  assert.equal(answerParts(r.res.answer!, []), null);
  // An answer whose last paragraph is not the one about what was not compared: nothing is folded.
  const split = r.res.answer!.replace(/(read as the same in both\.)/, "\n\n$1");
  assert.equal(answerParts(split, r.events.map((e) => (e.type === "tool.completed" && e.tool === "website_report_code_comparison" ? ({ ...e, result: split } as RuntimeEvent) : e))), null);
  const later = r.events.findLast((e) => e.type === "tool.completed" && e.tool === "website_report_code_comparison")!;
  assert.equal(answerParts(r.res.answer!, [...r.events, { ...later, result: "Another comparison, whose report took its place." } as RuntimeEvent]), null);

  const [lead, ...readers] = r.sent;
  assert.ok(lead!.body.tools!.some((t) => t.function.name === "code_checker"));
  assert.ok(!JSON.stringify(lead!.body.messages).includes("reasoning effort"), "only the readers think less");
  for (const { agent, body } of readers) {
    assert.equal(body.tools, undefined, "a reader has nothing to call, so it cannot spend a second request");
    assert.equal(body.max_tokens, 7000);
    const user = String(body.messages.at(-1)!.content);
    assert.ok(user.startsWith(QUESTION), user.slice(0, 200));
    assert.ok(user.includes(PACK.text));
    assert.match(user, agent === "code_reader" ? /go through the code from the first line to the last and write the rows\.\n\n\{reasoning effort: efficient\}$/ : /go through the sentences from S1 to the last and write the rows\.\n\n\{reasoning effort: efficient\}$/);
  }

  const trace = deriveTrace(r.events, network);
  for (const a of ["verification_lead", "code_checker", "code_reader", "methods_reader"]) assert.equal(trace.nodes.get(`agent:${a}`)?.status, "done", a);
  assert.equal(trace.nodes.get("tool:report")?.status, "done");
  assert.deepEqual(liveReadings(r.events, network).sort((a, b) => a.agent.localeCompare(b.agent)), ["code_reader", "methods_reader"].map((agent) => ({ agent, rows: 3, checked: "3 comparisons kept", state: "done" })));
});

test("a lead that sends the question to the verifier still gets the comparison", async () => {
  const r = await run((agent, s) => {
    if (agent === "verification_lead") return lastTool(s.body.messages) === undefined ? { call: ["evidence_verifier", { claims: QUESTION }] } : { text: lastTool(s.body.messages)! };
    if (agent === "evidence_verifier") return lastTool(s.body.messages) === undefined ? { call: ["code_checker", { question: QUESTION }] } : { text: lastTool(s.body.messages)! };
    return undefined;
  });
  assert.equal(r.res.status, "completed", r.res.error?.message);
  assert.deepEqual(r.agents.slice(0, 2), ["verification_lead", "evidence_verifier"]);
  assert.deepEqual(r.agents.slice(2, 4).sort(), ["code_reader", "methods_reader"]);
  assert.deepEqual(r.agents.slice(4), ["evidence_verifier", "verification_lead"]);
  assert.equal(r.res.answer, EXPECTED.answer);
  assert.deepEqual(r.reports, [EXPECTED.report]);
});

test("one reader that fails leaves the other's findings and is named", async () => {
  const r = await run((agent) => (agent === "methods_reader" ? { status: 400 } : undefined));
  assert.equal(r.res.status, "completed", r.res.error?.message);
  assert.equal(r.sent.length, 3);
  assert.equal(r.res.answer, compareTexts({ code_to_paper: ROWS.code_reader }, PACK).answer);
  assert.match(r.res.answer, /The reading from the paper to the code gave no result that could be used/);
  const parts = answerParts(r.res.answer!, r.events)!;
  assert.match(parts.before, /gave no result that could be used/, "what is missing is not folded away");
  // It once showed as finished while the other reader still worked.
  const readings = liveReadings(r.events, network);
  assert.deepEqual(Object.fromEntries(readings.map((x) => [x.agent, x.state])), { code_reader: "done", methods_reader: "failed" });
  // The page says what stopped it; the answer only says that it is missing.
  assert.deepEqual(Object.fromEntries(readings.map((x) => [x.agent, /refused/.test(x.why ?? "")])), { code_reader: false, methods_reader: true });
  assert.equal(r.reports.length, 1);
});

test("two readers that fail are not reported as no difference", async () => {
  const r = await run((agent) => (agent in ROWS ? { status: 400 } : undefined));
  assert.equal(r.sent.length, 3);
  assert.match(r.res.answer, /refused/, "the visitor reads why");
  assert.match(r.res.answer, /The comparison did not finish/);
  assert.equal(r.reports.length, 0);
});

test("a reader cut off at its output limit keeps its complete rows", async () => {
  const cut = `${ROWS.code_reader.split("\n").slice(0, 2).join("\n")}\nA4 | t.test(speed`;
  const r = await run((agent) => (agent === "code_reader" ? { text: cut, finish: "length" } : undefined));
  assert.equal(r.sent.length, 3);
  assert.equal(r.res.answer, compareTexts({ code_to_paper: cut.slice(0, cut.lastIndexOf("\n")), paper_to_code: ROWS.methods_reader }, PACK, ["code_to_paper"]).answer);
  assert.match(r.res.answer, /The reading from the code to the paper stopped at the model's output limit/);
  assert.match(r.reports[0]!.summary, /stopped at the model's output limit/);
  assert.match(answerParts(r.res.answer!, r.events)!.before, /stopped at the model's output limit/);
});

test("without attached code the lead's request is the only one", async () => {
  const { code: _, ...paper } = PAPER;
  const r = await run(() => undefined, { paper });
  assert.equal(r.res.status, "completed", r.res.error?.message);
  assert.deepEqual(r.agents, ["verification_lead"]);
  assert.match(r.res.answer, /No analysis code is attached to this paper/);
  assert.equal(r.reports.length, 0);
});

test("on another site, where the page's actions are missing, the agents say so instead of guessing", async () => {
  const elsewhere = "The code can be compared with the paper only on the verifier's own page.";
  const r = await run((agent) => (agent in ROWS ? { text: "NO TEXT" } : agent === "code_checker" ? { text: elsewhere } : undefined), { elsewhere: true });
  assert.equal(r.res.answer, elsewhere);
  assert.deepEqual([...r.agents].sort(), ["code_checker", "code_reader", "methods_reader", "verification_lead"]);
  assert.match(String(r.sent.find((s) => s.agent === "code_checker")!.body.messages.at(-1)!.content), /NO TEXT/);
  assert.equal(r.reports.length, 0);
});
