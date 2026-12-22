// Draws papers with public analysis scripts, in an order nobody can choose, for measuring a
// system that compares a paper with its code.
//
//   node scripts/eval/draw-papers.mjs --out DIR --seed STRING --exclude FILE --count 4
//   node scripts/eval/draw-papers.mjs --out DIR --drand-time 2026-12-23T23:00:00Z --exclude FILE \
//     --count 24 --batch 12 --max-r-only 9
//   node scripts/eval/draw-papers.mjs --out DIR ... --reject PMC123=sites   (after a person read it)
//
// --from/--to       publication window (default 2026-10-16 to 2026-12-15). If the list runs out, run
//                   again with a later --to: new papers go after the old list, same seed.
// --exclude         text file with one sha256(PMCID) per line; matching papers get the code `known`.
// --max-minutes     stop (exit 3) before waiting past this time; run the same command to go on.
// --max-walk        OSF requests spent on one OSF project before it counts as too large (default 40).
// OSF_TOKEN         optional, read from the environment only.
//
// Output, mode 600/700: DIR/<PMCID>/{paper.txt,code/}, DIR/.draw/log.jsonl (one line per tested paper:
// rank, code, detail) and DIR/.draw/draw.json (seed, order, accepted papers, batches, file hashes).
// Standard output has counts and codes only, so that whoever changes the system can read it.
//
// Rejection codes: known, text, osf, private, scripts, same; `sites` comes from --reject.
// Rules the protocol leaves open, settled here: files are counted when their own size is in range
// (others are listed in the log); a paper with several OSF projects uses the first that passes,
// projects cited only in the reference list last; a notebook is measured after its outputs are removed,
// and saved as a plain script in the percent format of Jupytext, which is what a person would paste.
//
// Downloaded files are untrusted data. This script writes them without the execute bit and under
// cleaned names, and never runs, imports or unpacks them. Whoever uses them must do the same.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

process.umask(0o077);
const { values: opt } = parseArgs({
  options: {
    out: { type: "string" },
    seed: { type: "string" },
    "drand-time": { type: "string" },
    exclude: { type: "string" },
    count: { type: "string", default: "4" },
    batch: { type: "string" },
    "max-r-only": { type: "string" },
    from: { type: "string", default: "2026-10-16" },
    to: { type: "string", default: "2026-12-15" },
    reject: { type: "string", multiple: true, default: [] },
    "max-minutes": { type: "string", default: "100000" },
    "max-walk": { type: "string", default: "40" },
  },
});
const fail = (message) => {
  console.error(message);
  process.exit(2);
};
const positive = (name) => {
  const n = Number(opt[name]);
  if (!Number.isInteger(n) || n < 1) fail(`--${name} must be a positive integer`);
  return n;
};
if (!opt.out || !opt.exclude) fail("--out and --exclude are required");
if (!opt.seed === !opt["drand-time"]) fail("give either --seed or --drand-time");
for (const d of [opt.from, opt.to]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) fail("dates are YYYY-MM-DD");
const count = positive("count");
const batchSize = opt.batch ? positive("batch") : count;
const maxROnly = opt["max-r-only"] ? positive("max-r-only") : batchSize;
const maxWalk = positive("max-walk");
const stopAt = Date.now() + positive("max-minutes") * 60_000;

const AGENT = "draw-papers/1.0 (research script)";
const EPMC = "https://www.ebi.ac.uk/europepmc/webservices/rest";
const OSF = "https://api.osf.io/v2";
const HOUR = 3_600_000;
const OSF_PER_HOUR = process.env.OSF_TOKEN ? 5000 : 95; // the limits are 10,000 a day and 100 an hour
const MIN_BYTES = 2_000;
const MAX_BYTES = 60_000;
const MAX_NOTEBOOK_BYTES = 30_000_000;
const SCRIPT = /\.(r|rmd|qmd|py|ipynb|m)$/i;
const R_SCRIPT = /\.(r|rmd|qmd)$/i;

