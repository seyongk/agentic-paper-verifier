// Counts how many recent open-access papers cite works that had already been retracted, and how
// well the site's own reference check (lookup_scholarly_record) finds them.
//
//   node scripts/eval/retracted-refs.mjs draw  --out DIR --seed STRING [--from --to --papers --metas]
//   node scripts/eval/retracted-refs.mjs draw  --out DIR --drand-time 2026-12-26T11:00:00Z
//   node scripts/eval/retracted-refs.mjs match --out DIR --rw retraction_watch.csv
//   node scripts/eval/retracted-refs.mjs tool  --out DIR      (one list query of OpenAlex a paper, 1,000 a day are free)
//   node scripts/eval/retracted-refs.mjs compare --out DIR
//
// --rw   the CSV of https://gitlab.com/crossref/retraction-watch-data at a commit you note down
// --out  folder outside the repository: it says which papers cite retracted works
//
// Standard output has counts only. The rules are in docs/eval/retracted-references.md. Every step
// can be repeated: finished papers are kept. Exit: 0 done, 1 not finished (run it again), 2 usage.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createVerifierActions } from "../../packages/core/src/verifier/index.ts";

process.umask(0o077);
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const AGENT = "retracted-refs/1.0";
const EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
const EFETCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi";
const OPENALEX = "https://api.openalex.org";
/** A paper with fewer references that carry a DOI or a PubMed number is passed over. */
const MIN_REFERENCES = 10;
const BATCH = 10;
/** The site's check is asked for this many papers of each list, in the order of the draw, and for every paper with a hit. */
const CHECKED = 250;

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    seed: { type: "string" },
    "drand-time": { type: "string" },
    rw: { type: "string" },
    from: { type: "string", default: "2026-09-01" },
    to: { type: "string", default: "2026-10-31" },
    papers: { type: "string", default: "2000" },
    metas: { type: "string", default: "1000" },
  },
});
const fail = (message, code = 2) => {
  console.error(message);
  process.exit(code);
};
const [step] = positionals;
if (!["draw", "match", "tool", "compare"].includes(step) || !opt.out) fail("usage: retracted-refs.mjs draw|match|tool|compare --out DIR …");
const OUT = resolve(opt.out);
if (!relative(REPO, OUT).startsWith("..")) fail("--out must be outside the repository");
const PAPERS = join(OUT, "papers");
const TOOL = join(OUT, "tool");
await mkdir(PAPERS, { recursive: true });
await mkdir(TOOL, { recursive: true });

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
async function save(path, value) {
  await writeFile(`${path}.part`, JSON.stringify(value, null, 1));
  await rename(`${path}.part`, path);
}
async function get(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(120_000) });
      if ((res.status < 500 && res.status !== 429) || attempt === 6) return res;
      await res.body?.cancel();
    } catch (error) {
      if (attempt === 6) throw error;
    }
    await sleep(attempt * 5_000);
  }
}

// ---------- draw ----------

const FRAME = `OPEN_ACCESS:y AND IN_EPMC:y AND SRC:MED AND LANG:eng AND FIRST_PDATE:[${opt.from} TO ${opt.to}]`;
const LISTS = {
  papers: `${FRAME} AND PUB_TYPE:"Journal Article" NOT TITLE:"meta-analysis"`,
  metas: `${FRAME} AND TITLE:"meta-analysis"`,
};

async function search(query) {
  const found = new Map();
  for (let cursor = "*"; ; ) {
    const res = await get(`${EPMC}?${new URLSearchParams({ query, format: "json", resultType: "lite", pageSize: "1000", cursorMark: cursor })}`);
    if (!res.ok) throw new Error(`Europe PMC search answered ${res.status}`);
    const data = await res.json();
    for (const hit of data.resultList?.result ?? [])
      if (/^PMC\d+$/.test(hit.pmcid ?? "")) found.set(hit.pmcid, { pmcid: hit.pmcid, doi: hit.doi ?? null, published: hit.firstPublicationDate });
    if (!data.nextCursorMark || data.nextCursorMark === cursor) return [...found.values()];
    cursor = data.nextCursorMark;
  }
}

async function drandSeed(time) {
  const seconds = Math.floor(Date.parse(time) / 1000);
  if (!Number.isFinite(seconds) || seconds * 1000 > Date.now()) fail("--drand-time is not a past time");
  const round = Math.floor((seconds - 1595431050) / 30) + 1;
  const res = await get(`https://api.drand.sh/public/${round}`);
  const { randomness } = res.ok ? await res.json() : {};
  if (!/^[0-9a-f]{64}$/.test(randomness ?? "")) throw new Error(`drand round ${round} is not available`);
  return { seed: randomness, round };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const text = (xml) =>
  xml
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENTITIES[e])
    .replace(/\s+/g, " ")
    .trim();
