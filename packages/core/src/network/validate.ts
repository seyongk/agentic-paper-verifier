import type {
  AgentManifest,
  AgentNetworkDefinition,
  AgentSpec,
  JsonSchema,
  LinksFile,
  ValidationCode,
  ValidationIssue,
  ValidationResult,
} from "../types.ts";
import { isLoopback, isPlainObject } from "../util.ts";
import { classifyToolRef, isCodedTool, isLlmAgent, isToolboxAgent } from "./classify.ts";
import { expandNetworkConfig, PLACEHOLDER_RE } from "./config.ts";

/** Neuro SAN agent names: alphanumerics with `-` or `_` as word separators. */
const AGENT_NAME_RE = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;

class Issues {
  readonly list: ValidationIssue[] = [];
  error(code: ValidationCode, path: string, message: string): void {
    this.list.push({ code, severity: "error", path, message });
  }
  warn(code: ValidationCode, path: string, message: string): void {
    this.list.push({ code, severity: "warning", path, message });
  }
  get ok(): boolean {
    return !this.list.some((i) => i.severity === "error");
  }
}

export interface NetworkValidationOptions {
  /** `front_man` from the manifest entry; must name the network's front agent. */
  frontMan?: string;
  /** Registered site actions (bare names) that `website_<name>` references may use. */
  siteActions?: ReadonlySet<string>;
  /** Symbolic peer links available to this network. */
  links?: Readonly<Record<string, string>>;
}

function validateParameters(schema: unknown, path: string, issues: Issues): void {
  if (schema === undefined || schema === null) return;
  if (!isPlainObject(schema)) {
    issues.error("invalid_parameters", path, "parameters must be a JSON Schema object.");
    return;
  }
  const s = schema as JsonSchema;
  if (s.type !== "object" || !isPlainObject(s.properties)) {
    issues.error("invalid_parameters", path, 'parameters must have type "object" and a properties dictionary.');
    return;
  }
  for (const [name, prop] of Object.entries(s.properties)) {
    if (!isPlainObject(prop) || typeof (prop as JsonSchema).type !== "string") {
      issues.error("invalid_parameters", `${path}/properties/${name}`, `Property "${name}" needs a type.`);
    } else if ((prop as JsonSchema).type === "array" && !isPlainObject((prop as JsonSchema).items)) {
      issues.error("invalid_parameters", `${path}/properties/${name}`, `Array property "${name}" needs items.`);
    }
  }
  for (const req of s.required ?? []) {
    if (!(req in s.properties)) issues.error("invalid_parameters", `${path}/required`, `Required "${req}" is not a property.`);
  }
}

function descriptionOf(spec: AgentSpec): string | undefined {
  return spec.function?.description ?? ("description" in spec ? spec.description : undefined);
}

/**
 * Validate a published network definition before any model call (spec §3.1): malformed
 * documents, duplicate or missing agent references, an invalid front agent, and unsupported
 * executable definitions are errors. Returns the definition with commondefs expanded.
 */
