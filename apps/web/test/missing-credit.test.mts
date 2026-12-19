// HTTP 402 from an OpenAI-compatible router reads as missing credit, with the provider's words.
import assert from "node:assert/strict";
import { OpenAICompatibleRouter } from "../../../packages/core/src/index.ts";
const body = JSON.stringify({ detail: "Insufficient funds ($0.00) to serve this request.", code: "insufficient_funds", error: { message: "Insufficient funds ($0.00) to serve this request." } });
const fetchFake = (async () => new Response(body, { status: 402, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
const router = new OpenAICompatibleRouter({ provider: "x", model: "m", baseUrl: "https://api.otari.ai/api/v1", mode: "byok", apiKey: "test-key" } as any, { fetch: fetchFake });
let err: any;
try {
  for await (const _ of router.complete({ model: "m", messages: [{ role: "user", content: "hi" }], tools: [] } as any, new AbortController().signal)) { /* drain */ }
} catch (e) { err = e; }
assert.ok(err, "no error");
assert.match(err.message, /^The AI provider at api\.otari\.ai needs credit on this account before it will answer \(HTTP 402\)\. Insufficient funds/);
console.log(err.message);
console.log("ALL PASS");
