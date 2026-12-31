/**
 * Deterministic statistical consistency checks used as grounded evidence by the verifier.
 *
 * - p-value recomputation follows statcheck (Nuijten et al., 2016, Behav Res Methods
 *   48:1205–1226): recompute p from the reported test statistic and degrees of freedom,
 *   allowing for rounding of the reported statistic, and flag a decision error when the
 *   reported and recomputed p fall on different sides of alpha.
 * - GRIM (Brown & Heathers, 2017, Soc Psychol Personal Sci 8:363–369): a mean of integer
 *   data reported to d decimals must equal some integer total divided by n.
 *
 * Special functions: Lanczos log-gamma; regularized incomplete beta by Lentz's continued
 * fraction; regularized incomplete gamma by series / continued fraction (Numerical Recipes §6.1–6.4).
 */

const EPS = 1e-14;
const FPMIN = 1e-300;
const MAX_ITER = 500;
/** Both expansions need a number of terms that grows with the square root of their largest parameter. */
const iterations = (a: number) => MAX_ITER + 20 * Math.ceil(Math.sqrt(a));

export function logGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const cj of c) ser += cj / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  const max = iterations(Math.max(a, b));
  for (let m = 1; m <= max; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b). */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Regularized upper incomplete gamma Q(a, x) = 1 − P(a, x). */
export function upperIncompleteGamma(a: number, x: number): number {
  if (x <= 0) return 1;
  const gln = logGamma(a);
  const max = iterations(a);
  if (x < a + 1) {
    let ap = a;
    let del = 1 / a;
    let sum = del;
    for (let n = 0; n < max; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * EPS) break;
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gln);
  }
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= max; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h;
}

export type TestKind = "t" | "F" | "chi2" | "z" | "r";

/** Two-tailed p for t, z and r; upper-tail p for F and chi-square. */
export function pValue(test: TestKind, value: number, df1?: number, df2?: number): number {
  switch (test) {
    case "t":
      requireDf(df1, "t");
      return incompleteBeta(df1! / (df1! + value * value), df1! / 2, 0.5);
    case "z":
      return upperIncompleteGamma(0.5, (value * value) / 2);
    case "r": {
      requireDf(df1, "r");
      if (Math.abs(value) >= 1) return 0;
      const t = value * Math.sqrt(df1! / (1 - value * value));
      return incompleteBeta(df1! / (df1! + t * t), df1! / 2, 0.5);
    }
    case "F":
      requireDf(df1, "F");
      requireDf(df2, "F (second df)");
      if (value <= 0) return 1;
      return incompleteBeta(df2! / (df2! + df1! * value), df2! / 2, df1! / 2);
    case "chi2":
      requireDf(df1, "chi2");
      return upperIncompleteGamma(df1! / 2, value / 2);
  }
}

function requireDf(df: number | undefined, test: string): void {
  if (df === undefined || !(df > 0)) throw new RangeError(`${test} needs positive degrees of freedom.`);
}

/** Decimal places a number was printed to; "2.0e-3" counts as 4 (0.0020). */
export function decimalsOf(text: string): number {
  const m = /^\s*[-+\u2212]?\d*(?:\.(\d+))?(?:[eE]([-+]?\d+))?/.exec(text);
  return Math.max(0, (m?.[1]?.length ?? 0) - Number(m?.[2] ?? 0));
}

/** Does `printed` (to `d` decimals) round from `x`? Ties count both ways, as R and Python round half to even and others half up. */
function roundsTo(x: number, printed: number, d: number): boolean {
  return Math.abs(x - printed) <= 0.5 * 10 ** -d + 1e-9;
}

export interface PCheckInput {
  test: TestKind;
  /** Reported statistic as written, e.g. "2.20" (keeps its precision). */
  value: string;
  df1?: number;
  df2?: number;
  /** Reported p as written, e.g. ".03" or "0.001". */
  reportedP: string;
  comparator: "=" | "<" | ">";
  alpha?: number;
}

