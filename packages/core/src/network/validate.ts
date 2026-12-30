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
import { classifyToolRef, isCodedTool, isLlmAgent, isToolboxAgent, SITE_ACTION_PREFIX } from "./classify.ts";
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
  /**
   * The page's registered site actions (bare names), when this is the page's own network: a
   * bare `website_<name>`, and a toolbox entry's `website_<name>` value, must then name one of
   * them. Omit it for another site's network, whose actions this page cannot know; any
   * `website_<name>` is then accepted, and the engine offers a site action only to a network
   * from the action's own origin.
   */
  siteActions?: ReadonlySet<string>;
  /** Symbolic peer links available to this network. */
  links?: Readonly<Record<string, string>>;
  /** True when the site declares a coded-tool bundle this runtime can run; `class` tools are errors otherwise. */
  codedTools?: boolean;
}

/** A coded tool's `class`: `Class` or `module.Class`, as JavaScript identifiers. */
const CLASS_NAME_RE = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/;
/** W3C SRI "valid SRI hash algorithm token set", weakest first. */
export const SRI_ALGORITHMS = ["sha256", "sha384", "sha512"] as const;
export type SriAlgorithm = (typeof SRI_ALGORITHMS)[number];

/**
 * W3C SRI "parse metadata": the hash expressions of a space-separated integrity value whose
 * algorithm this runtime supports. Options after `?` and unknown algorithms are ignored.
 */
