import { checkRatioCi, checkReportedP, findRatios, findReportedTests, type PaperDocument, type PublishedReport } from "@apv/core/verifier";
import { besideF, LAMBDA_FITS_P } from "../demo/rules.ts";
import { evidenceQuoteFound, evidenceTarget, quotedSentences, wholeAt } from "./evidence.ts";

type Verdict = PublishedReport["verdicts"][number];

/** The words `multivariateNote` ends with when Wilks' Λ fits the printed p and F does not. */
const F_IS_ODD = /the printed F is the number that disagrees/;
const FROM_MULTIVARIATE = /which F is converted from/;

/**
 * A p mismatch as `check_p_value` words it, read back from the rationale; null for any other verdict.
 * `significant` is what the printed p says at .05, counted as the tool does (p ≤ .05); null where an
 * inequality leaves it open ("p > .01", "p < .10").
 */
function mismatch(v: Verdict): { recomputed: string; printed: string; significant: boolean | null } | null {
  if (v.status !== "contradicted" || !v.checks) return null;
  const m = /^\S.{0,60}? gives p = ([\d.]+(?:e-?\d+)?)\b.{0,80}?inconsistent with reported p ([=<>]) ([\d.]*\d(?:e-?\d+)?)/i.exec(v.rationale);
  if (!m) return null;
  const [, recomputed, comparator, p] = m as unknown as [string, string, string, string];
  const below = Number(p) <= 0.05;
  return { recomputed, printed: `p ${comparator} ${p}`, significant: comparator === "=" ? below : comparator === "<" ? below || null : Number(p) >= 0.05 ? false : null };
}

/** A ratio and its interval that cannot both be right, as `check_ratio_ci` words it. */
const RATIO_OUTSIDE = /^The ratio \S+ lies outside its own/;
const LOG_SCALE = /looks like the interval of the log ratio/;
const isOutside = (v: Verdict) => v.status === "contradicted" && !!v.checks && RATIO_OUTSIDE.test(v.rationale);
const fromInterval = (v: Verdict) => v.rationale.startsWith("The ratio ");

const SAME_SIDE = "Both fall on the same side of .05.";
/** Whether a p mismatch leaves significance at .05 as printed, by the words `plainMeaning` gave it. */
export const keepsSignificance = (meaning: string | null) => !!meaning?.endsWith(SAME_SIDE);

/** What a p mismatch means, in one sentence without statistics terms beyond p; null where the rules cannot say. */
export function plainMeaning(v: Verdict): string | null {
  if (isOutside(v) && LOG_SCALE.test(v.rationale)) return "The ratio and its confidence interval seem to be printed on different scales.";
  if (isOutside(v)) return "The ratio and its confidence interval cannot all be right as printed.";
  const m = mismatch(v);
  if (!m) return null;
  const own = fromInterval(v) ? "confidence interval" : "statistic";
  if (F_IS_ODD.test(v.rationale)) return "The printed F and p do not fit each other. Another number in the sentence suggests that F is the misprint, if the design is as described below.";
  if (FROM_MULTIVARIATE.test(v.rationale)) return "The printed F and p do not fit each other, and the rules cannot tell which one is wrong.";
  const both = `The paper prints ${m.printed}, but its own ${own} gives p = ${m.recomputed}.`;
  // Which side the recomputed p is on comes from the tool's own words, not from the rounded number.
  if (/changes significance/.test(v.rationale) && m.significant !== null)
    return `The paper prints ${m.printed}, ${m.significant ? "significant" : "not significant"} at .05. Its own ${own} gives p = ${m.recomputed}, ${m.significant ? "which is not" : "which is"}.`;
  if (/significant at α = \.05 does not change/.test(v.rationale) && m.significant !== null) return `${both} ${SAME_SIDE}`;
  return both;
}

export const named = (paper: PaperDocument) => `“${paper.title}”${paper.doi ? ` (doi:${paper.doi})` : ""}`;

/**
 * The question about code that contradicts the paper: the cited sentences and lines, copied from the
 * paper and the files, and nothing the model wrote, whose reading of them may be wrong. A citation
 * whose quote is not there, for code on that very line, is left out; null when no line or no sentence
 * is left.
 */
