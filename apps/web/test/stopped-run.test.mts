// A run the visitor stops reads as stopped in the activity log, not as a failure.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { AgentRuntime, ScriptedRouter, loadSite, loadNetwork, resolveLimits, type RuntimeEvent } from "../../../packages/core/src/index.ts";
import { createVerifierActions, VERIFIER_ACTIONS } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../src/demo/paper.ts";
import { createDemoPolicy } from "../src/demo/script.ts";
import { logRows } from "../src/lib/trace.ts";

const PAGE = "http://localhost:5173";
const fakeFetch = (async (input: RequestInfo | URL) => {
  const name = String(input).replace(`${PAGE}/`, "");
  if (!/^[\w.-]+\.(json|js)$/.test(name)) return new Response("not found", { status: 404 });
  return new Response(await readFile(fileURLToPath(new URL(`../public/${name}`, import.meta.url)), "utf8").catch(() => "{}"));
}) as typeof fetch;

test("stopping a run leaves no failed step in the log", async () => {
  const site = await loadSite(`${PAGE}/`, fakeFetch);
  const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const stop = new AbortController();
  const events: RuntimeEvent[] = [];
  const runtime = new AgentRuntime({
    pageOrigin: PAGE,
    router: new ScriptedRouter(createDemoPolicy(() => DEMO_PAPER), { thinkMs: 20, chunkDelayMs: 0 }),
    consent: { request: async () => ({ approved: false, scope: "once" }) },
    limits: resolveLimits({}),
    actions: createVerifierActions({ origin: PAGE, getPaper: () => DEMO_PAPER, onReport: () => {}, fetch: fakeFetch }),
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: [],
    fetch: fakeFetch,
    onEvent: (e) => {
      events.push(e);
      if (e.type === "tool.completed") stop.abort(new DOMException("Stopped", "AbortError"));
    },
  });
  const result = await runtime.run({ network, input: "Verify the key claims of this paper.", signal: stop.signal });
  assert.equal(result.status, "aborted");
  const rows = logRows(events, network);
  assert.deepEqual(rows.filter((r) => r.tone === "bad").map((r) => r.title), []);
  assert.equal(rows.at(-1)!.title, "Run stopped by you");
  assert.ok(rows.some((r) => r.title === "Verification Lead stopped"));
});