export interface PCheckResult {
  recomputedP: number;
  /** p range implied by rounding of the reported statistic. */
  pRange: [number, number];
  consistent: boolean;
  /** Reported and recomputed p fall on different sides of alpha. */
  decisionError: boolean;
  explanation: string;
}

/** statcheck-style consistency check of a reported p value. */
export function checkReportedP(input: PCheckInput): PCheckResult {
  const alpha = input.alpha ?? 0.05;
  const value = Number(input.value);
  const reported = Number(input.reportedP);
  if (!Number.isFinite(value) || !Number.isFinite(reported)) throw new RangeError("value and reportedP must be numbers.");
  if (reported < 0 || reported > 1) throw new RangeError("a p value lies between 0 and 1.");
  if (input.test === "r" && Math.abs(value) > 1) throw new RangeError("a correlation lies between -1 and 1.");
  if ((input.test === "F" || input.test === "chi2") && value < 0) throw new RangeError(`${input.test} cannot be negative.`);
  const half = 0.5 * 10 ** -decimalsOf(input.value);
  const absV = Math.abs(value);
  const pAt = (v: number) => pValue(input.test, input.test === "r" || input.test === "t" || input.test === "z" ? v : Math.max(0, v), input.df1, input.df2);
  const p = pAt(absV);
  const pA = pAt(absV + half);
  const pB = pAt(Math.max(0, absV - half));
  const lo = Math.min(pA, pB);
  const hi = Math.max(pA, pB);
  const pDec = decimalsOf(input.reportedP);
  const roundTol = 0.5 * 10 ** -pDec;

  let consistent: boolean;
  switch (input.comparator) {
    case "=":
      consistent = reported >= lo - roundTol && reported <= hi + roundTol;
      break;
    case "<":
      consistent = lo < reported;
      break;
    case ">":
      consistent = hi > reported;
      break;
  }
  // As statcheck's default (pEqualAlphaSig): a p printed equal to alpha counts as significant.
  const reportedSig = input.comparator === ">" ? false : reported <= alpha;
  const recomputedSig = p <= alpha;
  // "p > .01" and "p < .10" leave open whether p is below alpha, so nothing can be said to change.
  const open = input.comparator === ">" ? reported < alpha : input.comparator === "<" && reported > alpha;
  const decisionError = !consistent && !open && reportedSig !== recomputedSig;
  const fmt = (x: number) => (x < 0.0001 ? x.toExponential(2) : x.toFixed(4));
  const df = input.test === "F" ? `(${input.df1}, ${input.df2})` : input.df1 !== undefined ? `(${input.df1})` : "";
  const explanation = consistent
    ? `${input.test}${df} = ${input.value} gives p = ${fmt(p)}, consistent with reported p ${input.comparator} ${input.reportedP}.`
    : `${input.test}${df} = ${input.value} gives p = ${fmt(p)} (range ${fmt(lo)}–${fmt(hi)} after rounding), inconsistent with reported p ${input.comparator} ${input.reportedP}${decisionError ? `; this changes significance at α = ${alpha}` : ""}.`;
  return { recomputedP: p, pRange: [lo, hi], consistent, decisionError, explanation };
}

export interface GrimResult {
  applicable: boolean;
  consistent: boolean;
  /** Nearest means a sample of n integers could produce at the reported precision. */
  nearestPossible: number[];
  explanation: string;
}