export function validateNetworkDefinition(raw: unknown, opts: NetworkValidationOptions = {}): ValidationResult<AgentNetworkDefinition> {
  const issues = new Issues();
  if (!isPlainObject(raw)) {
    issues.error("malformed", "", "The network definition must be a JSON object.");
    return { ok: false, issues: issues.list };
  }
  if (!Array.isArray(raw["tools"]) || raw["tools"].length === 0) {
    issues.error("no_agents", "/tools", "The network must list at least one agent in tools.");
    return { ok: false, issues: issues.list };
  }
  for (const [i, a] of (raw["tools"] as unknown[]).entries()) {
    if (!isPlainObject(a) || typeof a["name"] !== "string") {
      issues.error("malformed", `/tools/${i}`, "Each agent must be an object with a name.");
    }
  }
  if (!issues.ok) return { ok: false, issues: issues.list };

  const config = expandNetworkConfig(raw as unknown as AgentNetworkDefinition);
  const agents = new Map<string, AgentSpec>();
  for (const [i, spec] of config.tools.entries()) {
    const path = `/tools/${i}`;
    if (!AGENT_NAME_RE.test(spec.name)) issues.error("invalid_agent_name", `${path}/name`, `"${spec.name}" is not a valid agent name.`);
    if (agents.has(spec.name)) issues.error("duplicate_agent", `${path}/name`, `Agent "${spec.name}" is defined twice.`);
    agents.set(spec.name, spec);
  }

  const siteActions = opts.siteActions ?? new Set<string>();
  const links = opts.links ?? {};
  const slots = new Set(Object.keys(config.link_slots ?? {}));

  for (const [i, spec] of config.tools.entries()) {
    const path = `/tools/${i}`;
    if (isCodedTool(spec)) {
      issues.error("unsupported_executable", path, `Agent "${spec.name}" is a coded tool (class); this runtime runs only declarative networks.`);
      continue;
    }
    if (isToolboxAgent(spec)) {
      if ("tools" in spec) issues.error("toolbox_with_tools", path, `Toolbox agent "${spec.name}" cannot list tools.`);
      continue;
    }
    if (!isLlmAgent(spec) || typeof spec.instructions !== "string" || spec.instructions.trim() === "") {
      issues.error("missing_instructions", `${path}/instructions`, `Agent "${spec.name}" needs instructions.`);
      continue;
    }
    if (!descriptionOf(spec)) issues.error("missing_description", `${path}/function/description`, `Agent "${spec.name}" needs a function description.`);
    validateParameters(spec.function?.parameters, `${path}/function/parameters`, issues);
    for (const m of spec.instructions.matchAll(PLACEHOLDER_RE)) {
      issues.warn("unresolved_placeholder", `${path}/instructions`, `"{${m[1]}}" has no commondefs replacement.`);
    }
    for (const [j, ref] of (spec.tools ?? []).entries()) {
      const refPath = `${path}/tools/${j}`;
      const c = classifyToolRef(ref, agents, siteActions, links, slots);
      if (c.kind === "missing") {
        issues.error("missing_reference", refPath, `Agent "${spec.name}" references "${c.ref}", which is not an agent, a site action or a link.`);
      } else if (c.kind === "agent" && c.name === spec.name) {
        issues.error("missing_reference", refPath, `Agent "${spec.name}" lists itself as a tool.`);
      } else if (c.kind === "peer" && /^https?:/i.test(c.ref)) {
        try {
          const u = new URL(c.ref);
          if (u.protocol === "http:" && !isLoopback(u)) {
            issues.error("invalid_external_reference", refPath, `"${c.ref}" must use https (http only on loopback).`);
          }
        } catch {
          issues.error("invalid_external_reference", refPath, `"${c.ref}" is not a valid URL.`);
        }
      } else if (c.kind === "mcp") {
        try {
          new URL(c.server.url);
        } catch {
          issues.error("invalid_external_reference", refPath, `MCP server "${c.server.url}" is not a valid URL.`);
        }
      }
    }
  }

  const first = config.tools[0];
  const frontMan = opts.frontMan ?? first?.name;
  const front = frontMan === undefined ? undefined : agents.get(frontMan);
  if (!front) {
    issues.error("invalid_front_man", "/tools", `Front agent "${String(frontMan)}" is not defined.`);
  } else if (!isLlmAgent(front)) {
    issues.error("invalid_front_man", "/tools", `Front agent "${front.name}" must be an LLM agent.`);
  } else if (first && first.name !== front.name) {
    issues.error("invalid_front_man", "/tools/0", `Front agent "${front.name}" must be the first agent; found "${first.name}".`);
  }

  return issues.ok ? { ok: true, value: config, issues: issues.list } : { ok: false, issues: issues.list };
}

/** Validate `agent-manifest.json` (spec §3.3). */
export function validateManifest(raw: unknown): ValidationResult<AgentManifest> {
  const issues = new Issues();
  if (!isPlainObject(raw)) {
    issues.error("manifest_invalid", "", "agent-manifest.json must be a JSON object.");
    return { ok: false, issues: issues.list };
  }
  const nets = raw["networks"];
  if (!Array.isArray(nets) || nets.length === 0) {
    issues.error("manifest_invalid", "/networks", "networks must list at least one network.");
  } else {
    const seen = new Set<string>();
    for (const [i, n] of nets.entries()) {
      const p = `/networks/${i}`;
      if (!isPlainObject(n)) {
        issues.error("manifest_invalid", p, "Each network entry must be an object.");
        continue;
      }
      for (const key of ["name", "front_man", "hocon"] as const) {
        if (typeof n[key] !== "string" || (n[key] as string).trim() === "") issues.error("manifest_invalid", `${p}/${key}`, `${key} is required.`);
      }
      if (typeof n["name"] === "string") {
        if (seen.has(n["name"])) issues.error("manifest_invalid", `${p}/name`, `Network "${n["name"]}" is listed twice.`);
        seen.add(n["name"]);
      }
    }
  }
  const router = raw["llm_router"];
  if (!isPlainObject(router) || typeof router["base_url"] !== "string") {
    issues.error("manifest_invalid", "/llm_router", "llm_router.base_url is required.");
  }
  const policy = raw["peer_policy"];
  if (!isPlainObject(policy) || (policy["mode"] !== "closed" && policy["mode"] !== "open")) {
    issues.error("manifest_invalid", "/peer_policy", 'peer_policy.mode must be "closed" or "open".');
  }
  return issues.ok ? { ok: true, value: raw as unknown as AgentManifest, issues: issues.list } : { ok: false, issues: issues.list };
}

/** Validate `links.json`. */
export function validateLinks(raw: unknown): ValidationResult<LinksFile> {
  const issues = new Issues();
  if (!isPlainObject(raw) || raw["version"] !== 1 || !isPlainObject(raw["networks"])) {
    issues.error("links_invalid", "", 'links.json must be {"version": 1, "networks": {...}}.');
    return { ok: false, issues: issues.list };
  }
  for (const [net, map] of Object.entries(raw["networks"] as Record<string, unknown>)) {
    if (!isPlainObject(map)) {
      issues.error("links_invalid", `/networks/${net}`, "Each network's links must be an object.");
      continue;
    }
    for (const [name, url] of Object.entries(map)) {
      if (typeof url !== "string") issues.error("links_invalid", `/networks/${net}/${name}`, "A link must be a URL string.");
    }
  }
  return issues.ok ? { ok: true, value: raw as unknown as LinksFile, issues: issues.list } : { ok: false, issues: issues.list };
}
