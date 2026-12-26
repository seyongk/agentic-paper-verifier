import type { TestKind } from "./stats.ts";

/**
 * Pattern-based extraction of results a paper reports in APA style, for checking without a
 * model. Test results use a narrower form of statcheck's patterns (Nuijten et al., 2016;
 * R/regex.R in github.com/MicheleNuijten/statcheck): case-sensitive test letters, a df in
 * parentheses, "=" and a value followed by a comma, then p with =, < or >. Unlike statcheck,
 * it skips results with "ns", with an inequality on the statistic, with a thousands separator
 * in the statistic, and p written as "× 10^k"; it misses some, but reads none of them wrongly.
 * Percentages and means are matched only where the text ties them to their own total or n.
 * Every quantifier is bounded, so a long pasted text cannot make a pattern slow.
 */

export interface ReportedTest {
  kind: "test";
  test: TestKind;
  df1?: number;
  df2?: number;
  /** The statistic as printed, with a plain minus sign. */
  value: string;
  comparator: "=" | "<" | ">";
  /** The p value as printed, e.g. ".02". */
  reportedP: string;
  /** The matched text, spaces collapsed. */
  text: string;
  index: number;
}

export interface ReportedPercentage {
  kind: "percentage";
  count: number;
  total: number;
  percent: string;
  text: string;
  index: number;
}

export interface ReportedMean {
  kind: "mean";
  mean: string;
  n: number;
  text: string;
  index: number;
}

/** An eta squared (partial or not) printed right after its F test: "F(1, 58) = 4.41, p = .04, η²p = .07". */
export interface ReportedEtaSquared {
  kind: "eta_squared";
  f: string;
  df1: number;
  df2: number;
  /** The eta squared as printed, e.g. ".07". */
  value: string;
  /** The F test's text and the eta squared after it, spaces collapsed. */
  text: string;
  index: number;
}

/** An odds, hazard, risk, rate or prevalence ratio with its confidence interval, and its p if printed there: "OR = 1.90, 95% CI 1.14–3.16, p = .014". */
export interface ReportedRatio {
  kind: "ratio";
  estimate: string;
  lower: string;
  upper: string;
  /** Confidence level in percent. */
  level: number;
  /** The p printed right before or after the interval, when there is one. */
  comparator?: "=" | "<" | ">";
  reportedP?: string;
  text: string;
  index: number;
}

export type ReportedNumber = ReportedTest | ReportedPercentage | ReportedMean | ReportedEtaSquared | ReportedRatio;

const S = String.raw`\s{0,4}`;
const NUM = String.raw`\d{0,6}\.?\d{1,6}`;
const MINUS = "[-−–]";
const NOT_LETTER = "(?<![A-Za-z])";
const DF1 = String.raw`\(${S}(${NUM})${S}\)`;
const DF2 = String.raw`\(${S}(${NUM})${S},${S}(${NUM})${S}\)`;
const DF_CHI2 = String.raw`\(${S}(${NUM})${S}(?:,${S}[Nn]${S}=${S}[\d,]{1,12}${S})?\)`;
const VALUE = String.raw`=${S}(${MINUS}?${S}${NUM})${S},`;
// The p value ("P" in medical and PLOS styles) must end there: not followed by more digits, by "× 10" (a power of ten
// this does not read), or, after three decimals, by a space and a digit: "P < 0.000 01" groups digits in threes, and
// reading 0.000 would call it a p = .000 error.
const EXPONENT = String.raw`(?:[eE][-−–]?\d{1,3})?`;
const P_END = String.raw`(?!\.?\d|[eE][-−–+]?\d|\s{0,2}[×x*·]\s{0,2}10|(?<=\.\d{3})[    ]\d)`;
const P = String.raw`${S}[pP]${S}([<>=])${S}(\d?\.\d{1,8}${EXPONENT})${P_END}`;

const TEST_PATTERNS: Array<[TestKind, RegExp]> = [
  ["t", new RegExp(`${NOT_LETTER}t${S}${DF1}${S}${VALUE}${P}`, "g")],
  ["r", new RegExp(`${NOT_LETTER}r${S}${DF1}${S}${VALUE}${P}`, "g")],
  ["F", new RegExp(`${NOT_LETTER}F${S}${DF2}${S}${VALUE}${P}`, "g")],
  ["chi2", new RegExp(`${NOT_LETTER}(?:[χΧX]${S}(?:2|²|\\^2)|chi${S}(?:2|²|\\^2|-?squared?)|Chi${S}(?:2|²|-?squared?))${S}${DF_CHI2}${S}${VALUE}${P}`, "g")],
  ["z", new RegExp(`${NOT_LETTER}[zZ]${S}${VALUE}${P}`, "g")],
];

