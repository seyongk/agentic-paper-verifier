// The small part of Markdown that models write in chat answers: paragraphs, bullet and numbered
// lists, headings, fenced code, **bold** and `code`, read as CommonMark reads them where they meet. Parsed into data and drawn as React elements,
// never as HTML, so a model's text cannot inject markup. Anything else shows as written.

export type Inline = { kind: "text" | "bold" | "code"; text: string };
export type Block =
  | { kind: "p"; lines: Inline[][] }
  | { kind: "ul"; items: Inline[][] }
  | { kind: "ol"; items: Inline[][]; numbers: number[] }
  | { kind: "h"; text: Inline[] }
  | { kind: "pre"; text: string };

// Bold is ** that opens after no letter or digit and touches no space inside, so 2**10 and
// __init__.py stay as written and **C2**는 is bold (models write ** for bold, so __ is not read). Each alternative is a
// delimiter, a run up to the line's end, and the delimiter; code takes CommonMark's 1 to 3 backticks.
const INLINE = /(?<![\p{L}\p{N}*])\*\*(?=\S)([^*\n]+)(?<=\S)\*\*(?!\*)|(?<!`)(`{1,3})(?!`)([^\n]+?)(?<!`)\2(?!`)/gu;

export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const m of s.matchAll(INLINE)) {
    if (m.index > at) out.push({ kind: "text", text: s.slice(at, m.index) });
    out.push(m[3] !== undefined ? { kind: "code", text: m[3].trim() || m[3] } : { kind: "bold", text: m[1]! });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ kind: "text", text: s.slice(at) });
  return out;
}

/** An opening fence: the fence, then an info string that for backticks has none (so ```code```
 *  on one line is not a fence). */
const FENCE = /^\s*(?:(`{3,})[^`]*|(~{3,}).*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/;
const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const NUMBERED = /^\s{0,3}(\d{1,9})[.)]\s+(.*)$/;
/** Closes a fence: the same character at least as many times, and nothing else. */
const closes = (line: string, fence: string) => {
  const t = line.trim();
  return t.length >= fence.length && [...t].every((c) => c === fence[0]);
};

export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  // The paragraph or list being built; a blank line, a heading or a fence ends it.
  let para = null as Inline[][] | null;
  let list = null as { kind: "ul"; items: Inline[][] } | { kind: "ol"; items: Inline[][]; numbers: number[] } | null;
  const close = () => {
    if (para) blocks.push({ kind: "p", lines: para });
    if (list) blocks.push(list);
    para = null;
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = FENCE.exec(line);
    if (fence) {
      close();
      const body: string[] = [];
      const mark = (fence[1] ?? fence[2])!;
      for (i++; i < lines.length && !closes(lines[i]!, mark); i++) body.push(lines[i]!);
      blocks.push({ kind: "pre", text: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      // Blank lines between items of one list (as models often write them) keep the list.
      let next = i + 1;
      while (next < lines.length && !lines[next]!.trim()) next++;
      const after = lines[next];
      i = next - 1;
      if (list && after !== undefined && (list.kind === "ul" ? BULLET : NUMBERED).test(after)) continue;
      close();
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      close();
      blocks.push({ kind: "h", text: inline(h[1]!) });
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      if (list?.kind !== "ul") {
        close();
        list = { kind: "ul", items: [] };
      }
      list.items.push(inline(bullet[1]!));
      continue;
    }
    const numbered = NUMBERED.exec(line);
    if (numbered) {
      if (list?.kind !== "ol") {
        close();
        list = { kind: "ol", items: [], numbers: [] };
      }
      list.items.push(inline(numbered[2]!));
      list.numbers.push(Number(numbered[1]));
      continue;
    }
    // An indented line right after a list item continues that item.
    if (list && /^\s/.test(line)) {
      list.items[list.items.length - 1]!.push({ kind: "text", text: " " }, ...inline(line.trim()));
      continue;
    }
    if (!para) {
      close();
      para = [];
    }
    para.push(inline(line));
  }
  close();
  return blocks;
}
