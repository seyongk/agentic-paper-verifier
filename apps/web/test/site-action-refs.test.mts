// A bare website_<name> in another site's network is a site action: accepted, offered only where registered.
import assert from "node:assert/strict";
import { AgentRuntime, resolveLimits, validateNetworkDefinition, type LlmRouter, type LoadedNetwork, type ModelChunk, type ModelRequest } from "../../../packages/core/src/index.ts";

const def = {
  tools: [
    { name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["website_lookup", "helper"] },
    { name: "helper", function: { description: "Helper." }, instructions: "HELPER" },
  ],
};
let n = 0;
const ok = (msg: string) => { console.log("PASS", msg); n++; };

// Validation.
{
  const r = validateNetworkDefinition(def, { frontMan: "lead" });
  assert.equal(r.ok, true, JSON.stringify(r.issues));
  ok("another site's network: bare website_lookup accepted without siteActions");
}
{
  const r = validateNetworkDefinition(def, { frontMan: "lead", siteActions: new Set(["other"]) });
  assert.equal(r.ok, false);
  assert.match(r.issues.map((i) => i.message).join(" "), /references "website_lookup", but this page registers no site action "lookup"/);
  ok("own network: unregistered bare website_lookup is still an error");
}
{
  const r = validateNetworkDefinition(def, { frontMan: "lead", siteActions: new Set(["lookup"]) });
  assert.equal(r.ok, true);
  ok("own network: registered bare website_lookup accepted");
}
{
  const r = validateNetworkDefinition({ tools: [{ name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["website_"] }] }, { frontMan: "lead" });
  assert.equal(r.ok, false);
  ok("the bare prefix website_ alone is still missing");
}
{
  const r = validateNetworkDefinition({ tools: [{ name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["lookup_tool"] }] }, { frontMan: "lead" });
  assert.equal(r.ok, false);
  ok("an unprefixed unknown name is still missing");
}

// Engine.
const ORIGIN = "https://other.example";
const PAGE = "https://page.example";
function loaded(origin: string): LoadedNetwork {
  const r = validateNetworkDefinition(def, { frontMan: "lead" });
  return { name: "n", siteBase: `${origin}/`, origin, definitionUrl: `${origin}/n.json`, definition: r.value!, frontMan: "lead", agents: new Map(r.value!.tools.map((a) => [a.name, a])), links: {} };
}
function router(onLead: (req: ModelRequest) => ModelChunk[]): LlmRouter {
  return { profile: { provider: "x", model: "m", baseUrl: `${PAGE}/v1`, mode: "byok" } as any, origin: PAGE, async *complete(req) {
    const chunks = String(req.messages[0]?.content).startsWith("LEAD") ? onLead(req) : [{ type: "text", delta: "ok" } as ModelChunk, { type: "done", finishReason: "stop" } as ModelChunk];
    for (const c of chunks) yield c;
  } };
}
// The page's own network with the action registered: offered and callable.
{
  let tools: string[] = [];
  let called = 0;
  const r = router((req) => {
    tools = (req.tools ?? []).map((t) => t.function.name);
    if (!req.messages.some((m) => m.role === "tool")) return [{ type: "tool_call", call: { id: "a", type: "function", function: { name: "website_lookup", arguments: '{"q":"x"}' } } }, { type: "done", finishReason: "tool_calls" }];
    return [{ type: "text", delta: "Looked it up." }, { type: "done", finishReason: "stop" }];
  });
  const res = await new AgentRuntime({
    pageOrigin: PAGE, router: r, consent: { request: async () => ({ approved: true, scope: "once" }) }, limits: resolveLimits(), peerPolicy: { mode: "closed" }, allowedPeers: [],
    actions: [{ name: "lookup", description: "Look something up.", inputSchema: { type: "object", properties: { q: { type: "string" } } }, effect: "read", origin: PAGE, handler: async () => { called++; return { found: true } as any; } } as any],
  }).run({ network: loaded(PAGE), input: "go" });
  assert.equal(res.status, "completed", res.error?.message);
  assert.ok(tools.includes("website_lookup"), tools.join(","));
  assert.equal(called, 1);
  ok("own page: website_lookup offered and run");
}
// Another site's network on this page (no such action here): the tool is left out with a note, the agents still run.
{
  let tools: string[] = [];
  let system = "";
  const r = router((req) => {
    tools = (req.tools ?? []).map((t) => t.function.name);
    system = String(req.messages[0]?.content);
    return [{ type: "text", delta: "Answered without the site action." }, { type: "done", finishReason: "stop" }];
  });
  const res = await new AgentRuntime({ pageOrigin: PAGE, router: r, consent: { request: async () => ({ approved: true, scope: "once" }) }, limits: resolveLimits(), peerPolicy: { mode: "closed" }, allowedPeers: [] }).run({ network: loaded(ORIGIN), input: "go" });
  assert.equal(res.status, "completed", res.error?.message);
  assert.ok(!tools.includes("website_lookup"));
  assert.ok(tools.includes("helper"));
  assert.match(system, /website action "lookup" is not available/);
  ok(`foreign network: website_lookup left out with a note ("${system.match(/The website action[^\n]*/)?.[0]}")`);
}