/** GRIM test for a mean of integer-valued responses (`items` per participant, default 1). */
export function grimTest(mean: string, n: number, items = 1): GrimResult {
  const m = Number(mean);
  const d = decimalsOf(mean);
  const denom = n * items;
  if (!Number.isFinite(m) || !Number.isInteger(n) || n <= 0) throw new RangeError("mean must be a number and n a positive integer.");
  if (denom >= 10 ** d) {
    return { applicable: false, consistent: true, nearestPossible: [], explanation: `GRIM cannot test a mean with ${d} decimals when n × items = ${denom} ≥ ${10 ** d}.` };
  }
  const round = (x: number) => Math.round(x * 10 ** d) / 10 ** d;
  const center = Math.round(m * denom);
  const totals = [center - 1, center, center + 1];
  const consistent = totals.some((t) => roundsTo(t / denom, m, d));
  // A mean halfway between two printed values can be printed as either.
  const printed = (x: number) => (Math.abs(x * 10 ** d - Math.floor(x * 10 ** d) - 0.5) < 1e-6 ? [Math.floor(x * 10 ** d) / 10 ** d, Math.ceil(x * 10 ** d) / 10 ** d] : [round(x)]);
  const nearest = [...new Set(totals.flatMap((t) => printed(t / denom)))].sort((a, b) => Math.abs(a - m) - Math.abs(b - m)).slice(0, 2);
  return {
    applicable: true,
    consistent,
    nearestPossible: nearest,
    explanation: consistent
      ? `A mean of ${mean} is possible for n = ${n}${items > 1 ? ` with ${items} items` : ""}.`
      : `If every value is a whole number, a mean of ${mean} is impossible for n = ${n}${items > 1 ? ` with ${items} items` : ""}; the nearest possible means are ${nearest.map((x) => x.toFixed(d)).join(" and ")}.`,
  };
}

/** Check a reported percentage against its count and total. */
export function checkPercentage(count: number, total: number, reportedPercent: string): { consistent: boolean; actual: number; explanation: string } {
  if (!(total > 0)) throw new RangeError("total must be positive.");
  const d = decimalsOf(reportedPercent);
  const actual = (count / total) * 100;
  const consistent = roundsTo(actual, Number(reportedPercent), d);
  // 52/55 is 94.545…%: "94.55%, not 94.6%" would look like a rounding of it.
  let shown = d + 1;
  while (!consistent && shown < d + 6 && roundsTo(Number(actual.toFixed(shown)), Number(reportedPercent), d)) shown++;
  return {
    consistent,
    actual,
    explanation: consistent
      ? `${count}/${total} = ${actual.toFixed(d + 1)}%, consistent with ${reportedPercent}%.`
      : `${count}/${total} = ${actual.toFixed(shown)}%, not ${reportedPercent}%.`,
  };
}

export interface WilksFit {
  /** Outcomes (p) and effect df (q), with p · q = df1. */
  outcomes: number;
  effectDf: number;
  /** Rao's s: the root Λ is taken to. */
  s: number;
  f: number;
  /** F range implied by rounding of the printed Λ. */
  fRange: [number, number];
  p: number;
  /** p range implied by rounding of the printed Λ. */
  pRange: [number, number];
  /** Multivariate partial η², 1 − Λ^(1/s). */
  etaSquared: number;
}

/**
 * Rao's F for a printed Wilks' Λ, for each way df1 splits into outcomes × effect df, taking the
 * printed df2 as given. A paper prints F(df1, df2) converted from Λ, so these say which F and
 * partial η² the Λ implies. A df1 over 1,000 is no real design, and trying its splits could hang the page.
 */
