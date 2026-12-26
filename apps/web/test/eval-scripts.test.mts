// scripts/eval: what bench.mjs sends and stores, and how score.mjs counts a stored reading against a
// key of planted changes. The paper, its script, the replies and the key are invented; no model is called.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const EVAL = fileURLToPath(new URL("../../../scripts/eval/", import.meta.url));
const KEY = "sk-or-v1-invented-key-of-this-test";
let dir = "";
before(async () => {
  dir = await mkdtemp(join(tmpdir(), "apv-eval-"));
  await mkdir(join(dir, "papers/P1/code"), { recursive: true });
  await writeFile(
    join(dir, "papers/P1/paper.txt"),
    ["Snails on two walls", "Methods", "Snails lighter than 3 g were left out.", "Speed was compared between the walls with a Wilcoxon rank-sum test.", "Speed was square-root transformed.", "Results", "Snails on the north wall were faster, p = .02."].join("\n"),
  );
  await writeFile(join(dir, "papers/P1/code/snails.R"), ['d <- read.csv("snails.csv")', "d <- d[d$mass > 5, ]", "d$speed <- sqrt(d$speed)", "wilcox.test(speed ~ wall, data = d)", "d$age <- log(d$age)", "head(d, -10)"].join("\n"));
});
after(() => rm(dir, { recursive: true }));

function script(name: string, args: string[], env: Record<string, string> = {}, imports: string[] = []) {
  return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const { OPENROUTER_API_KEY: _, ...rest } = process.env;
    execFile(process.execPath, [...imports.flatMap((i) => ["--import", i]), join(EVAL, name), ...args], { env: { ...rest, ...env } }, (err, stdout, stderr) => resolve({ code: err ? Number(err.code) : 0, stdout, stderr }));
  });
}
const paper = () => join(dir, "papers/P1");
const stored = async (out: string) => Promise.all((await readdir(join(dir, out))).sort().map(async (f) => ({ file: f, ...JSON.parse(await readFile(join(dir, out, f), "utf8")) })));
/** A module that answers fetch: `free` requests left today, then `reply` for each model request. */
const provider = (free: number, reply: { status: number; type: string; body: string }) =>
  `data:text/javascript,${encodeURIComponent(`globalThis.fetch = async (url, init) => {
    if (init.headers.Authorization !== "Bearer ${KEY}") throw new Error("no key");
    if (String(url).endsWith("/api/v1/key")) return new Response(JSON.stringify({ data: { free_model_daily_requests: { used: 50 - ${free}, limit: 50, remaining: ${free} } } }));
    if (String(url) !== "https://openrouter.ai/api/v1/chat/completions") throw new Error("unexpected " + url);
    return new Response(${JSON.stringify(reply.body)}, { status: ${reply.status}, headers: { "content-type": ${JSON.stringify(reply.type)} } });
  };`)}`;
const sse = (...chunks: object[]) => ({ status: 200, type: "text/event-stream", body: `: OPENROUTER PROCESSING\n\n${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("")}data: [DONE]\n\n` });

