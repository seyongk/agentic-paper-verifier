import type { PaperCodeFile } from "@apv/core/verifier";

/** Analysis code a pasted paper may carry, by file extension. Read in the browser; this site never uploads it. */
export const CODE_LANGUAGES: Record<string, string> = { py: "python", r: "r", rmd: "r", qmd: "quarto", jl: "julia", m: "matlab", do: "stata", sas: "sas", sps: "spss", stan: "stan" };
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

/** One file as attached code, or the note that says why it is not. */
async function readCodeFile(f: File): Promise<PaperCodeFile | string> {
  const language = languageOf(f.name);
  if (!language) return `${f.name} is not a code file this page reads.`;
  if (f.size > MAX_CODE_BYTES) return `${f.name} is larger than 100 KB.`;
  let text: string;
  try {
    // Fatal, so a CP949 or Latin-1 file is named rather than read with replacement characters.
    text = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer());
  } catch {
    return `${f.name} is not a UTF-8 text file.`;
  }
  if (text.includes("\u0000")) return `${f.name} is not a UTF-8 text file.`;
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
