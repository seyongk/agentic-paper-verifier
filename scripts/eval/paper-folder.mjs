// A paper with its analysis code from a folder {paper.txt, code/}, read as the page reads a pasted
// text and attached files, so a measurement and the page number the same lines and sentences.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { parsePlainTextPaper } from "../../packages/core/src/verifier/paper.ts";
import { readCodeFiles } from "../../apps/web/src/lib/code-files.ts";

export async function readPaperFolder(dir) {
  const paper = parsePlainTextPaper(await readFile(join(dir, "paper.txt"), "utf8"));
  const files = (await readdir(join(dir, "code"), { withFileTypes: true })).filter((f) => f.isFile()).map((f) => f.name).sort();
  const { code, notes } = await readCodeFiles(await Promise.all(files.map(async (name) => new File([await readFile(join(dir, "code", name))], name))), () => []);
  // The page leaves such a file out and says so; a measurement on half the code would not show it.
  if (notes.length || !code.length) throw new Error(`${dir}: ${notes.join(" ") || "no code file"}`);
  return { ...paper, code };
}
