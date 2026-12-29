// The checks offered to a browser's own agent (WebMCP), and the files that tell agents what the site
// has: llms.txt, robots.txt and the Agentic Resource Discovery catalog.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CodedToolSandbox, loadNetwork, loadSite, type CodedToolExecutor } from "../../../packages/core/src/index.ts";
import { parsePlainTextPaper, VERIFIER_ACTIONS } from "../../../packages/core/src/verifier/index.ts";
import { modelContextOf, pageTools, registerPageTools, type PageTool } from "../src/lib/page-tools.ts";

const ROOT = fileURLToPath(new URL("../public/", import.meta.url));
const SITE = "https://agentic-paper-verifier.pages.dev/";
const file = (name: string) => readFileSync(ROOT + name, "utf8");
const fakeFetch = (async (input: RequestInfo | URL) => {
  const name = String(input).replace("http://localhost:5173/", "");
  if (name === "links.json") return new Response(JSON.stringify({ version: 1, networks: {} }));
  return existsSync(ROOT + name) ? new Response(file(name)) : new Response("not found", { status: 404 });
}) as typeof fetch;
const executor: CodedToolExecutor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    return JSON.parse(JSON.stringify(new (mod[job.className.split(".").pop()!])().invoke(job.args)));
  },
};
const site = await loadSite("http://localhost:5173/", fakeFetch);
const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
const asked: unknown[] = [];
const tools = pageTools({
  network,
  codedTools: new CodedToolSandbox(executor, { fetch: fakeFetch }),
  pageOrigin: "http://localhost:5173",
  open: async (ref) => (asked.push(ref), { paper: parsePlainTextPaper(Array.from({ length: 40 }, (_, i) => `Item ${i + 1} differed, t(58) = 2.1${i % 10}, p = .3${i % 10}.`).join(" "), "A made-up paper") }) as never,
});
const call = (name: string, input: unknown) => tools.find((t) => t.name === name)!.execute(input);

test("the tools keep to WebMCP's limits and all only read", () => {
  assert.deepEqual(tools.map((t) => t.name), ["check_paper_text", "check_open_access_paper", "check_p_value", "grim_check", "check_percentage", "check_ratio_ci"]);
  for (const t of tools) {
    assert.ok(t.name.length <= 30 && t.description.length > 20 && t.description.length <= 500, t.name);
    assert.equal(t.annotations.readOnlyHint, true);
    for (const [name, p] of Object.entries(t.inputSchema.properties ?? {})) assert.ok(name.length <= 30 && p.description && p.description.length <= 150, `${t.name}.${name}`);
  }
});

test("a sentence is checked by the same rules as a paper on the page", async () => {
  const answer = await call("check_paper_text", { text: "Recall rose, t(149) = 1.301, p = .044. Speed did not, t(58) = 1.00, p = .32." });
  assert.match(answer, /^1 of 2 checked items has numbers that disagree\.\n- numbers disagree: t\(149\) = 1\.301, p = \.044\. .*gives p = 0\.19/);
  assert.match(answer, /not which one is wrong\.$/);
  assert.match(await call("check_paper_text", { text: "Nothing is reported here." }), /^No printed result was found/);
});

test("a paper is read by its number, and a long answer says how much it left out", async () => {
  const answer = await call("check_open_access_paper", { id: "PMC1234567" });
  assert.deepEqual(asked, [{ pmcid: "PMC1234567" }]);
  assert.match(answer, /^A made-up paper\n\d+ of 40 checked items have numbers that disagree\./);
  assert.ok(answer.length <= 1500, `${answer.length}`);
  const listed = answer.split("\n").filter((l) => l.startsWith("- ")).length;
  const left = Number(/\n(\d+) more not listed here/.exec(answer)?.[1]);
  assert.equal(listed + left, 40);
});

test("a single check runs the network's own coded tool, and a wrong input is answered with the reason", async () => {
  assert.equal(JSON.parse(await call("check_p_value", { test: "t", value: "2.10", df1: 58, reported_p: ".02", comparator: "=" })).consistent, false);
  assert.match(JSON.parse(await call("check_p_value", { test: "F", value: "2.304", df1: 4, df2: 436, reported_p: "0.049", comparator: "=", wilks_lambda: "0.957" })).explanation, /the printed F is the number that disagrees/);
  assert.match(await call("check_p_value", { test: "t" }), /^Error: "value" is required\./);
  assert.match(await call("check_p_value", { test: "t", value: "abc", df1: 58, reported_p: ".02", comparator: "=" }), /^Error: Cannot check/);
  assert.equal(await call("check_open_access_paper", { id: "hello" }), "Error: Not a PMCID or DOI.");
  assert.match(await call("check_paper_text", "text"), /^Error: /);
});

test("the tools are registered with a signal, and one the browser refuses does not stop the rest", async () => {
  const warn = console.warn;
  console.warn = () => {};
  const seen: string[] = [];
  const page = new AbortController();
  const context = { registerTool: async (t: PageTool, o?: { signal?: AbortSignal }) => { assert.equal(o?.signal, page.signal); if (t.name === "grim_check") throw new Error("no"); seen.push(t.name); } };
  assert.deepEqual(await registerPageTools(context, tools, page.signal), seen);
  assert.equal(seen.length, tools.length - 1);
  console.warn = warn;
  assert.equal(modelContextOf({}), null, "a browser without WebMCP");
});

test("the files for agents name what the site really has", () => {
  const llms = file("llms.txt");
  assert.match(llms, /^# [^\n]+\n\n> /);
  for (const t of tools) assert.ok(llms.includes(`\`${t.name}\``), t.name);
  for (const [, path] of llms.matchAll(/https:\/\/agentic-paper-verifier\.pages\.dev\/([\w./-]*)/g)) {
    assert.ok(["", "real-papers", "links.json", "paper_verifier"].includes(path!) || existsSync(ROOT + path), path);
  }
  assert.match(file("robots.txt"), new RegExp(`^Agentmap: ${SITE}\\.well-known/ard\\.json$`, "m"));
  assert.ok(readFileSync(`${ROOT}../index.html`, "utf8").includes('<link rel="ard" href="/.well-known/ard.json" />'));

  const { entries } = JSON.parse(file(".well-known/ard.json")) as { entries: Record<string, any>[] };
  const worker = readFileSync(`${ROOT}../../mcp-effect-size/src/index.ts`, "utf8");
  for (const e of entries) {
    assert.match(e["identifier"], /^urn:air:agentic-paper-verifier\.pages\.dev:[a-z]+:[a-z_-]+$/);
    assert.ok(e["displayName"] && ("url" in e) !== ("data" in e), "exactly one of url and data");
    assert.ok(e["representativeQueries"].length >= 2 && e["representativeQueries"].length <= 5);
    for (const c of e["capabilities"]) assert.ok("url" in e ? network.agents.has(c) : worker.includes(`"${c}"`), c);
    if (e["data"]) {
      assert.equal(e["type"], "application/mcp-server-card+json");
      assert.ok(e["data"].description.length <= 100, "a server card's description has at most 100 characters");
      assert.ok(worker.includes(`version: "${e["data"].version}"`));
    }
  }
  assert.ok(existsSync(`${ROOT}404.html`), "without it Cloudflare Pages answers a missing file with the app's HTML");
});
