// Fail-closed paths of coded tools: tampered bundle, imports, missing class, foreign-origin
// bundle, and a runtime without a runner. No network.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CodedToolSandbox, RuntimeError, loadSite, loadNetwork, type CodedToolExecutor } from "../../../packages/core/src/index.ts";
const PUB = fileURLToPath(new URL("../../../apps/web/public", import.meta.url));
const bundle = await readFile(`${PUB}/verifier-tools.js`, "utf8");
const manifest = JSON.parse(await readFile(`${PUB}/agent-manifest.json`, "utf8"));
const network = await readFile(`${PUB}/paper_verifier.network.json`, "utf8");
const integrity: string = manifest.coded_tools.integrity;

let served = bundle;
let executed = 0;
const fetchFake = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.endsWith("/verifier-tools.js")) return new Response(served);
  if (url.endsWith("/agent-manifest.json")) return new Response(JSON.stringify(currentManifest));
  if (url.endsWith("/paper_verifier.network.json")) return new Response(network);
  return new Response("", { status: 404 });
}) as typeof fetch;
const exec: CodedToolExecutor = {
  async execute(job) {
    executed++;
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    const Tool = mod[job.className.split(".").pop()!];
    if (!Tool) throw new Error(`The bundle has no class "${job.className}".`);
    return JSON.parse(JSON.stringify(new Tool().invoke(job.args)));
  },
};
const req = (over: Partial<{ integrity: string | null; className: string; args: Record<string, unknown> }> = {}) => ({
  bundleUrl: "https://site.example/verifier-tools.js",
  integrity: over.integrity === undefined ? integrity : over.integrity,
  className: over.className ?? "verifier_tools.GrimCheck",
  args: (over.args ?? { mean: "20.45", n: 30 }) as never,
  signal: new AbortController().signal,
});

// 1. Genuine bundle with its digest runs; GRIM finds 20.45 impossible for n = 30.
{
  const r = (await new CodedToolSandbox(exec, { fetch: fetchFake }).run(req())) as { consistent: boolean };
  assert.equal(r.consistent, false);
  console.log("PASS genuine bundle runs");
}
// 2. One changed byte: rejected before execution.
{
  served = bundle.replace("Cannot check", "Cannot chek");
  const before = executed;
  await assert.rejects(new CodedToolSandbox(exec, { fetch: fetchFake }).run(req()), (e: unknown) => e instanceof RuntimeError && /does not match its published integrity/.test(e.message));
  assert.equal(executed, before);
  served = bundle;
  console.log("PASS tampered bundle rejected before it runs");
}
// 3. A bundle that imports other code is rejected even without a digest.
{
  served = `import x from "https://evil.example/x.js";\n${bundle}`;
  await assert.rejects(new CodedToolSandbox(exec, { fetch: fetchFake }).run(req({ integrity: null })), (e: unknown) => e instanceof RuntimeError && /self-contained/.test(e.message));
  served = `const m = await import("/x?" + 1);\n${bundle}`;
  await assert.rejects(new CodedToolSandbox(exec, { fetch: fetchFake }).run(req({ integrity: null })), (e: unknown) => e instanceof RuntimeError && /self-contained/.test(e.message));
  served = bundle;
  console.log("PASS importing bundles rejected");
}
// 4. Unknown class and bad arguments surface as tool errors.
{
  const sb = new CodedToolSandbox(exec, { fetch: fetchFake });
  await assert.rejects(sb.run(req({ className: "verifier_tools.Nope" })), (e: unknown) => e instanceof RuntimeError && e.code === "tool_error" && /no class/.test(e.message));
  await assert.rejects(sb.run(req({ className: "verifier_tools.CheckPValue", args: { test: "q", value: "1", reported_p: ".05", comparator: "=" } })), (e: unknown) => e instanceof RuntimeError && /Cannot check/.test(e.message));
  console.log("PASS unknown class and bad arguments");
}
// 5. Loading: a runtime without a runner, or a bundle on another origin, rejects the network.
let currentManifest = manifest;
{
  const site = await loadSite("https://site.example/", fetchFake);
  await assert.rejects(loadNetwork(site, "paper_verifier", { fetch: fetchFake, siteActions: new Set(["get_paper_outline", "read_paper_section", "search_paper", "read_code_file", "lookup_scholarly_record", "publish_report"]) }), (e: unknown) => e instanceof RuntimeError && /coded tool/.test(e.message));
  const ok = await loadNetwork(site, "paper_verifier", { fetch: fetchFake, codedTools: true, siteActions: new Set(["get_paper_outline", "read_paper_section", "search_paper", "read_code_file", "lookup_scholarly_record", "publish_report"]) });
  assert.equal(ok.codedTools?.bundleUrl, "https://site.example/verifier-tools.js");
  currentManifest = { ...manifest, coded_tools: { ...manifest.coded_tools, bundle: "https://cdn.other.example/verifier-tools.js" } };
  const foreign = await loadSite("https://site.example/", fetchFake);
  await assert.rejects(loadNetwork(foreign, "paper_verifier", { fetch: fetchFake, codedTools: true, siteActions: new Set(["get_paper_outline", "read_paper_section", "search_paper", "read_code_file", "lookup_scholarly_record", "publish_report"]) }), (e: unknown) => e instanceof RuntimeError && /coded tool/.test(e.message));
  currentManifest = { ...manifest, coded_tools: { bundle: "verifier-tools.js", integrity: "md5-abc" } };
  // An integrity value with no supported digest loads the site but none of its coded tools.
  const unverifiable = await loadSite("https://site.example/", fetchFake);
  assert.equal(unverifiable.manifest.coded_tools, undefined);
  assert.ok(unverifiable.manifestIssues.some((i) => i.severity === "warning" && /integrity/.test(i.message)));
  await assert.rejects(loadNetwork(unverifiable, "paper_verifier", { fetch: fetchFake, codedTools: true, siteActions: new Set(["get_paper_outline", "read_paper_section", "search_paper", "read_code_file", "lookup_scholarly_record", "publish_report"]) }), (e: unknown) => e instanceof RuntimeError && /coded tool/.test(e.message));
  // Multi-hash metadata whose strongest digest matches runs the bundle.
  currentManifest = { ...manifest, coded_tools: { bundle: "verifier-tools.js", integrity: `sha256-WRONG ${integrity}` } };
  const multi = await loadNetwork(await loadSite("https://site.example/", fetchFake), "paper_verifier", { fetch: fetchFake, codedTools: true, siteActions: new Set(["get_paper_outline", "read_paper_section", "search_paper", "read_code_file", "lookup_scholarly_record", "publish_report"]) });
  assert.ok(await new CodedToolSandbox(exec, { fetch: fetchFake }).run({ ...req(), integrity: multi.codedTools!.integrity }));
  currentManifest = manifest;
  console.log("PASS loading rules");
}
console.log("ALL PASS");
