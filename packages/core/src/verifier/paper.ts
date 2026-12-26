import { endOfDoiAcross, findPaperDoi } from "./extract.ts";
import { repositoriesIn, type PaperRepository } from "./repositories.ts";

/** A paper the verifier works on: sections of text plus optional analysis code. */
export interface PaperSection {
  id: string;
  heading: string;
  text: string;
  /** Set on a table read as lines of text (`tableLines`): not the paper's prose. */
  kind?: "table";
}

export interface PaperCodeFile {
  path: string;
  language?: string;
  content: string;
  /** The repository and commit it was fetched from; absent for a file from the visitor's disk. */
  from?: string;
}

export interface PaperDocument {
  id: string;
  title: string;
  authors?: string[];
  venue?: string;
  year?: number;
  doi?: string;
  sections: PaperSection[];
  code?: PaperCodeFile[];
  /** Code and data repositories the paper links to; for the visitor, never given to an agent. */
  repositories?: PaperRepository[];
  /** `fetched`: an open-access article read from PubMed Central (`parseJats`). */
  source: { kind: "demo" | "pasted" | "excerpt" | "fetched"; note?: string };
}

export interface PassageHit {
  sectionId: string;
  heading: string;
  /** The matching sentence with one sentence of context on each side. */
  passage: string;
  score: number;
}

const HEADING_RE = /^(?:\d+(?:\.\d+)*\.?\s+)?(abstract|introduction|background|methods?|materials and methods|participants|procedure|measures|results|analysis|statistical analysis|discussion|conclusions?|limitations|references|data availability|code availability|appendix[^\n]*)$/i;
const REFERENCES_RE = /^(?:\d+(?:\.\d+)*\.?\s+)?references$/i;
// A "Table 2 …" caption starts a section only after the references, where manuscripts put their tables. In the body it does not:
// plain text does not show where a table ends, so the paragraphs after it would be cited as the table's.
const TABLE_RE = /^table \d+/i;

function slug(text: string, used: Set<string>): string {
  const base = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
  let id = base;
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
  used.add(id);
  return id;
}

/**
 * Where a pasted paper prints its title, authors and DOI: the text before the first heading, or
 * the first 2,000 characters when the paste has no headings, running on to the end of a DOI that starts before the
 * cut, so it is read whole rather than as a shorter DOI. "" when the paste starts with a heading.
 */
export function paperHeader(sections: PaperSection[]): string {
  const first = sections[0];
  if (!first) return "";
  if (first.heading === FRONT_MATTER || (first.heading === "Text" && sections.length > 1)) return first.text;
  if (first.heading !== "Text") return "";
  const text = first.text;
  return text.slice(0, endOfDoiAcross(text, 2000));
}

/** The text before the first heading, when headings follow: the paper's title, authors and DOI. */
const FRONT_MATTER = "Front matter";

/**
 * Split pasted plain text into sections at common paper headings. A DOI is taken only from
 * the lines before the first heading (or the first 2000 characters when there is none), where
 * a paper prints its own; DOIs further on are usually references. A paste with no heading is one
 * section, "Text".
 */
export function parsePlainTextPaper(text: string, title?: string): PaperDocument {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const used = new Set<string>();
  const sections: PaperSection[] = [];
  let heading = "Text";
  let buf: string[] = [];
  const flush = () => {
    const body = buf.join("\n").trim();
    if (body) sections.push({ id: slug(heading, used), heading, text: body });
    buf = [];
  };
  let afterReferences = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length < 80 && (HEADING_RE.test(trimmed) || (afterReferences && TABLE_RE.test(trimmed)))) {
      flush();
      heading = trimmed;
      afterReferences ||= REFERENCES_RE.test(trimmed);
    } else {
      buf.push(line);
    }
  }
  flush();
  const lead = sections[0];
  if (lead && sections.length > 1 && lead.heading === "Text") sections[0] = { ...lead, id: "front-matter", heading: FRONT_MATTER };
  const firstLine = lines.find((l) => l.trim())?.trim() ?? "Untitled paper";
  const doi = findPaperDoi(paperHeader(sections));
  const repositories = repositoriesIn(sections.map((s) => ({ heading: s.heading, text: s.text, links: [], reference: REFERENCES_RE.test(s.heading) })));
  return {
    id: `pasted-${Date.now().toString(36)}`,
    title: title?.trim() || (firstLine.length <= 160 ? firstLine : `${firstLine.slice(0, 157)}…`),
    ...(doi ? { doi } : {}),
    sections: sections.length ? sections : [{ id: "text", heading: "Text", text: text.trim() }],
    ...(repositories.length ? { repositories } : {}),
    source: { kind: "pasted" },
  };
}

const STOP = new Set("a an and are as at be by for from has have in is it of on or that the this to was were with we our their than then".split(" "));

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9.=<>%]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function sentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Rank sentences by query-term overlap (IDF-weighted) and return them with context. */
export function searchPaper(doc: PaperDocument, query: string, maxResults = 5): PassageHit[] {
  const q = [...new Set(tokens(query))];
  if (q.length === 0) return [];
  const all = doc.sections.flatMap((s) => sentences(s.text).map((sentence, i, arr) => ({ s, sentence, i, arr })));
  const df = new Map<string, number>();
  for (const { sentence } of all) for (const t of new Set(tokens(sentence))) df.set(t, (df.get(t) ?? 0) + 1);
  const n = all.length || 1;
  const scored = all
    .map(({ s, sentence, i, arr }) => {
      const tk = new Set(tokens(sentence));
      let score = 0;
      for (const t of q) if (tk.has(t)) score += Math.log(1 + n / (df.get(t) ?? 1));
      return { s, i, arr, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults);
  return scored.map(({ s, i, arr, score }) => ({
    sectionId: s.id,
    heading: s.heading,
    passage: arr.slice(Math.max(0, i - 1), i + 2).join(" "),
    score: Math.round(score * 100) / 100,
  }));
}

export function outline(doc: PaperDocument): { title: string; doi?: string; sections: Array<{ id: string; heading: string; words: number; table?: true }>; codeFiles: string[] } {
  return {
    title: doc.title,
    ...(doc.doi ? { doi: doc.doi } : {}),
    sections: doc.sections.map((s) => ({ id: s.id, heading: s.heading, words: s.text.split(/\s+/).filter(Boolean).length, ...(s.kind === "table" ? { table: true as const } : {}) })),
    codeFiles: (doc.code ?? []).map((c) => c.path),
  };
}
