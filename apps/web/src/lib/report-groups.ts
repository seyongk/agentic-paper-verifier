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

/** A mismatch that leaves significance as printed, or a small difference between paper and code: less urgent than the others, which red is kept for. */
const minor = (v: Verdict) => v.status === "contradicted" && (!!v.small || keepsSignificance(plainMeaning(v)));

/** A verdict that names the numbers it checks (`checks`) is about whether they agree with each other,
 *  not about the sentence's conclusion: "Gender did not differ, χ2(1) = 2.47, p = .125" can hold
 *  while its printed χ2 and p disagree. An item of the code comparison (`about`) says that paper and
 *  code differ, not which of them is right. Their status is shown in those words. */
export function statusLabel(v: Pick<Verdict, "status" | "checks" | "about" | "extra" | "small">): string {
  // The kinds the comparison's answer counts, so that the badges and the answer give the same numbers.
  if (v.small) return "small point";
  if (v.extra) return "not described in the paper";
  if (v.about === "code" && v.status === "contradicted") return "paper and code differ";
  if (v.about === "code" && v.status === "unverifiable") return "not found in the code";
  if (v.checks && v.status === "contradicted") return "numbers disagree";
  if (v.checks && v.status === "supported") return "numbers agree";
  return v.status;
}

export type StatusTone = "ok" | "bad" | "warn" | "muted";
const TONE: Record<ReportStatus, StatusTone> = { contradicted: "bad", inconclusive: "warn", unverifiable: "muted", supported: "ok" };
export const statusTone = (v: Verdict): StatusTone => (minor(v) ? "warn" : TONE[v.status]);

const RANK: Record<ReportStatus, number> = { contradicted: 0, inconclusive: 2, unverifiable: 3, supported: 4 };
/** How early a reader should see a verdict. */
const rank = (v: Verdict) => (v.small ? 1.5 : v.extra || minor(v) ? 1 : RANK[v.status]);

/** How many verdicts there are of each kind, in the order and the colors of the rows. */
export function statusCounts(verdicts: readonly Verdict[]): { label: string; tone: StatusTone; n: number }[] {
  const counts = new Map<string, { label: string; tone: StatusTone; n: number }>();
  for (const v of [...verdicts].sort((a, b) => rank(a) - rank(b))) {
    const label = `${statusLabel(v)}${minor(v) && !v.small ? ", significance unchanged" : ""}`;
    const c = counts.get(label) ?? { label, tone: statusTone(v), n: 0 };
    counts.set(label, { ...c, n: c.n + 1 });
  }
  return [...counts.values()];
}

/** How the rule-based check starts the reason for a number whose tool call failed. */
export const CHECK_FAILED = "The check could not run:";

/** The report's result in a line, counted here: a model's title need not say it. Null for a report without verdicts. */
export function headline(verdicts: readonly Verdict[]): string | null {
  const n = verdicts.length;
  if (!n) return null;
  const wrong = verdicts.filter((v) => v.status === "contradicted");
  const small = wrong.filter((v) => v.small).length;
  if (verdicts.every((v) => v.about === "code")) return wrong.length ? `Paper and code differ in ${wrong.length} of ${n} item${n === 1 ? "" : "s"}${small ? `, ${small === wrong.length ? (small === 1 ? "a small difference" : "all small") : `${small} of them small`}` : ""}` : `${n} item${n === 1 ? "" : "s"} to check, no clear difference between paper and code`;
  const open = verdicts.filter((v) => v.status === "inconclusive" || v.status === "unverifiable").length;
  // Not "checked items" when some were not checked, such as after the visitor declined a call to another site.
  const allRan = verdicts.every((v) => v.status !== "unverifiable" && !v.rationale.startsWith(CHECK_FAILED));
  const items = `${n} ${verdicts.some((v) => v.checks) ? (allRan ? "checked item" : "item") : "claim"}${n === 1 ? "" : "s"}`;
  if (!wrong.length) return `No contradiction in ${items}${open ? `, ${open} left open` : ""}`;
  return `${wrong.length} of ${items} ${wrong.every((v) => v.checks) ? `${wrong.length === 1 ? "has" : "have"} numbers that disagree` : "contradicted"}`;
}

/** Whether a group is one line to open: many numbers that all agree, such as those of a table. */
export const foldsToOneLine = (group: readonly Verdict[]) => group.length > 4 && group.every((v) => v.checks && v.status === "supported");

/** The groups, and the verdicts in each, with problems before what holds and otherwise in the order
 *  given; `first` is the verdict to show opened, null when every verdict is supported. */
export function problemsFirst(groups: readonly Verdict[][]): { groups: Verdict[][]; first: Verdict | null } {
  const sorted = groups.map((g) => [...g].sort((a, b) => rank(a) - rank(b))).sort((a, b) => rank(a[0]!) - rank(b[0]!));
  const first = sorted[0]?.[0];
  return { groups: sorted, first: first && first.status !== "supported" ? first : null };
}
