import type { RuntimeEvent } from "@apv/core";

/** The answer of a code comparison, around the list of findings that the report under it shows too. */
export interface AnswerParts {
  /** What was found, in numbers, and what a missing or cut reading leaves out. */
  before: string;
  listed: string;
  /** What was read as the same, what was not compared, and what the text cannot promise. */
  after: string;
}

/**
 * The parts of an answer that is, word for word, what the page's code comparison returned; null for
 * any other text, a model's own words above all: those may say what the report does not.
 */
export function answerParts(answer: string, events: readonly RuntimeEvent[]): AnswerParts | null {
  const text = answer.trim();
  // The last comparison: its report replaced any earlier one.
  const last = events.findLast((e) => e.type === "tool.completed" && e.tool === "website_report_code_comparison" && e.outcome === "succeeded");
  const r = last?.type === "tool.completed" ? last.result : null;
  const data = typeof r === "object" && r !== null && !Array.isArray(r) && "data" in r ? r["data"] : r;
  if (typeof data !== "string" || data.trim() !== text) return null;
  // `renderAnswer` in core: the headline and the gaps, a part per kind under a bold title, one last paragraph.
  const blocks = text.split("\n\n");
  const first = blocks.findIndex((b) => b.startsWith("**"));
  const after = blocks.at(-1)!;
  if (first < 1 || !/^\d+ steps? (?:was|were) read as the same in both\./.test(after)) return null;
  return { before: blocks.slice(0, first).join("\n\n"), listed: blocks.slice(first, -1).join("\n\n"), after };
}
