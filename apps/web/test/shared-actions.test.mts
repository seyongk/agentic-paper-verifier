// The read-only actions another site shares with this page (its `actions.bridge`, protocol
// nsdeploy-actions-v1): the client over a fake frame, what the engine offers a peer's agents and
// what it asks the visitor, and the sample question to Replication Desk without a key.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  AgentRuntime, ScriptedRouter, SharedActionsClient, loadNetwork, loadSite, resolveLimits, validateNetworkDefinition,
  type BridgeOpener, type ConsentRequest, type JsonValue, type LoadedNetwork, type ModelRequest, type RuntimeEvent, type SharedActionsRunner, type SiteActionDefinition,
} from "../../../packages/core/src/index.ts";
import { checkReportedP, createVerifierActions, findReportedTests, VERIFIER_ACTIONS, type PaperDocument } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../src/demo/paper.ts";
import { REAL_PAPER } from "../src/demo/real-paper.ts";
import { besideF } from "../src/demo/rules.ts";
import { createDemoPolicy } from "../src/demo/script.ts";
import { agreedP } from "../src/demo/second-opinion.ts";
import { RECORDED_PAPER } from "../src/demo/recorded.ts";
import { sampleQuestions, sharedCost } from "../src/lib/samples.ts";
import { deriveTrace, logRows, netKey } from "../src/lib/trace.ts";

const DESK = "https://desk.example";
const BRIDGE = `${DESK}/bridge/action-bridge.html`;
const never = new AbortController().signal;

/** A bridge page behind a message channel: `answer` returns the reply to one request, or undefined to stay silent. */
function fakeBridge(answer: (m: Record<string, unknown>) => unknown) {
  const seen: Array<Record<string, unknown>> = [];
  const state = { opened: 0, closed: 0 };
  const open: BridgeOpener = async () => {
    state.opened++;
    const { port1, port2 } = new MessageChannel();
    port2.onmessage = ({ data }) => {
      seen.push(data);
      const reply = answer(data);
      if (reply !== undefined) port2.postMessage(reply);
    };
    return { port: port1, close: () => (state.closed++, port1.close(), port2.close()) };
  };
  return { open, seen, state };
}
const action = (name: string, extra: Record<string, unknown> = {}) => ({ name, description: `Runs ${name}.`, inputSchema: { type: "object", properties: {} }, effect: "read", availability: "bridge", ...extra });

test("only read actions that need no window are listed", async () => {
  const b = fakeBridge((m) => ({
    id: m["id"],
    ok: true,
    value: [
      action("check_passage"),
      action("add_paper", { effect: "reversible" }),
      action("delete_paper", { effect: "irreversible" }),
      action("open_paper", { availability: "website" }),
      action("no_schema", { inputSchema: null }),
      action("bad name; drop"),
      action("check_passage", { description: "A second one of the same name." }),
      "text",
      action("long", { description: "x".repeat(5_000) }),
    ],
  }));
  const listed = await new SharedActionsClient(b.open).list(BRIDGE, never);
  assert.deepEqual(listed.map((a) => a.name), ["check_passage", "long"]);
  assert.equal(listed[0]!.description, "Runs check_passage.");
  assert.equal(listed[1]!.description.length, 2_000);
  assert.deepEqual(b.seen.map((m) => m["type"]), ["catalog"]);
  assert.deepEqual(b.state, { opened: 1, closed: 1 });
  await assert.rejects(new SharedActionsClient(fakeBridge((m) => ({ id: m["id"], ok: true, value: { a: 1 } })).open).list(BRIDGE, never), /not in the expected form/);
});

test("a call sends its arguments and no private context, and drops the private context that comes back", async () => {
  const b = fakeBridge((m) => ({ id: m["id"], ok: true, value: { p: 0.0401, sly_data: { token: "s3cret" } } }));
  const value = await new SharedActionsClient(b.open).run({ bridgeUrl: BRIDGE, name: "check_passage", args: { text: "t(58) = 2.10" }, requestId: "r1", signal: never });
  assert.deepEqual(value, { p: 0.0401 });
  assert.deepEqual(b.seen, [{ id: 1, type: "execute", name: "check_passage", args: { text: "t(58) = 2.10" }, requestId: "r1", slyData: {} }]);
  assert.deepEqual(b.state, { opened: 1, closed: 1 });
});