test("a reading is stored with its settings, raw stream and usage, and without the key or the account", async () => {
  const usage = { prompt_tokens: 900, completion_tokens: 300, completion_tokens_details: { reasoning_tokens: 250 } };
  const reply = sse({ choices: [{ delta: { reasoning: `Hm, user_2abcdefghijklmnopqrst and ${KEY}.` } }] }, { choices: [{ delta: { content: "A2 | S1 | SAME\n" } }] }, { choices: [{ delta: {}, finish_reason: "stop" }], usage });
  const args = ["--reader", "code_reader", "--out", join(dir, "live"), paper()];
  const run = (extra: string[] = []) => script("bench.mjs", [...extra, ...args], { OPENROUTER_API_KEY: KEY }, [provider(20, reply)]);
  assert.equal((await run()).code, 0);
  assert.equal((await run(["--effort", "off", "--stars", "off"])).code, 0);
  assert.equal((await run(["--effort", "default"])).code, 0);
  const again = await run();
  assert.match(again.stdout, /exists, skipped/);
  const all = await stored("live");
  const of = (effort: string) => all.find((r) => r.settings.effort === effort);
  assert.equal(all.length, 3);
  assert.ok(!JSON.stringify(all).includes(KEY) && !JSON.stringify(all).includes("user_2"));

  const medium = of("medium");
  assert.deepEqual([medium.paper, medium.direction, medium.rows, medium.checked], ["P1", "code_to_paper", "A2 | S1 | SAME\n", "1 row kept."]);
  assert.match(medium.requests[0].raw, /PROCESSING[\s\S]*A2 \| S1 \| SAME[\s\S]*\[DONE\]/);
  assert.deepEqual(medium.requests[0].usage, usage);
  assert.match(medium.git.hash, /^[0-9a-f]{40}$/);
  // Each setting changes the request as it would on the page.
  assert.equal(medium.requests[0].settings.reasoning, undefined);
  assert.deepEqual(of("off").requests[0].settings.reasoning, { enabled: false });
  const chars = (r: any) => r.requests[0].messages.chars;
  assert.equal(chars(medium) - chars(of("default")), "\n\n{reasoning effort: efficient}".length);
  assert.equal(chars(of("default")) - chars(of("off")), 4, "four lines of the script have a star");
});

test("a quota that is nearly used up stops the run before the request", async () => {
  const r = await script("bench.mjs", ["--reader", "code_reader", "--out", join(dir, "low"), "--min-left", "5", paper()], { OPENROUTER_API_KEY: KEY }, [provider(4, sse())]);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /4 free requests left today/);
  assert.deepEqual(await readdir(join(dir, "low")), []);
});

test("a refusal is stored without the account and can be repeated", async () => {
  const refusal = { status: 429, type: "application/json", body: JSON.stringify({ error: { message: "Rate limit exceeded: free-models-per-day.", code: 429 }, user_id: "user_2abcdefghijklmnopqrst" }) };
  const r = await script("bench.mjs", ["--reader", "methods_reader", "--out", join(dir, "refused"), paper(), paper()], { OPENROUTER_API_KEY: KEY }, [provider(20, refusal)]);
  assert.equal(r.code, 3);
  const [one, ...more] = await stored("refused");
  assert.equal(more.length, 0, "the second paper is not asked");
  assert.match(one.file, /\.refused-\d+T\d+Z\.json$/);
  assert.equal(one.requests.length, 1);
  assert.ok(!JSON.stringify(one).includes("user_"), one.requests[0].raw);
  assert.deepEqual(JSON.parse(one.requests[0].raw), { error: { message: "Rate limit exceeded: free-models-per-day.", code: 429 } });
});

test("an answer without a word is a run that found nothing, not a refusal to repeat", async () => {
  const args = ["--reader", "code_reader", "--out", join(dir, "empty"), "--max-requests", "1", "--max-seconds", "60", paper()];
  await script("bench.mjs", args, { OPENROUTER_API_KEY: KEY }, [provider(20, sse())]);
  const [one] = await stored("empty");
  assert.ok(!one.file.includes("refused"), one.file);
  assert.equal(one.rows, null);
  assert.equal(one.requests.length, 1, "--max-requests holds");
});

test("wrong use costs nothing", async () => {
  for (const args of [["--reader", "code_reader"], ["--reader", "lead", "--out", dir, paper()], ["--reader", "code_reader", "--out", join(EVAL, "x"), paper()], ["--reader", "code_reader", "--effort", "high", "--out", dir, paper()], ["--reader", "code_reader", "--out", dir, paper()]]) assert.equal((await script("bench.mjs", args)).code, 2, args.join(" "));
});

