/**
 * Comparing a paper with its analysis code. Pure functions, no model and no network: one builds the
 * numbered text two readers get (`code_to_paper`, `paper_to_code`), the others read the rows they
 * write, hold every row against the files, join the two readings and print the answer. Every line
 * and sentence printed is copied from the files; only the short descriptions are the model's.
 */
import type { PublishedReport, ReportStatus } from "./actions.ts";
import type { PaperCodeFile, PaperDocument } from "./paper.ts";

export type Direction = "code_to_paper" | "paper_to_code";
export type Verdict = "SAME" | "DIFFERENT" | "NOT_IN_PAPER" | "NOT_IN_CODE" | "UNCLEAR";

export interface Sentence {
  /** `S1`, `S2`, …; empty for a sentence the readers do not get. */
  id: string;
  heading: string;
  /** The heading inside the section it stands under, or "". */
  sub: string;
  text: string;
}

export interface CodeLine {
  /** File letter and line number: `A12` is line 12 of the first file. */
  id: string;
  path: string;
  line: number;
  text: string;
  /** The line without its comments: "" on a line that does not run. */
  code: string;
  comment: boolean;
  /** Probably decides something: printed with a star. */
  marked: boolean;
  /** Lines of one statement share this number. */
  stmt: number;
  /** The language lets a name hold a dot, as R does. */
  dotted: boolean;
}

export interface Pack {
  text: string;
  sentences: Sentence[];
  /** Sentences left out of `text`, reference lists aside: searched before "not in the paper" is believed. */
  left: Sentence[];
  lines: CodeLine[];
  /** Lines named instead of printed because an earlier line says the same, with that line's id. */
  copyOf: Map<string, string>;
  /** Every number the paper or the code holds. */
  numbers: Set<number>;
  tokens: number;
}

export interface Row {
  lines: string[];
  codeWords: string;
  sentences: string[];
  paperWords: string;
  note: string;
  verdict: Verdict;
  /** The reader says that no reported result changes by it. */
  small: boolean;
  from: Direction;
  /** Ids the check replaced, as "A58 -> A72". */
  fixed: string[];
  /** Why the row is not certain, in words for the visitor; empty for a row every check confirms. */
  doubts: string[];
}

export interface Finding extends Row {
  /** The readings that report it. */
  by: Direction[];
  /** For a step called "not in the paper": sentences the other reading calls the same as its line. */
  near: string[];
}

// ── The paper's sentences ──────────────────────────────────────────────────────

const NUM = "(?:\\d+(?:\\.\\d+)*[.)]?\\s+|(?:[ivx]+|[a-z])\\.\\s+)?";
const whole = (alternatives: string) => new RegExp(`^${NUM}(?:${alternatives})[.:]?$`, "i");
const REFERENCES = whole("references|bibliography|literature cited|works cited");
/** Parts that do not say what was done. The whole heading must match: "Background" is left out, "Background EEG activity" is not. */
const OFF = whole(
  "introduction|background|(?:the )?present (?:study|research)|related works?|literature review|(?:theoretical|conceptual) (?:background|framework)|(?:general |overall )?discussion(?: and conclusions?)?|conclusions?(?: and .{3,40})?|concluding remarks|(?:strengths and )?limitations(?: and .{3,40})?|future directions?|acknowledge?ments?|funding|author(?:s['’]?)? contributions?|(?:conflicts?|competing|declaration) .{0,20}interests?|supporting information|publisher['’]?s note",
);
/** Headings of the methods and the results that are no sentence, even between two lines of running text or of a reference list. */
const CORE = whole("(?:(?:online|supplementa(?:ry|l)|general|experimental|star.?) ?)?(?:materials? and )?(?:methods?|procedures?|results?)(?: and (?:materials?|methods|discussion))?");
/** Headings that start a part to read again after one left out. */
const ON = whole(
  ".{0,20}\\bmethods?\\b.{0,30}|materials?(?: .{3,30})?|experimental (?:procedures?|section|model.{0,30}|design)|participants.{0,30}|subjects|patients|animals|procedures?|measures|apparatus|stimuli.{0,30}|tasks?|variables|outcomes?(?: .{3,30})?|samples?(?: .{3,40})?|(?:study )?design|eligibility.{0,30}|(?:inclusion|exclusion) .{3,40}|randomi[sz]ation.{0,30}|data(?! (?:and (?:code|materials?) )?(?:availability|sharing|accessibility)).{0,40}|empirical .{3,40}|estimation.{0,40}|model(?:s|l?ing)?(?: .{3,40})?|simulations?.{0,40}|(?:.{0,30} )?(?:pre-?)?processing|.{0,30} acquisition|statistic.{0,40}|(?:.{0,20} )?analys[ei]s.{0,40}|quantification .{3,40}|results?(?: and .{3,30})?|findings|appendi(?:x|ces).{0,60}|supplementa(?:ry|l) (?:analys[ei]s|results)",
);
const STUDY = whole("(?:study|experiment) \\d.{0,60}");
const isKnown = (h: string) => OFF.test(h) || REFERENCES.test(h) || ON.test(h) || STUDY.test(h);
const headingNumber = (h: string) => /^(\d{1,2}(?:\.\d+)*)[.)]?\s/.exec(h)?.[1] ?? "";
const unnumbered = (h: string) => h.replace(/^\d+(?:\.\d+)*[.)]?\s+/, "");
/** "Data were standardized." has the words of a heading and is a sentence. */
const isStatement = (t: string) => /\s(?:was|were|is|are|be|been|has|have|had|did)\s.*\.$/i.test(t);
const isHeading = (t: string) => t.length < 90 && !isStatement(t) && /^[\d\p{Lu}\p{Lo}]/u.test(t) && !/[;,!?]$/.test(t) && !(t.endsWith(".") && t.split(" ").length > 6) && (!t.endsWith(":") || isKnown(t));

const ABBR = /(?:\b(?:e\.g|i\.e|cf|vs|Figs?|Eqs?|et al|No|Dr|St|approx|resp|ca|Refs?|Tab|Sect?|Exp|Suppl?|ver)|\b[A-Z])\.$/;

export function splitSentences(line: string): string[] {
  const out: string[] = [];
  let held: string[] = [];
  for (const piece of line.replace(/\s+/g, " ").trim().split(/(?<=[.!?][)"”’\]]?) (?=[A-Z0-9(“"[])/)) {
    if (piece) held.push(piece);
    if (ABBR.test(piece.slice(-12))) continue;
    if (held.length) out.push(held.join(" "));
    held = [];
  }
  if (held.length) out.push(held.join(" "));
  return out;
}

/** The paper without its tables: this comparison was measured on the text alone (docs/eval/code-vs-methods-v2.md). */
const proseOf = (paper: PaperDocument) => paper.sections.filter((s) => s.kind !== "table");

/** The usual line length of a text whose paragraphs are broken at the page's width, as a PDF gives it; 0 when every paragraph is one line. */
function wrapWidth(paper: PaperDocument): number {
  const lengths = proseOf(paper).flatMap((s) => s.text.split("\n").map((l) => l.trim().length)).filter(Boolean).sort((a, b) => a - b);
  const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
  return sum(lengths.filter((n) => n > 150)) < sum(lengths) * 0.2 ? lengths[Math.floor(lengths.length * 0.8)]! : 0;
}

/** Paragraphs and headings of a section. A line goes on with the one before when that one ends no sentence and either fills the page's width or is followed by a small letter. */
function blocksOf(text: string, width: number): string[] {
  const out: string[][] = [];
  let last = "";
  let gap = false;
  for (const raw of text.split("\n")) {
    const t = raw.replace(/\s+/g, " ").trim();
    if (!t) {
      gap = true;
      continue;
    }
    const full = width > 0 && !gap && last.length >= width * 0.6;
    const heading = full ? CORE.test(t) || (OFF.test(t) && isHeading(t)) : isHeading(t) && isKnown(t);
    const ended = (full ? /[.!?]["”’)\]]?$/ : /[.!?:]["”’)\]]?$/).test(last) && !ABBR.test(last.slice(-12));
    const goesOn = last !== "" && !ended && !heading && !(isHeading(last) && isKnown(last) && out.at(-1)!.length === 1) && (full || /^\p{Ll}/u.test(t));
    if (goesOn) out.at(-1)!.push(t);
    else out.push([t]);
    last = t;
    gap = false;
  }
  return out.map((b) => b.join(" "));
}

