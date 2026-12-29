import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { AgentRuntime, ScriptedRouter, loadNetwork, loadSite, resolveLimits, type RuntimeEvent } from "../../../packages/core/src/index.ts";
import { createVerifierActions, VERIFIER_ACTIONS, type PaperDocument, type PublishedReport } from "../../../packages/core/src/verifier/index.ts";
import { createRecordedPolicy, RECORDED_PAPER, RECORDED_RUN } from "../src/demo/recorded.ts";
import { requestHash } from "../src/demo/request-hash.ts";
import { DEMO_PAPER } from "../src/demo/paper.ts";
import { REAL_PAPER } from "../src/demo/real-paper.ts";
import { RECORDED_MODEL } from "../src/lib/providers.ts";
import { modeFor, runModeFor } from "../src/lib/run-mode.ts";
import { logRows } from "../src/lib/trace.ts";

const ORIGIN = "https://agentic-paper-verifier.pages.dev";
const PUBLIC = new URL("../public/", import.meta.url);
/** The published files, with the instructions changed when asked. */
const filesWith = (change: (text: string) => string = (t) => t) =>
  (async (input: RequestInfo | URL) => {
    const path = String(input).slice(ORIGIN.length + 1);
    if (path === "links.json") return new Response(JSON.stringify({ version: 1, networks: { paper_verifier: { methods_critic: "https://apv-methods-critic.pages.dev/methods_critic" } } }));
    return new Response(change(await readFile(new URL(path, PUBLIC), "utf8")));
  }) as typeof fetch;

/** The published files with these lines of the agents' instructions changed. */
const rewritten = (...lines: string[]) =>
  filesWith((t) => lines.reduce((s, line) => (assert.ok(!t.includes('"tools"') || s.includes(line), line), s.replace(line, `Now: ${line}`)), t));
/** The readers whose model request got a reply. */
const answeredReaders = (events: RuntimeEvent[]) => events.flatMap((e) => (e.type === "model.completed" && e.ref.agent.endsWith("_reader") ? [e.ref.agent] : [])).sort();
const LEAD = "You lead the verification desk";
const READERS = ["You compare analysis code with the paper that describes it.", "You compare a paper with its analysis code."];

