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

const ok = { model: "vendor/free-model:free", messages: [{ role: "user", content: "hi" }] };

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
  assert.deepEqual(status, { enabled: false, model: "vendor/free-model:free", remaining_today: 0, remaining_for_you: 0 });
  assert.equal(upstreamCalls.length, 0);
});

test("the upstream gets the site's key and model, never the caller's", async () => {
  const res = await worker.fetch(post({ ...ok, provider: { order: ["x"] }, models: ["expensive/model"], user: "u", stream: true }, { Authorization: "Bearer visitor-secret" }), env());
  assert.equal(res.status, 200);
  const call = upstreamCalls[0]!;
  assert.equal(call.headers.get("Authorization"), "Bearer sk-or-test-secret");
  assert.equal(call.body["model"], "vendor/free-model:free");
  assert.deepEqual(Object.keys(call.body).sort(), ["max_tokens", "messages", "model", "stream"]);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.ok(!JSON.stringify([...res.headers]).includes("sk-or-test-secret"));
});

test("a page that named another model must ask its visitor again", async () => {
  const e = env();
  for (const model of ["expensive/model", undefined]) {
    const res = await worker.fetch(post({ ...ok, model }), e);
    assert.deepEqual([res.status, res.headers.get("X-Should-Retry")], [409, "false"]);
    assert.match(await res.text(), /is no longer the one that you chose/);
  }
  assert.deepEqual([upstreamCalls.length, countsOf(e)], [0, undefined]);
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
  // The page asks before it offers the model, so it can say that this address has none left.
  const left = async (ip: string) => {
    const { remaining_today, remaining_for_you } = (await (await worker.fetch(new Request("https://free.example/status", { headers: { Origin: ORIGIN, "CF-Connecting-IP": ip } }), e)).json()) as Record<string, number>;
    return [remaining_today, remaining_for_you];
  };
  assert.deepEqual([await left("203.0.113.7"), await left("198.51.100.9"), await left("198.51.100.9")], [[1, 0], [1, 1], [1, 1]], "asking takes nothing");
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
  const read = async (day: string) => 3 - ((await (await c.fetch("https://counter/", { method: "POST", body: JSON.stringify({ day, visitor: "w", dailyCap: 3, visitorCap: 2 }) })).json()) as { left: number }).left;
  assert.deepEqual([await read(new Date().toISOString().slice(0, 10)), await read("2999-01-01")], [1, 0]);
  const take = (day: string) => c.fetch("https://counter/", { method: "POST", body: JSON.stringify({ day, visitor: "v", take: true, dailyCap: 9, visitorCap: 9 }) });
  await take("2999-01-01");
  await take("2998-12-31");
  assert.equal(await read("2999-01-01"), 2, "a late request of the day before does not start the count again");
  upstreamCalls = [];
  const down = env({ COUNTER: { idFromName: () => 1, get: () => ({ fetch: async () => new Response("over the limit", { status: 500 }) }) } });
  assert.equal((await worker.fetch(post(ok), down)).status, 503);
  // Unknown is not "used up": the page then says that the model is off, not that the day is over.
  assert.equal(((await (await worker.fetch(new Request("https://free.example/status", { headers: { Origin: ORIGIN } }), down)).json()) as { enabled: boolean }).enabled, false);
  assert.equal(upstreamCalls.length, 0);
});

