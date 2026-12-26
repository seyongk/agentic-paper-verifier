import assert from "node:assert/strict";
import { test } from "node:test";
import type { InvocationRef, JsonValue, LoadedNetwork, RuntimeEvent, ToolKind } from "../../../packages/core/src/index.ts";
import { CheckPercentage, CheckPValue, CheckRatioCi, GrimCheck } from "../../../packages/core/src/verifier/index.ts";
import { TOOL_GROUPS, deriveTrace, writing } from "../src/lib/trace.ts";
import { liveChecks, liveReadings, workingLine } from "../src/lib/live-checks.ts";

const HERE = "https://here.example";
const main = { name: "paper_verifier", origin: HERE, frontMan: "verification_lead" } as LoadedNetwork;
const at = (agent = "evidence_verifier", networkOrigin = HERE) => ({ invocationId: "i", parentInvocationId: null, agent, network: "n", networkOrigin, depth: networkOrigin === HERE ? 0 : 1 }) as InvocationRef;
let t = 0;
const event = (e: Record<string, unknown>) => ({ runId: "r", t: t++, ref: at(), ...e }) as unknown as RuntimeEvent;
const back = (tool: string, result: unknown, over: Record<string, unknown> = {}) => event({ type: "tool.completed", callId: "c", tool, outcome: "succeeded", result, ...over });
const call = (tool: string, args: JsonValue = {}, kind: ToolKind = "site_action", ref = at()) => event({ type: "tool.called", callId: "c", tool, kind, target: "", args, ref });
const asked = (id: string) => event({ type: "consent.requested", request: { id, kind: "mcp", origin: "https://x.example", purpose: "", agent: "a" } });
const answered = (requestId: string, remembered = false) => event({ type: "consent.decided", requestId, origin: "https://x.example", decision: { approved: true, scope: "once" }, remembered });
const step = (n: number, agent = "evidence_verifier") => event({ type: "model.started", step: n, model: "m", routerOrigin: null, ref: at(agent) });

// Real results of the tools, so a changed result shape fails here.
const p = (test: string, value: string, df1: number, reported_p: string, comparator = "=") => new CheckPValue().invoke({ test, value, df1, reported_p, comparator });
const ratio = (over: Record<string, unknown> = {}) => new CheckRatioCi().invoke({ ratio: "1.90", ci_lower: "1.14", ci_upper: "3.16", ...over });

test("each statistics tool's result reads as fits, does not fit or unclear", () => {
  const cases: [string, unknown, string][] = [
    ["check_p_value", p("t", "2.10", 58, ".02"), "misfit"],
    ["check_p_value", p("r", "-.31", 58, ".016"), "fits"],
    ["check_percentage", new CheckPercentage().invoke({ count: 41, total: 60, reported_percent: "73.2" }), "misfit"],
    ["check_percentage", new CheckPercentage().invoke({ count: 41, total: 60, reported_percent: "68.3" }), "fits"],
    ["grim_check", new GrimCheck().invoke({ mean: "20.45", n: 30 }), "misfit"],
    ["grim_check", new GrimCheck().invoke({ mean: "20.43", n: 30 }), "fits"],
    ["grim_check", new GrimCheck().invoke({ mean: "20.45", n: 300 }), "unclear"],
    ["check_ratio_ci", ratio(), "fits"],
    ["check_ratio_ci", ratio({ ratio: "4.90" }), "misfit"],
    ["check_ratio_ci", ratio({ reported_p: ".60" }), "misfit"],
    ["check_ratio_ci", ratio({ ci_lower: "3.16", ci_upper: "1.14" }), "unclear"],
    ["check_ratio_ci", ratio({ ratio: "1.20" }), "unclear"],
    ["check_ratio_ci", ratio({ reported_p: ".0001" }), "unclear"],
  ];
  for (const [tool, result, fit] of cases) {
    const got = liveChecks([back(tool, result)], main);
    assert.deepEqual(got, [{ fit, text: (result as { explanation: string }).explanation }], `${tool} ${JSON.stringify(result)}`);
  }
  assert.deepEqual(cases.filter((c) => c[0] === "check_ratio_ci").map((c) => (c[1] as { status: string }).status), ["consistent", "outside", "inconsistent", "reversed", "asymmetric", "differs"]);
  const every = TOOL_GROUPS["stats"]!.tools;
  assert.deepEqual([...new Set(cases.map((c) => c[0]))].sort(), [...every].sort(), "every statistics tool is covered");
});

