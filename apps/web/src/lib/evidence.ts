import { splitSentences, type PaperDocument } from "@apv/core/verifier";

/** A place in the paper panel: a section (`s:<id>`), with the part of its text that is meant, or a code file (`c:<path>`), with a line. */
export interface PaperTarget {
  key: string;
  line?: number;
  /** From and to, in characters of the section's text. */
  span?: [number, number];
}

/**
 * Whether the paper on the left still holds a section or code file (a `PaperTarget` key) as a run
 * checked it. A script can be replaced on an open paper, and an earlier report's line numbers and
 * reading marks must not land in one the agents did not read.
 */
export function stillAsChecked(key: string, paper: PaperDocument | null, checked: PaperDocument | null | undefined): boolean {
  if (!paper || !checked || paper.id !== checked.id) return false;
  if (!key.startsWith("c:")) return true;
  const content = (doc: PaperDocument) => doc.code?.find((f) => `c:${f.path}` === key)?.content;
  return content(checked) !== undefined && content(checked) === content(paper);
}

/** Without its own number ("3.1 Participants"); "3D reconstruction" has none. */
const unnumbered = (s: string) => s.replace(/^\s*\d+(?:\.\d+)*(?:[.\s]+|$)/, "").trimStart();
const headingKey = (s: string) => unnumbered(s).trim().toLowerCase();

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
  const section = citedSection(evidence, paper);
  // "Methods: “… (analysis/main.py:16) …”" cites Methods; a file name leads only a code citation.
  if (code && (!section || code.at === 0)) return code.target;
  return section ? { key: `s:${section.section.id}` } : null;
}

/** A heading's own number, such as "3.1", or "" ("3D reconstruction" has none). */
const headingNumber = (s: string) => (/^\s*(\d+(?:\.\d+)*)(?=[.\s]|$)/.exec(s)?.[1] ?? "");

/**
 * The section whose heading the evidence starts with, then a colon, and where that colon ends.
 * The longest wins: a subsection read from PubMed Central is headed "Results: Higher pre-cue …",
 * and its parent "Results" must not take its quotes. Either side may leave the heading's number
 * out, but two different numbers never match ("3.1 Participants" is not "2.1 Participants").
 * Of sections with the same heading (Methods of two studies), the one that holds the quote is meant.
 */
function citedSection(evidence: string, paper: PaperDocument): { section: PaperDocument["sections"][number]; end: number } | null {
  const lower = evidence.slice(0, 200).toLowerCase();
  const bare = unnumbered(lower);
  const skipped = lower.length - bare.length;
  const number = headingNumber(lower);
  let end = 0;
  let same: PaperDocument["sections"] = [];
  for (const s of paper.sections) {
    const key = headingKey(s.heading);
    const own = headingNumber(s.heading);
    if (!key || !bare.startsWith(`${key}:`) || (number && own && number !== own)) continue;
    const at = skipped + key.length + 1;
    if (at > end) [end, same] = [at, []];
    if (at === end) same.push(s);
  }
  if (!same.length) return null;
  const quoted = same.length > 1 ? same.find((s) => quoteIn(evidence.slice(end), s.text)) : undefined;
  return { section: quoted ?? same[0]!, end };
}

/**
 * The attached file named first in `head` by its path or file name, followed by a line in range
 * ("models.R line 4", "analysis/main.py:16"). Names are matched as written, so a visitor's file
 * name with spaces, brackets or other scripts ("Study 2 (final).R", "분석.R") still links. The
 * earliest, then longest, citation decides: a shorter name inside it ("분석.R" in "추가분석.R")
 * never stands in when the cited line is out of range. A file name that two files have in different
 * folders names neither, and one cited in a folder no attached file is in ("old/fit.R") names none.
 */
