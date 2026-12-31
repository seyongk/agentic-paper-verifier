// Ratios against their confidence intervals: the formula, the patterns, and the words shown for them.
import assert from "node:assert/strict";
import test from "node:test";
import { checkRatioCi, checkReportedP, findRatios, findReportedNumbers, grimTest, findReportedTests, pValue } from "../../../packages/core/src/verifier/index.ts";
import { authorQuestion, plainMeaning } from "../src/lib/plain.ts";

const check = (estimate: string, lower: string, upper: string, comparator?: "=" | "<" | ">", reportedP?: string) => checkRatioCi({ estimate, lower, upper, ...(comparator ? { comparator, reportedP: reportedP! } : {}) });

test("p from an interval matches Altman and Bland's worked example", () => {
  // BMJ 2011;343:d2304: a ratio of 0.81 with 95% CI 0.70 to 0.94 gives z = 2.80 and P = 0.005.
  const r = check("0.81", "0.70", "0.94", "=", ".005");
  assert.equal(r.status, "consistent");
  assert.ok(Math.abs(r.recomputedP! - 0.005) < 0.0005, String(r.recomputedP));
});

test("a mismatch is an error only when it is large and changes significance", () => {
  assert.equal(check("1.50", "1.20", "1.88", "=", ".30").status, "inconsistent");
  assert.equal(check("1.20", "0.80", "1.80", "<", ".001").status, "inconsistent");
  // Far apart on the same side of .05, or on different sides but close: for the reader.
  assert.equal(check("0.60", "0.50", "0.72", "=", ".04").status, "differs");
  assert.equal(check("1.50", "1.01", "2.23", "=", ".06").status, "differs");
  // A likelihood-ratio p beside a Wald interval.
  assert.equal(check("5.75", "1.78", "18.6", "=", ".002").status, "consistent");
  assert.equal(check("1.50", "1.20", "1.88").status, "consistent");
});

test("a ratio outside or off the center of its interval, and limits the wrong way round", () => {
  assert.equal(check("1.25", "1.31", "1.90").status, "outside");
  assert.equal(check("1.21", "1.32", "1.30").status, "outside");
  // The interval of the log ratio printed beside the ratio: ln 1.67 = 0.513 is its middle.
  assert.match(check("1.670", "0.021", "1.005", "=", ".041").explanation, /interval of the log ratio; for the ratio itself that is 1\.02 to 2\.73\.$/);
  assert.doesNotMatch(check("1.62", "1.12", "1.33").explanation, /log ratio/);
  assert.match(check("1.2", "0.20", "0.24").explanation, /middle of the interval, 0\.22, fits the logarithm of the ratio, 0\.182, allowing for rounding/);
  assert.match(check("1.003", "0.002", "0.004").explanation, /that is 1\.002 to 1\.004\.$/);
  assert.match(check("1.2", "1.27", "1.21").explanation, /outside them only by rounding/);
  // Some papers print every interval from high to low.
  assert.equal(check("1.16", "1.31", "1.04").status, "reversed");
  assert.equal(check("1.57", "1.06", "1.65").status, "asymmetric");
  // Rounding alone never makes one: the printed limits of a narrow interval are coarse.
  assert.equal(check("1.01", "1.00", "1.03").status, "consistent");
  assert.throws(() => check("0", "0.5", "1.5"));
  assert.throws(() => check("1.0", "1.0", "1.0"));
});

test("the forms papers print", () => {
  const one = (t: string) => {
    const [x, ...more] = findRatios(t);
    assert.equal(more.length, 0, t);
    if (!x) return null;
    // The page checks the matched text again on its own, so it must read the same.
    const again = findReportedNumbers(x.text)[0];
    assert.deepEqual({ ...again, index: 0 }, { ...x, index: 0 }, t);
    return [x.estimate, x.lower, x.upper, x.level, x.comparator ?? "", x.reportedP ?? ""].join(" ");
  };
  assert.equal(one("higher odds (OR = 1.90, 95% CI: 1.14–3.16, P = 0.014) and"), "1.90 1.14 3.16 95 = 0.014");
  assert.equal(one("adjusted hazard ratio (aHR) 0.34 (95% CI, 0.17 to 0.69); p<0.001)"), "0.34 0.17 0.69 95 < 0.001");
  assert.equal(one("risk ratio of 1·21, 95% confidence interval [1·02; 1·44], p-value = 0·03."), "1.21 1.02 1.44 95 = 0.03");
  assert.equal(one("OR = 1.90, p = .014, 95% CI [1.14, 3.16]"), "1.90 1.14 3.16 95 = .014");
  assert.equal(one("[HR (95%CI) = 1.106 (0.942,1.299)]"), "1.106 0.942 1.299 95  ");
  assert.equal(one("RR 0.80 (99% CI 0.70-0.91)"), "0.80 0.70 0.91 99  ");
  // A p for something else is not this ratio's.
  assert.equal(one("HR 0.80 (95% CI 0.70-0.91), p = 0.30 for interaction"), "0.80 0.70 0.91 95  ");
  assert.equal(one("the odds were 1.90 (95% CI 1.14 to 3.16)"), null);
  assert.equal(one("mean difference 1.90 (95% CI 1.14 to 3.16)"), null);
});

