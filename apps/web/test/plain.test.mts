// The plain sentence and the authors' question for a p mismatch are read from the rules' own words.
import assert from "node:assert/strict";
import test from "node:test";
import { authorQuestion, keepsSignificance, plainMeaning } from "../src/lib/plain.ts";

const v = (checks: string, rationale: string, status = "contradicted"): any => ({ claim_id: "C1", claim: "x", status, checks, rationale, evidence: [`Results: Groups: “${checks}”`] });
const changes = v("t (149) = 1.301, p= 0.044", "t(149) = 1.301 gives p = 0.1953 (range 0.1951–0.1954 after rounding), inconsistent with reported p = 0.044; this changes significance at α = 0.05.");
const same = v("F(8,231) = 6.76, p = 0.009", "F(8, 231) = 6.76 gives p = 5.80e-8 (range 5.71e-8–5.88e-8 after rounding), inconsistent with reported p = 0.009. Whether it is significant at α = .05 does not change.");
const wilks = v("F (4, 436) = 2.304, p = 0.049", "F(4, 436) = 2.304 gives p = 0.0577 (range 0.0576–0.0577 after rounding), inconsistent with reported p = 0.049. The sentence also prints Wilks’ Λ = 0.957, which F is converted from. If so, the printed F is the number that disagrees, and the printed p agrees with Λ.");
const paper: any = { title: "A title", doi: "10.5555/x", sections: [{ id: "r", heading: "Results: Groups", text: `Groups differed, ${changes.checks}. The effect held, Wilks’ Λ = 0.957, ${wilks.checks}, η2 = 0.022. A third test gave z = 1.20,\np = .01.` }] };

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
  const without = { ...paper, sections: [{ ...paper.sections[0], text: paper.sections[0].text.replace("Wilks’ Λ = 0.957, ", "") }] };
  assert.doesNotMatch(authorQuestion(wilks, without)!, /Wilks/, "a Λ only the rationale speaks of");
  assert.doesNotMatch(authorQuestion(v("z = 1.20, p = .01", "z = 1.20 gives p = 0.2301 (range 0.2263–0.2340 after rounding), inconsistent with reported p = .01; this changes significance at α = 0.05."), paper)!, /degrees of freedom/);
  assert.equal(authorQuestion({ ...changes, rationale: changes.rationale.replace("0.1953", "0.9999") }, paper), null, "a rationale in the tool's words with a number this page does not get");
  assert.equal(authorQuestion(v("t (149) = 1.302, p= 0.044", changes.rationale), paper), null, "numbers the paper does not print");
  assert.equal(authorQuestion(v("t (149) = 1.301, p= 0.04", changes.rationale.replace("0.044", "0.04")), paper), null, "a p with its last digit left out");
});

const doc: any = {
  ...paper,
  sections: [{ id: "m", heading: "Methods: Statistics", text: "The cutoff was 5 mHz with α at 0.5%. Groups were compared with pairwise Wilcoxon tests.\nThen we plotted them." }],
  code: [{ path: "R/fit.R", content: "library(stats)\n  pairwise.t.test(x, g)", from: "github.com/lab/study at commit aaaaaaa" }],
};
const SAID = "Methods: Statistics: “Groups were compared with pairwise Wilcoxon tests.”";
const code = (evidence = ["R/fit.R line 2: pairwise.t.test(x, g)", SAID], status = "contradicted") => ({ claim_id: "C1", claim: "x", status, rationale: "The authors made an error here.", evidence }) as any;

test("a code line that contradicts the paper gets a question of the line and the sentence, without the model's words", () => {
  assert.equal(
    authorQuestion(code(), doc),
    [
      "I have a question about the analysis code of “A title” (doi:10.5555/x).",
      "The section “Methods: Statistics” says: “Groups were compared with pairwise Wilcoxon tests.”",
      "In R/fit.R (github.com/lab/study at commit aaaaaaa), line 2 reads: pairwise.t.test(x, g)",
      "Do the paper and the code describe the same step here? If so, which of the two was used for the reported results?",
    ].join("\n"),
  );
  assert.match(authorQuestion(code(["R/fit.R line 1: library(stats)", "R/fit.R line 9: gone(x)", ...code().evidence]), doc)!, /, line 1 reads: library\(stats\)\nIn .*, line 2 reads: pairwise/, "every line the verdict cites and the file holds");
  assert.equal(authorQuestion(code(undefined, "inconclusive"), doc), null, "an uncertain one is for the reader to look at first");
  for (const evidence of [
    ["R/fit.R line 2: pairwise.t.test(x, g)"],
    ["R/fit.R line 1: pairwise.t.test(x, g)", SAID],
    ["R/fit.R line 2: wilcox.test(x, g)", SAID],
    ["R/fit.R line 2: pairwise.t.test(x, g)", "Methods: Statistics: “Groups were compared with t tests only.”"],
  ])
    assert.equal(authorQuestion(code(evidence), doc), null, evidence.join(" | "));
});

