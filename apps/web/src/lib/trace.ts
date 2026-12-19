import type { InvocationRef, JsonValue, LoadedNetwork, RuntimeEvent } from "@apv/core";

// Turns the runtime's event stream into what the UI shows: graph node and edge states, log
// rows, and the front agent's live text. Pure functions of the events, so every view stays
// consistent with the trace.

export type Tone = "accent" | "info" | "violet" | "ok" | "warn" | "bad" | "peer" | "muted";

export const AGENT_INFO: Record<string, { label: string; role: string; tone: Tone }> = {
  verification_lead: { label: "Verification Lead", role: "Front agent · plans and delegates", tone: "accent" },
  claim_extractor: { label: "Claim Extractor", role: "Finds the checkable claims", tone: "info" },
  evidence_verifier: { label: "Evidence & Code Verifier", role: "Recomputes statistics, reads code", tone: "violet" },
  synthesis_agent: { label: "Synthesis", role: "Weighs evidence, writes the report", tone: "ok" },
};

export const TOOL_GROUPS: Record<string, { label: string; detail: string; tools: string[] }> = {
  paper: { label: "Paper text", detail: "outline · read · search", tools: ["get_paper_outline", "read_paper_section", "search_paper"] },
  stats: { label: "Statistics checks", detail: "sandboxed coded tools", tools: ["check_p_value", "grim_check", "check_percentage"] },
  code: { label: "Analysis code", detail: "read code files", tools: ["read_code_file"] },
  openalex: { label: "OpenAlex", detail: "api.openalex.org · third party", tools: ["lookup_scholarly_record"] },
  report: { label: "Report", detail: "publish to this page", tools: ["publish_report"] },
};

