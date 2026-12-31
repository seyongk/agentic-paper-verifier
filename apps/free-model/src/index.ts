/**
 * Shared free model: POST /v1/chat/completions, OpenAI-compatible, for the one site named in
 * ALLOWED_ORIGIN. The Worker adds the site's OpenRouter key, fixes the model, and caps use per
 * day (UTC, the free quota's own reset) and per visitor. It keeps no prompt, answer or paper text:
 * one Durable Object holds today's counts. Off until ENABLED is "true".
 *
 * The free quota is small (50 requests a day for the whole account) and a full check makes about
 * 18 requests, so the caps are the product here: when they are reached the site says so and the
 * visitor keeps the scripted demo or brings a key.
 */
/** The parts of the Durable Object API used here; avoids a workers-types dependency. */
export interface CounterStorage {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
}
export interface CounterNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(url: string, init?: RequestInit): Promise<Response> };
}

interface Counts {
  day: string;
  total: number;
  /** By a hash of the day and the visitor's address. */
  visitors: Record<string, number>;
}

/**
 * Today's counts. All requests go to one object, and it takes no other request while it waits for
 * its storage, so the two readers of one check, who ask at the same moment, are both counted. (KV
 * would lose one: it allows one write a second to a key, and both would read the same count.)
 */
export class DailyCounter {
  #storage: CounterStorage;
  constructor(state: { storage: CounterStorage }) {
    this.#storage = state.storage;
  }

  /**
   * Today's total and this visitor's part of it. `take` also takes one request, if both caps allow it.
   * `spent` ends the day: the router says that the account's own quota is used up, which this count cannot see.
   */
  async fetch(request: Request): Promise<Response> {
    const { day, visitor, dailyCap, visitorCap, take, spent } = (await request.json()) as { day: string; visitor: string; dailyCap: number; visitorCap: number; take?: boolean; spent?: boolean };
    const kept = (await this.#storage.get("counts")) as Counts | undefined;
    // A request of the old day that arrives after midnight counts for the new one and does not bring the old day back.
    const counts: Counts = kept && kept.day >= day ? kept : { day, total: 0, visitors: {} };
    const mine = counts.visitors[visitor] ?? 0;
    const full = counts.total >= dailyCap ? "day" : mine >= visitorCap ? "visitor" : null;
    if (take && !full) {
      counts.total += 1;
      counts.visitors[visitor] = mine + 1;
      await this.#storage.put("counts", counts);
    } else if (spent && counts.day === day && counts.total < dailyCap) {
      counts.total = dailyCap;
      await this.#storage.put("counts", counts);
    }
    return Response.json({ left: Math.max(0, dailyCap - counts.total), leftForVisitor: Math.max(0, Math.min(dailyCap - counts.total, visitorCap - (counts.visitors[visitor] ?? 0))), full });
  }
}

export interface Env {
  OPENROUTER_API_KEY?: string;
  ENABLED?: string;
  MODEL: string;
  /** Offered, by its own name, while the provider of MODEL is down. */
  BACKUP_MODEL?: string;
  ALLOWED_ORIGIN: string;
  DAILY_CAP: string;
  IP_CAP: string;
  COUNTER: CounterNamespace;
}

const UPSTREAM = "https://openrouter.ai/api/v1/chat/completions";
const KEY_INFO = "https://openrouter.ai/api/v1/key";
const MAX_BODY_CHARS = 700_000;
const MAX_MESSAGES = 80;
const MAX_TOOLS = 24;
const MAX_OUTPUT_TOKENS = 8000;

const cors = (env: Env): Record<string, string> => ({
  "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Expose-Headers": "Retry-After, X-Should-Retry",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

/** `type` tells the page's router that the sentence is ours and not that of something in front of this Worker. */
const reply = (env: Env, status: number, message: string, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { message, type: "shared_free_model" } }), { status, headers: { "Content-Type": "application/json", ...cors(env), ...extra } });

const utcDay = (now: Date) => now.toISOString().slice(0, 10);
const secondsToUtcMidnight = (now: Date) => Math.max(1, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000));

async function visitorKey(request: Request, day: string): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day}|${ip}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface Allowance {
  left: number;
  leftForVisitor: number;
  full: "day" | "visitor" | null;
}

async function counted(env: Env, day: string, visitor: string, what: { take?: true; spent?: true } = {}): Promise<Allowance> {
  const body = JSON.stringify({ day, visitor, ...what, dailyCap: Number(env.DAILY_CAP), visitorCap: Number(env.IP_CAP) });
  const res = await env.COUNTER.get(env.COUNTER.idFromName("all")).fetch("https://counter/", { method: "POST", body });
  if (!res.ok) throw new Error(`The counter answered ${res.status}.`);
  return (await res.json()) as Allowance;
}

/**
 * What the router says is left of the account's own free quota today. The site's makers use the same
 * account for their tests, which the counter does not see. Asking takes none of the quota.
 */
