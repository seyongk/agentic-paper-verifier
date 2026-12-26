import { RuntimeError } from "../errors.ts";
import type { JsonValue, SharedAction, SharedActionsRequest, SharedActionsRunner } from "../types.ts";
import { isPlainObject } from "../util.ts";

/** The nsDeploy protocol between a page and another site's `actions.bridge` page (MVP spec §7, "Cross-site browser actions"). */
export const BRIDGE_PROTOCOL = "nsdeploy-actions-v1";

const MAX_ACTIONS = 100;
const MAX_DESCRIPTION = 2_000;
/** Characters of one result. A longer one is an error, not a cut copy a model would take for the whole. */
const MAX_RESULT = 100_000;

/** A connected bridge: its port, and what closes the frame behind it. */
export interface BridgeConnection {
  port: MessagePort;
  close(): void;
}

/** Opens the bridge page at `url` and completes the handshake; `FrameBridge` does it with a hidden frame. */
export type BridgeOpener = (url: string, signal: AbortSignal) => Promise<BridgeConnection>;

export interface SharedActionsOptions {
  /** Time for the bridge page to load and answer the handshake. Default 10 s, as in the reference runtime. */
  connectMs?: number;
  /** Time one call may take after that. Default 30 s. */
  callMs?: number;
}

/**
 * Runs the read-only actions another site shares with this page. The code stays on that site:
 * its bridge page runs in a frame on its own origin, and only JSON crosses. A write or an action
 * that wants its own window is never offered. Each call opens a new frame, so no state is kept
 * from one call to the next and a closed frame ends whatever it still does.
 */
export class SharedActionsClient implements SharedActionsRunner {
  private readonly open: BridgeOpener;
  private readonly connectMs: number;
  private readonly callMs: number;

  constructor(open: BridgeOpener, options: SharedActionsOptions = {}) {
    this.open = open;
    this.connectMs = options.connectMs ?? 10_000;
    this.callMs = options.callMs ?? 30_000;
  }

  async list(bridgeUrl: string, signal: AbortSignal): Promise<SharedAction[]> {
    const catalog = await this.request(bridgeUrl, { type: "catalog" }, signal);
    if (!Array.isArray(catalog) || catalog.length > MAX_ACTIONS) throw new RuntimeError("tool_error", "The site's action list is not in the expected form.", new URL(bridgeUrl).origin);
    const found = new Map<string, SharedAction>();
    for (const a of catalog) {
      if (!isPlainObject(a) || typeof a["name"] !== "string" || !/^[A-Za-z][\w-]{0,79}$/.test(a["name"]) || found.has(a["name"])) continue;
      if (a["effect"] !== "read" || a["availability"] !== "bridge" || !isPlainObject(a["inputSchema"])) continue;
      found.set(a["name"], { name: a["name"], description: typeof a["description"] === "string" ? a["description"].slice(0, MAX_DESCRIPTION) : a["name"], inputSchema: a["inputSchema"] });
    }
    return [...found.values()];
  }

  async run({ bridgeUrl, name, args, requestId, signal }: SharedActionsRequest): Promise<JsonValue> {
    // No private context leaves the page: `slyData` is always empty, and what the action would write back is dropped.
    const value = await this.request(bridgeUrl, { type: "execute", name, args, requestId, slyData: {} }, signal);
    if (!isPlainObject(value)) return value;
    const { sly_data: _private, ...result } = value;
    return result;
  }

