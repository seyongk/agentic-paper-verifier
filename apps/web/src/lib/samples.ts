import { checkReportedP, findReportedTests, type PaperDocument, type PCheckResult, type ReportedTest } from "@apv/core/verifier";
import { DEMO_PAPER } from "../demo/paper.ts";
import { fitsOneTailed } from "../demo/rules.ts";
import { smallestExplained } from "../demo/second-opinion.ts";

const NOT_BODY = /^(?:\d+(?:\.\d+)*\.?\s+)?(?:abstract|references|bibliography)$/i;

function check(t: ReportedTest): PCheckResult | null {
  try {
    return checkReportedP(t);
  } catch {
    return null; // Numbers the check cannot take, such as 0 degrees of freedom.
  }
}

/**
 * The questions suggested for the open paper. The network's own list is written for the sample paper: a question
 * there that quotes numbers is dropped for another paper, which does not print them. Such a paper is offered a
 * second opinion on a printed test result of its own whose p is smaller than its statistic gives, which no
 * one-tailed test and no correction for several tests explains; one that crosses .05 comes first.
 * Under the fixed rules (`rules`: no key) the two questions they can only answer with "add a key" are left out:
 * the partner's review of the design, and the code against the Methods when no code is attached.
 */
export function sampleQuestions(listed: string[], paper: PaperDocument | null, rules = false): string[] {
  if (!paper || paper.id === DEMO_PAPER.id) return listed;
  const odd = paper.sections
    .filter((s) => !NOT_BODY.test(s.heading.trim()))
    .flatMap((s) => findReportedTests(s.text))
    .map((t) => ({ t, r: check(t) }))
    .filter(({ t, r }) => r && !r.consistent && Number(t.reportedP) < smallestExplained(t, r.pRange[0]) && !fitsOneTailed(t, r.pRange));
  const pick = odd.find(({ r }) => r!.decisionError) ?? odd[0];
  const needsKey = (q: string) => rules && (/methods critic/i.test(q) || (/\bcode\b/i.test(q) && !paper.code?.length));
  return [...listed.filter((q) => !/\d/.test(q) && !needsKey(q)), ...(pick ? [`Ask Replication Desk for a second opinion on ${pick.t.text}.`] : [])];
}
