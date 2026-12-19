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
  ["attached file names link as written", () => {
    const three = "a <- 1\nb <- 2\nc <- 3";
    const paper = { ...DEMO_PAPER, code: [{ path: "models.R", content: three }, { path: "Study 2 models.R", content: three }, { path: "분석 (최종).R", content: three }] };
    assert.deepEqual(evidenceTarget("Study 2 models.R line 2: b <- 2", paper), { key: "c:Study 2 models.R", line: 2 });
    assert.deepEqual(evidenceTarget("models.R:3 sets c", paper), { key: "c:models.R", line: 3 });
    assert.deepEqual(evidenceTarget("분석 (최종).R line 1: a <- 1", paper), { key: "c:분석 (최종).R", line: 1 });
    assert.deepEqual(evidenceTarget("main.py line 16: alternative=\"greater\"", DEMO_PAPER)?.line, 16);
    assert.equal(evidenceTarget("xmodels.R line 2", paper), null);
    assert.equal(evidenceTarget("models.R line 4: past the end", paper), null);
    const ko = { ...DEMO_PAPER, code: [{ path: "분석.R", content: "x\n".repeat(39) + "x" }, { path: "추가분석.R", content: three }] };
    assert.equal(evidenceTarget("추가분석.R line 30", ko), null, "a longer name out of range does not fall back to a name inside it");
    assert.equal(evidenceTarget("재분석.R line 2", { ...ko, code: [ko.code[0]!] }), null, "a name inside another word does not match");
    assert.deepEqual(evidenceTarget("추가분석.R line 2", ko), { key: "c:추가분석.R", line: 2 });
    assert.equal(evidenceTarget("Study 2 models.R line 4", paper), null, "the full name decides even when its line is out of range");
    assert.equal(evidenceTarget(`models.R line 2${"x".repeat(185)}`.slice(0, 199) + "3", paper)?.line, 2);
  }],
];
let failed = 0;
for (const [name, fn] of cases) { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); } }
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
