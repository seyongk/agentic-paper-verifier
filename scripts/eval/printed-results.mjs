// Counts how many printed results of new open-access papers the page's keyless check can recompute,
// in the text and in the tables, and how many do not fit.
//
//   node scripts/eval/printed-results.mjs draw   --out DIR --drand-time 2026-12-26T16:00:00Z [--papers 300] [--not PMC1,PMC2]
//   node scripts/eval/printed-results.mjs count  --out DIR
//   node scripts/eval/printed-results.mjs sample --out DIR [--size 100]
//   node scripts/eval/printed-results.mjs statcheck --out DIR
//
// --out     folder outside the repository: it says which papers print numbers that do not fit
// --not     papers left out of the draw, such as those of another test that is still running
//
// `count` runs the page's own rule-based check on each paper (apps/web/src/lib/batch.ts) with every
// contact declined, writes the results that do not fit to DIR/misfits.json and prints counts only.
// `sample` writes table results drawn at random beside the table's own XML to DIR/sample.json, for a
// reader who checks that they were put together as printed. `statcheck` writes the text of each paper,
// without its tables, to DIR/text; once scripts/eval/statcheck.R has read them into DIR/statcheck.csv,
// it says which test results both read. The rules are in docs/eval/printed-results.md.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CodedToolSandbox, loadNetwork, loadSite } from "../../packages/core/src/index.ts";
import { findReportedNumbers, parseJats, VERIFIER_ACTIONS } from "../../packages/core/src/verifier/index.ts";
import { checkOne } from "../../apps/web/src/lib/batch.ts";

process.umask(0o077);
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const AGENT = "printed-results/1.0";
const EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
const EFETCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi";
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    "drand-time": { type: "string" },
    papers: { type: "string", default: "300" },
    not: { type: "string", default: "" },
    size: { type: "string", default: "100" },
    from: { type: "string", default: "2026-09-01" },
    to: { type: "string", default: "2026-10-31" },
  },
});
const fail = (message, code = 2) => {
  console.error(message);
  process.exit(code);
};
const [step] = positionals;
if (!["draw", "count", "sample", "statcheck"].includes(step) || !opt.out) fail("usage: printed-results.mjs draw|count|sample|statcheck --out DIR …");
const OUT = resolve(opt.out);
if (!relative(REPO, OUT).startsWith("..")) fail("--out must be outside the repository");
await mkdir(join(OUT, "xml"), { recursive: true });

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const save = (name, value) => writeFile(join(OUT, name), JSON.stringify(value, null, 1));
async function get(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(120_000) });
      if (res.ok) return res;
      await res.body?.cancel();
      if (attempt === 6 || (res.status < 500 && res.status !== 429)) throw new Error(`${new URL(url).host} answered ${res.status}`);
    } catch (error) {
      if (attempt === 6) throw error;
    }
    await new Promise((done) => setTimeout(done, attempt * 5_000));
  }
}

const QUERY = `OPEN_ACCESS:y AND IN_EPMC:y AND SRC:MED AND LANG:eng AND PUB_TYPE:"Journal Article" AND FIRST_PDATE:[${opt.from} TO ${opt.to}] AND ("t-test" OR "ANOVA" OR "chi-square" OR "odds ratio" OR "hazard ratio")`;

async function draw() {
  const seconds = Math.floor(Date.parse(opt["drand-time"] ?? "") / 1000);
  if (!Number.isFinite(seconds) || seconds * 1000 > Date.now()) fail("--drand-time must be a past time");
  if (!existsSync(join(OUT, "draw.json"))) {
    const round = Math.floor((seconds - 1595431050) / 30) + 1;
    const { randomness } = await (await get(`https://api.drand.sh/public/${round}`)).json();
    const found = new Set();
    for (let cursor = "*"; ; ) {
      const data = await (await get(`${EPMC}?${new URLSearchParams({ query: QUERY, format: "json", resultType: "lite", pageSize: "1000", cursorMark: cursor })}`)).json();
      for (const hit of data.resultList?.result ?? []) if (/^PMC\d+$/.test(hit.pmcid ?? "")) found.add(hit.pmcid);
      if (!data.nextCursorMark || data.nextCursorMark === cursor) break;
      cursor = data.nextCursorMark;
    }
    const not = new Set(opt.not.split(",").filter(Boolean));
    const order = [...found].filter((id) => !not.has(id)).map((id) => [sha256(`${randomness}:${id}`), id]).sort().map((x) => x[1]);
    await save("draw.json", { round, listed: found.size, order: order.slice(0, Number(opt.papers) * 3), papers: [], passed: 0 });
  }
  const state = await readJson(join(OUT, "draw.json"));
  for (const id of state.order.slice(state.papers.length + state.passed)) {
    if (state.papers.length >= Number(opt.papers)) break;
    const xml = await (await get(`${EFETCH}?db=pmc&id=${id.slice(3)}`)).text();
    try {
      parseJats(xml);
      await writeFile(join(OUT, "xml", `${id}.xml`), xml);
      state.papers.push(id);
    } catch {
      // PubMed Central gives no body text for some articles.
      state.passed += 1;
    }
    await save("draw.json", state);
    await new Promise((done) => setTimeout(done, 400));
  }
  console.log(`drand round ${state.round}; listed ${state.listed}; drawn ${state.papers.length}; passed over ${state.passed}`);
}