async function leftAtRouter(env: Env): Promise<number | "key refused" | "unknown"> {
  try {
    const res = await fetch(KEY_INFO, { headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}` }, redirect: "manual", signal: AbortSignal.timeout(3000) });
    if (res.status === 401 || res.status === 403) return "key refused";
    const left = obj(obj(obj(await res.json())?.["data"])?.["free_model_daily_requests"])?.["remaining"];
    return res.ok && typeof left === "number" ? Math.max(0, left) : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * From the router's public list, which takes none of the quota. A provider's `status` is 0 when all
 * is well, but below 0 does not mean down: on 2026-12-31 one that answered 404 to everything had -5
 * and an uptime of 0, and an hour later, answering again, -2 and an uptime of 100. The uptime of
 * the last five minutes is null when too few asked; anything between leaves the state unknown.
 */
async function stateOf(model: string): Promise<"up" | "down" | "unknown"> {
  try {
    const res = await fetch(`https://openrouter.ai/api/v1/models/${model}/endpoints`, { redirect: "manual", signal: AbortSignal.timeout(3000) });
    if (res.status === 404) return "down";
    const endpoints = obj(obj(await res.json())?.["data"])?.["endpoints"];
    if (!res.ok || !Array.isArray(endpoints)) return "unknown";
    const served = endpoints.map((e) => ({ status: obj(e)?.["status"], share: obj(e)?.["uptime_last_5m"] }));
    if (served.some(({ status, share }) => status === 0 || share === 100)) return "up";
    return served.every(({ share }) => share === 0) ? "down" : "unknown";
  } catch {
    return "unknown";
  }
}

/** The models a visitor can have agreed to, the usual one first. */
const modelsOf = (env: Env): string[] => (env.BACKUP_MODEL ? [env.MODEL, env.BACKUP_MODEL] : [env.MODEL]);

/** The first of them that is up, else the first not known to be down, else null. */
async function modelNow(env: Env): Promise<string | null> {
  const models = modelsOf(env);
  const states = await Promise.all(models.map(stateOf));
  return models[states.indexOf("up")] ?? models[states.indexOf("unknown")] ?? null;
}

/** The words are the page's: its model settings and the button in them. */
const INSTEAD = "“Stop using it” under “Change your model or key” brings back what you had before: your own key, or without one the checks that need no model.";
const OFF = `The shared free model is not available right now. ${INSTEAD}`;
const DAY_USED_UP = `Today's requests to the shared free model are used up; there are new ones after 00:00 UTC. ${INSTEAD}`;
/** Read by the page's router: a second attempt would only be refused again. */
const NO_RETRY = { "X-Should-Retry": "false" };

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

/** The start of an answer that is no stream; a body that never ends does not hold the visitor's page. */
async function startOf(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const late = setTimeout(() => void reader.cancel().catch(() => {}), 5000);
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < 16_000) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    // The connection dropped: what came before it still counts.
  } finally {
    clearTimeout(late);
    void reader.cancel().catch(() => {});
  }
  return text;
}

/** The router's error: its message and status alone, since the body around them names the account that owns the key. Under HTTP 200 the status is in the body; `unread` when it is not there either. */
function errorIn(res: Response, body: string): { status: number; unread: boolean; reason: string } {
  let error: Record<string, unknown> | null = null;
  try {
    error = obj((JSON.parse(body) as { error?: unknown }).error);
  } catch {
    // Not JSON: an HTML error page, say.
  }
  const code = res.ok ? Number(error?.["code"]) : res.status;
  const read = code >= 400 && code < 600;
  return { status: read ? code : 502, unread: !read, reason: isStr(error?.["message"]) ? `, “${error["message"].slice(0, 200)}”` : "" };
}

