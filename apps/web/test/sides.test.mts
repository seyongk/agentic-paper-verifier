// The two sides of a disagreement are this page's own: recomputed here, or copied from the paper and its files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkPercentage } from "@apv/core/verifier";
import { besideLine, sidesLine, sidesOf } from "../src/lib/sides.ts";

const paper: any = {
  id: "x",
  title: "T",
  sections: [
    { id: "r", heading: "2 Results", text: "Groups differed, t(149) = 1.301,\np = .044. The effect held, Wilks’ Λ = 0.957, F (4, 436) = 2.304, p = 0.049. Sex did not differ, χ2 (1, N = 75) = 2.47, p = 0.125. Mortality rose, HR = 1.60 (95% CI 0.90–2.84), p = .001, and OR = 0.50 (95% CI 0.90–2.84), p = .001. The group's mean age was 20.45 years (SD = 1.71, n = 30). Of 60 participants, 41 (73.2%) were women. One gave z = 1.20, p > .30." },
    { id: "m", heading: "Methods", text: "Groups were compared with pairwise Wilcoxon tests. Then we plotted them. Outliers were kept." },
  ],
  code: [{ path: "R/fit.R", content: "library(stats)\n  pairwise.t.test(x, g)\nplot(x)\nplot(y)" }],
};
/** The tool whose result `said` is. */
const toolOf = (said: string) => (/^\d+\/\d+ /.test(said) ? "check_percentage" : /mean/.test(said) ? "grim_check" : /ratio|interval/.test(said) ? "check_ratio_ci" : "check_p_value");
const v = (checks: string, said: string, more = {}): any => ({ claim_id: "C1", claim: "x", status: "contradicted", checks, rationale: "x", evidence: [`${toolOf(said)}: ${said}`], ...more });
const numbers = (x: any, p = paper) => sidesOf(x, p)?.numbers?.map((s) => s && [s.label, s.value, s.note].filter(Boolean).join(" | ")) ?? null;
const T = "t(149) = 1.301 gives p = 0.1953 (range 0.1951–0.1954 after rounding), inconsistent with reported p = .044; this changes significance at α = 0.05.";

test("a p that does not fit stands beside the one its statistic gives, with what each says at .05", () => {
  assert.deepEqual(numbers(v("t(149) = 1.301, p = .044", T)), ["The paper prints | p = .044 | significant at .05", "t(149) = 1.301 gives (two-tailed) | p = .195 | not significant at .05"]);
  assert.deepEqual(numbers(v("χ2 (1, N = 75) = 2.47, p = 0.125", "chi2(1) = 2.47 gives p = 0.1160 (range …), inconsistent with reported p = 0.125.")), ["The paper prints | p = 0.125 | not significant at .05", "χ²(1) = 2.47 gives | p = 0.116 | not significant at .05"]);
  assert.deepEqual(numbers(v("z = 1.20, p > .30", "z = 1.20 gives p = 0.2301 (range …), inconsistent with reported p > .30.")), ["The paper prints | p > .30 | not significant at .05", "z = 1.20 gives (two-tailed) | p = .230 | not significant at .05"]);
});

test("significance is left out for an F beside the statistic it was converted from", () => {
  const f = "F(4, 436) = 2.304 gives p = 0.0577 (range 0.0576–0.0577 after rounding), inconsistent with reported p = 0.049.";
  const shown = ["The paper prints | p = 0.049", "F(4, 436) = 2.304 gives | p = 0.058", "Wilks’ Λ = 0.957 beside it gives | p = 0.045–0.050 | after rounding; fits the printed p, if the design has 2 outcomes and an effect with 2 df"];
  assert.deepEqual(numbers(v("F (4, 436) = 2.304, p = 0.049", `${f} The sentence also prints Wilks’ Λ = 0.957, which F is converted from.`)), shown);
  const pillai = { ...paper, sections: [{ id: "r", heading: "Results", text: "It held, Pillai's trace = .04, F (4, 436) = 2.304, p = 0.049." }] };
  assert.deepEqual(numbers(v("F (4, 436) = 2.304, p = 0.049", f), pillai), shown.slice(0, 2), "a statistic that backs neither");
  assert.deepEqual(numbers(v("F (4, 436) = 2.304, p = 0.049", f, { claim: "The effect held, Wilks’ Λ = 0.957, F (4, 436) = 2.304, p = 0.049." })), shown, "a model that does not mention it");
});