/** Longer text before the first heading than a title, authors and an abstract take: it holds the paper itself. In a shorter one only full sentences are read. */
const LONG_FRONT = 6000;
const isProse = (t: string) => /[.!?]["”’)\]]?$/.test(t) && t.split(" ").length >= 8;

/**
 * Sentences the comparison reads, and those left out. A part is left out only under a heading that
 * names it as introduction, discussion or back matter, up to the next heading that does not belong
 * to it; when that would leave nothing but the abstract, everything is kept. Reference lists are
 * the only text in neither list: a heading labels the sentences under it, and a line that looks like
 * a heading but has none under it (an item of a list, say) is a sentence itself.
 */
export function selectSentences(paper: PaperDocument): { kept: Sentence[]; left: Sentence[] } {
  type Part = "on" | "off" | "references" | "front";
  const all: Array<Sentence & { part: Part; body: boolean }> = [];
  const width = wrapWidth(paper);
  let part: Part = "on";
  /** Number of the heading that left a part out: "2.4" also covers "2.4.1", not "2.5". */
  let number = "";
  const see = (heading: string, isSection: boolean) => {
    const h = heading.slice(0, 200);
    if (part === "references" && !isSection && !CORE.test(h)) return;
    let study = false;
    for (const p of h.split(": ").map((x) => x.trim())) {
      const off = REFERENCES.test(p) ? "references" : OFF.test(p) ? "off" : null;
      if (off || ON.test(p)) {
        part = off ?? "on";
        number = headingNumber(p);
        return;
      }
      study ||= STUDY.test(p); // "Study 1: Discussion" is decided by its second part
    }
    if (study) part = "on";
    if (isSection && part === "references") part = "off";
    const own = headingNumber(h);
    if (own && number && part === "off" && own !== number && !own.startsWith(`${number}.`)) part = "on";
  };
  for (const s of proseOf(paper)) {
    const front = s.heading === "Front matter";
    // Only a pasted text can hold headings its parser did not split at, so only there does a part run on into the next section.
    if (front) part = s.text.length > LONG_FRONT ? "on" : "front";
    else if (paper.source.kind !== "pasted") part = "on";
    see(s.heading, true);
    let sub = "";
    let unused = "";
    const push = (text: string, under: string, prose = false) =>
      all.push({ id: "", heading: s.heading, sub: under, text, part: part !== "front" ? part : prose ? "on" : "off", body: part !== "front" && s.heading !== "Abstract" });
    const flush = () => {
      // "Participants fasted overnight." is a sentence, "Statistical analysis." a heading with nothing under it.
      const words = unnumbered(unused).split(" ").length;
      if (unused && (!isKnown(unused) || words > 3 || (words === 3 && unused.endsWith(".")))) push(unused, "");
      unused = "";
    };
    for (const t of blocksOf(s.text, width)) {
      if (isHeading(t)) {
        flush();
        see(t, false);
        // "Forty students took part." is short enough for a heading: anything but a plain one is read as text.
        if (isKnown(t) || !/\d|\.$/.test(unnumbered(t))) {
          unused = t;
          sub = t.replace(/[.:]$/, "");
          continue;
        }
      }
      // "Models included age." has the first word of a heading; as a sentence of its own it can be cited.
      if (unused.endsWith(".") && !headingNumber(unused) && unused.split(" ").length >= 3) push(unused, "");
      unused = "";
      for (const text of splitSentences(t)) push(text, sub, isProse(t));
    }
    flush();
    if (front) part = "on";
  }
  const some = all.some((s) => s.part === "on" && s.body);
  const strip = ({ part: _, body: __, ...s }: (typeof all)[number]): Sentence => s;
  const kept = all.filter((s) => s.part === "on" || (!some && s.part === "off")).map((s, i) => ({ ...strip(s), id: `S${i + 1}` }));
  return { kept, left: some ? all.filter((s) => s.part === "off").map(strip) : [] };
}

// ── The code's lines ───────────────────────────────────────────────────────────

interface Syntax {
  /** Signs that open a comment up to the line's end. */
  comment: string[];
  /** Signs around a comment that can run over lines. */
  block?: [string, string];
  /** `*` opens a comment where a statement could start: up to the line's end, to this sign in a later line, or, with ".", to a line that ends with it or an empty one. */
  star?: true | ";" | ".";
  quotes: string;
  /** Triple quotes: a value, or a comment where nothing waits for one. */
  triple?: string[];
  /** Ends a line whose statement goes on in the next one. */
  goesOn: RegExp;
  /** `{` opens a block of statements; elsewhere it opens a value. */
  blocks?: true;
}
const R: Syntax = { comment: ["#"], quotes: "\"'`", goesOn: /(?:[-+*/~,&|=^<>!:$@]|%[^%\s]*%)$/, blocks: true };
const PYTHON: Syntax = { comment: ["#"], quotes: "\"'", triple: ['"""', "'''"], goesOn: /\\$/ };
const JULIA: Syntax = { comment: ["#"], block: ["#=", "=#"], quotes: '"', triple: ['"""'], goesOn: /[-+*/~,&|=^<>]$/ };
const MATLAB: Syntax = { comment: ["%"], block: ["%{", "%}"], quotes: "\"'", goesOn: /\.\.\.$/ };
const STATA: Syntax = { comment: ["//"], block: ["/*", "*/"], star: true, quotes: '"', goesOn: /\/\/\/$/, blocks: true };
const SAS: Syntax = { comment: [], block: ["/*", "*/"], star: ";", quotes: "\"'", goesOn: /[^;]$/ };
const SPSS: Syntax = { comment: [], block: ["/*", "*/"], star: ".", quotes: "\"'", goesOn: /[^.]$/ };
const STAN: Syntax = { comment: ["//", "#"], block: ["/*", "*/"], quotes: '"', goesOn: /[^;{}]$/, blocks: true };
/** By file extension, else by the name a paper gives the language. */
const SYNTAX: Record<string, Syntax> = { __proto__: null as never, r: R, rmd: R, qmd: R, quarto: R, py: PYTHON, python: PYTHON, jl: JULIA, julia: JULIA, m: MATLAB, matlab: MATLAB, do: STATA, stata: STATA, sas: SAS, sps: SPSS, spss: SPSS, stan: STAN };
const extension = (path: string) => /\.(\w+)$/.exec(path.slice(-12))?.[1]?.toLowerCase() ?? "";
const syntaxOf = (f: PaperCodeFile): Syntax => SYNTAX[extension(f.path)] ?? SYNTAX[(f.language ?? "").toLowerCase()] ?? R;

interface Scanned {
  /** The line without its comments. */
  code: string;
  /** `code` without what stands in quotes. */
  bare: string;
  /** A string goes on in the next line. */
  open: boolean;
}

/** Prose around the chunks of an R Markdown or Quarto file does not run, so it counts as a comment. */
function scan(f: PaperCodeFile, syntax: Syntax): Scanned[] {
  const lines = f.content.split("\n");
  const chunk = /^\s*`{3,}\s*\{/;
  const chunked = /^(?:rmd|qmd)$/.test(extension(f.path)) && lines.some((l) => chunk.test(l));
  let inChunk = !chunked;
  /** What ends a comment or a string that runs over lines. */
  let until = "";
  let isText = false;
  /** Whether the last line that runs waits for a value, so a triple quote after it is one, or for the end of its statement, so a star after it multiplies. */
  let waits = false;
  /** Inside a comment that a star opened and no line has ended yet. */
  let starred = false;
  const lastWith = new Map<string, number>();
  const closes = (end: string, i: number, from: number) => {
    if (!lastWith.has(end)) lastWith.set(end, lines.findLastIndex((l) => l.includes(end)));
    return lastWith.get(end)! > i || lines[i]!.indexOf(end, from) >= 0;
  };
  return lines.map((s, i) => {
    if (chunked && (inChunk ? /^\s*`{3,}\s*$/.test(s) : chunk.test(s))) {
      const options = lines.slice(i + 1, i + 40);
      const end = options.findIndex((l) => !/^\s*#\|/.test(l));
      const off = /\beval\s*=\s*F/i.test(s) || options.slice(0, end < 0 ? undefined : end).some((l) => /^\s*#\|\s*eval\s*[:=]\s*f/i.test(l));
      inChunk = !inChunk && !off;
      return { code: "", bare: "", open: false };
    }
    if (!inChunk) return { code: "", bare: "", open: false };
    if (syntax.star === ".") {
      const ends = /^\s*$|\.\s*$/.test(s);
      if (!until && !starred && !waits && /^\s*\*/.test(s)) starred = true;
      if (starred) {
        starred = !ends;
        return { code: "", bare: "", open: false };
      }
      if (!s.trim()) waits = false;
    }
    let code = "";
    let bare = "";
    let p = 0;
    const lead = s.length - s.trimStart().length;
    /** Reads on to `end`, in this line or a later one. */
    const skip = (end: string, asText: boolean, start: number, from: number) => {
      const at = s.indexOf(end, from);
      p = at < 0 ? s.length : at + end.length;
      if (asText) [code, bare] = [code + s.slice(start, p), `${bare}''`];
      [until, isText] = at < 0 ? [end, asText] : ["", false];
    };
    if (until) skip(until, isText, 0, 0);
    while (p < s.length) {
      const c = s[p]!;
      const { block } = syntax;
      const triple = syntax.triple?.find((t) => s.startsWith(t, p));
      // What follows the sign of a continued line is a comment too.
      const goesOn = syntax === STATA ? "///" : "...";
      // MATLAB's block signs stand alone on their line.
      if (block && s.startsWith(block[0], p) && (syntax !== MATLAB || s.trim() === block[0]) && closes(block[1], i, p + 2)) skip(block[1], false, p, p + 2);
      else if (c === "*" && p === lead && !waits && syntax.star === ";" && closes(";", i, p)) skip(";", false, p, p);
      else if (triple && closes(triple, i, p + 3)) skip(triple, p !== lead || waits, p, p + 3);
      else if ((syntax === STATA || syntax === MATLAB) && s.startsWith(goesOn, p)) {
        code += goesOn;
        bare += goesOn;
        break;
      } else if (syntax.comment.some((x) => s.startsWith(x, p)) || (c === "*" && p === lead && syntax.star && !(syntax.star !== true && waits))) break;
      // In MATLAB a quote mark right after a value transposes it.
      else if (syntax.quotes.includes(c) && !(syntax === MATLAB && c === "'" && /[\w)\]}'.]/.test(s[p - 1] ?? ""))) {
        let q = p + 1;
        while (q < s.length && s[q] !== c) q += s[q] === "\\" && syntax !== MATLAB ? 2 : 1;
        code += s.slice(p, q + 1);
        bare += "''";
        p = q + 1;
      } else {
        code += c;
        bare += c;
        p++;
      }
    }
    if (code.trim()) waits = (syntax.star === ";" ? /[^;]$/ : syntax.star === "." ? /[^.]$/ : /[([{,=+\\]$/).test(bare.trimEnd());
    return { code, bare, open: until !== "" && isText };
  });
}

/** Longest statement, in lines: a bracket still open after them is a slip of this reading, not one statement up to the file's end. */
const MAX_STATEMENT = 80;

/** Whose lines belong to one statement, as a number per line. Blocks in braces inside a call hold statements of their own. */
function statementsOf(lines: Scanned[], syntax: Syntax, first: number): number[] {
  const out: number[] = [];
  /** Open brackets in each block. */
  let open = [0];
  let n = first - 1;
  for (let i = 0; i < lines.length; ) {
    const before = [...open];
    let j = i;
    let more = false;
    do {
      const l = lines[j++]!;
      const b = l.bare.trim();
      if (!b) continue; // a blank or comment line changes nothing
      for (const [c] of b.matchAll(/[()[\]{}]/g)) {
        const top = open.length - 1;
        if (syntax.blocks && c === "{") {
          if (open.length < 50) open.push(0);
        } else if (syntax.blocks && c === "}") {
          if (top) open.pop();
        } else if ("([{".includes(c)) open[top]!++;
        else open[top] = Math.max(0, open[top]! - 1);
      }
      more = l.open || open.at(-1)! > 0 || syntax.goesOn.test(b);
    } while (more && j < lines.length && j - i < MAX_STATEMENT);
    if (more) {
      open = before;
      j = i + 1;
    }
    for (n++; i < j; i++) out.push(n);
  }
  return out;
}

const LOAD = /^\s*(?:library|require|install\.packages|import|from\s+\S+\s+import|suppressPackage\w*|addpath|clear|clc|close all)\b/;
const COMPARES = /(?<![-|%>])>=?\s*[-\w.(]|<(?!-)=?\s*[-\w.(]|[=!~]=/;
/** Names of filters, transformations, tests, models and their options, in R, Python or MATLAB. */
const DECIDING_NAME =
  /(?:^|\.)(?:filter|subset|query|exclude|drop_?na|na\.omit|complete\.cases|is\.?na|isnan|ismissing|mutate|case_when|ifelse|if_else|where|recode|replace|cut|log(?:10|2|1p)?|sqrt|scale|z_?score|standardi[sz]e|center|detrend|winsor\w*|\w*trim\w*|contrasts|relevel|weights?|seed|rng|random_state|bootstrap|permut\w*|iter|warmup|\w*prior|\w*adjust\w*|fdr\w*|bonferroni|holm|threshold|cutoff|alpha|alternative|tail|paired|var\.equal|equal_var|family|group_by|groupby|summari[sz]e|aggregate|rowMeans)(?:$|\.)/i;
const DECIDING_CALL =
  /(?:(?:test|filt|fit|corr|anova|kruskal|pairwise|wilcox|mannwhitney|regress|epoch|baseline|normali[sz]e|deseq)\w*|glm\w*(?:\.nb)?|n?lme?r?|brm|aov|cor|sem|cfa|efa|fa|ols|logit|emmeans|ranksum|signrank|pearsonr|spearmanr|butter|resample|ebayes)$/i;

/** Whether a line probably decides something. Read name by name, so a long line of data costs no more than its length. */
function decides(bare: string): boolean {
  if (COMPARES.test(bare)) return true;
  for (const m of bare.matchAll(/[A-Za-z_][\w.]*/g)) {
    if (m[0].length > 60) continue;
    if (DECIDING_NAME.test(m[0]) || (DECIDING_CALL.test(m[0]) && /^\s*\(/.test(bare.slice(m.index + m[0].length, m.index + m[0].length + 4)))) return true;
  }
  return false;
}

export function codeLines(paper: PaperDocument): CodeLine[] {
  const out: CodeLine[] = [];
  (paper.code ?? []).forEach((f, k) => {
    const syntax = syntaxOf(f);
    const scanned = scan(f, syntax);
    const stmts = statementsOf(scanned, syntax, (out.at(-1)?.stmt ?? 0) + 1);
    f.content.split("\n").forEach((text, i) => {
      const { code, bare } = scanned[i]!;
      const comment = text.trim() !== "" && code.trim() === "";
      out.push({ id: `${String.fromCharCode(65 + k)}${i + 1}`, path: f.path, line: i + 1, text, code, comment, marked: !comment && !LOAD.test(text) && decides(bare), stmt: stmts[i]!, dotted: syntax === R });
    });
  });
  return out;
}

const RULER = /^[\s#%*=\-_/|+]*$/;
/** Equal lines in a row that are named instead of printed again. */
const REPEAT = 4;

/** The function and the variable of `x = f(x)`, the one form whose repeats lose nothing when only the names are listed. */
function selfMap(text: string): { f: string; v: string } | null {
  const m = text.length < 300 ? /^\s*([\w.$]+)\s*(?:=|<-)\s*([\w.]+)\(\1\)\s*;?\s*$/.exec(text) : null;
  return m ? { f: m[2]!, v: m[1]! } : null;
}

/**
 * Numbered code. Only lines equal character for character to earlier ones, and runs of `x = f(x)`,
 * are named instead of printed: a copied block in which one name was changed, or was left
 * unchanged, is where copy-and-paste errors sit, so it is always printed.
 */
function foldCode(lines: CodeLine[], marks: boolean): { text: string; copyOf: Map<string, string> } {
  const shown = (l: CodeLine) => l.text.trim() !== "" && !RULER.test(l.text);
  const row = (l: CodeLine) => `${l.id}${marks && l.marked ? "*" : ""} ${l.text.trimEnd()}`;
  const together = (i: number, j: number) => lines[j]?.id[0] === lines[i]!.id[0];
  const key = (i: number) => (shown(lines[i]!) && together(i, i + REPEAT - 1) ? lines.slice(i, i + REPEAT).map((l) => l.text).join("\n") : null);
  const first = new Map<string, number>();
  const remember = (i: number) => {
    const k = key(i);
    if (k !== null && !first.has(k)) first.set(k, i);
  };
  const copyOf = new Map<string, string>();
  const sizes = new Map<string, number>();
  for (const l of lines) sizes.set(l.id[0]!, l.line);
  const out: string[] = [];
  for (let i = 0; i < lines.length; ) {
    const l = lines[i]!;
    if (l.line === 1) out.push("", `CODE ${l.id[0]} = ${l.path} (${sizes.get(l.id[0]!)} lines)`);
    const from = first.get(key(i) ?? "");
    if (from !== undefined) {
      let n = 0;
      while (from + n < i && together(i, i + n) && together(from, from + n) && lines[i + n]!.text === lines[from + n]!.text) n++;
      if (lines.slice(i, i + n).filter(shown).length >= REPEAT) {
        out.push(`${l.id}-${lines[i + n - 1]!.id} exactly the same text as ${lines[from]!.id}-${lines[from + n - 1]!.id}`);
        for (let j = 0; j < n; j++) copyOf.set(lines[i + j]!.id, copyOf.get(lines[from + j]!.id) ?? lines[from + j]!.id);
        i += n;
        continue;
      }
    }
    const self = selfMap(l.text);
    let n = 1;
    while (self && together(i, i + n) && selfMap(lines[i + n]!.text)?.f === self.f) n++;
    if (n >= 3) {
      out.push(row(l), `${lines[i + 1]!.id}-${lines[i + n - 1]!.id} the same statement, x = ${self!.f}(x), for ${lines.slice(i + 1, i + n).map((x) => selfMap(x.text)!.v).join(", ")}`);
      for (let j = i; j < i + n; j++) {
        remember(j);
        if (j > i) copyOf.set(lines[j]!.id, l.id);
      }
      i += n;
      continue;
    }
    if (shown(l)) out.push(row(l));
    remember(i);
    i++;
  }
  return { text: out.join("\n").trim(), copyOf };
}

export const codeText = (lines: CodeLine[], marks = true): string => foldCode(lines, marks).text;

// ── The text both readers get ──────────────────────────────────────────────────

const COUNTS = "zero one two three four five six seven eight nine ten eleven twelve".split(" ");
const tidy = (n: number) => Number(n.toPrecision(10));
/** The two ways to read a figure with commas: "1,234" is one number, "100,200" can be two. */
const readings = (figure: string): [number, number[]] => {
  const parts = figure.split(",").filter(Boolean);
  // "000" is no number of its own, so "1,000" does not hold a 1 and a 0.
  return [tidy(Number(parts.join(""))), parts.some((x, i) => i > 0 && /^0\d/.test(x)) ? [] : parts.map((x) => tidy(Number(x)))];
};

export function buildPack(paper: PaperDocument, marks = true): Pack {
  const { kept, left } = selectSentences(paper);
  const lines = codeLines(paper);
  const { text: code, copyOf } = foldCode(lines, marks);
  const rows: string[] = [];
  let at = "";
  for (const s of kept) {
    const h = s.heading + (s.sub && s.sub !== s.heading ? ` > ${s.sub}` : "");
    if (h !== at) rows.push(`[${(at = h)}]`);
    rows.push(`${s.id} ${s.text}`);
  }
  const prose = rows.join("\n");
  const files = [...proseOf(paper).map((s) => s.text), ...lines.map((l) => l.text)].join("\n");
  const numbers = new Set([...files.matchAll(/\d[\d,]*(?:\.\d+)?(?:e-?\d+)?|\.\d+/gi)].flatMap((m) => readings(m[0]).flat()));
  for (const w of files.toLowerCase().match(/[a-z]+/g) ?? []) if (COUNTS.includes(w)) numbers.add(COUNTS.indexOf(w));
  return { text: `<paper>\n${prose}\n</paper>\n\n<code>\n${code}\n</code>`, sentences: kept, left, lines, copyOf, numbers, tokens: Math.round(prose.length / 4.3 + code.length / 2.9) };
}

// ── The readers' rows ──────────────────────────────────────────────────────────

const VERDICT = "SAME|DIFFERENT|NOT[ _-]IN[ _-](?:THE[ _-])?(?:PAPER|CODE)|UNCLEAR";
const VERDICT_ONLY = new RegExp(`^(${VERDICT})$`, "i");
/** A verdict with a remark after it. In capitals only: a description can start with "different". */
const VERDICT_FIRST = new RegExp(`^(${VERDICT})(?![\\w-])`);
/** A line without "|" that names an id and a verdict: a row in a form nobody asked for. */
const VERDICT_LOOSE = new RegExp(`^[^\\n]{0,300}\\b[A-S]\\d+\\b[^\\n]{0,1500}\\b(?:${VERDICT})(?![\\w-])|^[^\\n]{0,30}\\b(?:${VERDICT})(?![\\w-])[^\\n]{0,300}\\b[A-S]\\d+\\b`);
/** "SMALL DIFFERENT", "DIFFERENT, SMALL" or "DIFFERENT (small)". */
const SMALL = new RegExp(`^SMALL[ _:,-]+(?=(?:${VERDICT})(?![\\w-]))|^(?:${VERDICT})[ ,:(-]+SMALL\\)?$`, "i");
const isDash = (c: string) => /^(?:[-–—]*|none|n\/a)$/i.test(c);

function verdictIn(cell: string): { verdict: Verdict; small: boolean } | null {
  const c = cell.replace(/[*`]/g, "").trim().replace(/^verdict:?\s+/i, "").replace(/[.:]$/, "");
  const small = SMALL.test(c);
  const own = small ? c.replace(/^SMALL[ _:,-]+|[ ,:(-]+SMALL\)?$/gi, "") : c;
  const m = VERDICT_ONLY.exec(own) ?? VERDICT_FIRST.exec(own);
  return m ? { verdict: m[1]!.toUpperCase().replace(/[ -]/g, "_").replace("_THE_", "_") as Verdict, small } : null;
}

/** Longest range read as every line in it; of a longer one only the two ends count, so it does not pass for a comparison of them all. */
const MAX_RANGE = 60;

/** The ids in a cell that holds nothing else: "A12, A40", "**A20-A24**", "S3 and S4", "lines A12 to A15", "S4 (Methods)", "fit.R A12". `loose`, for a cell in the place of an id, also takes small letters and text after the ids. */
function idsIn(cell: string, loose = false): { paper: boolean; ids: string[] } | null {
  if (cell.length > 400) return null;
  const c = cell
    .replace(/(?<=\d)\s?\([^()]*\)/g, "")
    .replace(/[*`_()[\]]/g, "")
    .replace(/^\s*(?:lines?|sentences?):?\s/i, "")
    .replace(/(?<![^\s,;])[\w./-]+\.[a-z]{1,5}:?\s+(?=[A-S]\d)/gi, "")
    .replace(/(?<=\d)(?::|\.{2,3}|…)(?=[A-S]?\d)/gi, "-")
    .replace(/ ?(?:[-–—−]|\bto\b|\bthrough\b) ?/g, "-")
    .replace(/\band\b|[,;&/+]/g, " ")
    .replace(/(?<=\d)[.:](?=\s|$)/g, "")
    .trim();
  const ids: string[] = [];
  let letter = "";
  let paper: boolean | null = null;
  for (const part of c.split(/\s+/)) {
    const m = (loose ? /^([A-S])?(\d{1,5})(?:-([A-S])?(\d{1,5}))?$/i : /^([A-S])?(\d{1,5})(?:-([A-S])?(\d{1,5}))?$/).exec(part);
    letter = (m?.[1] ?? letter).toUpperCase();
    if (!m || !letter || (paper !== null && paper !== (letter === "S"))) {
      if (loose && ids.length) break;
      return null;
    }
    paper = letter === "S";
    const last = m[3]?.toUpperCase() ?? letter;
    const [a, b] = [Number(m[2]), Number(m[4] ?? m[2])];
    if (last !== letter || Math.abs(b - a) > MAX_RANGE) ids.push(letter + a, last + b);
    else for (let n = Math.min(a, b); n <= Math.max(a, b); n++) ids.push(letter + n);
    letter = last;
  }
  return paper === null ? null : { paper, ids: [...new Set(ids)] };
}

const MAX_ROW = 2000;

/**
 * Rows separated by "|", in either column order. Code can hold "|" too, so cells are found by the
 * ids they hold and not by counting. `bad` has the lines that name an id and still cannot be used,
 * such as the last one of an answer that was cut off.
 */
export function parseRows(text: string, from: Direction): { rows: Row[]; bad: string[] } {
  const rows: Row[] = [];
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split("\n")) {
    const l = raw.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "").replace(/^\|/, "").replace(/\|$/, "").trim();
    if (seen.has(l)) continue;
    seen.add(l);
    if (!l.includes("|")) {
      if (VERDICT_LOOSE.test(l)) bad.push(l);
      continue;
    }
    if (l.length > MAX_ROW) {
      bad.push(l.slice(0, 200));
      continue;
    }
    // "\\|" is a bar inside a cell of a Markdown table.
    const line = l.replaceAll("\\|", "\0");
    const spaced = line.split(/\s\|\s?|\s?\|\s/);
    const cells = (spaced.length > 2 ? spaced : line.split("|")).map((c) => c.replaceAll("\0", "\\|").trim());
    // The last cell, or one in capitals before a remark in a column of its own.
    const end = verdictIn(cells.at(-1)!) ? cells.length - 1 : cells.findLastIndex((c) => c === c.toUpperCase() && verdictIn(c) !== null);
    const { verdict, small } = (end < 0 ? null : verdictIn(cells[end]!)) ?? { verdict: null, small: false };
    const own = end < 0 ? cells : end ? cells.slice(0, end) : cells.slice(1);
    const at = own.findIndex((c, i) => idsIn(c, i === 0) !== null);
    if (at < 0) {
      if (verdict) bad.push(l); // otherwise a header or a remark
      continue;
    }
    const one = idsIn(own[at]!, at === 0)!;
    const isOther = (c: string, loose: boolean) => idsIn(c, loose)?.paper === !one.paper;
    const after = own.slice(at + 1);
    // With all columns there, the second id has its place; words such as "S1" or "x1" are then not taken for one.
    let j = after.length === 4 && (isOther(after[1]!, true) || isDash(after[1]!)) ? 1 : after.findIndex((c) => isOther(c, false));
    if (j < 0) j = after.findIndex(isDash);
    const two = j < 0 ? null : idsIn(after[j]!, true);
    const tail = after.slice(j + 1);
    // The printed line starts with its number, which a reader may copy; "D2 > 12" is code. "none" can be the value of an option.
    const words = (c: string[], ids: string[] = []) => (c.every((x) => isDash(x) && !(ids.length && /^(?:none|n\/a)$/i.test(x))) ? "" : c.join(" | ").replace(/^([A-S]\d+)(?:\*:?\s|:\s|\s(?!\s*[<>=!%]))/, (all, id: string) => (ids.includes(id) ? "" : all)));
    // Without a second id: the words, then the description.
    const [first, second, note] =
      j < 0 ? [words(after.slice(0, -1), one.ids), "", after.at(-1) ?? ""]
      : one.paper || tail.length < 3 ? [words(after.slice(0, j), one.ids), words(tail.slice(0, -1), two?.ids), tail.at(-1) ?? ""]
      : [words(after.slice(0, j), one.ids), words(tail.slice(0, 1), two?.ids), tail.slice(1).join(" | ")];
    const row: Row = {
      lines: (one.paper ? two?.ids : one.ids) ?? [],
      codeWords: one.paper ? second : first,
      sentences: (one.paper ? one.ids : two?.ids) ?? [],
      paperWords: one.paper ? first : second,
      note: isDash(note) || verdict === "SAME" ? "" : note.replace(/(?<![\w)\]])\*\*(\S(?:.*?\S)?)\*\*(?!\w)/g, "$1"),
      verdict: verdict ?? "UNCLEAR",
      small,
      from,
      fixed: [],
      doubts: [],
    };
    if (!verdict || !cites(row)) bad.push(l);
    else rows.push(row);
  }
  return { rows, bad };
}

/** Whether a row names what its verdict is about. */
const cites = (r: Row) =>
  r.verdict === "UNCLEAR" ? r.lines.length + r.sentences.length > 0 : (r.verdict === "NOT_IN_CODE" || r.lines.length > 0) && (r.verdict === "NOT_IN_PAPER" || r.sentences.length > 0);

// ── Holding a row against the files ────────────────────────────────────────────

/** Paper text for matching: case, quote and dash styles, stars for bold, spaces and hyphens inside words aside (a line break in a PDF leaves "partici- pants"). An apostrophe ends a word: "Holm" is in "Holm's". */
const plain = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/(?<=\p{L})['‘’‛′`](?=\p{L})/gu, " ").replace(/[“”„‟″"'‘’‚‛′`]|(?<!\s)\*|\*(?!\s)/g, "").replace(/[‐‑‒–—―−]/g, "-").replace(/(?<=\p{L})- ?(?=\p{L})/gu, "").replace(/\s+/g, " ").trim();
/** Code for matching: quote marks and spaces aside, except a space between two names. "z <- 2" sets a value and "z < -2" compares one. */
const squeeze = (s: string) => s.replace(/<-/g, "←").replace(/\\+\|/g, "|").replace(/["'`]/g, "").replace(/\s+/g, " ").replace(/ ?([^\w ]) ?/g, "$1").trim();

