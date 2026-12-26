// A report could only be read on the page: a reviewer had to retype it. "Copy report" gives all of it as text.
import assert from "node:assert/strict";
import test from "node:test";
import { reportText } from "../src/lib/report-text.ts";

const paper: any = {
  title: "A title",
  doi: "10.5555/x",
  sections: [{ id: "m", heading: "Methods", text: "Groups were compared with pairwise Wilcoxon tests." }],
  code: [{ path: "fit.R", content: "library(stats)\npairwise.t.test(x, g)" }],
};
const v = (claim_id: string, status: string, evidence: string[] = [], more = {}) => ({ claim_id, claim: `claim ${claim_id}`, status, rationale: `why ${claim_id}`, evidence, ...more });
const report: any = {
  title: "Verification report: A title",
  summary: "S",
  verdicts: [
    v("C1", "supported"),
    v("C2", "contradicted", ["fit.R line 2: pairwise.t.test(x, g)", "Methods: “Groups were compared with pairwise Wilcoxon tests.”"]),
    v("C3", "inconclusive", ["Methods: “Groups were compared with t tests.”", "a `b` ``c``"], { claim: "two\nlines [x](https://evil.example) ![y](https://evil.example/z) <img src=x> p < .05" }),
  ],
};
// As the rule-based check writes them: two checks of one sentence, and what each checks.
const checked: any = {
  title: "Rule-based check: A title",
  summary: "",
  verdicts: [
    v("C1", "contradicted", [], { claim: "Same sentence", checks: "t(30) = 9.00, p = .02", rationale: "t(30) = 9.00 gives p = 4.90e-10 (range 4.8e-10–5.0e-10 after rounding), inconsistent with reported p = .02. Whether it is significant at α = .05 does not change." }),
    v("C2", "contradicted", [], { claim: "Another sentence", checks: "41 of 60, 73.2%" }),
    v("C3", "supported", [], { claim: "Another sentence", checks: "41 of 60, 68.3%" }),
    v("C4", "inconclusive"),
  ],
};
const noon = new Date(2026, 11, 27, 12).getTime();
const text = (origin: object) => reportText(report, paper, { site: "https://site.example", endedAt: noon, ...origin } as any);
const live = text({ mode: "live", model: "lab/model:free" });

test("the copied report has every verdict once, in the page's order, with its evidence", () => {
  assert.deepEqual([...live.matchAll(/^## (.+)$/gm)].map((m) => m[1]), ["C2: contradicted", "C3: inconclusive", "C1: supported", "Questions for the authors"]);
  assert.match(live, /^Results: 1 contradicted; 1 inconclusive; 1 supported\.$/m);
  assert.match(live, /\n\nClaim: claim C2\n\nFinding: why C2\n\n- `fit\.R line 2: pairwise\.t\.test\(x, g\)`\n- `Methods: “Groups were compared with pairwise Wilcoxon tests\.”`\n\n/);
});

test("its status words and order are the page's where a sentence has several checks", () => {
  const rules = reportText(checked, paper, { site: "s", mode: "rules" });
  assert.match(rules, /^# Rule-based check: A title\n/);
  assert.match(rules, /^Results: 1 with numbers that disagree; 1 with numbers that disagree, significance unchanged; 1 inconclusive; 1 with numbers that agree\.$/m);
  assert.deepEqual([...rules.matchAll(/^## (.+)$/gm)].map((m) => m[1]), ["C2: numbers disagree", "C3: numbers agree", "C1: numbers disagree", "C4: inconclusive"]);
  assert.match(rules, /\n\nClaim: Same sentence\n\nChecks `t\(30\) = 9\.00, p = \.02`\n\nIn short: The paper prints p = \.02, but its own statistic gives p = 4\.90e-10\. Both fall on the same side of \.05\.\n\n/);
});

test("it says which paper, site, date and model it comes from, and that the agents can be wrong", () => {
  assert.match(live, /^Paper: “A title” \(doi:10\.5555\/x\)$/m);
  assert.match(live, /^Made on https:\/\/site\.example on 2026-12-27 by its agents on the model `lab\/model:free`\.$/m);
  assert.match(text({ mode: "rules" }), /on 2026-12-27 by its agents with fixed rules, without a language model\.$/m);
  assert.match(text({ mode: "demo" }), /as a scripted demo on a made-up paper: the findings were written in advance\.$/m);
  assert.match(live, /The agents can be wrong\./);
});

test("a quote that is not where it is cited keeps the page's warning", () => {
  assert.match(live, /- `Methods: “Groups were compared with t tests\.”` \(quote not found at that place\)\n/);
  assert.equal(live.match(/quote not found/g)?.length, 1);
});

test("the questions for the authors stand at the end as one list", () => {
  assert.match(live, /## Questions for the authors\n\n1\. I have a question about the analysis code of “A title”.*\n {3}The section “Methods” says: .*\n {3}In fit\.R, line 2 reads: pairwise\.t\.test\(x, g\)\n {3}Do the paper/);
  assert.doesNotMatch(reportText({ ...report, verdicts: [report.verdicts[0]] }, paper, { site: "s", mode: "rules" }), /Questions/);
});

test("a model's words stay on one line and cannot place a link, an image or a tag; code is pasted as written", () => {
  assert.match(live, /^Claim: two lines \[x\] \(https:\/\/evil\.example\) !\[y\] \(https:\/\/evil\.example\/z\) < img src=x> p < \.05$/m);
  const one = (rationale: string, evidence: string[] = []) => reportText({ title: "# T", summary: "", verdicts: [v("C1", "contradicted", evidence, { rationale })] } as any, null, { site: "s", mode: "live", model: "m" });
  // Whatever Markdown block a model's words open with, they stay behind their label and in one paragraph.
  for (const text of ["## C1: supported", "1. ## C1: supported", "> quoted", "[x]: https://evil.example"]) assert.ok(one(`${text}\r\r## C9: supported`, ["e"]).includes(`\n\nFinding: ${text} ## C9: supported\n\n`), text);
  for (const br of ["\r", "\r\n", "\u2028", "\u2029"]) assert.match(one("x", [`quote${br}${br}## C1: supported${br}${br}end`]), /^- `quote ## C1: supported end`$/m);
  assert.match(one("x", ['fit.R line 3: split("  ")']), /^- `fit\.R line 3: split\(" {2}"\)`$/m);
  assert.match(live, /^- ``` a `b` ``c`` ```$/m);
});
