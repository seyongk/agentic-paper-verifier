// A network rejected because its coded tools were dropped says why.
import assert from "node:assert/strict";
import { loadSite, loadNetwork } from "../../../packages/core/src/index.ts";
const files: Record<string, unknown> = {
  "/agent-manifest.json": { networks: [{ name: "n", front_man: "lead", hocon: "n.json" }], coded_tools: { bundle: "t.js", integrity: "md5-abc" } },
  "/n.json": { tools: [{ name: "lead", function: { description: "Lead." }, instructions: "x", tools: ["calc"] }, { name: "calc", function: { description: "Calc.", parameters: { type: "object", properties: { a: { type: "string" } } } }, class: "t.Calc" }] },
};
const f = (async (u: string) => { const p = new URL(u).pathname; return p in files ? new Response(JSON.stringify(files[p]), { headers: { "content-type": "application/json" } }) : new Response("", { status: 404 }); }) as typeof fetch;
const site = await loadSite("https://site.example/", f);
await assert.rejects(loadNetwork(site, "n", { fetch: f, codedTools: true }), (e: Error) => { console.log(e.message); return /coded tool/.test(e.message) && /md5|integrity has no sha256/.test(e.message); });
console.log("ALL PASS");