// Review follow-ups.
{
  const d = { link_slots: { website_partner: { description: "A partner." } }, tools: [{ name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["website_partner"] }] };
  const r = validateNetworkDefinition(d, { frontMan: "lead", siteActions: new Set(["lookup"]) });
  assert.equal(r.ok, true, JSON.stringify(r.issues));
  ok("a link slot named website_partner stays a slot");
}
{
  const d = { tools: [{ name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["website_partner"] }] };
  const r = validateNetworkDefinition(d, { frontMan: "lead", siteActions: new Set(["lookup"]), links: { website_partner: "https://partner.example/net" } });
  assert.equal(r.ok, true, JSON.stringify(r.issues));
  ok("a links.json name website_partner stays a link");
}
{
  let tools: string[] = [];
  let called = 0;
  const r = router((req) => {
    tools = (req.tools ?? []).map((t) => t.function.name);
    return [{ type: "text", delta: "No site action here." }, { type: "done", finishReason: "stop" }];
  });
  const res = await new AgentRuntime({
    pageOrigin: PAGE, router: r, consent: { request: async () => ({ approved: true, scope: "once" }) }, limits: resolveLimits(), peerPolicy: { mode: "closed" }, allowedPeers: [],
    actions: [{ name: "lookup", description: "Look something up.", inputSchema: { type: "object", properties: {} }, effect: "read", origin: PAGE, handler: async () => { called++; return { found: true } as any; } } as any],
  }).run({ network: loaded(ORIGIN), input: "go" });
  assert.equal(res.status, "completed", res.error?.message);
  assert.ok(!tools.includes("website_lookup"), tools.join(","));
  assert.equal(called, 0);
  ok("another site's network at top level does not get this page's same-named action");
}

// Toolbox entries naming a site action.
{
  const d = (value: string) => ({ tools: [
    { name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["website_publish_report"] },
    { name: "website_publish_report", toolbox: value },
  ] });
  const typo = validateNetworkDefinition(d("website_publish_reprot"), { frontMan: "lead", siteActions: new Set(["publish_report"]) });
  assert.equal(typo.ok, false);
  assert.match(typo.issues.map((i) => i.message).join(" "), /names "website_publish_reprot", but this page registers no site action "publish_reprot"/);
  assert.equal(typo.issues.find((i) => i.severity === "error")?.path, "/tools/1/toolbox");
  ok("own network: a toolbox value with a typo is an error");
  assert.equal(validateNetworkDefinition(d("website_publish_report"), { frontMan: "lead", siteActions: new Set(["publish_report"]) }).ok, true);
  ok("own network: a registered toolbox value is accepted");
  assert.equal(validateNetworkDefinition(d("website_publish_reprot"), { frontMan: "lead" }).ok, true);
  ok("another site's network: any toolbox website_ value is accepted");
  assert.equal(validateNetworkDefinition(d("web_search"), { frontMan: "lead", siteActions: new Set(["publish_report"]) }).ok, true);
  ok("a toolbox value that is not a site action is not checked against site actions");
}

// A toolbox value that is not a string neither crashes the loader nor becomes a site action.
for (const value of [42, null, { name: "x" }]) {
  const r = validateNetworkDefinition({ tools: [
    { name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["odd_tool"] },
    { name: "odd_tool", toolbox: value as any },
  ] }, { frontMan: "lead" });
  assert.equal(typeof r.ok, "boolean");
}
ok("a non-string toolbox value does not crash validation");

// Published networks carry `"tools": []` on entries that run code, which the reference runtime loads.
{
  const d = (tools: unknown) => ({ tools: [
    { name: "lead", function: { description: "Lead." }, instructions: "LEAD", tools: ["price_book", "adder"] },
    { name: "price_book", toolbox: "requests_get", tools },
    { name: "adder", class: "tools.Adder", function: { description: "Adds.", parameters: { type: "object", properties: {} } }, tools },
  ] });
  const read = (tools: unknown) => validateNetworkDefinition(d(tools), { frontMan: "lead", codedTools: true });
  for (const none of [[], null]) assert.deepEqual(read(none).issues, [], JSON.stringify(read(none).issues));
  ok("an empty tools list on a toolbox entry or a coded tool is accepted");
  const listed = read(["lead"]);
  assert.equal(listed.ok, true, JSON.stringify(listed.issues));
  assert.deepEqual(listed.issues.map((i) => [i.severity, i.path]), [["warning", "/tools/1/tools"], ["warning", "/tools/2/tools"]]);
  ok("tools listed there only warn: they are never called");

  let system = "";
  const r = router((req) => { system = String(req.messages[0]?.content); return [{ type: "text", delta: "No price book." }, { type: "done", finishReason: "stop" }]; });
  const value = validateNetworkDefinition({ tools: d([]).tools.slice(0, 2).map((t) => (t.name === "lead" ? { ...t, tools: ["price_book"] } : t)) }, { frontMan: "lead" }).value!;
  await new AgentRuntime({ pageOrigin: PAGE, router: r, consent: { request: async () => ({ approved: true, scope: "once" }) }, limits: resolveLimits(), peerPolicy: { mode: "closed" }, allowedPeers: [], actions: [] })
    .run({ network: { ...loaded(ORIGIN), definition: value, agents: new Map(value.tools.map((a) => [a.name, a])) }, input: "go" });
  assert.match(system, /The toolbox tool "price_book" is not available in this browser\./);
  ok("the agent is told that a toolbox tool it lists is missing");
}
console.log(`ALL PASS (${n})`);