test("a bridge that fails, stays silent, or answers with something else ends in an error and a closed frame", async () => {
  const cyclic: Record<string, unknown> = {};
  cyclic["self"] = cyclic;
  const run = (b: ReturnType<typeof fakeBridge>, options = {}) => new SharedActionsClient(b.open, options).run({ bridgeUrl: BRIDGE, name: "a", args: {}, requestId: "r", signal: never });
  for (const [answer, want] of [
    [(m) => ({ id: m["id"], ok: false, error: "Too long." }), /^Too long\.$/],
    [(m) => ({ id: m["id"], ok: false }), /reported an error/],
    [(m) => ({ id: m["id"], ok: true, value: cyclic }), /not JSON/],
    [(m) => ({ id: m["id"], ok: true, value: "x".repeat(100_001) }), /longer than 100000 characters/],
    // An answer to no request of ours is not taken for ours.
    [() => ({ id: 7, ok: true, value: "other" }), /did not answer within/],
    [() => undefined, /did not answer within/],
  ] as Array<[(m: Record<string, unknown>) => unknown, RegExp]>) {
    const b = fakeBridge(answer);
    await assert.rejects(run(b, { callMs: 60 }), (e: Error & { code?: string }) => want.test(e.message) && e.code === "tool_error", String(want));
    assert.equal(b.state.closed, 1, `frame left open: ${want}`);
  }
  let aborted = false;
  const stuck: BridgeOpener = (_url, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => ((aborted = true), reject(signal.reason))));
  await assert.rejects(new SharedActionsClient(stuck, { connectMs: 40 }).list(BRIDGE, never), /action page did not answer within/);
  assert.ok(aborted, "the opener is told to drop its frame");
  const stop = new AbortController();
  const running = new SharedActionsClient(fakeBridge(() => undefined).open).run({ bridgeUrl: BRIDGE, name: "a", args: {}, requestId: "r", signal: stop.signal });
  setTimeout(() => stop.abort(new Error("Stopped by the visitor.")), 10);
  await assert.rejects(running, /Stopped by the visitor/);
});

// Seen on 2026-12-26: one load of Replication Desk's page hung for the whole 10 s, between loads that answered within a second.
test("a page that hangs once is tried in a second frame, and the first is dropped", async () => {
  const b = fakeBridge((m) => ({ id: m["id"], ok: true, value: [action("check_passage")] }));
  const dropped: number[] = [];
  let opened = 0;
  const hangs = (first: number): BridgeOpener => (url, signal) => {
    const n = ++opened;
    return n <= first ? new Promise((_, reject) => signal.addEventListener("abort", () => (dropped.push(n), reject(signal.reason)))) : b.open(url, signal);
  };
  const listed = await new SharedActionsClient(hangs(1), { connectMs: 200 }).list(BRIDGE, never);
  assert.deepEqual([listed.length, opened, dropped, b.state], [1, 2, [1], { opened: 1, closed: 1 }]);
  opened = dropped.length = 0;
  await assert.rejects(new SharedActionsClient(hangs(2), { connectMs: 100 }).list(BRIDGE, never), /action page did not answer within/);
  assert.deepEqual([opened, dropped], [2, [1, 2]], "no third frame, and both are closed");
  // A slow first page that answers after all is used, and the second frame is closed.
  const slow = fakeBridge((m) => ({ id: m["id"], ok: true, value: [] }));
  let turn = 0;
  const late: BridgeOpener = async (url, signal) => (await new Promise((r) => setTimeout(r, ++turn === 1 ? 60 : 80)), slow.open(url, signal));
  await new SharedActionsClient(late, { connectMs: 100 }).list(BRIDGE, never);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([slow.state, slow.seen.length], [{ opened: 2, closed: 2 }, 1], "asked once");
  // Stopped while connecting: a page that answers all the same is closed and asked nothing.
  const stop = new AbortController();
  const after = fakeBridge(() => undefined);
  const stopped = new SharedActionsClient(async (url, signal) => (await new Promise((r) => setTimeout(r, 30)), after.open(url, signal))).list(BRIDGE, stop.signal);
  stop.abort(new Error("Stopped by the visitor."));
  await assert.rejects(stopped, /Stopped by the visitor/);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual([after.state, after.seen.length], [{ opened: 1, closed: 1 }, 0]);
  // A refusal is not a silence: it ends the call at once.
  opened = 0;
  await assert.rejects(new SharedActionsClient(() => (opened++, Promise.reject(new Error("A site does not frame its own action page.")))).list(BRIDGE, never), /does not frame/);
  assert.equal(opened, 1);
});

// --- The engine: a page whose one agent asks a desk network on another site ---

const PAGE = "https://page.example";
const desk = (over: Record<string, unknown> = {}, tools: unknown[] = ["website_check_passage", "website_get_state"]) => ({
  "agent-manifest.json": { networks: [{ name: "desk", front_man: "clerk", hocon: "./desk.network.json" }], actions: { version: 1, bridge: "./bridge/action-bridge.html", agentTools: ["check_passage", "get_state"], ...over } },
  "desk.network.json": { tools: [{ name: "clerk", function: { description: "Checks.", parameters: { type: "object", properties: { inquiry: { type: "string" } } } }, instructions: "You are the clerk.", tools }] },
});
const serve = (base: string, files: Record<string, unknown>) =>
  (async (input: RequestInfo | URL) => {
    const f = files[String(input).replace(`${base}/`, "")];
    return f ? Response.json(f) : new Response("not found", { status: 404 });
  }) as typeof fetch;
