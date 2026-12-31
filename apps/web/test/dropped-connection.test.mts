// A browser that changes networks drops what is open. A read is then sent once more; a tool call is not.
import assert from "node:assert/strict";
import test from "node:test";
import { fetchPublicJson, McpHttpClient } from "@apv/core";
import { createVerifierActions } from "@apv/core/verifier";
import { DEMO_PAPER } from "../src/demo/paper.ts";

/** A connection that drops the first `drops` times for each request, then answers. */
function web(answer: (url: string, body: any) => unknown, drops = 1) {
  const sent: string[] = [];
  const doFetch = async (url: any, init: any = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    const what = body?.method ?? String(url);
    sent.push(what);
    init.signal?.throwIfAborted();
    if (what !== "notifications/initialized" && sent.filter((s) => s === what).length <= drops) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answer(String(url), body)), { headers: { "content-type": "application/json" } });
  };
  return { sent, fetch: doFetch as typeof fetch };
}
const mcp = (_: string, body: any) => ({ jsonrpc: "2.0", id: body.id, result: body.method === "tools/list" ? { tools: [{ name: "t" }] } : { content: [{ type: "text", text: "ok" }] } });
const signal = () => new AbortController().signal;

test("another site's files and an MCP server's tool list survive one dropped connection", async () => {
  const site = web(() => ({ a: 1 }));
  assert.deepEqual(await fetchPublicJson("https://x.example/links.json", site.fetch), { a: 1 });
  const server = web(mcp);
  assert.deepEqual((await new McpHttpClient("https://x.example/mcp", server.fetch).listTools(signal())).map((t) => t.name), ["t"]);
  assert.deepEqual(server.sent, ["initialize", "initialize", "notifications/initialized", "tools/list", "tools/list"]);
});

test("a tool call is sent once, since it may have run", async () => {
  const server = web(mcp);
  await assert.rejects(new McpHttpClient("https://x.example/mcp", server.fetch).callTool("t", {}, signal()), /Could not reach MCP server/);
  assert.equal(server.sent.filter((s) => s === "tools/call").length, 1);
});

test("the OpenAlex lookup survives one too, and a site that stays away is asked twice, no more", async () => {
  const openalex = web(() => ({ id: "https://openalex.org/W1", title: "T", referenced_works_count: 0 }));
  const lookup = createVerifierActions({ getPaper: () => DEMO_PAPER, onReport: () => {}, fetch: openalex.fetch, origin: "https://a.example" } as any).find((a) => a.name === "lookup_scholarly_record")!;
  assert.equal((await lookup.handler({ doi: "10.1/x" }, { signal: signal(), slyData: {} } as any)).outcome, "succeeded");
  const away = createVerifierActions({ getPaper: () => DEMO_PAPER, onReport: () => {}, fetch: web(() => ({}), 9).fetch, origin: "https://a.example" } as any).find((a) => a.name === "lookup_scholarly_record")!;
  await assert.rejects(away.handler({ doi: "10.1/x" }, { signal: signal(), slyData: {} } as any) as Promise<unknown>, /^Error: OpenAlex could not be reached\.$/);
  const down = web(() => ({}), 9);
  await assert.rejects(fetchPublicJson("https://x.example/links.json", down.fetch), /Could not read/);
  assert.equal(down.sent.length, 2);
});

test("a run stopped before the second time asks nothing again, and does not wait for it", async () => {
  const stop = new AbortController();
  const site = web(() => ({}));
  const from = performance.now();
  setTimeout(() => stop.abort(new Error("stopped")), 30);
  await assert.rejects(fetchPublicJson("https://x.example/links.json", site.fetch, stop.signal), /stopped/);
  assert.equal(site.sent.length, 1);
  assert.ok(performance.now() - from < 200);
});