const out = resolve(opt.out);
const stateDir = join(out, ".draw");
const statePath = join(stateDir, "draw.json");
const logPath = join(stateDir, "log.jsonl");
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const day = (iso, plus) => new Date(Date.parse(iso) + plus * 86_400_000).toISOString().slice(0, 10);

// ---------- network ----------

async function get(url, headers = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": AGENT, ...headers },
        signal: AbortSignal.timeout(120_000),
      });
      if (res.status < 500 || attempt === 5) return res;
      await res.body?.cancel();
    } catch (error) {
      if (attempt === 5) throw error;
    }
    await sleep(attempt * 5_000);
  }
}

class OutOfTime extends Error {}

async function waitUntil(time) {
  if (time > stopAt) throw new OutOfTime();
  if (time - Date.now() > 60_000) console.log(`waiting for the OSF limit until ${new Date(time).toISOString()}`);
  while (Date.now() < time) await sleep(Math.min(time - Date.now(), 60_000));
}

/** One OSF API request inside the hourly limit. Send times are kept on disk, so a restart still counts them. */
async function osf(url) {
  if (new URL(url).origin !== "https://api.osf.io") throw new Error("OSF gave a link to another host");
  for (;;) {
    state.osfTimes = state.osfTimes.filter((t) => t > Date.now() - HOUR);
    if (state.osfTimes.length >= OSF_PER_HOUR) {
      await waitUntil(state.osfTimes[state.osfTimes.length - OSF_PER_HOUR] + HOUR + 1000);
      continue;
    }
    state.osfTimes.push(Date.now());
    await saveState();
    // A guid answers with a redirect; following it by hand counts the second request too.
    const res = await fetchOsf(url);
    if (res.status !== 429) return res;
    await res.body?.cancel();
    const after = Number(res.headers.get("retry-after"));
    await waitUntil(Date.now() + (after > 0 ? after * 1000 + 1000 : 10 * 60_000));
  }
}
async function fetchOsf(url) {
  const token = process.env.OSF_TOKEN;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, {
        redirect: "manual",
        headers: { "User-Agent": AGENT, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.status < 500 || attempt === 4) return res;
      await res.body?.cancel();
    } catch (error) {
      if (attempt === 4) throw error;
    }
    await sleep(attempt * 5_000);
  }
}

// ---------- the list and its order ----------

const TERMS = [
  "analysis code", "analysis script", "analysis scripts", "R script", "R scripts", "R code",
  "Python code", "Python script", "MATLAB code", "MATLAB script",
];
const query = (from, to) =>
  `IN_EPMC:Y AND OPEN_ACCESS:Y AND SRC:MED AND LANG:eng AND LICENSE:"cc by" AND "osf.io"` +
  ` AND (${TERMS.map((t) => `"${t}"`).join(" OR ")})` +
  ` NOT PUB_TYPE:"review" NOT PUB_TYPE:"systematic review"` +
  ` NOT PUB_TYPE:"meta-analysis" NOT PUB_TYPE:"study protocol"` +
  ` AND FIRST_PDATE:[${from} TO ${to}]`;

async function search(from, to) {
  const found = new Map();
  for (let cursor = "*"; ; ) {
    const params = new URLSearchParams({
      query: query(from, to), format: "json", resultType: "core", pageSize: "1000", cursorMark: cursor,
    });
    const res = await get(`${EPMC}/search?${params}`);
    if (!res.ok) throw new Error(`Europe PMC search answered ${res.status}`);
    const data = await res.json();
    for (const hit of data.resultList?.result ?? []) {
      if (!/^PMC\d+$/.test(hit.pmcid ?? "")) continue;
      const authors = hit.authorList?.author ?? [];
      const last = authors.at(-1);
      found.set(hit.pmcid, {
        pmcid: hit.pmcid,
        published: hit.firstPublicationDate,
        // Hashed: only equality matters.
        lastAuthor: last ? sha256((last.fullName ?? last.collectiveName ?? "").toLowerCase()) : null,
        preprint: (hit.commentCorrectionList?.commentCorrection ?? []).some((c) => /preprint/i.test(c.type ?? "")),
      });
    }
    if (!data.nextCursorMark || data.nextCursorMark === cursor) return [...found.values()];
    cursor = data.nextCursorMark;
  }
}

