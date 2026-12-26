import type { PaperDocument, PublishedReport } from "@apv/core/verifier";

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

/** A neutral question a reader can send to the authors about a p mismatch; null for any other verdict. */
export function authorQuestion(v: Verdict, paper: PaperDocument | null): string | null {
  const m = mismatch(v);
  if ((!m && !isOutside(v)) || !paper) return null;
  const where = v.evidence.find((e) => v.checks && e.includes(`“${v.checks}”`));
  const section = where?.slice(0, where.indexOf(`: “${v.checks}”`));
  const from = fromInterval(v) ? "the printed ratio and its confidence interval" : /^z/i.test(v.rationale) ? "the printed statistic" : "the printed statistic and degrees of freedom";
  return [
    `I have a question about one result in “${paper.title}”${paper.doi ? ` (doi:${paper.doi})` : ""}.`,
    `${section ? `The section “${section}”` : "The paper"} reports ${v.checks}. ${m ? `Recomputing p from ${from} gives p = ${m.recomputed}.` : "The ratio lies outside its own confidence interval."}`,
    ...(F_IS_ODD.test(v.rationale) ? ["The Wilks’ Λ printed in the same sentence may fit the printed p better, depending on the design, so the F value may be the misprint."] : []),
    !m
      ? LOG_SCALE.test(v.rationale)
        ? "Is the interval that of the log ratio rather than of the ratio?"
        : "Which of these numbers is the misprint?"
      : fromInterval(v)
        ? "Is one of the printed numbers a misprint, or does p come from another test than the interval, or from a correction?"
        : "Is one of the printed numbers a misprint, or was p computed in another way, such as a one-tailed test, a correction, or a test of the change between two models?",
  ].join(" ");
}