/**
 * In R a dot is a letter of a name: "t.test(x)" is not in "pairwise.t.test(x)". In Python "mean(x)"
 * is in "np.mean(x)". So the dots in R's names become a sign that counts as part of a word.
 */
const nameDots = (s: string) => s.replace(/(?<=[\p{L}\p{N}_])\.(?=\p{L})/gu, "\uA78F");
const matchText = (lines: CodeLine[]) => squeeze(lines.map((l) => (l.dotted ? nameDots(l.code) : l.code)).join(" "));

/** "" for a quotation without a letter or a number, such as "...". */
const quoted = (s: string) => (/[\p{L}\p{N}]/u.test(s) ? s : "");

/** Part of a word; not in a script that puts no spaces between words. */
const isWord = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}_]/u.test(c) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(c);
/**
 * Whether `text` holds `words`, whose parts around "…" may stand apart but in order. A number or a
 * word is never found inside a longer one: "paired t tests" is not in "unpaired t tests". In a
 * `sentence`, the number of a footnote can stand right after a word, and "…" stands only for what a
 * quotation may leave out.
 */
function holds(text: string, words: string, sentence = false): boolean {
  let from = 0;
  let last = "";
  const parts = words.split(/\s?(?:…|\.{3,})\s?/).filter(Boolean);
  for (const [i, w] of parts.entries()) {
    let at = text.indexOf(w, from);
    for (; at >= 0; at = text.indexOf(w, at + 1)) {
      const [before, after] = [text[at - 1], text[at + w.length]];
      if (/[\d.]/.test(w[0]!) && /[\d.]/.test(before ?? "")) continue;
      if (/[\d.]/.test(w.at(-1)!) && (/\d/.test(after ?? "") || (after === "." && /\d/.test(text[at + w.length + 1] ?? "")))) continue;
      if (sentence && /\d$/.test(w) && /^,\d{3}(?!\d)/.test(text.slice(at + w.length, at + w.length + 5))) continue; // "1" is not in "1,000"
      if (sentence && /^\d{3}(?!\d)/.test(w) && /\d,$/.test(text.slice(0, at))) continue; // and "200" not in "1,200"
      if (sentence && /[\d.]/.test(w[0]!) && before === "-" && !isWord(text[at - 2])) continue; // "2 SD" is not in "-2 SD"
      if ((isWord(w[0]) && isWord(before)) || (isWord(w.at(-1)) && isWord(after) && !(sentence && /\d/.test(after!)))) continue;
      break;
    }
    if (at < 0 || (sentence && last && !mayOmit(last, wordsOf(text.slice(from, at)), wordsOf(parts.slice(i).join(" "))))) return false;
    from = at + w.length;
    last = wordsOf(w).at(-1) ?? "";
  }
  return true;
}