async function drandSeed(time) {
  const seconds = Math.floor(Date.parse(time) / 1000);
  if (!Number.isFinite(seconds)) fail("--drand-time is not a date");
  if (seconds * 1000 > Date.now()) fail("--drand-time is in the future");
  const round = Math.floor((seconds - 1595431050) / 30) + 1;
  const res = await get(`https://api.drand.sh/public/${round}`);
  const { randomness } = res.ok ? await res.json() : {};
  if (!/^[0-9a-f]{64}$/.test(randomness ?? "")) throw new Error(`drand round ${round} is not available`);
  return { seed: randomness, round };
}

// ---------- paper text ----------

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => {
    if (e[0] !== "#") return ENTITIES[e] ?? all;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

function parseXml(xml) {
  const root = { name: "", attrs: "", children: [] };
  const stack = [root];
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const [, cdata, close, open, attrs, empty, text] of xml.matchAll(token)) {
    const top = stack.at(-1);
    if (cdata !== undefined) top.children.push(cdata);
    else if (text !== undefined) top.children.push(decode(text));
    else if (open) {
      const node = { name: open, attrs: decode(attrs), children: [] };
      top.children.push(node);
      if (!empty) stack.push(node);
    } else if (close && stack.length > 1 && top.name === close) stack.pop();
  }
  return root;
}
const kids = (node, name) => node.children.filter((c) => c.name === name);
const find = (node, name) => {
  for (const c of node.children) {
    if (typeof c === "string") continue;
    const hit = c.name === name ? c : find(c, name);
    if (hit) return hit;
  }
  return undefined;
};
// Pasted text has no figures, tables or footnotes in the place where the XML keeps them.
const LEFT_OUT = new Set(["fig", "fig-group", "table-wrap", "table-wrap-group", "supplementary-material", "fn-group", "tex-math", "ref-list", "graphic", "object-id"]);
const inline = (node) =>
  node.children.map((c) => (typeof c === "string" ? c : LEFT_OUT.has(c.name) ? "" : inline(c))).join("");
const line = (node) => inline(node).replace(/\s+/g, " ").trim();
const BLOCK = new Set(["p", "list", "disp-quote", "boxed-text", "disp-formula", "def-list"]);

function paragraphs(node, lines) {
  if (LEFT_OUT.has(node.name)) return;
  if (node.name === "sec") {
    lines.push("");
    for (const c of node.children) if (typeof c !== "string") paragraphs(c, lines);
  } else if (node.name === "title" || node.name === "disp-formula") {
    const text = line(node);
    if (text) lines.push(text);
  } else if (node.name === "p") {
    // A list or a display formula inside a paragraph goes on its own lines.
    let run = [];
    const flush = () => {
      const text = line({ children: run });
      if (text) lines.push(text);
      run = [];
    };
    for (const c of node.children) {
      if (typeof c !== "string" && BLOCK.has(c.name)) {
        flush();
        paragraphs(c, lines);
      } else run.push(c);
    }
    flush();
  } else for (const c of node.children) if (typeof c !== "string") paragraphs(c, lines);
}

