import type { PaperCodeFile } from "@apv/core/verifier";

/** Analysis code a pasted paper may carry, by file extension. Read in the browser; this site never uploads it. */
export const CODE_LANGUAGES: Record<string, string> = { py: "python", r: "r", rmd: "r", qmd: "quarto", jl: "julia", m: "matlab", do: "stata", sas: "sas", sps: "spss", stan: "stan", ipynb: "python" };
export const MAX_CODE_FILES = 5;
/**
 * Bytes of attached code in all. A live model reads a long file in 16,000-character parts, all
 * in one step once it has the first, so 100 KB fits the verifier's step budget; typical code also
 * fits a model's context, though 100 KB of very short lines numbers to far more characters.
 */
export const MAX_CODE_BYTES = 100_000;

const bytes = (text: string) => new TextEncoder().encode(text).length;

function languageOf(name: string): string | undefined {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return Object.hasOwn(CODE_LANGUAGES, ext) ? CODE_LANGUAGES[ext] : undefined;
}

export const isCodeFile = (name: string) => languageOf(name) !== undefined;

/** A notebook file with its outputs: only its cells count towards the limit. */
const MAX_NOTEBOOK_BYTES = 10_000_000;

/**
 * A Jupyter notebook as a plain script in Jupytext's percent format: each cell after a "# %%"
 * line, text cells as comments, outputs left out. Null when the file is not a notebook.
 */
function notebookScript(json: string): { language: string; content: string } | null {
  let nb: { cells?: unknown; metadata?: { kernelspec?: { language?: unknown }; language_info?: { name?: unknown } } } | null;
  try {
    nb = JSON.parse(json) as typeof nb;
  } catch {
    return null;
  }
  if (!Array.isArray(nb?.cells)) return null;
  const parts = (nb.cells as Array<{ cell_type?: unknown; source?: unknown } | null>).flatMap((cell) => {
    const source = Array.isArray(cell?.source) && cell.source.every((l) => typeof l === "string") ? cell.source.join("") : cell?.source;
    if (typeof source !== "string" || !source.trim()) return [];
    const text = source.replace(/\r\n?/g, "\n").trimEnd();
    if (cell?.cell_type === "code") return [`# %%\n${text}`];
    return cell?.cell_type === "markdown" ? [`# %% [markdown]\n${text.replace(/^/gm, "# ")}`] : [];
  });
  const language = nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language;
  return { language: typeof language === "string" && language ? language.toLowerCase() : "python", content: parts.join("\n\n") };
}

/** One file as attached code, or the note that says why it is not. */
async function readCodeFile(f: File): Promise<PaperCodeFile | string> {
  const language = languageOf(f.name);
  if (!language) return `${f.name} is not a code file this page reads.`;
  const notebook = /\.ipynb$/i.test(f.name);
  if (f.size > (notebook ? MAX_NOTEBOOK_BYTES : MAX_CODE_BYTES)) return `${f.name} is larger than ${notebook ? "10 MB" : "100 KB"}.`;
  let text: string;
  try {
    // Fatal, so a CP949 or Latin-1 file is named rather than read with replacement characters.
    text = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer());
  } catch {
    return `${f.name} is not a UTF-8 text file.`;
  }
  if (text.includes("\u0000")) return `${f.name} is not a UTF-8 text file.`;
  if (notebook) {
    const script = notebookScript(text);
    if (!script) return `${f.name} is not a Jupyter notebook this page can read.`;
    if (!script.content) return `${f.name} has no code or text cells.`;
    return bytes(script.content) > MAX_CODE_BYTES ? `${f.name} has more than 100 KB of code and text.` : { path: f.name, ...script };
  }
  // Line numbers must match the editor's: Windows line ends and the final newline add no line.
  return { path: f.name, language, content: text.replace(/\r\n?/g, "\n").replace(/\n$/, "") };
}

/**
 * The files attached after adding `files`, and a note for each file not added or replaced. A file
 * with the name of one already attached replaces it. `have` is asked once every file is read, so a
 * file removed or added meanwhile stays removed or added.
 */
export async function readCodeFiles(files: File[], have: () => PaperCodeFile[]): Promise<{ code: PaperCodeFile[]; notes: string[] }> {
  const read = await Promise.all(files.map(readCodeFile));
  const code = [...have()];
  const notes: string[] = [];
  for (const f of read) {
    if (typeof f === "string") {
      notes.push(f);
      continue;
    }
    const at = code.findIndex((c) => c.path === f.path);
    const others = code.filter((_, i) => i !== at).reduce((n, c) => n + bytes(c.content), 0);
    if (at < 0 && code.length >= MAX_CODE_FILES) notes.push(`${f.path} was not added: at most ${MAX_CODE_FILES} files.`);
    else if (others + bytes(f.content) > MAX_CODE_BYTES) notes.push(`${f.path} was not added: attached code is limited to 100 KB in all.`);
    else if (at >= 0) {
      code[at] = f;
      notes.push(`${f.path} replaced the attached file of the same name.`);
    } else code.push(f);
  }
  return { code, notes };
}

/**
 * Whether a change of the pasted text put another paper in its place, by typing, pasting or
 * opening a PDF: less than a fifth of the old text still stands at its start and end. Scripts
 * attached to the old text are then not the new paper's.
 */
export function isAnotherPaper(old: string, next: string): boolean {
  const a = old.trim();
  const b = next.trim();
  if (!a) return false;
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a[start] === b[start]) start++;
  let end = 0;
  while (end < most - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return start + end < a.length / 5;
}

/**
 * The scripts in the draft that go with an article opened by its number: those attached before any
 * text, also while the article was on its way. Next to a text they are that text's and stay there.
 */
export const scriptsForArticle = (draft: { text: string; code: PaperCodeFile[] }): PaperCodeFile[] => (draft.text.trim() ? [] : draft.code);
