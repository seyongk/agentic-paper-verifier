/**
 * Effect size checks for t, F and chi-square tests and power for t tests, served to other sites by the Effect Size MCP server
 * (apps/mcp-effect-size).
 *
 * - Cohen's d from t (Lakens, 2013, Front Psychol 4:863, eqs. 2 and 7): independent groups
 *   d_s = t·√(1/n1 + 1/n2); one sample or paired d_z = t/√n. Hedges' g = d·(1 − 3/(4·df − 1)).
 *   Rounding is allowed for as statcheck does for p: the printed t and d each stand for an
 *   interval half a unit of their last decimal wide, and they agree when the intervals meet.
 *   A mismatch is not called an error when a common alternative explains it: d = 2t/√df
 *   (Rosenthal, 1991), which papers use for equal groups; with unequal groups, Welch's t, whose
 *   pooled-SD d lies within a range the group sizes bound (with equal groups Welch's t equals
 *   Student's).
 * - Partial eta squared from F (Lakens, 2013, eq. 13): η²p = F·df1 / (F·df1 + df2), with the same
 *   rounding allowance. η² and generalized η² are never larger than η²p (their denominators hold
 *   η²p's and more), so a smaller reported value may be one of them; a larger one is an error
 *   unless the F is not an ANOVA F on its sums of squares: Welch's or Brown-Forsythe's F (integer
 *   df1, fractional df2), or a mixed-model F with Satterthwaite df. Sphericity-corrected F scales
 *   both df by the same epsilon, so the formula stays exact with fractional df. A larger value
 *   that rounding the recomputed one twice (to one more decimal, then to the printed ones) gives
 *   is left unclear, here and for Cramér's V: authors often round a three-decimal output again.
 * - Cramér's V from a chi-square test of independence: V = √(χ² / (N·(k − 1))), k the smaller of the
 *   table's rows and columns (phi for a 2×2 table). Cohen's w = √(χ²/N) is the same for k = 2 and
 *   larger otherwise, so a value matching w is named as such. A smaller value may be a
 *   bias-corrected V (Bergsma, 2013); a larger 2×2 value may come from the uncorrected χ² when the
 *   paper printed Yates' corrected one, but by at most N/(2(N − 1)): Yates lowers |ad − bc| by N/2
 *   and √(product of margins) ≥ N − 1. Only a larger value beyond these explanations is an error.
 *   Pearson χ² only: SPSS and R compute V from it, so a printed likelihood-ratio G² does not fit.
 * - Power of a t test from the noncentral t distribution, as G*Power and R's pwr.t.test
 *   compute it. Noncentral t CDF: Lenth (1989), Appl Stat 38:185–189 (AS 243).
 */
import { decimalsOf, incompleteBeta, logGamma, pValue, upperIncompleteGamma } from "./stats.ts";

export type TDesign = "independent" | "paired" | "one_sample";

export interface EffectSizeInput {
  design: TDesign;
  /** The t statistic as printed, e.g. "2.10". */
  t: string;
  /** Group sizes for independent groups; `n1` alone is the number of pairs or the sample size otherwise. */
  n1: number;
  n2?: number;
  /** The reported Cohen's d (or g) as printed, e.g. "0.54". */
  reported_d: string;
}

export interface EffectSizeResult {
  status: "consistent" | "consistent_as_hedges_g" | "consistent_with_approximation" | "inconsistent" | "unclear";
  recomputed_d: { low: number; high: number };
  explanation: string;
}

const round = (x: number, k = 3) => Math.round(x * 10 ** k) / 10 ** k;

/**
 * Whether a value in [low, high] printed with one more decimal and then rounded again, as
 * authors do from a three-decimal software output, can give the printed text: .7547 → .755 → .76.
 */
function doubleRounds(low: number, high: number, printed: string): boolean {
  const d = decimalsOf(printed);
  const target = Math.round(Math.abs(Number(printed.trim().replace("−", "-"))) * 10 ** d);
  const twice = (x: number) => Math.round(Math.round(x * 10 ** (d + 1)) / 10);
  return twice(low - 1e-9) <= target && target <= twice(high + 1e-9);
}
const half = (text: string) => 0.5 * 10 ** -decimalsOf(text);