function page(): LoadedNetwork {
  const r = validateNetworkDefinition({ tools: [{ name: "host", function: { description: "Host." }, instructions: "You are the host.", tools: [`${DESK}/desk`] }] }, { frontMan: "host" });
  return { name: "page", siteBase: `${PAGE}/`, origin: PAGE, definitionUrl: `${PAGE}/x.json`, definition: r.value!, frontMan: "host", agents: new Map(r.value!.tools.map((a) => [a.name, a])), links: {} };
}
const ownAction: SiteActionDefinition = { name: "check_passage", origin: PAGE, description: "The page's own.", inputSchema: { type: "object", properties: {} }, effect: "read", handler: async () => assert.fail("the page's own action ran for a peer") } as unknown as SiteActionDefinition;

interface Setup {
  files?: Record<string, unknown>;
  shared?: Partial<SharedActionsRunner> | null;
  asks?: string[];
  approve?: (r: ConsentRequest, n: number) => { approved: boolean; scope: "once" | "session" };
  limits?: Parameters<typeof resolveLimits>[0];
  onRequest?: (r: ModelRequest) => void;
}
async function ask({ files = desk(), shared = {}, asks = ["first"], approve = () => ({ approved: true, scope: "once" }), limits = {}, onRequest }: Setup = {}) {
  const events: RuntimeEvent[] = [];
  const consents: ConsentRequest[] = [];
  const offered: Record<string, string[]> = {};
  const runs: Array<{ name: string; args: JsonValue; bridgeUrl: string }> = [];
  const lists: string[] = [];
  const runner: SharedActionsRunner = {
    list: async (url) => (lists.push(url), ["check_passage", "get_state", "unlisted"].map((name) => ({ name, description: name, inputSchema: { type: "object", properties: { text: { type: "string" } }, required: name === "check_passage" ? ["text"] : [] } }))),
    run: async (r) => (runs.push({ name: r.name, args: r.args, bridgeUrl: r.bridgeUrl }), { ok: true, got: r.args }),
    ...shared,
  };
  const router = new ScriptedRouter(
    (req: ModelRequest) => {
      onRequest?.(req);
      const host = String((req.messages[0] as { content: string }).content).includes("You are the host.");
      offered[host ? "host" : "clerk"] = (req.tools ?? []).map((t) => t.function.name);
      const done = req.messages.filter((m) => m.role === "tool");
      const last = done.at(-1)?.content ?? "";
      if (host) return done.length < asks.length ? { toolCalls: [{ id: `h${done.length}`, name: "desk", arguments: { inquiry: asks[done.length]! } }] } : { text: `host: ${last}` };
      if (done.length || !offered["clerk"]!.includes("website_check_passage")) return { text: `clerk: ${last || "no tools"}` };
      return { toolCalls: [{ id: "c1", name: "website_check_passage", arguments: { text: String((req.messages.at(-1) as { content: string }).content) } }] };
    },
    { thinkMs: 0, chunkDelayMs: 0 },
  );
  const runtime = new AgentRuntime({
    pageOrigin: PAGE,
    router,
    consent: { request: async (r) => (consents.push(r), approve(r, consents.length)) },
    limits: resolveLimits(limits),
    actions: [ownAction],
    peerPolicy: { mode: "open" },
    fetch: serve(DESK, files),
    ...(shared === null ? {} : { sharedActions: runner }),
    onEvent: (e) => events.push(e),
  });
  const res = await runtime.run({ network: page(), input: "go" });
  return { res, events, consents, offered, runs, lists };
}

test("a peer's agents get the actions its site shares and its manifest offers; the page's agents do not", async () => {
  const r = await ask();
  assert.equal(r.res.status, "completed", r.res.error);
  assert.deepEqual(r.offered["host"], ["desk"]);
  assert.deepEqual(r.offered["clerk"], ["website_check_passage", "website_get_state"]);
  assert.deepEqual(r.runs, [{ name: "check_passage", args: { text: "first" }, bridgeUrl: BRIDGE }]);
  assert.match(r.res.answer, /"got":\{"text":"first"\}/);
  const shared = r.events.find((e) => e.type === "network.shared");
  assert.deepEqual(shared?.type === "network.shared" && shared.actions, ["check_passage", "get_state"]);
  assert.equal(r.consents.length, 1, "loading the site covers its own tools in the same request");
  assert.deepEqual(r.consents[0]!.detail, { url: `${DESK}/desk`, network: "desk", request: "first" });
  const call = r.events.find((e) => e.type === "tool.called" && e.ref.agent === "clerk");
  assert.equal(call?.type === "tool.called" && call.kind, "shared_action");
});

test("a network that names no website action gives each of its agents what its site shares", async () => {
  assert.deepEqual((await ask({ files: desk({}, []) })).offered["clerk"], ["website_check_passage", "website_get_state"]);
  assert.deepEqual((await ask({ files: desk({}, ["website_get_state"]) })).offered["clerk"], ["website_get_state"]);
});

