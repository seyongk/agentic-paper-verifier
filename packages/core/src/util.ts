import type { JsonObject, JsonValue } from "./types.ts";

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function deepClone<T>(v: T): T {
  return structuredClone(v);
}

let counter = 0;
/** Short unique id; uses crypto.randomUUID where available. */
export function newId(prefix: string): string {
  const rnd = globalThis.crypto?.randomUUID?.().slice(0, 8) ?? (++counter).toString(36);
  return `${prefix}_${rnd}`;
}

/** Wait `ms`, or reject with the signal's reason as soon as it aborts. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Send a read, and once more after a moment when the connection itself fails: a browser that changes networks
 * drops what is open, and one such moment must not cost a run its partner or its checks. Only for requests
 * that change nothing at the other end.
 */
export async function readAgain(send: () => Promise<Response>, signal?: AbortSignal): Promise<Response> {
  try {
    return await send();
  } catch (err) {
    if (signal?.aborted) throw err;
    await sleep(300, signal ?? new AbortController().signal);
    return send();
  }
}

/** How long another site may take to answer a read. */
export const ANSWER_MS = 15_000;

/**
 * Do `work` with a signal that also ends after `ms`, and then throw `late()`. A site that neither answers nor
 * refuses (a firewall that drops the request does the same) must cost a run that one answer, not all its time.
 */
export async function within<T>(ms: number, outer: AbortSignal | undefined, late: () => Error, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const limit = AbortSignal.timeout(ms);
  try {
    return await work(outer ? AbortSignal.any([outer, limit]) : limit);
  } catch (err) {
    outer?.throwIfAborted();
    if (limit.aborted) throw late();
    throw err;
  }
}

export function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/** Parse a model's tool-call argument string; an empty string means `{}`. */
export function parseArguments(raw: string): JsonObject {
  const text = raw.trim();
  if (text === "") return {};
  const parsed: unknown = JSON.parse(text);
  if (!isPlainObject(parsed)) throw new Error("Tool arguments must be a JSON object.");
  return parsed as JsonObject;
}

/** Stringify a tool result for the model; strings pass through unchanged. */
export function toModelText(v: JsonValue): string {
  return typeof v === "string" ? v : JSON.stringify(v);
}

export function originOf(url: string): string {
  return new URL(url).origin;
}

/** True for loopback hosts, where http is allowed during local development (spec §3.2). */
export function isLoopback(url: URL): boolean {
  const h = url.hostname;
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
}

/** Truncate long text for traces and UI previews. */
export function preview(text: string, max = 400): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

/** The provider's own words, closed with a full stop so that the next sentence does not run on. */
export function closed(detail: string): string {
  const words = detail.trimEnd();
  return !words || /[.!?…]["')\]]*$/.test(words) ? words : `${words}.`;
}