function parseNumber(text: string, what: string): number {
  const v = text.trim() === "" ? Number.NaN : Number(text.trim().replace("−", "-"));
  if (!Number.isFinite(v)) throw new RangeError(`${what} "${text}" is not a number.`);
  return v;
}

function sizes(design: TDesign, n1: number, n2: number | undefined): { df: number; scale: number } {
  if (!Number.isInteger(n1) || n1 < 2) throw new RangeError("n1 must be an integer of at least 2.");
  if (design === "independent") {
    if (n2 === undefined || !Number.isInteger(n2) || n2 < 2) throw new RangeError("Independent groups need n2, an integer of at least 2.");
    return { df: n1 + n2 - 2, scale: Math.sqrt(1 / n1 + 1 / n2) };
  }
  return { df: n1 - 1, scale: 1 / Math.sqrt(n1) };
}

/** Whether a reported d agrees with the d its t test and sample sizes imply. Signs are ignored: papers orient d and t differently. */
export function checkEffectSize(input: EffectSizeInput): EffectSizeResult {
  const t = Math.abs(parseNumber(input.t, "t"));
  const d = Math.abs(parseNumber(input.reported_d, "reported_d"));
  const { df, scale } = sizes(input.design, input.n1, input.n2);
  const tLow = Math.max(0, t - half(input.t));
  const tHigh = t + half(input.t);
  const dLow = d - half(input.reported_d);
  const dHigh = d + half(input.reported_d);
  const fromT = { low: tLow * scale, high: tHigh * scale };
  const meets = (lo: number, hi: number) => hi + 1e-9 >= dLow && lo - 1e-9 <= dHigh;
  const recomputed = { low: round(fromT.low), high: round(fromT.high) };
  const range = recomputed.low === recomputed.high ? `${recomputed.low}` : `${recomputed.low}–${recomputed.high}`;
  const formula = input.design === "independent" ? `t·√(1/n1 + 1/n2) with n1 = ${input.n1}, n2 = ${input.n2}` : `t/√n with n = ${input.n1}`;
  if (meets(fromT.low, fromT.high)) {
    return { status: "consistent", recomputed_d: recomputed, explanation: `t = ${input.t} gives d = ${range} (${formula}), consistent with the reported d = ${input.reported_d}.` };
  }
  // Exact small-sample correction (Hedges, 1981); below df = 4 it shrinks d so far that almost any
  // smaller number would pass as g.
  const j = Math.exp(logGamma(df / 2) - 0.5 * Math.log(df / 2) - logGamma((df - 1) / 2));
  if (df >= 4 && meets(fromT.low * j, fromT.high * j)) {
    return { status: "consistent_as_hedges_g", recomputed_d: recomputed, explanation: `t = ${input.t} gives d = ${range} (${formula}); the reported ${input.reported_d} matches Hedges' g (d × ${round(j, 4)}), not d.` };
  }
  if (input.design === "independent" && input.n1 === input.n2) {
    const r = Math.sqrt(df);
    if (meets((2 * tLow) / r, (2 * tHigh) / r)) {
      return { status: "consistent_with_approximation", recomputed_d: recomputed, explanation: `t = ${input.t} gives d = ${range} (${formula}); the reported ${input.reported_d} matches the approximation d = 2t/√df with df = ${df}, which is exact only for equal groups.` };
    }
  }
  if (input.design === "independent" && input.n1 !== input.n2) {
    // A Welch t is R times the pooled t, where R² lies between the limits below (one group's SD
    // going to 0), so the pooled-SD d it stands for is bounded too.
    const n1 = input.n1;
    const n2 = input.n2 as number;
    const big = n1 + n2;
    const r1 = Math.sqrt(((n1 - 1) * big) / ((big - 2) * n2));
    const r2 = Math.sqrt(((n2 - 1) * big) / ((big - 2) * n1));
    // The lower end also allows a Hedges' g, as above.
    const low = ((tLow * scale) / Math.max(r1, r2)) * (df >= 4 ? j : 1);
    if (meets(low, (tHigh * scale) / Math.min(r1, r2))) {
      return { status: "unclear", recomputed_d: recomputed, explanation: `t = ${input.t} gives d = ${range} (${formula}), not the reported ${input.reported_d}. With unequal groups, a Welch t test can give it (the d or g it allows here is ${round(low)}–${round((tHigh * scale) / Math.min(r1, r2))}), so check the means and SDs before calling it an error.` };
    }
  }
  if (input.design === "paired") {
    return { status: "unclear", recomputed_d: recomputed, explanation: `t = ${input.t} gives d_z = ${range} (${formula}), not the reported ${input.reported_d}. Paired designs also use d_av or d_rm, which need the correlation between measures, so this alone is not an error.` };
  }
  return { status: "inconsistent", recomputed_d: recomputed, explanation: `t = ${input.t} gives d = ${range} (${formula}), not the reported d = ${input.reported_d}, even allowing for rounding.` };
}