export function parseSriMetadata(metadata: string): { alg: SriAlgorithm; val: string }[] {
  const result: { alg: SriAlgorithm; val: string }[] = [];
  for (const item of metadata.split(/[\t\n\f\r ]+/)) {
    const [name = "", val = ""] = (item.split("?")[0] ?? "").split("-");
    // An algorithm token is valid if its ASCII lowercase is in the set.
    const alg = name.replace(/[A-Z]/g, (c) => c.toLowerCase());
    if ((SRI_ALGORITHMS as readonly string[]).includes(alg)) result.push({ alg: alg as SriAlgorithm, val });
  }
  return result;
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
 * A coded tool or toolbox entry runs its code directly, so tools it lists are never called. Neuro SAN and the
 * reference runtime load such a network, and published ones carry `"tools": []`, so this rejects nothing.
 */
function warnListedTools(spec: AgentSpec, kind: string, path: string, issues: Issues): void {
  const listed: unknown = "tools" in spec ? spec.tools : undefined;
  if (Array.isArray(listed) && listed.length > 0) issues.warn("toolbox_with_tools", `${path}/tools`, `${kind} "${spec.name}" lists tools, which are never called.`);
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

  const links = opts.links ?? {};
  const slots = new Set(Object.keys(config.link_slots ?? {}));

  for (const [i, spec] of config.tools.entries()) {
    const path = `/tools/${i}`;
    if (isCodedTool(spec)) {
      // Spec §3.1: an executable definition this runtime cannot run rejects the network
      // before any model call.
      if (!opts.codedTools) {
        issues.error("unsupported_executable", path, `Agent "${spec.name}" is a coded tool (class), but the site declares no usable coded-tool bundle or this runtime cannot run coded tools.`);
      }
      if (typeof spec.class !== "string" || !CLASS_NAME_RE.test(spec.class)) issues.error("malformed", `${path}/class`, `Coded tool "${spec.name}" needs a class name such as "module.Class".`);
      if (!descriptionOf(spec)) issues.error("missing_description", `${path}/function/description`, `Coded tool "${spec.name}" needs a function description.`);
      warnListedTools(spec, "Coded tool", path, issues);
      validateParameters(spec.function?.parameters, `${path}/function/parameters`, issues);
      continue;
    }
    if (isToolboxAgent(spec)) {
      warnListedTools(spec, "Toolbox agent", path, issues);
      const action = typeof spec.toolbox === "string" && spec.toolbox.startsWith(SITE_ACTION_PREFIX) ? spec.toolbox.slice(SITE_ACTION_PREFIX.length) : null;
      if (action !== null && opts.siteActions && !opts.siteActions.has(action)) {
        issues.error("missing_reference", `${path}/toolbox`, `Toolbox entry "${spec.name}" names "${spec.toolbox}", but this page registers no site action "${action}".`);
      }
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
      const c = classifyToolRef(ref, agents, links, slots);
      if (c.kind === "missing") {
        issues.error("missing_reference", refPath, `Agent "${spec.name}" references "${c.ref}", which is not an agent, a site action or a link.`);
      } else if (c.kind === "site_action" && typeof ref === "string" && !agents.has(ref) && opts.siteActions && !opts.siteActions.has(c.action)) {
        issues.error("missing_reference", refPath, `Agent "${spec.name}" references "${ref}", but this page registers no site action "${c.action}".`);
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
  // The spec names no fields for router metadata, peer policy or coded tools, and sites write
  // them in many shapes. A shape this runtime cannot use never rejects the site: it is read
  // in the strictest way (no router, closed policy keeping every denied origin, no coded
  // tools) and reported as a warning.
  const value: Record<string, unknown> = { ...raw };
  const router = raw["llm_router"];
  if (router !== undefined && !(isPlainObject(router) && typeof router["base_url"] === "string")) {
    issues.warn("manifest_invalid", "/llm_router", "llm_router has no base_url, so it is ignored.");
    delete value["llm_router"];
  }
  const peers = raw["allowed_peers"];
  if (peers !== undefined && !(Array.isArray(peers) && peers.every((o) => typeof o === "string"))) {
    issues.warn("manifest_invalid", "/allowed_peers", "allowed_peers is not a list of origins, so it is read as empty.");
    value["allowed_peers"] = [];
  }
  const policy = raw["peer_policy"];
  const deny = isPlainObject(policy) ? policy["deny_origins"] : undefined;
  const usablePolicy =
    isPlainObject(policy) &&
    (policy["mode"] === "closed" || policy["mode"] === "open") &&
    (deny === undefined || (Array.isArray(deny) && deny.every((o) => typeof o === "string")));
  if (!usablePolicy) {
    if (policy !== undefined) {
      issues.warn("manifest_invalid", "/peer_policy", 'peer_policy is not mode "closed" or "open" with a list of deny_origins, so it is read as closed: partners only from allowed_peers, minus any denied origin it names.');
    }
    const denied = Array.isArray(deny) ? deny.filter((o): o is string => typeof o === "string") : typeof deny === "string" ? [deny] : [];
    value["peer_policy"] = { mode: "closed", ...(denied.length ? { deny_origins: denied } : {}) };
  }
  const coded = raw["coded_tools"];
  if (coded !== undefined && coded !== null) {
    const integrity = isPlainObject(coded) ? coded["integrity"] : undefined;
    const noDigest = integrity === undefined || integrity === null || (typeof integrity === "string" && integrity.trim() === "");
    let problem = "";
    if (!isPlainObject(coded) || typeof coded["bundle"] !== "string" || coded["bundle"].trim() === "") {
      problem = "coded_tools.bundle names no bundle file";
    } else if (!noDigest && (typeof integrity !== "string" || parseSriMetadata(integrity).length === 0)) {
      // Fail closed: a digest was declared but none can be checked (W3C SRI would run it unchecked).
      problem = "coded_tools.integrity has no sha256, sha384 or sha512 digest to check the bundle with";
    }
    if (problem) {
      issues.warn("manifest_invalid", "/coded_tools", `${problem}, so this runtime runs none of the site's coded tools.`);
      delete value["coded_tools"];
    } else if (noDigest) {
      if (typeof integrity === "string") {
        issues.warn("manifest_invalid", "/coded_tools/integrity", "coded_tools.integrity is empty, so the bundle runs without a digest check.");
      }
      value["coded_tools"] = { ...coded, integrity: undefined };
    }
  } else if (coded === null) {
    delete value["coded_tools"];
  }
  return issues.ok ? { ok: true, value: value as unknown as AgentManifest, issues: issues.list } : { ok: false, issues: issues.list };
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