async function play(input: string, paper: PaperDocument = RECORDED_PAPER, files = filesWith()) {
  const site = await loadSite(`${ORIGIN}/`, files);
  const network = await loadNetwork(site, "paper_verifier", { fetch: files, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const reports: PublishedReport[] = [];
  const events: RuntimeEvent[] = [];
  const runtime = new AgentRuntime({
    pageOrigin: ORIGIN,
    router: new ScriptedRouter(createRecordedPolicy(RECORDED_RUN, Infinity), { model: `${RECORDED_MODEL}${RECORDED_RUN.model}`, chunkDelayMs: 0 }),
    consent: { request: async () => ({ approved: false, scope: "once" }) },
    limits: resolveLimits(),
    actions: createVerifierActions({ origin: ORIGIN, getPaper: () => paper, onReport: (r) => reports.push(r), fetch: files }),
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: [],
    fetch: files,
    onEvent: (e) => events.push(e),
  });
  return { result: await runtime.run({ network, input }), reports, events, network };
}

test("the recorded run plays to its end with the agents as they are published now", async () => {
  const { result, reports, events, network } = await play(RECORDED_RUN.question);
  assert.equal(result.status, "completed", `${result.error?.message} If the agents, the numbering of lines and sentences or the runtime's notes changed on purpose, the recording is out of date: see docs/eval/recorded-run.md.`);
  assert.equal(reports.length, 1);
  assert.equal(events.filter((e) => e.type === "model.started").length, RECORDED_RUN.replies.length);
  assert.deepEqual(answeredReaders(events), ["code_reader", "methods_reader"], "both readers get the reply to their very request");
  const lines = reports[0]!.verdicts.filter((v) => v.status === "contradicted").map((v) => v.evidence.join(" "));
  assert.deepEqual([28, 64].map((n) => lines.filter((l) => l.includes(`S3.R line ${n}:`)).length), [1, 1]);
  assert.match(logRows(events, network)[0]!.title, new RegExp(`^Run started on recorded replies of ${RECORDED_RUN.model.replaceAll(".", "\\.")}$`));
});

test("a recorded reply is given to no other question, paper or reader", async () => {
  const otherCode = { ...RECORDED_PAPER, code: [{ ...RECORDED_PAPER.code![0]!, content: RECORDED_PAPER.code![0]!.content.replace("pairwise.t.test", "pairwise.wilcox.test") }] };
  const asked = await play(`${RECORDED_RUN.question} `);
  assert.equal(asked.result.status, "failed");
  assert.match(asked.result.error!.message, /no reply to this request/);
  assert.equal(asked.reports.length, 0);
  const otherText = { ...RECORDED_PAPER, sections: RECORDED_PAPER.sections.map((s) => ({ ...s, text: s.text.replace("Logarithm base 10", "Logarithm base 2") })) };
  assert.notDeepEqual(otherText.sections, RECORDED_PAPER.sections);
  for (const paper of [otherCode, otherText]) assert.deepEqual(answeredReaders((await play(RECORDED_RUN.question, paper)).events), [], "no reply about files that a reader was not given");
  const [ofCode, ofMethods] = READERS;
  assert.deepEqual(answeredReaders((await play(RECORDED_RUN.question, RECORDED_PAPER, rewritten(ofCode!))).events), ["methods_reader"]);
  assert.deepEqual(answeredReaders((await play(RECORDED_RUN.question, RECORDED_PAPER, rewritten(ofMethods!))).events), ["code_reader"]);
});

test("the lead passes the recorded question on also when its instructions have grown", async () => {
  const { result, reports } = await play(RECORDED_RUN.question, RECORDED_PAPER, rewritten(LEAD));
  assert.deepEqual([result.status, reports.length], ["completed", 1]);
});

test("a request is the same on another day, and only the date is left out", async () => {
  const ask = (day: string, code: string) => requestHash({ messages: [{ role: "system", content: `Read it.\n\n---\nRuntime notes:\n- Today is ${day}.\n- Be brief.` }, { role: "user", content: code }], tools: [] });
  const code = "# - Today is 2026-12-26.";
  assert.equal(await ask("2026-12-26", code), await ask("2027-01-15", code));
  assert.notEqual(await ask("2026-12-26", code), await ask("2026-12-26", "# - Today is 2027-01-15."), "a date in the paper or its code counts");
});

test("the recording answers its own question on its own paper, and only without a key", () => {
  const on = (hasKey: boolean, paper: PaperDocument | null, question: string, withActions = true) => runModeFor(modeFor(hasKey, paper), question, withActions);
  const pasted: PaperDocument = { ...REAL_PAPER, id: "pasted-1" };
  const q = RECORDED_RUN.question;
  assert.equal(on(false, RECORDED_PAPER, q), "recorded");
  assert.equal(on(false, RECORDED_PAPER, "Verify the key claims of this paper."), "rules");
  assert.equal(on(false, RECORDED_PAPER, q, false), "demo", "a simulated call from another site has no paper");
  assert.equal(on(true, RECORDED_PAPER, q), "live");
  assert.deepEqual([on(false, DEMO_PAPER, q), on(false, null, q), on(false, pasted, q), on(false, pasted, q, false)], ["demo", "demo", "rules", "demo"]);
  assert.equal(on(false, { ...RECORDED_PAPER, code: [] }, q), "rules", "its script was taken away");
});

test("a recorded reply takes its time and a stop ends the wait", async () => {
  const policy = async () => ({ text: "a".repeat(140), thinkMs: 60, writeMs: 200 });
  const run = async (signal: AbortSignal) => {
    const start = performance.now();
    let text = "";
    for await (const c of new ScriptedRouter(policy).complete({ model: "m", messages: [] }, signal)) if (c.type === "text") text += c.delta;
    return { text, ms: performance.now() - start };
  };
  const { text, ms } = await run(new AbortController().signal);
  assert.equal(text.length, 140);
  assert.ok(ms >= 240 && ms < 900, `${ms} ms`);
  await assert.rejects(run(AbortSignal.timeout(100)));
});
