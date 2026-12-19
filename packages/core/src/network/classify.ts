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
 * Order matters. Up to the agents it mirrors Neuro SAN: MCP descriptors and MCP URLs, then
 * external networks, then internal agents (a toolbox agent naming `website_<name>` is a site
 * action). Then, as the Stage 1 checker orders them, symbolic peer links from links.json,
 * unbound link slots, and last a bare `website_<name>`, which Neuro SAN would call missing.
 * The bare form is a site action whether or not this page registers it: the spec does not say
 * how a network names one, and the checker accepts the prefixed name. Whether the action exists
 * is the validator's question (`siteActions`) and the engine's (it offers only the page's own
 * registered actions, to a network from the page's origin).
 */
export function classifyToolRef(
  ref: ToolReference,
  agents: ReadonlyMap<string, AgentSpec>,
  links: Readonly<Record<string, string>>,
  slots: ReadonlySet<string> = new Set(),
): ToolRefKind {
  if (typeof ref !== "string") return { kind: "mcp", server: ref };
  if (isMcpUrl(ref)) return { kind: "mcp", server: { url: ref } };
  if (isExternalRef(ref)) return { kind: "peer", ref };
  const spec = agents.get(ref);
  if (spec) {
    // A published network can hold a toolbox value that is not a string; it names no site action.
    if (isToolboxAgent(spec) && typeof spec.toolbox === "string" && spec.toolbox.startsWith(SITE_ACTION_PREFIX)) {
      return { kind: "site_action", action: spec.toolbox.slice(SITE_ACTION_PREFIX.length) };
    }
    if (isCodedTool(spec)) return { kind: "coded", name: ref };
    return { kind: "agent", name: ref };
  }
  const url = links[ref];
  if (url) return { kind: "link", name: ref, url };
  if (slots.has(ref)) return { kind: "slot", name: ref };
  if (ref.startsWith(SITE_ACTION_PREFIX) && ref.length > SITE_ACTION_PREFIX.length) {
    return { kind: "site_action", action: ref.slice(SITE_ACTION_PREFIX.length) };
  }
  return { kind: "missing", ref };
}
