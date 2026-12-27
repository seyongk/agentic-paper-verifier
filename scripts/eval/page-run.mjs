// Whole runs of the code comparison through the page itself: paste the paper, attach its scripts,
// choose OpenRouter, ask, wait for the answer. Stores what the readers wrote in the form of bench.mjs,
// so that score.mjs counts it.
//
//   OPENROUTER_API_KEY=... PLAYWRIGHT_CORE=/path/to/playwright-core/index.mjs CHROME=/path/to/chrome \
//     node scripts/eval/page-run.mjs --site https://agentic-paper-verifier.pages.dev/ --out DIR PAPER_DIR...
//
// PAPER_DIR        {paper.txt, code/}, as draw-papers.mjs writes it
// --out            folder outside the repository: DIR/<paper>.page.run<N>.{json,png} with every request and
//                  what the page showed, and DIR/readers/ with one result per reader for score.mjs
// --run            number of the repeat (default 1); a run that exists is skipped
// --max-seconds    from the question to the answer (default 180): then Stop is pressed and the run has failed
// --max-requests   model requests (default 6): a run with more has failed. A failed run has no rows, so it finds nothing
// --min-left       stop when fewer free requests than this are left today (default 6)
//
// Papers run one after the other. Node carries the page's model requests on, since Chromium drops long ones
// when the machine's network changes. It hands each reply over in one piece, after the model has finished, so
// the page's limit on thinking (`think_ms`) never applies here, as it does for a visitor; bench.mjs keeps it. The key goes into the page's key field only and is taken out of
// everything stored. Standard output has times and counts, no findings. Exit: 0 done, 2 usage, 3 quota.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

process.umask(0o077);
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const QUESTION = "Does the attached code do what this paper says was done? List every difference, each with the file, the line number and the paper's sentence.";
const fail = (message, code = 2) => {
  console.error(message);
  process.exit(code);
};
const { values: opt, positionals: papers } = parseArgs({
  allowPositionals: true,
  options: {
    site: { type: "string", default: "http://localhost:4173/" },
    out: { type: "string" },
    run: { type: "string", default: "1" },
    model: { type: "string", default: "nvidia/nemotron-3.5-super-vl:free" },
    "max-seconds": { type: "string", default: "180" },
    "max-requests": { type: "string", default: "6" },
    "min-left": { type: "string", default: "6" },
  },
});
const { OPENROUTER_API_KEY: key, PLAYWRIGHT_CORE: playwright, CHROME: chrome } = process.env;
if (!opt.out || !papers.length) fail("Give --out DIR and at least one paper folder.");
if (!key || !playwright || !chrome) fail("Set OPENROUTER_API_KEY, PLAYWRIGHT_CORE and CHROME.");
for (const n of ["run", "max-seconds", "max-requests"]) if (!/^[1-9]\d*$/.test(opt[n])) fail(`--${n} is a positive integer`);
const out = resolve(opt.out);
if (!relative(REPO, out).startsWith("..")) fail("--out must be outside the repository: results quote the papers.");

