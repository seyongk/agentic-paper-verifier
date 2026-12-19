import type { PaperDocument } from "@apv/core/verifier";

/** A place in the paper panel: a section (`s:<id>`) or a code file (`c:<path>`), with a line. */
export interface PaperTarget {
  key: string;
  line?: number;
}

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
  const code = codeTarget(evidence, head, paper);
  if (code) return code;
  const colon = head.indexOf(":");
  if (colon > 0 && colon <= 40) {
    const label = headingKey(head.slice(0, colon));
    const section = paper.sections.find((s) => headingKey(s.heading) === label);
    if (section) return { key: `s:${section.id}` };
  }
  return null;
}

/**
 * The attached file named first in `head` by its path or file name, followed by a line in range
 * ("models.R line 4", "analysis/main.py:16"). Names are matched as written, so a visitor's file
 * name with spaces, brackets or other scripts ("Study 2 (final).R", "분석.R") still links. The
 * earliest, then longest, citation decides: a shorter name inside it ("분석.R" in "추가분석.R")
 * never stands in when the cited line is out of range.
 */
function codeTarget(evidence: string, head: string, paper: PaperDocument): PaperTarget | null {
  let best: { at: number; length: number; path: string; content: string; line: number } | null = null;
  for (const file of paper.code ?? []) {
    for (const name of new Set([file.path, file.path.slice(file.path.lastIndexOf("/") + 1)])) {
      for (let at = head.indexOf(name); at >= 0; at = head.indexOf(name, at + 1)) {
        if (at > 0 && /[\p{L}\p{N}\p{M}_./-]/u.test(head.charAt(at - 1))) continue;
        const ref = /^(?:\s+lines?\s+|:)(\d+)/i.exec(head.slice(at + name.length));
        if (!ref || /\d/.test(evidence.charAt(at + name.length + ref[0].length))) continue;
        if (!best || at < best.at || (at === best.at && name.length > best.length)) best = { at, length: name.length, path: file.path, content: file.content, line: Number(ref[1]) };
        break;
      }
    }
  }
  if (!best || best.line < 1 || best.line > best.content.split("\n").length) return null;
  return { key: `c:${best.path}`, line: best.line };
}