export function wilksRaoF(lambda: string, df1: number, df2: number): WilksFit[] {
  const l = Number(lambda);
  if (!(l > 0 && l < 1) || !Number.isInteger(df1) || df1 < 1 || df1 > 1000 || !(df2 > 0)) return [];
  const half = 0.5 * 10 ** -decimalsOf(lambda);
  const fits: WilksFit[] = [];
  for (let p = 1; p <= df1; p++) {
    if (df1 % p) continue;
    const q = df1 / p;
    const s = p * p + q * q - 5 > 0 ? Math.sqrt((p * p * q * q - 4) / (p * p + q * q - 5)) : 1;
    const fOf = (x: number) => ((1 - x ** (1 / s)) / x ** (1 / s)) * (df2 / df1);
    const f = fOf(l);
    const pAt = (x: number) => pValue("F", fOf(Math.min(Math.max(x, 1e-12), 1)), df1, df2);
    const a = pAt(l - half);
    const b = pAt(l + half);
    const fHi = fOf(Math.max(l - half, 1e-12));
    const fLo = fOf(Math.min(l + half, 1));
    fits.push({ outcomes: p, effectDf: q, s, f, fRange: [fLo, fHi], p: pValue("F", f, df1, df2), pRange: [Math.min(a, b), Math.max(a, b)], etaSquared: 1 - l ** (1 / s) });
  }
  return fits;
}

/** An F test as printed, with the partial η² printed for it, if there is one. */
export interface PrintedF {
  value: string;
  df1: number;
  df2: number;
  reportedP: string;
  comparator: "=" | "<" | ">";
  etaSquared?: string;
}

/**
 * Whether Rao's F is exact for this split and some design has the printed df2: s is 1 (one outcome or one
 * effect df), or 2 (two of either), where df2 is twice a whole number. Elsewhere F is an approximation
 * whose df2 is not whole and is printed rounded.
 */
const isExactDesign = (fit: WilksFit, df2: number) => Number.isInteger(df2) && (fit.s === 1 || (fit.s === 2 && df2 % 2 === 0));

/**
 * The design under which the Wilks' Λ an F is converted from backs the printed p (and η²) and not the
 * F, or null when which number is wrong is left to the reader. Rao's F from Λ is tried for each split
 * of df1 into outcomes × effect df. The F is named as the odd one out only when the p is printed with
 * "=" and is not 0, no split gives the printed F (allowing for rounding of Λ, F and df2), and for one
 * split where F is exact (isExactDesign) a single Λ within the rounding of the printed Λ gives a p and
 * an η² that both round to the printed ones, and all of Λ's rounding range keeps p on the printed side
 * of .05.
 */
export function lambdaFit(lambda: string, x: PrintedF): WilksFit | null {
  const reported = Number(x.reportedP);
  if (x.comparator !== "=" || !(reported > 0)) return null;
  const fits = wilksRaoF(lambda, x.df1, x.df2);
  // F grows with df2, so where the true df2 is not whole its rounding widens the range of F.
  const spread = (f: WilksFit) => (Number.isInteger(f.s) ? 0 : (0.5 * 10 ** -decimalsOf(String(x.df2))) / x.df2);
  // A printed value may sit on the edge of a rounding range, where 0.2 − 0.05 is a hair above 0.15.
  const slack = 0.5 * 10 ** -decimalsOf(x.value) + 1e-9 * Math.max(1, Number(x.value));
  if (fits.some((f) => f.fRange[0] * (1 - spread(f)) <= Number(x.value) + slack && Number(x.value) - slack <= f.fRange[1] * (1 + spread(f)))) return null;
  const near = (value: number, printed: string) => Math.abs(value - Number(printed)) <= 0.5 * 10 ** -decimalsOf(printed) * (1 + 1e-9);
  const half = 0.5 * 10 ** -decimalsOf(lambda);
  const sig = reported <= 0.05;
  const fit = fits.find((f) => {
    // Λ's rounding must also leave p on the printed side of .05, since the finding says significance agrees with Λ.
    if (!isExactDesign(f, x.df2) || (f.pRange[0] <= 0.05) !== sig || (f.pRange[1] <= 0.05) !== sig) return false;
    for (let k = 0; k <= 400; k++) {
      const root = (Number(lambda) - half + (2 * half * k) / 400) ** (1 / f.s);
      if (near(pValue("F", ((1 - root) / root) * (x.df2 / x.df1), x.df1, x.df2), x.reportedP) && (x.etaSquared === undefined || near(1 - root, x.etaSquared))) return true;
    }
    return false;
  });
  return fit ?? null;
}

