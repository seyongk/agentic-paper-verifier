// Scores stored readings (bench.mjs) against a key of planted changes. No model is called: the rows
// are parsed, checked and joined by the code the page runs, so a change to that code is measured by
// running this again.
//
//   node scripts/eval/score.mjs --papers DIR --key KEY.jsonl [--details FILE] RESULT.json...
//
// --papers   folder with <paper>/{paper.txt, code/}, the changed code the readers saw
// --key      JSON lines {paper, id, role: "seed" | "control", kind, file, line, old, new, sentence, names, other_lines}
//            names: spellings of what was changed; other_lines: further lines that show it, as numbers
//            of the same file or {file, line}
// --details  JSON with every item, for judging. It holds findings; standard output has counts only,
//            so that whoever changes the system can read it.
//
// The two readings of a paper with the same settings and run are joined. Give one reader's files
// alone to score that reader. Terms:
//   seed hit      a joined DIFFERENT or NOT_IN_PAPER finding on the seed's statement (its line or an
//                 other_line) whose words name one of `names`; "sure" when it has no doubt. For a seed
//                 that takes a step out (`new` empty), also a NOT_IN_CODE finding on its sentence
//   raw hit       the same for a reader's row, before the two readings are joined
//   control flag  the same, on a control: a place where the paper and the code agree
//   sure_small    of the sure ones, those the readers mark as small: they stand further down in the answer
//   other         joined DIFFERENT and NOT_IN_PAPER findings that are neither, also those on such a line:
//                 "different" and "not_in_paper" are the sure ones, "small" the sure ones marked as small
//   cut           readings that stopped at the output limit
//   unreadable    lines meant as rows that cannot be parsed; unconfirmed: rows the files do not hold
//   moved, unsure rows whose line or sentence the check replaced; rows kept with a doubt
//   false quotes  quotations or line numbers in the report or the answer that are not in the files. Must be 0
import { readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { buildPack, checkRow, compareTexts, DIRECTIONS, parseRows } from "../../packages/core/src/verifier/index.ts";
import { evidenceQuoteFound } from "../../apps/web/src/lib/evidence.ts";
import { readPaperFolder } from "./paper-folder.mjs";

const fail = (message) => {
  console.error(message);
  process.exit(2);
};
let args;
try {
  args = parseArgs({ allowPositionals: true, options: { papers: { type: "string" }, key: { type: "string" }, details: { type: "string" } } });
} catch (err) {
  fail(err.message);
}
const { values: opt, positionals: files } = args;
if (!opt.papers || !opt.key || !files.length) fail("Give --papers DIR, --key FILE and at least one result.");

const keys = (await readFile(opt.key, "utf8")).split("\n").filter((l) => l.trim()).map((l, i) => {
  const k = JSON.parse(l);
  if (!k.paper || !k.id || !["seed", "control"].includes(k.role) || !k.file || !Number.isInteger(k.line)) fail(`${opt.key}: line ${i + 1} lacks paper, id, role, file or line`);
  const names = [k.names ?? []].flat().map(String).filter(Boolean);
  if (!names.length) fail(`${opt.key}: ${k.paper} ${k.id} has no names, so a hit cannot be told from another finding on that line`);
  const places = [{ file: k.file, line: k.line }, ...(k.other_lines ?? []).map((l2) => (typeof l2 === "number" ? { file: k.file, line: l2 } : l2))];
  return { ...k, names, places };
});

/** The readings to join: same paper, model, settings and repeat. */
const groups = new Map();
for (const file of files) {
  const r = JSON.parse(await readFile(file, "utf8"));
  if (!DIRECTIONS.includes(r.direction)) fail(`${file} is not a result of bench.mjs`);
  const { model, effort, stars, reply_file: replay } = r.settings;
  const name = [r.paper, model, effort, `stars-${stars}`, ...(replay ? ["replay"] : []), `run${r.run}`].join(" ");
  const g = groups.get(name) ?? groups.set(name, { name, paper: r.paper, of: {} }).get(name);
  if (g.of[r.direction]) fail(`${file}: a second ${r.reader} for "${name}". Score different prompts in separate calls.`);
  g.of[r.direction] = r;
}

const flat = (s) => s.replace(/\s+/g, " ").trim();
/** Whether `text` names `name`, not as part of a longer word or number ("5" is not in "0.5" or "15"). */
function mentions(text, name) {
  const [t, n] = [flat(text).toLowerCase(), flat(name).toLowerCase()];
  for (let at = t.indexOf(n); at >= 0; at = t.indexOf(n, at + 1)) {
    const [before, after] = [t.slice(0, at), t.slice(at + n.length)];
    const startsInside = /[\p{L}\p{N}_]$/u.test(before) && /^[\p{L}\p{N}_]/u.test(n);
    const endsInside = /^[\p{L}\p{N}_]/u.test(after) && /[\p{L}\p{N}_]$/u.test(n);
    if (/^\.\d/.test(n) && /(?:[1-9]|\d0)$/.test(before)) continue; // ".5" is not in "1.5"
    if (!startsInside && !endsInside && !(/^\d/.test(n) && /(?:^|[^\p{L}])\.$/u.test(before)) && !(/\d$/.test(n) && /^\.\d/.test(after))) return true;
  }
  return false;
}

const DIFFERS = ["DIFFERENT", "NOT_IN_PAPER"];
const plain = (s) => flat(s.toLowerCase().replace(/[“”"'‘’`]/g, "").replace(/[‐-―−]/g, "-"));

/** Quotations and line numbers the visitor would see that the files do not hold. */
function falseQuotes(result, paper) {
  const wrong = [];
  const code = new Map(paper.code.map((f) => [f.path, f.content.split("\n")]));
  for (const e of result.report.verdicts.flatMap((v) => v.evidence)) {
    const cited = [...code].find(([path]) => e.startsWith(`${path} line `));
    if (cited) {
      const [, n, quote = ""] = /^ line (\d+)(?:: ([\s\S]*))?$/.exec(e.slice(cited[0].length)) ?? [];
      const line = cited[1][Number(n) - 1];
      if (line === undefined || !line.trim().startsWith(quote.replace(/ …$/, ""))) wrong.push(e);
    } else if (evidenceQuoteFound(e, paper) === false) wrong.push(e);
  }
  const all = plain([...paper.sections.map((s) => s.text), ...paper.code.map((f) => f.content)].join("\n"));
  for (const [, q] of result.answer.matchAll(/“([^”]*)”/g)) if (!q.split("…").every((piece) => all.includes(plain(piece)))) wrong.push(`“${q}”`);
  for (const [, place] of result.answer.matchAll(/^(?:\d+\. | {3}Code, )(\S.*? lines? \d[\d, -]*(?:; \S.*? lines? \d[\d, -]*)*):/gm))
    for (const [, path, all] of place.matchAll(/(?:^|; )(\S.*?) lines? (\d[\d, -]*)/g)) for (const [n] of all.matchAll(/\d+/g)) if (!code.get(path)?.[Number(n) - 1]?.trim()) wrong.push(`${path} line ${n}`);
  for (const [, , shown] of result.answer.matchAll(/^ {3}Code(?:, .*? line \d+)?: (`+) ?(.*?) ?\1$/gm)) if (![...code.values()].flat().some((l) => l.trim().startsWith(shown.replace(/ ?…$/, "").trimEnd()))) wrong.push(shown);
  return wrong;
}

function score(g, paper) {
  const pack = buildPack(paper);
  const line = new Map(pack.lines.map((l) => [l.id, l]));
  const statementOf = ({ file, line: n }) => pack.lines.find((l) => basename(l.path) === basename(file) && l.line === n)?.stmt;
  const statements = (row) => new Set(row.lines.map((x) => line.get(x)?.stmt));
  const own = keys.filter((k) => k.paper === g.paper);
  const warnings = [];
  for (const k of own) {
    k.at = new Set(k.places.map(statementOf));
    if (k.at.has(undefined)) warnings.push(`${k.id}: a line of the key is not in the code`);
    else if (k.role === "seed" && k.new) {
      const stmt = statementOf(k.places[0]);
      const text = flat(pack.lines.filter((l) => l.stmt === stmt).map((l) => l.text).join("\n"));
      if (!text.includes(flat(k.new)) && !flat(k.new).includes(text)) warnings.push(`${k.id}: its new text is not at its line; is this the changed code?`);
    }
  }

  const count = { unreadable: 0, unconfirmed: 0, moved: 0, unsure: 0 };
  const rows = [];
  for (const d of DIRECTIONS) {
    const parsed = parseRows(g.of[d]?.rows ?? "", d);
    count.unreadable += parsed.bad.length;
    for (const row of parsed.rows) {
      const checked = checkRow(row, pack);
      if (!checked) count.unconfirmed++;
      else {
        rows.push(checked);
        if (checked.fixed.length) count.moved++;
        if (checked.doubts.length) count.unsure++;
      }
    }
  }
  const cut = DIRECTIONS.filter((d) => g.of[d]?.rows && ["length", "max_tokens"].includes(g.of[d].requests.at(-1)?.finish));
  const result = compareTexts(Object.fromEntries(DIRECTIONS.flatMap((d) => (g.of[d]?.rows ? [[d, g.of[d].rows]] : []))), pack, cut);

  const onPlace = (row, k) => row.lines.length > 0 && [...statements(row)].some((s) => k.at.has(s));
  // The checks turn "A5" in a description into "line 5", which names no 5.
  const ownWords = (note) => note.replace(/\blines? \d+(?:(?:, | and |-|–)(?:line )?\d+)*/gi, "");
  const names = (row, k) => k.names.some((n) => mentions(`${row.codeWords} | ${row.paperWords} | ${ownWords(row.note)}`, n));
  const matches = (row, k) => DIFFERS.includes(row.verdict) && onPlace(row, k) && names(row, k);
  const sentence = new Map(pack.sentences.map((s) => [s.id, s.text]));
  // A step taken out of the code has no line to report, only its sentence.
  const onSentence = (row, k) => row.verdict === "NOT_IN_CODE" && !!k.sentence && row.sentences.some((s) => plain(k.sentence).includes(plain(sentence.get(s))) || plain(sentence.get(s)).includes(plain(k.sentence)));
  // Counted for a seed that takes a step out, when the words name it.
  const removed = (row, k) => k.role === "seed" && !flat(k.new ?? "") && onSentence(row, k) && names(row, k);
  const places = own.map((k) => {
    const found = rows.filter((r) => matches(r, k));
    const gone = rows.filter((r) => removed(r, k));
    // Of two rows made into one finding, only the first one's quotations are kept; the second still counts where its description is printed.
    const shows = (f, r) => f.verdict === r.verdict && f.by.includes(r.from) && r.note && f.note.includes(r.note) && r.lines.some((x) => f.lines.includes(x));
    const joined = result.findings.filter((f) => matches(f, k) || removed(f, k) || found.some((r) => shows(f, r)));
    return {
      id: k.id,
      role: k.role,
      kind: k.kind ?? "",
      found: joined.length > 0,
      raw: found.length + gone.length > 0,
      sure: joined.some((f) => !f.doubts.length),
      // Listed only among the small points, where a visitor may not look.
      small: joined.some((f) => f.small) && !joined.some((f) => !f.doubts.length && !f.small),
      by: DIRECTIONS.filter((d) => [...found, ...gone].some((r) => r.from === d)),
      // Not counted, for a person to judge: rows there that do not name the changed element or do not say that it differs, and "not in the code" about its sentence.
      near: rows.filter((r) => r.verdict !== "SAME" && (onPlace(r, k) || onSentence(r, k)) && !matches(r, k) && !removed(r, k)).map((r) => `${r.verdict}: ${r.note}`),
      joined,
    };
  });
  const matched = new Set(places.flatMap((p) => p.joined));
  const others = result.findings.filter((f) => DIFFERS.includes(f.verdict) && !matched.has(f));
  const describe = (f) => ({ verdict: f.verdict, sure: !f.doubts.length, small: f.small, doubts: f.doubts, by: f.by, lines: f.lines.map((x) => `${line.get(x).path} line ${line.get(x).line}: ${line.get(x).text.trim()}`), sentences: f.sentences.map((s) => sentence.get(s)), note: f.note });
  const records = Object.values(g.of);
  const usage = (get) => records.flatMap((r) => r.requests).reduce((n, r) => n + (get(r.usage ?? {}) ?? 0), 0);
  const wrong = falseQuotes(result, paper);
  const of = (role, test) => places.filter((p) => p.role === role && test(p)).length;
  return {
    counts: {
      seeds: of("seed", () => true),
      hits: of("seed", (p) => p.found),
      raw_hits: of("seed", (p) => p.raw),
      sure: of("seed", (p) => p.sure),
      sure_small: of("seed", (p) => p.sure && p.small),
      controls: of("control", () => true),
      flags: of("control", (p) => p.found),
      different: others.filter((f) => f.verdict === "DIFFERENT" && !f.doubts.length && !f.small).length,
      not_in_paper: others.filter((f) => f.verdict === "NOT_IN_PAPER" && !f.doubts.length && !f.small).length,
      small: others.filter((f) => f.small && !f.doubts.length).length,
      other_unsure: others.filter((f) => f.doubts.length).length,
      ...count,
      false_quotes: wrong.length,
      missing: result.missing.length,
      cut: cut.length,
      requests: records.reduce((n, r) => n + r.requests.length, 0),
      // The page runs the two readers at the same time.
      seconds: Math.max(...records.map((r) => r.seconds)),
      output: usage((u) => u.completion_tokens),
      hidden: usage((u) => u.completion_tokens_details?.reasoning_tokens),
    },
    warnings,
    places: places.map(({ joined: _, ...p }) => p),
    others: others.map(describe),
    false_quotes: wrong,
    answer: result.answer,
  };
}

const results = [];
for (const g of [...groups.values()].sort((a, b) => a.name.localeCompare(b.name))) {
  if (!keys.some((k) => k.paper === g.paper)) console.error(`${g.paper}: nothing in the key`);
  const s = score(g, await readPaperFolder(join(opt.papers, g.paper)));
  for (const w of s.warnings) console.error(`${g.paper} ${w}`);
  results.push({ name: g.name, readers: Object.values(g.of).map((r) => r.reader), ...s });
}

const columns = Object.keys(results[0].counts);
const total = Object.fromEntries(columns.map((c) => [c, c === "seconds" ? Math.max(...results.map((r) => r.counts[c])) : results.reduce((n, r) => n + r.counts[c], 0)]));
const table = [["", ...columns], ...results.map((r) => [r.name, ...columns.map((c) => r.counts[c])]), ["all (longest for seconds)", ...columns.map((c) => total[c])]];
console.log(table.map((r) => `| ${r.join(" | ")} |`).toSpliced(1, 0, `|${" - |".repeat(columns.length + 1)}`).join("\n"));
const kinds = Map.groupBy(results.flatMap((r) => r.places.filter((p) => p.role === "seed")), (p) => p.kind || "(no kind)");
for (const [kind, all] of kinds) console.log(`${kind}: ${all.filter((p) => p.found).length} of ${all.length}`);
if (opt.details) await writeFile(opt.details, `${JSON.stringify(results, null, 1)}\n`, { mode: 0o600 });
if (total.false_quotes) process.exitCode = 1;
