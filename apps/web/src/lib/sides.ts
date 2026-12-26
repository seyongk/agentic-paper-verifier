import { MULTIVARIATE_EVIDENCE, WILKS_LAMBDA, checkPercentage, checkRatioCi, checkReportedP, decimalsOf, findReportedNumbers, findReportedTests, grimTest, sentenceAround, type PaperDocument, type PublishedReport, type ReportedNumber, type ReportedTest } from "@apv/core/verifier";
import { lambdaFor } from "../demo/rules.ts";
import { evidenceQuoteFound, evidenceTarget, quotedSentences, quotesExactly } from "./evidence.ts";

// The two sides of a disagreement, for the report to show next to each other: the printed number and
// the one this page gets from the numbers beside it, or the paper's sentence and the line of code.
// Nothing here is a model's word: numbers are recomputed here, sentences and lines copied from the files.

type Verdict = PublishedReport["verdicts"][number];

export interface Shown {
  label: string;
  value: string;
  /** What the value says at .05, or why it cannot stand. */
  note?: string;
}
export interface Cited {
  /** The verdict's own evidence string; the report lists it again unless it quotes the whole of `text`. */
  evidence: string;
  whole: boolean;
  where: string;
  text: string;
}
export interface Sides {
  /** What the paper prints and what it should be with the numbers beside it; third, a Wilks' Λ that backs what is printed. */
  numbers: [Shown, Shown, Shown?] | null;
  cited: { paper: Cited[]; code: Cited[] } | null;
}

const spaced = (s: string) => s.replace(/\s+/g, " ").trim();
const SYMBOL: Record<ReportedTest["test"], string> = { t: "t", F: "F", chi2: "χ²", z: "z", r: "r" };

/** The numbers without where and how they are printed, to tell one result from another; a ratio with what it is called ("adj. HR"). */
const valuesOf = ({ index: _, text, ...rest }: ReportedNumber) => JSON.stringify({ ...rest, ...(rest.kind === "ratio" && { of: text.slice(0, text.indexOf(rest.estimate)).toLowerCase().replace(/[^a-z]+/g, " ").trim() }) });

/** Every result the paper prints, with its sentence: read once per paper, since a report can have many rows. */
const read = new WeakMap<PaperDocument, Map<string, string[]>>();
/**
 * The sentences in which the paper prints this result. It is read there with the text around it, which
 * a verdict that names it may have left out: a "× 10⁻²" after the p, "for interaction", a Wilks' Λ.
 */
function printedIn(x: ReportedNumber, paper: PaperDocument): string[] {
  let all = read.get(paper);
  if (!all) {
    all = new Map();
    for (const { text } of paper.sections) for (const y of findReportedNumbers(text)) all.set(valuesOf(y), [...(all.get(valuesOf(y)) ?? []), sentenceAround(text, y.index, y.text.length, 2000)]);
    read.set(paper, all);
  }
  return all.get(valuesOf(x)) ?? [];
}

/** A p with the paper's own way of writing a zero before the point, and enough decimals to stay on its side of the printed one and of .05. */
function shownP(p: number, printed: string, round = Math.round): string {
  const style = (s: string) => (printed.startsWith(".") ? s.replace(/^0/, "") : s);
  if (p < 0.001 && Number(printed) >= 0.001) return `p < ${style("0.001")}`;
  const small = p < 0.0001;
  const exponent = Math.floor(Math.log10(p));
  const written = (d: number) => (round === Math.round ? (small ? p.toExponential(d) : p.toFixed(d)) : small ? `${(round(p * 10 ** (d - exponent)) / 10 ** d).toFixed(d)}e${exponent}` : (round(p * 10 ** d) / 10 ** d).toFixed(d));
  const kept = (x: number) => x > 0 && x <= 0.05 === p <= 0.05 && Math.sign(x - Number(printed)) === Math.sign(p - Number(printed));
  let d = small ? 2 : 3;
  while (d < 15 && !kept(Number(written(d)))) d++;
  return `p = ${style(written(d))}`;
}
const at05 = (significant: boolean) => (significant ? "significant at .05" : "not significant at .05");
/** What a printed p says at .05, a p of .05 itself counted as the tools do; null where an inequality leaves it open. */
const printedAt05 = (comparator: string, p: number) => (comparator === "=" ? p <= 0.05 : comparator === "<" ? p <= 0.05 || null : p >= 0.05 ? false : null);

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TOOL: Record<string, string> = { test: "check_p_value", ratio: "check_ratio_ci", percentage: "check_percentage", mean: "grim_check" };
/**
 * What the verdict's evidence gives as the result of the tool for this kind of number ("check_p_value:
 * t(58) = 2.10 gives p = 0.0401 …"), as the rules write it and the agents are told to. A rationale is free
 * text: the same digits there may be a dose, or a number the verdict goes on to accept. A result that the
 * tool got from another count or mean, or held against another printed number ("not 68.3%", "reported p = .72") is not this one's.
 */
