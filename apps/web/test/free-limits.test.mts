// What OpenAICompatibleRouter does with `effort` and `thinkMs`, its stall timeout and the daily free
// quota, against scripted streams: no network, and a mocked clock.
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { AnthropicRouter, OpenAICompatibleRouter, RuntimeError, type ChatMessage, type ModelChunk, type ModelRequest, type RouterProfile } from "../../../packages/core/src/index.ts";

const FREE = "nvidia/nemotron-3.5-super-vl:free";
const EFFICIENT = "\n\n{reasoning effort: efficient}";
const TURN = { effort: "medium", maxTokens: 7000, thinkMs: 60_000 } as const;
const OPENROUTER = { provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" } as const;
const VLLM = { provider: "custom", baseUrl: "https://gpu.example/v1" } as const;
const SHARED = { provider: "publisher", baseUrl: "https://free.example/v1" } as const;
const OTHERS = [
  { provider: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-5.5" },
  { provider: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "models/gemini-3.8-flash" },
  { provider: "otari", baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" },
  { provider: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-opus-5-5" },
  { ...VLLM, model: "some/model" },
  { ...VLLM, model: "nvidia/nemotron-3-super-120b" },
  { ...OPENROUTER, model: "google/gemma-4-31b-it:free" },
] as const;

const tools: ModelRequest["tools"] = [{ type: "function", function: { name: "look", description: "Looks.", parameters: { type: "object", properties: {} } } }];
const user = (content: string): ChatMessage => ({ role: "user", content });
const history = (): ChatMessage[] => [
  { role: "system", content: "Be exact." },
  user("First question."),
  { role: "assistant", content: "First answer.", providerContent: { anthropic: [] } },
  user("Second question."),
  { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "look", arguments: "{}" } }] },
  { role: "tool", tool_call_id: "c1", content: "seen" },
];

/** A response stream the test writes to; `cut` is true once the router cancelled it. */
function live() {
  let c!: ReadableStreamDefaultController<Uint8Array>;
  const state = { cut: false };
  const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x), cancel: () => void (state.cut = true) });
  const raw = (s: string) => c.enqueue(new TextEncoder().encode(s));
  const choice = (delta: object, finish_reason: string | null = null) => raw(`data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`);
  return {
    state,
    response: new Response(body, { headers: { "content-type": "text/event-stream" } }),
    comment: () => raw(": OPENROUTER PROCESSING\n\n"),
    think: (reasoning: string) => choice({ role: "assistant", content: "", reasoning }),
    text: (content: string) => choice({ content }),
    call: () => choice({ tool_calls: [{ index: 0, id: "c9", function: { name: "look", arguments: "{}" } }] }),
    finish: (reason: string) => choice({}, reason),
    raw,
    end: (reason: string) => {
      choice({}, reason);
      raw("data: [DONE]\n\n");
      c.close();
    },
  };
}
const answered = (text = "done") => {
  const s = live();
  s.text(text);
  s.end("stop");
  return s.response;
};
const thoughtOnly = (thought: string) => {
  const s = live();
  s.think(thought);
  s.end("length");
  return s.response;
};

interface Sent {
  text: string;
  body: Record<string, unknown> & { messages: Array<{ role: string; content: string }> };
  signal: AbortSignal;
}

function router(profile: Pick<RouterProfile, "provider" | "baseUrl">, model: string, responses: Response[]) {
  const sent: Sent[] = [];
  const fetchFn = (async (_url: unknown, init?: RequestInit) => {
    sent.push({ text: String(init?.body), body: JSON.parse(String(init?.body)), signal: init!.signal! });
    const res = responses[sent.length - 1];
    assert.ok(res, `request ${sent.length} was not expected`);
    return res;
  }) as typeof fetch;
  const shared = profile.provider === "publisher";
  const r = new OpenAICompatibleRouter({ mode: shared ? "default" : "byok", ...profile, model, ...(shared ? {} : { apiKey: "k" }) }, { fetch: fetchFn });
  return { sent, complete: (request: Partial<ModelRequest>, signal = new AbortController().signal) => r.complete({ model, messages: [user("Compare.")], ...request }, signal) };
}