test("only what this site's own tools computed is listed, each check once and in order", () => {
  const off = p("t", "2.10", 58, ".02");
  const fine = p("r", "-.31", 58, ".016");
  const events = [
    back("check_p_value", off),
    back("check_p_value", { outcome: "succeeded", data: fine }),
    back("check_p_value", off),
    back("check_p_value", p("t", "3.10", 58, ".02"), { ref: at("desk", "https://other.example") }), // another site's tool of that name
    back("check_p_value", "Cannot check: value must be a number.", { outcome: "failed" }),
    back("check_eta_squared", { status: "inconsistent", explanation: "From an MCP server." }),
    back("website_read_paper_section", { consistent: false, explanation: "Text of the paper." }),
  ];
  assert.deepEqual(liveChecks(events, main).map((c) => c.text), [off.explanation, fine.explanation]);
  assert.deepEqual(liveChecks(events, null), []);
});

test("two checks with the same words count as two", () => {
  // GRIM cannot test either mean, and says so without naming it.
  const twice = ["20.45", "21.45"].flatMap((mean, i) => [call("grim_check", { mean, n: 300 }, "coded_tool", at()), back("grim_check", new GrimCheck().invoke({ mean, n: 300 }))].map((e) => ({ ...e, callId: `c${i}` }) as RuntimeEvent));
  assert.deepEqual(liveChecks(twice, main).map((c) => c.fit), ["unclear", "unclear"]);
  assert.equal(liveChecks([...twice, ...twice], main).length, 2);
});

test("the working line says what the agent does, not the tool's name", () => {
  const line = (...events: RuntimeEvent[]) => workingLine(events, main);
  assert.equal(line(), "Starting");
  assert.equal(line(event({ type: "agent.started", input: "", ref: at("claim_extractor") })), "Claim Extractor is working");
  assert.equal(line(call("website_read_code_file", { path: "analysis/main.py" })), "Evidence & Code Verifier is reading analysis/main.py");
  assert.equal(line(call("website_search_paper", { query: "x".repeat(80) })), `Evidence & Code Verifier is searching the paper for “${"x".repeat(59)}…”`);
  assert.equal(line(call("check_p_value", {}, "coded_tool")), "Evidence & Code Verifier is recomputing printed numbers");
  assert.equal(line(call("claim_extractor", {}, "agent", at("verification_lead"))), "Verification Lead asked Claim Extractor");
  for (const { tools } of Object.values(TOOL_GROUPS)) for (const tool of tools) assert.match(line(call(tool)), / is (reading|searching|recomputing|looking|putting|checking|publishing) /, tool);
  // Another site's tool, or an MCP server's, is not described in this site's words.
  assert.equal(line(call("website_search_paper", {}, "site_action", at("desk", "https://other.example"))), "Desk called website_search_paper");
  assert.equal(line(call("check_p_value", {}, "mcp")), "Evidence & Code Verifier called check_p_value");
});

test("the working line follows the run on after an answer and after the results are back", () => {
  const look = call("website_lookup_scholarly_record", { doi: "10.5555/x" });
  const looking = "Evidence & Code Verifier is looking up the public record on OpenAlex";
  assert.equal(workingLine([look, asked("a")], main), "Waiting for your answer");
  // It once stayed on "Waiting for your answer" until the next call.
  assert.equal(workingLine([look, asked("a"), answered("a")], main), looking);
  const declined = event({ type: "tool.failed", callId: "c", tool: "website_lookup_scholarly_record", outcome: "failed", error: { code: "consent_declined", message: "The user declined." } });
  assert.equal(workingLine([step(1), look, asked("a"), answered("a"), declined], main), "Evidence & Code Verifier is working");
  assert.equal(workingLine([look, answered("remembered", true)], main), looking);
  assert.equal(workingLine([look, asked("a"), asked("b"), answered("a"), call("check_p_value")], main), "Waiting for your answer");
  assert.equal(workingLine([step(1), look, back("website_lookup_scholarly_record", { found: false }), step(2)], main), "Evidence & Code Verifier is weighing the evidence");
  assert.equal(workingLine([step(2, "verification_lead")], main), "Verification Lead is reading what came back");
  assert.equal(workingLine([step(1, "claim_extractor")], main), "Claim Extractor is working");
});