export const effectWords = (fit: { outcomes: number; effectDf: number }) => `${fit.outcomes} ${fit.outcomes === 1 ? "outcome" : "outcomes"} and an effect with ${fit.effectDf} df`;

/** Why a finding beside a multivariate statistic does not say whether significance changes: that would come from the F alone. */
export const SIGNIFICANCE_UNDECIDED = "which F is converted from; which printed number is wrong needs reading, so whether significance changes is not decided here.";
/** The explanation of `checkReportedP` without what the F alone says about significance. */
export const withoutSignificance = (explanation: string) => explanation.replace(/; this changes significance at α = [\d.]*\d/, "");

/** What a Wilks' Λ (`words` as printed) says about an F that disagrees with its p; `fit` is what `lambdaFit` gave. */
export function lambdaNote(words: string, x: PrintedF, fit: WilksFit | null): string {
  if (!fit) return `The sentence also prints “${words}”, ${SIGNIFICANCE_UNDECIDED}`;
  const fmt = (p: number) => (p < 0.0001 ? p.toExponential(2) : p.toFixed(4));
  return `The sentence also prints ${words}, which F is converted from. If the design has ${effectWords(fit)}, Rao's F(${x.df1}, ${x.df2}) = ${fit.f.toFixed(2)} and p = ${fmt(fit.p)}; as Λ is rounded, p can be anywhere from ${fmt(fit.pRange[0])} to ${fmt(fit.pRange[1])}, which fits the printed p = ${x.reportedP}, and no split of the ${x.df1} df gives the printed F. If so, the printed F is the number that disagrees, and the printed p and whether it is significant agree with Λ.`;
}

export interface RatioCiInput {
  /** The ratio and its interval as printed, e.g. "1.90", "1.14", "3.16". */
  estimate: string;
  lower: string;
  upper: string;
  /** Confidence level in percent, default 95. */
  level?: number;
  /** The p as printed, when there is one. */
  reportedP?: string;
  comparator?: "=" | "<" | ">";
  alpha?: number;
}

export interface RatioCiResult {
  /**
   * outside: the ratio is not in its own interval.
   * reversed: it is, but the limits are printed from high to low; some papers do so throughout.
   * inconsistent: p and the interval are far apart and on different sides of alpha.
   * differs: far apart on the same side, or on different sides but close.
   * asymmetric: the interval is not log(ratio) ± z·SE, so a number in it is misprinted or it comes
   * from another method, and it gives no p.
   */
  status: "consistent" | "outside" | "reversed" | "inconsistent" | "differs" | "asymmetric";
  recomputedP: number | null;
  pRange: [number, number] | null;
  explanation: string;
}

