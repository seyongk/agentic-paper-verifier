import type { JsonObject, JsonSchema, JsonValue } from "../types.ts";
import { isPlainObject } from "../util.ts";

/** Neuro SAN gives an LLM sub-agent with no parameters one required `inquiry` string. */
export const DEFAULT_INQUIRY_SCHEMA: JsonSchema = {
  type: "object",
  properties: { inquiry: { type: "string", description: "The request to send to this agent." } },
  required: ["inquiry"],
};

const TYPE_ALIASES: Record<string, JsonSchema["type"]> = { int: "integer", float: "number", bool: "boolean" };

/** Rewrite Neuro SAN type aliases to standard JSON Schema so every provider accepts the tool. */
export function normalizeSchema(schema: JsonSchema): JsonSchema {
  const out: JsonSchema = { ...schema };
  const alias = out.type ? TYPE_ALIASES[out.type] : undefined;
  if (alias) out.type = alias;
  if (out.properties) {
    out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, normalizeSchema(v)]));
  }
  if (out.items) out.items = normalizeSchema(out.items);
  if (out.type === "object" && !out.properties) out.properties = {};
  return out;
}

/** Provider-safe tool name: `^[A-Za-z0-9_-]{1,64}$`. */
export function sanitizeToolName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_-]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
  return (cleaned || "tool").slice(0, 64);
}

function typeOk(type: JsonSchema["type"], v: JsonValue): boolean {
  switch (type) {
    case "string":
      return typeof v === "string";
    case "number":
    case "float":
      return typeof v === "number" && Number.isFinite(v);
    case "integer":
    case "int":
      return typeof v === "number" && Number.isInteger(v);
    case "boolean":
    case "bool":
      return typeof v === "boolean";
    case "array":
      return Array.isArray(v);
    case "object":
      return isPlainObject(v);
    case "null":
      return v === null;
    default:
      return true;
  }
}

/**
 * Check tool-call arguments against the honored schema subset: required keys, property
 * types, enums, array item types and minimum item counts, numeric bounds. Returns
 * human-readable problems; empty when valid. Unknown properties are allowed, as in Neuro SAN.
 */
export function validateArgs(schema: JsonSchema, args: JsonObject, path = ""): string[] {
  const problems: string[] = [];
  for (const key of schema.required ?? []) {
    if (!(key in args) || args[key] === null || args[key] === undefined) problems.push(`"${path}${key}" is required.`);
  }
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (!(key in args) || args[key] === undefined) continue;
    const v = args[key] as JsonValue;
    const where = `"${path}${key}"`;
    if (!typeOk(prop.type, v)) {
      problems.push(`${where} must be ${prop.type}.`);
      continue;
    }
    if (prop.enum && !prop.enum.some((e) => JSON.stringify(e) === JSON.stringify(v))) {
      problems.push(`${where} must be one of ${prop.enum.map((e) => JSON.stringify(e)).join(", ")}.`);
    }
    if (typeof v === "number") {
      if (prop.minimum !== undefined && v < prop.minimum) problems.push(`${where} must be ≥ ${prop.minimum}.`);
      if (prop.maximum !== undefined && v > prop.maximum) problems.push(`${where} must be ≤ ${prop.maximum}.`);
    }
    if (typeof v === "string" && prop.maxLength !== undefined && v.length > prop.maxLength) {
      problems.push(`${where} must be at most ${prop.maxLength} characters.`);
    }
    if (Array.isArray(v) && prop.minItems !== undefined && v.length < prop.minItems) {
      problems.push(`${where} must have at least ${prop.minItems} item${prop.minItems === 1 ? "" : "s"}.`);
    }
    if (Array.isArray(v) && prop.items) {
      v.forEach((item, i) => {
        if (!typeOk(prop.items?.type, item)) problems.push(`"${path}${key}[${i}]" must be ${prop.items?.type}.`);
        else if (prop.items?.type === "object" && isPlainObject(item)) problems.push(...validateArgs(prop.items, item as JsonObject, `${path}${key}[${i}].`));
      });
    }
    if (prop.type === "object" && isPlainObject(v) && prop.properties) {
      problems.push(...validateArgs(prop, v as JsonObject, `${path}${key}.`));
    }
  }
  return problems;
}

/** The text an agent reads as its task: a lone string argument as-is, otherwise pretty JSON. */
export function argsToPrompt(args: JsonObject): string {
  const values = Object.values(args);
  if (values.length === 1 && typeof values[0] === "string") return values[0];
  return JSON.stringify(args, null, 2);
}