async function drain(chunks: AsyncIterable<ModelChunk>): Promise<ModelChunk[]> {
  const out: ModelChunk[] = [];
  for await (const c of chunks) out.push(c);
  return out;
}
const kinds = (chunks: ModelChunk[]) => chunks.map((c) => (c.type === "text" ? `text:${c.delta}` : c.type === "done" ? `done:${c.finishReason}` : c.type)).join(" ");

/** The body text of one request. */
async function bodyOf(profile: Pick<RouterProfile, "provider" | "baseUrl">, model: string, request: Partial<ModelRequest>): Promise<Sent> {
  const r = router(profile, model, [answered()]);
  await drain(r.complete(request));
  return r.sent[0]!;
}

/** Mocked setTimeout; `pass` moves it and lets the streams run. */
function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  return { settle, pass: async (ms: number) => (await settle(), t.mock.timers.tick(ms), await settle()) };
}

test("medium effort: the text goes once, to the last user message, of that model only", async () => {
  const messages = history();
  const before = structuredClone(messages);
  for (const [profile, model] of [[OPENROUTER, FREE], [SHARED, FREE], [VLLM, "nvidia/NVIDIA-Nemotron-3.5-Super-VL-120B-A12B"], [VLLM, "nemotron-3-5-super"]] as const) {
    // Twice with the same list, as the engine does from step to step.
    for (let step = 0; step < 2; step++) {
      const { body, text } = await bodyOf(profile, model, { messages, tools, ...TURN });
      assert.equal(text.split("reasoning effort").length, 2, model);
      assert.equal(body.messages[3]!.content, `Second question.${EFFICIENT}`);
      assert.ok(!("reasoning" in body) && !("chat_template_kwargs" in body));
      assert.equal(body["max_tokens"], profile === VLLM ? undefined : 7000);
    }
  }
  assert.deepEqual(messages, before);
});

test("off: the switch goes to that model through OpenRouter only", async () => {
  for (const profile of [OPENROUTER, SHARED]) {
    const { body, text } = await bodyOf(profile, FREE, { ...TURN, effort: "off" });
    assert.deepEqual([body["reasoning"], body["max_tokens"]], [{ enabled: false }, 7000]);
    assert.ok(!text.includes("reasoning effort"));
  }
  const onVllm = await bodyOf(VLLM, FREE, { ...TURN, effort: "off" });
  assert.equal(onVllm.text, JSON.stringify({ model: FREE, messages: [user("Compare.")], stream: true }));
});

test("every other provider gets the body it got before, whatever the agent's settings", async () => {
  const { providerContent: _p, ...plain } = history()[2] as Extract<ChatMessage, { role: "assistant" }>;
  const messages = history().map((m, i) => (i === 2 ? plain : m));
  for (const { model, ...profile } of OTHERS) {
    const expected = JSON.stringify({ model, messages, stream: true, tools, tool_choice: "auto", temperature: 0.2 });
    for (const turn of [{}, TURN, { ...TURN, effort: "off" as const }, { thinkMs: 5 }]) {
      assert.equal((await bodyOf(profile, model, { messages: history(), tools, temperature: 0.2, ...turn })).text, expected, `${profile.provider} ${JSON.stringify(turn)}`);
    }
  }
});

test("an agent without these settings sends the body it sent before, to that model too", async () => {
  const messages = [user("Compare.")];
  for (const { model, ...profile } of [...OTHERS, { ...OPENROUTER, model: FREE }, { ...SHARED, model: FREE }]) {
    assert.equal((await bodyOf(profile, model, {})).text, JSON.stringify({ model, messages, stream: true }));
    assert.equal((await bodyOf(profile, model, { maxTokens: 100 })).text, JSON.stringify({ model, messages, stream: true, max_tokens: 100 }));
  }
});