const toolSaid = (v: Verdict, x: ReportedNumber) => {
  const printed = x.kind === "percentage" ? x.percent : "reportedP" in x ? x.reportedP : undefined;
  const own = (e: string) => [...e.matchAll(/\bnot (?:the )?([\d.]*\d) ?%|\breported p\s*([=<>≤≥])\s*([\d.]*\d(?:e-\d+)?)/gi)].every((m) => Number(m[1] ?? m[3]) === Number(printed) && (!m[2] || !("comparator" in x) || m[2] === x.comparator));
  return v.evidence.filter((e) => new RegExp(`^\\W*(?:website_)?${TOOL[x.kind]}\\b`, "i").test(e) && own(e)).join("\n");
};
/** Whether one of these numbers stands there as a whole one, no count of a fraction. */
const gives = (said: string, forms: string[], unit = "") => forms.some((f) => new RegExp(`(?<![\\d./])${escaped(f).replace(/^0(?=\\\.)/, "0?")}(?!\\d|\\.\\d|/|e-)${unit}`, "i").test(said));
/** The recomputed p as the tools print it, or with three decimals; not where that is the printed p again. */
const formsOf = (p: number, printed: string) => (p < 0.0001 ? [p.toExponential(2)] : [p.toFixed(4), p.toFixed(3)]).filter((f) => Number(f) > 0 && Number(f) !== Number(printed));

/** Both sides of one result that does not fit; null when it fits, or the verdict is about something else. */
function numberSides(x: ReportedNumber, said: string, sentences: string[]): Sides["numbers"] {
  const pair = (comparator: string, reportedP: string, p: number, from: string, settled: boolean): [Shown, Shown] | null => {
    if (!gives(said, formsOf(p, reportedP))) return null;
    const printed = settled ? printedAt05(comparator, Number(reportedP)) : null;
    const note = (significant: boolean) => (printed === null ? {} : { note: at05(significant) });
    return [
      { label: "The paper prints", value: `p ${comparator} ${reportedP}`, ...note(printed!) },
      { label: from, value: shownP(p, reportedP), ...note(p <= 0.05) },
    ];
  };
  switch (x.kind) {
    case "test": {
      const r = checkReportedP(x);
      if (r.consistent) return null;
      const df = x.df1 === undefined ? "" : `(${x.df1}${x.df2 === undefined ? "" : `, ${x.df2}`})`;
      // With the statistic an F was converted from in the sentence, F alone does not settle significance (`besideF` in rules.ts).
      const settled = x.test !== "F" || !sentences.some((s) => MULTIVARIATE_EVIDENCE.test(s) || WILKS_LAMBDA.test(s));
      const two = pair(x.comparator, x.reportedP, r.recomputedP, `${SYMBOL[x.test]}${df} = ${x.value} gives${x.test === "F" || x.test === "chi2" ? "" : " (two-tailed)"}`, settled);
      // Printed twice, once without that Λ, the result may be another outcome's.
      const beside = sentences.flatMap((s) => findReportedTests(s).filter((t) => valuesOf(t) === valuesOf(x)).map((t) => lambdaFor(s, t, t.index)));
      const backs = beside.every((b) => b && b.words === beside[0]!.words) ? beside[0] : null;
      if (!two || !backs) return two;
      const [low, high] = [shownP(backs.pRange[0], x.reportedP, Math.floor), shownP(backs.pRange[1], x.reportedP, Math.ceil)];
      const value = low === high ? low : low.startsWith("p <") ? high.replace("=", "≤") : `${low}–${high.slice(4)}`;
      return [...two, { label: `${backs.words} beside it gives`, value, note: `after rounding; fits the printed p, if the design has ${backs.design}` }];
    }
    case "ratio": {
      const r = checkRatioCi(x);
      if (r.status === "outside" && said.includes(`The ratio ${x.estimate} lies outside its own`))
        return [
          { label: "The paper prints the ratio", value: x.estimate, note: "outside its own interval" },
          { label: `and its ${x.level}% interval`, value: `${x.lower} to ${x.upper}` },
        ];
      return r.status === "inconsistent" && r.recomputedP !== null && x.comparator && x.reportedP ? pair(x.comparator, x.reportedP, r.recomputedP, `Its ratio and ${x.level}% interval give`, true) : null;
    }
    case "percentage": {
      const r = checkPercentage(x.count, x.total, x.percent);
      const actual = r.actual.toFixed(decimalsOf(x.percent)); // as the paper would print it
      const counts = new RegExp(`(?<![\\d.])${x.count} ?(?:/|of|out of) ?${x.total}(?![\\d.]*\\d)`);
      return r.consistent || !counts.test(said) || !gives(said, [actual, ...(/= ([\d.]+)%/.exec(r.explanation)?.slice(1) ?? [])], " ?%") ? null : [{ label: "The paper prints", value: `${x.percent}%` }, { label: `${x.count} of ${x.total} is`, value: `${actual}%` }];
    }
    case "mean": {
      const r = grimTest(x.mean, x.n);
      const nearest = r.nearestPossible.map((m) => m.toFixed(decimalsOf(x.mean)));
      return r.consistent || ![x.mean, ...nearest].every((m) => gives(said, [m])) ? null : [{ label: "The paper prints a mean of", value: x.mean }, { label: `Nearest possible for n = ${x.n}`, value: nearest.join(" or "), note: "if each value is a whole number" }];
    }
    default:
      return null;
  }
}

