import { CHECKS } from "../../../apps/web/src/lib/interop.ts";
import type { CodedToolExecutor } from "@apv/core";
import { logRows } from "../../../apps/web/src/lib/trace.ts";
/** In the browser a worker runs the bundle; here Node imports it. */
const sandbox: CodedToolExecutor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    return new mod[job.className.split(".").at(-1)!]().invoke(job.args);
  },
};
let fail = 0;
for (const c of CHECKS) {
  const t0 = performance.now();
  const r = await c.run(sandbox);
  console.log(`${r.passed ? "PASS" : "FAIL"} ${c.id} (${(performance.now() - t0).toFixed(0)} ms): ${r.headline}`);
  if (r.error) console.log(`   error ${r.error.code}: ${r.error.message}`);
  for (const f of r.facts) console.log(`   - ${f}`);
  if (process.env.TRACE) for (const row of logRows(r.events, r.network)) console.log(`     ${row.title} :: ${row.detail ?? ""}`);
  if (!r.passed) fail++;
}
console.log(fail ? `${fail} FAILED` : `ALL PASS (${CHECKS.length})`);
process.exit(fail ? 1 : 0);