/** The upstream body, built from an allowlist: the model and the key are the site's, never the caller's. */
export function upstreamBody(raw: unknown, model: string): { body: Record<string, unknown> } | { error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { error: "The request body must be a JSON object." };
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r["messages"]) || r["messages"].length === 0 || r["messages"].length > MAX_MESSAGES) return { error: `messages must be a list of 1 to ${MAX_MESSAGES} items.` };
  const messages = cleanMessages(r["messages"]);
  if (!messages) return { error: "messages must be plain text chat messages." };
  const body: Record<string, unknown> = { model, messages, stream: true };
  if (r["tools"] !== undefined) {
    if (!Array.isArray(r["tools"]) || r["tools"].length > MAX_TOOLS) return { error: `tools must be a list of at most ${MAX_TOOLS} items.` };
    // Only plain function tools: the router offers server-side tools (for example subagents on other, paid models) that the site's key would pay for.
    const plain = r["tools"].every((t) => typeof t === "object" && t !== null && (t as Record<string, unknown>)["type"] === "function" && typeof (t as { function?: { name?: unknown } }).function?.name === "string");
    if (!plain) return { error: "tools must be function tools." };
    body["tools"] = r["tools"].map((t) => ({ type: "function", function: (t as { function: unknown }).function }));
    if (r["tool_choice"] === "auto" || r["tool_choice"] === "none") body["tool_choice"] = r["tool_choice"];
  }
  if (typeof r["temperature"] === "number" && r["temperature"] >= 0 && r["temperature"] <= 2) body["temperature"] = r["temperature"];
  body["max_tokens"] = typeof r["max_tokens"] === "number" && r["max_tokens"] > 0 ? Math.min(Math.max(1, Math.floor(r["max_tokens"])), MAX_OUTPUT_TOKENS) : MAX_OUTPUT_TOKENS;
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
      const now = enabled ? await counted(env, day, await visitorKey(request, day)).catch(() => null) : null;
      const [real, model] = now?.left ? await Promise.all([leftAtRouter(env), modelNow(env)]) : ["unknown" as const, env.MODEL];
      // Without its counts the relay lets nothing through, which is as good as off; so is a key that the router refuses, or no model that is up.
      const on = now && model && real !== "key refused" ? now : null;
      const most = typeof real === "number" ? real : Infinity;
      return new Response(JSON.stringify({ enabled: !!on, model: model ?? env.MODEL, remaining_today: Math.min(on?.left ?? 0, most), remaining_for_you: Math.min(on?.leftForVisitor ?? 0, most) }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(env) } });
    }
    if (request.method !== "POST" || url.pathname !== "/v1/chat/completions") return reply(env, 404, "Not found.");
    if (!enabled) return reply(env, 503, OFF, NO_RETRY);

    // One of the characters that `length` counts takes at most 3 bytes in UTF-8.
    if (Number(request.headers.get("Content-Length")) > 3 * MAX_BODY_CHARS) return reply(env, 413, "The request is too large for the shared free model.");
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return reply(env, 413, "The request is too large for the shared free model.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return reply(env, 400, "The request body is not valid JSON.");
    }
    // The visitor agreed to the model that the page named. A page left open from before a change here must ask again.
    const model = modelsOf(env).find((m) => m === obj(parsed)?.["model"]);
    const built = upstreamBody(parsed, model ?? env.MODEL);
    if ("error" in built) return reply(env, 400, built.error);
    if (!model) {
      return reply(env, 409, `The shared free model is no longer the one that you chose. To use the one offered now, press “Stop using it” under “Change your model or key” and choose the shared free model again.`, NO_RETRY);
    }

    // The day is read after the body, so a slow upload that crosses 00:00 UTC is charged to the day it spends.
    const now = new Date();
    const day = utcDay(now);
    const retryAfter = { "Retry-After": String(secondsToUtcMidnight(now)) };
    const visitor = await visitorKey(request, day);
    let full: Allowance["full"];
    try {
      ({ full } = await counted(env, day, visitor, { take: true }));
    } catch {
      // Uncounted requests could use up the site's quota, so none pass.
      return reply(env, 503, OFF, NO_RETRY);
    }
    if (full === "day") return reply(env, 429, DAY_USED_UP, { ...retryAfter, ...NO_RETRY });
    if (full === "visitor") return reply(env, 429, `The requests to the shared free model from your network address are used up for today; there are new ones after 00:00 UTC. ${INSTEAD}`, { ...retryAfter, ...NO_RETRY });

    let upstream: Response;
    try {
      upstream = await fetch(UPSTREAM, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: request.headers.get("Accept") ?? "text/event-stream", Authorization: `Bearer ${env.OPENROUTER_API_KEY}` },
        body: JSON.stringify(built.body),
        // The key goes to this host only.
        redirect: "manual",
        // When the page gives a request up (a thought that takes too long, Stop), the model stops too.
        signal: request.signal,
      });
    } catch {
      return reply(env, 502, `The shared free model could not be reached. ${INSTEAD}`);
    }
    if (upstream.status >= 300 && upstream.status < 400) return reply(env, 502, `The shared free model could not be reached. ${INSTEAD}`);
    const wait = upstream.headers.get("Retry-After");
    // The page asks for streams, so anything else is an error, also under HTTP 200. An error inside a
    // stream passes as it is: its documented shape does not name the account, and reading every piece of
    // a stream could take the 10 ms of processor time that a request has on the free plan.
    if (!upstream.ok || !(upstream.headers.get("Content-Type") ?? "").includes("text/event-stream")) {
      const said = await startOf(upstream);
      const { status, unread, reason } = errorIn(upstream, said);
      if (status === 429 && said.includes("free-models-per-day")) {
        await counted(env, day, visitor, { spent: true }).catch(() => {});
        return reply(env, 429, DAY_USED_UP, { ...retryAfter, ...NO_RETRY });
      }
      if (status === 404 && env.BACKUP_MODEL) return reply(env, 503, `${model} is down at its provider. Press “Stop using it” under “Change your model or key”: another free model may be offered there. If not, you have what you had before.`, NO_RETRY);
      // The site's key was refused or is out of credit, or the model is gone: nothing the visitor can change.
      if ([401, 402, 403, 404].includes(status)) return reply(env, 503, OFF, NO_RETRY);
      return reply(env, status, `The provider of the shared free model is busy or failed (HTTP ${status}${reason}). Try again in a minute. ${INSTEAD}`, {
        ...(wait ? { "Retry-After": wait } : {}),
        // What went wrong is unknown, and each new attempt would take one more of the day's requests.
        ...(unread ? NO_RETRY : {}),
      });
    }
    const headers = new Headers(cors(env));
    headers.set("Content-Type", "text/event-stream");
    headers.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
