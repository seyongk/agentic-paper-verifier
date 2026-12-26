import type { PaperDocument, PaperSection } from "./paper.ts";
import { repositoriesIn, type LinkPassage } from "./repositories.ts";

/**
 * A paper from JATS XML, the format PubMed Central serves open-access articles in (efetch
 * `db=pmc`). Reads the title, journal, year, DOI, license, the abstract and the body's sections
 * with their paragraphs; tables, figures, formulas set apart from the text, references and back
 * matter are left out, since the checks read reported numbers in running text. A nested section
 * is its own section, headed "Parent: Child". No DOM is needed, so the same code runs in the
 * browser and in tests; the XML comes from another site and is only read as text, never run.
 */

interface Node {
  name: string;
  attrs: Record<string, string>;
  children: Array<Node | string>;
}

/** Left out with everything inside them. */
const SKIP = new Set(["table-wrap", "table-wrap-group", "fig", "fig-group", "disp-formula", "ref-list", "back", "floats-group", "supplementary-material", "graphic", "inline-graphic", "media", "processing-meta"]);
/** Set off by spaces, so text in two of them is never joined into one word or number. */
const BLOCK = new Set(["p", "title", "label", "list-item", "def-item", "term", "def", "caption", "boxed-text", "disp-quote", "statement", "verse-line"]);
/** Prose kept from a section, besides its subsections. */
const PROSE = new Set(["p", "list", "def-list", "disp-quote", "boxed-text", "statement", "verse-group"]);

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITY[e.toLowerCase()] ?? m;
  });

/** A well-formed XML document as a tree; throws on a mismatched or unclosed element. */
function parseXml(xml: string): Node {
  const root: Node = { name: "#root", attrs: {}, children: [] };
  const stack: Node[] = [root];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    const text = xml.slice(i, lt === -1 ? xml.length : lt);
    if (text) stack.at(-1)!.children.push(decode(text));
    if (lt === -1) break;
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      if (end === -1) throw new Error("unclosed comment");
      i = end + 3;
    } else if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      if (end === -1) throw new Error("unclosed CDATA");
      stack.at(-1)!.children.push(xml.slice(lt + 9, end));
      i = end + 3;
    } else if (xml.startsWith("<?", lt) || xml.startsWith("<!", lt)) {
      const end = xml.indexOf(">", lt);
      if (end === -1) throw new Error("unclosed declaration");
      i = end + 1;
    } else {
      const end = xml.indexOf(">", lt);
      if (end === -1) throw new Error("unclosed tag");
      const tag = xml.slice(lt + 1, end);
      i = end + 1;
      if (tag.startsWith("/")) {
        const name = tag.slice(1).trim();
        const open = stack.pop();
        if (!open || open.name !== name || stack.length === 0) throw new Error(`</${name}> does not close <${open?.name ?? ""}>`);
        continue;
      }
      const selfClosing = tag.endsWith("/");
      const body = selfClosing ? tag.slice(0, -1) : tag;
      const name = body.match(/^[^\s/>]+/)?.[0];
      if (!name) throw new Error("tag without a name");
      const attrs: Record<string, string> = {};
      for (const a of body.slice(name.length).matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[a[1]!] = decode(a[3] ?? a[4] ?? "");
      const node: Node = { name, attrs, children: [] };
      stack.at(-1)!.children.push(node);
      if (!selfClosing) stack.push(node);
    }
  }
  if (stack.length !== 1) throw new Error(`<${stack.at(-1)!.name}> is not closed`);
  return root;
}

const kids = (n: Node, name: string) => n.children.filter((c): c is Node => typeof c !== "string" && c.name === name);
function find(n: Node, name: string): Node | undefined {
  for (const c of n.children) {
    if (typeof c === "string") continue;
    if (c.name === name) return c;
    const hit = find(c, name);
    if (hit) return hit;
  }
  return undefined;
}
const has = (n: Node, name: string): boolean => n.children.some((c) => typeof c !== "string" && (c.name === name || has(c, name)));
const plain = (n: Node): string => n.children.map((c) => (typeof c === "string" ? c : plain(c))).join("");

/**
 * An inline formula as text, from its MathML, else its TeX, else its plain content. A power is
 * written "10^(−4)" and a fraction "1/2", which the extractor never reads as one number, so
 * "p = 1.0 × 10^(−4)" is not read as p = 1.0 and a fraction is not read as its digits joined.
 */