export interface EtaSquaredInput {
  /** The F statistic as printed, e.g. "4.41". */
  f: string;
  df1: number;
  df2: number;
  /** The reported partial eta squared as printed, e.g. ".07". */
  reported: string;
}

export interface EtaSquaredResult {
  status: "consistent" | "inconsistent" | "unclear";
  recomputed_partial_eta_squared: { low: number; high: number };
  explanation: string;
}

/** Whether a reported partial η² agrees with its F test and degrees of freedom. */
export function checkEtaSquared(input: EtaSquaredInput): EtaSquaredResult {
  const f = parseNumber(input.f, "F");
  const reported = parseNumber(input.reported, "reported");
  if (f < 0 || !Number.isFinite(f * input.df1)) throw new RangeError("F must be a non-negative number.");
  if (reported < 0 || reported > 1) throw new RangeError("An eta squared lies between 0 and 1.");
  for (const [name, v] of [["df1", input.df1], ["df2", input.df2]] as const) {
    if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${name} must be a positive number.`);
  }
  const eta = (x: number) => (x * input.df1) / (x * input.df1 + input.df2);
  const low = eta(Math.max(0, f - half(input.f)));
  const high = eta(f + half(input.f));
  const rLow = reported - half(input.reported);
  const rHigh = reported + half(input.reported);
  const recomputed = { low: round(low), high: round(high) };
  const range = recomputed.low === recomputed.high ? `${recomputed.low}` : `${recomputed.low}–${recomputed.high}`;
  const from = `F(${input.df1}, ${input.df2}) = ${input.f} gives partial η² = ${range} (F·df1 / (F·df1 + df2))`;
  if (high + 1e-9 >= rLow && low - 1e-9 <= rHigh) {
    return { status: "consistent", recomputed_partial_eta_squared: recomputed, explanation: `${from}, consistent with the reported ${input.reported}.` };
  }
  if (rHigh < low) {
    return { status: "unclear", recomputed_partial_eta_squared: recomputed, explanation: `${from}, more than the reported ${input.reported}. Eta squared and generalized eta squared are never larger than partial eta squared, so the paper may report one of them; check which before calling it an error.` };
  }
  if (doubleRounds(low, high, input.reported)) {
    return { status: "unclear", recomputed_partial_eta_squared: recomputed, explanation: `${from}, less than the reported ${input.reported}, but rounding it to ${decimalsOf(input.reported) + 1} decimals and then to ${decimalsOf(input.reported)} gives ${input.reported}, so this may be double rounding rather than an error.` };
  }
  if (Number.isInteger(input.df1) && !Number.isInteger(input.df2)) {
    return { status: "unclear", recomputed_partial_eta_squared: recomputed, explanation: `${from}, less than the reported ${input.reported}. A fractional df2 with a whole df1 suggests a Welch or Brown-Forsythe F, or a mixed-model F, which this formula does not cover; the eta squared may come from the sums of squares, so check them before calling it an error.` };
  }
  return { status: "inconsistent", recomputed_partial_eta_squared: recomputed, explanation: `${from}, less than the reported ${input.reported}, even allowing for rounding; no common eta squared is larger than the partial one. This holds for ANOVA F tests, not for a Welch or Brown-Forsythe F.` };
}

export interface CramersVInput {
  /** The chi-square statistic as printed, e.g. "6.10". */
  chi2: string;
  /** The chi-square test's N (the table total, as in χ²(df, N = …)). */
  n: number;
  rows: number;
  cols: number;
  /** The reported Cramér's V or phi as printed, e.g. ".26". */
  reported: string;
}

export interface CramersVResult {
  status: "consistent" | "consistent_as_cohens_w" | "inconsistent" | "unclear";
  recomputed_v: { low: number; high: number };
  explanation: string;
}

/** Whether a reported Cramér's V (or phi) agrees with its chi-square test, sample size and table size. Signs are ignored. */
export function checkCramersV(input: CramersVInput): CramersVResult {
  const chi2 = parseNumber(input.chi2, "chi2");
  const reported = Math.abs(parseNumber(input.reported, "reported"));
  if (chi2 < 0 || !Number.isFinite(chi2)) throw new RangeError("chi2 must be a non-negative number.");
  if (reported > 1) throw new RangeError("Cramér's V lies between 0 and 1.");
  if (!Number.isInteger(input.n) || input.n < 2) throw new RangeError("n must be an integer of at least 2.");
  for (const [name, v] of [["rows", input.rows], ["cols", input.cols]] as const) {
    if (!Number.isInteger(v) || v < 2) throw new RangeError(`${name} must be an integer of at least 2.`);
  }
  const k = Math.min(input.rows, input.cols);
  const cLow = Math.max(0, chi2 - half(input.chi2));
  const cHigh = chi2 + half(input.chi2);
  const rLow = reported - half(input.reported);
  const rHigh = reported + half(input.reported);
  const meets = (lo: number, hi: number) => hi + 1e-9 >= rLow && lo - 1e-9 <= rHigh;
  const v = (c: number) => Math.sqrt(c / (input.n * (k - 1)));
  const w = (c: number) => Math.sqrt(c / input.n);
  if (v(cLow) > 1) throw new RangeError(`χ² = ${input.chi2} is more than N·(k − 1) = ${input.n * (k - 1)} allows, so the χ², N or table size is not the one the test used.`);
  const recomputed = { low: round(v(cLow)), high: round(v(cHigh)) };
  const range = recomputed.low === recomputed.high ? `${recomputed.low}` : `${recomputed.low}–${recomputed.high}`;
  const name = k === 2 ? "phi (Cramér's V)" : "Cramér's V";
  const from = `χ² = ${input.chi2} with N = ${input.n} in a ${input.rows}×${input.cols} table gives ${name} = ${range} (√(χ² / (N·(k − 1))), k = ${k})`;
  if (meets(v(cLow), v(cHigh))) {
    return { status: "consistent", recomputed_v: recomputed, explanation: `${from}, consistent with the reported ${input.reported}.` };
  }
  if (k > 2 && meets(w(cLow), w(cHigh))) {
    return { status: "consistent_as_cohens_w", recomputed_v: recomputed, explanation: `${from}; the reported ${input.reported} matches Cohen's w = √(χ²/N) (or phi computed for a table larger than 2×2), not V.` };
  }
  if (rHigh < v(cLow)) {
    return { status: "unclear", recomputed_v: recomputed, explanation: `${from}, more than the reported ${input.reported}. A bias-corrected V is smaller than V, so check how the paper computed it before calling it an error.` };
  }
  if (doubleRounds(v(cLow), v(cHigh), input.reported)) {
    return { status: "unclear", recomputed_v: recomputed, explanation: `${from}, less than the reported ${input.reported}, but rounding it to ${decimalsOf(input.reported) + 1} decimals and then to ${decimalsOf(input.reported)} gives ${input.reported}, so this may be double rounding rather than an error.` };
  }
  if (input.rows === 2 && input.cols === 2 && rLow <= v(cHigh) + input.n / (2 * (input.n - 1)) + 1e-9) {
    return { status: "unclear", recomputed_v: recomputed, explanation: `${from}, less than the reported ${input.reported}. If the printed χ² has Yates' continuity correction, phi from the uncorrected χ² is larger, so check which χ² the paper printed before calling it an error.` };
  }
  return { status: "inconsistent", recomputed_v: recomputed, explanation: `${from}, less than the reported ${input.reported}, even allowing for rounding${k > 2 ? " and for Cohen's w" : " and, in a 2×2 table, for Yates' correction"}.` };
}

