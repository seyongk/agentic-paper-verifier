// The shared free model Worker: origin check, off switch, allowlisted upstream body, daily and
// per-visitor caps, and that the caller's key and model never reach the upstream. The storage and
// OpenRouter are fakes; no request leaves the process.
import assert from "node:assert/strict";
import test from "node:test";
import worker, { DailyCounter, upstreamBody, type Env } from "../../../apps/free-model/src/index.ts";

const ORIGIN = "https://agentic-paper-verifier.pages.dev";
/** One counter object that takes a request at a time, as a Durable Object does while it waits for its storage. */
const counter = () => {
  const m = new Map<string, unknown>();
  const later = () => new Promise((done) => setTimeout(done, 1));
  const object = new DailyCounter({ storage: { get: async (k) => (await later(), structuredClone(m.get(k))), put: async (k, v) => (await later(), void m.set(k, structuredClone(v))) } });
  let turn: Promise<unknown> = Promise.resolve();
  const fetch = (url: string, init?: RequestInit) => {
    const res = turn.then(() => object.fetch(new Request(url, init)));
    turn = res.catch(() => {});
    return res;
  };
  return { m, idFromName: (name: string) => name, get: () => ({ fetch }) };
};
const countsOf = (e: Env) => (e.COUNTER as ReturnType<typeof counter>).m.get("counts") as { total: number; visitors: Record<string, number> } | undefined;
const env = (over: Partial<Env> = {}): Env => ({ ENABLED: "true", OPENROUTER_API_KEY: "sk-or-test-secret", MODEL: "vendor/free-model:free", ALLOWED_ORIGIN: ORIGIN, DAILY_CAP: "3", IP_CAP: "2", COUNTER: counter(), ...over });
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://free.example/v1/chat/completions", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.7", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