test("the Anthropic router ignores effort, thinkMs and the output limit sent with them", async () => {
  const bodies: string[] = [];
  const fetchFn = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(String(init?.body));
    return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "stop here" } }), { status: 400, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const r = new AnthropicRouter({ mode: "byok", provider: "anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-opus-5-5", apiKey: "k" }, { fetch: fetchFn });
  for (const turn of [{}, { effort: "medium", thinkMs: 1 }, { effort: "off" }, TURN] as const) {
    await assert.rejects(drain(r.complete({ model: "claude-opus-5-5", messages: history(), ...turn }, new AbortController().signal)), /stop here/);
  }
  assert.equal(bodies.length, 4);
  assert.equal(new Set(bodies).size, 1);
});

test("too long a thought is stopped at the provider and asked again with reasoning off and its notes", async (t) => {
  const { pass } = clock(t);
  for (const profile of [OPENROUTER, SHARED]) {
    const first = live();
    const r = router(profile, FREE, [first.response, answered("S1 | A1 | SAME")]);
    const run = drain(r.complete(TURN));
    // Queueing is not thinking: 100 s of the provider's comments do not count.
    for (let i = 0; i < 2; i++) {
      first.comment();
      await pass(50_000);
    }
    first.think("The cutoff in A1 ");
    await pass(30_000);
    first.think("equals S1.");
    await pass(29_999);
    assert.equal(r.sent.length, 1);
    assert.ok(!r.sent[0]!.signal.aborted);
    await pass(1);
    assert.ok(r.sent[0]!.signal.aborted && first.state.cut);
    const chunks = await run;
    assert.equal(kinds(chunks), "retry text:S1 | A1 | SAME done:stop");
    assert.match(chunks[0]!.type === "retry" ? chunks[0]!.reason : "", /still thinking after 60 s/);
    assert.equal(r.sent.length, 2);
    const { body, text } = r.sent[1]!;
    assert.deepEqual([body["reasoning"], body["max_tokens"], body.messages.length], [{ enabled: false }, 7000, 1]);
    assert.match(body.messages[0]!.content, /^Compare\.\n\n.*\nThe cutoff in A1 equals S1\.\n/s);
    assert.ok(!text.includes("reasoning effort") && !text.includes("tool"));
  }
});

test("the notes follow a tool result as their own message", async () => {
  const r = router(OPENROUTER, FREE, [thoughtOnly("Half done."), answered()]);
  await drain(r.complete({ ...TURN, messages: history(), tools }));
  const { messages } = r.sent[1]!.body;
  assert.equal(messages.length, history().length + 1);
  assert.equal(messages[3]!.content, "Second question.");
  assert.equal(messages.at(-1)!.role, "user");
  assert.match(messages.at(-1)!.content, /Half done\..*or call the tool you need/s);
});

test("visible text or a tool call ends the thinking clock", async (t) => {
  const { pass } = clock(t);
  for (const start of ["text", "call"] as const) {
    const s = live();
    const r = router(OPENROUTER, FREE, [s.response]);
    const run = drain(r.complete({ ...TURN, tools }));
    s.think("Hm.");
    await pass(50_000);
    if (start === "text") s.text("Row 1");
    else s.call();
    for (let i = 0; i < 4; i++) {
      await pass(50_000);
      s.comment();
    }
    s.end(start === "text" ? "stop" : "tool_calls");
    assert.equal(kinds(await run), start === "text" ? "text:Row 1 done:stop" : "tool_call done:tool_calls");
    assert.equal(r.sent.length, 1);
  }
});

test("a blank between thoughts is not an answer", async (t) => {
  const { pass } = clock(t);
  const s = live();
  const r = router(OPENROUTER, FREE, [s.response, answered()]);
  const run = drain(r.complete(TURN));
  s.think("Hm.");
  s.text("\n");
  await pass(60_000);
  assert.equal(kinds(await run), "text:\n retry text:done done:stop");
});