export function humanize(name: string): string {
  return AGENT_INFO[name]?.label ?? name.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function groupOfTool(tool: string): string | null {
  const action = tool.replace(/^website_/, "").replace(/_\d+$/, "");
  for (const [group, g] of Object.entries(TOOL_GROUPS)) if (g.tools.includes(action)) return group;
  return null;
}

export function netKey(name: string, origin: string): string {
  return `net:${name}@${origin}`;
}

/** Node key for a network address such as `https://peer.example/methods_critic`; `base` resolves a site-relative one. */
export function netKeyOfUrl(url: string, base?: string): string | null {
  try {
    const u = new URL(url, base);
    const name = decodeURIComponent(u.pathname.replace(/\/+$/, "").split("/").pop() ?? "");
    return name ? netKey(name, u.origin) : null;
  } catch {
    return null;
  }
}

export type Status = "idle" | "active" | "done" | "failed";

export interface NodeState {
  status: Status;
  calls: number;
  active: number;
  preview: string;
}

export interface EdgeState {
  status: Status;
  count: number;
  active: number;
}

export interface TraceView {
  nodes: Map<string, NodeState>;
  edges: Map<string, EdgeState>;
  /** Nodes that appeared only at run time (peers and MCP servers not in the definition). */
  dynamicNodes: Map<string, { label: string; origin: string; kind: "network" | "mcp" }>;
}

export function deriveTrace(events: readonly RuntimeEvent[], main: LoadedNetwork | null): TraceView {
  const nodes = new Map<string, NodeState>();
  const edges = new Map<string, EdgeState>();
  const dynamicNodes = new Map<string, { label: string; origin: string; kind: "network" | "mcp" }>();
  const calls = new Map<string, { edge: string; target: string | null }>();

  const node = (key: string) => {
    let n = nodes.get(key);
    if (!n) nodes.set(key, (n = { status: "idle", calls: 0, active: 0, preview: "" }));
    return n;
  };
  const edge = (key: string) => {
    let e = edges.get(key);
    if (!e) edges.set(key, (e = { status: "idle", count: 0, active: 0 }));
    return e;
  };
  const isMain = (ref: InvocationRef) => !!main && ref.network === main.name && ref.networkOrigin === main.origin;
  const keyOfRef = (ref: InvocationRef) => (isMain(ref) ? `agent:${ref.agent}` : netKey(ref.network, ref.networkOrigin));

  for (const e of events) {
    switch (e.type) {
      case "agent.started": {
        const key = keyOfRef(e.ref);
        if (!isMain(e.ref) && !dynamicNodes.has(key)) dynamicNodes.set(key, { label: humanize(e.ref.network), origin: e.ref.networkOrigin, kind: "network" });
        const n = node(key);
        n.active++;
        n.calls++;
        n.status = "active";
        break;
      }
      case "agent.completed":
      case "agent.failed": {
        const n = node(keyOfRef(e.ref));
        n.active = Math.max(0, n.active - 1);
        n.status = e.type === "agent.failed" ? "failed" : n.active > 0 ? "active" : "done";
        break;
      }
      case "model.started":
        node(keyOfRef(e.ref)).preview = "";
        break;
      case "model.delta": {
        const n = node(keyOfRef(e.ref));
        n.preview = (n.preview + e.delta).slice(-160);
        break;
      }
      case "tool.called": {
        const from = keyOfRef(e.ref);
        let to: string | null = null;
        let toolNode = false;
        if (e.kind === "agent") {
          const agent = e.target.split("/").pop() ?? "";
          to = isMain(e.ref) ? `agent:${agent}` : null;
        } else if (e.kind === "site_action" || e.kind === "coded_tool") {
          const g = groupOfTool(e.tool);
          to = g ? `tool:${g}` : `tool:${e.tool}`;
          toolNode = true;
        } else if (e.kind === "peer_network") {
          // The target is the reference as written; a site-relative one belongs to the caller's site.
          to = netKeyOfUrl(e.target, e.ref.networkOrigin);
          // A call into this site's own network lands on its front agent's node.
          if (main && to === netKey(main.name, main.origin)) to = `agent:${main.frontMan}`;
          else if (to && !dynamicNodes.has(to)) {
            const [, name = e.tool, origin = ""] = /^net:(.*)@(.*)$/.exec(to) ?? [];
            dynamicNodes.set(to, { label: humanize(name), origin, kind: "network" });
          }
        } else if (e.kind === "mcp") {
          const origin = e.target.split(" · ")[0] ?? e.target;
          to = `mcp:${origin}`;
          toolNode = true;
          if (!dynamicNodes.has(to)) dynamicNodes.set(to, { label: "MCP server", origin, kind: "mcp" });
        }
        if (!to || to === from) break;
        const key = `${from}->${to}`;
        const ed = edge(key);
        ed.count++;
        ed.active++;
        ed.status = "active";
        if (toolNode) {
          const n = node(to);
          n.calls++;
          n.active++;
          n.status = "active";
        }
        calls.set(e.callId, { edge: key, target: toolNode ? to : null });
        break;
      }
      case "tool.completed":
      case "tool.failed": {
        const c = calls.get(e.callId);
        if (!c) break;
        const ed = edge(c.edge);
        ed.active = Math.max(0, ed.active - 1);
        const failed = e.type === "tool.failed";
        ed.status = failed ? "failed" : ed.active > 0 ? "active" : "done";
        if (c.target) {
          const n = node(c.target);
          n.active = Math.max(0, n.active - 1);
          n.status = failed ? "failed" : n.active > 0 ? "active" : "done";
        }
        break;
      }
      case "run.completed":
      case "run.failed":
        // Anything still marked active was cut off by the run's end.
        for (const n of nodes.values()) if (n.status === "active") n.status = e.type === "run.failed" ? "failed" : "done";
        for (const ed of edges.values()) if (ed.status === "active") ed.status = e.type === "run.failed" ? "failed" : "done";
        break;
      default:
        break;
    }
  }
  return { nodes, edges, dynamicNodes };
}

/** The front agent's text in its current step: the answer as it streams. */
export function liveAnswer(events: readonly RuntimeEvent[]): string {
  let text = "";
  for (const e of events) {
    if (e.type === "model.started" && e.ref.depth === 0 && e.ref.parentInvocationId === null) text = "";
    else if (e.type === "model.delta" && e.ref.depth === 0 && e.ref.parentInvocationId === null) text += e.delta;
  }
  return text;
}

export interface LogRow {
  id: string;
  t: number;
  tone: Tone;
  kind: "run" | "network" | "agent" | "model" | "tool" | "consent" | "limit" | "sly";
  title: string;
  detail?: string;
  data?: JsonValue;
  origin?: string;
}

const short = (v: unknown, max = 140) => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Tool arguments as `key: value` pairs; string values (often JSON an agent wrote) lose their line breaks and escapes. */
const briefArgs = (args: unknown) =>
  args && typeof args === "object" && !Array.isArray(args)
    ? short(Object.entries(args).map(([k, v]) => `${k}: ${typeof v === "string" ? v.replace(/\s+/g, " ") : JSON.stringify(v)}`).join(" · "))
    : short(args);

/** An agent's input: a single inquiry string, or its arguments as JSON text (see `argsToPrompt` in core), cut at 2000 characters. */
const briefInput = (input: string) => {
  if (input.startsWith("{")) {
    try {
      return briefArgs(JSON.parse(input));
    } catch {
      // Cut JSON: show it without its escapes.
      return short(input.replace(/\\[nt]/g, " ").replace(/\\"/g, '"').replace(/\s+/g, " "));
    }
  }
  return short(input.replace(/\s+/g, " "));
};

function who(ref: InvocationRef, main: LoadedNetwork | null): string {
  const name = humanize(ref.agent);
  return main && ref.networkOrigin !== main.origin ? `${name} (${new URL(ref.networkOrigin).host})` : name;
}

export function logRows(events: readonly RuntimeEvent[], main: LoadedNetwork | null): LogRow[] {
  const rows: LogRow[] = [];
  events.forEach((e, i) => {
    const id = `${e.runId}:${i}`;
    switch (e.type) {
      case "run.started":
        rows.push({ id, t: e.t, tone: "accent", kind: "run", title: `Run started on ${e.router.mode === "demo" ? "the scripted demo model" : `${e.router.model} via ${new URL(e.router.baseUrl).host}`}`, detail: short(e.input) });
        break;
      case "network.loaded":
        rows.push({ id, t: e.t, tone: main && e.origin !== main.origin ? "peer" : "muted", kind: "network", title: `Loaded network ${e.network}`, detail: `${e.agents.length} ${e.agents.length === 1 ? "agent" : "agents"} from ${e.origin}`, origin: e.origin });
        break;
      case "network.invalid":
        rows.push({ id, t: e.t, tone: "bad", kind: "network", title: `Rejected network ${e.network}`, detail: e.issues.map((x) => x.message).join(" "), origin: e.origin });
        break;
      case "agent.started":
        rows.push({ id, t: e.t, tone: e.ref.depth > 0 ? "peer" : (AGENT_INFO[e.ref.agent]?.tone ?? "muted"), kind: "agent", title: `${who(e.ref, main)} started`, detail: briefInput(e.input) });
        break;
      case "agent.completed":
        rows.push({ id, t: e.t, tone: "ok", kind: "agent", title: `${who(e.ref, main)} finished`, detail: short(e.output) });
        break;
      case "agent.failed":
        rows.push({ id, t: e.t, tone: "bad", kind: "agent", title: `${who(e.ref, main)} failed`, detail: e.error.message });
        break;
      case "model.retrying":
        rows.push({ id, t: e.t, tone: "warn", kind: "model", title: `${who(e.ref, main)}: retrying in ${Math.max(1, Math.round(e.delayMs / 1000))} s (${e.attempt} of ${e.of})`, detail: e.reason });
        break;
      case "tool.called":
        rows.push({ id, t: e.t, tone: e.kind === "peer_network" ? "peer" : e.kind === "agent" ? "accent" : "info", kind: "tool", title: `${who(e.ref, main)} → ${e.kind === "agent" ? humanize(e.tool) : e.tool}`, detail: briefArgs(e.args), data: e.args });
        break;
      case "tool.completed":
        rows.push({ id, t: e.t, tone: "ok", kind: "tool", title: `${AGENT_INFO[e.tool] ? humanize(e.tool) : e.tool} returned`, detail: short(e.result), data: e.result });
        break;
      case "tool.failed":
        rows.push({ id, t: e.t, tone: e.error.code === "consent_declined" ? "warn" : "bad", kind: "tool", title: `${e.tool} ${e.error.code === "consent_declined" ? "declined" : e.outcome === "unknown" ? "outcome unknown" : "failed"}`, detail: e.error.message });
        break;
      case "consent.requested":
        rows.push({ id, t: e.t, tone: "warn", kind: "consent", title: `Asked you: ${e.request.purpose}`, origin: e.request.origin });
        break;
      case "consent.decided":
        rows.push({ id, t: e.t, tone: e.decision.approved ? "ok" : "warn", kind: "consent", title: `${e.decision.approved ? "Allowed" : "Declined"} ${e.origin}${e.remembered ? " (remembered for this visit)" : e.decision.scope === "session" ? " for this visit" : ""}`, origin: e.origin });
        break;
      case "limit.exceeded":
        rows.push({ id, t: e.t, tone: "bad", kind: "limit", title: `Limit reached: ${e.limit}`, detail: e.detail });
        break;
      case "sly.filtered":
        if (e.dropped.length) rows.push({ id, t: e.t, tone: "muted", kind: "sly", title: `Private context filtered (${e.direction})`, detail: `kept ${e.kept.join(", ") || "nothing"} · withheld ${e.dropped.join(", ")}` });
        break;
      case "run.completed":
        rows.push({ id, t: e.t, tone: "ok", kind: "run", title: "Run completed", detail: short(e.answer) });
        break;
      case "run.failed":
        rows.push({ id, t: e.t, tone: "bad", kind: "run", title: "Run failed", detail: e.error.message });
        break;
      default:
        break;
    }
  });
  return rows;
}
