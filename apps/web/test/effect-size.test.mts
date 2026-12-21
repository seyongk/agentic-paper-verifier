// Effect size and power math behind the Effect Size MCP server, against published reference values.
import assert from "node:assert/strict";
import { checkCramersV, checkEffectSize, checkEtaSquared, noncentralTCdf, powerTTest } from "../../../packages/core/src/verifier/effect.ts";

const near = (got: number, want: number, tol: number, what: string) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got} vs ${want}`);
const cases: [string, () => void][] = [
  // R pwr.t.test(n = 64, d = 0.5) and pwr.t.test(n = 26, d = 0.8): 0.8014596 and 0.8074866 (Cohen 1988 table 2.3.5 gives n = 64 and 26 for 80%).
  ["power matches pwr.t.test", () => {
    near(powerTTest({ design: "independent", d: 0.5, n1: 64, n2: 64 }).power, 0.8015, 1e-4, "n64 d.5");
    near(powerTTest({ design: "independent", d: 0.8, n1: 26, n2: 26 }).power, 0.8075, 1e-4, "n26 d.8");
    assert.equal(powerTTest({ design: "independent", d: 0.5, n1: 20, n2: 20 }).n_for_80_percent, 64);
    // Sensitivity, as R pwr.t.test(n = 64, power = 0.8)$d = 0.4991 and pwr.t.test(n = 30, power = 0.8)$d = 0.7356.
    assert.ok(Math.abs(powerTTest({ design: "independent", d: 0.5, n1: 64, n2: 64 }).detectable_d_80! - 0.4991) < 0.0006);
    assert.ok(Math.abs(powerTTest({ design: "independent", d: 0.54, n1: 30, n2: 30 }).detectable_d_80! - 0.7356) < 0.0006);
    // No d up to 10 reaches 80% for two pairs; a tiny sensitivity is shown rounded up, never down to a d with less power.
    const two = powerTTest({ design: "paired", d: 1, n1: 2 });
    assert.equal(two.detectable_d_80, null);
    assert.match(two.explanation, /does not reach 80% power for any d up to 10/);
    assert.match(powerTTest({ design: "one_sample", d: 0.1, n1: 40000 }).explanation, /d = 0\.0141 or larger/);
  }],
  // Simulated with 400,000 draws of (Z + delta) / sqrt(chi2_df / df): 0.8083, 0.0821, 0.0699, 0.8993.
  ["noncentral t CDF agrees with simulation", () => {
    near(noncentralTCdf(2, 10, 1), 0.8083, 0.003, "t=2 df=10 ncp=1");
    near(noncentralTCdf(-1, 5, 0.5), 0.0821, 0.003, "t=-1 df=5 ncp=.5");
    near(noncentralTCdf(1.5, 20, 3), 0.0699, 0.003, "t=1.5 df=20 ncp=3");
    near(noncentralTCdf(0.3, 4, -1), 0.8993, 0.003, "t=.3 df=4 ncp=-1");
    near(noncentralTCdf(1.7, 12, 0), 1 - 0.5 * 0.11486, 1e-4, "central t");
  }],
  ["one-tailed power is higher than two-tailed", () => {
    assert.ok(powerTTest({ design: "paired", d: 0.4, n1: 30, tails: 1 }).power > powerTTest({ design: "paired", d: 0.4, n1: 30 }).power);
  }],
  ["d from t allows rounding of both numbers", () => {
    assert.equal(checkEffectSize({ design: "independent", t: "2.10", n1: 30, n2: 30, reported_d: "0.54" }).status, "consistent");
    assert.equal(checkEffectSize({ design: "independent", t: "2.10", n1: 30, n2: 30, reported_d: "0.80" }).status, "inconsistent");
    assert.equal(checkEffectSize({ design: "independent", t: "2.10", n1: 30, n2: 30, reported_d: "0.53" }).status, "consistent_as_hedges_g");
    assert.equal(checkEffectSize({ design: "one_sample", t: "−3.00", n1: 25, reported_d: "0.6" }).status, "consistent");
    assert.equal(checkEffectSize({ design: "paired", t: "3.00", n1: 25, reported_d: "0.90" }).status, "unclear");
  }],
  // Rosenthal's d = 2t/√df: t(38) = 2.10 gives 0.681, while d_s with 20 per group is 0.662–0.666.
  ["a d from 2t/√df is not called an error", () => {
    assert.equal(checkEffectSize({ design: "independent", t: "2.10", n1: 20, n2: 20, reported_d: "0.68" }).status, "consistent_with_approximation");
    assert.equal(checkEffectSize({ design: "independent", t: "2.10", n1: 20, n2: 20, reported_d: "0.90" }).status, "inconsistent");
  }],
  // A Welch t with a pooled-SD d is unclear; a d no Welch t could give is still an error.
  ["unequal groups: Welch's t within its bound is unclear, a d outside it is inconsistent", () => {
    for (const [n1, n2, s1, s2] of [[20, 60, 1, 3], [20, 60, 3, 1], [30, 31, 0.2, 2], [12, 40, 1, 1.0001]] as const) {
      const diff = 0.6;
      const welch = diff / Math.sqrt(s1 ** 2 / n1 + s2 ** 2 / n2);
      const pooled = diff / Math.sqrt(((n1 - 1) * s1 ** 2 + (n2 - 1) * s2 ** 2) / (n1 + n2 - 2));
      const r = checkEffectSize({ design: "independent", t: welch.toFixed(2), n1, n2, reported_d: pooled.toFixed(2) });
      assert.notEqual(r.status, "inconsistent", `${n1}/${n2} sd ${s1}/${s2}: ${r.explanation}`);
    }
    assert.equal(checkEffectSize({ design: "independent", t: "2.10", n1: 30, n2: 31, reported_d: "1.50" }).status, "inconsistent");
    assert.equal(checkEffectSize({ design: "independent", t: "2.10", n1: 30, n2: 31, reported_d: "0.10" }).status, "inconsistent");
    // Hedges' g from a Welch t with small unequal groups (12/6, SDs 2 and 0.05): g = 0.86 lies below the d-only band (0.903 up).
    {
      const [n1, n2, s1, s2, diff] = [12, 6, 2, 0.05, 1.5];
      const welch = diff / Math.sqrt(s1 ** 2 / n1 + s2 ** 2 / n2);
      const df = n1 + n2 - 2;
      const g = (diff / Math.sqrt(((n1 - 1) * s1 ** 2 + (n2 - 1) * s2 ** 2) / df)) * (1 - 3 / (4 * df - 1));
      assert.notEqual(checkEffectSize({ design: "independent", t: welch.toFixed(2), n1, n2, reported_d: g.toFixed(2) }).status, "inconsistent");
    }
    // 2t/√df is for equal groups only.
    assert.notEqual(checkEffectSize({ design: "independent", t: "2.10", n1: 30, n2: 31, reported_d: "0.54" }).status, "consistent_with_approximation");
  }],
  // At df = 1 the old approximate J was 0, so any small number passed as g.
  ["Hedges' g is not offered at tiny df", () => {
    assert.equal(checkEffectSize({ design: "one_sample", t: "5.0", n1: 2, reported_d: "0" }).status, "inconsistent");
    near(checkEffectSize({ design: "independent", t: "2.10", n1: 30, n2: 30, reported_d: "0.53" }).status === "consistent_as_hedges_g" ? 1 : 0, 1, 0, "g at df 58");
  }],
  // Critical t for df = 1 at alpha = 1e-4 is about 6366, above the old search limit of 1000.
  ["power at tiny df and alpha is not overstated", () => {
    const p = powerTTest({ design: "paired", d: 1, n1: 2, alpha: 1e-4 }).power;
    assert.ok(p < 1e-3, `power ${p}`);
  }],
  ["blank numbers are refused", () => {
    assert.throws(() => checkEffectSize({ design: "independent", t: "", n1: 30, n2: 30, reported_d: " " }), /not a number/);
  }],
  ["bad input is refused, not guessed", () => {
    assert.throws(() => checkEffectSize({ design: "independent", t: "2.10", n1: 30, reported_d: "0.54" }), /n2/);
    assert.throws(() => powerTTest({ design: "independent", d: 0, n1: 30, n2: 30 }), /non-zero/);
    assert.throws(() => checkEffectSize({ design: "one_sample", t: "abc", n1: 30, reported_d: "0.5" }), /not a number/);
  }],
  // Partial η² = F·df1 / (F·df1 + df2) (Lakens 2013, eq. 13): F(1, 58) = 4.41 printed means 4.405–4.415,
  // so η²p is 4.405/62.405 = 0.070587 to 4.415/62.415 = 0.070736.
  ["partial eta squared from F, with rounding", () => {
    const at = (reported: string, f = "4.41", df1 = 1, df2 = 58) => checkEtaSquared({ f, df1, df2, reported });
    assert.deepEqual(at(".07").recomputed_partial_eta_squared, { low: 0.071, high: 0.071 });
    assert.equal(at(".07").status, "consistent");
    assert.equal(at(".071").status, "consistent");
    assert.equal(at(".073").status, "inconsistent", "larger than F allows");
    assert.equal(at(".12").status, "inconsistent");
    assert.equal(at(".068").status, "unclear", "smaller: may be eta squared or generalized eta squared");
    assert.equal(at(".03").status, "unclear");
    // F(2, 116) = 2.91: 5.82/121.82 = 0.0478.
    assert.equal(at(".05", "2.91", 2, 116).status, "consistent");
    assert.equal(at(".00", "0.00", 1, 20).status, "consistent");
    assert.throws(() => at("1.2"), RangeError);
    assert.throws(() => at(".07", "4.41", 0), RangeError);
    assert.throws(() => at(".07", "1e308", 10), RangeError);
    // Greenhouse-Geisser scales both df: F(1.67, 48.43) = 4.41 gives 7.3647/55.7947 = 0.132.
    assert.equal(at(".13", "4.41", 1.67, 48.43).status, "consistent");
    // Welch's F has a whole df1 and fractional df2 and is not an ANOVA F, so a larger η² is not called an error:
    // F(2, 88.82) = 1.50 gives 3/91.82 = 0.033, below a printed .04.
    assert.equal(at(".04", "1.50", 2, 88.82).status, "unclear");
    assert.equal(at(".04", "1.50", 2, 89).status, "inconsistent");
    // F(1, 46) = 141.49: η²p = .754647–.754660, below a printed .76's .755, but .7547 → .755 → .76 (double rounding).
    assert.equal(at(".76", "141.49", 1, 46).status, "unclear");
    assert.equal(at(".77", "141.49", 1, 46).status, "inconsistent");
    assert.throws(() => at(""), RangeError);
  }],
  // V = √(χ² / (N·(k − 1))): χ²(2, N = 90) = 6.10 in a 3×2 table (k = 2) means 6.095–6.105, so V = 0.26023–0.26045.
  // χ²(4, N = 200) = 12.40 in a 3×3 table (k = 3): V = √(12.395/400) to √(12.405/400) = 0.17603–0.17610; w = √(χ²/200) = 0.24895–0.24905.
  ["Cramér's V from chi-square, with rounding", () => {
    const at = (reported: string, chi2 = "6.10", n = 90, rows = 3, cols = 2) => checkCramersV({ chi2, n, rows, cols, reported });
    assert.deepEqual(at(".26").recomputed_v, { low: 0.26, high: 0.26 });
    assert.equal(at(".26").status, "consistent");
    assert.equal(at("−.26").status, "consistent", "sign ignored");
    assert.equal(at(".30").status, "inconsistent");
    assert.equal(at(".20").status, "unclear", "smaller: may be bias-corrected");
    assert.equal(at(".18", "12.40", 200, 3, 3).status, "consistent");
    assert.equal(at(".25", "12.40", 200, 3, 3).status, "consistent_as_cohens_w");
    assert.equal(at(".22", "12.40", 200, 3, 3).status, "inconsistent");
    // χ² = 12.20, N = 200, 3×3: V = √(12.195/400) to √(12.205/400) = .17461–.17468, below .18's .175, but .1747 → .175 → .18.
    assert.equal(at(".18", "12.20", 200, 3, 3).status, "unclear");
    // 2×2: a larger phi may come from the uncorrected χ² when Yates' corrected one is printed, by at most
    // N/(2(N − 1)): .26 + 90/178 = .766 allows .30; √(1.005/1000) + 1000/1998 = .532 does not allow .90.
    assert.equal(at(".30", "6.10", 90, 2, 2).status, "unclear");
    assert.equal(at(".90", "1.00", 1000, 2, 2).status, "inconsistent");
    // V above 1 means the χ², N or table size is wrong.
    assert.throws(() => at(".99", "200", 90, 2, 2), RangeError);
    assert.throws(() => at(".26", "6.10", 90, 1, 2), RangeError);
    assert.throws(() => at("1.5"), RangeError);
    assert.throws(() => at(".26", "Infinity"), RangeError);
  }],
];
let failed = 0;
for (const [name, fn] of cases) {
  try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); }
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
