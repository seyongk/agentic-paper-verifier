// The rule-based check gives one verdict per check, so a sentence with two means printed twice in
// the report (C5 and C6 on 2026-12-21). The report shows each sentence once, its checks under it.
import assert from "node:assert/strict";
import test from "node:test";
import { groupVerdicts } from "../src/lib/report-groups.ts";

const v = (claim_id: string, claim: string, checks: string | null = `number in ${claim_id}`) => ({ claim_id, claim, status: "supported" as const, rationale: "", evidence: [], ...(checks && { checks }) });

test("verdicts on the same sentence form one group, in first-appearance order", () => {
  const groups = groupVerdicts([v("C4", "A"), v("C5", "B"), v("C6", "B "), v("C7", "C"), v("C8", "B")]);
  assert.deepEqual(groups.map((g) => g.map((x) => x.claim_id)), [["C4"], ["C5", "C6", "C8"], ["C7"]]);
});

test("every verdict appears exactly once", () => {
  const list = [v("C1", "A"), v("C2", "A"), v("R1", "R"), v("K1", "K")];
  assert.deepEqual(groupVerdicts(list).flat(), list);
});

test("verdicts that do not say what they check, or have no sentence, stay apart", () => {
  // A live model's report has no `checks`: a grouped row would only repeat its id.
  const groups = groupVerdicts([v("C1", "Sample size", null), v("C2", "Sample size", null), v("C3", "", "x"), v("C4", " ", "y")]);
  assert.deepEqual(groups.map((g) => g.map((x) => x.claim_id)), [["C1"], ["C2"], ["C3"], ["C4"]]);
});
