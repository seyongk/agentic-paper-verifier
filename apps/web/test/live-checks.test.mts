import assert from "node:assert/strict";
import { test } from "node:test";
import type { InvocationRef, JsonValue, LoadedNetwork, RuntimeEvent, ToolKind } from "../../../packages/core/src/index.ts";
import { CheckPercentage, CheckPValue, CheckRatioCi, GrimCheck } from "../../../packages/core/src/verifier/index.ts";
import { TOOL_GROUPS } from "../src/lib/trace.ts";
import { liveChecks, workingLine } from "../src/lib/live-checks.ts";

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
  assert.equal(workingLine([step(1), look, back("website_lookup_scholarly_record", { found: false }), step(2)], main), "Evidence & Code Verifier is going through the results");
  assert.equal(workingLine([step(1, "claim_extractor")], main), "Claim Extractor is working");
});
