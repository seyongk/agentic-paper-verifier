// Compares two sets of answers to the same papers, from the --details files of score.mjs. Counts only.
//
//   node scripts/eval/compare-sides.mjs A.json B.json
//
// The interval of a difference (B minus A) resamples the papers, each with both its answers: 10,000
// times, percentiles 2.5 and 97.5, a fixed seed. Both files must hold one answer for each paper and the
// same places; the first line says how many, and which readers each side has.
import { readFile } from "node:fs/promises";

const [fileA, fileB] = process.argv.slice(2);
if (!fileA || !fileB) {
  console.error("Give two --details files of score.mjs.");
  process.exit(2);
}
const fail = (message) => {
  console.error(message);
  process.exit(2);
};
const load = async (file) => {
  const all = JSON.parse(await readFile(file, "utf8"));
  const map = new Map(all.map((r) => [r.name.split(" ")[0], r]));
  if (map.size !== all.length) fail(`${file} holds two answers to one paper.`);
  return map;
};
const placesOf = (side) => [...side].flatMap(([paper, r]) => r.places.map((p) => `${paper} ${p.role} ${p.id}`)).sort();
const readersOf = (side) => [...new Set([...side.values()].map((r) => [...r.readers].sort().join(" + ")))].join(" or ");
const [a, b] = [await load(fileA), await load(fileB)];
const papers = [...a.keys()].sort();
if (papers.join() !== [...b.keys()].sort().join()) fail("The two files do not hold the same papers.");
if (placesOf(a).join() !== placesOf(b).join() || new Set(placesOf(a)).size !== placesOf(a).length) fail("The two files do not hold the same places.");
const placeCount = (role) => placesOf(a).filter((p) => p.split(" ")[1] === role).length;
console.log(`${papers.length} papers, ${placeCount("seed")} planted changes, ${placeCount("control")} agreeing places. A: ${readersOf(a)}. B: ${readersOf(b)}.\n`);

const others = (r) => r.counts.different + r.counts.not_in_paper + r.counts.small;
const measures = { "planted changes found": (r) => r.counts.hits, "of these without a doubt": (r) => r.counts.sure, "flags on agreeing places": (r) => r.counts.flags, "other differences without a doubt": others };

// mulberry32
let state = 20261227;
function random() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const RUNS = 10_000;
const draws = Array.from({ length: RUNS }, () => papers.map(() => papers[Math.floor(random() * papers.length)]));
const sum = (list) => list.reduce((x, y) => x + y, 0);

console.log("| | A | B | B minus A | 95% interval |\n| - | - | - | - | - |");
for (const [name, of] of Object.entries(measures)) {
  const diff = new Map(papers.map((p) => [p, of(b.get(p)) - of(a.get(p))]));
  const all = draws.map((d) => sum(d.map((p) => diff.get(p)))).sort((x, y) => x - y);
  console.log(`| ${name} | ${sum(papers.map((p) => of(a.get(p))))} | ${sum(papers.map((p) => of(b.get(p))))} | ${sum([...diff.values()])} | ${all[RUNS * 0.025]} to ${all[RUNS * 0.975 - 1]} |`);
}
for (const [role, label] of [["seed", "planted changes found"], ["control", "agreeing places flagged"]]) {
  const by = { both: 0, "only A": 0, "only B": 0, neither: 0 };
  for (const p of papers)
    for (const x of a.get(p).places.filter((q) => q.role === role)) {
      const y = b.get(p).places.find((q) => q.id === x.id && q.role === role);
      by[x.found ? (y.found ? "both" : "only A") : y.found ? "only B" : "neither"]++;
    }
  console.log(`${label}: ${Object.entries(by).map(([k, n]) => `${k} ${n}`).join(", ")}`);
}