/** The z at which the two-tailed normal p is `p`. */
function zOfP(p: number): number {
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (pValue("z", mid) > p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const precise = (x: number) => String(Number(x.toFixed(3)));
/** Two limits with enough decimals to tell them from each other and from 1. */
function limits(lo: number, hi: number): string {
  for (let d = 2; d < 8; d++) {
    const [a, b] = [lo.toFixed(d), hi.toFixed(d)];
    if (a !== b && Number(a) !== 1 && Number(b) !== 1) return `${a} to ${b}`;
  }
  return `${lo} to ${hi}`;
}

/**
 * How far, in z, a printed p may lie from the one its interval gives before the two disagree. A
 * paper can print a Wald interval beside a likelihood-ratio, score or exact p, which differ from
 * the Wald p by less than this unless the sample is tiny.
 */
export const RATIO_Z_TOLERANCE = 0.5;

/**
 * An odds, hazard or risk ratio against its confidence interval and p. Such an interval is
 * exp(log ratio ± z·SE), so it gives the SE and from it z and p (Altman & Bland, 2011, BMJ
 * 343:d2304). Every printed number is taken with its rounding.
 */
export function checkRatioCi(input: RatioCiInput): RatioCiResult {
  const alpha = input.alpha ?? 0.05;
  const level = input.level ?? 95;
  const [est, lower, upper] = [input.estimate, input.lower, input.upper].map(Number) as [number, number, number];
  if (![est, lower, upper].every((x) => Number.isFinite(x) && x >= 0) || !(est > 0) || upper === lower) throw new RangeError("the ratio must be positive and its interval have two different limits, neither negative.");
  if (!(level >= 50 && level < 100)) throw new RangeError("the confidence level must be a percentage from 50 to below 100.");
  const range = (text: string): [number, number] => {
    const half = 0.5 * 10 ** -decimalsOf(text);
    return [Math.max(Number(text) - half, 1e-9), Number(text) + half];
  };
  const [e, l, u] = [range(input.estimate), range(input.lower), range(input.upper)];
  const ci = `${level}% CI ${input.lower} to ${input.upper}`;
  if (e[1] < Math.min(l[0], u[0]) || e[0] > Math.max(l[1], u[1])) {
    // A paper can print a model's ratio beside the interval of its coefficient, the log ratio.
    const middle = (lower + upper) / 2;
    const logScale = lower < upper && Math.log(e[0]) <= middle + 0.02 * (upper - lower) && Math.log(e[1]) >= middle - 0.02 * (upper - lower);
    const cause = logScale
      ? ` The middle of the interval, ${precise(middle)}, fits the logarithm of the ratio, ${precise(Math.log(est))}, allowing for rounding, so it looks like the interval of the log ratio; for the ratio itself that is ${limits(Math.exp(lower), Math.exp(upper))}.`
      : "";
    return { status: "outside", recomputedP: null, pRange: null, explanation: `The ratio ${input.estimate} lies outside its own ${ci}.${cause}` };
  }
  if (lower > upper) {
    return { status: "reversed", recomputedP: null, pRange: null, explanation: est >= upper && est <= lower ? `The ratio ${input.estimate} lies inside its ${ci}, whose limits are printed from high to low.` : `The limits of the ${ci} are printed from high to low, and the ratio ${input.estimate} is outside them only by rounding.` };
  }
  const crit = zOfP(1 - level / 100);
  const ln = Math.log;
  // The interval's midpoint on the log scale is the log ratio when it was built as log(ratio) ± z·SE.
  const midLo = (ln(l[0]) + ln(u[0])) / 2;
  const midHi = (ln(l[1]) + ln(u[1])) / 2;
  // A lower limit printed as 0 gives no width; the upper half does.
  const width = lower > 0 ? ln(upper) - ln(lower) : 2 * Math.max(ln(u[1]) - ln(est), 1e-9);
  // Profile-likelihood and exact intervals of small samples lie a little off center.
  const slack = 0.1 * width;
  const hasP = input.reportedP !== undefined && input.comparator !== undefined;
  const reported = Number(input.reportedP);
  if (hasP && !(reported >= 0 && reported <= 1)) throw new RangeError("the reported p must be a number from 0 to 1.");
  if (ln(e[1]) < midLo - slack || ln(e[0]) > midHi + slack) {
    return { status: "asymmetric", recomputedP: null, pRange: null, explanation: `The ratio ${input.estimate} lies inside its ${ci} but off its center: on the log scale, where such an interval is built, the center is ${Math.exp((ln(Math.max(lower, 1e-9)) + ln(upper)) / 2).toFixed(2)}.` };
  }
  // The z values the rounding allows: for each ratio x that rounds to the printed one, the half-widths h with
  // ln(x) - h and ln(x) + h inside the rounded limits.
  let zLo = Infinity;
  let zHi = 0;
  const scan = (from: number, to: number, hRange: (x: number) => [number, number]) => {
    if (from > to) return;
    // |x| / h(x) is monotonic between x = 0, the points where the bounds on h cross and those where the lower
    // bound reaches 0 (rounded limits that overlap), so its extremes are there or at the ends.
    const turns = [0, (ln(l[1]) + ln(u[0])) / 2, (ln(l[0]) + ln(u[1])) / 2, ln(u[0]), ln(l[1])].filter((x) => x > from && x < to);
    for (const x of [from, ...turns, to]) {
      const [hLo, hHi] = hRange(x);
      if (hHi < hLo - 1e-12 || hHi <= 0) continue; // equal at the ends, but for floating-point error
      zLo = Math.min(zLo, (Math.abs(x) * crit) / hHi);
      zHi = Math.max(zHi, hLo > 0 ? (Math.abs(x) * crit) / hLo : Infinity);
    }
  };
  // Only ratios inside the range of the interval's midpoint can center it; with coarse rounding of the
  // ratio and a narrow interval that range is far smaller than the ratio's own.
  scan(Math.max(ln(e[0]), midLo), Math.min(ln(e[1]), midHi), (x) => [Math.max(x - ln(l[1]), ln(u[0]) - x), Math.min(x - ln(l[0]), ln(u[1]) - x)]);
  // An interval a little off center has no exact solution; then only its width is used.
  if (zLo > zHi) scan(ln(e[0]), ln(e[1]), () => [(ln(u[0]) - ln(l[1])) / 2, (ln(u[1]) - ln(l[0])) / 2]);
  const pRange: [number, number] = [zHi === Infinity ? 0 : pValue("z", zHi), pValue("z", zLo)];
  // The printed numbers taken as exact need not form a centered interval; the p shown is one that the rounding allows.
  const p = Math.min(Math.max(pValue("z", (Math.abs(ln(est)) * 2 * crit) / width), pRange[0]), pRange[1]);
  const fmt = (x: number) => (x < 0.0001 ? x.toExponential(2) : x.toFixed(4));
  const gives = `The ratio ${input.estimate} with ${ci} gives p = ${fmt(p)}`;
  if (!hasP) return { status: "consistent", recomputedP: p, pRange, explanation: `The ratio ${input.estimate} lies near the center of its ${ci} on the log scale, as it should.` };

  const tol = 0.5 * 10 ** -decimalsOf(input.reportedP!);
  const [rpLo, rpHi] = input.comparator === "=" ? [Math.max(reported - tol, 0), Math.min(reported + tol, 1)] : input.comparator === "<" ? [0, reported] : [reported, 1];
  const rzLo = zOfP(rpHi);
  const rzHi = rpLo > 0 ? zOfP(rpLo) : Infinity;
  const gap = Math.max(0, rzLo - zHi, zLo - rzHi);
  const printed = `p ${input.comparator} ${input.reportedP}`;
  const spread = `(range ${fmt(pRange[0])}–${fmt(pRange[1])} after rounding)`;
  if (gap === 0) return { status: "consistent", recomputedP: p, pRange, explanation: `${gives}, consistent with reported ${printed}.` };
  // As in checkReportedP, a p printed equal to alpha counts as significant.
  const reportedSig = input.comparator === ">" ? false : reported <= alpha;
  const flips = reportedSig ? pRange[0] > alpha : pRange[1] <= alpha && !(input.comparator === ">" && reported < alpha);
  if (!flips && gap <= RATIO_Z_TOLERANCE) {
    return { status: "consistent", recomputedP: p, pRange, explanation: `${gives} ${spread}, close to reported ${printed}; the small difference fits a p from another test than the interval's.` };
  }
  return gap > RATIO_Z_TOLERANCE && flips
    ? { status: "inconsistent", recomputedP: p, pRange, explanation: `${gives} ${spread}, inconsistent with reported ${printed}; this changes significance at α = ${alpha}.` }
    : { status: "differs", recomputedP: p, pRange, explanation: `${gives} ${spread}, not the reported ${printed}.` };
}
