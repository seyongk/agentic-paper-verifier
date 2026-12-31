// A site that neither answers nor refuses (a firewall that drops the request does the same) must cost
// a run one answer, not all its time.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { fetchPublicJson, McpHttpClient } from "@apv/core";
import { createVerifierActions } from "@apv/core/verifier";
import { DEMO_PAPER } from "../src/demo/paper.ts";
import { fetchFreeModelStatus } from "../src/lib/free-model.ts";
import { openArticle } from "../src/lib/pmc.ts";

/** The limits asked for, each cut to 20 ms; Node's own timer would not keep the test alive. */
let limits: number[];
const real = AbortSignal.timeout, fetched = globalThis.fetch;
beforeEach(() => {
  limits = [];
  AbortSignal.timeout = (ms) => {
    limits.push(ms);
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException("signal timed out", "TimeoutError")), 20);
    return c.signal;
  };
});
afterEach(() => { AbortSignal.timeout = real; globalThis.fetch = fetched; });

/** Never answers a request that `silent` names; the others get `answer`, whose body may be silent too. */
function web(silent: (what: string) => boolean, answer: (what: string, body: any) => unknown = () => ({})) {
  const sent: string[] = [];
  const hang = (signal: AbortSignal) => new Promise<never>((_, no) => signal.addEventListener("abort", () => no(signal.reason), { once: true }));
  const doFetch = async (url: any, init: any = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    const what = body?.method ?? String(url);
    sent.push(what);
    if (silent(what)) return hang(init.signal);
    const text = answer(what, body);
    if (text !== "silent body") return new Response(JSON.stringify(text), { headers: { "content-type": "application/json" } });
    return new Response(new ReadableStream({ start: (c) => void init.signal.addEventListener("abort", () => c.error(init.signal.reason), { once: true }) }), { headers: { "content-type": "application/json" } });
  };
  return { sent, fetch: doFetch as typeof fetch };
}
const mcp = (_: string, body: any) => ({ jsonrpc: "2.0", id: body.id, result: { tools: [] } });
const outer = () => new AbortController().signal;
const lookup = (f: typeof fetch) => createVerifierActions({ getPaper: () => DEMO_PAPER, onReport: () => {}, fetch: f, origin: "https://a.example" } as any).find((a) => a.name === "lookup_scholarly_record")!;
const look = (f: typeof fetch) => lookup(f).handler({ doi: "10.1/x" }, { signal: outer(), slyData: {} } as any);

test("another site's file is given up after 15 s, whether its headers or its body do not come, and is not asked for again", async () => {
  for (const site of [web(() => true), web(() => false, () => "silent body")]) {
    await assert.rejects(fetchPublicJson("https://x.example/agent-manifest.json", site.fetch, outer()), { code: "peer_fetch_failed", message: "Could not read https://x.example/agent-manifest.json: the site did not answer within 15 s." });
    assert.equal(site.sent.length, 1);
  }
  assert.deepEqual(limits, [15_000, 15_000]);
});

test("an MCP server gets 15 s for its tool list and 60 s for a call", async () => {
  const list = web((w) => w === "tools/list", mcp);
  await assert.rejects(new McpHttpClient("https://x.example/mcp", list.fetch).listTools(outer()), /https:\/\/x\.example did not answer tools\/list within 15 s\./);
  const call = web((w) => w === "tools/call", mcp);
  await assert.rejects(new McpHttpClient("https://x.example/mcp", call.fetch).callTool("t", {}, outer()), { code: "unknown_outcome", message: "MCP server https://x.example did not answer tools/call within 60 s." }, "it may have run");
  assert.equal(call.sent.filter((s) => s === "tools/call").length, 1);
  await assert.rejects(new McpHttpClient("https://x.example/mcp", web((w) => w.startsWith("notifications/"), mcp).fetch).listTools(outer()), /did not answer notifications\/initialized within 15 s\./);
});

test("the OpenAlex lookup says that it had no answer, and keeps the record when only the references stay silent", async () => {
  await assert.rejects(look(web(() => true).fetch), /^Error: OpenAlex did not answer within 15 s\.$/);
  const res = await look(web((w) => w.includes("filter=cited_by"), () => ({ id: "https://openalex.org/W1", title: "T", referenced_works_count: 3 })).fetch);
  assert.equal(res.outcome, "succeeded");
  await assert.rejects(look((async () => new Response("<html>")) as typeof fetch), /^Error: OpenAlex gave an answer this page cannot read\.$/);
  assert.match(JSON.stringify(res.data), /not checked for retractions: OpenAlex did not answer within 15 s\./);
});

test("the visitor's Stop is reported as a stop, not as a silent site", async () => {
  const stop = new AbortController();
  setTimeout(() => stop.abort(new Error("stopped")), 5);
  const body = new McpHttpClient("https://x.example/mcp", web(() => false, () => "silent body").fetch).listTools(stop.signal);
  await assert.rejects(Promise.all([fetchPublicJson("https://x.example/links.json", web(() => true).fetch, stop.signal), assert.rejects(body, /^Error: stopped$/)]), /^Error: stopped$/);
  await assert.rejects(body, /^Error: stopped$/);
});

test("PubMed Central and the shared model's state are given up too", async () => {
  const silent = web(() => true);
  globalThis.fetch = silent.fetch;
  await assert.rejects(openArticle({ pmcid: "PMC1" }, outer(), 0), /eutils\.ncbi\.nlm\.nih\.gov did not answer within 30 seconds\./);
  assert.equal(silent.sent.length, 1);
  assert.equal(await fetchFreeModelStatus(outer()), null);
});
