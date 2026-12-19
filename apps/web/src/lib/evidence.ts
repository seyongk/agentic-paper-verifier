import type { PaperDocument } from "@apv/core/verifier";

/** A place in the paper panel: a section (`s:<id>`) or a code file (`c:<path>`), with a line. */
export interface PaperTarget {
  key: string;
  line?: number;
}

const CODE_LINE_RE = /([\w./-]+\.[A-Za-z]{1,6})(?:\s+lines?\s+|:)(\d+)/i;
const headingKey = (s: string) => s.replace(/^[\d.\s]+/, "").trim().toLowerCase();

/**
 * Where a verdict's evidence string points in the paper, if anywhere: a code line such as
 * "analysis/main.py line 16: …" in an attached file, or a "Methods: …" quote of a section.
 */
export function evidenceTarget(evidence: string, paper: PaperDocument | null): PaperTarget | null {
  if (!paper) return null;
  // Evidence comes from the model: look only at its start, where a citation sits, so a long
  // string cannot make the pattern slow.
  const head = evidence.slice(0, 200);
  const code = CODE_LINE_RE.exec(head);
  if (code && !/\d/.test(evidence.charAt(code.index + code[0].length))) {
    const file = paper.code?.find((f) => f.path === code[1] || f.path.endsWith(`/${code[1]}`));
    const line = Number(code[2]);
    if (file && line >= 1 && line <= file.content.split("\n").length) return { key: `c:${file.path}`, line };
  }
  const colon = head.indexOf(":");
  if (colon > 0 && colon <= 40) {
    const label = headingKey(head.slice(0, colon));
    const section = paper.sections.find((s) => headingKey(s.heading) === label);
    if (section) return { key: `s:${section.id}` };
  }
  return null;
}
