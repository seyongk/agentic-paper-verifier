/**
 * Shared free model: POST /v1/chat/completions, OpenAI-compatible, for the one site named in
 * ALLOWED_ORIGIN. The Worker adds the site's OpenRouter key, fixes the model, and caps use per
 * day (UTC, the free quota's own reset) and per visitor. It keeps no prompt, answer or paper text:
 * KV holds only two counters. Off until ENABLED is "true".
 *
 * The free quota is small (50 requests a day for the whole account) and a full check makes about
 * 18 requests, so the caps are the product here: when they are reached the site says so and the
 * visitor keeps the scripted demo or brings a key.
 */
/** The two KV methods used here; avoids a workers-types dependency. */
export interface Counters {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface Env {
  OPENROUTER_API_KEY?: string;
  ENABLED?: string;
  MODEL: string;
  ALLOWED_ORIGIN: string;
  DAILY_CAP: string;
  IP_CAP: string;
  LIMITS: Counters;
}

const UPSTREAM = "https://openrouter.ai/api/v1/chat/completions";
const MAX_BODY_CHARS = 700_000;
const MAX_MESSAGES = 80;
const MAX_TOOLS = 24;
const MAX_OUTPUT_TOKENS = 8000;
const TTL_SECONDS = 2 * 24 * 3600;

const cors = (env: Env): Record<string, string> => ({
  "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Expose-Headers": "Retry-After",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

const reply = (env: Env, status: number, message: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { message } }), { status, headers: { "Content-Type": "application/json", ...cors(env), ...extra } });

const utcDay = (now: Date) => now.toISOString().slice(0, 10);
const secondsToUtcMidnight = (now: Date) => Math.max(1, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000));

