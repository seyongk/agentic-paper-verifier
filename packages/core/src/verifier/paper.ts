/** A paper the verifier works on: sections of text plus optional analysis code. */
export interface PaperSection {
  id: string;
  heading: string;
  text: string;
}

export interface PaperCodeFile {
  path: string;
  language?: string;
  content: string;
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
  source: { kind: "demo" | "pasted"; note?: string };
}

export interface PassageHit {
  sectionId: string;
  heading: string;
  /** The matching sentence with one sentence of context on each side. */
  passage: string;
  score: number;
}

const HEADING_RE = /^(?:\d+(?:\.\d+)*\.?\s+)?(abstract|introduction|background|methods?|materials and methods|participants|procedure|measures|results|analysis|statistical analysis|discussion|conclusions?|limitations|references|data availability|code availability|appendix[^\n]*|table \d+[^\n]*)$/i;

function slug(text: string, used: Set<string>): string {
  const base = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
  let id = base;
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
  used.add(id);
  return id;
}

/** Split pasted plain text into sections at common paper headings. */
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
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length < 80 && HEADING_RE.test(trimmed)) {
      flush();
      heading = trimmed;
    } else {
      buf.push(line);
    }
  }
  flush();
  const firstLine = lines.find((l) => l.trim())?.trim() ?? "Untitled paper";
  return {
    id: `pasted-${Date.now().toString(36)}`,
    title: title?.trim() || (firstLine.length <= 160 ? firstLine : `${firstLine.slice(0, 157)}…`),
    sections: sections.length ? sections : [{ id: "text", heading: "Text", text: text.trim() }],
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

export function outline(doc: PaperDocument): { title: string; doi?: string; sections: Array<{ id: string; heading: string; words: number }>; codeFiles: string[] } {
  return {
    title: doc.title,
    ...(doc.doi ? { doi: doc.doi } : {}),
    sections: doc.sections.map((s) => ({ id: s.id, heading: s.heading, words: s.text.split(/\s+/).filter(Boolean).length })),
    codeFiles: (doc.code ?? []).map((c) => c.path),
  };
}
