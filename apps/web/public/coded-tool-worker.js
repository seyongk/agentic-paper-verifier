// Coded-tool worker for this site's runtime (@apv/core WorkerExecutor, one worker per bundle).
// It runs untrusted coded-tool code (spec §5) away from the page: no DOM, no visitor key.
//
// The isolation boundary is the Content-Security-Policy this file is served with
// (public/_headers in production, vite.config.ts in dev and preview):
//   default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'
// It blocks network access, module loads from anywhere but blob: URLs, nested workers and
// string evaluation (eval, Function). The worker checks that the policy is in force and
// refuses to run tool code without it. CSP does not cover storage, same-origin channels or
// the old file-system API, and a bundle that could make blob: URLs could import strings as
// code, so those interfaces are removed below, from the global object and its prototypes,
// before any tool code loads; `navigator` goes whole (storage, buckets, locks, devices). The
// message handler is not reachable from `self` and ignores events not sent by the host.

const createObjectURL = URL.createObjectURL.bind(URL);
const revokeObjectURL = URL.revokeObjectURL.bind(URL);
const post = self.postMessage.bind(self);

const NETWORK = ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "EventSource", "WebTransport"];
const REMOVED = [...NETWORK, "indexedDB", "caches", "BroadcastChannel", "navigator", "Notification", "importScripts", "Worker", "SharedWorker"];
function strip(start, names) {
  for (let o = start; o; o = Object.getPrototypeOf(o)) {
    for (const name of [...names, ...Object.getOwnPropertyNames(o).filter((n) => /^webkit(?:Request|Resolve)/.test(n))]) {
      if (Object.hasOwn(o, name)) {
        try {
          delete o[name];
        } catch {
          /* non-configurable in this engine; the CSP still applies */
        }
      }
    }
  }
}
strip(self, REMOVED);
strip(URL, ["createObjectURL"]);
for (const name of NETWORK) {
  try {
    Object.defineProperty(self, name, {
      value: () => {
        throw new Error(`${name} is not available to coded tools.`);
      },
      writable: false,
      configurable: false,
    });
  } catch {
    /* the CSP still applies */
  }
}

let policyInForce = false;
try {
  (function () {}).constructor("return 1")();
} catch {
  policyInForce = true;
}

const modules = new Map();

function resolveClass(mod, className) {
  const leaf = className.split(".").pop();
  return mod[leaf] ?? mod.default?.[leaf] ?? null;
}

self.addEventListener("message", async (event) => {
  if (!event.isTrusted) return;
  const { id, code, cacheKey, className, args } = event.data;
  try {
    if (!policyInForce) {
      throw new Error("The coded-tool worker is served without its Content-Security-Policy, so it will not run tool code.");
    }
    let mod = modules.get(cacheKey);
    if (!mod) {
      const url = createObjectURL(new Blob([code], { type: "text/javascript" }));
      try {
        mod = await import(url);
      } finally {
        revokeObjectURL(url);
      }
      modules.set(cacheKey, mod);
    }
    const Tool = resolveClass(mod, className);
    if (typeof Tool !== "function") throw new Error(`The bundle has no class "${className}".`);
    const tool = new Tool();
    const invoke = typeof tool.asyncInvoke === "function" ? tool.asyncInvoke : tool.invoke;
    if (typeof invoke !== "function") throw new Error(`"${className}" has neither asyncInvoke nor invoke.`);
    const result = await invoke.call(tool, { ...args }, {});
    post({ id, ok: true, result: JSON.parse(JSON.stringify(result ?? null)) });
  } catch (err) {
    post({ id, ok: false, error: String(err && err.message ? err.message : err) });
  }
});
