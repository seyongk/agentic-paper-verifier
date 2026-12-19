import type { AgentSpec, JsonObject, SlyDataRule } from "../types.ts";
import { hasOwn, isPlainObject } from "../util.ts";

/**
 * Filter private context (sly_data) through one Neuro SAN allow rule.
 *
 * - list: each entry names one field kept as-is (`"*"` is a field called `*`, not a wildcard);
 * - object: `true` keeps the field, `false` drops it, a string renames it;
 * - `true` keeps every field; anything else (including `false` and `null`) keeps none.
 *
 * Deny-by-default across network boundaries (spec §5): a missing rule keeps nothing.
 * Fields whose value is null or undefined never pass.
 */
export function filterSlyData(sly: JsonObject | undefined, rule: SlyDataRule | null | undefined): JsonObject {
  if (!sly) return {};
  if (rule === true) return { ...sly };
  let pairs: Array<[string, boolean | string]>;
  if (Array.isArray(rule)) pairs = rule.filter((k): k is string => typeof k === "string").map((k) => [k, true]);
  else if (isPlainObject(rule)) pairs = Object.entries(rule as Record<string, boolean | string>);
  else return {};
  const out: Array<[string, JsonObject[string]]> = [];
  for (const [source, target] of pairs) {
    if (!hasOwn(sly, source)) continue;
    const value = sly[source];
    if (value === null || value === undefined) continue;
    if (typeof target === "string") out.push([target, value]);
    else if (target === true) out.push([source, value]);
  }
  return Object.fromEntries(out);
}

/** Fields an agent may send to an external network it calls. A plain `allow.sly_data` counts only without a `to_downstream` rule. */
export function downstreamRule(spec: AgentSpec | undefined): SlyDataRule | null {
  const allow = spec && "allow" in spec ? spec.allow : undefined;
  if (!allow) return null;
  if (allow.to_downstream && hasOwn(allow.to_downstream, "sly_data")) return allow.to_downstream.sly_data ?? null;
  return allow.sly_data ?? null;
}

/** Fields a network's front agent lets back to its caller. */
export function upstreamRule(spec: AgentSpec | undefined): SlyDataRule | null {
  return (spec && "allow" in spec ? spec.allow?.to_upstream?.sly_data : undefined) ?? null;
}

/** Fields an agent accepts back from an external network it called. */
export function fromDownstreamRule(spec: AgentSpec | undefined): SlyDataRule | null {
  return (spec && "allow" in spec ? spec.allow?.from_downstream?.sly_data : undefined) ?? null;
}

/** Keys present in `before` but not in `after`, for the trace. */
export function droppedKeys(before: JsonObject | undefined, after: JsonObject): string[] {
  return Object.keys(before ?? {}).filter((k) => !hasOwn(after, k));
}