/** How many places a side names; the others stay in the evidence list. */
const CITED = 2;
const LONGEST = 420;

/** The cited sentences and code lines that are where the evidence says, in the words of the files. */
function citedSides(v: Verdict, paper: PaperDocument): Sides["cited"] {
  const said: Cited[] = [];
  const code: Cited[] = [];
  for (const evidence of v.evidence) {
    if (!evidenceQuoteFound(evidence, paper, 0)) continue;
    const { key, line } = evidenceTarget(evidence, paper)!;
    const section = paper.sections.find((s) => key === `s:${s.id}`);
    const text = section ? quotedSentences(evidence, paper) : line ? paper.code?.find((f) => key === `c:${f.path}`)?.content.split("\n")[line - 1]?.trim() : null;
    const side = section ? said : code;
    // Where the verdict quotes the paper loosely, its own words stay to be read. A notebook's text cells are no code.
    const quoted = text && quotesExactly(evidence, paper, text);
    if (!quoted || text.length > LONGEST || side.length === CITED || (/\.ipynb$/i.test(key) && text.startsWith("#"))) continue;
    side.push({ evidence, whole: quoted === "whole", where: section ? section.heading : /\.ipynb$/i.test(key) ? `${key.slice(2)}, line ${line} as shown here` : `${key.slice(2)} line ${line}`, text });
  }
  return said.length && code.length ? { paper: said, code } : null;
}

/** The two numbers as one line for a closed row: "p < .05 → F(2, 116) = 2.91 gives p = .058, not significant at .05". */
export function sidesLine([printed, other]: NonNullable<Sides["numbers"]>): { printed: string; label: string; value: string; note?: string } {
  const note = other.note && other.note === printed.note ? `${other.note} either way` : other.note;
  const label = other.label
    .replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())
    .replace(/^and (?=its )/, "outside ") // a ratio and the interval that does not hold it
    .replace(/ \(two-tailed\)$/, ", two-tailed,")
    .replace(/(?<! gives?| is|,)$/, ":");
  return { printed: printed.value, label, value: other.value, ...(note && { note }) };
}

/** What a rationale says besides the number on the line: its sentences without that number. Only for words of this site, where such a sentence holds nothing else. */
export function besideLine(rationale: string, { value }: { value: string }): string {
  const numbers = value.match(/\.?\d[\d.]*/g) ?? [];
  return rationale.split(/(?<=[.!?])\s+(?=[A-Z\d])/).filter((s) => !numbers.every((n) => s.includes(n))).join(" ");
}

/** What a contradiction is between; null for any other verdict, and where this page cannot show both sides itself. */
export function sidesOf(v: Verdict, paper: PaperDocument | null): Sides | null {
  if (!paper || v.status !== "contradicted") return null;
  const results = new Map(findReportedNumbers(spaced(v.checks ?? v.claim)).map((x) => [valuesOf(x), x]));
  const pairs = [...results.values()].flatMap((x) => {
    try {
      const sentences = printedIn(x, paper);
      const pair = sentences.length ? numberSides(x, toolSaid(v, x), sentences) : null;
      return pair ? [pair] : [];
    } catch {
      return []; // numbers no test can have, such as an r above 1
    }
  });
  const numbers = pairs.length === 1 ? pairs[0]! : null;
  const cited = citedSides(v, paper);
  return numbers || cited ? { numbers, cited } : null;
}