function paperText(xml) {
  const doc = parseXml(xml);
  const article = find(doc, "article-meta");
  const body = find(doc, "body");
  if (!article || !body) return undefined;
  const title = find(article, "article-title");
  const doi = kids(article, "article-id").find((n) => /pub-id-type="doi"/.test(n.attrs));
  const abstract = kids(article, "abstract").find((n) => !/abstract-type/.test(n.attrs));
  const bodyLines = [];
  paragraphs(body, bodyLines);
  const back = find(doc, "back");
  const notes = [];
  for (const sec of back ? back.children.filter((c) => c.name === "sec") : []) paragraphs(sec, notes);
  const head = [title ? line(title) : "", doi ? `https://doi.org/${line(doi)}` : ""];
  if (abstract) {
    head.push("", "Abstract");
    const lines = [];
    for (const c of abstract.children) if (typeof c !== "string" && line(c).toLowerCase() !== "abstract") paragraphs(c, lines);
    head.push(...lines.filter(Boolean));
  }
  const bodyText = bodyLines.join("\n").trim();
  return { text: `${head.join("\n")}\n\n${[bodyText, notes.join("\n").trim()].filter(Boolean).join("\n\n")}\n`, bodyBytes: Buffer.byteLength(bodyText) };
}

// ---------- OSF ----------

