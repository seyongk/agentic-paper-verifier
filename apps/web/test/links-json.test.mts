// The build's links.json: a deploy that forgets the partner URL must fail, since the site would
// still pass Stage 1 conformance with the partner silently missing.
import assert from "node:assert/strict";
import { linksJson } from "../vite.config.ts";

function build(value: string | undefined): { error?: string; links?: unknown } {
  const before = process.env["APV_METHODS_CRITIC_URL"];
  if (value === undefined) delete process.env["APV_METHODS_CRITIC_URL"];
  else process.env["APV_METHODS_CRITIC_URL"] = value;
  try {
    const plugin = linksJson("build");
    let links: unknown;
    const ctx = {
      error(message: string): never { throw new Error(message); },
      warn() {},
      emitFile(file: { source: string }) { links = JSON.parse(file.source); return ""; },
    };
    try {
      (plugin.generateBundle as unknown as (this: typeof ctx) => void).call(ctx);
    } catch (e) {
      return { error: (e as Error).message };
    }
    return { links };
  } finally {
    if (before === undefined) delete process.env["APV_METHODS_CRITIC_URL"];
    else process.env["APV_METHODS_CRITIC_URL"] = before;
  }
}

const cases: [string, () => void][] = [
  ["unset or blank fails the build", () => {
    assert.match(build(undefined).error ?? "", /Set APV_METHODS_CRITIC_URL/);
    assert.match(build("  ").error ?? "", /Set APV_METHODS_CRITIC_URL/);
  }],
  ["none publishes no partner on purpose", () => {
    assert.deepEqual(build("none").links, { version: 1, networks: { paper_verifier: {} } });
  }],
  ["an https URL is bound", () => {
    assert.deepEqual(build("https://apv-methods-critic.pages.dev/methods_critic").links, { version: 1, networks: { paper_verifier: { methods_critic: "https://apv-methods-critic.pages.dev/methods_critic" } } });
  }],
  ["plain http is refused except on localhost", () => {
    assert.match(build("http://partner.example/methods_critic").error ?? "", /https URL/);
    assert.equal(build("http://localhost:5174/methods_critic").error, undefined);
    assert.equal(build("http://localhost").error, undefined);
    assert.equal(build("HTTPS://apv-methods-critic.pages.dev/methods_critic").error, undefined);
    assert.deepEqual(build("None").links, { version: 1, networks: { paper_verifier: {} } });
    // A user name hides the real host; these are not URLs at all.
    for (const bad of ["http://localhost:x@evil.example/m", "https://", "https://a b"]) assert.match(build(bad).error ?? "", /https URL/, bad);
  }],
];
let failed = 0;
for (const [name, fn] of cases) {
  try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); }
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
