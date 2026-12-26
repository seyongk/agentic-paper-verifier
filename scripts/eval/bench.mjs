// Asks a model for one reader's half of the code comparison, once per paper, and stores what came
// back. The request is the page's own: the published network's prompt, run by the same runtime,
// actions and router class; only the settings named below differ. Parsing, checks and scoring work
// on the stored file (score.mjs), so changing them costs no request.
//
//   OPENROUTER_API_KEY=... node scripts/eval/bench.mjs --reader code_reader --out DIR PAPER_DIR...
//   node scripts/eval/bench.mjs --reader code_reader --out DIR --reply-file rows.txt PAPER_DIR
//
// PAPER_DIR       {paper.txt, code/}, as draw-papers.mjs writes it
// --reader        code_reader or methods_reader
// --out           folder for the results, outside the repository: they quote the papers
// --effort        medium (as published), off, or default (the model's own; the thinking clock stays)
// --stars         on (as published) or off: the marks on lines that probably decide something
// --model         default nvidia/nemotron-3.5-super-vl:free
// --prompt-file   text that takes the place of the reader's instructions
// --ask           text that takes the place of the closing line after the numbered text
// --max-tokens    output limit in place of the published one
// --max-seconds   give up after this time, --max-requests: after this many model requests. The run then has no rows
// --run           number of the repeat (default 1); a result that exists is never overwritten or paid for
//                 twice. A replay has a file name of its own. A run refused before the first token is stored as *.refused-<time>.json and can be repeated
// --min-left      stop when fewer free requests than this are left today (default 5; one paper takes
//                 1 request, 2 when the model thinks too long, at most 7). 0 does not ask, for a paid model
// --reply-file    a stored reply instead of a model: a result of this script, or a text with rows
//
// The key is read from OPENROUTER_API_KEY only; it, and the account's user_id in OpenRouter's
// errors, are taken out of everything stored. Exit: 0 done, 1 a reader failed, 2 usage, 3 quota.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AgentRuntime, OpenAICompatibleRouter, loadNetwork, loadSite, resolveLimits } from "../../packages/core/src/index.ts";
import { MAX_LIMITS } from "../../packages/core/src/runtime/limits.ts";
import { buildPack, createVerifierActions, VERIFIER_ACTIONS } from "../../packages/core/src/verifier/index.ts";
import { readPaperFolder } from "./paper-folder.mjs";

process.umask(0o077);
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const PUBLIC = join(REPO, "apps/web/public");
const PAGE = "https://bench.invalid";
const OPENROUTER = "https://openrouter.ai/api/v1";
const READERS = ["code_reader", "methods_reader"];
const QUESTION = "Does the attached code do what this paper says was done? List every difference, each with the file, the line number and the paper's sentence.";

const fail = (message, code = 2) => {
  console.error(message);
  process.exit(code);
};
let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      reader: { type: "string" },
      out: { type: "string" },
      effort: { type: "string", default: "medium" },
      stars: { type: "string", default: "on" },
      model: { type: "string", default: "nvidia/nemotron-3.5-super-vl:free" },
      "prompt-file": { type: "string" },
      ask: { type: "string" },
      "max-tokens": { type: "string" },
      "max-seconds": { type: "string" },
      "max-requests": { type: "string" },
      run: { type: "string", default: "1" },
      "min-left": { type: "string", default: "5" },
      "reply-file": { type: "string" },
    },
  });
} catch (err) {
  fail(err.message);
}
const { values: opt, positionals: papers } = args;
if (!opt.out || !papers.length) fail("Give --out DIR and at least one paper folder.");
if (!READERS.includes(opt.reader)) fail(`--reader is one of ${READERS.join(", ")}`);
if (!["medium", "off", "default"].includes(opt.effort)) fail("--effort is medium, off or default");
if (!["on", "off"].includes(opt.stars)) fail("--stars is on or off");
if (!/^[1-9]\d*$/.test(opt.run)) fail("--run is a positive integer");
if (!/^\d+$/.test(opt["min-left"])) fail("--min-left is a whole number");
for (const n of ["max-tokens", "max-seconds", "max-requests"]) if (opt[n] && !/^[1-9]\d*$/.test(opt[n])) fail(`--${n} is a positive integer`);
const out = resolve(opt.out);
if (!relative(REPO, out).startsWith("..")) fail("--out must be outside the repository: results quote the papers.");
const key = process.env.OPENROUTER_API_KEY;
if (!opt["reply-file"] && !key) fail("Set OPENROUTER_API_KEY, or give --reply-file.");

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const git = (...a) => execFileSync("git", ["-C", REPO, ...a], { encoding: "utf8" }).trim();