function codeTarget(evidence: string, head: string, paper: PaperDocument): { target: PaperTarget; at: number } | null {
  let best: { at: number; length: number; path: string; content: string; line: number; whole: boolean; twin: boolean } | null = null;
  for (const file of paper.code ?? []) {
    for (const name of new Set([file.path, file.path.slice(file.path.lastIndexOf("/") + 1)])) {
      const whole = name === file.path;
      for (let at = head.indexOf(name); at >= 0; at = head.indexOf(name, at + 1)) {
        const inFolder = head.charAt(at - 1) === "/" && !/(?:^|\s)\.\/$/.test(head.slice(0, at));
        if (at > 0 && /[\p{L}\p{N}\p{M}_.-]/u.test(head.charAt(at - 1))) continue;
        const ref = /^(?:\s+lines?\s+|:)(\d+)/i.exec(head.slice(at + name.length));
        if (!ref || /\d/.test(evidence.charAt(at + name.length + ref[0].length))) continue;
        const tie = best && at === best.at && name.length === best.length;
        if (!best || at < best.at || (at === best.at && name.length > best.length) || (tie && whole)) best = { at, length: name.length, path: file.path, content: file.content, line: Number(ref[1]), whole, twin: inFolder };
        else if (tie && !best.whole) best.twin = true;
        break;
      }
    }
  }
  if (!best || best.twin || best.line < 1 || best.line > best.content.split("\n").length) return null;
  return { target: { key: `c:${best.path}`, line: best.line }, at: best.at };
}

/**
 * Case, Unicode forms, quote and dash styles and runs of white space aside. A power keeps its caret
 * ("10⁶" and the PubMed Central reader's "10^(6)" are "10^6", never "106"), a
 * superscript after a word or punctuation is a reference mark and is dropped ("consent¹"; "χ²" and
 * "cm²" stay), and an em dash is set off with spaces so that it is not read as a minus sign.
 */
