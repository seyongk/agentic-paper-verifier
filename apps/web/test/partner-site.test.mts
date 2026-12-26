// Methods Critic, our second agent site: its own page runs on the specification's reference runtime,
// and its one tool is shared with other sites through that runtime's action bridge.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { validateManifest, validateNetworkDefinition } from "../../../packages/core/src/index.ts";
import { powerTTest } from "../../../packages/core/src/verifier/effect.ts";
import { registerActions as onPage } from "../../peer-methods-critic/src/site-actions.ts";
import { registerActions as onBridge } from "../../peer-methods-critic/src/bridge-actions.ts";
import { smallestDetectableEffect } from "../../peer-methods-critic/src/sensitivity.ts";

const SITE = fileURLToPath(new URL("../../peer-methods-critic/", import.meta.url));
const json = async (path: string) => JSON.parse(await readFile(`${SITE}public/${path}`, "utf8"));
const errors = (r: { issues: Array<{ severity: string }> }) => r.issues.filter((i) => i.severity === "error");
const HEADLINE = new RegExp(/\/(effects of d = .+?)\/\.exec/.exec(await readFile(`${SITE}src/page.ts`, "utf8"))![1]!);
const { ActionRegistry } = await import(`${SITE}public/runtime/actions.js`);

test("the published files are valid, and the agent's tool is the one the manifest offers", async () => {
  const manifest = await json("agent-manifest.json");
  const network = await json("methods_critic.network.json");
  assert.deepEqual(errors(validateManifest(manifest)), []);
  assert.deepEqual(errors(validateNetworkDefinition(network, { frontMan: "methods_critic", links: {} })), []);
  assert.deepEqual(network.tools[0].tools, manifest.actions.agentTools.map((n: string) => `website_${n}`));
  assert.deepEqual(manifest.networks[0].sample_queries, network.metadata.sample_queries);
});

test("the reference runtime registers the action for this page, and for every other site as a read", async () => {
  const { actions } = await json("agent-manifest.json");
  for (const [register, availability, callers] of [[onPage, "local-only", []], [onBridge, "bridge", ["*"]]] as const) {
    const registry = new ActionRegistry();
    const scope = { base: "https://partner.example", network: "methods_critic" };
    register({ register: (a) => registry.register(scope, a) });
    const entries = [...registry.entries.values()];
    assert.deepEqual(entries.map((e) => [e.name, e.effect, e.availability, e.callerOrigins]), [[actions.agentTools[0], "read", availability, callers]]);
  }
});

test("the smallest detectable effect is the d that has 80% power, and a refused input is an answer", () => {
  // Reference values from a separate numerical integration of the noncentral t distribution.
  for (const [request, d] of [[{ design: "independent", n1: 30, n2: 30 }, 0.7356], [{ design: "paired", n1: 24 }, 0.5972]] as const) {
    const answer = smallestDetectableEffect(request);
    assert.ok(answer.ok && Math.abs(answer.detectable_d_80! - d) < 0.0005, JSON.stringify(answer));
    const power = powerTTest({ ...request, d: answer.detectable_d_80! });
    assert.ok(Math.abs(power.power - 0.8) < 0.001);
    assert.equal(power.detectable_d_80, answer.detectable_d_80);
    assert.equal(/Here d is d_z/.test(answer.explanation), request.design === "paired");
    // The page's large number is read out of the sentence (page.ts), so that the two never differ.
    assert.equal(Number(HEADLINE.exec(answer.explanation)?.[1]), Math.ceil(d * 1000) / 1000);
  }
  assert.deepEqual(smallestDetectableEffect({ design: "independent", n1: 30 }), { ok: false, reason: "Independent groups need n2, an integer of at least 2." });
  assert.equal(smallestDetectableEffect({ design: "paired", n1: Number.NaN }).ok, false);
});

test("other sites may frame the bridge and nothing else, and both pages use the one copy of the runtime", async () => {
  const headers = (await readFile(`${SITE}public/_headers`, "utf8")).split("\n");
  const policy = (path: string) => headers[headers.indexOf(path) + 1] ?? "";
  for (const page of ["/", "/caller/"]) assert.match(policy(page), /frame-ancestors 'none'/, page);
  for (const page of ["/bridge/action-bridge.html", "/bridge/action-bridge"]) assert.match(policy(page), /default-src 'none'(?!.*frame-ancestors)/, page);
  assert.match(policy("/runtime/sandbox-worker.js"), /script-src blob:; connect-src 'none'/);
  const caller = await readFile(`${SITE}public/caller/caller.js`, "utf8");
  assert.deepEqual([...caller.matchAll(/["'`]([^"'`]*runtime\/[^"'`]+)/g)].map((m) => m[1]), ["../runtime/engine.js", "../runtime/trace.js", "../runtime/sandbox-worker.js"]);
});
