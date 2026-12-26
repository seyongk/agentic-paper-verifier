import { classifyToolRef, downstreamRule, fromDownstreamRule, isLlmAgent, upstreamRule, type AgentManifest, type LoadedNetwork, type SlyDataRule } from "@apv/core";

/** What an agent can use, and where that runs. */
export interface Use {
  where: "agent" | "page" | "sandbox" | "site" | "mcp";
  name: string;
  /** The other site's origin, for `site` and `mcp`. */
  origin?: string;
}

export interface SiteOverview {
  /** The address another site lists as a tool. */
  address: string;
  /** What the front agent is given, by its published parameters. */
  takes: { name: string; description: string }[];
  agents: { name: string; does: string; uses: Use[] }[];
  /** How many of the page's own tools there are of each effect; null when the manifest does not say. */
  effects: { read: number; reversible: number; irreversible: number } | null;
  /** The private fields that cross to another network, by the rules the runtime applies: sent to a network an agent calls, taken back from it, and returned to a site that calls this one. */
  privateFields: { sent: Fields; accepted: Fields; returned: Fields };
}

/** Field names; "all" when a rule lets every field pass. */
export type Fields = string[] | "all";

/** The published files in short: how to call the network, what its agents use, and what the site declares. Everything is read from the files. */
export function siteOverview(manifest: AgentManifest, network: LoadedNetwork): SiteOverview {
  const { definition, agents, links } = network;
  const slots = new Set(Object.keys(definition.link_slots ?? {}));
  const front = agents.get(network.frontMan);
  const properties = Object.entries((front?.function?.parameters?.["properties"] ?? {}) as Record<string, { description?: string }>);
  const effects = manifest.actions?.effects;
  const other = (where: "site" | "mcp", url: string): Use => {
    const at = new URL(url, network.siteBase);
    return { where, name: at.host, origin: at.origin };
  };
  return {
    address: new URL(network.name, network.siteBase).href,
    takes: properties.map(([name, p]) => ({ name, description: p?.description ?? "" })),
    agents: definition.tools.filter(isLlmAgent).map((a) => ({
      name: a.name,
      does: a.function?.description ?? a.description ?? "",
      uses: (a.tools ?? []).map((ref): Use => {
        const t = classifyToolRef(ref, agents, links, slots);
        switch (t.kind) {
          case "agent": return { where: "agent", name: t.name };
          case "coded": return { where: "sandbox", name: t.name };
          case "site_action": return { where: "page", name: t.action };
          case "peer": return other("site", t.ref);
          case "link": return other("site", t.url);
          case "mcp": return other("mcp", t.server.url);
          case "slot": return { where: "site", name: `${t.name} (not bound)` };
          case "missing": return { where: "agent", name: t.ref };
        }
      }),
    })),
    effects: effects ? { read: effects.read?.length ?? 0, reversible: effects.reversible?.length ?? 0, irreversible: effects.irreversible?.length ?? 0 } : null,
    privateFields: {
      sent: fieldsOf(definition.tools.map(downstreamRule)),
      accepted: fieldsOf(definition.tools.map(fromDownstreamRule)),
      returned: fieldsOf([upstreamRule(front)]),
    },
  };
}

/** The fields these rules let pass, as `filterSlyData` reads them. */
function fieldsOf(rules: (SlyDataRule | null)[]): Fields {
  const fields = new Set<string>();
  for (const rule of rules) {
    if (rule === true) return "all";
    if (Array.isArray(rule)) rule.forEach((f) => fields.add(f));
    else if (rule) for (const [f, on] of Object.entries(rule)) if (on !== false) fields.add(typeof on === "string" && on !== f ? `${f} as ${on}` : f);
  }
  return [...fields];
}
