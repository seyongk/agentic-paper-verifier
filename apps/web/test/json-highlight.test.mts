// The activity log's expanded rows colour JSON. With trace text up to 32,000 characters, a string
// that never closes made the token regex quadratic (about 0.5 s a row, on the main thread).
import assert from "node:assert/strict";
import test from "node:test";
import { HIGHLIGHT_MAX, jsonParts } from "../src/lib/json-highlight.ts";

test("colours JSON tokens and keeps every character", () => {
  const text = '[{"claim_id": "C1", "n": 60, "ok": true}]';
  const parts = jsonParts(text);
  assert.equal(parts.join(""), text);
  assert.deepEqual(parts.filter((_, i) => i % 2), ['"claim_id"', '"C1"', '"n"', "60", '"ok"', "true"]);
});

test("unpaired escaped quotes at the trace limit stay fast and lose nothing", () => {
  const text = '\\"a'.repeat(32_000 / 3);
  const t0 = performance.now();
  const parts = jsonParts(text);
  const ms = performance.now() - t0;
  assert.equal(parts.join(""), text);
  assert.ok(ms < 100, `took ${ms.toFixed(0)} ms`);
});

test("text past the limit shows plain, after the coloured head", () => {
  const text = `${"1 ".repeat(HIGHLIGHT_MAX)}"tail"`;
  const parts = jsonParts(text);
  assert.equal(parts.join(""), text);
  assert.ok(parts.at(-1)!.endsWith('"tail"') && !parts.includes('"tail"'));
});