test("stored replies are scored: seeds, controls, other items and rows that do not hold", async () => {
  const replies = {
    code_reader: [
      "A2 | d$mass > 5 | S1 | lighter than 3 g | the code keeps snails over 5, the paper says 3 g | DIFFERENT",
      "A4 | wilcox.test(speed | S2 | Wilcoxon rank-sum test | the test has no correction | DIFFERENT", // the control's line, but not what it is about
      "A5 | log(d$age) | - | - | age is log-transformed | NOT_IN_PAPER",
      "A6 | tail(d, 3) | - | - | the last ten rows are left out | NOT_IN_PAPER", // words that are not in the line
      "A99 | S1 | SAME",
      "A3 | sqrt(d$speed", // cut off
    ],
    methods_reader: ["S1 | lighter than 3 g | A2 | d$mass > 5 | the cutoff is 5 in the code | DIFFERENT", "S3 | square-root transformed | A3 | sqrt(d$speed) | the code takes a square root of speed | DIFFERENT"],
  };
  for (const [reader, rows] of Object.entries(replies)) {
    await writeFile(join(dir, `${reader}.txt`), rows.join("\n"));
    const r = await script("bench.mjs", ["--reader", reader, "--out", join(dir, "replies"), "--reply-file", join(dir, `${reader}.txt`), paper()]);
    assert.equal(r.code, 0, r.stderr);
  }
  const base = { paper: "P1", file: "snails.R" };
  const key = [
    { ...base, id: "s1", role: "seed", kind: "cutoff", line: 2, old: "d <- d[d$mass > 3, ]", new: "d <- d[d$mass > 5, ]", sentence: "Snails lighter than 3 g were left out.", names: ["5", "mass"], other_lines: [] },
    { ...base, id: "s2", role: "seed", kind: "added step", line: 6, old: "", new: "head(d, -10)", sentence: "", names: ["ten"], other_lines: [] },
    { ...base, id: "s3", role: "seed", kind: "added step", line: 1, old: "", new: "another file", sentence: "", names: ["csv"], other_lines: [{ file: "snails.R", line: 4 }] },
    { ...base, id: "c1", role: "control", kind: "test", line: 4, old: "", new: "", sentence: "", names: ["Wilcoxon signed-rank"] },
    { ...base, id: "c2", role: "control", kind: "transformation", line: 3, old: "", new: "", sentence: "", names: ["square root", "sqrt"] },
  ];
  await writeFile(join(dir, "key.jsonl"), key.map((k) => JSON.stringify(k)).join("\n"));
  const files = (await readdir(join(dir, "replies"))).map((f) => join(dir, "replies", f));
  const score = async (which: string[]) => {
    const r = await script("score.mjs", ["--papers", join(dir, "papers"), "--key", join(dir, "key.jsonl"), "--details", join(dir, "details.json"), ...which]);
    assert.equal(r.code, 0, r.stderr);
    return { ...r, results: JSON.parse(await readFile(join(dir, "details.json"), "utf8")) };
  };
  assert.ok(files.every((f) => f.includes(".replay.")), "a replay does not take the place of a paid run");
  const both = await score(files);
  assert.equal(both.results.length, 1, "the two readings are joined");
  const [r] = both.results;
  assert.deepEqual(
    [r.counts.seeds, r.counts.hits, r.counts.sure, r.counts.controls, r.counts.flags, r.counts.different, r.counts.not_in_paper, r.counts.other_unsure],
    [3, 2, 1, 2, 1, 1, 1, 0],
  );
  assert.deepEqual([r.counts.unreadable, r.counts.unconfirmed, r.counts.moved, r.counts.unsure, r.counts.false_quotes, r.counts.missing], [1, 1, 0, 1, 0, 0]);
  assert.deepEqual(r.places.map((p: any) => [p.id, p.found, p.by.length]), [["s1", true, 2], ["s2", true, 1], ["s3", false, 0], ["c1", false, 0], ["c2", true, 1]]);
  assert.match(both.stderr, /P1 s3: its new text is not at its line/);
  assert.match(both.stdout, /^cutoff: 1 of 1$/m);
  assert.ok(!/snail |lighter|Wilcoxon/.test(both.stdout), "findings stay out of the standard output");

  const [alone] = (await score(files.filter((f) => f.includes("methods_reader")))).results;
  assert.deepEqual([alone.counts.hits, alone.counts.missing], [1, 1]);

  // A step taken out is found by its sentence, and ".4" does not name "4".
  await writeFile(join(dir, "key.jsonl"), [
    { ...base, id: "d1", role: "seed", kind: "removed", line: 1, old: "d <- d[d$tide < 2, ]", new: "", sentence: "Speed was square-root transformed.", names: ["square-root"] },
    { ...base, id: "d2", role: "seed", kind: "cutoff", line: 2, old: "", new: "", sentence: "", names: ["4"] },
  ].map((k) => JSON.stringify(k)).join("\n"));
  await writeFile(join(dir, "gone.txt"), "S3 | square-root transformed | - | - | no line takes a square root | NOT_IN_CODE\nS1 | lighter than 3 g | A2 | d$mass > 5 | the code has .4 | DIFFERENT");
  const g = await script("bench.mjs", ["--reader", "methods_reader", "--run", "2", "--out", join(dir, "gone"), "--reply-file", join(dir, "gone.txt"), paper()]);
  assert.equal(g.code, 0, g.stderr);
  const [removed] = (await score((await readdir(join(dir, "gone"))).map((f) => join(dir, "gone", f)))).results;
  assert.deepEqual(removed.places.map((p: any) => [p.id, p.found, p.sure]), [["d1", true, true], ["d2", false, false]]);
});