test("texts that look like a ratio's p or interval and are not", () => {
  const read = (t: string) => findRatios(t).map((x) => `${x.estimate} ${x.comparator ?? ""} ${x.reportedP ?? ""}`.trim());
  assert.deepEqual(read("OR = 2.00, 95% CI 1.47–2.72, p = 1.0e−5."), ["2.00 = 1.0e-5"]);
  assert.deepEqual(read("OR = 2.00, 95% CI 1.47–2.72 × 10, p = .01."), []);
  assert.deepEqual(read("HR 0.80 (95% CI 0.70–0.91), p = 0.30 (interaction)."), ["0.80"]);
  assert.deepEqual(read("HR 0.80 (95% CI 0.70–0.91), p = 0.30 (test for interaction)."), ["0.80"]);
  assert.deepEqual(read("For noninferiority (margin 1.25), HR = 1.02 (95% CI 0.93–1.12), p < 0.001."), ["1.02"]);
  assert.deepEqual(read("The log odds ratio was 1.00 (95% CI 0.80–1.20), p < .001."), []);
  assert.deepEqual(read("Resting heart rate was similar to baseline (HR 72.0, 95% CI 70.0–74.0, p = .42)."), []);
  assert.deepEqual(read("Heart rate rose (HR 4.0, 95% CI 3.0–5.0, p = .42)."), []);
});

test("coarse limits: a lower limit of 0, and rounding ranges are jointly possible", () => {
  assert.equal(check("0.01", "0.00", "0.10", "<", ".001").status, "consistent");
  assert.equal(check("0.01", "0.00", "0.10", "=", ".80").status, "inconsistent");
  // The p shown lies in the range it is shown with.
  const off = check("1.1", "0.98", "1.14", "=", ".001");
  assert.ok(off.recomputedP! >= off.pRange![0] && off.recomputedP! <= off.pRange![1]);
  assert.equal(check("1.01", "1.01", "1.02", "=", ".30").status, "inconsistent");
});

test("a rounded fraction is not a count of a sample", () => {
  assert.deepEqual(findReportedNumbers("More than 2/3(66.2%) of participants had one."), []);
  assert.deepEqual(findReportedNumbers("Nearly 1/20 (4.8%) of participants reported symptoms."), []);
  assert.equal(findReportedNumbers("It failed in 2/3 (66.7%) of animals.").length, 1);
  assert.equal(findReportedNumbers("More than 41/60 (68.3%) did.").length, 1);
});

test("GRIM names both printings of a mean halfway between two", () => {
  assert.deepEqual(grimTest("3.14", 8).nearestPossible, [3.13, 3.12]);
  // The tool also answers other sites' agents, which see no note beside it: it states its own condition.
  assert.equal(grimTest("20.45", 30).explanation, "If every value is a whole number, a mean of 20.45 is impossible for n = 30; the nearest possible means are 20.43 and 20.47.");
});

test("a df printed after the statistic", () => {
  const read = (t: string) => findReportedTests(t).map((x) => [x.test, x.df1, x.df2, x.value, x.comparator, x.reportedP]);
  assert.deepEqual(read("χ² = 6.276, df = 8, p = 0.616"), [["chi2", 8, undefined, "6.276", "=", "0.616"]]);
  assert.deepEqual(read("t = −2.10, df = 58, p = .04"), [["t", 58, undefined, "-2.10", "=", ".04"]]);
  assert.deepEqual(read("F = 3.10, df = 2, 57, p = .05"), [["F", 2, 57, "3.10", "=", ".05"]]);
  assert.deepEqual(read("χ² = 27.63, df = 2, p = 1.0e−6."), [["chi2", 2, undefined, "27.63", "=", "1.0e-6"]]);
  assert.deepEqual(read("χ2 = 4.14, p = 0.126"), []);
});

test("p for a very large df, and an inequality that leaves significance open", () => {
  // At its mean, a gamma variable's upper tail is .5 - 1 / (3√(2πa)) for a large shape a = df / 2.
  assert.ok(Math.abs(pValue("chi2", 100000, 100000) - (0.5 - 1 / (3 * Math.sqrt(2 * Math.PI * 50000)))) < 1e-5);
  const open = checkReportedP({ test: "chi2", value: "12.00", df1: 2, reportedP: ".01", comparator: ">" });
  assert.deepEqual([open.consistent, open.decisionError], [false, false]);
});

