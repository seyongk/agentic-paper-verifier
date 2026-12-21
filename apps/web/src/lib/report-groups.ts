import type { PublishedReport } from "@apv/core/verifier";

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
