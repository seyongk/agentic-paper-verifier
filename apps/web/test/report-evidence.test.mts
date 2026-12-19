// publish_report needs at least one evidence item per verdict; the demo's citations still link.
import assert from "node:assert/strict";
import { createVerifierActions } from "../../../packages/core/src/verifier/index.ts";
import { normalizeSchema, validateArgs } from "../../../packages/core/src/index.ts";
import { evidenceTarget } from "../../../apps/web/src/lib/evidence.ts";
import { DEMO_PAPER } from "../../../apps/web/src/demo/paper.ts";
const publish = createVerifierActions({ origin: "https://site.example", getPaper: () => DEMO_PAPER, onReport: () => {} }).find((a) => a.name === "publish_report")!;
const schema = normalizeSchema(publish.inputSchema);
const verdict = { claim_id: "C1", claim: "x", status: "contradicted", confidence: 0.9, rationale: "r" };
const run = (v: object) => validateArgs(schema, { title: "t", summary: "s", verdicts: [v] } as any);
const cases: [string, () => void][] = [
  ["missing evidence is rejected", () => assert.match(run(verdict).join(" "), /verdicts\[0\]\.evidence" is required/)],
  ["empty evidence is rejected", () => assert.match(run({ ...verdict, evidence: [] }).join(" "), /at least 1 item\./)],
  ["one evidence item passes", () => assert.deepEqual(run({ ...verdict, evidence: ["check_p_value: p = .040"] }), [])],
  ["non-string evidence is rejected", () => assert.match(run({ ...verdict, evidence: [3] }).join(" "), /must be string/)],
  ["minItems on another array", () => assert.match(validateArgs({ type: "object", properties: { a: { type: "array", minItems: 2 } } }, { a: [1] }).join(" "), /at least 2 items\./)],
  ["the instructed citation forms link", () => {
    assert.deepEqual(evidenceTarget("analysis/main.py line 16: alternative=\"greater\"", DEMO_PAPER)?.line, 16);
    assert.ok(evidenceTarget("Methods: two-tailed t tests were used", DEMO_PAPER)?.key.startsWith("s:"));
  }],
];
let failed = 0;
for (const [name, fn] of cases) { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); } }
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