test("a long text cannot make the patterns slow", () => {
  for (const s of ["OR ", "OR = 1.90, 95% CI ", "HR (95% CI", "1.90 (", "p = .01, ", "OR    1.90      p    = .01      95% CI            \n"]) {
    const start = performance.now();
    findReportedNumbers(s.repeat(40_000 / s.length));
    assert.ok(performance.now() - start < 1500, s);
  }
});

test("a ratio of 1 in a very narrow interval fits p = 1.00", () => {
  const r = check("1.0", "0.9999", "1.0001", "=", "1.00");
  assert.equal(r.status, "consistent", r.explanation);
  assert.ok(r.pRange![1] > 0.999, String(r.pRange));
  // Unrounded limits 1.000025 and 1.0001 round to these and give p = .001.
  assert.equal(check("1.0", "1.0", "1.0001", "=", ".001").status, "consistent");
});

test("the p range covers every p that rounding allows", () => {
  let s = 7;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const d = 1 + Math.floor(rnd() * 3);
    const b = (rnd() - 0.5) * 2;
    const se = 0.02 + rnd() * 0.5;
    const [e, l, u] = [b, b - 1.959964 * se, b + 1.959964 * se].map((x) => Math.exp(x).toFixed(d)) as [string, string, string];
    if (Number(e) === 0 || l === u) continue;
    const r = check(e, l, u);
    if (!r.pRange) continue;
    const p = pValue("z", b / se);
    assert.ok(p >= r.pRange[0] * (1 - 1e-4) - 1e-12 && p <= r.pRange[1] * (1 + 1e-4) + 1e-12, `${e} (${l}, ${u}): ${p} not in ${r.pRange}`);
  }
});

test("impossible printed numbers are refused, and a plus sign keeps the precision", () => {
  const p = (test: any, value: string, reportedP: string, df1?: number, df2?: number) => checkReportedP({ test, value, reportedP, comparator: "=", ...(df1 ? { df1 } : {}), ...(df2 ? { df2 } : {}) });
  assert.throws(() => p("r", "1.20", ".001", 30), /between -1 and 1/);
  assert.throws(() => p("F", "-2.30", ".05", 1, 30), /F cannot be negative/);
  assert.throws(() => p("chi2", "-2.30", ".05", 1), /cannot be negative/);
  assert.throws(() => p("z", "2.10", "1.4"), /between 0 and 1/);
  assert.throws(() => check("1.90", "1.14", "3.16", "=", "1.4"), /from 0 to 1/);
  assert.equal(p("z", "+2.10", ".10").consistent, false);
  assert.equal(p("t", "-2.10", ".04", 58).consistent, true);
});

test("plain words and a question for ratios", () => {
  const v = (checks: string, r: { explanation: string }): any => ({ claim_id: "C1", claim: "x", status: "contradicted", checks, rationale: r.explanation, evidence: [`Results: “${checks}”`] });
  const texts = ["OR = 1.50, 95% CI 1.20–1.88, p = .30", "OR = 1.25, 95% CI 1.31–1.90", "OR = 1.670, 95% CI: 0.021 to 1.005"];
  const paper: any = { title: "A title", doi: null, sections: [{ id: "r", heading: "Results", text: `${texts.join("; and ")}.` }] };
  const flip = v("OR = 1.50, 95% CI 1.20–1.88, p = .30", check("1.50", "1.20", "1.88", "=", ".30"));
  assert.match(plainMeaning(flip)!, /^The paper prints p = \.30, not significant at \.05\. Its own confidence interval gives p = 0\.000\d, which is\.$/);
  assert.match(authorQuestion(flip, paper)!, /from the printed ratio and its confidence interval gives p = /);
  const tiny = { ...flip, checks: "χ² = 2.00, df = 2, p = 1.0e-6", rationale: checkReportedP({ test: "chi2", value: "2.00", df1: 2, reportedP: "1.0e-6", comparator: "=" }).explanation };
  assert.match(plainMeaning(tiny)!, /^The paper prints p = 1\.0e-6, significant at \.05\..* p = 0\.3679, which is not\.$/);
  const out = v("OR = 1.25, 95% CI 1.31–1.90", check("1.25", "1.31", "1.90"));
  assert.equal(plainMeaning(out), "The ratio and its confidence interval cannot all be right as printed.");
  assert.match(authorQuestion(out, paper)!, /lies outside its own confidence interval\. Which of these numbers is the misprint\?$/);
  const log = v("OR = 1.670, 95% CI: 0.021 to 1.005", check("1.670", "0.021", "1.005"));
  assert.equal(plainMeaning(log), "The ratio and its confidence interval seem to be printed on different scales.");
  assert.match(authorQuestion(log, paper)!, /Is the interval that of the log ratio rather than of the ratio\?$/);
});