let upstreamCalls: Array<{ headers: Headers; body: Record<string, unknown> }> = [];
const realFetch = globalThis.fetch;
test.beforeEach(() => {
  upstreamCalls = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    upstreamCalls.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return new Response("data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  }) as typeof fetch;
});
test.after(() => void (globalThis.fetch = realFetch));

const ok = { messages: [{ role: "user", content: "hi" }] };

test("a request from another origin is refused before anything else", async () => {
  const res = await worker.fetch(post(ok, { Origin: "https://evil.example" }), env());
  assert.equal(res.status, 403);
  assert.equal(upstreamCalls.length, 0);
});

test("the switch is off by default and while the key is missing", async () => {
  assert.equal((await worker.fetch(post(ok), env({ ENABLED: "false" }))).status, 503);
  const { OPENROUTER_API_KEY: _k, ...noKey } = env();
  assert.equal((await worker.fetch(post(ok), noKey as Env)).status, 503);
  const status = await (await worker.fetch(new Request("https://free.example/status", { headers: { Origin: ORIGIN } }), env({ ENABLED: "false" }))).json();
  assert.deepEqual(status, { enabled: false, model: "vendor/free-model:free", remaining_today: 0 });
  assert.equal(upstreamCalls.length, 0);
});

test("the upstream gets the site's key and model, never the caller's", async () => {
  const res = await worker.fetch(post({ ...ok, model: "expensive/model", provider: { order: ["x"] }, user: "u", stream: true }, { Authorization: "Bearer visitor-secret" }), env());
  assert.equal(res.status, 200);
  const call = upstreamCalls[0]!;
  assert.equal(call.headers.get("Authorization"), "Bearer sk-or-test-secret");
  assert.equal(call.body["model"], "vendor/free-model:free");
  assert.deepEqual(Object.keys(call.body).sort(), ["max_tokens", "messages", "model", "stream"]);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.ok(!JSON.stringify([...res.headers]).includes("sk-or-test-secret"));
});

test("tool calling fields pass; output length and bad shapes are bounded", () => {
  const b = upstreamBody({ ...ok, tools: [{ type: "function", function: { name: "t", parameters: {} } }], tool_choice: "auto", temperature: 0.2, max_tokens: 999999 }, "m");
  assert.ok("body" in b);
  if ("body" in b) assert.deepEqual([b.body["tool_choice"], b.body["temperature"], b.body["max_tokens"]], ["auto", 0.2, 8000]);
  assert.ok("error" in upstreamBody([], "m"));
  assert.ok("error" in upstreamBody({ messages: [] }, "m"));
  assert.ok("error" in upstreamBody({ ...ok, tools: "x" }, "m"));
  // Router-side tools bill other models to the site's key; only plain function tools pass, and only their function part.
  assert.ok("error" in upstreamBody({ ...ok, tools: [{ type: "openrouter:subagent", parameters: { model: "paid/model" } }] }, "m"));
  assert.ok("error" in upstreamBody({ ...ok, tools: [{ type: "function" }] }, "m"));
  const stripped = upstreamBody({ ...ok, tools: [{ type: "function", function: { name: "t" }, extra: { model: "paid/model" } }] }, "m");
  if ("body" in stripped) assert.deepEqual(stripped.body["tools"], [{ type: "function", function: { name: "t" } }]);
  const forced = upstreamBody({ ...ok, tools: [{ type: "function", function: { name: "t" } }], tool_choice: { type: "function" } }, "m");
  if ("body" in forced) assert.equal(forced.body["tool_choice"], undefined);
});

test("of the reasoning settings only `enabled: false` passes", () => {
  const sent = (over: Record<string, unknown>) => {
    const b = upstreamBody({ ...ok, ...over }, "m");
    assert.ok("body" in b);
    return "body" in b ? b.body : {};
  };
  assert.deepEqual(sent({ reasoning: { enabled: false, effort: "high", max_tokens: 9 } })["reasoning"], { enabled: false });
  for (const reasoning of [{ enabled: true }, { enabled: "false" }, { effort: "low" }, { max_tokens: 100 }, false, [false], null]) assert.ok(!("reasoning" in sent({ reasoning })), JSON.stringify(reasoning));
  assert.deepEqual(Object.keys(sent({ chat_template_kwargs: { medium_effort: true }, reasoning_effort: "high", reasoning_budget: 5 })).sort(), ["max_tokens", "messages", "model", "stream"]);
});

test("only plain text messages pass: file and image parts, which the router bills, are refused", () => {
  const withFile = { messages: [{ role: "user", content: [{ type: "file", file: { filename: "a.pdf", file_data: "data:application/pdf;base64,AAAA" } }] }] };
  assert.ok("error" in upstreamBody(withFile, "m"));
  assert.ok("error" in upstreamBody({ messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://x/y.png" } }] }] }, "m"));
  assert.ok("error" in upstreamBody({ messages: [{ role: "developer", content: "x" }] }, "m"));
  const chat = upstreamBody(
    { messages: [{ role: "system", content: "s", plugins: ["x"] }, { role: "user", content: "u" }, { role: "assistant", content: null, providerContent: {}, tool_calls: [{ id: "c1", type: "function", function: { name: "t", arguments: "{}" }, extra_content: { a: 1 } }] }, { role: "tool", tool_call_id: "c1", content: "r" }] },
    "m",
  );
  assert.ok("body" in chat);
  if ("body" in chat) assert.deepEqual(chat.body["messages"], [
    { role: "system", content: "s" },
    { role: "user", content: "u" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "t", arguments: "{}" } }] },
    { role: "tool", tool_call_id: "c1", content: "r" },
  ]);
});

test("a request the page gives up is given up upstream", async () => {
  const seen: AbortSignal[] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => (seen.push(init!.signal!), new Response("data: [DONE]\n\n"))) as typeof fetch;
  const ac = new AbortController();
  await worker.fetch(new Request(post(ok), { signal: ac.signal }), env());
  assert.equal(seen[0]!.aborted, false);
  ac.abort();
  assert.equal(seen[0]!.aborted, true);
});