test("no clock without thinkMs, with reasoning already off, or for another model or host", async (t) => {
  const { pass } = clock(t);
  const { thinkMs: _t, ...noLimit } = TURN;
  for (const [profile, model, turn] of [
    [OPENROUTER, FREE, noLimit],
    [OPENROUTER, FREE, {}],
    [OPENROUTER, FREE, { ...TURN, effort: "off" }],
    [OPENROUTER, "google/gemma-4-31b-it:free", TURN],
    [VLLM, FREE, TURN],
  ] as const) {
    const s = live();
    const r = router(profile, model, [s.response]);
    const run = drain(r.complete(turn));
    for (let i = 0; i < 5; i++) {
      s.think("Hm.");
      await pass(50_000);
    }
    s.text("ok");
    s.end("stop");
    assert.equal(kinds(await run), "text:ok done:stop");
  }
});

test("an output limit spent on thinking alone takes the same path, once", async () => {
  for (const model of [FREE, "some/thinking-model"]) {
    const r = router(OPENROUTER, model, [thoughtOnly("Half done."), thoughtOnly("Still going.")]);
    assert.equal(kinds(await drain(r.complete(TURN))), "retry done:length");
    assert.deepEqual(r.sent[1]!.body["reasoning"], { enabled: false });
    assert.match(r.sent[1]!.body.messages[0]!.content, /Half done\./);
    assert.equal(r.sent.length, 2);
  }
  // Not when something was answered, without thinkMs, or where reasoning cannot be turned off.
  const partial = live();
  partial.think("Hm.");
  partial.text("Row 1");
  partial.end("length");
  assert.equal(kinds(await drain(router(OPENROUTER, FREE, [partial.response]).complete(TURN))), "text:Row 1 done:length");
  assert.equal(kinds(await drain(router(OPENROUTER, FREE, [thoughtOnly("Hm.")]).complete({ effort: "medium", maxTokens: 7000 }))), "done:length");
  assert.equal(kinds(await drain(router(VLLM, FREE, [thoughtOnly("Hm.")]).complete(TURN))), "done:length");
});

test("Stop during a thought ends the turn with the visitor's reason", async (t) => {
  const { settle } = clock(t);
  const s = live();
  const r = router(OPENROUTER, FREE, [s.response]);
  const ac = new AbortController();
  const run = drain(r.complete(TURN, ac.signal));
  s.think("Hm.");
  await settle();
  ac.abort(new DOMException("Stopped", "AbortError"));
  await assert.rejects(run, { name: "AbortError", message: "Stopped" });
  assert.equal(r.sent.length, 1);
});

test("a provider that sends comment lines and falls silent is given up after 60 s and asked once more", async (t) => {
  const { pass } = clock(t);
  const [a, b] = [live(), live()];
  const r = router(OPENROUTER, FREE, [a.response, b.response]);
  const run = drain(r.complete({}));
  run.catch(() => {});
  a.text("partial");
  await pass(59_999);
  assert.ok(!r.sent[0]!.signal.aborted);
  await pass(1);
  assert.ok(r.sent[0]!.signal.aborted && a.state.cut);
  await pass(500);
  assert.equal(r.sent[1]!.text, r.sent[0]!.text);
  await pass(60_000);
  await assert.rejects(run, (err: unknown) => err instanceof RuntimeError && err.code === "model_error" && /sent nothing for 60 s/.test(err.message));
});