test("a finished agent's last step does not hide the one still at work", () => {
  const by = (agent: string) => ({ ...at(agent), invocationId: agent });
  const start = (agent: string) => event({ type: "model.started", step: 1, model: "m", routerOrigin: null, ref: by(agent) });
  const events = [start("methods_reader"), start("code_reader"), call("website_check_code_rows", {}, "site_action", by("code_reader"))];
  assert.equal(workingLine(events, main), "Code Reader is checking the quotes and line numbers");
  assert.equal(workingLine([...events, event({ type: "agent.completed", output: "", ref: by("code_reader") })], main), "Methods Reader is working");
  // Nor does the call of its parent that has come back.
  const parent = (e: Record<string, unknown>) => event({ callId: "r", tool: "code_reader", ref: by("code_checker"), ...e });
  const run = [start("methods_reader"), parent({ type: "tool.called", kind: "agent", target: "", args: {} })];
  assert.equal(workingLine(run, main), "Code Checker asked Code Reader");
  assert.equal(workingLine([...run, parent({ type: "tool.completed", outcome: "succeeded", result: "3 rows kept." })], main), "Methods Reader is working");
});

test("a reading tells how many comparisons it has written, then what the check of them kept", () => {
  const ref = at("code_reader");
  const says = (delta: string) => event({ type: "model.delta", delta, ref });
  const events = [event({ type: "agent.started", input: "", ref }), step(1, "code_reader")];
  const now = () => liveReadings(events, main).map(({ agent: _, ...r }) => r);
  assert.deepEqual(now(), [{ rows: 0, checked: null, state: "reading" }]);
  events.push(says("A2 | d$mass > 5 | S1 | different"));
  assert.deepEqual(now(), [{ rows: 0, checked: null, state: "reading" }], "a word of the sentence is not the verdict");
  events.push(says(" groups | the code keeps snails over 5 | DIFFERENT\nA3 | S2 | SAME\nA4 | t.te"));
  assert.deepEqual(now(), [{ rows: 2, checked: null, state: "reading" }]);
  assert.equal(deriveTrace(events, { ...main, name: "n" }).nodes.get("agent:code_reader")?.preview, "2 comparisons so far");
  events.push(back("website_check_code_rows", { outcome: "succeeded", data: "1 row kept, 1 left out because the files do not confirm them or they could not be read." }, { ref }), event({ type: "agent.completed", output: "", ref }));
  assert.deepEqual(now(), [{ rows: 2, checked: "1 comparison kept, 1 left out because the files do not confirm them or they could not be read", state: "done" }]);
  // Rows none of which could be used are no finished reading.
  const none = back("website_check_code_rows", { outcome: "failed", data: "No usable row." }, { ref, outcome: "failed" });
  assert.deepEqual(liveReadings([event({ type: "agent.started", input: "", ref }), none, event({ type: "agent.completed", output: "", ref })], main), [{ agent: "code_reader", rows: 0, checked: null, state: "failed" }]);
  // A step sent again after a dropped connection starts over; another site's agent of that name is not ours.
  assert.equal(liveReadings([event({ type: "agent.started", input: "", ref }), says("A3 | S2 | SAME\n"), step(1, "code_reader")], main)[0]!.rows, 0);
  assert.deepEqual(liveReadings([event({ type: "agent.started", input: "", ref: at("code_reader", "https://other.example") })], main), []);
});

test("a node shows a count for a list, or the last words of a text, never a piece of JSON", () => {
  const claims = '[{"id": "C1", "text": "x", "numbers": "F(2, 116) = 2.91"}, {"id": "C2", "te';
  assert.equal(writing("claim_extractor", claims), "2 claims so far");
  assert.equal(writing("claim_extractor", "```json\n[{"), "");
  assert.equal(writing("claim_extractor", `Here are the claims:\n${claims}`), "2 claims so far");
  assert.equal(writing("evidence_verifier", '[{"claim_id": "C1", "status": "supp'), "1 verdict so far");
  assert.equal(writing("evidence_verifier", "Verdicts:\n[]"), "");
  assert.equal(writing("evidence_verifier", "The code differs."), "The code differs.");
  assert.equal(writing("synthesis_agent", "The report is published on the page and covers 8 claims."), "…on the page and covers 8 claims.");
  assert.equal(writing(null, "[1, 2]"), "[1, 2]", "a partner's text is not read as this site's list");
  assert.ok(writing(null, "x".repeat(500)).length <= 35);
});
