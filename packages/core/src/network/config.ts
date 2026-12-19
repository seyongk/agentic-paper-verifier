import type { AgentNetworkDefinition, JsonValue } from "../types.ts";
import { deepClone, hasOwn, isPlainObject } from "../util.ts";

/** Network-level keys Neuro SAN pushes down onto each agent that does not set them. */
const DEFAULT_KEYS = ["llm_config", "max_steps", "max_execution_seconds"] as const;

/**
 * Apply `commondefs` the way Neuro SAN's config filters do: a string equal to a
 * `replacement_values` key becomes that value; `{token}` inside a string becomes the
 * `replacement_strings` entry. Then push network-level defaults down onto agents.
 * Returns a new object; the input is not modified.
 */
export function expandNetworkConfig(raw: AgentNetworkDefinition): AgentNetworkDefinition {
  const strs = raw.commondefs?.replacement_strings ?? {};
  const vals = raw.commondefs?.replacement_values ?? {};

  const replace = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(replace);
    if (isPlainObject(v)) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v)) out[k] = replace(val);
      return out;
    }
    if (typeof v === "string") {
      if (hasOwn(vals, v)) return deepClone(vals[v] as JsonValue);
      return v.replace(/\{([A-Za-z0-9_]+)\}/g, (m, key: string) => (hasOwn(strs, key) ? (strs[key] as string) : m));
    }
    return v;
  };

  const { commondefs, ...rest } = raw;
  const config = replace(rest) as AgentNetworkDefinition;
  if (commondefs) config.commondefs = deepClone(commondefs);

  for (const agent of config.tools) {
    const a = agent as unknown as Record<string, unknown>;
    if (typeof a["name"] === "string") a["name"] = (a["name"] as string).trim();
    for (const key of DEFAULT_KEYS) {
      const top = config[key];
      if (top === undefined) continue;
      if (isPlainObject(top) && isPlainObject(a[key])) a[key] = { ...top, ...(a[key] as object) };
      else if (!(key in a)) a[key] = deepClone(top);
    }
  }
  return config;
}

/** Matches a `{token}` left unexpanded after commondefs; reported as a warning. */
export const PLACEHOLDER_RE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