test("a request without an answer is given up after 120 s, on OpenRouter only", async (t) => {
  const { pass } = clock(t);
  const wait = (profile: Pick<RouterProfile, "provider" | "baseUrl">) => {
    const signals: AbortSignal[] = [];
    const fetchFn = ((_url: unknown, init: RequestInit) => {
      signals.push(init.signal!);
      return signals.length > 1 ? Promise.resolve(answered()) : new Promise((_, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason)));
    }) as unknown as typeof fetch;
    const r = new OpenAICompatibleRouter({ mode: "byok", ...profile, model: FREE, apiKey: "k" }, { fetch: fetchFn });
    return { signals, run: drain(r.complete({ model: FREE, messages: [user("Compare.")] }, new AbortController().signal)) };
  };
  const slow = wait(OPENROUTER);
  await pass(119_000);
  assert.ok(!slow.signals[0]!.aborted);
  await pass(1_000);
  await pass(1_000);
  assert.equal(kinds(await slow.run), "retry text:done done:stop");
  const other = wait({ provider: "openai", baseUrl: "https://api.openai.com/v1" });
  other.run.catch(() => {});
  await pass(600_000);
  assert.ok(!other.signals[0]!.aborted);
});

/** A response whose headers come after `head` ms and whose body, `after` ms later or never. */
const slow = (signal: AbortSignal, head: number, init: ResponseInit, body?: string, after = 0) =>
  new Promise<Response>((resolve) =>
    setTimeout(() => resolve(new Response(new ReadableStream({
      start(c) {
        signal.addEventListener("abort", () => c.error(signal.reason));
        if (body !== undefined) setTimeout(() => (c.enqueue(new TextEncoder().encode(body)), c.close()), after);
      },
    }), init)), head));

test("an error whose body never ends is given up after 60 s and not tried again", async (t) => {
  const { pass } = clock(t);
  for (const status of [429, 503]) {
    const signals: AbortSignal[] = [];
    const fetchFn = (async (_url: unknown, { signal }: RequestInit) => (signals.push(signal!), slow(signal!, 0, { status, headers: { "retry-after": "5" } }))) as unknown as typeof fetch;
    const run = drain(new OpenAICompatibleRouter({ mode: "byok", ...OPENROUTER, model: FREE, apiKey: "k" }, { fetch: fetchFn }).complete({ model: FREE, messages: [user("Compare.")] }, new AbortController().signal));
    run.catch(() => {});
    await pass(0);
    await pass(59_000);
    assert.ok(!signals[0]!.aborted);
    await pass(1_000);
    await assert.rejects(run, (err: unknown) => err instanceof RuntimeError && err.message.includes(`HTTP ${status}`));
    assert.equal(signals.length, 1);
  }
});

test("an error whose headers come late is read whole: its wait is kept and the daily quota ends the tries", async (t) => {
  const { pass } = clock(t);
  const run = (init: ResponseInit, body: string) => {
    let sent = 0;
    const fetchFn = (async (_url: unknown, { signal }: RequestInit) => (sent++ ? answered() : slow(signal!, 119_000, init, body, 2_000))) as unknown as typeof fetch;
    const done = drain(new OpenAICompatibleRouter({ mode: "byok", ...OPENROUTER, model: FREE, apiKey: "k" }, { fetch: fetchFn }).complete({ model: FREE, messages: [user("Compare.")] }, new AbortController().signal));
    done.catch(() => {});
    return { done, sent: () => sent };
  };
  const wait = run({ status: 429, headers: { "retry-after": "30" } }, '{"error":{"message":"Rate limit exceeded"}}');
  await pass(119_000);
  await pass(2_000);
  await pass(29_000);
  assert.equal(wait.sent(), 1);
  await pass(1_000);
  assert.equal(kinds(await wait.done), "retry text:done done:stop");
  const quota = run({ status: 429 }, '{"error":{"message":"Rate limit exceeded: free-models-per-day"}}');
  await pass(119_000);
  await pass(2_000);
  await assert.rejects(quota.done, /free-models-per-day|HTTP 429/);
  assert.equal(quota.sent(), 1);
});