const cleanDoi = (doi) => doi.toLowerCase().replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "").replace(/[\s.,;]+$/, "");
const DOI = /10\.\d{4,9}\/[^\s<>"]+/i;

/** The references as the paper's own XML prints them. */
function references(xml) {
  return [...xml.matchAll(/<ref[ >][\s\S]*?<\/ref>/g)].flatMap(([ref]) => {
    // One <ref> can hold several works (1a, 1b); each citation element is one.
    const parts = [...ref.matchAll(/<(mixed-citation|element-citation|nlm-citation|citation)[ >][\s\S]*?<\/\1>/g)].map((m) => m[0]);
    return (parts.length ? parts : [ref]).map((part) => {
      const tagged = /<pub-id[^>]*pub-id-type="doi"[^>]*>([\s\S]*?)<\/pub-id>/.exec(part)?.[1];
      const printed = tagged ? text(tagged) : (DOI.exec(text(part))?.[0] ?? null);
      const pmid = /<pub-id[^>]*pub-id-type="pmid"[^>]*>\s*(\d+)\s*<\/pub-id>/.exec(part)?.[1] ?? null;
      const title = /<article-title[^>]*>([\s\S]*?)<\/article-title>/.exec(part)?.[1];
      return { doi: printed && DOI.test(printed) ? cleanDoi(printed) : null, pmid, title: title ? text(title) : null, text: text(part).slice(0, 1000) };
    });
  });
}

/** A date with a part missing counts as its first day, the earliest it can mean. */
function received(xml) {
  const date = /<date[^>]*date-type="received"[^>]*>([\s\S]*?)<\/date>/.exec(xml)?.[1];
  const part = (name) => /\d+/.exec(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(date ?? "")?.[1] ?? "")?.[0];
  if (!part("year")) return null;
  return `${part("year")}-${(part("month") ?? "1").padStart(2, "0")}-${(part("day") ?? "1").padStart(2, "0")}`;
}

async function draw() {
  if (!opt.seed === !opt["drand-time"]) fail("give either --seed or --drand-time");
  const statePath = join(OUT, "draw.json");
  if (!existsSync(statePath)) {
    const random = opt.seed ? { seed: opt.seed } : await drandSeed(opt["drand-time"]);
    const state = { ...random, drandTime: opt["drand-time"] ?? null, from: opt.from, to: opt.to, wanted: { papers: Number(opt.papers), metas: Number(opt.metas) }, lists: {} };
    for (const [name, query] of Object.entries(LISTS)) {
      const list = (await search(query)).map((p) => ({ ...p, order: sha256(`${random.seed}:${p.pmcid}`) }));
      list.sort((a, b) => (a.order < b.order ? -1 : 1));
      // Enough of the ordered list to fill the sample; the rest is never looked at.
      state.lists[name] = { found: list.length, order: list.slice(0, state.wanted[name] * 4), tested: 0, accepted: [], passed: { text: 0, few: 0, doi: 0 } };
      console.log(`${name}: ${list.length} in the list`);
    }
    await save(statePath, state);
  }
  const state = await readJson(statePath);
  for (const [name, list] of Object.entries(state.lists)) {
    while (list.accepted.length < state.wanted[name] && list.tested < list.order.length) {
      const batch = list.order.slice(list.tested, list.tested + BATCH);
      const res = await get(`${EFETCH}?db=pmc&retmode=xml&id=${batch.map((p) => p.pmcid.slice(3)).join(",")}`);
      if (!res.ok) throw new Error(`NCBI answered ${res.status}`);
      const articles = new Map();
      for (const [xml] of (await res.text()).matchAll(/<article[ >][\s\S]*?<\/article>/g)) {
        const id = /<article-id[^>]*pub-id-type="pmc(?:id|aid)?"[^>]*>(?:PMC)?(\d+)</.exec(xml)?.[1];
        if (id) articles.set(`PMC${id}`, xml);
      }
      for (const paper of batch) {
        if (list.accepted.length === state.wanted[name]) break;
        list.tested += 1;
        const xml = articles.get(paper.pmcid);
        const refs = xml ? references(xml) : [];
        if (!refs.length) list.passed.text += 1;
        else if (refs.filter((r) => r.doi || r.pmid).length < MIN_REFERENCES) list.passed.few += 1;
        else if (!paper.doi) list.passed.doi += 1;
        else {
          await save(join(PAPERS, `${paper.pmcid}.json`), { ...paper, list: name, received: received(xml), references: refs });
          list.accepted.push(paper.pmcid);
        }
      }
      await save(statePath, state);
      await sleep(500);
    }
    console.log(`${name}: ${list.accepted.length} of ${state.wanted[name]} accepted, ${list.tested} tested, passed over ${JSON.stringify(list.passed)}`);
  }
}

// ---------- match ----------

/** Rows of a CSV with quoted fields. */
function* csv(source) {
  let row = [], field = "", quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (source[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field.replace(/\r$/, "")); yield row; row = []; field = ""; }
    else field += c;
  }
  if (field || row.length) yield [...row, field];
}
const isoDate = (us) => {
  const [, m, d, y] = /^(\d+)\/(\d+)\/(\d{4})/.exec(us) ?? [];
  return y ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : null;
};

