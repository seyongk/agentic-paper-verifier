import { checkReportedP, findReportedTests, type PaperDocument, type PCheckResult, type ReportedTest } from "@apv/core/verifier";
import type { ChatEntry } from "../session.ts";
import { DEMO_PAPER } from "../demo/paper.ts";
import { RECORDED_PAPER, RECORDED_RUN } from "../demo/recorded.ts";
import { fitsOneTailed } from "../demo/rules.ts";
import { smallestExplained } from "../demo/second-opinion.ts";

const NOT_BODY = /^(?:\d+(?:\.\d+)*\.?\s+)?(?:abstract|references|bibliography)$/i;

const CODE = /\bcode\b/i;

/** What the first question costs on the shared free model, whose requests are few. */
export const sharedCost = (question: string | undefined) => (question && CODE.test(question) ? "Usually 3 to 5 requests to the shared model, 1 to 2 minutes" : "About 18 requests to the shared model, several minutes");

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
 * On the shared free model (`shared`) the code question leads when the paper has code: it needs a model, and it
 * usually takes 3 to 5 of the day's few requests where a check of the whole paper takes about 18.
 * The paper of the recorded run leads with the question that run answered, in place of the network's own on the code.
 */
export function sampleQuestions(listed: string[], paper: PaperDocument | null, { rules = false, shared = false } = {}): string[] {
  if (!listed.length) return []; // The network is not read yet: a lone question would stand here as the main one, then change.
  if (paper?.id === RECORDED_PAPER.id && paper.code?.length) listed = [RECORDED_RUN.question, ...listed.filter((q) => !CODE.test(q))];
  if (shared && paper?.code?.length) listed = listed.toSorted((a, b) => Number(CODE.test(b)) - Number(CODE.test(a)));
  if (!paper || paper.id === DEMO_PAPER.id) return listed;
  const odd = paper.sections
    .filter((s) => !NOT_BODY.test(s.heading.trim()))
    .flatMap((s) => findReportedTests(s.text))
    .map((t) => ({ t, r: check(t) }))
    .filter(({ t, r }) => r && !r.consistent && Number(t.reportedP) < smallestExplained(t, r.pRange[0]) && !fitsOneTailed(t, r.pRange));
  const pick = odd.find(({ r }) => r!.decisionError) ?? odd[0];
  const needsKey = (q: string) => rules && (/methods critic/i.test(q) || (CODE.test(q) && !paper.code?.length));
  return [...listed.filter((q) => !/\d/.test(q) && !needsKey(q)), ...(pick ? [`Ask Replication Desk for a second opinion on ${pick.t.text}.`] : [])];
}

/**
 * What to offer after an answer: of the suggested questions, two not answered yet for the open paper. A run
 * that was stopped or failed answered nothing, so its question is offered again, first. Then comes the check of
 * the whole paper, then the questions to other sites, which add what its report does not hold.
 */
export function nextQuestions(samples: string[], chat: ChatEntry[], paperId: string | undefined): string[] {
  const own = chat.filter((c) => !c.caller);
  const answered = new Set(own.filter((c, i) => c.role === "user" && c.paperId === paperId && own[i + 1]?.role === "assistant").map((c) => c.text));
  const last = own.findLast((c) => c.role === "user")?.text;
  const whole = samples.find((q) => !CODE.test(q)); // On the shared model the code question stands before it.
  const rank = (q: string) => (q === last ? -1 : q === whole ? 0 : /^Ask (?:the methods critic|Replication Desk)\b/.test(q) ? 1 : 2);
  return samples
    .filter((q) => !answered.has(q))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 2);
}