/** Without the key and the account's id, which OpenRouter puts next to `error`. */
const clean = (text) =>
  (key ? text.replaceAll(key, "(key)") : text)
    .replace(/,\s*"user_id"\s*:\s*(?:"[^"]*"|null)|"user_id"\s*:\s*(?:"[^"]*"|null)\s*,?/g, "")
    .replace(/\b(?:user|org)_[A-Za-z0-9]{16,}\b/g, "(account)");

const events = (raw) => raw.split(/\r?\n/).flatMap((l) => {
  if (!l.startsWith("data:")) return [];
  try {
    return [JSON.parse(l.slice(5))];
  } catch {
    return [];
  }
});

/** The stored reply as a provider would stream it; of a stored result, its last request. */
function streamOf(text) {
  try {
    const raw = JSON.parse(text).requests?.at(-1)?.raw;
    if (typeof raw === "string") return raw;
  } catch {
    // not a stored result
  }
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
}
const reply = opt["reply-file"] ? streamOf(await readFile(opt["reply-file"], "utf8")) : null;

/** Free requests left today (OpenRouter's GET /api/v1/key). */
async function requestsLeft() {
  const res = await fetch(`${OPENROUTER}/key`, { headers: { Authorization: `Bearer ${key}` } });
  const text = await res.text();
  if (!res.ok) fail(`OpenRouter did not say how many requests are left (HTTP ${res.status}): ${clean(text).slice(0, 300)}`, 3);
  const quota = JSON.parse(text).data?.free_model_daily_requests;
  const left = quota?.remaining ?? quota?.limit - quota?.used;
  if (!Number.isFinite(left)) fail("OpenRouter's answer has no count of free requests left; --min-left 0 runs without it.", 3);
  return left;
}

