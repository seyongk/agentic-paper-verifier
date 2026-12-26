import type { JsonValue, ModelRequest, ScriptedTurn } from "@apv/core";
import { findReportedTests, sentenceAround, type PaperDocument, type ReportedTest } from "@apv/core/verifier";
import { DEMO_PAPER } from "./paper.ts";
import { ADD_MODEL, besideF, fitsOneTailed, LAMBDA_FITS_P } from "./rules.ts";
import { field, id, lastToolText, offers, result, stepOf, turnMessages } from "./turns.ts";

// A second opinion on one printed test result from Replication Desk, a site of another team,
// without a model: the script picks the sentence to send and words the answers. The checks are
// that site's own tool, run on its page, and this page's.

const DESK = "replication_desk";
const DECLINED = `Error from https://replication-desk.pages.dev/${DESK}: The user declined: `;
// The site may be allowed for the whole visit, so only a clause that opens as a request contacts it, not any mention.
const ASKED = /(?:^|[.!?,:]\s*)(?:(?:and|then|now|please|(?:can|could|would) you|I(?: want| need|['’]d like| would like)(?: to)?)\s+)*(?:(?:ask|get|give me|request|consult)\b[^.!;]*(?:second opinion|replication desk)|a second opinion\b)/i;
const REFUSED = /\b(?:no|not|never|without|skip|avoid|only|locally|instead)\b|n['’]t\b/i;
const PASSAGE_TOOL = "website_check_passage";
const RECHECK = "For a second opinion, recompute ";
/** How the reply of its agent opens when the check gave a verdict. */
const CHECKED = "check_passage: ";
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

/** Where the paper prints the result, in its body before its abstract. */
function placeOf(asked: ReportedTest, paper: PaperDocument): { text: string; hit: ReportedTest } | null {
  for (const s of [...paper.sections].sort((a, b) => Number(a.id === "abstract") - Number(b.id === "abstract"))) {
    const hit = findReportedTests(s.text).find(same(asked));
    if (hit) return { text: s.text, hit };
  }
  return null;
}

function lead(req: ModelRequest, input: string, paper: PaperDocument): ScriptedTurn {
  const { after } = turnMessages(req);
  if (!offers(req, (n) => n === DESK)) return { text: "Replication Desk is not part of this network, so I cannot ask it." };
  const named = findReportedTests(input);
  const asked = named[0];
  if (asked && !named.every(same(asked))) return { text: "Name one printed test result at a time, so that I send the right sentence." };
  const place = asked && placeOf(asked, paper);
  if (asked && !place) return { text: `The paper does not print “${asked.text}” in its text. Name a test result as the paper prints it.` };
  if (!asked) return { text: "Name the printed test result to check, such as “t(58) = 2.10, p = .02”. After you agree, I send Replication Desk only the sentence that prints it." };
  if (stepOf(after) === 0) {
    const passage = sentenceAround(place!.text, place!.hit.index, place!.hit.text.length);
    return {
      toolCalls: [
        { id: id("own"), name: "evidence_verifier", arguments: { claims: `${RECHECK}${asked.text}` } },
        { id: id("desk"), name: DESK, arguments: { inquiry: `${ASK}${passage}` } },
      ],
    };
  }
  const reason = (text: string) => text.replace(/^Error from .*?: /, "");
  const desk = lastToolText(after, "desk");
  const own = reason(lastToolText(after, "own"));
  const theirs = desk.startsWith(CHECKED)
    ? `**Replication Desk, another team's site:** ${desk}\n\nIts answer is advice from another site, not evidence about this paper.${own.includes(LAMBDA_FITS_P) ? " It covers only the numbers it quotes, so read it together with what this page says about Λ." : ""}`
    : !desk.startsWith("Error")
      ? `**Replication Desk, another team's site:** ${desk}\n\nReplication Desk gave no verdict. Ask again to try it once more.`
      : desk.startsWith(DECLINED)
        ? "You declined, so I did not ask Replication Desk, and nothing was sent to its site."
        : `I could not ask Replication Desk: ${reason(desk) || "the call failed."}`;
  const both = asked ? agreedP(asked, own, desk) : null;
  // The arithmetic is shared; what else the sentence prints is this page's own reading.
  const beside = own.includes(LAMBDA_FITS_P) ? " This page also checked the Wilks’ Λ in the same sentence: it fits the printed p, so the F, not the p, may be the misprint." : "";
  return { text: `${asked && both ? `**Both sites get p = ${both} from this test result; the paper prints p ${asked.comparator} ${asked.reportedP}.**${beside}\n\n` : ""}**This page:** ${own}\n\n${theirs}` };
}

/**
 * The p this page found against the printed one, or null unless the other site says the same. Its answer is
 * free text, so this wants its line for this very result ("F (4, 436) = 2.304, p = 0.049: …") to say
 * "gives p = " with the same four decimals.
 */
export function agreedP(asked: ReportedTest, own: string, desk: string): string | null {
  const p = /gives p = 0(\.\d{4}) \([^)]*\), inconsistent with reported/.exec(own)?.[1];
  const line = desk.startsWith(CHECKED) ? desk.split("\n").find((l) => l.startsWith(`${asked.text}: `)) : undefined;
  return p && line && new RegExp(`\\bgives p = 0?\\${p}(?!\\d|\\s*[×x*^eE%])`).test(line) ? p : null;
}

/** The smallest p that a one-tailed test, a correction for several tests, or both could give, from the lowest two-tailed p. */
export const smallestExplained = (t: ReportedTest, lowest: number) => (t.test === "F" || t.test === "chi2" ? lowest : lowest / 2);

/** What the sentence or the p itself says about a result that does not fit, beyond the arithmetic, or null. */
function context(t: ReportedTest, paper: PaperDocument, range: JsonValue): string | null {
  const place = placeOf(t, paper);
  // The section as printed: with line breaks made spaces, "p = .049" before "95% CI" no longer reads as a p.
  const beside = place && besideF(place.text, t, place.hit.index);
  if (beside) return beside;
  if (!Array.isArray(range) || typeof range[0] !== "number" || typeof range[1] !== "number") return null;
  if (Number(t.reportedP) > 0 && fitsOneTailed(t, [range[0], range[1]])) return "It fits the one-tailed p after rounding, so it may be right if the test was one-tailed and the result lies on the predicted side.";
  if (Number(t.reportedP) > range[1]) return "A correction, such as one for several tests, makes p larger and could explain it.";
  return Number(t.reportedP) >= smallestExplained(t, range[0]) ? "It lies between the one-tailed and the two-tailed p, so a one-tailed test with a correction for several tests could explain it." : null;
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
  if (field(p?.data ?? null, "consistent") === false && !main) {
    const undecided = context(t, paper, field(p!.data, "pRange") ?? null);
    // What else could explain the p also leaves open whether significance changes.
    if (undecided) parts.splice(0, 1, parts[0]!.replace(/; this changes significance at α = [\d.]*\d/, ""), undecided);
  }
  if (t.comparator === "=" && Number(t.reportedP) === 0) parts.push("A p of exactly 0 is not possible: the paper should print its value, or p < .001 if it is smaller than that.");
  if (line) parts.push(`analysis/main.py line ${line} runs a one-tailed test (alternative="greater"); Methods says two-tailed.`);
  return { text: parts.join(" ") };
}

/** What a check without a verdict said for itself. An answer in a form this page does not know is left to the activity log, which shows it whole. */
function whyNoVerdict(r: ReturnType<typeof result>): string {
  if (!r) return "no answer.";
  const texts = r.ok ? [r.data, field(r.data, "error"), field(r.data, "reason")] : [r.raw.replace(/^Error.*?: /, "")];
  const said = texts.find((t): t is string => typeof t === "string" && t.trim() !== "")?.trim();
  if (!said) return "its answer has a form this page does not know. The activity log shows it whole.";
  return said.length > 300 ? `${said.slice(0, 300)}… (cut here; the activity log shows it whole)` : said;
}

/** The turns of Replication Desk's own agent, which runs in this browser: one call of its site's passage check, then what came back. */
export function deskAssistant(req: ModelRequest): ScriptedTurn | null {
  const { input, after } = turnMessages(req);
  const system = req.messages[0]?.role === "system" ? req.messages[0].content : "";
  if (!system.includes("Replication Desk")) return null;
  if (!input.startsWith(ASK)) return { text: `Without a model, this page has replies for one kind of request to Replication Desk only. ${ADD_MODEL.replace(/^a/, "A")} to run its agent live.` };
  if (!offers(req, (n) => n === PASSAGE_TOOL)) return { text: "My site's checking tool could not be reached from this page, so I checked nothing." };
  if (stepOf(after) === 0) return { toolCalls: [{ id: id("passage"), name: PASSAGE_TOOL, arguments: { text: input.slice(ASK.length) } }] };
  const r = result(after, "passage");
  const verdict = field(field(r?.data ?? null, "verdict") ?? null, "summary");
  if (!r?.ok || typeof verdict !== "string") return { text: `The check gave no result: ${whyNoVerdict(r)}` };
  const looks = field(r.data, "toLookAt");
  const lines = (Array.isArray(looks) ? looks : []).map((l: JsonValue) => [field(l, "quote"), field(l, "problem"), field(l, "explanation")].filter((x) => typeof x === "string").join(": "));
  return { text: [`${CHECKED}${verdict}`, ...lines].join("\n") };
}