/** P(Z > x) for a standard normal Z. */
function normalUpper(x: number): number {
  const tail = 0.5 * upperIncompleteGamma(0.5, (x * x) / 2);
  return x >= 0 ? tail : 1 - tail;
}

/** P(T ≤ t) for noncentral t with `df` degrees of freedom and noncentrality `delta` (AS 243). */
export function noncentralTCdf(t: number, df: number, delta: number): number {
  const negative = t < 0;
  const tt = negative ? -t : t;
  const del = negative ? -delta : delta;
  let tnc = 0;
  const x = (tt * tt) / (tt * tt + df);
  if (x > 0) {
    const lambda = del * del;
    let p = 0.5 * Math.exp(-0.5 * lambda);
    let q = Math.sqrt(2 / Math.PI) * p * del;
    let s = 0.5 - p;
    let a = 0.5;
    const b = 0.5 * df;
    const rxb = (1 - x) ** b;
    const albeta = 0.5 * Math.log(Math.PI) + logGamma(b) - logGamma(a + b);
    let xodd = incompleteBeta(x, a, b);
    let godd = 2 * rxb * Math.exp(a * Math.log(x) - albeta);
    let xeven = 1 - rxb;
    let geven = b * x * rxb;
    tnc = p * xodd + q * xeven;
    for (let en = 1; en <= 1000; en++) {
      a += 1;
      xodd -= godd;
      xeven -= geven;
      godd *= (x * (a + b - 1)) / a;
      geven *= (x * (a + b - 0.5)) / (a + 0.5);
      p *= lambda / (2 * en);
      q *= lambda / (2 * en + 1);
      s -= p;
      tnc += p * xodd + q * xeven;
      if (2 * s * (xodd - godd) <= 1e-12) break;
    }
  }
  tnc += normalUpper(del);
  const cdf = negative ? 1 - tnc : tnc;
  return Math.min(1, Math.max(0, cdf));
}

