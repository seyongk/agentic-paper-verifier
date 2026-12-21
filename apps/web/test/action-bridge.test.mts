// The action bridge other agent sites load before they run paper_verifier (nsdeploy-actions-v1).
// Without it the reference runtime framed `<site>/undefined`, offered its visitor a popup and
// never ran the network.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import test from "node:test";

const pub = new URL("../public/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("agent-manifest.json", pub), "utf8"));

test("the manifest names a bridge page that is published, with the manifest it reads", () => {
  const bridge = manifest.actions?.bridge;
  assert.equal(typeof bridge, "string", "agent-manifest.json actions.bridge is missing");
  const page = new URL(bridge, pub);
  assert.ok(existsSync(page), `${bridge} is not in public/`);
  const html = readFileSync(page, "utf8");
  const src = /<script type="module" src="([^"]+)"/.exec(html)?.[1];
  assert.ok(src && existsSync(new URL(src, page)), "the bridge page loads no module script that exists");
  const own = JSON.parse(readFileSync(new URL("./agent-manifest.json", page), "utf8"));
  assert.equal(own.networks?.[0]?.name, manifest.networks[0].name);
  assert.equal(own.actions?.version, 1);
  const headers = readFileSync(new URL("_headers", pub), "utf8");
  for (const path of ["/bridge/action-bridge.html", "/bridge/action-bridge"]) {
    const rule = new RegExp(`^${path.replaceAll("/", "\\/").replaceAll(".", "\\.")}\\n {2}! Content-Security-Policy\\n {2}Content-Security-Policy: (?![^\\n]*frame-ancestors)`, "m");
    assert.match(headers, rule, `${path} must be frameable by other sites`);
  }
  // A wildcard would also cover the index.html Pages and preview serve for unknown paths.
  assert.doesNotMatch(headers, /^\/bridge\/\*/m);
});

test("the bridge answers a caller with an empty catalog and refuses every action", async () => {
  const listeners: Array<(e: unknown) => void> = [];
  const posted: unknown[] = [];
  const parent = { postMessage: (m: unknown) => posted.push(m) };
  const g = globalThis as Record<string, unknown>;
  g["window"] = { opener: null, parent, addEventListener: (_: string, f: (e: unknown) => void) => listeners.push(f) };
  g["document"] = { body: { textContent: "" } };
  try {
    await import(new URL("bridge/action-bridge.js", pub).href);
    assert.deepEqual(posted[0], { protocol: "nsdeploy-actions-v1", type: "ready" });
    const { port1, port2 } = new MessageChannel();
    const replies: unknown[] = [];
    const got = new Promise<void>((done) => {
      port1.onmessage = ({ data }) => {
        replies.push(data);
        if (replies.length === 2) done();
      };
    });
    // A message from another window than the one that framed it is ignored.
    for (const f of listeners) f({ source: {}, origin: "https://other.example", data: { protocol: "nsdeploy-actions-v1", type: "connect" }, ports: [port2] });
    for (const f of listeners) f({ source: parent, origin: "https://caller.example", data: { protocol: "nsdeploy-actions-v1", type: "connect" }, ports: [port2] });
    port1.postMessage({ id: 1, type: "catalog" });
    port1.postMessage({ id: 2, type: "execute", name: "read_paper_section", args: {}, requestId: "r1" });
    await got;
    port1.close();
    assert.deepEqual(replies, [
      { id: 1, ok: true, value: [] },
      { id: 2, ok: false, error: "This site shares no actions with other sites." },
    ]);
  } finally {
    delete g["window"];
    delete g["document"];
  }
});