const clean = (text) => text.replaceAll(key, "(key)").replace(/\b(?:user|org)_[A-Za-z0-9]{16,}\b/g, "(account)");
const network = await (await fetch(new URL("paper_verifier.network.json", opt.site))).json();
const readers = network.tools.filter((t) => ["code_reader", "methods_reader"].includes(t.name));
const events = (raw = "") => raw.split(/\r?\n/).flatMap((l) => {
  try {
    return l.startsWith("data:") ? [JSON.parse(l.slice(5))] : [];
  } catch {
    return [];
  }
});
async function requestsLeft() {
  const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key}` } });
  return (await res.json()).data?.free_model_daily_requests?.remaining ?? 0;
}

const { chromium } = await import(pathToFileURL(resolve(playwright)).href);
const browser = await chromium.launch({ executablePath: chrome, chromiumSandbox: true });
await mkdir(join(out, "readers"), { recursive: true });

async function ask(dir) {
  const page = await (await browser.newContext({ viewport: { width: 1536, height: 1024 } })).newPage();
  const requests = [];
  const errors = [];
  const began = performance.now();
  const seconds = () => Math.round((performance.now() - began) / 100) / 10;
  page.on("pageerror", (e) => errors.push(clean(String(e)).slice(0, 300)));
  await page.route("https://openrouter.ai/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.continue();
    const r = { started: seconds(), body: route.request().postDataJSON() };
    requests.push(r);
    try {
      const res = await route.fetch({ timeout: 290_000 });
      Object.assign(r, { status: res.status(), raw: clean(await res.text()) });
      await route.fulfill({ response: res, body: r.raw });
    } catch (err) {
      r.error = clean(String(err)).slice(0, 200);
      await route.abort().catch(() => {});
    }
    r.ended = seconds();
  });

  await page.goto(opt.site, { waitUntil: "networkidle" });
  const text = readFileSync(join(dir, "paper.txt"), "utf8");
  await page.getByRole("button", { name: "Paste", exact: true }).click();
  await page.getByRole("textbox", { name: "Paper text" }).fill(text);
  await page.getByLabel("Paper title").fill(text.split("\n")[0].slice(0, 200));
  await page.locator("input[type=file][multiple]").setInputFiles(readdirSync(join(dir, "code")).sort().map((f) => join(dir, "code", f)));
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Use this paper" }).click();
  if (!(await page.getByLabel("Model provider").isVisible())) await page.getByText("Use your own model").first().click();
  await page.getByLabel("Model provider").selectOption("openrouter");
  await page.locator('[data-agent-check="key"]').fill(key);
  await page.locator('[data-agent-check="key-save"]').click();
  await page.getByLabel("Model name").fill(opt.model);
  await page.getByLabel("Model name").blur();
  await page.locator('[data-agent-check="input"]').fill(QUESTION);
  const sent = seconds();
  await page.locator('[data-agent-check="send"]').click();
  await page.waitForTimeout(1000);
  const stop = page.locator('button:has-text("Stop")');
  let late = false;
  while (await stop.count()) {
    const dialog = page.locator("dialog[open]");
    if (await dialog.count()) await dialog.getByRole("button", { name: /^Allow( once)?$/ }).click().catch(() => {});
    if (!late && seconds() - sent > Number(opt["max-seconds"])) {
      late = true;
      await stop.first().click().catch(() => {});
    }
    await page.waitForTimeout(200);
  }
  const took = Math.round((seconds() - sent) * 10) / 10;
  await page.waitForTimeout(1500); // the report opens by itself
  const image = await page.screenshot();
  const shown = clean(await page.locator("main").innerText());
  await page.context().close();
  return { seconds: took, late, errors, requests, shown, image };
}

for (const dir of papers) {
  const paper = basename(resolve(dir));
  const name = `${paper}.page.run${opt.run}`;
  if (existsSync(join(out, `${name}.json`))) {
    console.log(`${name}: exists, skipped`);
    continue;
  }
  const left = await requestsLeft();
  if (left < Number(opt["min-left"])) {
    await browser.close();
    fail(`${left} free requests left today: stopped before ${name}.`, 3);
  }
  const { image, ...run } = await ask(dir);
  const answered = readers.map((spec) => {
    const own = run.requests.filter((r) => r.body?.messages?.[0]?.content?.startsWith(spec.instructions.trim()));
    const replies = own.map((r) => {
      const all = events(r.raw);
      return { started: r.started, ended: r.ended, status: r.status, text: all.map((e) => e.choices?.[0]?.delta?.content ?? "").join(""), finish: all.flatMap((e) => e.choices?.[0]?.finish_reason ?? []).at(-1) ?? null, usage: all.findLast((e) => e.usage)?.usage ?? null };
    });
    return { spec, replies };
  });
  // The report's title stands on the page only when the comparison ended with an answer.
  const finished = !run.late && run.requests.length <= Number(opt["max-requests"]) && run.shown.includes("Code compared with the paper");
  const settings = { model: opt.model, effort: "page", stars: "on", site: opt.site, question: QUESTION, max_seconds: Number(opt["max-seconds"]), max_requests: Number(opt["max-requests"]) };
  const at = new Date().toISOString();
  for (const { spec, replies } of answered) {
    const rows = finished ? (replies.findLast((r) => r.finish && r.text.trim())?.text ?? null) : null;
    const requests = replies.map(({ text: _, ...r }) => r);
    await writeFile(join(out, "readers", `${paper}.${spec.name}.page.run${opt.run}.json`), `${JSON.stringify({ paper, reader: spec.name, direction: spec["x-run_last"].args.direction, run: Number(opt.run), at, settings, seconds: run.seconds, rows, requests }, null, 1)}\n`, { flag: "wx" });
  }
  await writeFile(join(out, `${name}.png`), image);
  await writeFile(join(out, `${name}.json`), `${JSON.stringify({ paper, run: Number(opt.run), at, settings, finished, ...run }, null, 1)}\n`, { flag: "wx" });
  console.log(`${name}: ${finished ? "finished" : "FAILED"}, ${run.seconds} s, ${run.requests.length} requests (${run.requests.map((r) => r.status ?? "aborted").join(", ")})${run.errors.length ? `, ${run.errors.length} page errors` : ""}`);
  if (run.requests.some((r) => r.raw?.includes("free-models-per-day"))) {
    await browser.close();
    fail("The free requests of today are used up.", 3);
  }
}
await browser.close();
