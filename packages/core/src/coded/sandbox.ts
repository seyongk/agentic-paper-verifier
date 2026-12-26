import { RuntimeError } from "../errors.ts";
import { parseSriMetadata, SRI_ALGORITHMS } from "../network/validate.ts";
import type { CodedToolRequest, CodedToolRunner, JsonObject, JsonValue } from "../types.ts";
import { isLoopback } from "../util.ts";

/** Runs one class of an already verified bundle, isolated from the page. */
export interface CodedToolExecutor {
  execute(job: { code: string; cacheKey: string; className: string; args: JsonObject }, signal: AbortSignal): Promise<JsonValue>;
}

export interface CodedToolSandboxOptions {
  fetch?: typeof fetch;
  /** Time one call may take, including the bundle download. Default 15 s. */
  timeoutMs?: number;
}

const MAX_BUNDLE_BYTES = 1_000_000;

/**
 * Host side of the coded-tool sandbox (spec §5). Fetches each bundle once, without
 * credentials or redirects, rejects bundles that import other code, verifies the declared
 * SRI digest before any execution (fail closed), and hands the source to an executor that
 * runs it away from the page, the visitor's key and the network.
 */
export class CodedToolSandbox implements CodedToolRunner {
  private readonly executor: CodedToolExecutor;
  private readonly doFetch: typeof fetch;
  private readonly timeoutMs: number;
  private readonly sources = new Map<string, Promise<string>>();

  constructor(executor: CodedToolExecutor, options: CodedToolSandboxOptions = {}) {
    this.executor = executor;
    this.doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async run(request: CodedToolRequest): Promise<JsonValue> {
    const origin = new URL(request.bundleUrl).origin;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(this.timeoutMs)]);
    const cacheKey = `${request.bundleUrl}#${request.integrity ?? ""}`;
    try {
      const code = await this.source(request.bundleUrl, request.integrity, cacheKey, signal);
      return await this.executor.execute({ code, cacheKey, className: request.className, args: request.args }, signal);
    } catch (err) {
      if (request.signal.aborted) throw request.signal.reason ?? err;
      if (signal.aborted) throw new RuntimeError("tool_error", `The coded tool "${request.className}" did not finish within ${this.timeoutMs / 1000} s.`, origin);
      if (err instanceof RuntimeError) throw err;
      throw new RuntimeError("tool_error", err instanceof Error ? err.message : String(err), origin);
    }
  }

  private source(url: string, integrity: string | null, cacheKey: string, signal: AbortSignal): Promise<string> {
    let pending = this.sources.get(cacheKey);
    if (!pending) {
      pending = this.download(url, integrity, signal);
      this.sources.set(cacheKey, pending);
      pending.catch(() => this.sources.delete(cacheKey));
    }
    return pending;
  }

  private async download(url: string, integrity: string | null, signal: AbortSignal): Promise<string> {
    const u = new URL(url);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopback(u))) {
      throw new RuntimeError("tool_error", `The coded-tool bundle ${url} must use https.`, u.origin);
    }
    let res: Response;
    const get = () => this.doFetch(url, { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal });
    try {
      // A connection that drops once (the browser changing networks) must not cost a run all its checks.
      res = await get().catch((err: unknown) => {
        if (signal.aborted) throw err;
        return get();
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new RuntimeError("tool_error", `Could not read the coded-tool bundle ${url}.`, u.origin);
    }
    if (!res.ok) throw new RuntimeError("tool_error", `The coded-tool bundle ${url} returned HTTP ${res.status}.`, u.origin);
    const code = await res.text();
    if (code.length > MAX_BUNDLE_BYTES) throw new RuntimeError("tool_error", `The coded-tool bundle ${url} is larger than ${MAX_BUNDLE_BYTES} bytes.`, u.origin);
    assertSelfContained(code, url);
    if (integrity !== null) await verifyIntegrity(code, integrity, url);
    return code;
  }
}

/**
 * Early, readable rejection of bundles that load other code. Not the security boundary: the
 * worker's Content-Security-Policy blocks every module load but the host's blob.
 */