const plain = (s: string) =>
  s
    .replace(/(?<=\p{L}{3}|[.,;)])[⁰¹²³⁴-⁹]+/gu, "")
    .replace(/[—―]/g, " - ")
    .replace(/(?<=\d)[⁺⁻]?[⁰¹²³⁴-⁹]/g, "^$&")
    .replace(/\^\(([^()]{1,8})\)/g, "^$1")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’‚‛′`]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

/** Quote marks, spaces and the punctuation a citation adds around a quote; trimmed in one pass each way. */
const OPEN = new Set(['"', "'", " "]);
const CLOSE = new Set(['"', "'", " ", ".", ",", ";", ":"]);
function trimQuote(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && OPEN.has(s[a]!)) a++;
  while (b > a && CLOSE.has(s[b - 1]!)) b--;
  return s.slice(a, b);
}

/** Letters of scripts that put spaces between words, digits and "_"; Chinese, Japanese or Korean text has no such edge. */
const WORD = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}_]/u;
/** A hyphenated negation or a minus sign just before a match: the quote left out what reverses it. */
const NEGATED = /(?:^|[^\p{L}])(?:non|not|un|anti)-$/iu;
const MINUS = /(?:^|[^\p{L}\p{N})])-$/u;
/**
 * Where `piece` stands in `text` at or after `from` as whole words and whole numbers: "significant"
 * is not in "nonsignificant" or "non-significant", nor "p = 0.01" in "p = 0.019" or "2.4" in "-2.4".
 */
export function wholeAt(text: string, piece: string, from: number): number {
  for (let at = text.indexOf(piece, from); at >= 0; at = text.indexOf(piece, at + 1)) {
    const before = text.charAt(at - 1);
    const after = text.charAt(at + piece.length);
    const lead = text.slice(Math.max(0, at - 6), at);
    if (NEGATED.test(lead) || (/[\d.]/.test(piece.charAt(0)) && MINUS.test(lead))) continue;
    if (WORD.test(piece.charAt(0)) && WORD.test(before)) continue;
    if (/\d/.test(piece.charAt(0)) && /[.,]/.test(before) && /\d/.test(text.charAt(at - 2))) continue;
    if (WORD.test(piece.charAt(piece.length - 1)) && WORD.test(after)) continue;
    if (/\d/.test(piece.charAt(piece.length - 1)) && /[.,]/.test(after) && /\d/.test(text.charAt(at + piece.length + 1))) continue;
    return at;
  }
  return -1;
}

/**
 * Whether the quote in a linked evidence string is really at the place it cites: in the cited
 * section's text, or within `near` lines of the cited code line. `null` when the string links nowhere
 * or quotes too little to tell. Elided parts ("…", "...") may stand between pieces, which must
 * still come in order; every piece counts, so an inserted "not" is caught. A model's paraphrase
 * counts as not found: the reader is told to look.
 */
export function evidenceQuoteFound(evidence: string, paper: PaperDocument | null, near = 2): boolean | null {
  const target = evidenceTarget(evidence, paper);
  if (!target || !paper) return null;
  const rest = quotePart(evidence, paper, target);
  if (rest === null) return null;
  let haystack: string;
  if (target.key.startsWith("c:")) {
    const file = paper.code?.find((f) => `c:${f.path}` === target.key);
    if (!file || !target.line) return null;
    const lines = file.content.split("\n");
    haystack = lines.slice(Math.max(0, target.line - 1 - near), target.line + near).join("\n");
  } else haystack = citedSection(evidence, paper)!.section.text;
  return quoteIn(rest, haystack);
}

/** What an evidence string quotes, marks and all: what follows the place it cites. */
function quotePart(evidence: string, paper: PaperDocument, { key, line }: PaperTarget): string | null {
  if (!key.startsWith("c:")) {
    const cited = citedSection(evidence, paper);
    return cited && evidence.slice(cited.end);
  }
  const at = new RegExp(`(?:\\s+lines?\\s+|:)${line}(?!\\d)\\s*:?`, "i").exec(evidence.slice(0, 200));
  return at ? evidence.slice(at.index + at[0].length) : "";
}

/** What stands in one pair of curly marks, which may hold others: “a “b” c”, not “a”, “b”. */
function unquoted(s: string): string | null {
  let open = 0;
  const closes = [...s].findIndex((c) => (open += c === "“" ? 1 : c === "”" ? -1 : 0) === 0);
  return s.startsWith("“") && closes === [...s].length - 1 ? s.slice(1, -1) : null;
}

/**
 * How `text` has the quote of an evidence string, letter for letter: all of it ("whole"), so that showing
 * `text` in the string's place loses nothing, or a part. A part may be another thing than what stands there:
 * `t.test(x, g)` in `pairwise.t.test(x, g)`. The check above looks past more: a quote with "5 MHz" is found
 * where the paper has "5 mHz". Paper text may differ in white space, in elided parts, in the marks around it and
 * in the full stop inside them; code only in the marks around it and in a "…". Null where it does not have
 * it, where a part of a sentence is under four words or stands in the section twice, and where words of the verdict's own
 * ("only in the appendix, fit.R line 3: …") or a section number the paper does not have would be lost.
 */
export function quotesExactly(evidence: string, paper: PaperDocument, text: string): "whole" | "part" | null {
  const target = evidenceTarget(evidence, paper);
  const quote = target && quotePart(evidence, paper, target);
  if (!quote) return null;
  const place = evidence.slice(0, evidence.length - quote.length);
  const path = target.key.startsWith("c:") ? target.key.slice(2) : null;
  if (path !== null) {
    if (![path, path.slice(path.lastIndexOf("/") + 1)].some((name) => place.startsWith(name) && /^(?:\s+lines?\s+|:)\d+\s*:?$/i.test(place.slice(name.length)))) return null;
  } else if (headingNumber(place) && headingNumber(place) !== headingNumber(citedSection(evidence, paper)!.section.heading)) return null;
  const spaced = (s: string) => (path === null ? s.replace(/\s+/g, " ") : s).trim();
  const source = spaced(text);
  // Only marks that open and close the quote are around it, and straight ones beside code are the code's: `"placebo": 0`.
  const written = spaced(quote);
  const inside = unquoted(path === null ? written.replace(/[.,;:]+$/, "") : written) ?? (path === null ? /^"([^"]*)"[.,;:]*$/ : /^`([^`]*)`$/).exec(written)?.[1] ?? written;
  for (const said of [written, inside, ...(path === null ? [inside.replace(/[.,;:]$/, "")] : [])]) {
    const pieces = said.split(path === null ? /…|\.\.\./ : "…").map((p) => p.trim()).filter(Boolean);
    const start = pieces.length ? wholeAt(source, pieces[0]!, 0) : -1;
    let from = Math.max(start, 0);
    if (start < 0 || !pieces.every((p) => (from = wholeAt(source, p, from) + p.length) >= p.length)) continue;
    const toEnd = from >= (path === null ? source.replace(/[.,;:]$/, "") : source).length || (path === null ? /(?:…|\.\.\.)$/ : /…$/).test(said);
    if (start === 0 && toEnd) return "whole";
    if (path !== null) return "part";
    const all = spaced(citedSection(evidence, paper)!.section.text);
    return pieces.join(" ").split(" ").length < 4 || wholeAt(all, pieces[0]!, wholeAt(all, pieces[0]!, 0) + 1) >= 0 ? null : "part";
  }
  return null;
}

