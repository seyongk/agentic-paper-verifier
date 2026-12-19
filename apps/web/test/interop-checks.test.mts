import { CHECKS } from "../../../apps/web/src/lib/interop.ts";
import { logRows } from "../../../apps/web/src/lib/trace.ts";
let fail = 0;
for (const c of CHECKS) {
  const t0 = performance.now();
  const r = await c.run();
  console.log(`${r.passed ? "PASS" : "FAIL"} ${c.id} (${(performance.now() - t0).toFixed(0)} ms): ${r.headline}`);
  if (r.error) console.log(`   error ${r.error.code}: ${r.error.message}`);
  for (const f of r.facts) console.log(`   - ${f}`);
  if (process.env.TRACE) for (const row of logRows(r.events, r.network)) console.log(`     ${row.title} :: ${row.detail ?? ""}`);
  if (!r.passed) fail++;
}
console.log(fail ? `${fail} FAILED` : `ALL PASS (${CHECKS.length})`);
process.exit(fail ? 1 : 0);
