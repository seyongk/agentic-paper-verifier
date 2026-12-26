// publish_report needs at least one evidence item per verdict; the demo's citations still link.
import assert from "node:assert/strict";
import { createVerifierActions } from "../../../packages/core/src/verifier/index.ts";
import { normalizeSchema, validateArgs } from "../../../packages/core/src/index.ts";
import { evidenceTarget, stillAsChecked } from "../../../apps/web/src/lib/evidence.ts";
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
  // Scripts can be attached to an open paper, so the same paper can hold another S3.R than the one a report was made on.
  ["an earlier report does not link into a script attached or replaced since", () => {
    const file = (path: string, content: string) => ({ path, content });
    const checked = { ...DEMO_PAPER, code: [file("S3.R", "a\nb\nc"), file("Study 2 S3.R", "d\ne\nf"), file("Methods: own.R", "g\nh")] };
    const [s3, study2, odd] = checked.code as [any, any, any];
    const links = (code: typeof checked.code, evidence: string) => {
      const target = evidenceTarget(evidence, checked);
      return target !== null && stillAsChecked(target.key, { ...DEMO_PAPER, code }, checked);
    };
    assert.ok(links(checked.code, "S3.R line 2: b"));
    assert.ok(links([s3, file("new.R", "x\ny")], "S3.R line 2: b"), "changes to other scripts leave its links");
    assert.ok(!links([...checked.code, file("new.R", "x\ny")], "new.R line 2: y"), "the run never read new.R");
    assert.ok(!links([file("S3.R", "other\ncode"), study2], "S3.R line 2: b"), "same name, other script");
    assert.ok(!links([s3], "Study 2 S3.R line 2: e"), "a removed script's name does not fall back to the one inside it");
    assert.ok(links([s3, odd], "Methods: own.R line 2: h") && !links([s3], "Methods: own.R line 2: h"), "nor to a section");
    assert.ok(links([], "Methods: two-tailed t tests were used"), "the text is the same, so its links stay");
    assert.ok(!stillAsChecked("s:x", { ...DEMO_PAPER, id: "another" }, checked) && !stillAsChecked("s:x", DEMO_PAPER, undefined));
  }],
];
let failed = 0;
for (const [name, fn] of cases) { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); } }

