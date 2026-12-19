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

/** The files attached after adding `files` to `have`, and a note for each file not added or replaced. A file with the name of one already attached replaces it. */
export async function readCodeFiles(files: File[], have: PaperCodeFile[]): Promise<{ code: PaperCodeFile[]; notes: string[] }> {
  const code = [...have];
  const notes: string[] = [];
  for (const f of files) {
    const language = languageOf(f.name);
    if (!language) {
      notes.push(`${f.name} is not a code file this page reads.`);
      continue;
    }
    if (f.size > MAX_CODE_BYTES) {
      notes.push(`${f.name} is larger than 100 KB.`);
      continue;
    }
    // Line numbers must match the editor's: Windows line ends and the final newline add no line.
    let text: string;
    try {
      // Fatal, so a CP949 or Latin-1 file is named rather than read with replacement characters.
      text = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer());
    } catch {
      notes.push(`${f.name} is not a UTF-8 text file.`);
      continue;
    }
    const content = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    const at = code.findIndex((c) => c.path === f.name);
    const others = code.filter((_, i) => i !== at).reduce((n, c) => n + bytes(c.content), 0);
    if (content.includes("\u0000")) notes.push(`${f.name} is not a UTF-8 text file.`);
    else if (at < 0 && code.length >= MAX_CODE_FILES) notes.push(`${f.name} was not added: at most ${MAX_CODE_FILES} files.`);
    else if (others + bytes(content) > MAX_CODE_BYTES) notes.push(`${f.name} was not added: attached code is limited to 100 KB in all.`);
    else if (at >= 0) {
      code[at] = { path: f.name, language, content };
      notes.push(`${f.name} replaced the attached file of the same name.`);
    } else code.push({ path: f.name, language, content });
  }
  return { code, notes };
}