/** What Retraction Watch says about a DOI or a PubMed number: the first retraction, unless the work was reinstated later. */
async function retractionWatch(path) {
  const rows = csv(await readFile(path, "utf8"));
  const names = rows.next().value;
  const at = (row, name) => row[names.indexOf(name)] ?? "";
  const byDoi = new Map(), byPmid = new Map();
  for (const row of rows) {
    const doi = cleanDoi(at(row, "OriginalPaperDOI")), pmid = at(row, "OriginalPaperPubMedID").trim();
    const entry = { title: at(row, "Title"), nature: at(row, "RetractionNature"), date: isoDate(at(row, "RetractionDate")), doi: DOI.test(doi) ? doi : null, reason: at(row, "Reason") };
    for (const [map, key] of [[byDoi, entry.doi], [byPmid, /^[1-9]\d*$/.test(pmid) ? pmid : null]])
      if (key) map.set(key, [...(map.get(key) ?? []), entry]);
  }
  const settle = (entries = []) => {
    const retractions = entries.filter((e) => e.nature === "Retraction" && e.date).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!retractions.length) return null;
    return entries.some((e) => e.nature === "Reinstatement" && e.date >= retractions.at(-1).date) ? null : retractions[0];
  };
  return { rows: byDoi.size, find: (ref) => settle(byDoi.get(ref.doi)) ?? settle(byPmid.get(ref.pmid)), any: (doi) => byDoi.get(doi) ?? [] };
}

