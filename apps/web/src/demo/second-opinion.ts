import type { JsonValue, ModelRequest, ScriptedTurn } from "@apv/core";
import { findReportedTests, sentenceAround, type PaperDocument, type ReportedTest } from "@apv/core/verifier";
import { DEMO_PAPER } from "./paper.ts";
import { field, id, lastToolText, offers, result, stepOf, turnMessages } from "./turns.ts";

// A second opinion on one printed test result from Replication Desk, a site of another team,
// without a model: the script picks the sentence to send and words the answers. The checks are
// that site's own tool, run on its page, and this page's.

const DESK = "replication_desk";
const DECLINED = `Error from https://replication-desk.pages.dev/${DESK}: The user declined: `;
// The site may be allowed for the whole visit, so only a clause that opens as a request contacts it, not any mention.
const ASKED = /(?:^|[.!?,:]\s*)(?:(?:and|then|now|please|(?:can|could|would) you|I(?: want| need|['’]d like| would like)(?: to)?)\s+)*(?:ask|get|give me|request|consult|a)\b[^.!;]*(?:second opinion|replication desk)/i;
const REFUSED = /\b(?:no|not|never|without|skip|avoid|only|locally|instead)\b|n['’]t\b/i;
const PASSAGE_TOOL = "website_check_passage";
const RECHECK = "For a second opinion, recompute ";
const ASK = "Check this passage from a paper's results: ";

/** The turn of the lead or the verifier when the question is about a second opinion, or null. */
export function secondOpinion(req: ModelRequest, agent: string | null, paper: PaperDocument): ScriptedTurn | null {
  if (!offers(req, (n) => n.startsWith("website_"))) return null;
  const { input } = turnMessages(req);
  if (agent === "lead" && ASKED.test(input) && !REFUSED.test(input)) return lead(req, input, paper);
  if (agent === "verifier" && input.startsWith(RECHECK)) return recheck(req, input, paper);
  return null;
}

const same = (a: ReportedTest) => (b: ReportedTest) => a.test === b.test && a.df1 === b.df1 && a.df2 === b.df2 && a.value === b.value && a.comparator === b.comparator && a.reportedP === b.reportedP;

/** The paper's sentence that prints the result, from its body before its abstract. */
function passageOf(asked: ReportedTest, paper: PaperDocument): string | null {
  for (const s of [...paper.sections].sort((a, b) => Number(a.id === "abstract") - Number(b.id === "abstract"))) {
    const hit = findReportedTests(s.text).find(same(asked));
    if (hit) return sentenceAround(s.text, hit.index, hit.text.length);
  }
  return null;
}

function lead(req: ModelRequest, input: string, paper: PaperDocument): ScriptedTurn {
  const { after } = turnMessages(req);
  if (!offers(req, (n) => n === DESK)) return { text: "Replication Desk is not part of this network, so I cannot ask it." };
  const named = findReportedTests(input);
  const asked = named[0];
  if (asked && !named.every(same(asked))) return { text: "Name one printed test result at a time, so that I send the right sentence." };
  const passage = asked && passageOf(asked, paper);
  if (asked && !passage) return { text: `The paper does not print “${asked.text}” in its text. Name a test result as the paper prints it.` };
  if (!asked) return { text: "Name the printed test result to check, such as “t(58) = 2.10, p = .02”. After you agree, I send Replication Desk only the sentence that prints it." };
  if (stepOf(after) === 0) {
    return {
      toolCalls: [
        { id: id("own"), name: "evidence_verifier", arguments: { claims: `${RECHECK}${asked.text}` } },
        { id: id("desk"), name: DESK, arguments: { inquiry: `${ASK}${passage}` } },
      ],
    };
  }
  const reason = (text: string) => text.replace(/^Error from .*?: /, "");
  const desk = lastToolText(after, "desk");
  const theirs = !desk.startsWith("Error")
    ? `**Replication Desk, another team's site:** ${desk}\n\nIts answer is advice from another site, not evidence about this paper.`
    : desk.startsWith(DECLINED)
      ? "You declined, so I did not ask Replication Desk, and nothing was sent to its site."
      : `I could not ask Replication Desk: ${reason(desk) || "the call failed."}`;
  return { text: `**This page:** ${reason(lastToolText(after, "own"))}\n\n${theirs}` };
}

/** This page's half: the result recomputed and, for the sample paper's main result, the line of code that ran the test. */
function recheck(req: ModelRequest, input: string, paper: PaperDocument): ScriptedTurn {
  const { after } = turnMessages(req);
  const t = findReportedTests(input)[0]!;
  // The lead asks only about results the paper prints, and the sample paper prints one t test.
  const main = paper.id === DEMO_PAPER.id && t.test === "t";
  if (stepOf(after) === 0) {
    const args = { test: t.test, value: t.value, ...(t.df1 !== undefined && { df1: t.df1 }), ...(t.df2 !== undefined && { df2: t.df2 }), reported_p: t.reportedP, comparator: t.comparator };
    return {
      toolCalls: [
        { id: id("p"), name: "check_p_value", arguments: args },
        ...(main ? [{ id: id("code"), name: "website_read_code_file", arguments: { path: "analysis/main.py" } }] : []),
      ],
    };
  }
  const p = result(after, "p");
  const code = result(after, "code");
  const line = String(field(code?.data ?? null, "content") ?? "").split("\n").find((l) => l.includes('alternative="greater"'))?.trim().split(/\s+/)[0];
  const parts = [p?.ok ? String(field(p.data, "explanation") ?? p.raw) : `The p value could not be recomputed: ${p?.raw.replace(/^Error.*?: /, "") ?? "no result."}`];
  if (line) parts.push(`analysis/main.py line ${line} runs a one-tailed test (alternative="greater"); Methods says two-tailed.`);
  return { text: parts.join(" ") };
}

/** The turns of Replication Desk's own agent, which runs in this browser: one call of its site's passage check, then what came back. */
export function deskAssistant(req: ModelRequest): ScriptedTurn | null {
  const { input, after } = turnMessages(req);
  const system = req.messages[0]?.role === "system" ? req.messages[0].content : "";
  if (!system.includes("Replication Desk")) return null;
  if (!input.startsWith(ASK)) return { text: "Without a key, this page has replies for one kind of request to Replication Desk only. Add an API key to run its agent live." };
  if (!offers(req, (n) => n === PASSAGE_TOOL)) return { text: "My site's tools could not be reached from this page, so I checked nothing." };
  if (stepOf(after) === 0) return { toolCalls: [{ id: id("passage"), name: PASSAGE_TOOL, arguments: { text: input.slice(ASK.length) } }] };
  const r = result(after, "passage");
  const verdict = field(field(r?.data ?? null, "verdict") ?? null, "summary");
  if (!r?.ok || typeof verdict !== "string") return { text: `The check gave no result: ${r?.raw.replace(/^Error.*?: /, "").slice(0, 300) || "no answer."}` };
  const looks = field(r.data, "toLookAt");
  const lines = (Array.isArray(looks) ? looks : []).map((l: JsonValue) => [field(l, "quote"), field(l, "problem"), field(l, "explanation")].filter((x) => typeof x === "string").join(": "));
  return { text: [`check_passage: ${verdict}`, ...lines].join("\n") };
}