const inCode = (text: string, words: string) => holds(text, words) || holds(text, nameDots(words));

/** Whether brackets are closed in the order they were opened, so that a part of a list is not taken for a quotation of its own. */
function closed(s: string): boolean {
  const open: string[] = [];
  for (const c of s) {
    if ("([{".includes(c)) open.push(c);
    else if (")]}".includes(c) && open.pop() !== "([{"[")]}".indexOf(c)]) return false;
  }
  return !open.length;
}
/**
 * Code, then a remark in brackets. "i.e." or two words with only a space between them tell it from
 * the arguments of a call, and so does code that ends in a value, not in a name; a quote mark is one of
 * a string there, unless it stands inside a word.
 */
const REMARK = /^(.*(?:[^\w.\s]|(?<![\w.])(?:\d[\d.]*|TRUE|FALSE|True|False|None|NULL|NA)))\s\((?=(?:i\.e\.|e\.g\.)|[^()]*[\p{L}\p{N}]\s\p{L})(?:[\p{L}\p{N},.;\s-]|(?<=\p{L})['’](?=\p{L}))+\)$/u;
/** Whether no string is cut in two: "age; score" in quote marks is one name, not two statements. */
const uncut = (s: string) => !/["']/.test(s.replace(/"[^"]*"|'[^']*'/g, ""));
/**
 * The ways a cell of code can hold more than one quotation: spans in backticks with a remark around
 * them, pieces of several lines put together with ";", "; /" or ",", or code before a remark in
 * brackets. All pieces of one way have to be in the cited lines. "/" alone is a division.
 */
function piecesOf(cell: string): string[][] {
  // What stands around the spans has to be a remark: "`t.test(x` paired = FALSE" is code of the model's own.
  const around = cell.replace(/(`+)(.+?)\1/g, " ");
  const spans = /[=<>~()[\]{}/*+]|\s-\s/.test(around) ? [] : [...cell.matchAll(/(`+)(.+?)\1/g)].map((m) => m[2]!);
  const statements = (x: string) => x.split(/;\s+(?:\/\s+)?/);
  const any = () => true;
  const ways: Array<[string[], (x: string) => boolean]> = [
    [spans, any],
    [statements(cell), uncut],
    [spans.flatMap(statements), uncut],
    [cell.split(/[;,]\s+/), (x) => /[^\w.]/.test(x) && closed(x) && uncut(x)],
    [[REMARK.exec(cell)?.[1] ?? ""], any],
  ];
  return ways
    .map(([w, fits]) => ({ pieces: w.map((x) => x.trim()).filter(Boolean), fits }))
    .filter(({ pieces, fits }) => pieces.length && pieces.every((x) => x.length > 2 && /\p{L}/u.test(x) && fits(x)))
    .map(({ pieces }) => pieces.map(squeeze));
}

const NEGATION = /^(?:not?|nor|never|neither|without|except|excluding|unless|only)$/;
/** Words and numbers, with the signs that change what a number says. */
const wordsOf = (s: string): string[] => s.match(/(?<![\p{L}\p{N}_.])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])\.\d+|[\p{L}\p{N}_]+(?:\.\d+)*|[<>≤≥=≠±%]|-(?=[\d.])|(?<=\s)[+*×](?=\s)/gu) ?? [];
const isNumber = (w: string) => /^\.?\d/.test(w);
const isCount = (w: string) => COUNTS.includes(w);
/** A negation, or a term of a formula: "y ~ age" is not in "y ~ age + sex". */
const turns = (words: string[]) => words.some((w) => NEGATION.test(w) || /^[+*×]$/.test(w));
/** Whether a number loses the sign right before it: "2 SD" of "-2 SD". */
const losesSign = (out: string[], next: string) => isNumber(next) && /^[-<>≤≥=≠±]$/.test(out.at(-1) ?? "");
/**
 * Whether a quotation may leave `out` between the word `before` and all the words `after`: nothing that
 * turns the meaning round, no sign of a number, and no number when it quotes one right before or
 * anywhere after ("alpha was 2" is not in "alpha was 1 and beta was 2"). Digits and number words are
 * held apart: "the two groups" may be left out before "2.5 SD".
 */
const mayOmit = (before: string, out: string[], after: string[]) =>
  !turns(out) && ![isNumber, isCount].some((is) => out.some(is) && (is(before) || after.some(is))) && !losesSign(out, after[0] ?? "");
/**
 * The sentences a quotation is put together from, or null. A model asked to copy one passage often
 * leaves words out or joins passages of several sentences. Each part must be three words or more
 * in a row, copied as they stand and in the order of their sentence, and a word that turns the
 * meaning round may not be left out between two parts. The page shows the whole sentences, so what was left out can be read there.
 */
function partsOf(said: string, sentences: Array<[id: string, text: string]>): string[] | null {
  const words = wordsOf(said);
  const texts = sentences.map(([id, text]) => ({ id, words: wordsOf(text) }));
  // A text that repeats itself has countless ways to take a quotation apart.
  let steps = 200_000;
  const from = (i: number, left: number, ends: Map<string, number>): string[] | null => {
    if (i === words.length) return [];
    if (!left) return null;
    for (const t of texts) {
      const end = ends.get(t.id);
      for (let at = end ?? 0; at < t.words.length && steps-- > 0; at++) {
        let n = 0;
        while (i + n < words.length && t.words[at + n] === words[i + n]) n++;
        const out = t.words.slice(end ?? 0, at);
        if (n < 3 || (end === undefined ? losesSign(out, words[i]!) : !mayOmit(t.words[end - 1]!, out, words.slice(i)))) continue;
        for (let take = n; take >= 3; take--) {
          const rest = from(i + take, left - 1, new Map(ends).set(t.id, at + take));
          if (rest) return [t.id, ...rest];
        }
      }
    }
    return null;
  };
  return from(0, 4, new Map());
}

/**
 * Whether a quotation is a sentence with words left out here and there, which is how a model shortens
 * one: five words or more, all of them in the sentence and in its order. The page shows the whole
 * sentence.
 */
function shortens(said: string, sentence: string): boolean {
  const [words, all] = [wordsOf(said), wordsOf(sentence)];
  let end = 0;
  return words.length >= 5 && words.every((w, i) => {
    const at = all.indexOf(w, end);
    const out = all.slice(end, Math.max(end, at));
    end = at + 1;
    return at >= 0 && (i === 0 ? !losesSign(out, w) : mayOmit(words[i - 1]!, out, words.slice(i)));
  });
}

interface Index {
  line: Map<string, CodeLine>;
  sentence: Map<string, Sentence>;
  /** Text for matching: the lines and sentences the readers saw, then all of the code and the paper. */
  code: Map<string, string>;
  said: Map<string, string>;
  allCode: string;
  allPaper: string;
}
const indexes = new WeakMap<Pack, Index>();
function indexOf(pack: Pack): Index {
  let x = indexes.get(pack);
  if (!x) {
    x = {
      line: new Map(pack.lines.map((l) => [l.id, l])),
      sentence: new Map(pack.sentences.map((s) => [s.id, s])),
      code: new Map(pack.lines.map((l) => [l.id, matchText([l])])),
      said: new Map(pack.sentences.map((s) => [s.id, plain(s.text)])),
      allCode: squeeze(pack.lines.map((l) => l.text).join("\n")),
      allPaper: plain([...pack.sentences, ...pack.left].map((s) => s.text).join(" ")),
    };
    indexes.set(pack, x);
  }
  return x;
}

/** The fewest lines in a row whose code together holds `words`. */
function runOf(lines: CodeLine[], words: string): string[] | undefined {
  for (let n = 2; n <= lines.length; n++) {
    for (let i = 0; i + n <= lines.length; i++) {
      const part = lines.slice(i, i + n);
      if (inCode(matchText(part), words)) return part.filter((l) => l.code.trim()).map((l) => l.id);
    }
  }
  return undefined;
}

/**
 * Holds a row against the files. Ids that do not exist are dropped. A wrong id is replaced only
 * when the words copied with it are telling and stand in exactly one other place; words found
 * nowhere, or in several places, make the row uncertain. Null when it cites nothing that runs or
 * nothing real, and for a SAME that a check does not confirm: it would only hide a step.
 */
export function checkRow(row: Row, pack: Pack): Row | null {
  const at = indexOf(pack);
  const r: Row = { ...row, fixed: [], doubts: [] };
  r.lines = row.lines.filter((x) => at.line.get(x)?.text.trim());
  r.sentences = row.sentences.filter((x) => at.sentence.has(x));

  const words = quoted(squeeze(row.codeWords));
  if (words) {
    const stmts = new Set(r.lines.map((x) => at.line.get(x)!.stmt));
    const cited = pack.lines.filter((l) => stmts.has(l.stmt));
    const inStatement = (n: number, w: string) => inCode(matchText(cited.filter((l) => l.stmt === n)), w);
    // A line the reader names comes before the rest of its statement.
    const lineOf = (w: string) => [...r.lines.map((x) => at.line.get(x)!), ...cited].find((l) => inCode(at.code.get(l.id)!, w));
    const own = lineOf(words);
    const standing = (w: string[]) => w.every((x) => [...stmts].some((n) => inStatement(n, x)));
    // Parts around "…" can stand in several cited lines, in the order of the file.
    const across = /…|\.{3}/.test(words) && inCode(matchText(cited), words);
    const pieces = own || across || [...stmts].some((n) => inStatement(n, words)) ? [words] : piecesOf(row.codeWords).find(standing);
    // The line that holds the words comes first: the answer shows that one.
    const found = own ? [own.id] : (pieces ?? []).flatMap((x) => lineOf(x)?.id ?? []);
    // Words that run over several lines of a statement: all of these lines.
    const run = pieces && !found.length ? [...stmts].map((n) => runOf(cited.filter((l) => l.stmt === n), words)).find((x) => x) : undefined;
    r.lines = [...new Set([...found, ...(run ?? []), ...r.lines])];
    if (!pieces) {
      const inComment = cited.some((l) => holds(squeeze(l.text), words));
      const telling = words.length >= 12 || (words.length >= 6 && /[^\w.]/.test(words));
      const hits = telling && !inComment ? pack.lines.filter((l) => inCode(at.code.get(l.id)!, words)) : [];
      if (new Set(hits.map((l) => l.stmt)).size === 1) {
        r.fixed.push(`${row.lines[0] ?? "-"} -> ${hits[0]!.id}`);
        r.lines = [hits[0]!.id];
      } else r.doubts.push(inComment ? "the model quoted a comment, not code that runs" : "the model quoted code that is not in this line");
    }
  }

  const said = quoted(plain(row.paperWords).replace(/[.,;:]$/, ""));
  const stated = said ? r.sentences.find((x) => holds(at.said.get(x)!, said, true)) : undefined;
  // As for the lines, the sentence that holds the words comes first. Where no code does what is
  // quoted, each sentence with a part of the quotation is listed, and no other.
  const others = r.verdict === "NOT_IN_CODE" ? [] : r.sentences;
  if (stated) r.sentences = [...new Set([stated, ...others])];
  else if (said) {
    // A cited sentence that the words shorten comes before another one that holds them as they stand.
    const short = r.sentences.find((x) => shortens(said, at.said.get(x)!));
    const hits = !short && said.length >= 15 && said.split(" ").length >= 3 ? pack.sentences.filter((s) => holds(at.said.get(s.id)!, said, true)) : [];
    const parts = hits.length === 1 ? null : short ? [short] : partsOf(said, r.sentences.map((x) => [x, at.said.get(x)!]));
    if (hits.length === 1) {
      r.fixed.push(`${row.sentences[0] ?? "-"} -> ${hits[0]!.id}`);
      r.sentences = [hits[0]!.id];
    } else if (parts) r.sentences = [...new Set([...parts, ...others])];
    else r.doubts.push("the model quoted words that are not in this sentence");
  }

  r.lines = r.lines.filter((x) => !at.line.get(x)!.comment);
  if (!cites(r)) return null;
  if (r.verdict === "SAME") return r.doubts.length ? null : r;
  // A verdict stands on the words of each side it names.
  const noCode = !words && (r.verdict === "DIFFERENT" || r.verdict === "NOT_IN_PAPER");
  const noPaper = !said && (r.verdict === "DIFFERENT" || r.verdict === "NOT_IN_CODE");
  if (noCode || noPaper) r.doubts.push(`the model quoted no words of the ${noCode && noPaper ? "code or the sentence" : noCode ? "code" : "sentence"}`);
  r.note = checkNote(row, r, pack);
  return r;
}

/** The line numbers a description names. After "line 4, " a bare number counts something else: "on line 4, 5 rows are kept". */
export const LINE_NUMBERS = /\blines \d+(?:(?:, (?:and )?| and |\s?[-–]\s?)(?:line )?\d+)*|\bline \d+(?:(?:(?:\s?[-–]\s?| and )(?:line )?|, (?:and )?line )\d+)*/gi;

/**
 * The description, made to state nothing the files do not hold: ids become line numbers, and quote
 * marks around words of neither file are taken off. A number or a line that exists nowhere makes
 * the row uncertain.
 */
function checkNote(row: Row, r: Row, pack: Pack): string {
  const at = indexOf(pack);
  const note = row.note.slice(0, 500).replace(/"([^"]+)"|“([^”]+)”|`([^`]+)`|(?<!\w)'([^']+)'(?!\w)/g, (quoted, ...groups) => {
    const q = groups.slice(0, 4).find((g) => typeof g === "string") as string;
    return holds(at.allCode, squeeze(q)) || holds(at.allPaper, plain(q), true) ? quoted : q;
  });

  const own = new Set(r.lines.map((x) => at.line.get(x)!.line));
  const last = Math.max(...pack.lines.map((l) => l.line));
  let unreal = false;
  const rest = note.replace(LINE_NUMBERS, (m) => {
    const named = m.match(/\d+/g)!.map(Number);
    unreal ||= named.some((n) => n > last);
    return named.every((n) => own.has(n)) ? "" : m;
  });
  // A share can be printed as a percentage on the other side.
  const known = (n: number, share: boolean) => [n, ...(share ? [n / 100] : []), ...(n <= 1 ? [n * 100] : [])].some((x) => pack.numbers.has(tidy(x)));
  const numbers = [...rest.matchAll(/(?<![\w.])(?:\d[\d,]*(?:\.\d+)?|\.\d+)(?:e-?\d+)?(\s?%|\s?per ?cent)?/gi)].map((m) => ({ read: readings(m[0].slice(0, m[0].length - (m[1]?.length ?? 0))), share: m[1] !== undefined }));
  if (!numbers.every(({ read: [one, several], share }) => known(one, share) || (several.length > 0 && several.every((n) => known(n, share))))) r.doubts.push("the description names a number that is in neither the code nor the paper's text");

  const text = note.replace(/(?:\b(?:lines?|(?:the )?sentences?) )?\b([A-S]\d+)\b(?!\.\w)/g, (whole, id: string) => {
    const cited = row.lines.includes(id) || row.sentences.includes(id);
    // "C3" can also be an electrode or a variable.
    if (!cited && (holds(at.allCode, id) || holds(at.allPaper, id.toLowerCase()))) return whole;
    const line = at.line.get(row.lines.includes(id) && r.fixed.length && !r.lines.includes(id) ? r.lines[0]! : id);
    if (line) return `${r.lines.length && line.path !== at.line.get(r.lines[0]!)!.path ? `${line.path} ` : ""}line ${line.line}`;
    const sentence = at.sentence.get(id);
    if (sentence) return cited ? "the sentence" : `the sentence “${start(sentence.text, 60)}”`;
    unreal ||= cited || id[0] === "S" || at.line.has(`${id[0]}1`);
    return whole;
  });
  if (unreal) r.doubts.push("the description names a line or sentence that does not exist");
  return text;
}

