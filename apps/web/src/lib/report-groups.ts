import type { PublishedReport, ReportStatus } from "@apv/core/verifier";
import { keepsSignificance, plainMeaning } from "./plain.ts";

type Verdict = PublishedReport["verdicts"][number];

/** The report's verdicts with those on the same claim sentence together, in the order each sentence
 *  first appears. The rule-based check gives one verdict per check, so a sentence with two means
 *  (C5, C6) would otherwise be printed twice. Only verdicts that say what they check (`checks`) and
 *  have a sentence group: without that label a grouped row could only repeat its id, and an empty
 *  or generic claim from a model would merge unrelated verdicts. */
export function groupVerdicts(verdicts: readonly Verdict[]): Verdict[][] {
  const groups = new Map<string, Verdict[]>();
  for (const [i, v] of verdicts.entries()) {
    const key = v.checks && v.claim.trim() ? `\u0000${v.claim.trim()}` : String(i);
    const g = groups.get(key);
    if (g) g.push(v);
    else groups.set(key, [v]);
  }
  return [...groups.values()];
}

const RANK: Record<ReportStatus, number> = { contradicted: 0, inconclusive: 2, unverifiable: 3, supported: 4 };
/** How early a reader should see a verdict; a mismatch that leaves significance as printed comes after the others. */
const rank = (v: Verdict) => (v.status === "contradicted" && keepsSignificance(plainMeaning(v)) ? 1 : RANK[v.status]);

/** The groups, and the verdicts in each, with problems before what holds and otherwise in the order
 *  given; `first` is the verdict to show opened, null when every verdict is supported. */
export function problemsFirst(groups: readonly Verdict[][]): { groups: Verdict[][]; first: Verdict | null } {
  const sorted = groups.map((g) => [...g].sort((a, b) => rank(a) - rank(b))).sort((a, b) => rank(a[0]!) - rank(b[0]!));
  const first = sorted[0]?.[0];
  return { groups: sorted, first: first && first.status !== "supported" ? first : null };
}
