// The plain sentence and the authors' question for a p mismatch are read from the rules' own words.
import assert from "node:assert/strict";
import test from "node:test";
import { authorQuestion, keepsSignificance, plainMeaning } from "../src/lib/plain.ts";

const v = (checks: string, rationale: string, status = "contradicted"): any => ({ claim_id: "C1", claim: "x", status, checks, rationale, evidence: [`Results: Groups: “${checks}”`] });
const changes = v("t (149) = 1.301, p= 0.044", "t(149) = 1.301 gives p = 0.1953 (range 0.1951–0.1954 after rounding), inconsistent with reported p = 0.044; this changes significance at α = 0.05.");
const same = v("F(8,231) = 6.76, p = 0.009", "F(8, 231) = 6.76 gives p = 5.80e-8 (range 5.71e-8–5.88e-8 after rounding), inconsistent with reported p = 0.009. Whether it is significant at α = .05 does not change.");
const wilks = v("F (4, 436) = 2.304, p = 0.049", "F(4, 436) = 2.304 gives p = 0.0577 (range 0.0576–0.0577 after rounding), inconsistent with reported p = 0.049. The sentence also prints Wilks’ Λ = 0.957, which F is converted from. If so, the printed F is the number that disagrees, and the printed p agrees with Λ.");
const paper: any = { title: "A title", doi: "10.5555/x", sections: [] };

test("plainMeaning says which side of .05 each number falls on", () => {
  assert.equal(plainMeaning(changes), "The paper prints p = 0.044, significant at .05. Its own statistic gives p = 0.1953, which is not.");
  assert.equal(plainMeaning(v("t(30) = 2.50, p = .08", "t(30) = 2.50 gives p = 0.0181 (range 0.0179–0.0184 after rounding), inconsistent with reported p = .08; this changes significance at α = 0.05.")), "The paper prints p = .08, not significant at .05. Its own statistic gives p = 0.0181, which is.");
  assert.equal(plainMeaning(same), "The paper prints p = 0.009, but its own statistic gives p = 5.80e-8. Both fall on the same side of .05.");
  // Inequalities that leave significance open say nothing about it; .05 itself counts as significant, as in the tool.
  const p = (printed: string, tail: string) => plainMeaning(v("x", `F(1, 20) = 16.00 gives p = 0.0007 (range 0.0007–0.0007 after rounding), inconsistent with reported ${printed}${tail}`));
  assert.equal(p("p > .01", "; this changes significance at α = 0.05."), "The paper prints p > .01, but its own statistic gives p = 0.0007.");
  assert.equal(p("p < .10", ". Whether it is significant at α = .05 does not change."), "The paper prints p < .10, but its own statistic gives p = 0.0007.");
  assert.equal(plainMeaning(v("x", "t(149) = 1.301 gives p = 0.1953 (range 0.1951–0.1954 after rounding), inconsistent with reported p = .05; this changes significance at α = 0.05.")), "The paper prints p = .05, significant at .05. Its own statistic gives p = 0.1953, which is not.");
  assert.match(plainMeaning(wilks)!, /suggests that F is the misprint, if the design/);
  assert.match(plainMeaning(v("F(2, 50) = 3, p = .1", "F(2, 50) = 3 gives p = 0.0588 (range 0.05–0.06 after rounding), inconsistent with reported p = .1. The sentence also prints “Pillai's trace”, which F is converted from.")) ?? "", /cannot tell which one is wrong/);
});

test("only a mismatch that leaves significance as printed is shown as the milder one", () => {
  assert.deepEqual([same, changes, wilks, v("41 of 60, 73.2%", "41 of 60 is 68.3%, not 73.2%.")].map((x) => keepsSignificance(plainMeaning(x))), [true, false, false, false]);
});

test("other verdicts get neither", () => {
  for (const other of [v("t(58) = 2.10, p = .040", changes.rationale, "supported"), v("41 of 60, 73.2%", "41 of 60 is 68.3%, not 73.2%."), { ...changes, checks: undefined }]) {
    assert.equal(plainMeaning(other), null);
    assert.equal(authorQuestion(other, paper), null);
  }
});

test("the question names the place, the printed and the recomputed numbers, and accuses no one", () => {
  const q = authorQuestion(changes, paper)!;
  assert.match(q, /“A title” \(doi:10\.5555\/x\)\. The section “Results: Groups” reports t \(149\) = 1\.301, p= 0\.044\. .* gives p = 0\.1953\./);
  assert.doesNotMatch(q, /wrong|error|incorrect/i);
  assert.match(authorQuestion(wilks, paper)!, /Wilks’ Λ/);
  assert.doesNotMatch(authorQuestion(v("z = 1.20, p = .01", "z = 1.20 gives p = 0.2301 (range 0.2263–0.2340 after rounding), inconsistent with reported p = .01; this changes significance at α = 0.05."), paper)!, /degrees of freedom/);
});