function osfIds(xml) {
  const refs = xml.search(/<ref-list[\s>]/);
  const ids = { own: new Set(), cited: new Set() };
  for (const m of xml.matchAll(/osf\.io\/([a-z0-9]{5})\b([^\s"'<>]*)|10\.17605\/OSF\.IO\/([A-Z0-9]{5})\b/gi)) {
    if (/view_only/i.test(m[2] ?? "")) continue;
    const end = xml.indexOf("</ref-list>", m.index);
    const cited = refs >= 0 && m.index > refs && end >= 0;
    ids[cited ? "cited" : "own"].add((m[1] ?? m[3]).toLowerCase());
  }
  // An id whose link was given both with and without view_only stays: the public link is there.
  return [...new Set([...ids.own, ...ids.cited])];
}

const GONE = new Set([401, 403, 404, 410]);

/** The project or registration behind an id, as an API path; undefined for a person, preprint or collection. */
async function osfTarget(id) {
  const res = await osf(`${OSF}/guids/${id}/`);
  if (GONE.has(res.status)) return { gone: true };
  let place = res.headers.get("location");
  if (!place && res.ok) place = (await res.json()).data?.links?.self;
  let match = /\/v2\/(nodes|registrations|files)\/([\w-]+)\/?/.exec(place ?? "");
  if (match?.[1] === "files") {
    const file = await osf(`${OSF}/files/${match[2]}/`);
    if (GONE.has(file.status)) return { gone: true };
    const related = file.ok ? (await file.json()).data?.relationships : undefined;
    match = /\/v2\/(nodes|registrations)\/(\w+)\/?/.exec((related?.target ?? related?.node)?.links?.related?.href ?? "");
  }
  return match ? { path: `${match[1]}/${match[2]}`, id: match[2] } : {};
}

/** Script files of a project, its folders and its direct components. Folders go one at a time: OSF's filter does not recurse. */
async function walk(target) {
  const scripts = [];
  let spent = 0;
  let open = false;
  const pages = async function* (url) {
    for (let next = url; next; ) {
      if (spent >= maxWalk) throw new Error("walk-limit");
      spent += 1;
      const res = await osf(next);
      if (GONE.has(res.status)) return;
      if (!res.ok) throw new Error(`osf-${res.status}`);
      open = true;
      const page = await res.json();
      yield* page.data ?? [];
      next = page.links?.next;
    }
  };
  const files = `files/osfstorage/?page[size]=100`;
  const queue = [`${OSF}/${target.path}/${files}`];
  const inRange = () => scripts.filter((s) => s.notebook || (s.size >= MIN_BYTES && s.size <= MAX_BYTES)).length;
  let childrenListed = false;
  try {
    for (;;) {
      const url = queue.shift();
      if (!url) {
        if (childrenListed || !open) break;
        childrenListed = true;
        const kind = target.path.split("/")[0];
        for await (const child of pages(`${OSF}/${target.path}/children/?page[size]=100`))
          if (/^\w+$/.test(child.id)) queue.push(`${OSF}/${kind}/${child.id}/${files}`);
        continue;
      }
      for await (const entry of pages(url)) {
        const a = entry.attributes ?? {};
        if (a.kind === "folder") {
          const next = entry.relationships?.files?.links?.related?.href;
          if (next) queue.push(`${next}${next.includes("?") ? "&" : "?"}page[size]=100`);
        } else if (SCRIPT.test(a.name ?? "")) {
          scripts.push({
            name: a.name, size: a.size ?? 0, sha256: a.extra?.hashes?.sha256 ?? null,
            url: entry.links?.download, notebook: /\.ipynb$/i.test(a.name),
          });
        }
      }
      if (inRange() > 5 && !scripts.some((s) => s.notebook)) return { open, scripts, detail: "over 5 files" };
    }
  } catch (error) {
    if (!/^(walk-limit|osf-\d+)$/.test(error.message)) throw error;
    return { open: true, scripts, detail: error.message };
  }
  return { open, scripts };
}

async function download(file) {
  const url = new URL(file.url);
  if (url.protocol !== "https:" || !/(^|\.)osf\.io$/.test(url.hostname)) throw new Error("file link to another host");
  await sleep(1000);
  const res = await get(url);
  if (!res.ok) throw new Error(`download answered ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (file.sha256 && sha256(data) !== file.sha256) throw new Error("download does not match OSF's sha256");
  return data;
}

function stripNotebook(data) {
  try {
    const nb = JSON.parse(data.toString("utf8"));
    for (const cell of nb.cells) {
      if (cell.outputs) cell.outputs = [];
      if ("execution_count" in cell) cell.execution_count = null;
      delete cell.attachments;
    }
    return Buffer.from(`${JSON.stringify(nb, null, 1)}\n`);
  } catch {
    return Buffer.alloc(0);
  }
}

/** A stripped notebook as one script: text cells and IPython commands become comments. */
function notebookScript(data) {
  const nb = JSON.parse(data.toString("utf8"));
  const isR = /^r$/i.test(nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language ?? "");
  const cells = nb.cells.map((cell) => {
    const source = [cell.source ?? ""].flat().join("").trimEnd().split("\n");
    if (cell.cell_type !== "code") return ["# %% [markdown]", ...source.map((l) => `# ${l}`.trimEnd())];
    return ["# %%", ...source.map((l) => (/^\s*[%!]/.test(l) ? l.replace(/^(\s*)/, "$1# ") : l))];
  });
  return { extension: isR ? ".R" : ".py", isR, text: `${cells.map((c) => c.join("\n")).join("\n\n")}\n` };
}

function safeName(name, used) {
  const base = name.replace(/[^\w.() -]/g, "_").replace(/^[.\s]+/, "_").slice(-120);
  let safe = base;
  for (let n = 2; used.has(safe.toLowerCase()); n += 1) safe = base.replace(/(\.\w+)$/, `_${n}$1`);
  used.add(safe.toLowerCase());
  return safe;
}

// ---------- one paper ----------

async function test(paper) {
  if (excluded.has(sha256(paper.pmcid))) return { code: "known" };
  const accepted = state.accepted.filter((a) => a.pmcid !== paper.pmcid);
  if (paper.lastAuthor && accepted.some((a) => a.lastAuthor === paper.lastAuthor)) return { code: "same", detail: "last author" };

  const res = await get(`${EPMC}/${paper.pmcid}/fullTextXML`);
  if (res.status >= 500) throw new Error(`Europe PMC full text answered ${res.status}; run again`);
  if (res.status !== 200) return { code: "text", detail: `status ${res.status}` };
  const xml = await res.text();
  const rendered = paperText(xml);
  if (!rendered) return { code: "text", detail: "no body" };
  if (rendered.bodyBytes < 20_000 || rendered.bodyBytes > 90_000) return { code: "text", detail: `${rendered.bodyBytes} bytes` };

  const ids = osfIds(xml);
  if (!ids.length) return { code: "osf", detail: "no id" };
  const notes = [];
  let opened = false;
  let resolved = false;
  const seen = new Set();
  for (const id of ids) {
    const target = await osfTarget(id);
    if (target.gone) {
      resolved = true;
      notes.push(`${id}: private or gone`);
      continue;
    }
    if (!target.path) {
      notes.push(`${id}: not a project`);
      continue;
    }
    resolved = true;
    if (seen.has(target.id)) continue;
    seen.add(target.id);
    if (accepted.some((a) => a.osf === target.id)) return { code: "same", detail: "OSF project" };
    const { open, scripts, detail } = await walk(target);
    if (!open) {
      notes.push(`${id}: private or gone`);
      continue;
    }
    opened = true;
    if (detail) {
      notes.push(`${id}: ${detail}`);
      continue;
    }
    const files = [];
    const left = [];
    const used = new Set();
    for (const s of scripts) {
      let data;
      if (s.notebook) {
        data = s.size <= MAX_NOTEBOOK_BYTES ? stripNotebook(await download(s)) : Buffer.alloc(0);
        s.kept = data.length;
      }
      const size = s.notebook ? s.kept : s.size;
      if (size < MIN_BYTES || size > MAX_BYTES) left.push(`${size}`);
      else if (s.notebook) {
        const { extension, isR, text } = notebookScript(data);
        files.push({ ...s, data: text, isR, saved: safeName(s.name.replace(/\.ipynb$/i, extension), used) });
      } else files.push({ ...s, isR: R_SCRIPT.test(s.name), saved: safeName(s.name, used) });
    }
    if (files.length < 1 || files.length > 5) {
      notes.push(`${id}: ${files.length} files in range, ${left.length} out`);
      continue;
    }
    const temp = join(stateDir, "partial");
    await rm(temp, { recursive: true, force: true });
    await mkdir(join(temp, "code"), { recursive: true });
    await writeFile(join(temp, "paper.txt"), rendered.text);
    for (const f of files) await writeFile(join(temp, "code", f.saved), f.data ?? (await download(f)));
    // A folder already there is left over from a run that stopped before it stored the acceptance.
    await rm(join(out, paper.pmcid), { recursive: true, force: true });
    await rename(temp, join(out, paper.pmcid));
    state.accepted.push({
      pmcid: paper.pmcid, rank: paper.rank, lastAuthor: paper.lastAuthor, osf: target.id,
      published: paper.published, preprint: paper.preprint, bodyBytes: rendered.bodyBytes,
      rOnly: files.every((f) => f.isR),
      files: files.map((f) => ({ name: f.name, saved: f.saved, size: f.size, sha256: f.sha256 })),
      sizesOutOfRange: left,
    });
    return { code: "accepted", detail: `${files.length} files` };
  }
  if (!resolved) return { code: "osf", detail: notes.join("; ") };
  return { code: opened ? "scripts" : "private", detail: notes.join("; ") };
}

// ---------- state ----------

const saveState = async () => {
  await writeFile(`${statePath}.tmp`, `${JSON.stringify(state, null, 1)}\n`);
  await rename(`${statePath}.tmp`, statePath);
};
const readLog = async () =>
  existsSync(logPath) ? (await readFile(logPath, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const log = (entry) => appendFile(logPath, `${JSON.stringify(entry)}\n`);

/** Accepted papers in rank order go to the first batch with room; a batch takes at most maxROnly R-only papers. */
function batches(listEnded) {
  const size = Array.from({ length: Math.ceil(count / batchSize) }, (_, i) => Math.min(batchSize, count - i * batchSize));
  const rest = [...state.accepted].sort((a, b) => a.rank - b.rank);
  return size.map((n) => {
    const batch = [];
    for (const relax of listEnded ? [false, true] : [false]) {
      for (const paper of [...rest]) {
        if (batch.length === n) break;
        if (!relax && paper.rOnly && batch.filter((p) => p.rOnly).length >= maxROnly) continue;
        batch.push(paper);
        rest.splice(rest.indexOf(paper), 1);
      }
    }
    return { size: n, papers: batch.map((p) => p.pmcid), rOnly: batch.filter((p) => p.rOnly).length };
  });
}
const full = (list) => list.every((b) => b.papers.length === b.size);

const excluded = new Set((await readFile(opt.exclude, "utf8")).split("\n").map((l) => l.trim().toLowerCase()).filter(Boolean));
for (const h of excluded) if (!/^[0-9a-f]{64}$/.test(h)) fail("--exclude must hold one sha256 per line");

await mkdir(stateDir, { recursive: true });
let state;
const wanted = opt.seed ? { seed: opt.seed } : { drandTime: opt["drand-time"] };
if (existsSync(statePath)) {
  state = JSON.parse(await readFile(statePath, "utf8"));
  if (opt.seed ? state.seed !== opt.seed : state.drandTime !== opt["drand-time"]) fail("this folder holds a draw with another seed");
  if (state.windows[0]?.from !== opt.from) fail("this folder holds a draw with another --from");
} else {
  if (opt["drand-time"]) Object.assign(wanted, await drandSeed(opt["drand-time"]));
  state = { ...wanted, windows: [], list: [], accepted: [], osfTimes: [] };
}

// The list is frozen at the first search, since the index keeps growing.
const last = state.windows.at(-1);
if (last && opt.to < last.to) fail("--to is before the end of the stored list");
if (!last || opt.to > last.to) {
  const from = last ? day(last.to, 1) : opt.from;
  const known = new Set(state.list.map((p) => p.pmcid));
  const found = (await search(from, opt.to)).filter((p) => !known.has(p.pmcid));
  const keyed = found.map((p) => ({ ...p, order: sha256(`${state.seed}:${p.pmcid}`) }));
  keyed.sort((a, b) => (a.order < b.order ? -1 : 1));
  state.windows.push({ from, to: opt.to, query: query(from, opt.to), found: keyed.length, searched: new Date().toISOString() });
  for (const p of keyed) state.list.push({ ...p, rank: state.list.length + 1 });
  await saveState();
}

for (const item of opt.reject) {
  const [, pmcid, code] = /^(PMC\d+)=(\w+)$/.exec(item) ?? fail("--reject takes PMCID=code");
  const index = state.accepted.findIndex((a) => a.pmcid === pmcid);
  if (index < 0) {
    if ((await readLog()).some((e) => e.pmcid === pmcid && e.code === code)) continue;
    fail(`${pmcid} is not an accepted paper of this draw`);
  }
  const [paper] = state.accepted.splice(index, 1);
  await rm(join(out, pmcid), { recursive: true, force: true });
  await log({ rank: paper.rank, pmcid, code, detail: "read after the draw" });
  await saveState();
}

const done = new Set((await readLog()).map((e) => e.pmcid));
let stopped = false;
for (const paper of state.list) {
  if (full(batches(false))) break;
  if (done.has(paper.pmcid)) continue;
  if (state.accepted.some((a) => a.pmcid === paper.pmcid)) {
    await log({ rank: paper.rank, pmcid: paper.pmcid, code: "accepted", detail: "stopped before logging" });
    continue;
  }
  try {
    const { code, detail } = await test(paper);
    await saveState();
    await log({ rank: paper.rank, pmcid: paper.pmcid, code, detail });
    console.log(`${paper.rank} ${code}`);
  } catch (error) {
    if (!(error instanceof OutOfTime)) throw error;
    stopped = true;
    break;
  }
}

const ended = !stopped && !full(batches(false));
state.batches = batches(ended);
await saveState();
const codes = {};
const final = new Map((await readLog()).map((e) => [e.pmcid, e.code]));
for (const code of final.values()) codes[code] = (codes[code] ?? 0) + 1;
console.log(JSON.stringify({
  found: state.list.length, tested: final.size, codes,
  accepted: state.accepted.length, wanted: count,
  batches: state.batches.map((b) => ({ size: b.size, filled: b.papers.length, rOnly: b.rOnly })),
  status: stopped ? "stopped by --max-minutes; run again" : ended ? "the list ended; extend --to" : "complete",
}, null, 1));
if (stopped) process.exitCode = 3;
else if (!full(state.batches)) process.exitCode = 1;