test("ratios, means and percentages have two sides too", () => {
  assert.deepEqual(numbers(v("HR = 1.60 (95% CI 0.90–2.84), p = .001", "The ratio 1.60 with 95% CI 0.90 to 2.84 gives p = 0.1089 (range …), inconsistent with reported p = .001.")), ["The paper prints | p = .001 | significant at .05", "Its ratio and 95% interval give | p = .109 | not significant at .05"]);
  assert.deepEqual(numbers(v("OR = 0.50 (95% CI 0.90–2.84), p = .001", "The ratio 0.50 lies outside its own 95% CI 0.90 to 2.84. At least one of the three numbers is wrong.")), ["The paper prints the ratio | 0.50 | outside its own interval", "and its 95% interval | 0.90 to 2.84"]);
  // The sample paper's claims name the numbers in words of their own.
  assert.deepEqual(numbers({ ...v("", "A mean of 20.45 is impossible for n = 30; the nearest possible means are 20.43 and 20.47."), checks: undefined, claim: "The mean age was 20.45 years. (M = 20.45, SD = 1.71, n = 30)" }), ["The paper prints a mean of | 20.45", "Nearest possible for n = 30 | 20.43 or 20.47 | if each value is a whole number"]);
  assert.deepEqual(numbers(v("41 (73.2%)", "41/60 = 68.33%, not 73.2%.", { checks: undefined, claim: "Of 60 participants, 41 (73.2%) were women. (41 of 60, 73.2%)" })), ["The paper prints | 73.2%", "41 of 60 is | 68.3%"]);
});

test("a closed row says the two numbers in one line", () => {
  const line = (x: any) => {
    const { printed, label, value, note } = sidesLine(sidesOf(x, paper)!.numbers!);
    return [`${printed} → ${label} ${value}`, note ?? null];
  };
  assert.deepEqual(line(v("t(149) = 1.301, p = .044", T)), ["p = .044 → t(149) = 1.301 gives, two-tailed, p = .195", "not significant at .05"]);
  assert.deepEqual(line(v("χ2 (1, N = 75) = 2.47, p = 0.125", "chi2(1) = 2.47 gives p = 0.1160 (range …), inconsistent with reported p = 0.125.")), ["p = 0.125 → χ²(1) = 2.47 gives p = 0.116", "not significant at .05 either way"]);
  assert.deepEqual(line(v("HR = 1.60 (95% CI 0.90–2.84), p = .001", "The ratio 1.60 with 95% CI 0.90 to 2.84 gives p = 0.1089 (range …), inconsistent with reported p = .001.")), ["p = .001 → its ratio and 95% interval give p = .109", "not significant at .05"]);
  assert.deepEqual(line(v("OR = 0.50 (95% CI 0.90–2.84), p = .001", "The ratio 0.50 lies outside its own 95% CI 0.90 to 2.84. At least one of the three numbers is wrong.")), ["0.50 → outside its 95% interval: 0.90 to 2.84", null]);
  assert.deepEqual(line({ ...v("", "A mean of 20.45 is impossible for n = 30; the nearest possible means are 20.43 and 20.47."), checks: undefined, claim: "The mean age was 20.45 years. (M = 20.45, SD = 1.71, n = 30)" }), ["20.45 → nearest possible for n = 30: 20.43 or 20.47", "if each value is a whole number"]);
  assert.deepEqual(line(v("41 (73.2%)", "41/60 = 68.33%, not 73.2%.", { checks: undefined, claim: "Of 60 participants, 41 (73.2%) were women. (41 of 60, 73.2%)" })), ["73.2% → 41 of 60 is 68.3%", null]);
});

