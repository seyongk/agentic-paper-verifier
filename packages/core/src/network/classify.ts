import type { AgentSpec, CodedToolAgentSpec, LlmAgentSpec, McpToolReference, ToolReference, ToolboxAgentSpec } from "../types.ts";

/** Prefix under which registered site actions are visible to agents. */
export const SITE_ACTION_PREFIX = "website_";

export type ToolRefKind =
  | { kind: "agent"; name: string }
  | { kind: "coded"; name: string }
  | { kind: "site_action"; action: string }
  | { kind: "peer"; ref: string }
  | { kind: "link"; name: string; url: string }
  | { kind: "slot"; name: string }
  | { kind: "mcp"; server: McpToolReference }
  | { kind: "missing"; ref: string };

export function isLlmAgent(spec: AgentSpec): spec is LlmAgentSpec {
  return "instructions" in spec && !("toolbox" in spec) && !("class" in spec);
}
export function isToolboxAgent(spec: AgentSpec): spec is ToolboxAgentSpec {
  return "toolbox" in spec;
}
export function isCodedTool(spec: AgentSpec): spec is CodedToolAgentSpec {
  return "class" in spec;
}

/** A URL string is an MCP server when a host label or path segment is `mcp` (Neuro SAN rule). */
export function isMcpUrl(ref: string): boolean {
  if (!/^https?:\/\//i.test(ref)) return false;
  try {
    const u = new URL(ref);
    return (
      u.hostname.toLowerCase().split(".").includes("mcp") ||
      u.pathname.split("/").filter(Boolean).some((s) => s.toLowerCase() === "mcp")
    );
  } catch {
    return false;
  }
}

/** An external agent network: an absolute http(s) URL or a site-relative `/name`. */
export function isExternalRef(ref: string): boolean {
  return /^https?:\/\//i.test(ref) || ref.startsWith("/");
}

/**
 * Classify one entry of an agent's `tools` list.
 *
 * Order matters and mirrors Neuro SAN: MCP descriptors and MCP URLs, then external
 * networks, then internal agents, then site actions (a toolbox tool named by reference),
 * then symbolic peer links from links.json, then unbound link slots.
 */
export function classifyToolRef(
  ref: ToolReference,
  agents: ReadonlyMap<string, AgentSpec>,
  siteActions: ReadonlySet<string>,
  links: Readonly<Record<string, string>>,
  slots: ReadonlySet<string> = new Set(),
): ToolRefKind {
  if (typeof ref !== "string") return { kind: "mcp", server: ref };
  if (isMcpUrl(ref)) return { kind: "mcp", server: { url: ref } };
  if (isExternalRef(ref)) return { kind: "peer", ref };
  const spec = agents.get(ref);
  if (spec) {
    if (isToolboxAgent(spec) && spec.toolbox.startsWith(SITE_ACTION_PREFIX)) {
      return { kind: "site_action", action: spec.toolbox.slice(SITE_ACTION_PREFIX.length) };
    }
    if (isCodedTool(spec)) return { kind: "coded", name: ref };
    return { kind: "agent", name: ref };
  }
  if (ref.startsWith(SITE_ACTION_PREFIX) && siteActions.has(ref.slice(SITE_ACTION_PREFIX.length))) {
    return { kind: "site_action", action: ref.slice(SITE_ACTION_PREFIX.length) };
  }
  const url = links[ref];
  if (url) return { kind: "link", name: ref, url };
  if (slots.has(ref)) return { kind: "slot", name: ref };
  return { kind: "missing", ref };
}