// ── Joining the two readings ───────────────────────────────────────────────────

const sentenceEnd = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
/** The words that tell one description from another; every one says that the code does this and the paper says that. */
const FRAME = /^(?:the|and|but|while|whereas|with|that|this|code|script|paper|sentence|says?|states?|names?|uses?|runs?|does|not|instead|from)$/;
const noteWords = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}_.]*[\p{L}\p{N}_]/gu) ?? []).filter((w) => w.length > 2 && !FRAME.test(w)));

/**
 * The union of both readings. Rows of the two about the same statement, with the same verdict and
 * the same sentence (or none), are one finding; nothing is voted out, and a second description that
 * says something else is kept. What the other reading contradicts becomes uncertain, and nothing an
 * uncertain row says is added to a confirmed one. `open` has
 * the marked lines no row covers.
 */
export function mergeRows(rows: Row[], pack: Pack): { findings: Finding[]; same: Row[]; open: CodeLine[] } {
  const { line, code } = indexOf(pack);
  const stmt = (x: string) => line.get(x)!.stmt;
  const meet = (a: Row, b: Row) => a.lines.some((x) => b.lines.some((y) => stmt(x) === stmt(y)));
  const share = (a: Row, b: Row) => a.sentences.some((s) => b.sentences.includes(s));
  const onePlace = (a: Row, b: Row) => a.verdict === b.verdict && (a.verdict === "NOT_IN_CODE" ? share(a, b) : meet(a, b) && (share(a, b) || !a.sentences.length || !b.sentences.length));
  const alike = (a: string, b: string) => !a || !b || a.includes(b) || b.includes(a);
  const oneFact = (a: Row, b: Row) => alike(squeeze(a.codeWords), squeeze(b.codeWords)) && alike(plain(a.paperWords), plain(b.paperWords));
  const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];

  const numbersIn = (s: string) => new Set(s.match(/\d+(?:\.\d+)?/g) ?? []);
  /** Whether two quotations are about the same words: one holds the other, or they overlap for the most part and name the same numbers. */
  const sameWords = (a: string, b: string) => {
    if (!a || !b) return a === b;
    if (alike(a, b)) return true;
    const words = (s: string) => new Set(s.match(/[\p{L}\p{N}_.]+/gu) ?? []);
    const [x, y] = [words(a), words(b)];
    const sameNumbers = [...numbersIn(a)].sort().join() === [...numbersIn(b)].sort().join();
    return sameNumbers && [...x].filter((w) => y.has(w)).length * 2 > Math.min(x.size, y.size);
  };
  const sameQuotes = (a: Row, b: Row) => sameWords(squeeze(a.codeWords), squeeze(b.codeWords)) && sameWords(plain(a.paperWords), plain(b.paperWords));
  /**
   * Two descriptions of one finding. The second is left out only when it names no other number and,
   * if both name the same or quote the same words, most of its words are there already; nearly all
   * of them when the two quote different words, since the two ends of a range are described alike.
   */
  const adds = (a: string, b: string, { code, said }: { code: string; said: string }, sameFact = true) => {
    const had = noteWords(a);
    const words = [...noteWords(b)];
    const numbers = numbersIn(a);
    const named = [...numbersIn(b)];
    if (named.some((n) => !numbers.has(n))) return true;
    // "alpha is 2, not 1" and "beta is 2, not 1" about one call are two facts.
    const options = [...code.matchAll(/(?:["']([^"']+)["']\]+|([\p{L}_][\p{L}\p{N}_.]*))\)*\s*(?:<-|[<>=!]=?)/gu)].map((m) => m[1] ?? m[2]!);
    const [inA, inB] = [a, b].map((note) => options.filter((o) => holds(note.toLowerCase(), o.toLowerCase())));
    if (inA!.length && inB!.some((o) => !inA!.includes(o))) return true;
    // The same where only the sentence names them: "omits sex" and "omits education", or two weights of fit(2, 2).
    const things = noteWords(said);
    const [ofA, ofB] = [[...had], words].map((note) => note.filter((w) => things.has(w)));
    if (ofA!.some((w) => !ofB!.includes(w)) && ofB!.some((w) => !ofA!.includes(w))) return true;
    return !(sameFact && named.length) && words.filter((w) => !had.has(w)).length > words.length * (sameFact ? 0.5 : 0.2);
  };
  const quotes = (a: Row, b: Row) => ({ code: `${a.codeWords} ${b.codeWords}`, said: `${a.paperWords} ${b.paperWords}` });
  const withNote = (a: Row, b: Row, sameFact: boolean) => (!a.note || !b.note || a.note === b.note ? a.note || b.note : adds(a.note, b.note, quotes(a, b), sameFact) ? `${sentenceEnd(a.note)} Also: ${b.note}` : a.note);
  const alikeSure = (a: Row, b: Row) => !a.doubts.length === !b.doubts.length;

  let findings: Finding[] = [];
  /** Statements that lost the only finding about them; they count as not compared. */
  const lost = new Set<number>();
  /** Findings that hold a different fact of each reading. */
  const mixed = new Set<Finding>();
  const join = (m: Finding, r: Row) => {
    const good = m.doubts.length && !r.doubts.length ? r : m;
    const both = alikeSure(m, r);
    const note = both ? withNote(m, r, sameQuotes(m, r)) : good.note;
    if (both && m.note && r.note && ![m.note, r.note].includes(note)) mixed.add(m);
    Object.assign(m, {
      codeWords: good.codeWords,
      paperWords: good.paperWords,
      lines: both ? union(m.lines, r.lines) : good.lines,
      sentences: both ? union(m.sentences, r.sentences) : good.sentences,
      doubts: good.doubts,
      small: both ? m.small && r.small : good.small,
      fixed: union(m.fixed, r.fixed),
      note,
      by: union(m.by, [r.from]),
    });
  };
  const differing = rows.filter((r) => r.verdict !== "SAME");
  for (const from of new Set(differing.map((r) => r.from))) {
    const later: Row[] = [];
    const place = (r: Row, fits: (f: Finding) => boolean) => {
      const m = findings.find((f) => !f.by.includes(from) && onePlace(f, r) && fits(f));
      if (m) join(m, r);
      return m !== undefined;
    };
    // An uncertain description that differs from a confirmed one is listed apart, as uncertain.
    const fitting = (f: Finding, r: Row) => alikeSure(f, r) || !(f.doubts.length ? adds(r.note, f.note, quotes(f, r)) : adds(f.note, r.note, quotes(f, r)));
    for (const r of differing.filter((x) => x.from === from)) if (!place(r, (f) => oneFact(f, r) && fitting(f, r))) later.push(r);
    for (const r of later) {
      if (place(r, (f) => fitting(f, r))) continue;
      const twin = findings.find((f) => f.by.includes(from) && onePlace(f, r) && oneFact(f, r) && plain(f.note) === plain(r.note));
      if (!twin) findings.push({ ...r, by: [from], near: [] });
      else if (twin.doubts.length && !r.doubts.length) join(twin, r);
    }
  }

  // "The code does something else" and "no code does this" about the same words of a sentence are one
  // finding, and so are "the code does something else" and "no sentence says this" about the same code.
  const sameQuote = (a: string, b: string) => a !== "" && b !== "" && alike(a, b);
  findings = findings.filter((f) => {
    const twin = (x: Finding) =>
      x.verdict === "DIFFERENT" &&
      !x.by.includes(f.from) &&
      (f.verdict === "NOT_IN_CODE" ? share(f, x) && sameQuote(plain(f.paperWords), plain(x.paperWords)) : f.verdict === "NOT_IN_PAPER" && meet(f, x) && sameQuote(squeeze(f.codeWords), squeeze(x.codeWords)));
    const d = f.verdict === "DIFFERENT" || f.doubts.length ? undefined : findings.find((x) => twin(x) && !x.doubts.length);
    if (!d) return true;
    Object.assign(d, { note: withNote(d, f, true), small: d.small && f.small });
    // The same code at another place, which only this finding names, stays a finding of its own.
    const words = squeeze(f.codeWords);
    // So does a sentence that only this finding quotes.
    if (f.verdict === "NOT_IN_CODE") return (f.sentences = f.sentences.filter((x) => !d.sentences.includes(x))).length > 0;
    const apart = f.verdict === "NOT_IN_PAPER" ? f.lines.filter((x) => !d.lines.includes(x)) : [];
    f.lines = apart.filter((x) => inCode(code.get(x)!, words));
    for (const x of apart) if (!f.lines.includes(x)) lost.add(stmt(x)); // unless a finding holds the statement
    return f.lines.length > 0;
  });

  const same = rows.filter((r) => r.verdict === "SAME");
  for (const f of findings) {
    // A SAME counts, unless its reader stands behind the whole finding: with a certain row of its own, and not with one of two facts.
    const behind = f.doubts.length ? f.by : mixed.has(f) ? [] : f.by.filter((d) => rows.some((r) => r.from === d && r.verdict === f.verdict && !r.doubts.length && onePlace(r, f)));
    const others = rows.filter((r) => !behind.includes(r.from));
    if (f.verdict === "DIFFERENT" && others.some((s) => s.verdict === "SAME" && meet(f, s) && share(f, s))) f.doubts = [...f.doubts, "the other reading finds this line and sentence alike"];
    if (f.verdict === "NOT_IN_PAPER") f.near = union([], others.filter((r) => r.verdict === "SAME" && meet(f, r)).flatMap((r) => r.sentences));
    if (f.verdict === "NOT_IN_CODE") {
      const lines = union([], others.filter((r) => r.verdict === "SAME" && share(f, r)).flatMap((r) => r.lines));
      if (lines.length) Object.assign(f, { lines, doubts: [...f.doubts, "the other reading ties this sentence to the code line shown"] });
    }
  }
  const order = new Map(pack.lines.map((l, i) => [l.id, i]));
  const position = (f: Finding) => (f.lines.length ? Math.min(...f.lines.map((x) => order.get(x)!)) : Infinity);
  findings.sort((a, b) => (position(a) === position(b) ? 0 : position(a) - position(b)));

  const distinct: Row[] = [];
  // A pair the other reading calls different is no match.
  const disputed = (s: Row) => findings.some((f) => f.verdict === "DIFFERENT" && meet(f, s) && share(f, s));
  for (const s of same) if (!disputed(s) && !distinct.some((d) => meet(d, s) && share(d, s))) distinct.push(s);
  const covered = new Set([...findings.flatMap((f) => f.lines.map(stmt)), ...rows.flatMap((r) => r.lines.map(stmt).filter((x) => r.verdict !== "NOT_IN_PAPER" || !lost.has(x)))]);
  const isCovered = (l: CodeLine) => covered.has(l.stmt) || (pack.copyOf.has(l.id) && covered.has(stmt(pack.copyOf.get(l.id)!)));
  return { findings, same: distinct, open: pack.lines.filter((l) => l.marked && !isCovered(l)) };
}