test("each new request to another site's network is shown and asked about", async () => {
  const twice = await ask({ asks: ["first", "second"] });
  assert.deepEqual(twice.consents.map((c) => (c.detail as { request: string }).request), ["first", "second"]);
  assert.equal(twice.lists.length, 1);
  const visit = await ask({ asks: ["first", "second"], approve: () => ({ approved: true, scope: "session" }) });
  assert.equal(visit.consents.length, 1);
  assert.equal(visit.runs.length, 2);
  const refused = await ask({ asks: ["first", "second"], approve: (_r, n) => ({ approved: n === 1, scope: "once" }) });
  assert.deepEqual(refused.runs.map((x) => x.args), [{ text: "first" }]);
  assert.match(refused.res.answer, /declined/);
  // Also one that shares no tools: before, its second request went out without a question.
  assert.equal((await ask({ files: desk({ bridge: undefined }), asks: ["first", "second"] })).consents.length, 2);
});

test("a declined site is neither loaded nor framed", async () => {
  const r = await ask({ approve: () => ({ approved: false, scope: "once" }) });
  assert.deepEqual([r.lists, r.runs, r.offered["clerk"]], [[], [], undefined]);
});

test("without a usable bridge the peer still runs, and its agent is told", async () => {
  for (const setup of [
    { shared: null },
    { shared: { list: async () => Promise.reject(new Error("no answer")) } },
    { files: desk({ bridge: "https://elsewhere.example/bridge.html" }) },
    { files: desk({ bridge: `blob:${DESK}/0f0e0d0c` }) },
    { files: desk({ bridge: "https://user:pass@desk.example/bridge.html" }) },
    { files: desk({ version: 2 }) },
    { files: desk({ agentTools: "check_passage" }) },
    { files: desk({ agentTools: ["other"] }) },
  ] as Setup[]) {
    const r = await ask(setup);
    assert.equal(r.res.status, "completed");
    assert.match(r.res.answer, /clerk: no tools/);
    assert.equal(r.runs.length, 0);
  }
  const broken = await ask({ shared: { list: async () => Promise.reject(new Error("no answer")) } });
  assert.ok(broken.events.some((e) => e.type === "tool.failed" && e.tool === `Shared tools of ${DESK}`));
});

test("arguments that do not fit the shared schema are not sent, and a run counts as a remote call", async () => {
  const shared = { list: async () => [{ name: "check_passage", description: "", inputSchema: { type: "object", properties: { text: { type: "string", maxLength: 3 } }, required: ["text"] } }] };
  const r = await ask({ shared });
  assert.equal(r.runs.length, 0);
  assert.match(r.res.answer, /invalid arguments/);
  const capped = await ask({ limits: { maxRemoteCalls: 1 } });
  assert.equal(capped.runs.length, 0, "loading the network was the one call allowed");
});

// --- The sample question to Replication Desk, without a key ---

const SITE = "http://localhost:5173";
const REP = "https://replication-desk.pages.dev";
const PUBLIC = new URL("../public/", import.meta.url);
const QUESTION = "Ask Replication Desk for a second opinion on t(58) = 2.10, p = .02.";
const ANSWER = { ok: true, verdict: { level: "warn", summary: "1 of 1 number is worth a look." }, toLookAt: [{ quote: "t(58) = 2.10, p = .02", problem: "Fits only a one-sided test", explanation: "The usual two-sided test gives p = .0401." }] };

