// The OpenAlex consent dialog showed the tool's whole description and named the destination twice
// (judge-view review, 2026-12-21). The dialog shows one sentence; the log keeps the full purpose.
import assert from "node:assert/strict";
import test from "node:test";
import { createVerifierActions } from "../../../packages/core/src/verifier/index.ts";
import { shortPurpose } from "../src/lib/consent-text.ts";
import { DEMO_PAPER } from "../src/demo/paper.ts";

test("a site action's purpose is its first sentence, without the destination", () => {
  const action = createVerifierActions({ origin: "https://site.example", getPaper: () => DEMO_PAPER, onReport: () => {} }).find((a) => a.name === "lookup_scholarly_record")!;
  // As the engine builds it (runtime/engine.ts, third_party_fetch).
  const purpose = `${action.description} (website action "${action.name}" contacts https://api.openalex.org)`;
  const short = shortPurpose(purpose);
  assert.equal(short, "look up the paper's public record on OpenAlex (by DOI or by its exact title): publication year, venue, citation count and retraction status.");
  assert.ok(!short.includes("api.openalex.org"));
});

test("other purposes keep their destination and their whole sentence", () => {
  assert.equal(shortPurpose("List the tools offered by the MCP server at https://a.example.dev/mcp"), "list the tools offered by the MCP server at https://a.example.dev/mcp");
  assert.equal(shortPurpose('Call the tool "effect_size" on https://a.example.dev'), 'call the tool "effect_size" on https://a.example.dev');
});
