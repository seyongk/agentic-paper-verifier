// The Inspector's overview says what the published files say: every agent, each tool where it runs, and no private field.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateManifest, validateNetworkDefinition, type LoadedNetwork } from "../../../packages/core/src/index.ts";
import { siteOverview } from "../src/lib/site-overview.ts";

const file = (name: string) => JSON.parse(readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8"));
const BASE = "https://verifier.example/";
const load = (raw: unknown, links: Record<string, string> = {}): LoadedNetwork => {
  const definition = validateNetworkDefinition(raw, { codedTools: true }).value!;
  return { name: "paper_verifier", siteBase: BASE, origin: new URL(BASE).origin, definitionUrl: `${BASE}paper_verifier.network.json`, definition, frontMan: definition.tools[0]!.name, agents: new Map(definition.tools.map((a) => [a.name, a])), links };
};

test("the overview of this site's own files", () => {
  const raw = file("paper_verifier.network.json");
  const o = siteOverview(validateManifest(file("agent-manifest.json")).value!, load(raw, { methods_critic: "https://critic.example/methods_critic" }));
  assert.equal(o.address, "https://verifier.example/paper_verifier");
  assert.deepEqual(o.takes.map((t) => t.name), ["request"]);
  assert.deepEqual(o.agents.map((a) => a.name), raw.tools.filter((t: { instructions?: string }) => t.instructions).map((t: { name: string }) => t.name));
  const lead = o.agents[0]!.uses;
  assert.deepEqual(lead.filter((u) => u.where === "site").map((u) => u.origin), ["https://critic.example", "https://replication-desk.pages.dev"]);
  const all = o.agents.flatMap((a) => a.uses);
  assert.equal(all.filter((u) => u.where === "mcp").length, 1);
  assert.ok(all.some((u) => u.where === "sandbox" && u.name === "check_p_value") && all.some((u) => u.where === "page" && u.name === "search_paper"));
  assert.deepEqual(o.effects, { read: 7, reversible: 2, irreversible: 0 });
  assert.deepEqual(o.privateFields, { sent: [], accepted: [], returned: [] });
});

test("a private field, an unbound partner and a missing effects list are shown as such", () => {
  const manifest = validateManifest(file("agent-manifest.json")).value!;
  const agent = (allow: unknown) => ({ link_slots: { partner: {} }, tools: [{ name: "front", instructions: "Answer.", function: { description: "Answers." }, allow, tools: ["partner"] }] });
  const one = siteOverview({ ...manifest, actions: undefined } as never, load(agent({ to_downstream: { sly_data: { paper_id: true, email: false } } })));
  assert.deepEqual(one.privateFields, { sent: ["paper_id"], accepted: [], returned: [] });
  assert.deepEqual(one.agents[0]!.uses, [{ where: "site", name: "partner (not bound)" }]);
  assert.equal(one.effects, null);
  // The runtime reads a plain sly_data rule only where to_downstream has none, and only for what is sent.
  assert.deepEqual(siteOverview(manifest, load(agent({ sly_data: true }))).privateFields, { sent: "all", accepted: [], returned: [] });
  assert.deepEqual(siteOverview(manifest, load(agent({ sly_data: true, to_downstream: { sly_data: [] }, from_downstream: { sly_data: { email: "contact" } }, to_upstream: { sly_data: ["score"] } }))).privateFields, { sent: [], accepted: ["email as contact"], returned: ["score"] });
});

test("an MCP server named by a descriptor is one, whatever its address", () => {
  const raw = { tools: [{ name: "front", instructions: "Answer.", function: { description: "Answers." }, tools: [{ url: "https://tools.example/v1" }] }] };
  const o = siteOverview(validateManifest(file("agent-manifest.json")).value!, load(raw));
  assert.deepEqual(o.agents[0]!.uses, [{ where: "mcp", name: "tools.example", origin: "https://tools.example" }]);
});