// The published files, read from the working tree under an origin of their own.
const publicFetch = async (url) => {
  const name = String(url).slice(PAGE.length + 1);
  return ["agent-manifest.json", "paper_verifier.network.json"].includes(name) ? new Response(await readFile(join(PUBLIC, name))) : new Response("", { status: 404 });
};
const network = await loadNetwork(await loadSite(`${PAGE}/`, publicFetch), "paper_verifier", { fetch: publicFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
const published = network.agents.get(opt.reader);
const { effort: _, ...turn } = published["x-turn"];
const prompt = opt["prompt-file"] ? await readFile(opt["prompt-file"], "utf8") : null;
const reader = { ...published, ...(prompt === null ? {} : { instructions: prompt }), "x-turn": { ...turn, ...(opt["max-tokens"] ? { max_tokens: Number(opt["max-tokens"]) } : {}), ...(opt.effort === "default" ? {} : { effort: opt.effort }) }, ...(opt.ask ? { "x-ask": opt.ask } : {}) };
// The reader answers the visitor itself: the lead and code_checker only pass the question on.
const alone = { ...network, frontMan: reader.name, agents: new Map(network.agents).set(reader.name, reader) };

async function ask(dir) {
  const paper = await readPaperFolder(dir);
  const requests = [];
  const began = performance.now();
  const seconds = () => Math.round((performance.now() - began) / 10) / 100;

  /** Keeps every byte the router reads, also of a stream it gives up. */
  const recordingFetch = async (url, init) => {
    if (opt["max-requests"] && requests.length >= Number(opt["max-requests"])) throw new Error("--max-requests reached");
    const { messages, ...settings } = JSON.parse(init.body);
    const r = { started: seconds(), settings, messages: { chars: messages.reduce((n, m) => n + m.content.length, 0), sha256: sha256(JSON.stringify(messages)) }, raw: "" };
    requests.push(r);
    const res = reply === null ? await fetch(url, init) : new Response(reply, { headers: { "content-type": "text/event-stream" } });
    r.status = res.status;
    r.answered = seconds(); // the response's headers
    if (!res.body) return res;
    const decoder = new TextDecoder();
    const tap = new TransformStream({
      transform(chunk, controller) {
        r.raw += decoder.decode(chunk, { stream: true });
        r.ended = seconds();
        controller.enqueue(chunk);
      },
    });
    return new Response(res.body.pipeThrough(tap), { status: res.status, headers: res.headers });
  };

  let rows = null;
  const runtime = new AgentRuntime({
    pageOrigin: PAGE,
    router: new OpenAICompatibleRouter({ mode: "byok", provider: "openrouter", baseUrl: OPENROUTER, model: opt.model, apiKey: key || "none" }, { fetch: recordingFetch }),
    consent: { request: async () => ({ approved: false, scope: "once" }) },
    limits: resolveLimits({ maxElapsedMs: opt["max-seconds"] ? Number(opt["max-seconds"]) * 1000 : MAX_LIMITS.maxElapsedMs }),
    actions: createVerifierActions({ origin: PAGE, getPaper: () => paper, onReport: () => {} }).map((a) =>
      a.name === "get_code_comparison_text" && opt.stars === "off" ? { ...a, handler: async () => ({ outcome: "succeeded", data: buildPack(paper, false).text }) }
      : a.name === "check_code_rows" ? { ...a, handler: (given, ctx) => ((rows = given.rows), a.handler(given, ctx)) }
      : a,
    ),
    peerPolicy: { mode: "closed" },
    allowedPeers: [],
    fetch: publicFetch,
    codedTools: { run: async () => Promise.reject(new Error("not used")) },
  });
  const res = await runtime.run({ network: alone, input: QUESTION });

  for (const r of requests) {
    const all = events(r.raw);
    r.usage = all.findLast((e) => e.usage)?.usage ?? null;
    r.finish = all.flatMap((e) => e.choices?.[0]?.finish_reason ?? []).at(-1) ?? null;
    r.raw = clean(r.raw);
  }
  return {
    paper: basename(resolve(dir)),
    reader: reader.name,
    direction: reader["x-run_last"].args.direction,
    run: Number(opt.run),
    at: new Date().toISOString(),
    git: { hash: git("rev-parse", "HEAD"), changed: git("status", "--porcelain", "--", "packages/core/src", "apps/web/public", "scripts/eval") !== "" },
    settings: {
      model: opt.model,
      effort: opt.effort,
      stars: opt.stars,
      prompt: prompt === null ? "published" : basename(opt["prompt-file"]),
      instructions_sha256: sha256(reader.instructions),
      turn: reader["x-turn"],
      question: QUESTION,
      ask: reader["x-ask"],
      max_seconds: opt["max-seconds"] ?? null,
      max_requests: opt["max-requests"] ?? null,
      ...(reply === null ? {} : { reply_file: basename(opt["reply-file"]) }),
    },
    status: res.status,
    error: res.error ? clean(res.error.message) : null,
    seconds: seconds(),
    /** What the reader wrote, as the checks got it; null when it gave no text. */
    rows: rows === null || res.status !== "completed" ? null : clean(rows),
    checked: clean(res.answer),
    requests,
  };
}

await mkdir(out, { recursive: true });
const slug = (s) => s.replace(/[^\w.-]+/g, "-");
let failed = 0;
for (const dir of papers) {
  const name = [basename(resolve(dir)), opt.reader, slug(opt.model.split("/").at(-1)), opt.effort, `stars-${opt.stars}`, ...(reply === null ? [] : ["replay"]), ...(prompt === null ? [] : [slug(basename(opt["prompt-file"], extname(opt["prompt-file"])))]), `run${opt.run}`].join(".");
  const file = join(out, `${name}.json`);
  if (existsSync(file)) {
    console.log(`${name}: exists, skipped`);
    continue;
  }
  const least = Number(opt["min-left"]);
  if (reply === null && least > 0) {
    const left = await requestsLeft();
    if (left < least) fail(`${left} free requests left today, fewer than --min-left ${least}: stopped before ${name}.`, 3);
  }
  const result = await ask(dir);
  // Refused: the provider answered with an error and no token was written. Any other failure counts as a run.
  const wrote = result.requests.some((r) => events(r.raw).some((e) => e.choices?.some((c) => c.delta?.content || c.delta?.reasoning || c.delta?.reasoning_details?.length || c.delta?.tool_calls?.length)));
  const answered = wrote || !result.requests.some((r) => r.status >= 400 || events(r.raw).some((e) => e.error));
  await writeFile(answered ? file : join(out, `${name}.refused-${result.at.replace(/\W/g, "")}.json`), `${JSON.stringify(result, null, 1)}\n`, { flag: "wx" });
  const tokens = (get) => result.requests.reduce((n, r) => n + (get(r.usage ?? {}) ?? 0), 0);
  console.log(`${name}: ${result.rows === null ? `no rows (${result.error ?? result.checked})` : result.checked} ${result.requests.length} request(s), ${result.seconds} s, ${tokens((u) => u.completion_tokens)} output tokens, ${tokens((u) => u.completion_tokens_details?.reasoning_tokens)} of them hidden`);
  if (result.rows === null) failed++;
  if (result.requests.at(-1)?.raw.includes("free-models-per-day")) fail("The free requests of today are used up.", 3);
}
process.exit(failed ? 1 : 0);