test("the question quotes the paper's own words, whatever a model made of them", () => {
  const said = (quote: string, d = doc) => /says: “(.*)”\nIn /s.exec(authorQuestion(code([code().evidence[0], quote]), d) ?? "")?.[1];
  assert.equal(said("Methods: Statistics: “the cutoff was 5 MHz with α at 0.5.”"), "The cutoff was 5 mHz with α at 0.5%.");
  assert.equal(said('Methods: Statistics: "compared with pairwise Wilcoxon tests"'), "Groups were compared with pairwise Wilcoxon tests.", "straight marks, part of a sentence");
  assert.equal(said("Methods: Statistics: “… pairwise Wilcoxon tests. … plotted them …”"), "Groups were compared with pairwise Wilcoxon tests. Then we plotted them.", "over two sentences");
  const marked = { ...doc, sections: [{ id: "m", heading: "Methods “Pilot”", text: "We used paired tests." }] };
  assert.equal(said("Methods “Pilot”: “We used paired tests.”", marked), "We used paired tests.");
  const text = (text: string) => ({ ...doc, sections: [{ id: "m", heading: "Methods", text }] });
  assert.equal(said("Methods: “Drug A improved survival.”", text("We found no evidence that\nDrug A improved survival.")), "We found no evidence that Drug A improved survival.", "a line break inside a sentence");
  assert.equal(said("Methods: “The cutoff was 5 MHz.”", text("The cutoff was 5 mHz. The cutoff was 5 MHz.")), "The cutoff was 5 MHz.", "the sentence written so comes first");
  for (const not of ["nonsignificant", "non-significant", "non\u2011significant", "Non\u2010significant"]) assert.equal(said("Methods: “significant reduction in pain”", text(`The pilot showed a ${not} reduction in pain. The main trial showed a significant reduction in pain.`)), "The main trial showed a significant reduction in pain.", not);
  const dims = { ...doc, sections: ["images", "volumes"].map((x, i) => ({ id: `s${i}`, heading: `${i + 2}D reconstruction`, text: `We used linear interpolation for ${x}.` })) };
  assert.match(authorQuestion(code([code().evidence[0], "3D reconstruction: “We used linear interpolation”"]), dims)!, /“3D reconstruction” says: “We used linear interpolation for volumes\.”/);
  const long = { ...doc, sections: [{ id: "m", heading: "Methods", text: "We compared many groups in this study. ".repeat(3000) + "We used paired tests." }] };
  const started = performance.now();
  assert.equal(said("Methods: “We used paired tests.”", long), "We used paired tests.");
  assert.equal(said(`Methods: ${"“".repeat(100_000)}We used paired tests.`, long), "We used paired tests.");
  assert.ok(performance.now() - started < 3000, `${performance.now() - started} ms`);
});

test("the question names the file that was cited, and only lines a notebook's authors have", () => {
  const files = { ...doc, code: [{ ...doc.code[0], path: "old/fit.R", from: "the old one" }, { ...doc.code[0], path: "fit.R", from: "the new one" }] };
  assert.match(authorQuestion(code(["fit.R line 2: pairwise.t.test(x, g)", SAID]), files)!, /\nIn fit\.R \(the new one\)/);
  assert.match(authorQuestion(code(["old/fit.R line 2: pairwise.t.test(x, g)", SAID]), files)!, /\nIn old\/fit\.R \(the old one\)/);
  const twins = { ...files, code: [files.code[0], { ...files.code[1], path: "new/fit.R" }] };
  assert.equal(authorQuestion(code(["fit.R line 2: pairwise.t.test(x, g)", SAID]), twins), null, "one of two, not said which");
  const inside = { ...doc, code: ["old/Study 2 fit.R", "new/Study 2 fit.R", "fit.R"].map((path) => ({ ...doc.code[0], path })) };
  assert.equal(authorQuestion(code(["Study 2 fit.R line 2: pairwise.t.test(x, g)", SAID]), inside), null, "nor the shorter name inside it");
  const two = { ...doc, code: ["Sensitivity analysis.R", "analysis.R"].map((path) => ({ ...doc.code[0], path })) };
  assert.match(authorQuestion(code(["./Sensitivity analysis.R line 2: pairwise.t.test(x, g)", SAID]), two)!, /\nIn Sensitivity analysis\.R /);
  assert.equal(authorQuestion(code(["src/Sensitivity analysis.R line 2: pairwise.t.test(x, g)", SAID]), two), null, "in a folder none of them is in");
  const notebook = { ...doc, code: [{ path: "fit.ipynb", content: "# %% [markdown]\n# Analysis plan\n\n# %%\npairwise.t.test(x, g)" }] };
  assert.match(authorQuestion(code(["fit.ipynb line 5: pairwise.t.test(x, g)", SAID]), notebook)!, /\nIn fit\.ipynb, a cell has the line: pairwise\.t\.test\(x, g\)\n/);
  assert.equal(authorQuestion(code(["fit.ipynb line 1: # %% [markdown]", "fit.ipynb line 2: # Analysis plan", SAID]), notebook), null);
});
