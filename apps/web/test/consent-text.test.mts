// The OpenAlex consent dialog showed the tool's whole description and named the destination twice
// (judge-view review, 2026-12-21). The dialog shows one sentence; the log keeps the full purpose.
import assert from "node:assert/strict";
import test from "node:test";
import { createVerifierActions } from "../../../packages/core/src/verifier/index.ts";
import { runsOn, shortPurpose } from "../src/lib/consent-text.ts";
import { DEMO_PAPER } from "../src/demo/paper.ts";

test("a site action's purpose is its first sentence, without the destination", () => {
  const action = createVerifierActions({ origin: "https://site.example", getPaper: () => DEMO_PAPER, onReport: () => {} }).find((a) => a.name === "lookup_scholarly_record")!;
  // As the engine builds it (runtime/engine.ts, third_party_fetch).
  const purpose = `${action.description} (website action "${action.name}" contacts https://api.openalex.org)`;
  const short = shortPurpose(purpose, "third_party_fetch");
  assert.equal(short, "look up the paper's public record on OpenAlex (by DOI or by its exact title): publication year, venue, citation count, retraction status and, by DOI, which works it cites are retracted.");
  assert.ok(!short.includes("api.openalex.org"));
});

test("other purposes keep their destination and their whole sentence", () => {
  assert.equal(shortPurpose("List the tools offered by the MCP server at https://a.example.dev/mcp", "mcp_discovery"), "list the tools offered by the MCP server at https://a.example.dev/mcp");
  assert.equal(shortPurpose('Call the tool "a. b" on https://a.example.dev', "mcp_call"), 'call the tool "a. b" on https://a.example.dev');
  assert.equal(shortPurpose('Run "wipe": Delete the draft. This also emails every co-author.', "action_confirm"), 'run "wipe": Delete the draft. This also emails every co-author.');
});

test("without a key the dialog does not say a model runs the loaded network", () => {
  assert.equal(runsOn("live"), "on your model");
  assert.equal(runsOn("live", true), "on the shared free model");
  for (const mode of ["demo", "rules"] as const) {
    assert.match(runsOn(mode), /^without an AI model/);
    assert.doesNotMatch(runsOn(mode), /your model/);
  }
});