test("beside the line a closed row keeps what the rationale says more", () => {
  const percent = { value: "68.3%" };
  assert.equal(besideLine("41/60 = 68.33%, not 73.2%. 73.2% equals 41 of 56, which suggests another sample.", percent), "73.2% equals 41 of 56, which suggests another sample.");
  assert.equal(besideLine("41/60 = 68.33%, not 73.2%.", percent), "");
  assert.equal(besideLine("The code runs a one-tailed test. Recomputed p = 0.058 for F(2, 116) = 2.91.", { value: "p = .058" }), "The code runs a one-tailed test.");
  assert.equal(besideLine("A mean of 20.45 is impossible; the nearest are 20.43 and 20.47. Ages are whole years. 20.43 is close.", { value: "20.43 or 20.47" }), "Ages are whole years. 20.43 is close.");
  // A live model's row shows its whole rationale: the row passes the run's mode on.
  const panel = readFileSync(new URL("../src/components/ChatPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /const said = line && !live \? besideLine\(v\.rationale, line\) : v\.rationale;/);
  assert.equal(panel.match(/live=\{origin\.mode === "live"\}/g)?.length, 2);
});

test("the paper's own text decides what it prints, not the words a verdict names it with", () => {
  const says = (text: string) => ({ ...paper, sections: [{ id: "r", heading: "Results", text }] });
  const z = v("z = 1.20, p = .30", "Recomputing gives p = 0.2301.");
  assert.notEqual(numbers(z, says("One gave z = 1.20, p = .30.")), null);
  assert.equal(numbers(z, says("One gave z = 1.20, p = .30 × 10⁻².")), null, "a power of ten after the p");
  assert.equal(numbers(v("HR = 1.60 (95% CI 0.90–2.84), p = .001", "The interval gives p = 0.1089."), says("HR = 1.60 (95% CI 0.90–2.84), p = .001 for interaction.")), null, "another test's p");
  const adjusted = says("adj. HR = 1.60 (95% CI 0.90–2.84), p = .001 for interaction. adj. OR = 1.60 (95% CI 0.90–2.84), p = .001.");
  assert.equal(numbers(v("adj. HR = 1.60 (95% CI 0.90–2.84), p = .001", "The interval gives p = 0.1089."), adjusted), null, "another adjusted ratio");
  const two = says("Attention: F(4, 436) = 2.304, p = 0.049. Memory: Wilks’ Λ = 0.957, F(4, 436) = 2.304, p = 0.049.");
  assert.equal(numbers(v("F(4, 436) = 2.304, p = 0.049", "Recomputed p = 0.0577."), two)?.length, 2, "a Λ that stands beside one of two");
  assert.match(numbers(v("F(2, 200) = 3.00, p = .005", "Recomputed p = 0.0520."), says("Wilks’ Λ = .9, F(2, 200) = 3.00, p = .005."))?.[2] ?? "", /^Wilks’ Λ = \.9 beside it gives \| p ≤ \.\d+ \| after rounding; fits/, "a Λ with one decimal");
  assert.match(numbers(v("F(2, 180) = 5.00, p = .0001", "p = 0.0077"), says("Wilks’ Λ = .900, F(2, 180) = 5.00, p = .0001."))?.[2] ?? "", /gives \| p = 7\.24e-5–/, "a range is rounded outward");
  const both = says("Mortality HR = 1.60 (95% CI 0.90–2.84), p = .001 for interaction. Falls OR = 1.60 (95% CI 0.90–2.84), p = .001.");
  assert.equal(numbers(v("HR = 1.60 (95% CI 0.90–2.84), p = .001", "The interval gives p = 0.1089."), both), null, "another ratio with the same numbers");
  const joined = says("It held, Wilks’Λ = 0.957, F(4, 436) = 2.304, p = 0.049.");
  assert.equal(numbers(v("F(4, 436) = 2.304, p = 0.049", "Recomputing from F gives p = 0.0577."), joined)?.[0], "The paper prints | p = 0.049", "no space before the Λ");
  assert.deepEqual(numbers(v("F (4, 436) = 2.304, p = 0.049", "Recomputing from F gives p = 0.0577."))?.slice(0, 2), ["The paper prints | p = 0.049", "F(4, 436) = 2.304 gives | p = 0.058"], "the Λ stands in the paper only");
});

test("a verdict is about a number when it cites the tool's result for it, whatever else it says", () => {
  const about = (checks: string, evidence: string[], rationale = "x") => numbers(v(checks, "", { evidence, rationale })) !== null;
  const t = "t(149) = 1.301, p = .044";
  assert.deepEqual(
    [["check_p_value: p = 0.195"], ["website_check_p_value returned recomputedP 0.1953"], ["check_p_value: consistent"], ["check_p_value: p = 1.195"], ["grim_check: 0.1953"], ["The log has 0.1953"], []].map((e) => about(t, e)),
    [true, true, false, false, false, false, false],
  );
  assert.equal(about(t, [], "The unadjusted p = .1953 and the printed one are both right. The sign is wrong."), false, "a rationale alone");
  assert.equal(numbers(v("40/100 (50%)", "", { evidence: ["check_percentage: 40/85 = 47.06%, not 50%."] }), { ...paper, sections: [{ id: "r", heading: "Results", text: "At follow-up 40/100 (50%) responded." }] }), null, "a count that reads like the share");
  assert.equal(numbers(v("41/60 (73.2%)", "", { evidence: ["check_percentage: 41/56 = 73.21%, not 68.3%."] }), { ...paper, sections: [{ id: "r", heading: "Results", text: "Women were 41/60 (73.2%)." }] }), null, "the abstract's share held against another count");
  assert.equal(about(t, ["check_p_value: t(149) = 1.301 gives p = 0.1953, inconsistent with reported p = .019."]), false, "another printed p");
  const abstract = { ...paper, sections: [{ id: "r", heading: "Results", text: "It survived (z = 2.10, p < .05). After Bonferroni correction it did not (z = 2.10, p > .05)." }] };
  assert.equal(numbers(v("z = 2.10, p > .05", "", { evidence: ["check_p_value: z = 2.10 gives p = 0.0357, consistent with reported p < .05."] }), abstract), null, "the same limit the other way");
  assert.equal(numbers(v("41/60 (50.0%)", "", { evidence: ["check_percentage: 32/64 = 50.00% versus reported 68.3%."] }), { ...paper, sections: [{ id: "r", heading: "Results", text: "It was 41/60 (50.0%)." }] }), null, "the other arm's count");
  const means = { ...paper, sections: [{ id: "r", heading: "Results", text: "The mean score was 3.12 (SD = 0.78, n = 10), later 3.14." }] };
  const grim = (m: string) => numbers({ ...v("", "", { evidence: [`grim_check: A mean of ${m} is impossible for n = 10; the nearest possible means are 3.10 and 3.20.`] }), checks: undefined, claim: "The mean score was 3.12 (SD = 0.78, n = 10)" }, means) !== null;
  assert.deepEqual([grim("3.12"), grim("3.14")], [true, false], "a mean with the same neighbours");
  const items = v("", "", { evidence: ["grim_check: A mean of 3.12 is impossible for n = 10 with 2 items; the nearest possible means are 3.10 and 3.15."] });
  assert.equal(numbers({ ...items, checks: undefined, claim: "The mean score was 3.12 (SD = 0.78, n = 10)" }, means), null, "a mean of two items has other neighbours");
  assert.equal(about("41 (73.2%)", [], "41 of 60 participants (68.3% unweighted) were men."), false);
  assert.equal(numbers(v("t(149) = 1.301, p = .195", "p = 0.1953"), { ...paper, sections: [{ id: "r", heading: "Results", text: "It was t(149) = 1.301, p = .195." }] }), null, "a p that fits");
});

test("the recomputed number is written with the decimals that tell it from the printed one and from .05", () => {
  const says = (text: string, rationale: string) => numbers(v(text, rationale), { ...paper, sections: [{ id: "r", heading: "Results", text: `It was ${text}.` }] })?.[1];
  assert.equal(says("z = 1.9599, p = .010", "Recomputed p = 0.0500."), "z = 1.9599 gives (two-tailed) | p = .05001 | not significant at .05");
  assert.equal(says("F(2, 2) = 18.999999, p = .010", "Recomputed p = 0.0500."), "F(2, 2) = 18.999999 gives | p = .050000003 | not significant at .05");
  assert.equal(says("z = 1.200000, p < .2301", "Recomputed p = 0.230."), "z = 1.200000 gives (two-tailed) | p = .23014");
  assert.equal(says("t(20) = 6.00, p = .0004", "Recomputed p = 7.24e-6."), "t(20) = 6 gives (two-tailed) | p = 7.24e-6 | significant at .05".replace("= 6 ", "= 6.00 "));
  assert.equal(says("z = 4.0000, p = 6.330e-5", "Recomputed p = 6.33e-5."), undefined, "the p said again");
  assert.equal(says("z = 4.0000, p = 6.327e-5", "Recomputed p = 6.33e-5."), "z = 4.0000 gives (two-tailed) | p = 6.33e-5 | significant at .05");
  assert.equal(says("52/55 (94.6%)", "52/55 = 94.545%, not 94.6%."), "52 of 55 is | 94.5%");
});

test("no numbers are shown that the paper, this page and the verdict do not share", () => {
  assert.equal(numbers(v("t(149) = 1.302, p = .044", T)), null, "a statistic the paper does not print");
  assert.equal(numbers(v("t(149) = 1.301, p = .04", T)), null, "a p with its last digit left out");
  assert.equal(numbers(v("t(149) = 1.301, p = .044", T.replace("0.1953", "0.9999"))), null, "a rationale with a number this page does not get");
  assert.equal(numbers(v("t(149) = 1.301, p = .044", T, { status: "inconclusive" })), null, "a result left to the reader");
  assert.equal(numbers(v("t(149) = 1.301, p = .044", T), null), null, "no paper");
  assert.equal(numbers({ ...v("", T, { evidence: [`check_p_value: ${T}`, "check_p_value: F(4, 436) = 2.304 gives p = 0.0577."] }), checks: undefined, claim: "Groups differed, t(149) = 1.301, p = .044, F (4, 436) = 2.304, p = 0.049." }), null, "two results in one claim");
});

const SAID = "Methods: “compared with pairwise Wilcoxon tests”";
const LINE = "R/fit.R line 2: pairwise.t.test(x, g)";
const cited = (evidence: string[], more = {}, on = paper) => sidesOf(v("", "The code runs t tests.", { checks: undefined, evidence, ...more }), on)?.cited ?? null;

test("a sentence and the code line that contradicts it are copied from the paper and the file", () => {
  assert.deepEqual(cited([LINE, SAID]), {
    paper: [{ evidence: SAID, whole: false, where: "Methods", text: "Groups were compared with pairwise Wilcoxon tests." }],
    code: [{ evidence: LINE, whole: true, where: "R/fit.R line 2", text: "pairwise.t.test(x, g)" }],
  });
});

test("a side without a quote that is there is not shown, and a third place stays in the list", () => {
  assert.equal(cited([SAID]), null);
  assert.equal(cited([LINE]), null);
  assert.equal(cited([LINE, "Methods: “compared with pairwise t tests”"]), null, "words the paper does not have");
  assert.equal(cited(["R/fit.R line 1: pairwise.t.test(x, g)", SAID]), null, "a line next to the cited one");
  assert.equal(cited([LINE, SAID], { status: "inconclusive" }), null);
  assert.equal(cited([LINE, "Methods: “Compared with pairwise wilcoxon tests”"]), null, "a quote in other letters stays as the verdict has it");
  assert.notEqual(cited([LINE, "Methods: “Groups were compared … Then we plotted them.”"]), null);
  assert.equal(cited(["Only the sensitivity analysis uses it: R/fit.R line 2: pairwise.t.test(x, g)", SAID]), null, "words of the verdict before the citation stay to be read");
  assert.equal(cited(["fit.R (sensitivity analysis only), fit.R line 2: pairwise.t.test(x, g)", SAID]), null, "words after a first file name too");
  assert.notEqual(cited(["fit.R line 2: pairwise.t.test(x, g)", SAID]), null, "a file by its name");
  const forwards = { ...paper, code: [{ path: "R/fit.R", content: "fit <- function(...) lm(y ~ x, data = d)" }] };
  assert.equal(cited(["R/fit.R line 1: fit <- function(...) lm(y ~ x, ...)", SAID], {}, forwards), null, "R's own dots are no gap in a quote");
  assert.notEqual(cited(["R/fit.R line 1: fit <- function(...) lm(y ~ x, data = d)", SAID], {}, forwards), null);
  const line = (content: string, quote: string) => cited([`R/fit.R line 1: ${quote}`, SAID], {}, { ...paper, code: [{ path: "R/fit.R", content }] })?.code[0]?.text ?? null;
  assert.equal(line('d <- d[d$arm == "active placebo", ]', 'd$arm == "active"'), null, "a shortened label");
  assert.equal(line('levels = c("active control", "treatment")', '"control", "treatment"'), null, "marks of the code's own");
  const whole = (content: string, quote: string) => cited([`R/fit.R line 1: ${quote}`, SAID], {}, { ...paper, code: [{ path: "R/fit.R", content }] })?.code[0]?.whole ?? null;
  assert.deepEqual([whole("pairwise.t.test(x, g)", "t.test(x, g)"), whole("lm(y ~ `baseline blood pressure`)", "`blood pressure`"), whole("  lm(y ~ x)", "lm(y ~ x)"), whole("lm(y ~ x, data = d)", "lm(y ~ x, …"), whole("df$group_original <- df$group", "df$group")], [false, false, true, true, false], "a part of a line stays in the list as the verdict has it");
  const labels4 = { ...paper, sections: [{ id: "m", heading: "Methods", text: "Progression was coded “no response” at follow-up. Remission was coded “response” at follow-up." }] };
  assert.equal(cited([LINE, "Methods: “response”"], {}, labels4), null, "a word that stands in two sentences");
  const again = { ...paper, sections: [{ id: "m", heading: "Methods", text: "We excluded those who chose “not willing to participate again”. We included those who chose “willing to participate again”." }] };
  assert.deepEqual(["willing to participate again", "We included those who chose “willing to participate again”."].map((q) => cited([LINE, `Methods: “${q}”`], {}, again)?.paper[0]?.text ?? null), [null, "We included those who chose “willing to participate again”."], "words that stand in two sentences");
  assert.equal(line("d$Treatment <- factor(d$treatment_arm)", "d$treatment"), null, "another variable");
  assert.equal(line('codes = {"no active treatment": 0, "drug": 1}', '"active treatment":'), null, "part of a key");
  assert.equal(line('f <- strsplit(row, "  ")', 'f <- strsplit(row, " ")'), null, "one space for two");
  assert.deepEqual(['d$arm == "active placebo"', '“d[d$arm == "active placebo", ]”', "`d <- d[…, ]`"].map((q) => line('d <- d[d$arm == "active placebo", ]', q) !== null), [true, true, true]);
  const labels = { ...paper, sections: [{ id: "m", heading: "Methods", text: "The groups were “sham surgery”, “medication”, and “observation”." }] };
  assert.equal(cited([LINE, "Methods: “surgery”, “medication”"], {}, labels), null, "the paper's own marks around two labels");
  assert.equal(cited([LINE, "Methods: “The groups were “sham surgery”, “medication”, and “observation”.”"], {}, labels)?.paper[0]?.text, "The groups were “sham surgery”, “medication”, and “observation”.", "marks inside the quoted sentence");
  const coded = { ...paper, sections: [{ id: "m", heading: "Methods", text: 'The comparator was coded as "active placebo".' }] };
  assert.deepEqual(['The comparator was coded as "active"', '"The comparator was coded as "active""', '“The comparator was coded as "active placebo".”', 'coded as "active placebo"', "“The comparator was coded.”"].map((q) => cited([LINE, `Methods: ${q}`], {}, coded) !== null), [false, false, true, true, true]);
  assert.equal(cited([LINE, SAID.replace("Methods", "2.2 Methods")]), null, "a section number the paper does not have");
  assert.equal(cited([LINE, "Results: “Groups differed, t(149) = 1.301, p = .044.”"])?.paper[0]?.where, "2 Results", "a number left out");
  const notebook = { ...paper, code: [{ path: "fit.ipynb", content: "# Compare with t tests\nt.test(x)" }] };
  const inNotebook = (line: string) => sidesOf(v("", "x", { checks: undefined, evidence: [line, SAID] }), notebook)?.cited?.code[0]?.text ?? null;
  assert.deepEqual([inNotebook("fit.ipynb line 1: Compare with t tests"), inNotebook("fit.ipynb line 2: t.test(x)")], [null, "t.test(x)"], "a notebook's text cell is no code");
  assert.equal(sidesOf(v("", "x", { checks: undefined, evidence: ["fit.ipynb line 2: t.test(x)", SAID] }), notebook)?.cited?.code[0]?.where, "fit.ipynb, line 2 as shown here");
  const four = cited([LINE, "R/fit.R line 1: library(stats)", "R/fit.R line 3: plot(x) ", SAID])!;
  assert.deepEqual(four.code.map((c) => c.where), ["R/fit.R line 2", "R/fit.R line 1"]);
});

test("a percentage that does not fit is given with the decimals that tell it from the printed one", () => {
  assert.equal(checkPercentage(52, 55, "94.6").explanation, "52/55 = 94.545%, not 94.6%.");
  assert.equal(checkPercentage(41, 60, "73.2").explanation, "41/60 = 68.33%, not 73.2%.");
  assert.equal(checkPercentage(41, 60, "68.3").explanation, "41/60 = 68.33%, consistent with 68.3%.");
});