test("the router's error reaches the page as its reason alone, not the account that owns the key", async () => {
  const says = (status: number, error: object, headers: Record<string, string> = {}) =>
    void (globalThis.fetch = (async () => new Response(JSON.stringify({ error, user_id: "user_owner" }), { status, headers })) as typeof fetch);
  says(429, { message: "Provider returned error", code: 429, metadata: { provider_name: "Nvidia" } }, { "Retry-After": "7" });
  const busy = await worker.fetch(post(ok), env());
  assert.deepEqual([busy.status, busy.headers.get("Retry-After")], [429, "7"]);
  assert.match(await busy.text(), /^\{"error":\{"message":"The provider of the shared free model is busy or failed \(HTTP 429, “Provider returned error”\)\. Try again in a minute\.[^"]*","type":"shared_free_model"\}\}$/);
  // The router can also report an error under HTTP 200, as a body that is no stream.
  says(200, { message: "Overloaded" });
  const late = await worker.fetch(post({ ...ok, stream: false }), env());
  assert.deepEqual([late.status, late.headers.get("X-Should-Retry")], [502, "false"]);
  assert.doesNotMatch(await late.text(), /user_owner/);
  says(200, { message: "Overloaded", code: 502 });
  const known = await worker.fetch(post(ok), env());
  assert.deepEqual([known.status, known.headers.get("X-Should-Retry")], [502, null], "a status that can be read is retried as always");
  // A refused key or no credit is the site's trouble: the page is told that the model is away, and not to ask again.
  for (const status of [401, 402, 403, 404]) {
    says(status, { message: "User not found." });
    const res = await worker.fetch(post(ok), env());
    assert.deepEqual([res.status, res.headers.get("X-Should-Retry")], [503, "false"]);
    assert.doesNotMatch(await res.text(), /User not found|user_owner/);
  }
  globalThis.fetch = (async () => new Response("<html>Bad gateway</html>", { status: 502 })) as typeof fetch;
  assert.match(await (await worker.fetch(post(ok), env())).text(), /failed \(HTTP 502\)\. Try again/);
});

test("an error whose body never ends is passed on after a few seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const e = env({ COUNTER: { idFromName: () => 1, get: () => ({ fetch: async () => Response.json({ left: 1, leftForVisitor: 1, full: null }) }) } });
  // The clock may only move once the router was asked: the visitor's hash before it is made on another thread.
  let sent = () => {};
  const routerAsked = new Promise<void>((r) => (sent = r));
  globalThis.fetch = (async () => (sent(), new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"error":{"message":"Busy"}')) }), { status: 500 }))) as typeof fetch;
  let res: Response | undefined;
  const asked = worker.fetch(post(ok), e).then((r) => (res = r));
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  await routerAsked;
  await settle();
  assert.equal(res, undefined);
  t.mock.timers.tick(5000);
  await settle();
  assert.equal(res?.status, 500);
  await asked;
});

test("when the account's own quota ends before our count does, the day is closed", async () => {
  const e = env({ DAILY_CAP: "40", IP_CAP: "40" });
  const left = async () => ((await (await worker.fetch(new Request("https://free.example/status", { headers: { Origin: ORIGIN } }), e)).json()) as { remaining_today: number }).remaining_today;
  let asked = 0;
  globalThis.fetch = (async () => (asked++, new Response(JSON.stringify({ error: { message: "Rate limit exceeded: free-models-per-day. Add 10 credits", code: 429 }, user_id: "user_owner" }), { status: 429 }))) as typeof fetch;
  const first = await worker.fetch(post(ok), e);
  assert.deepEqual([first.status, first.headers.get("X-Should-Retry"), Number(first.headers.get("Retry-After")) > 0], [429, "false", true]);
  assert.match(await first.text(), /used up.*00:00 UTC/);
  assert.equal(await left(), 0);
  assert.equal((await worker.fetch(post(ok), e)).status, 429);
  assert.equal(asked, 1, "the second request did not go to the router");
  // The same under HTTP 200, where the status is in the body only.
  const other = env({ DAILY_CAP: "40", IP_CAP: "40" });
  globalThis.fetch = (async () => Response.json({ error: { message: "Rate limit exceeded: free-models-per-day.", code: 429 } })) as typeof fetch;
  assert.deepEqual([await worker.fetch(post(ok), other), await worker.fetch(new Request("https://free.example/status", { headers: { Origin: ORIGIN } }), other).then((r) => r.json())].map((x) => (x instanceof Response ? x.status : (x as { remaining_today: number }).remaining_today)), [429, 0]);
  // A late answer of the day before does not close today.
  const c = e.COUNTER.get(null);
  const day = async (body: object) => ((await (await c.fetch("https://counter/", { method: "POST", body: JSON.stringify({ visitor: "v", dailyCap: 40, visitorCap: 40, ...body }) })).json()) as { left: number }).left;
  assert.equal(await day({ day: "2999-01-02", take: true }), 39);
  assert.equal(await day({ day: "2999-01-01", spent: true }), 39);
});

test("the page is offered no more than the account itself has left", async () => {
  const e = env({ DAILY_CAP: "44", IP_CAP: "24" });
  const seen: Array<{ url: string; init: RequestInit | undefined }> = [];
  const status = async (answer: () => Response) => {
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => (seen.push({ url: String(url), init }), answer())) as typeof fetch;
    const res = await worker.fetch(new Request("https://free.example/status", { headers: { Origin: ORIGIN } }), e);
    const text = await res.text();
    assert.doesNotMatch(text, /owner|sk-or/);
    const { enabled, remaining_today, remaining_for_you } = JSON.parse(text) as Record<string, unknown>;
    return [enabled, remaining_today, remaining_for_you];
  };
  const key = (quota: unknown) => () => Response.json({ data: { label: "sk-or-v1-abc", creator_user_id: "user_owner", free_model_daily_requests: quota } });
  assert.deepEqual(await status(key({ limit: 50, used: 45, remaining: 5 })), [true, 5, 5], "our own tests took 45");
  assert.deepEqual(await status(key({ limit: 50, used: 20, remaining: 30 })), [true, 30, 24]);
  assert.deepEqual(await status(key({ limit: 50, used: 0, remaining: 50 })), [true, 44, 24], "our cap still holds");
  assert.deepEqual(await status(key({ limit: 50, used: 50, remaining: 0 })), [true, 0, 0]);
  // When the router does not say, our own count stands.
  for (const answer of [key(null), key({ remaining: null }), () => new Response("busy", { status: 500 }), () => Response.json({ data: { free_model_daily_requests: { remaining: 0 } } }, { status: 500 })]) assert.deepEqual(await status(answer), [true, 44, 24]);
  assert.deepEqual(await status(() => { throw new TypeError("network"); }), [true, 44, 24]);
  // A refused key is not offered.
  for (const code of [401, 403]) assert.deepEqual(await status(() => Response.json({ error: { message: "User not found." } }, { status: code })), [false, 0, 0]);
  assert.deepEqual([...new Set(seen.map(({ url, init }) => `${init?.method ?? "GET"} ${url} ${init?.redirect}`))].sort(), ["GET https://openrouter.ai/api/v1/key manual", "GET https://openrouter.ai/api/v1/models/vendor/free-model:free/endpoints manual"]);
  assert.ok(seen.every(({ url, init }) => new Headers(init?.headers).get("Authorization") === (url.endsWith("/key") ? `Bearer ${e.OPENROUTER_API_KEY}` : null)));
  assert.equal(countsOf(e), undefined, "asking takes nothing");
});

test("while the usual model is down the page is offered the other one by its name, and only what it named is used", async () => {
  const e = env({ BACKUP_MODEL: "vendor/other:free", IP_CAP: "3" });
  // A provider's status and its uptime of the last five minutes, as the router lists them.
  const [well, down, back, idle, failing] = [[0, null], [-5, 0], [-2, 100], [-5, null], [-5, 20]] as Array<[number, number | null]>;
  const offered = async (states: Record<string, Array<[number, number | null]> | "gone" | "unknown">, over = e) => {
    globalThis.fetch = (async (url: unknown) => {
      const said = Object.entries(states).find(([m]) => String(url).endsWith(`/models/${m}/endpoints`))?.[1];
      if (said === "gone") return new Response("{}", { status: 404 });
      if (Array.isArray(said)) return Response.json({ data: { endpoints: said.map(([status, uptime_last_5m]) => ({ status, uptime_last_5m })) } });
      return new Response("busy", { status: 500 });
    }) as typeof fetch;
    const s = (await (await worker.fetch(new Request("https://free.example/status", { headers: { Origin: ORIGIN } }), over)).json()) as { enabled: boolean; model: string };
    return s.enabled ? s.model : "off";
  };
  const [usual, other] = ["vendor/free-model:free", "vendor/other:free"];
  assert.equal(await offered({ [usual]: [well!], [other]: [well!] }), usual);
  assert.equal(await offered({ [usual]: [back!], [other]: [well!] }), usual, "marked, but it answers");
  assert.equal(await offered({ [usual]: [back!] }, env()), usual);
  assert.equal(await offered({ [usual]: [down!, well!], [other]: [well!] }), usual, "one provider is up");
  assert.equal(await offered({ [usual]: [down!], [other]: [well!] }), other);
  assert.equal(await offered({ [usual]: [idle!], [other]: [well!] }), other, "known to be up comes first");
  assert.equal(await offered({ [usual]: [idle!], [other]: [down!] }), usual, "nobody asked it lately");
  assert.equal(await offered({ [usual]: [failing!], [other]: [well!] }), other, "it answered for one minute of five");
  assert.equal(await offered({ [usual]: "gone", [other]: [well!] }), other);
  assert.equal(await offered({ [usual]: [], [other]: [well!] }), other, "no provider has it");
  assert.equal(await offered({ [usual]: "unknown", [other]: "unknown" }), usual, "not known to be down");
  assert.equal(await offered({ [usual]: [down!], [other]: "unknown" }), other);
  assert.equal(await offered({ [usual]: [down!], [other]: [down!] }), "off");
  assert.equal(await offered({ [usual]: [down!] }, env()), "off", "no other model is set");

  const sent: unknown[] = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const { model } = JSON.parse(String(init?.body)) as { model: string };
    sent.push(model);
    return model === usual ? new Response(JSON.stringify({ error: { message: "Provider returned error", code: 404 }, user_id: "user_owner" }), { status: 404 }) : new Response("data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  }) as typeof fetch;
  assert.equal((await worker.fetch(post({ ...ok, model: other }), e)).status, 200);
  const refused = await worker.fetch(post(ok), e);
  assert.deepEqual([refused.status, refused.headers.get("X-Should-Retry")], [503, "false"]);
  assert.match(await refused.text(), /^\{"error":\{"message":"vendor\/free-model:free is down at its provider\. Press “Stop using it”/);
  assert.equal((await worker.fetch(post({ ...ok, model: "paid/model" }), e)).status, 409);
  assert.deepEqual(sent, [other, usual], "the visitor's choice is never swapped");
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
