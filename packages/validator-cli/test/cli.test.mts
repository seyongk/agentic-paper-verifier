// apv-validate against fake sites (no network): this site's own published files, and broken variants.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { hasErrors, siteBaseOf, UnreadableSite, validateSite } from "../src/validate-site.ts";

const PUB = fileURLToPath(new URL("../../../apps/web/public/", import.meta.url));
const SITE = "https://site.example/";
const own = {
  "agent-manifest.json": await readFile(`${PUB}agent-manifest.json`, "utf8"),
  "paper_verifier.network.json": await readFile(`${PUB}paper_verifier.network.json`, "utf8"),
  "links.json": JSON.stringify({ version: 1, networks: { paper_verifier: { methods_critic: "https://partner.example/methods_critic" } } }),
};
const fakeFetch = (files: Record<string, string>) =>
  (async (input: RequestInfo | URL) => {
    const path = String(input).slice(SITE.length);
    return path in files ? new Response(files[path]) : new Response("not found", { status: 404 });
  }) as typeof fetch;

const cases: [string, () => Promise<void>][] = [
  ["this site's published files pass", async () => {
    const r = await validateSite(SITE, fakeFetch(own));
    assert.equal(hasErrors(r), false, JSON.stringify(r, null, 2));
    assert.deepEqual(r.networks.map((n) => n.name), ["paper_verifier"]);
  }],
  // An unbound link slot is not an error: the runtime simply does not offer that partner.
  ["a missing links.json is no issue", async () => {
    const { "links.json": _, ...rest } = own;
    const r = await validateSite(SITE, fakeFetch(rest));
    assert.deepEqual(r.issues, []);
    assert.equal(hasErrors(r), false, JSON.stringify(r.networks[0]!.issues));
  }],
  ["an unusable links.json is a warning, as the runtime ignores it", async () => {
    const r = await validateSite(SITE, fakeFetch({ ...own, "links.json": "{not json" }));
    assert.equal(r.issues[0]?.severity, "warning");
    assert.match(r.issues[0]!.message, /ignores this links\.json/);
  }],
  ["a listed network that is missing or broken is an error", async () => {
    const { "paper_verifier.network.json": _, ...rest } = own;
    const missing = await validateSite(SITE, fakeFetch(rest));
    assert.ok(missing.networks[0]!.issues.some((i) => i.severity === "error" && /404/.test(i.message)), JSON.stringify(missing.networks[0]));
    const net = JSON.parse(own["paper_verifier.network.json"]);
    net.tools[0].tools.push("no_such_agent");
    const broken = await validateSite(SITE, fakeFetch({ ...own, "paper_verifier.network.json": JSON.stringify(net) }));
    assert.ok(broken.networks[0]!.issues.some((i) => i.code === "missing_reference" && i.path.startsWith("/tools/0/tools/")));
  }],
  ["an invalid manifest is reported; an unreadable one throws", async () => {
    const r = await validateSite(SITE, fakeFetch({ "agent-manifest.json": JSON.stringify({ networks: "x" }) }));
    assert.ok(r.issues.some((i) => i.path.startsWith("agent-manifest.json") && i.severity === "error"));
    await assert.rejects(validateSite(SITE, fakeFetch({})), UnreadableSite);
    await assert.rejects(validateSite("http://site.example/", fakeFetch(own)), UnreadableSite);
  }],
  // The runtime runs coded tools only from a bundle on the site's own origin (resolveCodedTools).
  ["coded tools from a bundle on another origin are an error, as the runtime rejects them", async () => {
    const m = JSON.parse(own["agent-manifest.json"]);
    m.coded_tools.bundle = "https://other.example/verifier-tools.js";
    const r = await validateSite(SITE, fakeFetch({ ...own, "agent-manifest.json": JSON.stringify(m) }));
    assert.ok(r.networks[0]!.issues.some((i) => i.code === "unsupported_executable"), JSON.stringify(r.networks[0]!.issues));
  }],
  ["the site can be given as its base, its manifest or a page", async () => {
    assert.equal(siteBaseOf("https://a.example/x/agent-manifest.json"), "https://a.example/x/");
    assert.equal(siteBaseOf("https://a.example/x"), "https://a.example/x/");
    assert.equal(siteBaseOf("https://a.example/x/?q=1#h"), "https://a.example/x/");
    assert.equal(siteBaseOf("https://a.example/x/index.html"), "https://a.example/x/");
    assert.equal(siteBaseOf("https://a.example"), "https://a.example/");
  }],
  ["exit code 2 for bad usage and for an unreadable site", async () => {
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const run = (args: string[]) => promisify(execFile)(process.execPath, [cli, ...args]).then(() => 0, (e: { code: number }) => e.code);
    assert.equal(await run([]), 2);
    assert.equal(await run(["http://127.0.0.1:9/"]), 2);
  }],
  ["exit code 0 for a valid site and 1 for errors, with the --json report", async () => {
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    let files: Record<string, string> = own;
    const server = createServer((req, res) => {
      const path = (req.url ?? "/").slice(1);
      if (path in files) res.writeHead(200, { "content-type": "application/json" }).end(files[path]);
      else res.writeHead(404).end();
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const site = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
    const run = (args: string[]) => promisify(execFile)(process.execPath, [cli, ...args]).then((r) => ({ code: 0, out: r.stdout }), (e: { code: number; stdout: string }) => ({ code: e.code, out: e.stdout }));
    try {
      const ok = await run([site, "--json"]);
      assert.equal(ok.code, 0, ok.out);
      const report = JSON.parse(ok.out);
      assert.equal(report.site, site);
      assert.deepEqual(report.networks.map((n: { name: string }) => n.name), ["paper_verifier"]);
      const net = JSON.parse(own["paper_verifier.network.json"]);
      net.tools[0].tools.push("no_such_agent");
      files = { ...own, "paper_verifier.network.json": JSON.stringify(net) };
      assert.equal((await run([site])).code, 1);
    } finally {
      server.close();
    }
  }],
];
let failed = 0;
for (const [name, fn] of cases) {
  try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message.slice(0, 400)); }
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