// The df after the statistic: "χ² = 6.28, df = 8, p = .616", "F = 3.10, df = 2, 57, p = .05".
const DF_AFTER = String.raw`[dD]\.?[fF]\.?${S}=${S}(${NUM})${S},`;
const TRAILING_PATTERNS: Array<[TestKind, RegExp]> = [
  ["t", new RegExp(`${NOT_LETTER}t${S}${VALUE}${S}${DF_AFTER}${P}`, "g")],
  ["F", new RegExp(`${NOT_LETTER}F${S}${VALUE}${S}[dD]\\.?[fF]\\.?${S}=${S}(${NUM})${S}[,/]${S}(${NUM})${S},${P}`, "g")],
  ["chi2", new RegExp(`${NOT_LETTER}(?:[χΧX]${S}(?:2|²|\\^2)|chi${S}(?:2|²|\\^2|-?squared?)|Chi${S}(?:2|²|-?squared?))${S}${VALUE}${S}${DF_AFTER}${P}`, "g")],
];

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();
const plainMinus = (s: string) => s.replace(/\s/g, "").replace(/[−–]/, "-");

/** Test results printed in APA style, such as "t(58) = 2.10, p = .02", in text order. */
export function findReportedTests(text: string): ReportedTest[] {
  const out: ReportedTest[] = [];
  for (const [test, re, trailing] of [...TEST_PATTERNS.map((x) => [...x, false] as const), ...TRAILING_PATTERNS.map((x) => [...x, true] as const)]) {
    for (const m of text.matchAll(re)) {
      // A df printed after the statistic is put before it, so both forms read alike.
      const g = trailing ? [...m.slice(2, -2), m[1]!, ...m.slice(-2)] : m.slice(1);
      // t, r and chi2 carry one df, F two, z none; the value and p follow.
      const dfs = test === "F" ? 2 : test === "z" ? 0 : 1;
      const [value, comparator, printedP] = g.slice(dfs) as [string, "=" | "<" | ">", string];
      const reportedP = plainMinus(printedP);
      const df1 = dfs >= 1 ? Number(g[0]) : undefined;
      const df2 = dfs === 2 ? Number(g[1]) : undefined;
      const v = plainMinus(value);
      // statcheck drops correlations outside [-1, 1] as likely misreadings, and p above 1.
      if (test === "r" && Math.abs(Number(v)) > 1) continue;
      if (Number(reportedP) > 1) continue;
      out.push({ kind: "test", test, ...(df1 !== undefined ? { df1 } : {}), ...(df2 !== undefined ? { df2 } : {}), value: v, comparator, reportedP, text: collapse(m[0]), index: m.index });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

const PCT = String.raw`\((\d{1,3}(?:\.\d{1,3})?) ?%\)`;
// A count of 1,000 or more is written with commas (APA); a bare four-digit number may be a year.
const COUNT = String.raw`(\d{1,3}(?:,\d{3}){1,2}|\d{1,6})(?!\d)`;
const toNumber = (s: string) => Number(s.replace(/,/g, ""));
const YEAR = /^(?:1[89]|20)\d\d$/;
const WORDS = String.raw`(?: [A-Za-z-]{1,30}){0,3}`;
const PERCENT_PATTERNS: Array<{ re: RegExp; order: "count-total" | "total-count" }> = [
  // "41 of 60 participants (68.3%)", "41 of the 60 (68.3%)"
  { re: new RegExp(String.raw`(?<![\d.,])${COUNT} of (?:the |all |these )?${COUNT}${WORDS} ?${PCT}`, "g"), order: "count-total" },
  // "41/60 (68.3%)"
  { re: new RegExp(String.raw`(?<![\d.,/])${COUNT} ?/ ?${COUNT} ?${PCT}`, "g"), order: "count-total" },
  // "Of the 60 participants, 41 (68.3%) were women"
  { re: new RegExp(String.raw`(?<![A-Za-z])[Oo]f (?:the |all |these )?${COUNT}(?: [A-Za-z-]{1,30}){1,3}, ${COUNT} ${PCT}`, "g"), order: "total-count" },
];

/** Percentages printed with the count and total they come from. */
export function findPercentages(text: string): ReportedPercentage[] {
  const out: ReportedPercentage[] = [];
  for (const { re, order } of PERCENT_PATTERNS) {
    for (const m of text.matchAll(re)) {
      if (YEAR.test(m[1]!) || YEAR.test(m[2]!)) continue;
      const a = toNumber(m[1]!);
      const b = toNumber(m[2]!);
      const [count, total] = order === "count-total" ? [a, b] : [b, a];
      if (!(total > 0) || count > total) continue;
      // "more than 2/3 (66.2%)", "nearly 1/4 (23.8%)": a rounded fraction, not a count of a sample.
      const lead = text.slice(Math.max(0, m.index - 20), m.index);
      if (/(?<![A-Za-z])(?:about|around|approximately|approx\.?|almost|nearly|roughly|~|≈)\s{0,3}(?:the\s)?$/i.test(lead) || (total <= 10 && /(?<![A-Za-z])(?:than|over|under|some|least|most|to|>|<)\s{0,3}(?:the\s)?$/i.test(lead))) continue;
      out.push({ kind: "percentage", count, total, percent: m[3]!, text: collapse(m[0]), index: m.index });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

const SD = String.raw`SD${S}=${S}${NUM}`;
const N = String.raw`[nN]${S}=${S}(\d{1,3}(?:,\d{3}){1,2}|\d{1,6})(?!\d)`;
const MEAN_PATTERNS = [
  // "M = 20.45, SD = 1.71, n = 30"
  new RegExp(String.raw`${NOT_LETTER}M${S}=${S}(\d{1,6}\.\d{1,4})${S},${S}${SD}${S},${S}${N}`, "g"),
  // "mean age was 20.45 years (SD = 1.71, n = 30)"
  new RegExp(String.raw`${NOT_LETTER}mean(?: [A-Za-z-]{1,30}){0,3} (?:was|of|=) (\d{1,6}\.\d{1,4})(?: [A-Za-z]{1,20})? ?\(${S}${SD}${S},${S}${N}${S}\)`, "g"),
];

/**
 * Means printed with their n, where GRIM can test them: n below 10 to the power of the
 * mean's decimals (Brown & Heathers, 2017). Whether the data are whole numbers is not known
 * from the text, so a failed test is a question for the reader, not a finding.
 */
export function findMeans(text: string): ReportedMean[] {
  const out: ReportedMean[] = [];
  for (const re of MEAN_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const mean = m[1]!;
      const n = toNumber(m[2]!);
      const decimals = mean.split(".")[1]!.length;
      if (!(n > 0) || n >= 10 ** decimals) continue;
      out.push({ kind: "mean", mean, n, text: collapse(m[0]), index: m.index });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

// "OR", "aOR", "adjusted hazard ratio (HR)". A plain "RR" can be a respiratory rate and "PR" a pulse rate, but those do not
// come with a confidence interval and a p in this form.
const RATIO_NAME = String.raw`(?:(?:[acmsACMS]|adj\.?${S}|Adj\.?${S})?(?:OR|HR|RR|IRR|PR|SHR)s?|(?:[Oo]dds|[Hh]azards?|[Rr]isk|[Rr]ate|[Pp]revalence)${S}[Rr]atios?|[Rr]elative${S}[Rr]isks?)(?:${S}[(\[]${S}[A-Za-z]{2,4}${S}[)\]])?`;
// Some journals print a raised decimal point ("1·14").
const RATIO_NUM = String.raw`\d{1,4}[.·]\d{1,4}`;
// Separators are one bounded class each: optional spaces around optional punctuation would let a failed match try every split.
const SEP = String.raw`(?:[\s=:,]{0,6}|\s{1,3}(?:of|was)\s{1,3})`;
const GAP = String.raw`[\s,;:(\[]{0,8}`;
const TO_LIMITS = String.raw`[\s:=,(\[]{0,8}`;
const LEVEL = String.raw`(\d{2}(?:\.\d)?)${S}%${S}(?:CI|C\.I\.|[Cc]onfidence\s{1,3}[Ii]ntervals?)(?:${S}[(\[]CI[)\]])?`;
const LIMITS = String.raw`(${RATIO_NUM})${S}(?:[-−–—,;~]|to)${S}(${RATIO_NUM})(?![\d.·]*\d|[eE][-−–+]?\d|\s{0,2}[×x*]\s{0,2}10)`;
const RATIO_P = String.raw`[pP](?:[\s\-‐‑–]{1,2}[Vv]alues?)?[\s:]{0,4}([<>=])${S}(\d?[.·]\d{1,8}${EXPONENT})${P_END}`;
// "log odds ratio" has its null at 0, not 1.
const RATIO_START = String.raw`(?<![A-Za-z\-‐‑–])(?<!(?:[Ll]og|ln|[Ll]og[\-‐‑–]transformed|[Ll]ogarithm of(?: the)?)[\s\-‐‑–(]{1,3})(${RATIO_NAME})`;
const RATIO_PATTERNS: Array<{ re: RegExp; order: "ratio-ci" | "ratio-p-ci" | "ci-ratio" }> = [
  // "OR = 1.90, 95% CI 1.14–3.16", "HR 0.34 (95% CI: 0.17 to 0.69)"
  { re: new RegExp(`${RATIO_START}${SEP}(${RATIO_NUM})${GAP}${LEVEL}${TO_LIMITS}${LIMITS}`, "g"), order: "ratio-ci" },
  // "OR = 1.90, p = .014, 95% CI 1.14–3.16"
  { re: new RegExp(`${RATIO_START}${SEP}(${RATIO_NUM})${GAP}${RATIO_P}${GAP}${LEVEL}${TO_LIMITS}${LIMITS}`, "g"), order: "ratio-p-ci" },
  // "HR (95% CI) = 1.11 (0.94, 1.30)"
  { re: new RegExp(`${RATIO_START}${GAP}${LEVEL}[\\s)\\]:=,]{0,6}(${RATIO_NUM})${S}[(\\[]${S}${LIMITS}`, "g"), order: "ci-ratio" },
];
// The p after the interval, unless it is for something else than this ratio against 1: a trend, an interaction, non-inferiority or a log-rank test.
const P_AFTER = new RegExp(String.raw`^[\s)\],;:(\[]{0,8}${RATIO_P}(?!${S}[,;(\[]?${S}(?:for|log|one|tests?|[Ii]nteraction|[Tt]rend|[Hh]eterogeneity|[Nn]on|[Ss]uperiority|[Ee]quivalence)(?![a-z]))`);
/** A p in such a sentence can be one-sided against a margin, not against 1. */
const MARGIN_TEST = /(?<![A-Za-z])(?:non[\s\-‐‑–]{0,3}inferior(?:ity)?|equivalence|superiority[\s\-‐‑–]{1,3}margin)(?![A-Za-z])/i;
/** HR, RR and PR also abbreviate heart, respiratory and pulse rates. */
const VITAL_RATE = /(?<![A-Za-z])(?:heart|respirat(?:ory|ion)|breathing|pulse)[\s\-‐‑–]{1,3}rates?(?![A-Za-z])/i;

const BLANK_LINE = /\n[ \t]*\n/;

/** Ratios printed with their confidence interval, and with their p when it is right before or after the interval. */
export function findRatios(text: string): ReportedRatio[] {
  const out: ReportedRatio[] = [];
  const plain = (s: string | undefined) => (s ?? "").replace("·", ".").replace(/[−–]/, "-");
  for (const { re, order } of RATIO_PATTERNS) {
    for (const m of text.matchAll(re)) {
      const g = m.slice(2).map(plain);
      const pick = { "ratio-ci": [0, 1, 2, 3], "ratio-p-ci": [0, 3, 4, 5], "ci-ratio": [1, 0, 2, 3] }[order];
      const [estimate, level, lower, upper] = pick.map((i) => g[i]!) as [string, string, string, string];
      if (!(Number(estimate) > 0) || Number(lower) === Number(upper) || Number(level) < 80) continue;
      if (BLANK_LINE.test(m[0])) continue;
      const from = Math.max(0, m.index - 2000);
      const sentence = sentenceAround(text.slice(from, m.index + m[0].length + 2000), m.index - from, m[0].length, 2000);
      if (/^(?:HR|RR|PR)/.test(m[1]!) && ((Number(estimate) >= 20 && Number(lower) >= 20) || VITAL_RATE.test(sentence))) continue;
      // A p in the next paragraph, or in the note under a table, is another statement's.
      const after = order === "ratio-p-ci" || MARGIN_TEST.test(sentence) ? null : P_AFTER.exec(text.slice(m.index + m[0].length, m.index + m[0].length + 60).split(BLANK_LINE)[0]!);
      if (order === "ratio-p-ci" && MARGIN_TEST.test(sentence)) continue;
      const [comparator, reportedP] = order === "ratio-p-ci" ? [g[1]!, g[2]!] : after ? [after[1]!, plain(after[2])] : [];
      const p = comparator && reportedP && Number(reportedP) <= 1 ? { comparator: comparator as "=" | "<" | ">", reportedP } : {};
      const open = (m[0].match(/[(\[]/g)?.length ?? 0) > (m[0].match(/[)\]]/g)?.length ?? 0);
      const tail = after && "reportedP" in p ? after[0] : open ? (/^[)\]]/.exec(text.slice(m.index + m[0].length, m.index + m[0].length + 1))?.[0] ?? "") : "";
      out.push({ kind: "ratio", estimate, lower, upper, level: Number(level), ...p, text: collapse(m[0] + tail), index: m.index });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

// Right after an F test's p and a comma: ", η²p = .07", ", ηp² = .07", ", partial η2 = .07", ", partial eta squared = .07", ", η² = .07".
// A semicolon may start another effect's statistics, so it does not count.
// Only these spellings: generalized (η²G) and omega squared are other measures, and words in between need reading.
/** Wording for an F that is not an ANOVA F on its sums of squares, so an eta squared need not follow from it (checkEtaSquared). */
// Multivariate wording (MANOVA, Wilks, Pillai, Hotelling, Roy) does not belong here: for the F each of those
// criteria is converted to, F·df1/(F·df1 + df2) equals its partial η² (1 − Λ^(1/s), V/s, …), so a mismatch
// means the printed F and the statistic disagree (a test in mcp-effect-size.test.mts holds this).
/** A printed Wilks' Λ and its value: "Wilks’ Λ = 0.957", "Wilks' lambda = .91", "Wilk's Λ = .88". */
export const WILKS_LAMBDA = /(?<![A-Za-z])wilks?(?:['’]s?|s['’]?)?\s{0,3}(?:Λ|λ|lambda)\s{0,3}=\s{0,3}(0?\.\d{1,4})(?!\d)/i;
/** The other multivariate criteria a printed F can be converted from. */
export const MULTIVARIATE_EVIDENCE = /(?<![A-Za-z])(?:pillai['’]?s?(?:[\s\-‐‑–]{1,3}(?:bartlett))?[\s\-‐‑–]{1,3}trace|hotelling['’]?s?(?:[\s\-‐‑–]{1,3}lawley)?[\s\-‐‑–]{1,3}trace|roy['’]?s?[\s\-‐‑–]{1,3}(?:largest[\s\-‐‑–]{1,3})?root|wilks?['’]?s?[\s\-‐‑–]{1,3}(?:Λ|λ|lambda))(?![A-Za-z])/i;
export const ROBUST_F_EVIDENCE = /(?<![A-Za-z])(?:welch|brown[\s\-‐‑–]{1,3}forsythe|satterthwaite|kenward[\s\-‐‑–]{1,3}roger|mixed[\s\-‐‑–]{1,3}(?:effects?[\s\-‐‑–]{1,3})?models?|linear[\s\-‐‑–]{1,3}mixed|robust[\s\-‐‑–]{1,3}anova)(?![A-Za-z])/i;
const ETA_AFTER = new RegExp(String.raw`^${S},${S}(?:partial${S})?(?:η|eta)${S}(?:p${S})?(?:2|²|\^2|-?squared)${S}(?:p${S})?=${S}(0?\.\d{1,4})(?!\d|\.\d)`, "i");

/**
 * Methods whose confidence interval is not log(ratio) ± z·SE: a bootstrap or Bayesian interval can
 * even leave the ratio out, and a t-based one is wider. Where a paper names one, a mismatch is left
 * to the reader.
 */
export const OTHER_INTERVAL_EVIDENCE = /(?<![A-Za-z])(?:bootstrap(?:ped|ping)?|bayesian|credible[\s\-‐‑–]{1,3}intervals?|posterior|hartung[\s\-‐‑–]{1,3}knapp|knapp[\s\-‐‑–]{1,3}hartung|(?:student['’]?s?[\s\-‐‑–]{1,3})?t[\s\-‐‑–]{1,3}distribution|profile[\s\-‐‑–]{1,3}likelihood|firth|penali[sz]ed|median[\s\-‐‑–]{1,3}unbiased)(?![A-Za-z])/i;

/** Every pattern above, in text order; an overlapping later match is dropped. A partial eta squared follows its F test. */
export function findReportedNumbers(text: string): ReportedNumber[] {
  const all = [...findReportedTests(text), ...findPercentages(text), ...findMeans(text), ...findRatios(text)].sort((a, b) => a.index - b.index);
  const out: ReportedNumber[] = [];
  for (const x of all) {
    const prev = out[out.length - 1];
    if (prev && x.index < prev.index + prev.text.length) continue;
    out.push(x);
    if (x.kind !== "test" || x.test !== "F") continue;
    const end = x.index + text.slice(x.index).search(/[pP]\s{0,4}[<>=]/);
    const rest = text.slice(end).replace(/^[pP]\s{0,4}[<>=]\s{0,4}\d?\.\d{1,8}(?:[eE][-−–]?\d{1,3})?/, "");
    const m = ETA_AFTER.exec(rest.slice(0, 60));
    if (m) out.push({ kind: "eta_squared", f: x.value, df1: x.df1!, df2: x.df2!, value: m[1]!, text: collapse(`${x.text}${m[0]}`), index: x.index });
  }
  return out;
}

// Hyphens as PDFs give them (U+2010, U+2011, en dash, soft hyphen), and a line break inside the word.
const JOIN = String.raw`[\s\-‐‑–­]{0,3}`;
/** One-tailed and two-tailed test wording ("one-tailed", "one-tail", "1-sided"). "Directional" alone is not taken as one-tailed: it is also ordinary prose. */
export const ONE_TAILED = new RegExp(String.raw`(?<![\w.])(?:one|1|single)${JOIN}(?:sided|tailed|tail)(?![A-Za-z])`, "i");
export const TWO_TAILED = new RegExp(String.raw`(?<![\w.])(?:two|2)${JOIN}(?:sided|tailed|tail)(?![A-Za-z])`, "i");

// Hyphens and dashes as PDFs give them.
const DASH = String.raw`[\s\-‐‑–]{1,3}`;
// A covariate or continuity word before "adjusted p" makes it no correction for multiple comparisons.
const NOT_MULTIPLE = String.raw`(?<![A-Za-z][\-‐‑–])(?<!(?:greenhouse|geisser|huynh|feldt|welch|gg|hf|sphericity|covariates?|confounders?|age|sex|risk|fully|partially|multivariable|multivariate|model|bmi|continuity|yates|baseline|propensity|demographics?)\s{1,3})`;
// Names of corrections and post hoc procedures that adjust p values, and the nouns after a name that make it one.
const NAME = String.raw`(?:holm|hochberg|hommel|benjamini|tukey|dunnett|scheff[eé]|šid[aá]k|sidak|bonferroni)`;
const PROC = String.raw`(?:corrections?|adjustments?|procedures?|methods?|tests?|sequential|step${DASH}?(?:down|up)|hsd|honest|kramer|post${DASH}?hoc|comparisons?|contrasts?)`;
// What a family of tests is: "multiple comparisons", "multiplicity of testing", "the number of tests performed". The
// words after it must not make it something else ("multiple confounders", "tests per participant", "comparisons
// participants made"), so a quote never stops just before them.
const FAMILY = String.raw`(?:multiple\s{1,3}(?:comparisons?|testing|tests|hypothes[ie]s|outcomes|endpoints|analyses|contrasts)|multiplicity(?:\s{1,3}of\s{1,3}(?:testing|tests|comparisons|endpoints|outcomes|hypothes[ie]s|analyses))?|number\s{1,3}of\s{1,3}(?:statistical\s{1,3})?(?:tests|comparisons|contrasts|outcomes|analyses|endpoints|hypotheses))(?=\s*(?:[.,;:()]|$)|\s{1,3}(?:was|were|is|are|and|or|but|because|since|as|given|due|so|unless|except|when|where|if|although|though|while|whereas|using|with|by|via|performed|conducted|run|carried|reported|in\s{1,3}(?:this|the|each|all)|across|within\s{1,3}(?:each|the)\s{1,3}(?:family|study|analysis))\b)`;
/**
 * Words that can describe a correction of p values for multiple comparisons: Bonferroni, false
 * discovery rate, familywise error, a correction or post hoc procedure named with a noun that
 * makes it one ("Holm's method", "the Benjamini–Hochberg (1995) procedure", "Tukey's HSD",
 * "Dunnett's test"), "Holm-adjusted", corrected or adjusted "for multiple comparisons", "for
 * multiplicity" or "for the number of tests performed", "corrected p values", or "p values were
 * (Holm-)adjusted", and neuroimaging's FWE, cluster-, whole-brain-, small-volume-, permutation-
 * and TFCE-corrected p values. A match leaves a larger p to the reader, who is shown the words
 * and their sentence and asked whether they describe a correction applied to that p; the rule
 * never says they do. So an extra match costs only a verdict. The pattern still skips covariate
 * wording ("adjusted for multiple confounders", "BMI-adjusted p values", "Holm (2015) adjusted
 * scores"), so those results keep their strong verdict. A surname alone ("Holm and Larsen
 * (2018)") and Greenhouse–Geisser do not match; "no Bonferroni correction" does (see
 * `correctionWords`).
 */
export const CORRECTION_EVIDENCE = new RegExp(
  [
    String.raw`(?<![A-Za-z])(?:bonferroni|false${DASH}discovery|fdr|fwer?|p[\s_]?(?:fwe|fdr)|family(?:${DASH})?wise|games${DASH}howell|newman${DASH}keuls|honest(?:ly)?${DASH}significant${DASH}difference|benjamini${DASH}(?:(?:and|&)${DASH})?(?:hochberg|yekutieli))(?![A-Za-z])(?![\-‐‑–](?:corrected|adjusted))`,
    String.raw`(?<![A-Za-z])${NAME}(?:['’]s)?(?:${DASH}(?:\(\d{4}[a-z]?\)|${NAME}(?:['’]s)?|and|&)){0,3}?${DASH}${PROC}(?![A-Za-z])`,
    String.raw`(?<![A-Za-z])(?:${NAME}|fdr|fwer?|family(?:${DASH})?wise|multiplicity|cluster(?:${DASH}(?:level|wise))?|whole${DASH}brain|small${DASH}volume|svc|permutation|tfce)${DASH}(?:corrected|adjusted)(?:\s{1,3}p(?:(?:${DASH})?values?)?(?![A-Za-z]))?`,
    String.raw`(?<![A-Za-z])(?:correct|adjust|control|account)[a-z]{0,6}\s{1,3}for\s{1,3}(?:the\s{1,3})?${FAMILY}`,
    String.raw`(?<![A-Za-z])multiple\s{1,3}(?:comparisons?|testing|tests)\s{1,3}(?:were|was)\s{1,3}(?:corrected|adjusted|controlled|accounted)`,
    String.raw`${NOT_MULTIPLE}(?<![A-Za-z])(?:corrected|adjusted)\s{1,3}p(?:(?:${DASH})?values?)?(?![A-Za-z])`,
    String.raw`(?<![A-Za-z])(?:p(?:${DASH})?values?|alpha|α|significance\s{1,3}(?:levels?|thresholds?))\s{1,3}(?:was|were|is|are)\s{1,3}(?:(?:${NAME}|fdr|family(?:${DASH})?wise)${DASH}){0,2}?(?:corrected|adjusted)(?:\s{1,3}for\s{1,3}(?:the\s{1,3})?${FAMILY}|(?!\s{1,3}for\b|[\-‐‑–]))`,
  ].join("|"),
  "i",
);

// The words right before a correction's that deny it: "no formal", "were not", "did not apply any".
const DENIED = new RegExp(
  String.raw`(?:(?<![A-Za-z])(?:no|not|without)|n['’]t)\s{1,3}(?:(?:been|any|an?|the|formal(?:ly)?|further|additional(?:ly)?|specific(?:ally)?|explicit(?:ly)?|statistical(?:ly)?|appl(?:y|ied)|ma[dk]e|perform(?:ed)?|used?|conduct(?:ed)?|implement(?:ed)?|include)\s{1,3}){0,5}$`,
  "i",
);

/**
 * The first words in `text` that can describe a correction for multiple comparisons
 * (CORRECTION_EVIDENCE) and that no "no" or "not" stands right before; where there are only such
 * words, the first of them together with the "no" or "not", and `denied`. That is a hint for which sentence to quote and what to
 * ask about it. It never decides a verdict: "not adjusted" can hold for some of the results only.
 */
export function correctionWords(text: string): { words: string; index: number; denied: boolean } | null {
  let first: { words: string; index: number; denied: boolean } | null = null;
  for (const m of text.matchAll(new RegExp(CORRECTION_EVIDENCE.source, "gi"))) {
    const no = DENIED.exec(text.slice(Math.max(0, m.index - 80), m.index))?.[0];
    if (no === undefined) return { words: m[0], index: m.index, denied: false };
    first ??= { words: no + m[0], index: m.index - no.length, denied: true };
  }
  return first;
}

/**
 * Wording about a sphericity correction (Greenhouse–Geisser, Huynh–Feldt), which lowers the df
 * of a repeated-measures F test and so raises its p. Papers often print the uncorrected df with
 * the corrected p.
 */
export const SPHERICITY_EVIDENCE = new RegExp(
  String.raw`(?<![A-Za-z])(?:greenhouse${DASH}geisser|huynh${DASH}feldt|sphericity${DASH}(?:correct|adjust)|(?:gg|hf)${DASH}(?:correct|adjust))`,
  "i",
);
/** Words of a rank test or an exact p: the p printed beside such a test's z can be the exact one. */
export const RANK_TEST_EVIDENCE = new RegExp(String.raw`(?<![A-Za-z])(?:wilcoxon|mann${DASH}whitney|signed${DASH}ranks?|ranks?${DASH}sum|exact\s(?:p|sig|two|2))(?![a-z])`, "i");
/** Fisher's exact test: papers print its p beside the χ² of the same table. */
export const FISHER_EVIDENCE = new RegExp(String.raw`(?<![A-Za-z])fisher(?:['’]?s)?(?:${DASH}freeman${DASH}halton)?${DASH}exact`, "i");

const DOI_RE = /(?<![\w.])10\.\d{4,9}\/[-._;()/:A-Za-z0-9]{1,200}/g;

/** Trailing punctuation, an unbalanced ")" and a word glued on by copy-paste ("…0123Received 3 May") are not part of a DOI. */
function cleanDoi(raw: string): string {
  let doi = raw.replace(/(?<=\d)(?:Received|Accepted|Published|Revised|Submitted|Copyright|Available|Keywords|Abstract|Citation|Corresponding|Editor)[\s\S]*$/, "").replace(/[.,;:]+$/, "");
  while (doi.endsWith(")") && (doi.match(/\(/g)?.length ?? 0) < (doi.match(/\)/g)?.length ?? 0)) doi = doi.slice(0, -1).replace(/[.,;:]+$/, "");
  return doi;
}

/** Where a DOI that starts before `at` and runs past it ends, or `at` when none does: a cut there would leave a shorter DOI. */
export function endOfDoiAcross(text: string, at: number): number {
  for (const m of text.matchAll(DOI_RE)) {
    if (m.index >= at) break;
    if (m.index + m[0].length > at) return m.index + m[0].length;
  }
  return at;
}

/** The first DOI in the text, matched as Crossref recommends (10.NNNN/suffix). */
export function findDoi(text: string): string | null {
  const m = new RegExp(DOI_RE.source).exec(text);
  return m ? cleanDoi(m[0]) : null;
}

// Data and preregistration repositories (OSF, Zenodo, figshare, Dryad, Dataverse), and words that
// introduce another work's DOI: a header may print those before or beside the paper's own.
const OTHER_WORK_PREFIX = /^10\.(?:17605|5281|6084|5061|7910)\//;
const OTHER_WORK_CONTEXT =
  /pre-?regist|registered\s+(?:at|with|on)|registration\s*(?:number|at|:)|\b(?:data(?:set)?|materials|code)\s*(?:(?:are|is)\s+)?(?:available|at|from|:)|dataset|supplement|see\s+also|target\s+(?:article|paper)|(?:of|in|from)\s+the\s+original\s+(?:article|paper|study)|original\s+(?:article|paper|study)\s*:/i;
// "Comment on: doi:…", "Erratum to https://doi.org/…": only right before the DOI, so a title such as
// "Amygdala response to fearful faces https://doi.org/…", "Corrigendum: Title doi:…" or "… error
// correction https://doi.org/…" is not one.
const RESPONDS_TO =
  /(?:(?:comment(?:ary)?\s+on|reply\s+to|response\s+to)\s*:?|(?:erratum|corrigendum|correction|retraction)(?:\s+(?:to|of|for|on)\s*:?|\s*:))\s*(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?$/i;
// A line that makes the next lines another work's citation: "Commentary on:", "Comment on “Title”", then its
// authors, title and journal, then its DOI. At the start of a line, so a title such as "Amygdala response to
// fearful faces" is not one; "Response to", "Replication of" and the like only before ":" or a quote.
const COMMENTED_WORK =
  /^\s*(?:comment(?:ary)?\s+on|reply\s+to|erratum|corrigendum)\b|^\s*(?:response\s+to|in\s+response\s+to|replication\s+of|re-?analysis\s+of|retraction\s+of)\s*(?:[:“"‘']|(?:the\s+)?(?:article|paper|study|comment|commentary)\b)/im;

/**
 * The paper's own DOI among those in its header: the first that is not a data, preregistration
 * or commented work's. The words before a DOI on its line are checked, and the lines above it
 * for a commented work, back to the previous DOI or a blank line (a wrapped citation runs over
 * several lines). The first line is the paper's title, so "Reply to Smith et al.: …" there
 * makes no DOI another work's. A wrong pick is caught later: a record is applied only when
 * its title matches the paper's.
 */
export function findPaperDoi(header: string): string | null {
  let previousEnd = 0;
  for (const m of header.matchAll(DOI_RE)) {
    const doi = cleanDoi(m[0]);
    const lineStart = header.lastIndexOf("\n", m.index) + 1;
    const before = header.slice(Math.max(lineStart, m.index - 80), m.index);
    let above = Math.max(previousEnd, lineStart);
    for (let k = 0; k < 8 && above > previousEnd; k++) {
      const prev = header.lastIndexOf("\n", above - 2) + 1;
      if (!header.slice(prev, above).trim()) break;
      above = Math.max(prev, previousEnd);
    }
    previousEnd = m.index + m[0].length;
    const firstLineEnd = header.indexOf("\n") < 0 ? header.length : header.indexOf("\n") + 1;
    const lines = header.slice(Math.max(above, firstLineEnd), lineStart);
    if (!OTHER_WORK_PREFIX.test(doi) && !OTHER_WORK_CONTEXT.test(before) && !RESPONDS_TO.test(before) && !COMMENTED_WORK.test(lines)) return doi;
  }
  return null;
}

// A sentence ends at . ! or ? before a capital letter or a quote, and at a blank line; not before "(", so "et al. (2016)" stays whole.
const BOUNDARY = /[.!?]["”’)]?\s+(?=[A-Z“"])|\n[ \t]*\n/g;

/** The sentence holding text[index, index + length), spaces collapsed, at most `max` characters. */
export function sentenceAround(text: string, index: number, length: number, max = 320): string {
  let start = 0;
  let end = text.length;
  for (const b of text.matchAll(BOUNDARY)) {
    const stop = b.index + b[0].trimEnd().length;
    if (stop <= index) start = b.index + b[0].length;
    else if (b.index >= index + length) {
      end = stop;
      break;
    }
  }
  const sentence = collapse(text.slice(start, end));
  if (sentence.length <= max) return sentence;
  const match = collapse(text.slice(index, index + length));
  const at = Math.max(0, sentence.indexOf(match));
  const from = Math.max(0, Math.min(at - Math.floor((max - match.length) / 2), sentence.length - max));
  return `${from > 0 ? "…" : ""}${sentence.slice(from, from + max).trim()}${from + max < sentence.length ? "…" : ""}`;
}
