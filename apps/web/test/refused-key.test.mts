// A key the provider refuses reads as a refused key, whatever shape the refusal has (no network).
// The bodies are the ones a made-up key got from the providers on 2026-12-27.
import assert from "node:assert/strict";
import { test } from "node:test";
import { OpenAICompatibleRouter, RuntimeError } from "../../../packages/core/src/index.ts";

async function refusal(baseUrl: string, answer: () => Response, mode: "byok" | "default" = "byok"): Promise<RuntimeError> {
  const router = new OpenAICompatibleRouter(
    { mode, provider: "x", baseUrl, model: "m", apiKey: "made-up" },
    { fetch: (async () => answer()) as typeof fetch },
  );
  try {
    for await (const _ of router.complete({ model: "m", messages: [{ role: "user", content: "x" }] }, new AbortController().signal)) { /* drain */ }
  } catch (error) {
    assert.ok(error instanceof RuntimeError);
    return error;
  }
  throw new Error("the router did not fail");
}
const json = (status: number, body: unknown) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai";

test("Gemini's HTTP 400 for a wrong key, wrapped in an array, reads as a refused key in its own words", async () => {
  const error = await refusal(GEMINI, json(400, [{ error: { code: 400, message: "Please pass a valid API key", status: "INVALID_ARGUMENT" } }]));
  assert.equal(error.code, "missing_key");
  assert.equal(error.message, "The AI provider at generativelanguage.googleapis.com did not accept the key (HTTP 400). Please pass a valid API key.");
});

test("another HTTP 400 is no refused key", async () => {
  const error = await refusal(GEMINI, json(400, [{ error: { code: 400, message: "Unknown name \"foo\".", status: "INVALID_ARGUMENT" } }]));
  assert.equal(error.code, "model_error");
  assert.equal(error.message, "The AI provider at generativelanguage.googleapis.com returned HTTP 400. Unknown name \"foo\".");
  const elsewhere = await refusal(GEMINI, json(400, { error: { message: "Unknown field", param: "API key not valid" } }));
  assert.equal(elsewhere.code, "model_error", "words outside the message do not count");
});

test("a model that is away reads as that, before the provider's own words", async () => {
  const error = await refusal("https://openrouter.ai/api/v1", json(404, { error: { message: "Provider returned error", code: 404 } }));
  assert.equal(error.code, "model_error");
  assert.equal(error.message, "The AI provider at openrouter.ai does not have this model right now (HTTP 404). Choose another model, or try again later. Provider returned error.");
});

test("the provider's words end with a full stop before the next sentence", async () => {
  const words = async (message: string) => (await refusal("https://openrouter.ai/api/v1", json(401, { error: { message } }))).message;
  assert.match(await words("Invalid API key"), /\(HTTP 401\)\. Invalid API key\.$/);
  assert.match(await words("User not found."), /\(HTTP 401\)\. User not found\.$/);
  assert.match(await words("Invalid API key.\n"), /\(HTTP 401\)\. Invalid API key\.$/);
  assert.match(await words("Is it \"abc.\""), /\(HTTP 401\)\. Is it "abc\."$/);
});

test("a failed connection to OpenAI names the key first, since its refusal is hidden from web pages", { timeout: 15_000 }, async () => {
  const failed = () => { throw new TypeError("Failed to fetch"); };
  const openai = await refusal("https://api.openai.com/v1", failed);
  assert.equal(openai.code, "model_error");
  assert.match(openai.message, /A wrong key looks like this there, so check the key first; otherwise the network may be down\.$/);
  const other = await refusal("https://openrouter.ai/api/v1", failed);
  assert.match(other.message, /^Could not reach the AI provider at openrouter\.ai\./);
});

test("an answer that breaks off after its headers does not point at the key", { timeout: 15_000 }, async () => {
  const broken = () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError("network error")) }), { status: 200, headers: { "content-type": "application/json" } });
  const error = await refusal("https://api.openai.com/v1", broken);
  assert.equal(error.message, "The connection to the AI provider at api.openai.com dropped while it was answering.");
});

test("a model the site pays for never asks the visitor for a key", async () => {
  assert.equal((await refusal("https://relay.example/v1", json(401, { error: { message: "nope" } }), "default")).code, "model_error");
});