function formula(n: Node, rest: (x: Node) => string): string {
  const mml = find(n, "mml:math") ?? find(n, "math");
  if (mml) {
    const walk = (x: Node | string): string => {
      if (typeof x === "string") return x;
      const parts = x.children.filter((k): k is Node => typeof k !== "string");
      const tag = x.name.replace(/^mml:/, "");
      if (tag === "msup" && parts.length === 2) return `${walk(parts[0]!)}^(${walk(parts[1]!)})`;
      if (tag === "msubsup" && parts.length === 3) return `${walk(parts[0]!)}${walk(parts[1]!)}^(${walk(parts[2]!)})`;
      if (tag === "mfrac" && parts.length === 2) return `(${walk(parts[0]!)})/(${walk(parts[1]!)})`;
      return x.children.map(walk).join("");
    };
    return walk(mml);
  }
  const tex = find(n, "tex-math");
  if (tex) {
    let t = plain(tex)
      .replace(/^[\s\S]*\\begin\{document\}|\\end\{document\}[\s\S]*$/g, "")
      .replace(/\\(?:times|cdot)(?![A-Za-z])/g, "×")
      // A digit group set apart by a thin space ("0.000\,01") is one number; a spacing command's argument is no number.
      .replace(/(\d)\s*\\[,;:! ]\s*(?=\d)/g, "$1")
      .replace(/\\(?:hspace|vspace|hskip|kern|mkern|mskip|phantom|hphantom|vphantom)\*?\s*(?:\{[^{}]*\}|[-\d.]+[a-z]{2})/g, " ");
    for (let k = 0; k < 4; k++) t = t.replace(/\{\s*\{([^{}]*)\}\s*\}/g, "{$1}").replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "($1)/($2)").replace(/\^\s*\{([^{}]*)\}/g, "^($1)");
    return t
      .replace(/\^\s*([^\s({])/g, "^($1)")
      .replace(/\\[A-Za-z]+|\\[,;:!> ]/g, " ")
      .replace(/[${}]/g, "");
  }
  return rest(n);
}

/**
 * Text of a node, with left-out elements dropped and white space collapsed. A citation in a
 * superscript is dropped, so "p = .05<sup>9</sup>" stays .05. A superscript right after a digit
 * is never joined to it: a whole number is a power ("10^(3)"), anything else is set apart.
 */
function text(n: Node | undefined): string {
  if (!n) return "";
  const out: string[] = [];
  const walk = (x: Node) => {
    for (const c of x.children) {
      if (typeof c === "string") {
        out.push(c);
        continue;
      }
      if (SKIP.has(c.name)) continue;
      if ((c.name === "sup" && has(c, "xref")) || (c.name === "xref" && has(c, "sup"))) continue;
      if (c.name === "inline-formula") {
        out.push(` ${formula(c, (f) => text(f))} `);
        continue;
      }
      let spaced = BLOCK.has(c.name);
      if (c.name === "sup" && /\d$/.test(out.findLast((o) => o.trim())?.trimEnd() ?? "")) {
        const inner = plain(c).trim();
        if (/^[−–-]?\d+$/.test(inner)) {
          out.push(`^(${inner})`);
          continue;
        }
        spaced = true;
      }
      if (spaced) out.push(" ");
      walk(c);
      if (spaced) out.push(" ");
    }
  };
  walk(n);
  return out.join("").replace(/\s+/g, " ").trim();
}

/** Paragraphs of a section, in order, without those of its subsections. */
const paragraphs = (sec: Node) =>
  sec.children
    .filter((c): c is Node => typeof c !== "string" && PROSE.has(c.name))
    .map(text)
    .filter(Boolean)
    .join("\n\n");

/** Elements that hold one statement each: a paragraph, a reference, a labelled field such as PLOS's "Data Availability". */
const STATEMENT = new Set(["p", "ref", "meta-value"]);
const LINK = new Set(["ext-link", "uri", "self-uri"]);

/**
 * The article's paragraphs, references and labelled fields, back matter included, which the
 * paper's text above leaves out: a data availability statement usually stands there.
 */
function linkPassages(article: Node): LinkPassage[] {
  const out: LinkPassage[] = [];
  const statement = (n: Node, heading: string): LinkPassage => {
    let t = "";
    const links: LinkPassage["links"] = [];
    const walk = (x: Node) => {
      for (const c of x.children) {
        if (typeof c === "string") {
          t += c.replace(/\s+/g, " ");
          continue;
        }
        // A citation number or a reference's next field, right after an address, is not part of it.
        const apart = BLOCK.has(c.name) || n.name === "ref" || ((c.name === "sup" || c.name === "xref") && /\/\S*$/.test(t.slice(-200)));
        if (apart && t && !t.endsWith(" ")) t += " ";
        const at = t.length;
        walk(c);
        if (apart) t += " ";
        const url = LINK.has(c.name) ? c.attrs["xlink:href"] : undefined;
        if (url) links.push({ url, at, length: t.length - at });
      }
    };
    walk(n);
    return { heading, text: t, links, ...(n.name === "ref" ? { reference: true } : {}) };
  };
  const walk = (n: Node, heading: string) => {
    const own = plain(kids(n, "title")[0] ?? kids(n, "meta-name")[0] ?? { name: "", attrs: {}, children: [] }).trim();
    const here = own || n.attrs["sec-type"] || n.attrs["notes-type"] || n.attrs["fn-type"] || heading;
    for (const c of n.children) {
      if (typeof c === "string") continue;
      if (STATEMENT.has(c.name)) out.push(statement(c, here));
      else walk(c, here);
    }
  };
  walk(article, "");
  return out;
}

export interface JatsPaper {
  paper: PaperDocument;
  /** The license statement or link, when the article states one. */
  license?: string;
  pmcid?: string;
}

/**
 * Parse PMC JATS XML into a paper. Throws when the XML is not well formed or the article has no
 * body text (PubMed Central gives only metadata for articles whose publisher does not allow it).
 */
export function parseJats(xml: string): JatsPaper {
  const root = parseXml(xml);
  const article = find(root, "article");
  if (!article) throw new Error("no <article> element");
  const meta = find(article, "article-meta");
  const ids = meta ? kids(meta, "article-id") : [];
  const id = (type: string) => text(ids.find((x) => x.attrs["pub-id-type"] === type));
  const doi = id("doi") || undefined;
  const pmc = id("pmcid") || id("pmc");
  const pmcid = pmc ? (pmc.toUpperCase().startsWith("PMC") ? pmc.toUpperCase() : `PMC${pmc}`) : undefined;
  const title = text(meta && find(meta, "article-title")) || "Untitled article";
  const venue = text(find(article, "journal-title")) || undefined;
  const years = meta ? kids(meta, "pub-date").map((d) => Number(text(find(d, "year")))).filter((y) => Number.isInteger(y) && y > 1600) : [];
  const year = years.length ? Math.min(...years) : undefined;
  const lic = meta && find(meta, "license");
  const license = lic ? lic.attrs["xlink:href"] || text(find(lic, "ali:license_ref")) || text(lic) || undefined : undefined;

  const used = new Set<string>();
  const slug = (h: string) => {
    const base = h.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "section";
    let s = base;
    for (let k = 2; used.has(s); k++) s = `${base}-${k}`;
    used.add(s);
    return s;
  };
  const sections: PaperSection[] = [];
  const abstract = meta ? kids(meta, "abstract").find((a) => !a.attrs["abstract-type"]) ?? kids(meta, "abstract")[0] : undefined;
  if (abstract) {
    const parts = [paragraphs(abstract), ...kids(abstract, "sec").map((s) => [text(kids(s, "title")[0]), paragraphs(s)].filter(Boolean).join(": "))].filter(Boolean);
    if (parts.length) sections.push({ id: slug("abstract"), heading: "Abstract", text: parts.join("\n\n") });
  }
  const body = find(article, "body");
  const walk = (sec: Node, parent: string) => {
    const own = text(kids(sec, "title")[0]);
    const heading = [parent, own].filter(Boolean).join(": ") || "Text";
    const t = paragraphs(sec);
    if (t) sections.push({ id: slug(heading), heading, text: t });
    for (const sub of kids(sec, "sec")) walk(sub, heading);
  };
  if (body) {
    const loose = paragraphs(body);
    if (loose) sections.push({ id: slug("text"), heading: "Text", text: loose });
    for (const sec of kids(body, "sec")) walk(sec, "");
  }
  if (!sections.some((s) => s.heading !== "Abstract")) throw new Error("the article has no body text here");
  const repositories = repositoriesIn(linkPassages(article));
  const paper: PaperDocument = {
    id: `pmc-${pmcid ?? doi ?? title}`,
    title,
    ...(venue ? { venue } : {}),
    ...(year ? { year } : {}),
    ...(doi ? { doi } : {}),
    sections,
    ...(repositories.length ? { repositories } : {}),
    source: { kind: "fetched", note: `Full text from PubMed Central${pmcid ? ` (${pmcid})` : ""}, read in your browser.${license ? ` License: ${license.replace(/\.$/, "")}.` : ""}` },
  };
  return { paper, ...(license ? { license } : {}), ...(pmcid ? { pmcid } : {}) };
}