  /**
   * Opens the bridge page. If it has not answered after 40% of the time, a second frame is tried beside
   * the first and the first to answer is used: seen on 2026-12-26, one load of a page that answers within
   * a second hung for all of it.
   */
  private async connect(url: string, signal: AbortSignal): Promise<BridgeConnection> {
    const over = new AbortController();
    let connected = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = async () => {
      const connection = await this.open(url, AbortSignal.any([signal, over.signal]));
      if (connected || signal.aborted) {
        connection.close();
        return new Promise<never>(() => {});
      }
      connected = true;
      return connection;
    };
    try {
      return await Promise.race([
        attempt(),
        new Promise<BridgeConnection>((resolve, reject) => {
          timer = setTimeout(() => void attempt().then(resolve, reject), this.connectMs * 0.4);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      over.abort(new Error("The other frame connected first."));
    }
  }

  private async request(bridgeUrl: string, message: Record<string, unknown>, outer: AbortSignal): Promise<JsonValue> {
    const origin = new URL(bridgeUrl).origin;
    outer.throwIfAborted();
    const fail = (text: string) => new RuntimeError("tool_error", text, origin);
    const step = async <T>(ms: number, late: string, work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
      const timer = AbortSignal.timeout(ms);
      const signal = AbortSignal.any([outer, timer]);
      let stop: (() => void) | undefined;
      const stopped = new Promise<never>((_, reject) => {
        stop = () => reject(outer.aborted ? outer.reason : fail(late));
        signal.addEventListener("abort", stop, { once: true });
      });
      try {
        return await Promise.race([work(signal), stopped]);
      } finally {
        signal.removeEventListener("abort", stop!);
      }
    };
    const connection = await step(this.connectMs, `The site's action page did not answer within ${Math.round(this.connectMs / 1000)} s.`, (signal) => this.connect(bridgeUrl, signal));
    try {
      return await step(this.callMs, `The site did not answer within ${Math.round(this.callMs / 1000)} s.`, () => new Promise<JsonValue>((resolve, reject) => {
        connection.port.onmessage = ({ data }: MessageEvent<unknown>) => {
          if (!isPlainObject(data) || data["id"] !== 1) return;
          if (data["ok"] !== true) return reject(fail(typeof data["error"] === "string" ? data["error"].slice(0, 500) : "The site reported an error."));
          let text: string | undefined;
          try {
            text = JSON.stringify(data["value"] ?? null);
          } catch {
            /* a value that is no JSON, such as a cyclic one */
          }
          if (text === undefined) return reject(fail("The site's answer is not JSON."));
          if (text.length > MAX_RESULT) return reject(fail(`The site's answer is longer than ${MAX_RESULT} characters.`));
          resolve(JSON.parse(text) as JsonValue);
        };
        connection.port.postMessage({ ...message, id: 1 });
      }));
    } finally {
      connection.close();
    }
  }
}

/**
 * Opens a bridge page in a hidden frame of `document` and connects to it. The frame keeps its own
 * origin, so it cannot read this page, and this page cannot read it. It gets none of the cookies or
 * storage its site keeps for the visitor where the browser supports credentialless frames, and
 * cannot open windows or navigate the page. What the framed page itself contacts is up to its site.
 */
export const openFrameBridge: BridgeOpener = async (url, signal) => {
  const origin = new URL(url).origin;
  // A frame of this page's own origin with scripts allowed could take its sandbox off.
  if (origin === location.origin) throw new RuntimeError("origin_denied", "A site does not frame its own action page.", origin);
  signal.throwIfAborted();
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.title = `Shared tools of ${origin}`;
  frame.referrerPolicy = "no-referrer";
  frame.setAttribute("credentialless", "");
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.src = url;
  const listen = new AbortController();
  try {
    const port = await new Promise<MessagePort>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { signal: listen.signal });
      window.addEventListener(
        "message",
        (event) => {
          if (event.source !== frame.contentWindow || event.origin !== origin) return;
          if (!isPlainObject(event.data) || event.data["protocol"] !== BRIDGE_PROTOCOL || event.data["type"] !== "ready") return;
          const channel = new MessageChannel();
          frame.contentWindow!.postMessage({ protocol: BRIDGE_PROTOCOL, type: "connect" }, origin, [channel.port2]);
          resolve(channel.port1);
        },
        { signal: listen.signal },
      );
      document.body.append(frame);
    });
    return { port, close: () => (port.close(), frame.remove()) };
  } catch (err) {
    frame.remove();
    throw err;
  } finally {
    // One "ready" is enough: the bridge repeats it until it is connected, and takes one connection.
    listen.abort();
  }
};