export function assertSelfContained(code: string, url: string): void {
  const dynamicImport = /\bimport\s*[(.]/;
  const staticImport = /(^|[\n;])\s*import\b[\s"'{*]/;
  if (dynamicImport.test(code) || staticImport.test(code)) {
    throw new RuntimeError("tool_error", `The coded-tool bundle ${url} imports other code; a bundle must be self-contained.`, new URL(url).origin);
  }
}

/**
 * Check Subresource Integrity metadata against the bundle text (W3C SRI "do bytes match
 * metadataList"): the bundle must match one digest of the strongest algorithm listed. Unlike
 * W3C SRI, metadata with no supported digest rejects the bundle instead of skipping the check.
 */
export async function verifyIntegrity(code: string, integrity: string, url: string): Promise<void> {
  const origin = new URL(url).origin;
  const parsed = parseSriMetadata(integrity);
  if (parsed.length === 0) throw new RuntimeError("tool_error", `Unsupported integrity value for ${url}.`, origin);
  const strongest = SRI_ALGORITHMS[Math.max(...parsed.map((m) => SRI_ALGORITHMS.indexOf(m.alg)))] ?? "sha384";
  const name = { sha256: "SHA-256", sha384: "SHA-384", sha512: "SHA-512" }[strongest];
  const digest = new Uint8Array(await crypto.subtle.digest(name, new TextEncoder().encode(code)));
  const actual = btoa(String.fromCharCode(...digest));
  if (!parsed.some((m) => m.alg === strongest && m.val === actual)) {
    throw new RuntimeError("tool_error", `The coded-tool bundle ${url} does not match its published integrity digest, so it was not run.`, origin);
  }
}

/**
 * Executor for browsers: module Workers loaded from this site (`workerUrl`), served with a
 * Content-Security-Policy that blocks network access and code generation. Each bundle
 * (`cacheKey`, its URL and digest) gets its own worker, so one site's bundle cannot change the
 * globals another bundle runs with or answer its calls. A call that is aborted or times out
 * terminates its bundle's worker, since a runaway tool cannot be stopped another way; the next
 * call starts a fresh one.
 */
export class WorkerExecutor implements CodedToolExecutor {
  private readonly workerUrl: string;
  private readonly slots = new Map<string, WorkerSlot>();
  private seq = 0;

  constructor(workerUrl: string) {
    this.workerUrl = workerUrl;
  }

  execute(job: { code: string; cacheKey: string; className: string; args: JsonObject }, signal: AbortSignal): Promise<JsonValue> {
    signal.throwIfAborted();
    const slot = this.ensure(job.cacheKey);
    const id = ++this.seq;
    return new Promise<JsonValue>((resolve, reject) => {
      const onAbort = () => {
        const mine = slot.pending.get(id);
        slot.pending.delete(id);
        this.reset(job.cacheKey, slot, new Error("The coded-tool sandbox restarted because another call was stopped; try again."));
        mine?.reject(signal.reason);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      slot.pending.set(id, {
        resolve: (v) => {
          signal.removeEventListener("abort", onAbort);
          resolve(v);
        },
        reject: (e) => {
          signal.removeEventListener("abort", onAbort);
          reject(e);
        },
      });
      slot.worker.postMessage({ id, ...job });
    });
  }

  private ensure(key: string): WorkerSlot {
    const existing = this.slots.get(key);
    if (existing) return existing;
    const worker = new Worker(this.workerUrl, { type: "module", name: "coded-tools" });
    const slot: WorkerSlot = { worker, pending: new Map() };
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: JsonValue; error?: string }>) => {
      const p = slot.pending.get(e.data.id);
      if (!p) return;
      slot.pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result ?? null);
      else p.reject(new Error(e.data.error ?? "The coded tool failed."));
    };
    worker.onerror = (e) => {
      e.preventDefault();
      this.reset(key, slot, new Error(`The coded-tool worker failed: ${e.message || "it could not start"}.`));
    };
    this.slots.set(key, slot);
    return slot;
  }

  private reset(key: string, slot: WorkerSlot, reason: unknown): void {
    slot.worker.terminate();
    if (this.slots.get(key) === slot) this.slots.delete(key);
    const pending = [...slot.pending.values()];
    slot.pending.clear();
    for (const p of pending) p.reject(reason);
  }
}

interface WorkerSlot {
  worker: Worker;
  pending: Map<number, { resolve: (v: JsonValue) => void; reject: (e: unknown) => void }>;
}