const words = (t) => new Set((t ?? "").normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
/** Whether the printed reference is the work of the record: most words of the record's title are in it. */
function sameWork(ref, record) {
  const want = words(record.title), have = words(ref.text);
  return want.size ? [...want].filter((w) => have.has(w)).length / want.size >= 0.6 : true;
}

const papersOf = async () => {
  const state = await readJson(join(OUT, "draw.json"));
  return Promise.all(Object.values(state.lists).flatMap((l) => l.accepted).map((id) => readJson(join(PAPERS, `${id}.json`))));
};
/** Wilson 95% interval. */
function share(k, n) {
  if (!n) return "0 of 0";
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, mid = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return `${k} of ${n} (${(100 * p).toFixed(1)}%, ${(100 * Math.max(0, mid - half)).toFixed(1)}–${(100 * (mid + half)).toFixed(1)}%)`;
}

async function match() {
  if (!opt.rw) fail("--rw is required");
  const watch = await retractionWatch(opt.rw);
  const papers = await papersOf();
  const result = {};
  for (const paper of papers) {
    const seen = new Set();
    result[paper.pmcid] = paper.references.flatMap((ref) => {
      const record = watch.find(ref);
      if (!record) return [];
      const key = record.doi ?? ref.pmid;
      if (seen.has(key)) return [];
      seen.add(key);
      const start = paper.received ?? paper.published;
      return [{
        doi: ref.doi, rw_doi: record.doi, pmid: ref.pmid, retracted: record.date, reason: record.reason,
        same_work: sameWork(ref, record), rw_title: record.title, printed: ref.text,
        when: record.date < start ? "before" : record.date < paper.published ? "during" : "after",
        says_so: /\bretract|\bwithdrawn\b/i.test(ref.text),
      }];
    });
  }
  await save(join(OUT, "match.json"), { rw_sha256: sha256(await readFile(opt.rw)), papers: result });
  for (const list of ["papers", "metas"]) {
    const of = papers.filter((p) => p.list === list);
    const hits = (test) => of.filter((p) => result[p.pmcid].some((r) => r.same_work && test(r))).length;
    const refs = of.flatMap((p) => p.references);
    const found = of.flatMap((p) => result[p.pmcid]);
    console.log(`\n${list}: ${of.length} papers, ${refs.length} references, ${refs.filter((r) => r.doi || r.pmid).length} with a DOI or PubMed number, ${of.filter((p) => p.received).length} papers with a received date`);
    console.log(`  cite a retracted work:                          ${share(hits(() => true), of.length)}`);
    console.log(`  … retracted before the paper was received:      ${share(hits((r) => r.when === "before"), of.length)}`);
    console.log(`  … and the reference does not say so:            ${share(hits((r) => r.when === "before" && !r.says_so), of.length)}`);
    console.log(`  … retracted a year or more before:              ${share(of.filter((p) => result[p.pmcid].some((r) => r.same_work && Date.parse(p.received ?? p.published) - Date.parse(r.retracted) >= 365 * 86_400_000)).length, of.length)}`);
    console.log(`  retracted works cited: ${found.filter((r) => r.same_work).length} (${["before", "during", "after"].map((w) => `${w} ${found.filter((r) => r.same_work && r.when === w).length}`).join(", ")}); DOI or number of another work: ${found.filter((r) => !r.same_work).length}`);
  }
}

// ---------- the site's own check ----------

const lookup = () => {
  const action = createVerifierActions({ origin: "https://bench.invalid", fetch: (url, init) => fetch(url, { signal: init?.signal, headers: { "User-Agent": AGENT } }), getPaper: () => null, onReport: () => {} }).find((a) => a.name === "lookup_scholarly_record");
  return (doi) => action.handler({ doi }, { signal: AbortSignal.timeout(60_000), slyData: {} });
};

/** The papers the site's check is asked about: `drawn` are the first of each list, whatever they cite. */
async function checked() {
  const { papers: truth } = await readJson(join(OUT, "match.json"));
  const papers = await papersOf();
  return ["papers", "metas"].flatMap((list) =>
    papers.filter((p) => p.list === list).flatMap((paper, i) => {
      const watch = truth[paper.pmcid].filter((r) => r.same_work);
      return i < CHECKED || watch.length ? [{ ...paper, watch, drawn: i < CHECKED }] : [];
    }),
  );
}

async function tool() {
  const ask = lookup();
  let left = 0;
  for (const paper of await checked()) {
    const path = join(TOOL, `${paper.pmcid}.json`);
    if (existsSync(path)) continue;
    const answer = await ask(paper.doi).catch((error) => ({ outcome: "failed", data: String(error) }));
    // An answer that OpenAlex did not give (limit, outage) is asked again on the next run.
    if (answer.outcome !== "succeeded" || answer.data.references?.note) {
      left += 1;
      if (/429/.test(JSON.stringify(answer.data))) break;
      continue;
    }
    await save(path, answer.data);
    await sleep(150);
  }
  console.log(`${(await readdir(TOOL)).filter((f) => f.endsWith(".json")).length} papers answered${left ? "; run it again for the others" : ""}`);
  if (left) process.exitCode = 1;
}

async function compare() {
  const papers = await checked();
  const details = [];
  for (const list of ["papers", "metas"]) {
    const rows = await Promise.all(papers.filter((p) => p.list === list).map(async (paper) => {
      const answer = await readJson(join(TOOL, `${paper.pmcid}.json`));
      const marked = answer.references?.retracted ?? [];
      const same = (r, m) => m.doi && [r.doi, r.rw_doi].includes(m.doi.toLowerCase());
      return {
        ...paper, answer, marked,
        missed: paper.watch.filter((r) => !marked.some((m) => same(r, m))),
        extra: marked.filter((m) => !paper.watch.some((r) => same(r, m))),
      };
    }));
    for (const r of rows)
      if (r.missed.length || r.extra.length) details.push({ pmcid: r.pmcid, doi: r.doi, drawn: r.drawn, listed: r.answer.references?.listed ?? null, printed: r.references.length, missed: r.missed, extra: r.extra });
    const cites = rows.filter((r) => r.watch.length), drawn = rows.filter((r) => r.drawn), clear = drawn.filter((r) => !r.watch.length);
    const works = cites.flatMap((r) => r.watch).length;
    console.log(`\n${list}`);
    console.log(`  all ${cites.length} papers that cite a retracted work: the check names every one of them for ${cites.filter((r) => !r.missed.length).length}, some for ${cites.filter((r) => r.missed.length && r.missed.length < r.watch.length).length}, none for ${cites.filter((r) => r.missed.length === r.watch.length).length}`);
    console.log(`  the check finds the paper: ${share(cites.filter((r) => r.missed.length < r.watch.length).length, cites.length)}; works: ${works - cites.flatMap((r) => r.missed).length} of ${works}`);
    console.log(`  first ${drawn.length} papers: OpenAlex has a record of ${drawn.filter((r) => r.answer.found).length} and lists references for ${drawn.filter((r) => r.answer.references).length} (${drawn.reduce((n, r) => n + (r.answer.references?.listed ?? 0), 0)} listed, ${drawn.reduce((n, r) => n + r.references.length, 0)} printed)`);
    console.log(`  of the ${clear.length} without a retracted reference, the check names one for ${clear.filter((r) => r.marked.length).length}`);
  }
  await save(join(OUT, "compare.json"), details);
}

await { draw, match, tool, compare }[step]();