const ROOT = join(REPO, "apps/web/public/");
const SITE = "http://localhost:5173/";
const siteFetch = async (input) => {
  const name = String(input).replace(SITE, "");
  if (name === "links.json") return new Response(JSON.stringify({ version: 1, networks: {} }));
  if (["agent-manifest.json", "paper_verifier.network.json", "verifier-tools.js"].includes(name)) return new Response(await readFile(ROOT + name, "utf8"));
  return new Response("not found", { status: 404 });
};
const executor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    return JSON.parse(JSON.stringify(new mod[job.className.split(".").pop()]().invoke(job.args)));
  },
};

const isResult = (x) => x.kind === "test" || x.kind === "ratio";
const paperOf = async (id) => parseJats(await readFile(join(OUT, "xml", `${id}.xml`), "utf8")).paper;

async function count() {
  const { papers } = await readJson(join(OUT, "draw.json"));
  const network = await loadNetwork(await loadSite(SITE, siteFetch), "paper_verifier", { fetch: siteFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const total = { papers: papers.length, withTables: 0, textOnly: 0, tablesOnly: 0, both: 0, found: { text: 0, table: 0 }, notChecked: 0, checked: { text: {}, table: {} }, papersWithMisfit: { text: 0, table: 0 } };
  const misfits = [];
  for (const id of papers) {
    const paper = await paperOf(id);
    const tables = new Set(paper.sections.filter((s) => s.kind === "table").map((s) => s.heading));
    if (tables.size) total.withTables += 1;
    const found = { text: 0, table: 0 };
    for (const s of paper.sections) found[s.kind === "table" ? "table" : "text"] += findReportedNumbers(s.text).filter(isResult).length;
    total.found.text += found.text;
    total.found.table += found.table;
    if (found.text && found.table) total.both += 1;
    else if (found.text) total.textOnly += 1;
    else if (found.table) total.tablesOnly += 1;
    else continue;
    const report = await checkOne(paper, { network, codedTools: new CodedToolSandbox(executor, { fetch: siteFetch }), pageOrigin: SITE.slice(0, -1) });
    const bad = { text: false, table: false };
    let checked = 0;
    for (const v of report.verdicts) {
      const x = v.checks && findReportedNumbers(v.checks)[0];
      if (!x || !isResult(x)) continue;
      checked += 1;
      const where = tables.has(v.evidence[0].slice(0, v.evidence[0].indexOf(": “"))) ? "table" : "text";
      const key = `${x.kind === "test" ? x.test : "ratio"} ${v.status}`;
      total.checked[where][key] = (total.checked[where][key] ?? 0) + 1;
      if (v.status === "contradicted") bad[where] = true;
      if (v.status !== "supported") misfits.push({ id, where, status: v.status, claim: v.claim, rationale: v.rationale, evidence: v.evidence });
    }
    total.notChecked += found.text + found.table - checked;
    for (const where of ["text", "table"]) if (bad[where]) total.papersWithMisfit[where] += 1;
  }
  await save("misfits.json", misfits);
  console.log(JSON.stringify(total, null, 1));
}

async function sample() {
  const { papers, round } = await readJson(join(OUT, "draw.json"));
  const all = [];
  const plain = (x) => x.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().replace(/[.:]$/, "");
  for (const id of papers) {
    const xml = await readFile(join(OUT, "xml", `${id}.xml`), "utf8");
    const wraps = [...xml.matchAll(/<table-wrap[ >][\s\S]*?<\/table-wrap>/g)].map((m) => ({ label: plain(/<label>([\s\S]*?)<\/label>/.exec(m[0])?.[1] ?? "") || "Table", xml: m[0] }));
    for (const s of parseJats(xml).paper.sections.filter((x) => x.kind === "table"))
      for (const x of findReportedNumbers(s.text).filter(isResult)) {
        const from = s.text.lastIndexOf("\n\n", x.index) + 2;
        all.push({ id, table: s.heading, xml: wraps.filter((w) => w.label === s.heading).map((w) => w.xml), row: s.text.slice(from, s.text.indexOf("\n\n", x.index) >>> 0), result: x.text });
      }
  }
  const drawn = all.map((x, i) => [sha256(`${round}:${i}`), x]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, Number(opt.size)).map((x) => x[1]);
  await save("sample.json", drawn);
  console.log(`${drawn.length} of ${all.length} table results, from ${new Set(drawn.map((x) => x.id)).size} papers`);
}

async function statcheck() {
  const { papers } = await readJson(join(OUT, "draw.json"));
  await mkdir(join(OUT, "text"), { recursive: true });
  const ours = [];
  for (const id of papers) {
    const text = (await paperOf(id)).sections.filter((s) => s.kind !== "table").map((s) => s.text);
    await writeFile(join(OUT, "text", `${id}.txt`), text.join("\n\n"));
    for (const x of text.flatMap(findReportedNumbers)) if (x.kind === "test") ours.push({ id, value: Math.abs(Number(x.value)) });
  }
  if (!existsSync(join(OUT, "statcheck.csv"))) return console.log(`${papers.length} texts written; now run scripts/eval/statcheck.R ${OUT}, then this step again`);
  // The R script writes three columns without commas in them: paper, statistic, whether statcheck flags it.
  const theirs = (await readFile(join(OUT, "statcheck.csv"), "utf8")).trim().split("\n").slice(1).map((line) => line.split(","));
  let both = 0;
  for (const [id, value] of theirs) {
    const i = ours.findIndex((x) => x.id === id && Math.abs(x.value - Math.abs(Number(value))) < 1e-9);
    if (i >= 0) (both += 1), ours.splice(i, 1);
  }
  console.log(JSON.stringify({ statcheck: theirs.length, flagged: theirs.filter((x) => x[2] === "TRUE").length, both, onlyStatcheck: theirs.length - both, onlyOurs: ours.length }));
}

await { draw, count, sample, statcheck }[step]();