test("an answer in one piece whose body never ends is given up after 120 s and asked for once more", async (t) => {
  const { pass } = clock(t);
  const signals: AbortSignal[] = [];
  const fetchFn = (async (_url: unknown, { signal }: RequestInit) => (signals.push(signal!) > 1 ? answered() : slow(signal!, 0, { headers: { "content-type": "application/json" } }))) as unknown as typeof fetch;
  const run = drain(new OpenAICompatibleRouter({ mode: "byok", ...OPENROUTER, model: FREE, apiKey: "k" }, { fetch: fetchFn }).complete({ model: FREE, messages: [user("Compare.")] }, new AbortController().signal));
  await pass(0);
  await pass(119_000);
  assert.ok(!signals[0]!.aborted);
  await pass(1_000);
  await pass(1_000);
  assert.equal(kinds(await run), "retry text:done done:stop");
});

test("an answer in one piece is read after an error was, and one that is no JSON is named", async (t) => {
  const { pass } = clock(t);
  const json = (body: string) => new Response(body, { headers: { "content-type": "application/json" } });
  const whole = json(JSON.stringify({ choices: [{ message: { content: "hi" }, finish_reason: "stop" }] }));
  const r = router(OPENROUTER, FREE, [new Response("busy", { status: 503 }), whole]);
  const run = drain(r.complete({}));
  await pass(1_000);
  assert.equal(kinds(await run), "retry text:hi done:stop");
  const stream = router(OPENROUTER, FREE, [new Response("busy", { status: 503 }), answered()]);
  const second = drain(stream.complete({}));
  await pass(1_000);
  assert.equal(kinds(await second), "retry text:done done:stop");
  const broken = new Response(new ReadableStream({ pull: (c) => c.error(new TypeError("network error")) }), { headers: { "content-type": "application/json" } });
  const third = drain(router(OPENROUTER, FREE, [broken, answered()]).complete({}));
  await pass(1_000);
  assert.equal(kinds(await third), "retry text:done done:stop", "a connection that breaks is tried again");
  await assert.rejects(drain(router(OPENROUTER, FREE, [json("<html>Sign in</html>")]).complete({})), (err: unknown) => err instanceof RuntimeError && err.code === "model_error" && /not in the form of a model's answer/.test(err.message));
});

test("any other provider may be silent while its model thinks", async (t) => {
  const { pass } = clock(t);
  for (const { model, ...profile } of OTHERS.filter((o) => o.provider !== "openrouter")) {
    const s = live();
    const r = router(profile, model, [s.response]);
    const run = drain(r.complete({}));
    await pass(200_000);
    assert.ok(!r.sent[0]!.signal.aborted, model);
    s.text("late");
    s.end("stop");
    assert.equal(kinds(await run), "text:late done:stop", model);
  }
});

test("comment lines keep a stream alive", async (t) => {
  const { pass } = clock(t);
  const s = live();
  const r = router(OPENROUTER, FREE, [s.response]);
  const run = drain(r.complete({}));
  for (let i = 0; i < 6; i++) {
    s.comment();
    await pass(50_000);
  }
  s.text("late");
  s.end("stop");
  assert.equal(kinds(await run), "text:late done:stop");
});

test("a slow reader is not taken for a silent provider", async (t) => {
  const { pass } = clock(t);
  const s = live();
  const r = router(OPENROUTER, FREE, [s.response]);
  const chunks = r.complete(TURN)[Symbol.asyncIterator]();
  s.think("Hm.");
  s.text("one");
  assert.deepEqual((await chunks.next()).value, { type: "text", delta: "one" });
  await pass(300_000);
  assert.ok(!r.sent[0]!.signal.aborted);
  s.text("two");
  assert.deepEqual((await chunks.next()).value, { type: "text", delta: "two" });
  await pass(300_000);
  s.end("stop");
  assert.equal(((await chunks.next()).value as ModelChunk).type, "done");
});

test("a stream that hangs after its finish reason still gives its turn, after 5 s and with any provider", async (t) => {
  const { pass } = clock(t);
  for (const profile of [OPENROUTER, { provider: "openai", baseUrl: "https://api.openai.com/v1" } as const]) {
    const s = live();
    const r = router(profile, FREE, [s.response]);
    const run = drain(r.complete({}));
    s.text("all");
    s.finish("stop");
    await pass(3_000);
    s.comment(); // signs of life do not make it wait longer
    await pass(2_000);
    assert.ok(s.state.cut, profile.provider);
    assert.equal(kinds(await run), "text:all done:stop");
  }
});

test("an answer with a piece that cannot be read is not used, and asked for once more", async () => {
  const s = live();
  s.text("first row\n");
  s.raw('data: {"choices":[{"delta":{"content":"the only difference\n\n');
  s.text("last row");
  s.end("stop");
  const out = await drain(router(OPENROUTER, FREE, [s.response, answered("all rows")]).complete({}));
  assert.equal(kinds(out), "text:first row\n retry text:all rows done:stop");
  const late = live();
  late.text("all rows");
  late.finish("stop");
  late.raw('data: {"usage":{"prompt\n\ndata: [DONE]\n\n');
  assert.equal(kinds(await drain(router(OPENROUTER, FREE, [late.response]).complete({}))), "text:all rows done:stop", "after the finish reason nothing of the answer is lost");
});

test("a reader that leaves early stops the provider", async () => {
  const s = live();
  const r = router(OPENROUTER, FREE, [s.response]);
  s.text("one");
  for await (const _ of r.complete({})) break;
  assert.ok(r.sent[0]!.signal.aborted && s.state.cut);
});

test("the shared model's errors read as our Worker words them, and it is asked once when it says so", async () => {
  const refusal = (body: string, headers: Record<string, string> = {}) => new Response(body, { status: 429, headers });
  const said = JSON.stringify({ error: { message: "Today's shared free-model allowance is used up. Try again after 00:00 UTC.", type: "shared_free_model" } });
  const messageOf = (profile: typeof SHARED | typeof OPENROUTER, body: string, headers?: Record<string, string>) =>
    drain(router(profile, FREE, [refusal(body, headers)]).complete(TURN)).then(() => assert.fail("no error"), (err: unknown) => (err as Error).message);
  assert.equal(await messageOf(SHARED, said, { "X-Should-Retry": "false" }), "Today's shared free-model allowance is used up. Try again after 00:00 UTC.");
  // Something in front of the Worker answered: no key was used, so none is blamed.
  assert.match(await messageOf(OPENROUTER, said, { "X-Should-Retry": "false" }), /^The AI provider at openrouter\.ai .*HTTP 429/);
  assert.match(await messageOf(SHARED, "<html>Forbidden</html>", { "X-Should-Retry": "false" }), /^The shared free model could not be reached/);
  // JSON alone is not enough: "HTTP 402" from something in front of the Worker would send the visitor to top up an account that was not used.
  assert.match(await messageOf(SHARED, '{"message":"Payment required (HTTP 402)"}', { "X-Should-Retry": "false" }), /^The shared free model could not be reached/);
});

test("a used-up daily free quota is not tried again; a per-minute limit is", async (t) => {
  const refusal = (limit: string) =>
    new Response(JSON.stringify({ error: { message: `Rate limit exceeded: ${limit}.`, code: 429 } }), { status: 429, headers: { "content-type": "application/json", "x-should-retry": "true", "retry-after": "1" } });
  const day = router(OPENROUTER, FREE, [refusal("free-models-per-day")]);
  await assert.rejects(drain(day.complete({})), /HTTP 429.*free-models-per-day/);
  assert.equal(day.sent.length, 1);

  const { pass } = clock(t);
  const minute = router(OPENROUTER, FREE, [refusal("free-models-per-min"), answered()]);
  const run = drain(minute.complete({}));
  await pass(1000);
  assert.equal(kinds(await run), "retry text:done done:stop");
});