test("the claims sheet holds the unchecked claims with the authors' own files, and stays out of the repository", async () => {
  await mkdir(join(dir, "own/P1/code"), { recursive: true });
  await writeFile(join(dir, "own/P1/paper.txt"), "Snails on two walls\nMethods\nSpeed was compared with a Wilcoxon test. </script><script>alert(1)</script>");
  await writeFile(join(dir, "own/P1/code/snails.R"), "d <- 1\nt.test(d)\n");
  const claim = (note: string, sure: boolean, line: string, verdict = "DIFFERENT") => ({ note, sure, verdict, lines: [`snails.R line ${line}`], sentences: [] });
  await writeFile(join(dir, "claims.json"), JSON.stringify([{ name: "P1 model run1", others: [claim("runs a t test", true, "2: t.test(d)"), claim("a guess", false, "1: d <- 1"), claim("sets d", true, "1: d <- 2", "NOT_IN_PAPER")] }]));
  const args = ["--details", join(dir, "claims.json"), "--papers", join(dir, "own"), "--out"];
  const r = await script("claims-sheet.mjs", [...args, join(dir, "sheet.html")]);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, "2 claims in 1 papers: 1 differ, 1 not in the paper\n1 cited lines read otherwise in the authors' own script (a planted change is near or on them)\n");
  const html = await readFile(join(dir, "sheet.html"), "utf8");
  assert.equal(html.match(/<script/g)!.length, 2, "the paper's text opens no element");
  const data = JSON.parse(/id="data">([^<]*)</.exec(html)![1]!);
  assert.deepEqual(data.claims.map((c: any) => [c.claim, c.type, c.lines]), [["runs a t test", "differs", [{ path: "snails.R", line: 2 }]], ["sets d", "missing", [{ path: "snails.R", line: 1, changed: true }]]]);
  assert.match(data.papers.P1.sections.at(-1).text, /<script>alert/);
  const inside = await script("claims-sheet.mjs", [...args, join(EVAL, "sheet.html")]);
  assert.equal(inside.code, 2);
  const count = async (answers: object[]) => {
    await writeFile(join(dir, "answers.json"), JSON.stringify(answers));
    return script("claims-sheet.mjs", ["--answers", join(dir, "answers.json")]);
  };
  const one = { paper: "P1", n: 1, type: "differs", answer: "confirmed" };
  assert.equal((await count([one, { paper: "P1", n: 2, type: "missing", answer: null }])).stdout, "differs: 1 confirmed, 0 false, 0 unclear, 0 not answered\nmissing: 0 confirmed, 0 false, 0 unclear, 1 not answered\n");
  assert.equal((await count([one, one])).code, 2, "a claim counted twice");
});
