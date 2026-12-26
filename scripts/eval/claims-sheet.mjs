// Writes one HTML file in which a person judges, one by one, the claims that nobody has checked: every
// difference that the answers state without a doubt and that is no planted change ("others" of score.mjs).
// The definitions are those the two judge models had. Their answers are not on the page, so that they do
// not lead the person. The file needs no network; it keeps the answers in the browser and gives them as JSON.
//
//   node scripts/eval/claims-sheet.mjs --details DETAILS.json --papers DIR --out FILE.html
//
// --details  what score.mjs wrote with --details
// --papers   folder with <paper>/{paper.txt, code/}, as the authors published them
//
//   node scripts/eval/claims-sheet.mjs --answers claims-answers.json      counts what the person answered
//
// The page holds findings about named papers: keep it outside the repository. Standard output has counts only.
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { parsePlainTextPaper } from "../../packages/core/src/verifier/paper.ts";
import { readCodeFiles } from "../../apps/web/src/lib/code-files.ts";

const fail = (message) => {
  console.error(message);
  process.exit(2);
};
let opt;
try {
  opt = parseArgs({ options: { details: { type: "string" }, papers: { type: "string" }, out: { type: "string" }, answers: { type: "string" } } }).values;
} catch (err) {
  fail(err.message);
}
if (opt.answers) {
  const all = JSON.parse(await readFile(opt.answers, "utf8"));
  if (new Set(all.map((c) => `${c.paper} ${c.n}`)).size !== all.length || all.some((c) => ![null, "confirmed", "false", "unclear"].includes(c.answer))) fail("The answers name a claim twice or hold an unknown answer.");
  for (const type of ["differs", "missing"]) {
    const of = (answer) => all.filter((c) => c.type === type && c.answer === answer).length;
    console.log(`${type}: ${of("confirmed")} confirmed, ${of("false")} false, ${of("unclear")} unclear, ${of(null)} not answered`);
  }
  process.exit();
}
if (!opt.details || !opt.papers || !opt.out) fail("Give --details FILE, --papers DIR and --out FILE.");
const root = resolve(import.meta.dirname, "../..");
if (relative(root, resolve(opt.out)).split(sep)[0] !== "..") fail("--out must be outside the repository: the page names papers.");

/** Every script, also one the page left out for its limit of 100 KB in all: it may settle a claim. */
async function scriptsOf(dir) {
  const read = [];
  for (const name of (await readdir(dir)).sort()) {
    const { code, notes } = await readCodeFiles([new File([await readFile(join(dir, name))], name)], () => []);
    if (!code.length) throw new Error(`${dir}/${name}: ${notes.join(" ")}`);
    read.push(...code);
  }
  return read;
}

const claims = [];
const papers = {};
let changed = 0;
for (const r of JSON.parse(await readFile(opt.details, "utf8"))) {
  const id = r.name.split(" ")[0];
  const sure = r.others.filter((o) => o.sure);
  if (!sure.length) continue;
  if (papers[id]) fail(`${id} has two results; give one run of each paper.`);
  const paper = parsePlainTextPaper(await readFile(join(opt.papers, id, "paper.txt"), "utf8"));
  const code = await scriptsOf(join(opt.papers, id, "code"));
  papers[id] = { title: paper.title, sections: paper.sections.map((s) => ({ heading: s.heading, text: s.text })), code: code.map((f) => ({ path: f.path, lines: f.content.split("\n") })) };
  sure.forEach((o, i) => {
    const lines = o.lines.map((l) => {
      const file = papers[id].code.find((f) => l.startsWith(`${f.path} line `));
      const n = file && Number(/^ line (\d+): /.exec(l.slice(file.path.length))?.[1]);
      if (!file?.lines[n - 1]) fail(`${id}: a claim cites a line that the scripts do not have.`);
      // The readers saw the script with the planted changes; this page shows the authors' own.
      const same = l === `${file.path} line ${n}: ${file.lines[n - 1].trim()}`;
      if (!same) changed++;
      return { path: file.path, line: n, ...(same ? {} : { changed: true }) };
    });
    claims.push({ paper: id, n: i + 1, type: o.verdict === "DIFFERENT" ? "differs" : "missing", claim: o.note, lines, sentences: o.sentences });
  });
}
if (!claims.length) fail("No claim to judge.");

const json = (x) => JSON.stringify(x).replaceAll("<", "\\u003c");
const css = await readFile(new URL("claims-sheet.css", import.meta.url), "utf8");
const js = await readFile(new URL("claims-sheet.page.js", import.meta.url), "utf8");
const hash = createHash("sha256").update(js).digest("base64");
const key = createHash("sha256").update(json({ claims, papers })).digest("hex").slice(0, 16);
await writeFile(
  opt.out,
  `<!doctype html>
<html lang="ko">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash}'">
<title>주장 확인표</title>
<style>${css}</style>
<main id="app"></main>
<script type="application/json" id="data">${json({ key, claims, papers })}</script>
<script>${js}</script>
</html>
`,
  { mode: 0o600 },
);
console.log(`${claims.length} claims in ${Object.keys(papers).length} papers: ${claims.filter((c) => c.type === "differs").length} differ, ${claims.filter((c) => c.type === "missing").length} not in the paper`);
if (changed) console.log(`${changed} cited lines read otherwise in the authors' own script (a planted change is near or on them)`);