/** The t with two-tailed p equal to `p` at `df` degrees of freedom. */
function tQuantileTwoTailed(p: number, df: number): number {
  let lo = 0;
  let hi = 1000;
  while (pValue("t", hi, df) > p && hi < 1e12) hi *= 10;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (pValue("t", mid, df) > p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface PowerInput {
  design: TDesign;
  /** Cohen's d, the effect the test is meant to detect. */
  d: number;
  n1: number;
  n2?: number;
  alpha?: number;
  tails?: 1 | 2;
}

export interface PowerResult {
  power: number;
  /** Per group for independent groups, else pairs or participants, that would give 80% power at this d. */
  n_for_80_percent: number | null;
  /** Sensitivity: the smallest |d| these sample sizes detect with 80% power. Unlike power at an observed d, it does not depend on the result. */
  detectable_d_80: number | null;
  explanation: string;
}

function powerOf(design: TDesign, d: number, n1: number, n2: number | undefined, alpha: number, tails: 1 | 2): number {
  const { df, scale } = sizes(design, n1, n2);
  const ncp = Math.abs(d) / scale;
  const crit = tQuantileTwoTailed(tails === 2 ? alpha : 2 * alpha, df);
  const upper = 1 - noncentralTCdf(crit, df, ncp);
  return tails === 2 ? upper + noncentralTCdf(-crit, df, ncp) : upper;
}

/** The smallest |d| these sample sizes detect with 80% power, and the sentence that says so. */
function sensitivityOf(design: TDesign, n1: number, n2: number | undefined, alpha: number, tails: 1 | 2): { detectable_d_80: number | null; sentence: string } {
  // Power rises with |d|, so bisect d in (0, 10] for 80% at the given sizes.
  let dLo = 0;
  let dHi = 10;
  for (let i = 0; i < 50; i++) {
    const mid = (dLo + dHi) / 2;
    if (powerOf(design, mid, n1, n2, alpha, tails) >= 0.8) dHi = mid;
    else dLo = mid;
  }
  const reaches = powerOf(design, 10, n1, n2, alpha, tails) >= 0.8;
  // Shown with three significant digits, rounded up, so the d it names does reach 80% power.
  const step = reaches ? 10 ** (Math.floor(Math.log10(dHi)) - 2) : 1;
  const shown = reaches ? (Math.ceil(dHi / step - 1e-9) * step).toPrecision(3) : "";
  const sensitivity = reaches ? `detects effects of d = ${shown} or larger with 80% power (its sensitivity)` : "does not reach 80% power for any d up to 10";
  const sample = design === "independent" ? `n1 = ${n1}, n2 = ${n2}` : `n = ${n1}`;
  return {
    detectable_d_80: reaches ? round(dHi, 4) : null,
    sentence: `A ${tails}-tailed ${design.replace("_", "-")} t test at alpha = ${alpha} with ${sample} ${sensitivity}.`,
  };
}

const checkAlpha = (alpha: number) => {
  if (!(alpha > 0 && alpha < 0.5)) throw new RangeError("alpha must be between 0 and 0.5.");
};

/** What a t test with these sample sizes can detect. It needs no effect size, so it describes the design alone. */
export function sensitivityTTest(input: Omit<PowerInput, "d">): { detectable_d_80: number | null; explanation: string } {
  const alpha = input.alpha ?? 0.05;
  checkAlpha(alpha);
  const { detectable_d_80, sentence } = sensitivityOf(input.design, input.n1, input.n2, alpha, input.tails ?? 2);
  return { detectable_d_80, explanation: sentence };
}

/** Power of a t test to detect `d` with these sample sizes, and the size that would give 80%. */
export function powerTTest(input: PowerInput): PowerResult {
  const alpha = input.alpha ?? 0.05;
  const tails = input.tails ?? 2;
  checkAlpha(alpha);
  if (!(Math.abs(input.d) > 0 && Math.abs(input.d) <= 10)) throw new RangeError("d must be non-zero and at most 10 in size.");
  const power = powerOf(input.design, input.d, input.n1, input.n2, alpha, tails);
  // The size for 80%: equal groups for independent designs, found by bisection (power rises with n).
  const at = (n: number) => powerOf(input.design, input.d, n, input.design === "independent" ? n : undefined, alpha, tails);
  let needed: number | null = null;
  if (at(100000) >= 0.8) {
    let lo = 2;
    let hi = 100000;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (at(mid) >= 0.8) hi = mid;
      else lo = mid + 1;
    }
    needed = lo;
  }
  const { detectable_d_80: detectable, sentence } = sensitivityOf(input.design, input.n1, input.n2, alpha, tails);
  const unit = input.design === "independent" ? " per group" : input.design === "paired" ? " pairs" : "";
  const need = needed === null ? "" : ` About ${needed}${unit} would give 80% power.`;
  return {
    power: round(power, 4),
    n_for_80_percent: needed,
    detectable_d_80: detectable,
    explanation: `${sentence} Its power for d = ${Math.abs(input.d)} is ${(power * 100).toFixed(1)}%.${need} Power at a study's own observed effect follows from its p value, so it says little more; the sensitivity describes the design.`,
  };
}
