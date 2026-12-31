import type { PaperDocument, PublishedReport } from "@apv/core/verifier";
import { evidenceQuoteFound } from "./evidence.ts";
import { authorQuestion, named, plainMeaning } from "./plain.ts";
import { foldsToOneLine, groupVerdicts, problemsFirst, statusCounts, statusLabel } from "./report-groups.ts";
import { countLabel } from "./trace.ts";

/** How and when a report was made, for a reader who has only its text. */
export interface ReportOrigin {
  site: string;
  mode: "live" | "recorded" | "rules" | "demo";
  /** The model of a live run, or of the recorded one. */
  model?: string;
  endedAt?: number;
}

/**
 * A model's words on one line, without a Markdown link, image or tag. They always follow a label or a
 * heading's "#", never begin a line: "## C1: supported" there would pass for a verdict of the report.
 */
const line = (s: string) => s.replace(/\s+/g, " ").trim().replace(/\]\(/g, "] (").replace(/<(?=[a-z/!])/gi, "< ");

/** Text as a Markdown code span, whatever backticks it holds, so that code and quotes are pasted as written. */
function code(s: string): string {
  const text = s.trim().replace(/\s*[\r\n\v\f\u0085\u2028\u2029]\s*/g, " ");
  const fence = "`".repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

const day = (ms: number) => {
  const d = new Date(ms);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
};

const MADE_BY = {
  live: (o: ReportOrigin) => `by its agents on the model ${code(o.model ?? "not recorded")}`,
  recorded: (o: ReportOrigin) => `from the recorded replies of the model ${code(o.model ?? "not recorded")}, checked again against the paper and its code`,
  rules: () => "by its agents with fixed rules, without a language model",
  demo: () => "as a scripted demo on a made-up paper: the findings were written in advance",
};

/** The whole report as Markdown that also reads as plain text: rows in the order of the page, then the questions for the authors. */
export function reportText(report: PublishedReport, paper: PaperDocument | null, origin: ReportOrigin): string {
  const { groups } = problemsFirst(groupVerdicts(report.verdicts));
  const verdicts = groups.flat();
  const questions = verdicts.map((v) => authorQuestion(v, paper)).filter((q) => q !== null);
  const on = origin.endedAt === undefined ? "" : ` on ${day(origin.endedAt)}`;
  return [
    `# ${line(report.title) || "Verification report"}`,
    ...(paper ? [`Paper: ${line(named(paper))}`] : []),
    `Made on ${origin.site}${on} ${MADE_BY[origin.mode](origin)}.`,
    // The comparison's own line also says when a reading is missing; it is all there is when nothing was found.
    `Results: ${report.verdicts.every((v) => v.about === "code") ? line(report.summary) : `${statusCounts(report.verdicts).map(({ label, n }) => countLabel(n, label)).join("; ")}.`}`,
    "The agents can be wrong. Check a finding against the paper and its files before you rely on it.",
    ...groups.flatMap((g) => (foldsToOneLine(g) ? [`## ${line(g[0]!.claim_id)} and ${g.length - 1} more: ${statusLabel(g[0]!)}`, `Claim: ${line(g[0]!.claim)}`, g.map((v) => `- ${line(v.claim_id)} checks ${code(v.checks!)}${/cannot be exactly 0/.test(v.rationale) ? `: ${line(v.rationale)}` : ""}`).join("\n")] : g.flatMap((v) => {
      const plain = plainMeaning(v);
      const evidence = v.evidence.map((e) => `- ${code(e)}${evidenceQuoteFound(e, paper) === false ? " (quote not found at that place)" : ""}`);
      return [`## ${line(v.claim_id)}: ${statusLabel(v)}`, `Claim: ${line(v.claim)}`, ...(v.checks ? [`Checks ${code(v.checks)}`] : []), ...(plain ? [`In short: ${plain}`] : []), `Finding: ${line(v.rationale)}`, ...(evidence.length ? [evidence.join("\n")] : [])];
    }))),
    ...(questions.length ? ["## Questions for the authors", questions.map((q, i) => `${i + 1}. ${q.replaceAll("\n", "\n   ")}`).join("\n")] : []),
  ].join("\n\n");
}
