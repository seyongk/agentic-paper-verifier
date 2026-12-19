// Manifest fields the spec does not name never reject a site; SRI follows W3C matching.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { validateManifest } from "../../../packages/core/src/network/validate.ts";
import { verifyIntegrity } from "../../../packages/core/src/coded/sandbox.ts";

const base = { networks: [{ name: "n", front_man: "lead", hocon: "n.json" }] };
const v = (extra: object) => validateManifest({ ...base, ...extra });
const warns = (r: ReturnType<typeof v>) => r.issues.filter((i) => i.severity === "warning").map((i) => i.path);
const cases: [string, () => void | Promise<void>][] = [
  ["own manifest: valid, no issues", () => {
    const r = validateManifest(JSON.parse(readFileSync(fileURLToPath(new URL("../../../apps/web/public/agent-manifest.json", import.meta.url)), "utf8")));
    assert.equal(r.ok, true); assert.deepEqual(r.issues, []);
  }],
  ["no router, no policy: ok, closed, no warning", () => {
    const r = v({}); assert.equal(r.ok, true); assert.deepEqual(r.value!.peer_policy, { mode: "closed" }); assert.deepEqual(warns(r), []);
  }],
  ["peer_policy mode allowlist: closed + warning", () => {
    const r = v({ peer_policy: { mode: "allowlist", deny_origins: [] } }); assert.equal(r.ok, true); assert.deepEqual(r.value!.peer_policy, { mode: "closed" }); assert.deepEqual(warns(r), ["/peer_policy"]);
  }],
  ["open policy with deny_origins as a string: closed + warning", () => {
    const r = v({ peer_policy: { mode: "open", deny_origins: "https://bad.example" } }); assert.equal(r.value!.peer_policy.mode, "closed"); assert.deepEqual(warns(r), ["/peer_policy"]);
  }],
  ["unusable deny list keeps its denied origins", () => {
    for (const policy of [{ mode: "closed", deny_origins: ["https://x.example", 42] }, { mode: "open", deny_origins: ["https://x.example", null] }, { mode: "open", deny_origins: "https://x.example" }, { mode: "allowlist", deny_origins: ["https://x.example"] }]) {
      const r = v({ allowed_peers: ["https://x.example", "https://y.example"], peer_policy: policy });
      assert.deepEqual(r.value!.peer_policy, { mode: "closed", deny_origins: ["https://x.example"] }, JSON.stringify(policy));
    }
  }],
  ["valid open policy kept", () => {
    const r = v({ peer_policy: { mode: "open", deny_origins: ["https://bad.example"] } }); assert.deepEqual(r.value!.peer_policy, { mode: "open", deny_origins: ["https://bad.example"] }); assert.deepEqual(warns(r), []);
  }],
  ["llm_router without base_url: dropped + warning", () => {
    const r = v({ llm_router: { mode: "deterministic" } }); assert.equal(r.ok, true); assert.equal(r.value!.llm_router, undefined); assert.deepEqual(warns(r), ["/llm_router"]);
  }],
  ["allowed_peers as a string: empty + warning", () => {
    const r = v({ allowed_peers: "https://a.example" }); assert.deepEqual(r.value!.allowed_peers, []); assert.deepEqual(warns(r), ["/allowed_peers"]);
  }],
  ["coded_tools null: dropped, no warning", () => { const r = v({ coded_tools: null }); assert.equal(r.value!.coded_tools, undefined); assert.deepEqual(warns(r), []); }],
  ["coded_tools without bundle: dropped + warning", () => { const r = v({ coded_tools: { worker: true } }); assert.equal(r.ok, true); assert.equal(r.value!.coded_tools, undefined); assert.deepEqual(warns(r), ["/coded_tools"]); }],
  ["integrity null: bundle kept, no digest", () => { const r = v({ coded_tools: { bundle: "t.js", integrity: null } }); assert.equal(r.value!.coded_tools!.bundle, "t.js"); assert.equal(r.value!.coded_tools!.integrity, undefined); assert.deepEqual(warns(r), []); }],
  ["integrity md5 only: dropped (fail closed) + warning", () => { const r = v({ coded_tools: { bundle: "t.js", integrity: "md5-abc" } }); assert.equal(r.value!.coded_tools, undefined); assert.deepEqual(warns(r), ["/coded_tools"]); }],
  ["integrity a number: dropped + warning", () => { const r = v({ coded_tools: { bundle: "t.js", integrity: 5 } }); assert.equal(r.value!.coded_tools, undefined); assert.deepEqual(warns(r), ["/coded_tools"]); }],
  ["integrity empty string: no check + warning", () => { const r = v({ coded_tools: { bundle: "t.js", integrity: "  " } }); assert.equal(r.value!.coded_tools!.integrity, undefined); assert.deepEqual(warns(r), ["/coded_tools/integrity"]); }],
  ["integrity uppercase alg: kept", () => { const r = v({ coded_tools: { bundle: "t.js", integrity: "SHA384-abc" } }); assert.equal(r.value!.coded_tools!.integrity, "SHA384-abc"); assert.deepEqual(warns(r), []); }],
  ["integrity multi-hash: kept as is", () => { const r = v({ coded_tools: { bundle: "t.js", integrity: "sha256-A sha512-B" } }); assert.equal(r.value!.coded_tools!.integrity, "sha256-A sha512-B"); assert.deepEqual(warns(r), []); }],
  ["networks missing: still an error", () => { const r = validateManifest({}); assert.equal(r.ok, false); }],
];
const code = "export class A {}";
const h = (alg: string) => `${alg}-${createHash(alg).update(code, "utf8").digest("base64")}`;
const url = "https://site.example/t.js";
const pass = (i: string) => async () => { await verifyIntegrity(code, i, url); };
const fail = (i: string, re: RegExp) => async () => { await assert.rejects(verifyIntegrity(code, i, url), re); };
cases.push(
  ["sri single sha384", pass(h("sha384"))],
  ["sri weaker wrong + stronger right", pass(`sha256-WRONG ${h("sha384")}`)],
  ["sri stronger wrong + weaker right: fails (strongest only)", fail(`${h("sha384")} sha512-WRONG`, /does not match/)],
  ["sri two sha384, second right", pass(`sha384-WRONG ${h("sha384")}`)],
  ["sri with option", pass(`${h("sha512")}?ct=application/javascript`)],
  ["sri unknown alg ignored", pass(`md5-xyz  ${h("sha256")}`)],
  ["sri none supported: fails", fail("md5-xyz", /Unsupported integrity/)],
  ["sri uppercase alg matches", pass(h("sha384").replace("sha384", "SHA384"))],
  ["sri uppercase stronger wrong: fails", fail(`${h("sha256")} SHA512-AAAA`, /does not match/)],
  ["sri wrong digest: fails", fail("sha384-AAAA", /does not match/)],
);
let failed = 0;
for (const [name, fn] of cases) {
  try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); }
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