test("oversized and malformed bodies are refused without using the allowance", async () => {
  const e = env();
  assert.equal((await worker.fetch(post("{not json"), e)).status, 400);
  assert.equal((await worker.fetch(post({ messages: [{ role: "user", content: "x".repeat(800_000) }] }), e)).status, 413);
  assert.equal(countsOf(e), undefined);
});

test("one visitor is capped before the day is", async () => {
  const e = env();
  assert.equal((await worker.fetch(post(ok), e)).status, 200);
  assert.equal((await worker.fetch(post(ok), e)).status, 200);
  const third = await worker.fetch(post(ok), e);
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get("Retry-After")) > 0);
  assert.equal(upstreamCalls.length, 2);
  // Another visitor still has the shared allowance.
  assert.equal((await worker.fetch(post(ok, { "CF-Connecting-IP": "198.51.100.9" }), e)).status, 200);
});

test("the day's total is capped for everyone", async () => {
  const e = env({ IP_CAP: "99" });
  for (const ip of ["1.1.1.1", "2.2.2.2", "3.3.3.3"]) assert.equal((await worker.fetch(post(ok, { "CF-Connecting-IP": ip }), e)).status, 200);
  assert.equal((await worker.fetch(post(ok, { "CF-Connecting-IP": "4.4.4.4" }), e)).status, 429);
  const status = await (await worker.fetch(new Request("https://free.example/status", { headers: { Origin: ORIGIN } }), e)).json();
  assert.equal(status.remaining_today, 0);
});

test("requests at the same moment are all counted, and none passes a cap", async () => {
  const e = env({ DAILY_CAP: "5", IP_CAP: "99" });
  const statuses = await Promise.all(Array.from({ length: 8 }, async () => (await worker.fetch(post(ok), e)).status));
  assert.deepEqual(statuses.sort(), [200, 200, 200, 200, 200, 429, 429, 429]);
  assert.equal(countsOf(e)!.total, 5);
  assert.equal(upstreamCalls.length, 5);
});

test("a new day starts at zero, and without a counter nothing is sent", async () => {
  const e = env();
  await worker.fetch(post(ok), e);
  const c = e.COUNTER.get(null);
  const read = async (day: string) => ((await (await c.fetch("https://counter/", { method: "POST", body: JSON.stringify({ day, dailyCap: 3, visitorCap: 2 }) })).json()) as { total: number }).total;
  assert.deepEqual([await read(new Date().toISOString().slice(0, 10)), await read("2999-01-01")], [1, 0]);
  const take = (day: string) => c.fetch("https://counter/", { method: "POST", body: JSON.stringify({ day, visitor: "v", dailyCap: 9, visitorCap: 9 }) });
  await take("2999-01-01");
  await take("2998-12-31");
  assert.equal(await read("2999-01-01"), 2, "a late request of the day before does not start the count again");
  upstreamCalls = [];
  const down = env({ COUNTER: { idFromName: () => 1, get: () => ({ fetch: async () => new Response("over the limit", { status: 500 }) }) } });
  assert.equal((await worker.fetch(post(ok), down)).status, 503);
  assert.equal(upstreamCalls.length, 0);
});

test("a redirect is not followed with the key", async () => {
  const seen: Array<RequestInit | undefined> = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => (seen.push(init), new Response(null, { status: 302, headers: { Location: "https://elsewhere.example" } }))) as typeof fetch;
  assert.equal((await worker.fetch(post(ok), env())).status, 502);
  assert.equal(seen[0]!.redirect, "manual");
  const b = upstreamBody({ ...ok, max_tokens: 0.4 }, "m");
  assert.equal("body" in b && b.body["max_tokens"], 1);
});

test("the counter holds a hash of the visitor, not the address", async () => {
  const e = env();
  await worker.fetch(post(ok), e);
  assert.match(Object.keys(countsOf(e)!.visitors).join(), /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(countsOf(e)).includes("203.0.113.7"));
});
