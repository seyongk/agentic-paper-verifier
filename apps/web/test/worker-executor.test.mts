// WorkerExecutor keeps one worker per bundle: a reply or an abort in one bundle's worker never
// settles or cancels another bundle's call.
import assert from "node:assert/strict";
import { WorkerExecutor } from "../../../packages/core/src/coded/sandbox.ts";

class FakeWorker {
  static all: FakeWorker[] = [];
  sent: any[] = [];
  terminated = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(_url: string) { FakeWorker.all.push(this); }
  postMessage(m: unknown) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.onmessage?.({ data }); }
}
(globalThis as any).Worker = FakeWorker;
const tick = () => new Promise((r) => setTimeout(r, 0));
const ex = new WorkerExecutor("/coded-tool-worker.js");
const job = (key: string) => ({ code: "export class T{}", cacheKey: key, className: "T", args: {} });

const pa = ex.execute(job("a#sha384-A"), new AbortController().signal);
const ctlB = new AbortController();
const pb = ex.execute(job("b#sha384-B"), ctlB.signal);
const pb2 = ex.execute(job("b#sha384-B"), new AbortController().signal);
assert.equal(FakeWorker.all.length, 2, "one worker per bundle");
const [wa, wb] = FakeWorker.all as [FakeWorker, FakeWorker];
assert.equal(wb.sent.length, 2, "same bundle shares its worker");

// Bundle A's worker forges a reply with bundle B's call id: ignored.
let bSettled = false;
pb.then(() => (bSettled = true), () => (bSettled = true));
wa.reply({ id: wb.sent[0].id, ok: true, result: "forged" });
await tick();
assert.equal(bSettled, false, "forged reply from another bundle's worker is ignored");

// Aborting B's call restarts B's worker only.
ctlB.abort(new Error("stopped"));
await assert.rejects(pb, /stopped/);
await assert.rejects(pb2, /restarted/);
assert.equal(wb.terminated, true);
assert.equal(wa.terminated, false);
wa.reply({ id: wa.sent[0].id, ok: true, result: { consistent: false } });
assert.deepEqual(await pa, { consistent: false });

// The next call for B gets a fresh worker; A keeps its own.
const pb3 = ex.execute(job("b#sha384-B"), new AbortController().signal);
assert.equal(FakeWorker.all.length, 3);
FakeWorker.all[2]!.reply({ id: FakeWorker.all[2]!.sent[0].id, ok: true, result: 1 });
assert.equal(await pb3, 1);
console.log("ALL PASS");