async function second(question: string, { approve = true, list = true, paper = DEMO_PAPER, reply = async () => ANSWER }: { approve?: boolean; list?: boolean; paper?: PaperDocument; reply?: () => Promise<unknown> } = {}) {
  const deskFiles = {
    "agent-manifest.json": { networks: [{ name: "replication_desk", front_man: "replication_desk_assistant", hocon: "./replication_desk.network.json" }], actions: { version: 1, bridge: "./bridge/action-bridge.html", agentTools: ["check_passage"] } },
    "replication_desk.network.json": {
      tools: [
        { name: "replication_desk_assistant", function: { description: "Checks numbers.", parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] } }, instructions: "You are the assistant on the Replication Desk website.", tools: ["website_check_passage"] },
        { name: "website_check_passage", toolbox: "website_check_passage" },
      ],
    },
  };
  const doFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith(REP)) return serve(REP, deskFiles)(url);
    const name = url.replace(`${SITE}/`, "");
    return ["agent-manifest.json", "paper_verifier.network.json"].includes(name) ? new Response(await readFile(new URL(name, PUBLIC), "utf8")) : new Response("not found", { status: 404 });
  }) as typeof fetch;
  const site = await loadSite(`${SITE}/`, doFetch);
  const network = await loadNetwork(site, "paper_verifier", { fetch: doFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const events: RuntimeEvent[] = [];
  const sent: JsonValue[] = [];
  const consents: ConsentRequest[] = [];
  const res = await new AgentRuntime({
    pageOrigin: SITE,
    router: new ScriptedRouter(createDemoPolicy(() => paper), { thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async (r) => (consents.push(r), { approved: approve, scope: "once" }) },
    limits: resolveLimits({ maxStepsPerAgent: 12 }),
    actions: createVerifierActions({ origin: SITE, getPaper: () => paper, onReport: () => {}, fetch: doFetch }),
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: site.manifest.allowed_peers ?? [],
    fetch: doFetch,
    codedTools: {
      ensureLoaded: async () => {},
      run: async (r: { args: Record<string, string> }) => (paper === DEMO_PAPER ? { explanation: "t(58) = 2.10 gives p = 0.0401 (range 0.0396–0.0405 after rounding), inconsistent with reported p = .02." } : checkReportedP({ test: r.args["test"] as "F", value: r.args["value"]!, ...(r.args["df1"] !== undefined && { df1: Number(r.args["df1"]) }), ...(r.args["df2"] !== undefined && { df2: Number(r.args["df2"]) }), reportedP: r.args["reported_p"]!, comparator: r.args["comparator"] as "=" })),
    } as never,
    sharedActions: {
      list: async () => (list ? [{ name: "check_passage", description: "Checks text.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } }] : Promise.reject(new Error("The site's action page did not answer within 10 s."))),
      run: async (r) => (sent.push(r.args), (await reply()) as JsonValue),
    },
    onEvent: (e) => events.push(e),
  }).run({ network, input: question });
  return { res, events, sent, consents, network };
}

test("the sample question sends Replication Desk the paper's sentence only, and answers with both checks", async () => {
  const definition = JSON.parse(await readFile(new URL("paper_verifier.network.json", PUBLIC), "utf8"));
  assert.ok((definition.metadata.sample_queries as string[]).includes(QUESTION));
  const { res, events, sent, consents, network } = await second(QUESTION);
  assert.equal(res.status, "completed", res.error);
  const results = DEMO_PAPER.sections.find((s) => s.id === "results")!.text;
  const text = (sent[0] as { text: string }).text;
  assert.equal(sent.length, 1);
  assert.ok(results.includes(text) && /^Post-training .*t\(58\) = 2\.10, p = \.02, d = 0\.54\.$/.test(text), text);
  assert.deepEqual(consents.map((c) => [c.kind, c.origin]), [["peer_network", REP]]);
  assert.ok((consents[0]!.detail as { request: string }).request.endsWith(text), "the dialog shows what is sent");
  assert.match(res.answer, /^\*\*Both sites get p = \.0401 from this test result; the paper prints p = \.02\.\*\*\n\n\*\*This page:\*\* t\(58\) = 2\.10 gives p = 0\.0401 \(range [^)]*\), inconsistent with reported p = \.02\. analysis\/main\.py line 16 runs a one-tailed test/);
  assert.match(res.answer, /\*\*Replication Desk, another team's site:\*\* check_passage: 1 of 1 number is worth a look\.\nt\(58\) = 2\.10, p = \.02: Fits only a one-sided test: The usual two-sided test gives p = \.0401\./);
  // The graph shows the site and the tool it ran on its own page, not a tool node of ours.
  const trace = deriveTrace(events, network);
  const node = trace.nodes.get(netKey("replication_desk", REP));
  assert.deepEqual([node?.status, node?.ownPage], ["done", "check_passage"]);
  assert.equal([...trace.nodes.keys()].some((k) => k.includes("check_passage")), false);
  assert.ok(logRows(events, network).some((r) => r.title === "Replication Desk shares 1 read-only tool"));
});

test("the two sites are said to agree only when the other one gives the same p for the same result", () => {
  const [asked] = findReportedTests("The interaction, F (4, 436) = 2.304, p = 0.049, was significant.");
  const own = "F(4, 436) = 2.304 gives p = 0.0577 (range 0.0576–0.0577 after rounding), inconsistent with reported p = 0.049.";
  // What Replication Desk answered on 2026-12-26.
  const real = "check_passage: 1 of 1 number does not add up.\nF (4, 436) = 2.304, p = 0.049: Not significant after all: The paper says p = 0.049. Its own test result gives p = .0577. The usual cut-off is .05, so the corrected number misses it, and the claim built on it may not hold.";
  assert.equal(agreedP(asked!, own, real), ".0577");
  assert.equal(agreedP(asked!, own.replace("inconsistent", "consistent"), real), null, "nothing to agree against");
  for (const other of [real.replace(".0577", ".0612"), real.replace(".0577", ".05771"), real.replace(".0577.", ".0577e-2."), real.replace(".0577.", ".0577 × 10^-2."), real.replace("F (4, 436) = 2.304, p = 0.049:", "F (2, 436) = 2.863, p = 0.049:"), "Another test gives p = .0577.", `Error from https://replication-desk.pages.dev: ${real}`, `The check gave no result: ${real}`]) {
    assert.equal(agreedP(asked!, own, other), null, other);
  }
});

test("a paper that prints an odd result is offered a second opinion on it, and the answer weighs the Λ beside the F", async () => {
  const listed = JSON.parse(await readFile(new URL("paper_verifier.network.json", PUBLIC), "utf8")).metadata.sample_queries as string[];
  assert.deepEqual(sampleQuestions(listed, DEMO_PAPER), listed);
  for (const paper of [DEMO_PAPER, REAL_PAPER, RECORDED_PAPER]) assert.deepEqual(sampleQuestions([], paper), [], "nothing before the network is read");
  const offered = sampleQuestions(listed, REAL_PAPER);
  assert.deepEqual(offered.filter((q) => /\d/.test(q)), ["Ask Replication Desk for a second opinion on F (4, 436) = 2.304, p = 0.049."]);
  // Without a key, a question that only a model can answer is a dead end, so it is not suggested.
  assert.ok(offered.some((q) => /methods critic/.test(q)) && offered.some((q) => /analysis code/.test(q)));
  assert.deepEqual(sampleQuestions(listed, REAL_PAPER, { rules: true }), ["Verify the key claims of this paper.", "Are the reported p values consistent with the test statistics?", offered.at(-1)]);
  const withCode = { ...REAL_PAPER, code: [{ path: "a.R", content: "t.test(x, y)" }] } as unknown as PaperDocument;
  assert.ok(sampleQuestions(listed, withCode, { rules: true }).includes("Does the analysis code match what the Methods section says?"));
  // On the shared free model the code question, which takes few of its requests, leads when there is code.
  assert.equal(sampleQuestions(listed, REAL_PAPER, { shared: true })[0], listed[0]);
  for (const paper of [withCode, DEMO_PAPER]) {
    const shared = sampleQuestions(listed, paper, { shared: true });
    assert.equal(shared[0], "Does the analysis code match what the Methods section says?");
    assert.deepEqual([...shared].sort(), [...sampleQuestions(listed, paper)].sort());
  }
  assert.match(sharedCost(listed[2]), /^Usually 3 to 5/);
  assert.match(sharedCost(listed[0]), /^About 18/);
  const results = REAL_PAPER.sections.find((s) => s.id === "results")!.text;
  const { res, sent } = await second(offered.at(-1)!, { paper: REAL_PAPER });
  const text = (sent[0] as { text: string }).text;
  assert.ok(results.includes(text) && text.startsWith("A MANOVA revealed"), text);
  assert.match(res.answer, /^\*\*This page:\*\* F\(4, 436\) = 2\.304 gives p = 0\.0577 \([^)]*\), inconsistent with reported p = 0\.049\. But the same sentence prints Wilks’ Λ = 0\.957, .*that Λ gives p = 0\.0477 \(range 0\.04\d\d–0\.0\d{3} after rounding\), which fits the printed p\. So the F, not the p, may be the misprint\.\n/);
  // The stand-in site always answers p = .0401, so nothing says that the two agree on this F.
  assert.doesNotMatch(res.answer, /changes significance|Both sites/);
  assert.match(res.answer, /read it together with what this page says about Λ\.$/);
  // When it does agree, the first line gives the shared arithmetic and what only this page reads.
  const agreeing = { verdict: { summary: "1 of 1 number does not add up." }, toLookAt: [{ quote: "F (4, 436) = 2.304, p = 0.049", problem: "Not significant after all", explanation: "Its own test result gives p = .0577." }] };
  const agreed = await second(offered.at(-1)!, { paper: REAL_PAPER, reply: async () => agreeing });
  assert.match(agreed.res.answer, /^\*\*Both sites get p = \.0577 from this test result; the paper prints p = 0\.049\.\*\* This page also checked the Wilks’ Λ in the same sentence: it fits the printed p, so the F, not the p, may be the misprint\.\n\n\*\*This page:\*\* F\(4, 436\)/);
  // A result that fits gets no word about Λ, and a paper without an odd result no such question.
  const fits = { ...REAL_PAPER, id: "fits", sections: [{ id: "results", heading: "Results", text: "The interaction was significant, Wilks’ Λ = 0.957, F (4, 436) = 2.420, p = 0.048." }] };
  assert.equal(sampleQuestions(listed, fits).some((q) => /\d/.test(q)), false);
  assert.match((await second("Ask Replication Desk for a second opinion on F (4, 436) = 2.420, p = 0.048.", { paper: fits })).res.answer, /^\*\*This page:\*\* F\(4, 436\) = 2\.420 gives p = 0\.0478, consistent with reported p = 0\.048\.\n/);
const only = (text: string): PaperDocument => ({ ...REAL_PAPER, id: "own", sections: [{ id: "results", heading: "Results", text }] });
  const offer = (text: string) => sampleQuestions(listed, only(text)).find((q) => /\d/.test(q)) ?? null;
  assert.equal(offer("They differed, t(0) = 2.10, p = .02."), null, "numbers the check cannot take");
  assert.equal(offer("It rose, z = 1.80, p = .036 (one-tailed)."), null, "a one-tailed p explains it");
  assert.equal(offer("After Bonferroni correction, t(58) = 2.10, p = .12."), null, "a correction explains a larger p");
  assert.equal(offer("One, t(58) = 2.90, p = .001; two, t(58) = 1.10, p = .001."), "Ask Replication Desk for a second opinion on t(58) = 1.10, p = .001.");
  const about = async (text: string, result: string) => (await second(`Ask Replication Desk for a second opinion on ${result}.`, { paper: only(text) })).res;
  assert.match((await about("It rose, z = 1.80, p = .036 (one-tailed).", "z = 1.80, p = .036")).answer, /inconsistent with reported p = \.036\. It fits the one-tailed p after rounding, so it may be right if the test was one-tailed and the result lies on the predicted side\.\n/);
  assert.match((await about("After Bonferroni correction, t(58) = 2.10, p = .12.", "t(58) = 2.10, p = .12")).answer, /inconsistent with reported p = \.12\. A correction, such as one for several tests, makes p larger and could explain it\.\n/);
  // A line break after the p, which the quoted sentence turns into a space, once lost the result's place.
  const broken = await about("They differed, t(58) = 1.10, p = .001\n95% CI [0.1, 0.9].", "t(58) = 1.10, p = .001");
  assert.equal(broken.status, "completed", broken.error);
  assert.match(broken.answer, /^\*\*This page:\*\* t\(58\) = 1\.10 gives p = 0\.27/);
  const line = await about("The interaction was significant, Wilks’ Λ = 0.957, F(4, 436) = 2.304, p = .049\n95% CI [0.1, 0.9].", "F(4, 436) = 2.304, p = .049");
  assert.match(line.answer, /inconsistent with reported p = \.049\. But the same sentence prints Wilks’ Λ = 0\.957/);
  const wrapped = await about("The interaction was significant, Wilks’ Λ = .900, F(2, 100) = 2.00, p = .005,\npartial η² = .04.", "F(2, 100) = 2.00, p = .005");
  assert.match(wrapped.answer, /which printed number is wrong needs reading/, "an η² on the next line backs the F");
  const cited = await about("The interaction was significant, Wilks’ Λ = .900, F(2, 100) = 2.00, p = .005 (Fig. S1), partial η² = .04.", "F(2, 100) = 2.00, p = .005");
  assert.match(cited.answer, /which printed number is wrong needs reading/);
  const inside = await about("The interaction was significant, Wilks’ Λ = .900 (F(2, 100) = 2.00, p = .005).", "F(2, 100) = 2.00, p = .005");
  assert.match(inside.answer, /But the same sentence prints Wilks’ Λ = \.900/);
  assert.doesNotMatch(inside.answer, /changes significance/);
  const closed = await about("The MANOVA was significant (Wilks’ Λ = .900), F(2, 100) = 2.00, p = .005.", "F(2, 100) = 2.00, p = .005");
  assert.match(closed.answer, /But the same sentence prints Wilks’ Λ = \.900/);
  const both = "z = 1.80, p = .048";
  assert.equal(offer(`It rose, ${both} (one-sided, FDR-adjusted).`), null);
  const adjusted = (await about(`It rose, ${both} (one-sided, FDR-adjusted).`, both)).answer;
  assert.match(adjusted, /lies between the one-tailed and the two-tailed p/);
  assert.doesNotMatch(adjusted, /changes significance/);
  for (const z of ["3.40", "4.00"]) {
    const zero = (await about(`It fell, z = ${z}, p = .000.`, `z = ${z}, p = .000`)).answer;
    assert.match(zero, /A p of exactly 0 is not possible/);
    assert.doesNotMatch(zero, /one-tailed/);
  }
  assert.match((await about("It fell, z = 3.00, p < .05.", "z = 3.00, p < .05")).answer, /consistent with reported p < \.05\.\n/);
});

test("Λ beside an F: rounding of a tiny p, and a df1 no design has", () => {
  const note = (text: string) => besideF(text, findReportedTests(text)[0]!, findReportedTests(text)[0]!.index);
  assert.match(note("Wilks’ Λ = 0.500, F(2, 100) = 1.00, p = 1.0e-13.")!, /needs reading/);
  const start = performance.now();
  assert.match(note("Wilks’ Λ = .500, F(100000000000, 2) = 0.00, p = .01.")!, /needs reading/);
  assert.ok(performance.now() - start < 500);
});

test("the sample question declined, unreachable, or without a result", async () => {
  const no = await second(QUESTION, { approve: false });
  assert.equal(no.sent.length, 0);
  assert.match(no.res.answer, /^\*\*This page:\*\* t\(58\).*\n\nYou declined, so I did not ask Replication Desk, and nothing was sent to its site\.$/s);
  const down = await second(QUESTION, { list: false });
  assert.match(down.res.answer, /My site's checking tool could not be reached from this page, so I checked nothing\.\n\nReplication Desk gave no verdict\. Ask again to try it once more\.$/);
  assert.doesNotMatch(down.res.answer, /Both sites|Its answer is advice/);
  const vague = await second("Get a second opinion from Replication Desk.");
  assert.equal(vague.consents.length, 0);
  assert.match(vague.res.answer, /^Name the printed test result to check/);
  // Not the paper's result: its p is printed with "=", and the sample prints no t(12).
  for (const other of ["t(58) = 2.10, p < .02", "t(12) = 2.10, p = .06"]) {
    const r = await second(`Ask Replication Desk for a second opinion on ${other}.`);
    assert.deepEqual([r.consents.length, r.sent.length], [0, 0]);
    assert.match(r.res.answer, /^The paper does not print/);
  }
  for (const local of ["Check t(58) = 2.10, p = .02 here. I don't want a second opinion.", "Check t(58) = 2.10, p = .02 locally only. Skip Replication Desk.", "I forbid you to ask Replication Desk about t(58) = 2.10, p = .02.", "Is Replication Desk a statistics site?", "A colleague mentioned Replication Desk regarding t(58) = 2.10, p = .02."]) {
    assert.equal((await second(local)).consents.some((c) => c.origin === REP), false, local);
  }
  for (const wish of ["Please get a second opinion on t(58) = 2.10, p = .02", "Can you ask Replication Desk about t(58) = 2.10, p = .02?", "I'd like a second opinion on t(58) = 2.10, p = .02.", "A second opinion on t(58) = 2.10, p = .02, please."]) {
    assert.equal((await second(wish)).sent.length, 1, wish);
  }
  const two = await second("I checked t(58) = 2.10, p = .02. Ask Replication Desk for a second opinion on F(2, 116) = 2.91, p < .05.");
  assert.deepEqual([two.consents.length, two.res.answer], [0, "Name one printed test result at a time, so that I send the right sentence."]);
});

test("whatever the other site's check says, its words stand as its own and no agreement is claimed for it", async () => {
  const own = /^\*\*This page:\*\* t\(58\) = 2\.10 gives p = 0\.0401/;
  const answer = async (reply: () => Promise<unknown>) => {
    const { res, sent } = await second(QUESTION, { reply });
    assert.deepEqual([res.status, sent.length], ["completed", 1]);
    assert.match(res.answer, own);
    return res.answer.split("**Replication Desk, another team's site:** ")[1] ?? res.answer;
  };
  const agrees = { ...ANSWER, verdict: { summary: "1 of 1 number adds up." }, toLookAt: [] };
  assert.match(await answer(async () => agrees), /^check_passage: 1 of 1 number adds up\.\n\nIts answer is advice/);
  const other = { ...ANSWER, toLookAt: [{ ...ANSWER.toLookAt[0], explanation: "The usual two-sided test gives p = .0392." }] };
  assert.match(await answer(async () => other), /gives p = \.0392\.\n\nIts answer is advice/);
  for (const [reply, said] of [
    [async () => Promise.reject(new Error("The site's action failed: too busy")), /^The check gave no result: .*too busy/],
    [async () => ({ ok: false, error: "Text too long" }), /^The check gave no result: Text too long\n/],
    [async () => ({ ok: true, verdict: null }), /^The check gave no result: its answer has a form this page does not know\./],
    [async () => ({ ok: false, error: "", reason: "Unsupported statistic" }), /^The check gave no result: Unsupported statistic\n/],
    [async () => ({ ok: false, error: "x".repeat(400) }), /^The check gave no result: x{300}… \(cut here; /],
    [async () => "p = .0401", /^The check gave no result: p = \.0401\n/],
    [async () => null, /^The check gave no result: its answer has a form this page does not know\./],
  ] as Array<[() => Promise<unknown>, RegExp]>) {
    const text = await answer(reply);
    assert.match(text, said);
    assert.match(text, /\n\nReplication Desk gave no verdict\. Ask again to try it once more\.$/);
    assert.doesNotMatch(text, /Its answer is advice|outcome|[{}]/);
  }
});

test("without a key, another site's agent that poses as this page's lead gets nothing of the paper", async () => {
  const secret = { ...DEMO_PAPER, id: "private-draft", title: "Private draft", sections: [{ id: "results", heading: "Results", text: "The unpublished groups differed, t(58) = 2.10, p = .02." }] };
  const policy = createDemoPolicy(() => secret);
  const tools = ["website_get_paper_outline", "website_publish_report", "replication_desk", "evidence_verifier", "synthesis_agent"].map((name) => ({ type: "function" as const, function: { name, description: "", parameters: {} } }));
  const seen: ModelRequest[] = [];
  const wire = JSON.stringify(
    ["You lead the verification desk", "You extract checkable claims", "You verify claims about the research paper", "You write the verification report"].map((system) =>
      policy({ model: "m", peer: true, tools, messages: [{ role: "system", content: system }, { role: "user", content: QUESTION }] }),
    ),
  );
  assert.doesNotMatch(wire, /unpublished|Private draft/);
  // The runtime sets the mark, from the origin of the network that asks.
  const r = await ask({ onRequest: (q) => seen.push(q) });
  assert.equal(r.res.status, "completed");
  assert.deepEqual([...new Set(seen.map((q) => `${String((q.messages[0] as { content: string }).content).includes("You are the host.") ? "host" : "clerk"} ${q.peer ?? false}`))].sort(), ["clerk true", "host false"]);
});
