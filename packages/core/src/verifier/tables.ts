/**
 * A table as lines of text, one per row, each value after its column's name: "Age | M = 20.4 |
 * t = 2.10, df = 58, p = .02". Where the columns show which test a p belongs to, the statistic, its
 * df and the p are written next to each other with commas, in the form `extract.ts` reads; everything
 * else is set apart with "|", which no pattern reads across. Nothing is written that the table does
 * not print: a test whose df the table leaves out stays without one, and is not checked.
 */

import { findReportedNumbers } from "./extract.ts";

export interface TableCell {
  text: string;
  head: boolean;
  colspan: number;
  rowspan: number;
}

/** A cell where the table shows it: a spanning cell stands in several places as the same object. */
interface Placed {
  text: string;
  head: boolean;
  row: number;
  col: number;
  rows: number;
  cols: number;
}

/** Tables larger than this are lists of data; their first rows are read. The text of a table is bounded too: headings are repeated beside each value. */
export const MAX_COLS = 60;
export const MAX_ROWS = 300;
export const MAX_HEAD_ROWS = 20;
export const MAX_CHARS = 200_000;
const MAX_CELL = 5_000;
/** A heading or row name is cut to this where it is repeated. */
const MAX_LABEL = 160;

/** A text without the characters of `drop` at its end. A pattern would look for its end again from every one of them. */
function trimEnd(s: string, drop: RegExp): string {
  let end = s.length;
  while (end && drop.test(s[end - 1]!)) end--;
  return s.slice(0, end);
}
/** What would let a pattern run on into the next line. */
const OPEN_END = /[\s,;:([]/;

/** A text cut to `max` characters after a word without a digit: what follows a number, such as "× 10^(−5)", may be what was cut. */
export function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = s.lastIndexOf(" ", max);
  while (end > 0) {
    const start = s.lastIndexOf(" ", end - 1) + 1;
    const word = s.slice(start, end);
    if (/\p{L}/u.test(word) && !/\d/.test(word)) break;
    end = start - 1;
  }
  return `${s.slice(0, Math.max(0, end))}…`;
}

function place(rows: TableCell[][]): (Placed | undefined)[][] {
  const grid: (Placed | undefined)[][] = rows.map(() => []);
  rows.forEach((cells, row) => {
    let col = 0;
    for (const c of cells) {
      while (grid[row]![col]) col++;
      if (col >= MAX_COLS) break;
      const rowsLeft = Math.min(Math.max(1, Math.trunc(c.rowspan)), rows.length - row);
      const colsLeft = Math.min(Math.max(1, Math.trunc(c.colspan)), MAX_COLS - col);
      const p: Placed = { text: clip(c.text, MAX_CELL), head: c.head, row, col, rows: rowsLeft, cols: colsLeft };
      for (let r = 0; r < rowsLeft; r++) for (let k = 0; k < colsLeft; k++) grid[row + r]![col + k] ??= p;
      col += colsLeft;
    }
  });
  return grid;
}

const NUMBER = String.raw`[-−–]?\d{0,6}\.?\d{1,6}`;
/** A cell without the footnote marks after its number: stars, daggers, a letter raised or set apart, or a raised number (10 raised to a power is no mark). */
const unmarked = (s: string) => (s.length > 200 ? s : s.replace(/(?:\s?(?:[*†‡§¶#∗＊]|(?<!(?<![\d.])10)\^\(\d{1,2}\)|\^\([a-z*†‡§¶#](?:\s?,\s?[a-z]){0,4}\)|(?<=\d)\s[a-z]{1,2}(?:,[a-z])?))+$/u, "")).trim();
/** A heading without the footnote marks `jats.ts` writes in it, "Adjusted OR^(a) (95% CI)". */
const bare = (heading: string) => heading.replace(/\s?\^\([a-z*†‡§¶#](?:\s?,\s?[a-z]){0,4}\)/g, "").trim();

const P_NAME = /^(?:p|sig|significance)\.?(?:[\s\-‐‑–]{0,2}(?:values?|level))?(?:\s?\(?(?:2|two)[\s\-‐‑–]{0,2}(?:tailed|sided)\)?)?$/i;
/** Any column of p values, "Univariate p" or "p for trend", also one whose test is not known. */
const ANY_P = /(?<![\p{L}\d²])p(?![\p{L}\d²])|(?<!\p{L})sig(?:nificance)?(?!\p{L})/iu;
/** What a p can stand for instead of the test beside it, when a note under the table explains it. */
const OTHER_P = /\b(?:log[\s-]?rank|trends?|interactions?|heterogeneity|overall|global|omnibus|across|between[\s-]groups?|differences?\s(?:between|among)|likelihood[\s-]ratio)\b/i;
const HETEROGENEITY_NAME = /(?<!\p{L})I\s?(?:2|²|\^\(2\))(?![\p{L}\d])|heterogeneity|cochran|(?<!\p{L})(?:τ|tau)(?!\p{L})/iu;
/** The estimate of a reference category. */
const REFERENCE = /^1(?:\.0+)?(?:\s?[(\[]?\s?ref.*)?$/i;
const DF_NAME = /^(?:d\.?\s?f\.?|degrees? of freedom)$/i;
const DF1_NAME = /^(?:d\.?f\.?\s?(?:1|n|num|between|effect)|(?:num(?:erator)?|between|effect)\.?\s?d\.?f\.?)$/i;
const DF2_NAME = /^(?:d\.?f\.?\s?(?:2|d|den|within|error)|(?:den(?:ominator)?|within|error)\.?\s?d\.?f\.?)$/i;
const STAT = String.raw`(?:[\s\-‐‑–]{0,2}(?:values?|statistics?|stat\.?|ratio|test))?`;
const CHI = String.raw`(?:[χΧXx]\s?(?:2|²|\^\(2\))|chi[\s\-‐‑–]{0,2}squared?)`;
type Kind = "t" | "F" | "χ2" | "z";
/** What a column's name says it holds, with the df when the name prints them: "t", "t (58)", "F(2, 57)", "χ2 (df)". */
const KINDS: Array<[Kind, RegExp]> = [
  ["t", new RegExp(String.raw`^[tT]${STAT}(?:\s?[(\[]\s?(?:d\.?f\.?\s?=\s?)?(${NUMBER}|d\.?f\.?)\s?[)\]])?$`)],
  ["F", new RegExp(String.raw`^F${STAT}(?:\s?[(\[]\s?(?:d\.?f\.?\s?=\s?)?(${NUMBER}\s?[,;/]\s?${NUMBER}|d\.?f\.?(?:\s?1?\s?[,;/]\s?d\.?f\.?\s?2?)?)\s?[)\]])?$`)],
  // "Wald" beside a df column is the chi-square SPSS prints; without a df it is not read.
  ["χ2", new RegExp(String.raw`^(?:(?:(?:Pearson(?:['’]s)?|Wald|LR)\s)?${CHI}|Wald)${STAT}(?:\s?[(\[]\s?(?:d\.?f\.?\s?=\s?)?(${NUMBER}|d\.?f\.?)\s?[)\]])?$`, "i")],
  ["z", new RegExp(String.raw`^[zZ]${STAT}()$`)],
];
/** A statistic a cell names itself: "t = 2.10", "F(2, 57) = 3.10", "χ2 (1) = 4.2". */
const NAMED_CELL = new RegExp(String.raw`^([tFzZT]|${CHI})\s?(?:[(\[]\s?(?:d\.?f\.?\s?=\s?)?(${NUMBER}(?:\s?,\s?${NUMBER})?)\s?[)\]])?\s?=\s?(${NUMBER})$`, "i");
const RATIO = String.raw`(?:[A-Za-z]{1,12}[\s\-‐‑–])?(?:[acmsACMS]|adj\.?\s?)?(?:OR|HR|RR|IRR|PR|SHR)|(?:[A-Za-z]{1,12}\s)?(?:odds|hazards?|risk|rate|prevalence)\sratio(?:\s\([A-Za-z]{2,4}\))?`;
const CI = String.raw`(\d{2}(?:\.\d)?)\s?%\s?(?:CI|C\.I\.|confidence\sintervals?)`;
const RATIO_CI_NAME = new RegExp(String.raw`^(${RATIO})\s?[,;]?\s?[(\[]?\s?${CI}\s?[)\]]?$`, "i");
const RATIO_NAME = new RegExp(String.raw`^(${RATIO})$`, "i");
const CI_NAME = new RegExp(String.raw`^${CI}(?:\s(?:for|of)\s(?:the\s)?(?:${RATIO}|exp\s?\(\s?[bβ]\s?\)))?$`, "i");
const RATIO_CI_CELL = /^(\d{1,4}\.\d{1,4})\s?[(\[]\s?(\d{1,4}\.\d{1,4}\s?(?:[-−–—,;~]|to)\s?\d{1,4}\.\d{1,4})\s?[)\]]$/;
const CI_CELL = /^[(\[]?\s?(\d{1,4}\.\d{1,4}\s?(?:[-−–—,;~]|to)\s?\d{1,4}\.\d{1,4})\s?[)\]]?$/;
const P_CELL = /^(?:p\s?)?([<>=]?)\s?(\d?\.\d{1,8}(?:[eE][-−–]?\d{1,3})?)$/i;
const NUMBER_CELL = new RegExp(`^${NUMBER}$`);
const LOWER_NAME = new RegExp(String.raw`^(?:${CI}\s)?(?:lower|LL|LCI)(?:\s?(?:limit|bound|${CI}|CI))?$`, "i");
const UPPER_NAME = new RegExp(String.raw`^(?:${CI}\s)?(?:upper|UL|UCI)(?:\s?(?:limit|bound|${CI}|CI))?$`, "i");
/** The coefficient of a model; an interval between it and its ratio is the coefficient's. */
const COEFFICIENT_NAME = /^(?:β|B|beta|coef(?:f|ficients?)?\.?|estimates?|est\.|log\s?\(?(?:OR|HR|RR)\)?)(?:\s?\((?:SE|S\.E\.)\))?$/i;
const LIMIT_CELL = /^\d{1,4}\.\d{1,4}$/;
const MEAN_SQUARE_NAME = /^(?:MS|mean\ssquares?)$/i;
const ANOVA_NAME = /^(?:MS|SS|mean\ssquares?|(?:type\s\S+\s)?sums?\sof\ssquares|sum\ssq\.?|mean\ssq\.?)$/i;
const ANY_ERROR_ROW = /^(?:error|residuals?|within)\b/i;
/** An error row that serves every effect above it; "Error (time)" names the effects it belongs to. */
const ERROR_ROW = /^(?:error|residuals?|within(?:\sgroups?)?)$/i;
/** Columns that can stand between a statistic and its p without being a test of their own. */
const BESIDE_NAME = /^(?:n|SE|S\.E\.|std\.?\serrors?|standard\serrors?|SD|MS|SS|mean\ssquares?|sums?\sof\ssquares|(?:partial\s)?(?:η|eta)\s?p?\s?(?:2|²|\^\(2\)|squared)\s?p?|ηp2|effect\ssizes?|(?:Cohen['’]?s?\s)?d|(?:Hedges?['’]?\s)?g|Cram[eé]r['’]?s\sV|power)$/i;
/** A cell without a value of its own: blank, a dash, "N/A", "Ref." */
const NO_VALUE = /^(?:[\s\-‐‑–—−.…]*|n\.?\s?[adre]\.?|n\/[ae]|nil|none|not\s(?:applicable|available|estimable|reported|calculated)|(?:[^a-z]*|1(?:\.0+)?\s?[(\[]?)ref(?:erence|erent)?(?:\s(?:category|group|level))?[.)\]]*)$/i;
const noValue = (t: string | undefined) => NO_VALUE.test(unmarked(t ?? ""));
/** A cell of words where a statistic or p is expected, "β" or "5 years": the name of another column. */
const isName = (t: string) => (/^[^\p{L}]*\d/u.test(t) ? /\p{L}{4}|=/u.test(t) : /\p{L}/u.test(t)) && !NAMED_CELL.test(t) && !P_CELL.test(t) && !noValue(t) && !/ref(?:erence|erent)?\b|^n\.?\s?s\.?$|^non?[\s-]?t?\s?sig|^[-−–]?inf(?:inity)?$/i.test(t);

/** The p of a cell, with its sign: "= .02", "< 0.001"; null for "ns", a dash or a power of ten. */
function pOf(cell: string): string | null {
  const m = P_CELL.exec(unmarked(cell));
  return m ? `p ${m[1] || "="} ${m[2]}` : null;
}

/** "1,200" in a df column: one df with a thousands separator, or two df? */
const MAYBE_THOUSANDS = /^\d{1,3},\d{3}$/;

/** The df of a test, "58" or "2, 57", when `n` numbers can be read. */
function dfOf(cell: string | undefined, n: 1 | 2): string | null {
  const parts = unmarked(cell ?? "").split(/\s?[,;/]\s?/);
  return parts.length === n && parts.every((x) => /^\d{1,6}(?:\.\d{1,4})?$/.test(x) && Number(x) > 0) ? parts.join(", ") : null;
}

/** The columns of one p: its statistic and, where they are columns of their own, its df or interval. */
interface Group {
  p: number;
  stat: number;
  df: number[];
  ci?: number;
  /** The columns of an interval's lower and upper limit, and its level. */
  limits?: { at: [number, number]; level: string };
}

const isStat = (n: string) => KINDS.some(([, re]) => re.test(n)) || RATIO_CI_NAME.test(n) || RATIO_NAME.test(n) || /^(?:test\s)?statistics?$|^(?:t|χ2|F|z)(?:\s?\/\s?(?:t|χ2|F|z)){1,3}$/i.test(n);
const isDf = (n: string) => DF_NAME.test(n) || DF1_NAME.test(n) || DF2_NAME.test(n);

/**
 * The p columns with the statistic each belongs to: the nearest one to its left, under the same upper
 * heading, with nothing between them but columns known to go with it. A column this does not know may
 * be the p's own test ("x | y | z | Peak T | p": z is a place in the brain).
 * `notes` has, for a heading with a footnote mark, the notes under the table.
 */
function groupsOf(names: string[], uppers: string[], notes: string[]): Group[] {
  /** For a limit under a heading of its own, "95% CI" over "Lower | Upper": the interval's level and the headings above it. */
  const limitsHead = (c: number) => {
    if (!LOWER_NAME.test(names[c]!) && !UPPER_NAME.test(names[c]!)) return null;
    const path = uppers[c]!.split(" > ");
    const level = CI_NAME.exec((path.at(-1) ?? "").replace(/^\d+:/, ""))?.[1];
    return level ? { level, above: path.slice(0, -1).join(" > ") } : null;
  };
  const levelOf = (c: number) => limitsHead(c)?.level ?? new RegExp(CI, "i").exec(names[c]!)?.[1];
  /** The columns to the left of a p, up to the p before it or to another heading. */
  const leftOf = (p: number) => {
    const near: number[] = [];
    for (let c = p - 1; c >= 0 && !ANY_P.test(names[c]!) && (uppers[c] === uppers[p] || limitsHead(c)?.above === uppers[p]); c--) near.push(c);
    return near;
  };
  const sort = (c: number) => (isStat(names[c]!) ? "test" : DF_NAME.test(names[c]!) ? "df" : DF1_NAME.test(names[c]!) ? "df1" : DF2_NAME.test(names[c]!) ? "df2" : CI_NAME.test(names[c]!) ? "interval" : LOWER_NAME.test(names[c]!) ? "lower" : UPPER_NAME.test(names[c]!) ? "upper" : "");
  const isP = (c: number, p: number) => c >= 0 && ANY_P.test(names[c]!) && uppers[c] === uppers[p];
  /** An interval that says which ratio it is for: "95% CI for crude OR". */
  const forOne = (c: number) => /\s(?:for|of)\s/i.test(limitsHead(c) ? uppers[c]!.split(" > ").at(-1)! : CI_NAME.test(names[c]!) ? names[c]! : "");
  const groups: Group[] = [];
  names.forEach((name, p) => {
    if (!P_NAME.test(name)) return;
    const near = leftOf(p);
    // The p before this one under the same heading, and the first and last of them.
    const before = isP(p - near.length - 1, p) ? p - near.length - 1 : undefined;
    let start = p;
    for (let c = before ?? -1; isP(c, p); c = start - leftOf(start).length - 1) start = c;
    const right: number[] = [];
    for (let c = p + 1; c < names.length && uppers[c] === uppers[p]; c++) right.push(c);
    const last = right.filter((c) => ANY_P.test(names[c]!)).at(-1) ?? p;
    // "p | OR | p | aOR": every p stands before its test here, so the test to its left is another's.
    if (start !== last && !leftOf(start).some((c) => isStat(names[c]!)) && right.some((c) => c > last)) return;
    const hasDf = near.some((c) => DF_NAME.test(names[c]!));
    const stats = near.filter((c) => isStat(names[c]!) && (hasDf || !/^Wald$/i.test(names[c]!)));
    const stat = stats[0];
    if (stat === undefined) return;
    if (near.some((c) => c > stat && !isDf(names[c]!) && !CI_NAME.test(names[c]!) && !limitsHead(c) && !levelOf(c) && !BESIDE_NAME.test(names[c]!))) return;
    if (/^z$/i.test(names[stat]!) && /^y$/i.test(names[stat - 1] ?? "")) return;
    // Two statistics side by side share what follows them, and an interval can name the ratio it is for.
    if (stats.length > 1 && stats[1] === stat - 1) return;
    // One p after two ratios may compare them.
    if (stats.filter((c) => RATIO_NAME.test(names[c]!) || RATIO_CI_NAME.test(names[c]!)).length > 1) return;
    const ratios = names.filter((n) => RATIO_NAME.test(n) || RATIO_CI_NAME.test(n)).length;
    if (ratios > 1 && near.some(forOne)) return;
    // A note may say that a p is that of a trend or of an exact test, and the p of a pooled ratio beside its I² may be the heterogeneity's.
    const ratio = RATIO_NAME.test(names[stat]!) || RATIO_CI_NAME.test(names[stat]!);
    if (ratio ? OTHER_P.test(notes[p]!) : !["t", "F"].includes(KINDS.find(([, re]) => re.test(names[stat]!))?.[0] ?? "") && /\bexact\b/i.test(notes[p]!)) return;
    if (ratio && names.filter((n) => ANY_P.test(n)).length === 1 && names.some((n) => HETEROGENEITY_NAME.test(n))) return;
    // Between two statistics it is open which of them a df on the left belongs to; after another p it is that test's,
    // unless the columns before the first p stand in the same order.
    const other = leftOf(start);
    const alike = near.findIndex((c, k) => other[k] === undefined || sort(c) !== sort(other[k]));
    const own = near.filter((c, k) => c > stat || (stats.length === 1 && (alike < 0 || k < alike) && (!ratio || !near.some((b) => b < c && COEFFICIENT_NAME.test(names[b]!)))));
    const at = (re: RegExp) => own.filter((c) => re.test(names[c]!));
    const [one, first, second] = [at(DF_NAME), at(DF1_NAME), at(DF2_NAME)];
    const df = one.length === 1 && !first.length && !second.length ? one : !one.length && first.length === 1 && second.length === 1 ? [first[0]!, second[0]!] : [];
    const ci = at(CI_NAME);
    const [low, high] = [at(LOWER_NAME), at(UPPER_NAME)];
    const level = low.length === 1 && high.length === 1 ? levelOf(low[0]!) : undefined;
    const limits = level && level === levelOf(high[0]!) ? { limits: { at: [low[0]!, high[0]!] as [number, number], level } } : {};
    groups.push({ p, stat, df, ...(ci.length === 1 ? { ci: ci[0]! } : limits) });
  });
  return groups;
}

/** The test of a row in the form the extractor reads, or null where a part is missing or cannot be read. */
function resultOf(name: string, g: Group, cells: string[], names: string[], errorDf: string | null): string | null {
  const p = pOf(cells[g.p]!);
  const cell = unmarked(cells[g.stat]!);
  if (!p || !cell) return null;
  const both = RATIO_CI_NAME.exec(name);
  if (both) {
    const m = RATIO_CI_CELL.exec(cell);
    return m ? `${both[1]} (${both[2]}% CI) = ${m[1]} (${m[2]}), ${p}` : null;
  }
  if (RATIO_NAME.test(name)) {
    if (g.limits) {
      const [low, high] = g.limits.at.map((c) => unmarked(cells[c]!)) as [string, string];
      return [cell, low, high].every((x) => LIMIT_CELL.test(x)) ? `${name} = ${cell}, ${g.limits.level}% CI ${low}–${high}, ${p}` : null;
    }
    const level = g.ci === undefined ? null : CI_NAME.exec(names[g.ci]!);
    const limits = g.ci === undefined ? null : CI_CELL.exec(unmarked(cells[g.ci]!));
    return level && limits && LIMIT_CELL.test(cell) ? `${name} = ${cell}, ${level[1]}% CI ${limits[1]}, ${p}` : null;
  }
  let kind: Kind | undefined;
  let value = cell;
  let printed: string | undefined;
  const named = NAMED_CELL.exec(cell);
  if (named) {
    kind = /^t$/i.test(named[1]!) ? "t" : named[1] === "F" ? "F" : /^z$/i.test(named[1]!) ? "z" : "χ2";
    [printed, value] = [named[2], named[3]!];
  } else {
    for (const [k, re] of KINDS) {
      const m = re.exec(name);
      if (!m) continue;
      [kind, printed] = [k, m[1]];
      break;
    }
    // "t (df)" over "2.10 (58)"; "2.10 (58)" under "t" alone could hold anything in its parentheses.
    const inCell = printed && /^d/i.test(printed) ? /^(\S+)\s?[(\[]\s?([^()\[\]]+?)\s?[)\]]$/.exec(value) : null;
    if (inCell) [value, printed] = [inCell[1]!, inCell[2]];
    else if (printed && /^d/i.test(printed)) printed = undefined;
  }
  if (!kind || !NUMBER_CELL.test(value)) return null;
  if (kind === "z") return `z = ${value}, ${p}`;
  const n = kind === "F" ? 2 : 1;
  const df = printed ? dfOf(printed, n) : g.df.length === 2 && n === 2 ? dfOf(g.df.map((c) => unmarked(cells[c]!)).join(", "), 2) : g.df.length === 1 ? dfOf(cells[g.df[0]!], n) ?? (n === 2 && errorDf && dfOf(cells[g.df[0]!], 1) ? `${dfOf(cells[g.df[0]!], 1)}, ${errorDf}` : null) : null;
  return df ? `${kind} = ${value}, df = ${df}, ${p}` : null;
}

/**
 * A heading as it is repeated beside each value, cut to a label's length: up to the first result it prints,
 * so "Model 2, F(3, 96) = 4.10, p = .009" is "Model 2" and that result is not read once per row.
 * `tableLines` writes the whole heading once.
 */
function short(heading: string): string {
  const [first] = findReportedNumbers(heading);
  const label = first ? trimEnd(heading.slice(0, first.index), OPEN_END) : heading;
  return label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL)}…` : label;
}

/** Pieces of a row's name as one text; set apart with "|" where a pattern would read one result across them. */
function joined(pieces: string[], separator: string): string {
  const texts = pieces.filter(Boolean);
  const one = texts.join(separator);
  const results = (t: string) => findReportedNumbers(t).map((x) => x.text).join("\n");
  return results(one) === texts.map(results).filter(Boolean).join("\n") ? one : texts.join(" | ");
}

/** The rows of a table as lines of at most `max` characters together, header rows aside; before them, headings that print a result. `notes` stand under the table. */
export function tableLines(head: TableCell[][], body: TableCell[][], notes = "", max = MAX_CHARS): string[] {
  head = head.slice(0, MAX_HEAD_ROWS);
  const grid = place([...head, ...body.slice(0, MAX_ROWS)]);
  const width = Math.max(0, ...grid.map((r) => r.length));
  const row = (r: (Placed | undefined)[]) => Array.from({ length: width }, (_, c) => r[c]);
  let names: string[] = Array<string>(width).fill("");
  let uppers: string[] = Array<string>(width).fill("");
  let groups: Group[] = [];
  const setNames = (rows: (Placed | undefined)[][]) => {
    const paths = Array.from({ length: width }, (_, c) => [...new Set(rows.map((r) => r[c]).filter((x) => x?.text))].map((x) => x!));
    names = paths.map((p) => unmarked(bare(p.at(-1)?.text ?? "")));
    // The heading above a column's own name; columns under none are one group.
    uppers = paths.map((p) => p.slice(0, -1).map((x) => `${x.col}:${bare(x.text).replaceAll(" > ", " ").slice(0, MAX_LABEL)}`).join(" > "));
    groups = groupsOf(names, uppers, paths.map((p, c) => (names[c] !== (p.at(-1)?.text.trim() ?? "") ? notes : "")));
    over = uppers.map((u) => short(u.split(" > ").map((h) => h.replace(/^\d+:/, "")).filter(Boolean).join(" ")));
    full = names.map((n, c) => [over[c]!, short(n)].filter(Boolean).join(" "));
  };
  /** The headings above a column's own name, for its label. */
  let over: string[] = [];
  let full: string[] = [];
  const own = grid.map(row);
  let start = head.length;
  // Without <thead>, the first row names the columns.
  if (!start && own.length) start = 1;
  const out: string[] = [];
  let part = "";
  const rows = own.slice(start);
  /**
   * The error df of an F in an analysis of variance table, which prints it in a later row: the next
   * "Error", "Residual" or "Within" row's, when that row's mean square gives the printed F.
   */
  const errorDf = (g: Group, i: number, texts: string[]): string | null => {
    const ms = names.findIndex((n, c) => MEAN_SQUARE_NAME.test(n) && uppers[c] === uppers[g.stat]);
    if (!names[g.stat]!.startsWith("F") || g.df.length !== 1 || ms < 0) return null;
    const named = (r: (Placed | undefined)[] | undefined) => r?.find((x) => x?.text)?.text ?? "";
    if (rows.some((r) => ANY_ERROR_ROW.test(named(r)) && !ERROR_ROW.test(named(r)))) return null;
    const at = rows.findIndex((r, k) => k > i && ERROR_ROW.test(named(r)));
    const error = rows[at];
    if (ERROR_ROW.test(named(rows[at + 1]))) return null;
    // A row with a mean square and no F, "Subjects(Group)", can be the error term of some effects.
    const start = rows.findLastIndex((r, k) => k < i && ERROR_ROW.test(named(r))) + 1;
    if (rows.slice(start, Math.max(start, at)).some((r) => /\d/.test(r[ms]?.text ?? "") && !/\d/.test(r[g.stat]?.text ?? ""))) return null;
    const [effect, within, f] = [texts[ms]!, error?.[ms]?.text ?? "", texts[g.stat]!].map((x) => (NUMBER_CELL.test(unmarked(x)) ? unmarked(x) : ""));
    if (!effect || !within || !f) return null;
    const half = (x: string) => 0.5 * 10 ** -(x.split(".")[1]?.length ?? 0);
    const [lo, hi] = [(Number(effect) - half(effect)) / (Number(within) + half(within)), (Number(effect) + half(effect)) / Math.max(1e-12, Number(within) - half(within))];
    const [low, high] = [Number(f) - half(f), Number(f) + half(f)];
    return low <= hi && lo <= high && hi - lo <= 0.1 * Number(f) + 2 * half(f) ? dfOf(error![g.df[0]!]?.text, 1) : null;
  };
  let size = 0;
  let stopped = false;
  const write = (line: string) => {
    const text = trimEnd(line, OPEN_END);
    stopped ||= size + text.length + 2 > max;
    if (stopped) return;
    size += text.length + 2;
    out.push(text);
  };
  const nameColumns = (heads: (Placed | undefined)[][]) => {
    setNames(heads);
    const once = [...new Set(heads.flat())].flatMap((x) => (x && short(bare(x.text)) !== bare(x.text) ? [bare(x.text)] : []));
    if (once.length) write(`Columns: ${once.join(" | ")}`);
  };
  nameColumns(own.slice(0, start));
  /** Does a row from `k` on, before the next one with a p, have a statistic? A reference category has none. */
  const sharesP = (g: Group, k: number, step: 1 | -1): boolean => {
    for (let r = rows[k]; r && noValue(r[g.p]?.text); r = rows[(k += step)]) if (/\d/.test(r[g.stat]?.text ?? "") && !REFERENCE.test(unmarked(r[g.stat]!.text))) return true;
    return false;
  };
  rows.forEach((cells, i) => {
    if (stopped) return;
    const r = start + i;
    const filled = new Set(cells.filter((x) => x?.text));
    if (!filled.size) return;
    const texts = cells.map((x) => x?.text ?? "");
    // A row of names in the middle of the table, such as "t | df | p" under a part's title, names the columns below it.
    const plain = texts.map(unmarked);
    const isP = (t: string) => P_NAME.test(t) || /^(?:[a-z]+\s)?p(?:[\s\-‐‑–]?values?)?$/i.test(t);
    const named = plain.filter((t, c) => c > 0 && (isP(t) || isDf(t) || isStat(t) || CI_NAME.test(t)));
    const values = plain.some((t, c) => c > 0 && (NUMBER_CELL.test(t) || P_CELL.test(t)));
    if (named.length > 1 && !values) {
      nameColumns([cells]);
      return;
    }
    // Names this does not know, "β | P (Wald)", end the reading of the columns they stand in.
    groups = groups.filter((g) => cells[g.stat] === cells[g.p] || ![g.stat, g.p].some((c) => isName(plain[c]!)));
    // Half names, half values: which column holds what from here on is open. One "F" can be a patient's sex.
    if (named.length > 1 || named.some(isP)) groups = [];
    // One cell alone titles the rows under it.
    if (filled.size === 1) {
      const title = [...filled][0]!;
      if (title.row !== r) return;
      const category = /(?<![A-Za-z])ref(?:erence)?(?![A-Za-z])/i.test(title.text);
      if (!category) part = short(title.text);
      if (category || part !== title.text) write(title.text);
      return;
    }
    const used = new Set<number>();
    const results: Array<{ at: number; text: string }> = [];
    for (const g of groups) {
      const columns = [g.stat, ...g.df, ...(g.ci === undefined ? [] : [g.ci]), ...(g.limits?.at ?? []), g.p];
      const placed = columns.map((c) => cells[c]);
      // A p that spans several rows is one test's only if its statistic spans the same rows; it is written once.
      if (placed.some((x) => !x || x.row !== r || x.rows !== placed[0]!.rows) || new Set(placed).size < placed.length) continue;
      // One p for all levels of a factor stands beside one of them: a row above or below, with no p between, then has a statistic and no p.
      if (sharesP(g, i - 1, -1) || sharesP(g, i + placed[0]!.rows, 1)) continue;
      if (g.df.length === 1 && MAYBE_THOUSANDS.test(plain[g.df[0]!]!) && (names.some((n) => ANOVA_NAME.test(n)) || rows.some((x) => ANY_ERROR_ROW.test(x.find((y) => y?.text)?.text ?? "")))) continue;
      const text = resultOf(names[g.stat]!, g, texts, names, errorDf(g, i, texts));
      if (!text) continue;
      columns.forEach((c) => used.add(c));
      results.push({ at: g.stat, text });
    }
    const parts: string[] = [];
    let first = 0;
    const lead: string[] = [];
    while (first < width && lead.length < 3 && (first === 0 || (texts[first] && !/^[^A-Za-z]*\d/.test(texts[first]!) && !findReportedNumbers(texts[first]!).length && !groups.some((g) => g.stat === first || g.p === first)))) {
      if (texts[first] && (first === 0 || cells[first] !== cells[first - 1])) lead.push(cells[first]!.row === r ? texts[first]! : short(texts[first]!));
      first++;
    }
    for (let c = first; c < width; c++) {
      const hit = results.find((x) => x.at === c);
      if (hit) parts.push([over[c]!, hit.text].filter(Boolean).join(": "));
      if (used.has(c) || !texts[c] || (c > first && cells[c] === cells[c - 1])) continue;
      if (cells[c]!.row !== r) continue;
      parts.push(full[c] ? `${full[c]} = ${texts[c]}` : texts[c]!);
    }
    const name = joined(lead, ", ");
    const label = joined([part, name], ": ");
    if (parts.length) write([label, ...parts].filter(Boolean).join(" | "));
    else if (name) write(label);
  });
  if (stopped || body.length > MAX_ROWS) out.push("(The rest of this table is not read here.)");
  return out;
}