/** How code spells a method and how papers name it. */
const NAMES: Array<[RegExp, RegExp]> = [
  [/wilcox|mannwhitney|ranksum|signrank/i, /wilcox|mann[- –]whitney|rank[- ]sum|signed[- ]rank/i],
  [/kruskal|friedman/i, /kruskal|friedman/i],
  [/(?<![a-z])t[._]?test/i, /\bt[-‐– ]?tests?\b|\bstudent['’]?s? t\b/i],
  [/\baov\b|anova/i, /anova|analys[ie]s of variance/i],
  [/chisq|chi2|fisher/i, /chi[- ]?squared?|χ|fisher/i],
  [/\bcor(?:r|rcoef|[._]test)?\b|pearsonr|spearmanr/i, /correlat|pearson|spearman|kendall/i],
  [/lmer|\blme\b|mixedlm|fitlme|glmmTMB|\bbrm\b/i, /mixed[- ]?(?:effects?|model|linear)|multilevel|random[- ](?:effect|intercept|slope)/i],
  [/adjust|bonferroni|\bfdr|holm|multipletests/i, /bonferroni|holm|false discovery|\bFDR\b|benjamini|tukey|multiple (?:comparison|test)|uncorrected|correct(?:ed|ion) for/i],
  [/\blog(?:10|2|1p)?\b/i, /\blog(?:arithm\w*|[- ]?(?:10|2|e)\b|[- ]?transform\w*|s?\b)|\bln\b/i],
  [/sqrt/i, /square[- ]root/i],
  [/\bscale\b|standardi|z_?score/i, /standardi[sz]|z[- ]?(?:scor|transform)/i],
  [/bootstrap|\bboot\b/i, /bootstrap/i],
  [/permut/i, /permut/i],
  [/is\.na|dropna|drop_na|complete\.cases|na\.omit|isnan|<-\s*NA\b/i, /missing|incomplete|listwise|complete[- ]case|imput/i],
  [/seed|random_state|\brng\b/i, /\bseed\b/i],
];

/** Sentences anywhere in the paper that may describe a step called "not in the paper": those the other reading calls the same, then those that name its method, the ones no reader saw first. */
export function otherMentions(row: Row & { near?: string[] }, pack: Pack): Sentence[] {
  if (row.verdict !== "NOT_IN_PAPER") return [];
  const at = indexOf(pack);
  const code = row.lines.map((x) => at.line.get(x)!.code).join("\n");
  const names = NAMES.filter(([c]) => c.test(row.codeWords || code) && c.test(code)).map(([, p]) => p);
  const named = [...pack.left, ...pack.sentences].filter((s) => names.some((p) => p.test(s.text)));
  return [...new Set([...(row.near ?? []).map((x) => at.sentence.get(x)!), ...named])].filter((s) => !row.sentences.includes(s.id)).slice(0, 2);
}

// ── The answer and the report ──────────────────────────────────────────────────

/** The start of a long text, ended where no word or number is cut in two; "" when there is no such place. */
function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  for (let i = max; i > 0; i--) if (/\s/.test(s[i]!) || /[()[\]{}=<>|&~\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s[i - 1]!)) return `${s.slice(0, i).trimEnd()} …`;
  return "";
}
/** For the answer, which shows a cut word rather than nothing. */
const start = (s: string, max: number) => cut(s, max) || `${s.slice(0, max)}…`;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "a.R lines 3, 7-9; b.R line 2" */
function whereOf(lines: CodeLine[]): string {
  const files = new Map<string, number[]>();
  for (const l of lines) files.set(l.path, [...(files.get(l.path) ?? []), l.line]);
  return [...files]
    .map(([path, all]) => {
      const n = [...new Set(all)].sort((a, b) => a - b);
      const runs: string[] = [];
      for (let i = 0; i < n.length; ) {
        let j = i;
        while (n[j + 1] === n[j]! + 1) j++;
        runs.push(j > i ? `${n[i]}-${n[j]}` : `${n[i]}`);
        i = j + 1;
      }
      return `${path} line${n.length > 1 ? "s" : ""} ${runs.join(", ")}`;
    })
    .join("; ");
}

/** A code span whose backticks are longer than any run inside it. */
function span(s: string): string {
  const longest = Math.max(0, ...(s.match(/`+/g) ?? []).map((m) => m.length));
  return longest ? `${"`".repeat(longest + 1)} ${s} ${"`".repeat(longest + 1)}` : `\`${s}\``;
}

const quoteOf = (s: Sentence, max: number) => `${s.heading}: “${start(s.text, max)}”`;

/** Sorted as the answer lists them. */
function groupsOf(findings: Finding[]) {
  const sure = (v: Verdict, small = false) => findings.filter((f) => f.verdict === v && !f.doubts.length && f.small === small);
  return { different: sure("DIFFERENT"), extra: sure("NOT_IN_PAPER"), small: [...sure("DIFFERENT", true), ...sure("NOT_IN_PAPER", true)], check: findings.filter((f) => f.verdict === "UNCLEAR" || f.doubts.length), gone: [...sure("NOT_IN_CODE"), ...sure("NOT_IN_CODE", true)] };
}

/** Several facts of one sentence can be missing from the code; the sentence counts once. */
const sentencesOf = (findings: Finding[]) => [...new Set(findings.flatMap((f) => f.sentences))];
const headline = (g: ReturnType<typeof groupsOf>) =>
  `${count(g.different.length, "difference")} found between the code and the paper, ${count(g.extra.length, "step")} in the code that the paper does not describe${g.gone.length ? `, ${count(sentencesOf(g.gone).length, "described step")} not found in the code` : ""}${g.small.length ? `, ${count(g.small.length, "small point")}` : ""}${g.check.length ? `, ${count(g.check.length, "point")} to check yourself` : ""}.`;
const NO_PROOF = "A step not listed here is not a confirmed match.";
/** What the answer cannot show when one reading is missing. */
const MISSING: Record<Direction, string> = {
  code_to_paper: "The reading from the code to the paper gave no result that could be used, so steps that only the code has can be missing here.",
  paper_to_code: "The reading from the paper to the code gave no result that could be used, so steps that only the paper has can be missing here.",
};
const MAX_LISTED = 12;
const more = (all: unknown[]) => (all.length > MAX_LISTED ? ` and ${all.length - MAX_LISTED} more` : "");

/** What the answer cannot show when one reading stopped at the model's output limit. */
const CUT_OFF: Record<Direction, string> = {
  code_to_paper: "The reading from the code to the paper stopped at the model's output limit, so differences further down in the code can be missing here.",
  paper_to_code: "The reading from the paper to the code stopped at the model's output limit, so differences about later sentences can be missing here.",
};
const gaps = (state: ReadingState) => [...state.missing.map((d) => MISSING[d]), ...state.cutOff.map((d) => CUT_OFF[d])];
const leftOut = ({ dropped: n }: ReadingState) => (n ? [`${count(n, "row")} of the readings ${n === 1 ? "was" : "were"} left out because ${n === 1 ? "it" : "they"} could not be read or checked.`] : []);

export interface ReadingState {
  /** Rows that could not be read, or cite nothing the files hold. */
  dropped: number;
  missing: Direction[];
  cutOff: Direction[];
}

export function renderAnswer(merged: ReturnType<typeof mergeRows>, state: ReadingState, pack: Pack): string {
  const { line: byLine, sentence: byId } = indexOf(pack);
  const item = (f: Finding, i: number) => {
    const line = f.lines.length ? byLine.get(f.lines[0]!)! : null;
    return [
      `${i + 1}. ${line ? `${whereOf(f.lines.map((x) => byLine.get(x)!))}: ` : ""}${sentenceEnd(f.note || "See the quoted text")}${f.doubts.length ? ` Not certain: ${f.doubts.join("; ")}.` : ""}`,
      ...(line ? [`   Code${f.lines.length > 1 ? `, ${whereOf([line])}` : ""}: ${span(start(line.text.trim(), 160))}`] : []),
      ...f.sentences.slice(0, 2).map((x) => `   Paper, ${quoteOf(byId.get(x)!, 300)}`),
      ...otherMentions(f, pack).slice(0, 1).map((s) => `   A sentence that may cover it, ${quoteOf(s, 200)}`),
    ].join("\n");
  };
  const g = groupsOf(merged.findings);
  const gone = sentencesOf(g.gone);
  const part = (title: string, all: Finding[]) => (all.length ? [`**${title}**`, all.map(item).join("\n")] : []);
  const listedStmts = new Set<number>();
  const open = merged.open.filter((l) => !listedStmts.has(l.stmt) && listedStmts.add(l.stmt));
  const last = [
    `${count(merged.same.length, "step was", "steps were")} read as the same in both.`,
    ...(open.length ? [`Not compared: ${whereOf(open.slice(0, MAX_LISTED))}${more(open)}.`] : []),
    ...leftOut(state),
    `Quoted lines and sentences are copied from the files; the descriptions are a model's. ${NO_PROOF}`,
  ];
  return [
    headline(g),
    ...gaps(state),
    ...part("The code differs from the paper", g.different),
    ...part("In the code, not described in the paper", g.extra),
    ...part("Small: true as the model reads it, but no reported result should change by it", g.small),
    ...part("Less certain, check these yourself", g.check),
    ...(gone.length ? [`**Described, but not in the attached code** (it may have been done elsewhere): ${gone.slice(0, MAX_LISTED).map((x) => `“${start(byId.get(x)!.text, 120)}”`).join("; ")}${more(gone)}`] : []),
    last.join(" "),
  ].join("\n\n");
}

/** How many of a finding's lines its evidence quotes; the rationale names the others. */
const CITED = 3;

/** The same findings in the form of the page's report. It says all that the answer says of each, since the page folds the answer's list. Evidence strings have the forms the page links and checks: "path line N: code" and "Heading: “sentence”". */
export function reportOf(findings: Finding[], pack: Pack): PublishedReport {
  const { line: byLine, sentence: byId } = indexOf(pack);
  const g = groupsOf(findings);
  const statusOf = (f: Finding): ReportStatus => (f.verdict === "DIFFERENT" && !f.doubts.length ? "contradicted" : f.verdict === "NOT_IN_CODE" && !f.doubts.length ? "unverifiable" : "inconclusive");
  const cite = (l: CodeLine) => {
    const quote = cut(l.text.trim(), 300);
    return `${l.path} line ${l.line}${quote ? `: ${quote}` : ""}`;
  };
  const verdicts = [...g.different, ...g.extra, ...g.small, ...g.check, ...g.gone].map((f, i) => {
    const sentence = f.sentences.length ? byId.get(f.sentences[0]!)! : null;
    const line = f.lines.length ? byLine.get(f.lines[0]!)! : null;
    const gone = f.verdict === "NOT_IN_CODE";
    const why = f.note || (gone ? "No line of the attached code does this." : "See the quoted line.");
    return {
      claim_id: `C${i + 1}`,
      claim: f.verdict !== "NOT_IN_PAPER" && sentence ? start(sentence.text, 300) : `Step in the code: ${start(line!.text.trim(), 160)}`,
      status: statusOf(f),
      about: "code" as const,
      ...(f.verdict === "NOT_IN_PAPER" && !f.doubts.length && { extra: true as const }),
      ...(g.small.includes(f) && { small: true as const }),
      rationale: [
        why,
        ...(gone ? ["It may have been done elsewhere."] : []),
        ...(f.lines.length > CITED ? [`Other lines cited: ${whereOf(f.lines.slice(CITED).map((x) => byLine.get(x)!))}.`] : []),
        ...(f.doubts.length ? [`Not certain: ${f.doubts.join("; ")}.`] : f.verdict === "UNCLEAR" ? ["Not certain: check this one yourself."] : f.small ? ["Small: no reported result should change by it."] : []),
        ...otherMentions(f, pack).slice(0, 1).map((s) => `A sentence that may cover it, ${quoteOf(s, 200)}`),
      ].reduce((a, b) => `${sentenceEnd(a)} ${b}`),
      evidence: [...f.lines.slice(0, CITED).map((x) => cite(byLine.get(x)!)), ...f.sentences.slice(0, gone ? f.sentences.length : 2).map((x) => `${byId.get(x)!.heading}: “${cut(byId.get(x)!.text, 300)}”`)],
    };
  });
  return { title: "Code compared with the paper", summary: `${headline(g)} ${NO_PROOF}`, verdicts };
}

// ── The whole path from a reader's text to the answer ──────────────────────────

/** What one reader found. */
export interface Reading {
  rows: Row[];
  /** Rows that could not be read, or cite nothing the files hold. */
  dropped: number;
}

export function readRows(text: string, from: Direction, pack: Pack): Reading {
  const { rows, bad } = parseRows(text, from);
  const kept = rows.map((r) => checkRow(r, pack)).filter((r) => r !== null);
  return { rows: kept, dropped: bad.length + rows.length - kept.length };
}

export const DIRECTIONS: Direction[] = ["code_to_paper", "paper_to_code"];

export interface Comparison extends ReturnType<typeof mergeRows>, ReadingState {
  answer: string;
  report: PublishedReport;
}

/** Joins the readers' texts and prints the result; a text that is absent or has no usable row is named as missing, and one in `cut` as cut off. */
export function compareTexts(texts: Partial<Record<Direction, string>>, pack: Pack, cut: Direction[] = []): Comparison {
  const read = DIRECTIONS.map((d) => ({ d, ...readRows(texts[d] ?? "", d, pack) }));
  const missing = read.filter((x) => !x.rows.length).map((x) => x.d);
  const merged = mergeRows(read.flatMap((x) => x.rows), pack);
  const state: ReadingState = { dropped: read.reduce((n, x) => n + x.dropped, 0), missing, cutOff: DIRECTIONS.filter((d) => cut.includes(d) && !missing.includes(d)) };
  const report = reportOf(merged.findings, pack);
  return { ...merged, ...state, answer: renderAnswer(merged, state, pack), report: { ...report, summary: [report.summary, ...gaps(state), ...leftOut(state)].join(" ") } };
}