async function visitorKey(request: Request, day: string): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day}|${ip}`));
  return `ip:${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const count = async (env: Env, key: string) => Number.parseInt((await env.LIMITS.get(key)) ?? "0", 10) || 0;

const isStr = (v: unknown): v is string => typeof v === "string";
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/**
 * Messages rebuilt from the shapes the page sends, text only. File, image and audio parts are refused:
 * the router bills some of them (PDF OCR) to the site's key, and nothing here is counted per page.
 */
function cleanMessages(raw: unknown[]): Array<Record<string, unknown>> | null {
  const out: Array<Record<string, unknown>> = [];
  for (const item of raw) {
    const m = obj(item);
    if (!m) return null;
    const role = m["role"];
    if ((role === "system" || role === "user") && isStr(m["content"])) out.push({ role, content: m["content"] });
    else if (role === "tool" && isStr(m["content"]) && isStr(m["tool_call_id"])) out.push({ role, tool_call_id: m["tool_call_id"], content: m["content"] });
    else if (role === "assistant" && (m["content"] === null || isStr(m["content"]))) {
      const msg: Record<string, unknown> = { role, content: m["content"] };
      if (m["tool_calls"] !== undefined) {
        if (!Array.isArray(m["tool_calls"])) return null;
        const calls: unknown[] = [];
        for (const c of m["tool_calls"]) {
          const call = obj(c);
          const fn = obj(call?.["function"]);
          if (!call || !fn || !isStr(call["id"]) || !isStr(fn["name"]) || !isStr(fn["arguments"])) return null;
          calls.push({ id: call["id"], type: "function", function: { name: fn["name"], arguments: fn["arguments"] } });
        }
        msg["tool_calls"] = calls;
      }
      out.push(msg);
    } else return null;
  }
  return out;
}

/** The upstream body, built from an allowlist: the model and the key are the site's, never the caller's. */
export function upstreamBody(raw: unknown, model: string): { body: Record<string, unknown> } | { error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { error: "The request body must be a JSON object." };
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r["messages"]) || r["messages"].length === 0 || r["messages"].length > MAX_MESSAGES) return { error: `messages must be a list of 1 to ${MAX_MESSAGES} items.` };
  const messages = cleanMessages(r["messages"]);
  if (!messages) return { error: "messages must be plain text chat messages." };
  const body: Record<string, unknown> = { model, messages, stream: r["stream"] !== false };
  if (r["tools"] !== undefined) {
    if (!Array.isArray(r["tools"]) || r["tools"].length > MAX_TOOLS) return { error: `tools must be a list of at most ${MAX_TOOLS} items.` };
    // Only plain function tools: the router offers server-side tools (for example subagents on other, paid models) that the site's key would pay for.
    const plain = r["tools"].every((t) => typeof t === "object" && t !== null && (t as Record<string, unknown>)["type"] === "function" && typeof (t as { function?: { name?: unknown } }).function?.name === "string");
    if (!plain) return { error: "tools must be function tools." };
    body["tools"] = r["tools"].map((t) => ({ type: "function", function: (t as { function: unknown }).function }));
    if (r["tool_choice"] === "auto" || r["tool_choice"] === "none") body["tool_choice"] = r["tool_choice"];
  }
  if (typeof r["temperature"] === "number" && r["temperature"] >= 0 && r["temperature"] <= 2) body["temperature"] = r["temperature"];
  body["max_tokens"] = typeof r["max_tokens"] === "number" && r["max_tokens"] > 0 ? Math.min(Math.floor(r["max_tokens"]), MAX_OUTPUT_TOKENS) : MAX_OUTPUT_TOKENS;
  // Of the router's reasoning settings, the caller may only turn reasoning off.
  if (obj(r["reasoning"])?.["enabled"] === false) body["reasoning"] = { enabled: false };
  return { body };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(env) });
    if (request.headers.get("Origin") !== env.ALLOWED_ORIGIN) return reply(env, 403, "This endpoint serves one site only.");
    const enabled = env.ENABLED === "true" && !!env.OPENROUTER_API_KEY;

    if (request.method === "GET" && url.pathname === "/status") {
      const day = utcDay(new Date());
      const remaining = enabled ? Math.max(0, Number(env.DAILY_CAP) - (await count(env, `day:${day}`))) : 0;
      return new Response(JSON.stringify({ enabled, model: env.MODEL, remaining_today: remaining }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(env) } });
    }
    if (request.method !== "POST" || url.pathname !== "/v1/chat/completions") return reply(env, 404, "Not found.");
    if (!enabled) return reply(env, 503, "The shared free model is not available right now.");

    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return reply(env, 413, "The request is too large for the shared free model.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return reply(env, 400, "The request body is not valid JSON.");
    }
    const built = upstreamBody(parsed, env.MODEL);
    if ("error" in built) return reply(env, 400, built.error);

    // The day is read after the body, so a slow upload that crosses 00:00 UTC is charged to the day it spends.
    const now = new Date();
    const day = utcDay(now);
    const retryAfter = { "Retry-After": String(secondsToUtcMidnight(now)) };
    const dayKey = `day:${day}`;
    const ipKey = await visitorKey(request, day);
    const [total, mine] = await Promise.all([count(env, dayKey), count(env, ipKey)]);
    if (total >= Number(env.DAILY_CAP)) return reply(env, 429, "Today's shared free-model allowance is used up. Try again after 00:00 UTC, use your own key, or use the scripted demo.", retryAfter);
    if (mine >= Number(env.IP_CAP)) return reply(env, 429, "You have used your share of the free model today. Use your own key, or try again after 00:00 UTC.", retryAfter);
    // The read-then-write is not atomic: two requests at the cap can both pass. The overshoot is a request or two.
    await Promise.all([env.LIMITS.put(dayKey, String(total + 1), { expirationTtl: TTL_SECONDS }), env.LIMITS.put(ipKey, String(mine + 1), { expirationTtl: TTL_SECONDS })]);

    let upstream: Response;
    try {
      upstream = await fetch(UPSTREAM, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: request.headers.get("Accept") ?? "text/event-stream", Authorization: `Bearer ${env.OPENROUTER_API_KEY}` },
        body: JSON.stringify(built.body),
        // When the page gives a request up (a thought that takes too long, Stop), the model stops too.
        signal: request.signal,
      });
    } catch {
      return reply(env, 502, "The shared free model could not be reached.");
    }
    const headers = new Headers(cors(env));
    headers.set("Content-Type", upstream.headers.get("Content-Type") ?? "application/json");
    headers.set("Cache-Control", "no-store");
    const wait = upstream.headers.get("Retry-After");
    if (wait) headers.set("Retry-After", wait);
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