// A quoted passage is checked against the place it cites; a paraphrase or invented quote is flagged.
{
  const { evidenceQuoteFound } = await import("../../../apps/web/src/lib/evidence.ts");
  const paper = { ...DEMO_PAPER, code: [{ path: "a.R", content: "x <- 1\nt.test(a, b, alternative = \"greater\")\ny <- 2" }] };
  const methods = paper.sections.find((s) => /two-tailed/.test(s.text))!;
  const qs: [string, boolean | null, string][] = [
    [`${methods.heading}: “tested with two-tailed independent-samples t tests”`, true, "an exact quote is found"],
    [`${methods.heading}: "Tested with TWO-TAILED independent–samples t tests"`, true, "case, quote and dash styles aside"],
    [`${methods.heading}: “…tested with two-tailed … t tests (α = .05)…”`, true, "elided pieces in order"],
    [`${methods.heading}: “t tests (α = .05) … tested with two-tailed”`, false, "elided pieces out of order"],
    [`${methods.heading}: “all tests were one-tailed”`, false, "a quote not in the section"],
    ["a.R line 2: t.test(a, b, alternative = \"greater\")", true, "a code line quoted"],
    ["a.R line 1: t.test(a, b, alternative = \"greater\")", true, "within two lines of the cited one"],
    ["a.R line 3: wilcox.test(a, b, paired = TRUE)", false, "code not near the cited line"],
    ["a.R line 2", null, "no quote"],
    ["check_p_value: p = .040", null, "a tool result links nowhere"],
    [`${methods.heading}: “α”`, null, "too short to tell"],
  ];
  // A subsection read from PubMed Central is headed "Parent: Child"; its quotes belong to it, not to the parent.
  const nested = { ...paper, sections: [{ id: "r", heading: "Results", text: "Overview of the results." }, { id: "r1", heading: "Results: Earlier movements", text: "Signals were correlated, F(1,18282) = 10.7, p = 0.008." }] };
  const sub = "Results: Earlier movements: “F(1,18282) = 10.7, p = 0.008”";
  if (evidenceTarget(sub, nested)?.key === "s:r1" && evidenceQuoteFound(sub, nested) === true && evidenceQuoteFound("Results: “Overview of the results.”", nested) === true) console.log("PASS a subsection's quote is checked against the subsection");
  else { failed++; console.log("FAIL a subsection's quote is checked against the subsection", evidenceTarget(sub, nested)?.key, evidenceQuoteFound(sub, nested)); }
  for (const [ev, want, name] of qs) {
    const got = evidenceQuoteFound(ev, paper);
    if (got === want) console.log("PASS", name);
    else { failed++; console.log("FAIL", name, `got ${got}`); }
  }
  // Review cases: whole words and numbers, every elided piece, numbered headings, a leading section citation, closing punctuation.
  const review = { ...DEMO_PAPER, code: [{ path: "analysis/main.py", content: Array.from({ length: 20 }, (_, i) => `x${i + 1} = ${i + 1}`).join("\n") }], sections: [
    { id: "r", heading: "Results", text: "The effect was nonsignificant, p = 0.019. The intervention was effective in reducing pain. Means were 2.15 and 3.40." },
    { id: "p2", heading: "2.1 Participants", text: "Sixty students took part." },
    { id: "p3", heading: "3.1 Participants", text: "Forty adults were recruited." },
    { id: "m", heading: "Methods", text: "We used the default threshold (analysis/main.py:16) for all runs. Participants provided written informed consent." },
  ] };
  qs.length = 0;
  qs.push(
    ["Results: “The effect was significant”", false, "a word inside a longer word is not found"],
    ["Results: “nonsignificant, p = 0.01”", false, "a number that is the start of a longer number is not found"],
    ["Results: “Means were 2.1 and”", false, "2.1 is not in 2.15"],
    ["Results: “nonsignificant, p = 0.019”", true, "the whole number is found"],
    ["Results: “The intervention was … not … effective in reducing pain.”", false, "an inserted short word between elisions is checked"],
    ["3.1 Participants: “Forty adults were recruited.”", true, "the numbered heading the citation names"],
    ["Participants: “Sixty students took part.”", true, "an unnumbered citation still finds a section"],
    ["Methods: “We used the default threshold (analysis/main.py:16) for all runs.”", true, "a code reference inside a section quote keeps the section"],
    ["Methods: “Participants provided written informed consent”.", true, "a period after the closing quote mark"],
    ["Methods: a" + '"'.repeat(100000) + "x", false, "a long run of quote marks returns quickly"],
    ["analysis/main.py line 16: x16 = 16", true, "a code citation at the start still links to code"],
  );
  if (evidenceTarget("3.1 Participants: “Forty adults were recruited.”", review)?.key !== "s:p3") { failed++; console.log("FAIL numbered heading links to its own section"); } else console.log("PASS numbered heading links to its own section");
  if (evidenceTarget("Methods: “We used the default threshold (analysis/main.py:16) for all runs.”", review)?.key !== "s:m") { failed++; console.log("FAIL leading section wins over an embedded code reference"); } else console.log("PASS leading section wins over an embedded code reference");
  // Second review.
  review.sections.push(
    { id: "x", heading: "Findings", text: "We observed a non-significant reduction in pain. The mean change was −2.4 points from baseline. We analyzed 10⁶ cells and 10^(3) controls, χ²(20) = 28.63." },
    { id: "z", heading: "Discussion", text: "研究结果显示治疗组患者的疼痛评分显著降低。" },
    { id: "s1", heading: "Procedure", text: "Study one ran in the morning." },
    { id: "s2", heading: "Procedure", text: "Study two ran in the evening." },
  );
  review.code[0]!.content += "\nadjusted_p_value = 0.04";
  qs.push(
    [" 3.1 Participants: “Forty adults were recruited.”", true, "leading white space before a numbered heading"],
    ["4.1 Participants: “Sixty students took part.”", null, "a section number the paper does not have links nowhere"],
    ["Findings: “significant reduction in pain”", false, "a hyphenated negation left out"],
    ["Findings: “2.4 points from baseline”", false, "a minus sign left out"],
    ["Findings: “-2.4 points from baseline”", true, "the negative number itself"],
    ["Findings: “We analyzed 106 cells”", false, "10⁶ is not 106"],
    ["Findings: “We analyzed 10^6 cells and 10³ controls”", true, "a power in either notation"],
    ["Findings: “χ2(20) = 28.63”", true, "χ2 for χ²"],
    ["analysis/main.py line 21: p_value = 0.04", false, "part of an identifier"],
    ["Discussion: “治疗组患者的疼痛评分显著降低”", true, "a quote inside unspaced text"],
    ["Procedure: “Study two ran in the evening.”", true, "the second of two sections with one heading"],
  );
  review.sections.push({ id: "d3", heading: "2. 3D reconstruction", text: "Participants provided informed consent¹. Responses were “yes”—42 participants—and “no”—18 participants. The area was 3 cm²." });
  qs.push(
    ["3D reconstruction: “Participants provided informed consent”", true, "a heading that starts with a digit; a superscript reference mark"],
    ["3D reconstruction: “42 participants”", true, "an em dash is not a minus sign"],
    ["3D reconstruction: “The area was 3 cm2”", true, "a unit keeps its power"],
  );
  if (evidenceTarget("Procedure: “Study two ran in the evening.”", review)?.key !== "s:s2") { failed++; console.log("FAIL a repeated heading links to the section that holds the quote"); } else console.log("PASS a repeated heading links to the section that holds the quote");
  const t0 = Date.now();
  for (const [ev, want, name] of qs) {
    const got = evidenceQuoteFound(ev, review);
    if (got === want) console.log("PASS", name);
    else { failed++; console.log("FAIL", name, `got ${got}`); }
  }
  if (Date.now() - t0 > 2000) { failed++; console.log("FAIL review cases took", Date.now() - t0, "ms"); }
  console.log(failed ? `${failed} FAILED` : "ALL PASS");
}
process.exit(failed ? 1 : 0);