/**
 * The paper's own words for the quote in an evidence string that cites a section: the fewest whole
 * sentences that hold it, as written if they do. The check above looks past letter case and signs
 * next to a number, so the string itself may read "5 MHz" where the paper has "5 mHz". Null when they
 * are not there, or are most of a page.
 */
export function quotedSentences(evidence: string, paper: PaperDocument): string | null {
  return quotedRange(evidence, paper)?.words ?? null;
}

/** Where those sentences stand in the section's text, line breaks and all; null when `quotedSentences` is. */
export function quotedSpan(evidence: string, paper: PaperDocument): [number, number] | null {
  const found = quotedRange(evidence, paper);
  if (!found) return null;
  // `at` counts in the text with every run of white space as one space and none at its ends.
  const { text, at, words } = found;
  let start = -1;
  let seen = 0;
  for (const part of text.matchAll(/\S+/g)) {
    if (start < 0 && at < seen + part[0].length) start = part.index + at - seen;
    if (start >= 0 && at + words.length <= seen + part[0].length) return [start, part.index + at + words.length - seen];
    seen += part[0].length + 1;
  }
  return null;
}

/** The paragraphs of a section's text, as the panel shows them, each with where it starts. */
export function paragraphsOf(text: string): Array<{ at: number; text: string }> {
  const out: Array<{ at: number; text: string }> = [];
  let at = 0;
  for (const gap of text.matchAll(/\n{2,}/g)) {
    out.push({ at, text: text.slice(at, gap.index) });
    at = gap.index + gap[0].length;
  }
  return [...out, { at, text: text.slice(at) }];
}

/** The fewest whole sentences of the cited section that hold the quote, and where they start in its text with white space collapsed. */
function quotedRange(evidence: string, paper: PaperDocument): { text: string; at: number; words: string } | null {
  const cited = citedSection(evidence, paper);
  if (!cited) return null;
  // Over line breaks: a text read from a PDF has them inside sentences. A table's rows are its sentences.
  const all = cited.section.kind === "table" ? cited.section.text.split(/\n{2,}/).map((row) => row.replace(/\s+/g, " ").trim()) : splitSentences(cited.section.text);
  const words = (from: number, to: number) => all.slice(from, to).join(" ");
  const quote = evidence.slice(cited.end);
  // The fullest reading the paper has: a full stop counts ("5 MHz." is not "5 MHz below"), and so does a
  // quotation mark of the paper's own. Then without the mark that closes the quotation, then without punctuation.
  const bare = quote.replace(/\s+/g, " ").replace(/^ ?["“]? ?/, "");
  const written = [bare.replace(/["”]? ?$/, ""), bare.replace(/ ?["”][ .,;:]*$/, ""), bare.replace(/["”]?[ .,;:]*$/, "")].find((w) => w && wholeAt(words(0, all.length), w, 0) >= 0);
  const holds = (from: number, to: number) => quoteIn(quote, words(from, to)) === true && (!written || wholeAt(words(from, to), written, 0) >= 0);
  let [start, end] = [0, all.length];
  if (!holds(start, end)) return null;
  for (let low = 1; low < end; ) {
    const mid = (low + end) >> 1;
    if (holds(0, mid)) end = mid;
    else low = mid + 1;
  }
  for (let high = end - 1; start < high; ) {
    const mid = (start + high + 1) >> 1;
    if (holds(mid, end)) start = mid;
    else high = mid - 1;
  }
  const found = words(start, end);
  return found.length <= 1000 ? { text: cited.section.text, at: start && words(0, start).length + 1, words: found } : null;
}

function quoteIn(quote: string, source: string): boolean | null {
  const pieces = trimQuote(plain(quote))
    .split(/…|\.\.\./)
    .map(trimQuote)
    .filter((p) => p.length > 0);
  if (pieces.join("").length < 8) return null;
  const text = plain(source);
  let from = 0;
  for (const p of pieces) {
    const at = wholeAt(text, p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}
