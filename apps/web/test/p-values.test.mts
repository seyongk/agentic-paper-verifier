// pValue against closed forms, so the reference needs no statistics library: t with 1, 2 and 4
// df, F with 2 numerator df and F(1, ν) = t(ν)², chi-square with 2 and 4 df, r through its t,
// and the normal quantiles of 0.05 and 0.01.
import assert from "node:assert/strict";
import { pValue } from "../../../packages/core/src/verifier/stats.ts";

const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want)) + 1e-12, `${what}: ${got} vs ${want}`);
const t1 = (t: number) => 1 - (2 / Math.PI) * Math.atan(Math.abs(t));
const t2 = (t: number) => 1 - Math.abs(t) / Math.sqrt(t * t + 2);
const t4 = (t: number) => {
  const u = Math.abs(t) / Math.sqrt(4 + t * t);
  return 1 - (3 / 2) * u + (1 / 2) * u ** 3;
};
const cases: [string, () => void][] = [
  ["t with 1, 2 and 4 df", () => {
    for (const t of [0.1, 1, 2.1, 6.3, 40]) {
      near(pValue("t", t, 1), t1(t), `t(1) = ${t}`);
      near(pValue("t", -t, 2), t2(t), `t(2) = ${-t}`);
      near(pValue("t", t, 4), t4(t), `t(4) = ${t}`);
    }
  }],
  ["F with 2 numerator df, and F(1, 2) as t(2) squared", () => {
    for (const [x, v] of [[2.91, 116], [0.5, 10], [12, 3], [1, 1000]] as const) near(pValue("F", x, 2, v), (1 + (2 * x) / v) ** (-v / 2), `F(2, ${v}) = ${x}`);
    for (const x of [0.3, 4.41, 25]) near(pValue("F", x, 1, 2), t2(Math.sqrt(x)), `F(1, 2) = ${x}`);
  }],
  ["chi-square with 2 and 4 df", () => {
    for (const x of [0.2, 3, 8.63, 30]) {
      near(pValue("chi2", x, 2), Math.exp(-x / 2), `chi2(2) = ${x}`);
      near(pValue("chi2", x, 4), Math.exp(-x / 2) * (1 + x / 2), `chi2(4) = ${x}`);
    }
  }],
  ["r through t with 2 df", () => {
    for (const r of [-0.9, -0.31, 0.5, 0.99]) near(pValue("r", r, 2), t2(r * Math.sqrt(2 / (1 - r * r))), `r(2) = ${r}`);
  }],
  ["z at the normal quantiles of 0.05 and 0.01", () => {
    near(pValue("z", 1.959963984540054), 0.05, "z = 1.96");
    near(pValue("z", -2.5758293035489004), 0.01, "z = -2.576");
  }],
];
let failed = 0;
for (const [name, fn] of cases) {
  try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message); }
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
