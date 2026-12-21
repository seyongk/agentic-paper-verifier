// "Allow for this visit" on an MCP server's discovery still asked again for each tool call, so one
// effect-size question took three dialogs (judge panel, 2026-12-21). Spec §5 scopes a remembered
// approval to the destination origin; irreversible actions are still confirmed every time.
import assert from "node:assert/strict";
import test from "node:test";
import { ConsentMemory } from "../../../packages/core/src/runtime/consent.ts";

test("a remembered approval covers every contact kind with that origin", () => {
  const m = new ConsentMemory();
  m.remember("mcp_discovery", "https://mcp.example");
  assert.ok(m.has("mcp_call", "https://mcp.example"));
  assert.ok(m.has("mcp_discovery", "https://mcp.example"));
  assert.ok(!m.has("mcp_call", "https://other.example"));
  assert.deepEqual(m.entries(), [{ kind: "mcp_discovery", origin: "https://mcp.example" }]);
});

test("irreversible actions are never remembered", () => {
  const m = new ConsentMemory();
  m.remember("action_confirm", "https://site.example");
  assert.ok(!m.has("action_confirm", "https://site.example"));
  assert.ok(!m.has("third_party_fetch", "https://site.example"));
  m.remember("third_party_fetch", "https://site.example");
  assert.ok(!m.has("action_confirm", "https://site.example"));
});
