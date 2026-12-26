// Retry behaviour of OpenAICompatibleRouter against scripted fake responses (no network).
import { fileURLToPath } from "node:url";
import { OpenAICompatibleRouter, AgentRuntime, resolveLimits, loadSite, loadNetwork, RuntimeError } from "../../../packages/core/src/index.ts";
import { VERIFIER_ACTIONS } from "../../../packages/core/src/verifier/index.ts";
import { liveAnswer, logRows } from "../../../apps/web/src/lib/trace.ts";
import { readFile } from "node:fs/promises";

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean, extra = "") => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` | ${extra}` : ""}`);
};

const sse = (...events: string[]) =>
  new Response(events.map((e) => `data: ${e}\n\n`).join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
const good = () => sse(JSON.stringify({ choices: [{ delta: { content: "hi" } }] }), JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }), "[DONE]");
const status = (code: number, headers: Record<string, string> = {}, body = `{"error":{"message":"nope"}}`) => new Response(body, { status: code, headers });

function router(responses: Array<() => Response | Promise<Response>>) {
  let n = 0;
  const fetchFn = (async () => {
    const f = responses[Math.min(n, responses.length - 1)]!;
    n++;
    return f();
  }) as typeof fetch;
  const r = new OpenAICompatibleRouter({ mode: "byok", provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "m", apiKey: "k" }, { fetch: fetchFn });
  return { r, calls: () => n };
}

async function drain(r: OpenAICompatibleRouter, signal = new AbortController().signal) {
  const chunks: any[] = [];
  const t0 = performance.now();
  try {
    for await (const c of r.complete({ model: "m", messages: [{ role: "user", content: "x" }] }, signal)) chunks.push(c);
    return { chunks, ms: performance.now() - t0, error: null as any };
  } catch (error) {
    return { chunks, ms: performance.now() - t0, error: error as any };
  }
}

// 1. 429 with Retry-After: 1, then success.
{
  const { r, calls } = router([() => status(429, { "retry-after": "1" }), good]);
  const res = await drain(r);
  const retry = res.chunks.find((c) => c.type === "retry");
  ok("429 + Retry-After 1 s retries once and succeeds", !res.error && calls() === 2 && res.chunks.at(-1)?.finishReason === "stop", `calls ${calls()} ms ${res.ms.toFixed(0)}`);
  ok("waits the Retry-After time", res.ms >= 950 && res.ms < 1600 && retry?.delayMs === 1000 && retry.attempt === 1 && retry.of === 2);
  ok("retry chunk comes before any text", res.chunks[0]?.type === "retry");
}
// 2. retry-after-ms wins over Retry-After.
{
  const { r } = router([() => status(503, { "retry-after-ms": "150", "retry-after": "30" }), good]);
  const res = await drain(r);
  ok("retry-after-ms is used first", !res.error && res.chunks[0]?.delayMs === 150 && res.ms < 900, `ms ${res.ms.toFixed(0)}`);
}
// 3. Retry-After as an HTTP date.
{
  const when = new Date(Date.now() + 2000).toUTCString();
  const { r } = router([() => status(429, { "retry-after": when }), good]);
  const res = await drain(r);
  ok("Retry-After as a date", !res.error && res.chunks[0]?.delayMs > 0 && res.chunks[0]?.delayMs <= 2000, `delay ${res.chunks[0]?.delayMs}`);
}
// 4. Server asks for more than a minute: no retry.
{
  const { r, calls } = router([() => status(429, { "retry-after": "120" }), good]);
  const res = await drain(r);
  ok("Retry-After 120 s is not waited for", res.error instanceof RuntimeError && calls() === 1 && res.ms < 200 && /HTTP 429/.test(res.error.message), res.error?.message);
}
// 5. 500 three times: two retries with backoff, then the error.
{
  const { r, calls } = router([() => status(500), () => status(500), () => status(500)]);
  const res = await drain(r);
  const waits = res.chunks.filter((c) => c.type === "retry").map((c) => c.delayMs);
  ok("5xx retries twice then fails", res.error?.code === "model_error" && calls() === 3 && waits.length === 2, `waits ${waits}`);
  ok("backoff 0.5 s then 1 s, less jitter", waits[0] >= 375 && waits[0] <= 500 && waits[1] >= 750 && waits[1] <= 1000);
}
// 6. Not retried: 401, 400, 402, and x-should-retry: false.
for (const [name, resp, code] of [
  ["401", () => status(401), "missing_key"],
  ["400", () => status(400), "model_error"],
  ["402", () => status(402), "model_error"],
  ["503 with x-should-retry: false", () => status(503, { "x-should-retry": "false" }), "model_error"],
] as const) {
  const { r, calls } = router([resp, good]);
  const res = await drain(r);
  ok(`${name} is not retried`, res.error?.code === code && calls() === 1 && !res.chunks.some((c) => c.type === "retry"));
}
// 7. x-should-retry: true on a 400.
{
  const { r, calls } = router([() => status(400, { "x-should-retry": "true", "retry-after-ms": "10" }), good]);
  const res = await drain(r);
  ok("x-should-retry: true retries a 400", !res.error && calls() === 2);
}
// 8. Connection failure twice, then success.
{
  let n = 0;
  const fetchFn = (async () => {
    n++;
    if (n <= 2) throw new TypeError("Failed to fetch");
    return good();
  }) as typeof fetch;
  const r = new OpenAICompatibleRouter({ mode: "byok", provider: "openai", baseUrl: "https://api.openai.com/v1", model: "m", apiKey: "k" }, { fetch: fetchFn });
  const res = await drain(r);
  ok("failed connection is retried", !res.error && n === 3 && res.chunks.filter((c) => c.type === "retry").length === 2);
}
// 9. Connection failure three times: the reach message.
{
  const fetchFn = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  const r = new OpenAICompatibleRouter({ mode: "byok", provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1", model: "m", apiKey: "k" }, { fetch: fetchFn });
  const res = await drain(r);
  ok("three failed connections give the reach message", /Could not reach the AI provider at openrouter\.ai/.test(res.error?.message ?? ""));
}
// 10. Abort during the wait stops at once with the abort reason.
{
  const { r } = router([() => status(429, { "retry-after": "30" }), good]);
  const ac = new AbortController();
  setTimeout(() => ac.abort(new DOMException("Stopped", "AbortError")), 200);
  const res = await drain(r, ac.signal);
  ok("abort during a retry wait stops at once", res.error?.name === "AbortError" && res.ms < 600, `ms ${res.ms.toFixed(0)}`);
}
// 11. OpenRouter's metadata.raw is in the message.
{
  const body = JSON.stringify({ error: { message: "Provider returned error", code: 429, metadata: { raw: "z-ai/glm-5.3:free is temporarily rate-limited upstream. Please retry shortly." } } });
  const { r } = router([() => status(429, { "retry-after": "120" }, body)]);
  const res = await drain(r);
  ok("message carries the upstream reason", /Provider returned error: z-ai\/glm-5\.3:free is temporarily rate-limited upstream/.test(res.error?.message ?? ""), res.error?.message);
}
// 12. A stream that breaks mid-answer is sent once more; a second drop gives the dropped-connection
// message. The text read before a drop comes first, and the retry chunk tells the engine to drop it.
const dropping = () => {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "partial" } }] })}\n\n`));
      setTimeout(() => c.error(new TypeError("network error")), 20);
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
};
{
  const { r, calls } = router([dropping, dropping]);
  const res = await drain(r);
  ok("mid-stream drop twice is named", res.error?.code === "model_error" && /dropped while the model was answering/.test(res.error.message) && res.chunks[0]?.delta === "partial" && calls() === 2, res.error?.message);
  ok("one resend after a mid-stream drop", res.chunks.map((c) => c.type).join(",") === "text,retry,text" && res.chunks[1].of === 1, JSON.stringify(res.chunks.map((c) => c.type)));
  const { r: r2, calls: calls2 } = router([dropping, good]);
  const res2 = await drain(r2);
  const { r: r4, calls: calls4 } = router([dropping, () => status(429), good]);
  const res4 = await drain(r4);
  ok("a resent request makes no retries of its own", !!res4.error && /429/.test(res4.error.message) && calls4() === 2, `calls ${calls4()} ${res4.error?.message}`);
  const ac = new AbortController();
  const { r: r5, calls: calls5 } = router([dropping, good]);
  const pending = drain(r5, ac.signal);
  setTimeout(() => ac.abort(new DOMException("Stopped", "AbortError")), 60);
  const res5 = await pending;
  ok("Stop during the resend wait stops at once", res5.error?.name === "AbortError" && calls5() === 1, `calls ${calls5()} ${res5.error?.name}`);
  ok("a resent turn after a drop completes", !res2.error && calls2() === 2 && res2.chunks.at(-1)?.finishReason === "stop" && res2.chunks.at(-2)?.delta === "hi", res2.error?.message);
}
// 13. An error event in the stream still reports the provider's words (not the dropped message).
{
  const { r } = router([() => sse(JSON.stringify({ error: { message: "upstream exploded" } }))]);
  const res = await drain(r);
  ok("in-stream error keeps its own message", /reported: upstream exploded/.test(res.error?.message ?? ""), res.error?.message);
}
// 14. Engine emits model.retrying and the log shows it.
{
  const ROOT = fileURLToPath(new URL("../../../apps/web/public", import.meta.url));
  const fileFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/links.json")) return new Response(JSON.stringify({ version: 1, networks: {} }));
    const name = url.split("/").pop()!;
    try {
      return new Response(await readFile(`${ROOT}/${name}`, "utf8"));
    } catch {
      return new Response("not found", { status: 404 });
    }
  }) as typeof fetch;
  const site = await loadSite("http://localhost:5173/", fileFetch);
  const network = await loadNetwork(site, "paper_verifier", { fetch: fileFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const { r } = router([() => status(429, { "retry-after-ms": "50" }, JSON.stringify({ error: { message: "busy" } })), good]);
  const events: any[] = [];
  const rt = new AgentRuntime({ pageOrigin: "http://localhost:5173", router: r, consent: { request: async () => ({ approved: true, scope: "once" }) }, limits: resolveLimits(), fetch: fileFetch, onEvent: (e) => events.push(e) });
  const result = await rt.run({ network, input: "hello" });
  const ev = events.find((e) => e.type === "model.retrying");
  ok("engine emits model.retrying", !!ev && ev.attempt === 1 && ev.of === 2 && ev.delayMs === 50 && /HTTP 429/.test(ev.reason), `run ${result.status}`);
  const row = logRows(events, network).find((x) => x.kind === "model");
  ok("log row reads as a retry", row?.title === "Verification Lead: retrying in 1 s (1 of 2)" && row.tone === "warn", row?.title);
  // 14b. After a mid-stream drop the engine drops the text it streamed: the answer is the resent turn's alone.
  {
    const { r: r3 } = router([dropping, good]);
    const events3: any[] = [];
    const rt3 = new AgentRuntime({ pageOrigin: "http://localhost:5173", router: r3, consent: { request: async () => ({ approved: true, scope: "once" }) }, limits: resolveLimits(), fetch: fileFetch, onEvent: (e) => events3.push(e) });
    const result3 = await rt3.run({ network, input: "hello" });
    ok("engine uses only the resent turn's text", result3.status === "completed" && result3.answer === "hi" && liveAnswer(events3) === "hi", `${result3.status} ${JSON.stringify(result3.answer)} live ${JSON.stringify(liveAnswer(events3))}`);
  }
}

// 15. Drop after the finish reason: the turn is complete and used.
{
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "all" } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`));
      setTimeout(() => c.error(new TypeError("network error")), 20);
    },
  });
  const { r } = router([() => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })]);
  const res = await drain(r);
  ok("drop after the finish reason still completes", !res.error && res.chunks.at(-1)?.finishReason === "stop", res.error?.message);
}
// 16. Stop pressed while the error body is read: no retry is reported.
{
  const ac = new AbortController();
  const slowBody = new ReadableStream<Uint8Array>({
    start(c) {
      ac.signal.addEventListener("abort", () => c.error(new DOMException("Stopped", "AbortError")));
    },
  });
  const { r } = router([() => new Response(slowBody, { status: 503 }), good]);
  setTimeout(() => ac.abort(new DOMException("Stopped", "AbortError")), 100);
  const res = await drain(r, ac.signal);
  ok("abort while reading an error body reports no retry", res.error?.name === "AbortError" && !res.chunks.some((c) => c.type === "retry"), JSON.stringify(res.chunks.map((c) => c.type)));
}
// 17. In-stream error and JSON-body error carry metadata.raw.
{
  const err = { error: { message: "Provider returned error", metadata: { raw: { code: "overloaded", note: "upstream busy" } } } };
  const { r } = router([() => sse(JSON.stringify(err))]);
  const res = await drain(r);
  ok("in-stream error carries raw (object)", /Provider returned error: \{"code":"overloaded","note":"upstream busy"\}/.test(res.error?.message ?? ""), res.error?.message);
  const { r: r2 } = router([() => new Response(JSON.stringify({ error: { message: "Provider returned error", metadata: { raw: "upstream busy" } } }), { status: 200, headers: { "content-type": "application/json" } })]);
  const res2 = await drain(r2);
  ok("JSON-body error carries raw", /Provider returned error: upstream busy/.test(res2.error?.message ?? ""), res2.error?.message);
}
// 18. retry-after-ms 0 falls through to Retry-After, as the SDKs do.
{
  const { r } = router([() => status(429, { "retry-after-ms": "0", "retry-after": "1" }), good]);
  const res = await drain(r);
  ok("retry-after-ms 0 uses Retry-After", !res.error && res.chunks[0]?.delayMs === 1000, `delay ${res.chunks[0]?.delayMs}`);
}
console.log(fail ? `FAILED ${fail} of ${pass + fail}` : `ALL PASS (${pass})`);
process.exit(fail ? 1 : 0);