function codeQuestion(v: Verdict, paper: PaperDocument): string | null {
  if (v.status !== "contradicted") return null;
  const said = new Set<string>();
  const code = new Set<string>();
  for (const e of v.evidence.filter((e) => evidenceQuoteFound(e, paper, 0))) {
    const { key, line } = evidenceTarget(e, paper)!;
    const section = paper.sections.find((s) => key === `s:${s.id}`);
    const quote = section && quotedSentences(e, paper);
    if (quote) said.add(`The section “${section.heading}” says: “${quote}”`);
    const file = paper.code?.find((f) => key === `c:${f.path}`);
    if (!file || !line) continue;
    const text = file.content.split("\n")[line - 1]!.trim();
    // A notebook is read as a script of its cells: the authors' file has neither its line numbers nor
    // the "#" put before its text cells and between cells.
    const notebook = /\.ipynb$/i.test(file.path);
    if (notebook && text.startsWith("#")) continue;
    code.add(`In ${file.path}${file.from ? ` (${file.from})` : ""}, ${notebook ? "a cell has the line" : `line ${line} reads`}: ${text.length > 300 ? `${text.slice(0, 300)}…` : text}`);
  }
  if (!said.size || !code.size) return null;
  return [`I have a question about the analysis code of ${named(paper)}.`, ...said, ...code, "Do the paper and the code describe the same step here? If so, which of the two was used for the reported results?"].join("\n");
}

const spaced = (s: string) => s.replace(/\s+/g, " ").trim();

/** Whether the sentence an evidence string quotes prints a Wilks' Λ that backs the p of the F `checks` names. */
function lambdaBacksP(checks: string, evidence: string | undefined, paper: PaperDocument): boolean {
  const sentence = (evidence && quotedSentences(evidence, paper)) || "";
  const f = findReportedTests(sentence).find((t) => t.text === spaced(checks));
  return !!f && !!besideF(sentence, f, f.index)?.startsWith(LAMBDA_FITS_P);
}

/**
 * Whether the paper prints the numbers a verdict checks, and this page's own check of them gives what
 * the rationale says: a model can write a rationale in the tool's words with other numbers.
 */
function checkedHere(v: Verdict, m: ReturnType<typeof mismatch>, paper: PaperDocument): boolean {
  const printed = spaced(v.checks ?? "");
  if (!printed || !paper.sections.some((s) => wholeAt(spaced(s.text), printed, 0) >= 0)) return false;
  const [test] = findReportedTests(printed);
  const [ratio] = findRatios(printed);
  const own = test ? checkReportedP(test).explanation : ratio ? checkRatioCi(ratio).explanation : "";
  return m ? own.includes(` gives p = ${m.recomputed} `) && own.includes(` reported ${m.printed}`) : RATIO_OUTSIDE.test(own);
}

/** A neutral question a reader can send to the authors about a p mismatch or a code line that contradicts the paper; null for any other verdict. */
export function authorQuestion(v: Verdict, paper: PaperDocument | null): string | null {
  if (!paper) return null;
  const m = mismatch(v);
  if (!m && !isOutside(v)) return codeQuestion(v, paper);
  if (!checkedHere(v, m, paper)) return null;
  const where = v.evidence.find((e) => v.checks && (e.includes(`: “${v.checks}”`) || e.endsWith(` … ${v.checks}”`)) && evidenceQuoteFound(e, paper));
  const inRow = !!where && !where.includes(`: “${v.checks}”`);
  const section = where?.slice(0, where.indexOf(inRow ? ": “" : `: “${v.checks}”`));
  const from = fromInterval(v) ? "the printed ratio and its confidence interval" : /^z/i.test(v.rationale) ? "the printed statistic" : "the printed statistic and degrees of freedom";
  return [
    `I have a question about one result in ${named(paper)}.`,
    `${inRow ? `${section} (row “${where!.slice(section!.length + 3, where!.lastIndexOf(" … "))}”)` : section ? `The section “${section}”` : "The paper"} reports ${v.checks}. ${m ? `Recomputing p from ${from} gives p = ${m.recomputed}.` : "The ratio lies outside its own confidence interval."}`,
    ...(F_IS_ODD.test(v.rationale) && lambdaBacksP(v.checks!, where, paper) ? ["The Wilks’ Λ printed in the same sentence may fit the printed p better, depending on the design, so the F value may be the misprint."] : []),
    !m
      ? LOG_SCALE.test(v.rationale)
        ? "Is the interval that of the log ratio rather than of the ratio?"
        : "Which of these numbers is the misprint?"
      : fromInterval(v)
        ? "Is one of the printed numbers a misprint, or does p come from another test than the interval, or from a correction?"
        : "Is one of the printed numbers a misprint, or was p computed in another way, such as a one-tailed test, a correction, or a test of the change between two models?",
  ].join(" ");
}
