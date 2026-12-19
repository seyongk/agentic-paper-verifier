import { memo, useEffect, useMemo, useRef } from "react";
import { Background, BackgroundVariant, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import { BarChart3, BookOpenText, Check, Code2, FileCheck2, Globe2, Network, Plug, Workflow, X } from "lucide-react";
import { isCodedTool, isLlmAgent, type LoadedNetwork } from "@apv/core";
import { AGENT_INFO, TOOL_GROUPS, deriveTrace, groupOfTool, humanize, netKeyOfUrl, type NodeState, type Status, type Tone } from "../lib/trace.ts";
import type { Session } from "../session.ts";
import { Panel, TONE, cx } from "./ui.tsx";

type Kind = "agent" | "tool" | "network" | "mcp" | "slot";
type Data = { label: string; sub: string; tone: Tone; kind: Kind; icon: keyof typeof ICONS; state: NodeState; host?: string };
type GraphNode = Node<Data, "apv">;

const ICONS = { agent: Workflow, paper: BookOpenText, stats: BarChart3, code: Code2, openalex: Globe2, report: FileCheck2, network: Network, mcp: Plug };
const IDLE: NodeState = { status: "idle", calls: 0, active: 0, preview: "" };

const STATIC_POS: Record<string, { x: number; y: number }> = {
  "agent:verification_lead": { x: 375, y: 0 },
  "agent:claim_extractor": { x: 0, y: 150 },
  "agent:evidence_verifier": { x: 250, y: 150 },
  "agent:synthesis_agent": { x: 500, y: 150 },
  "tool:paper": { x: 0, y: 330 },
  "tool:stats": { x: 200, y: 330 },
  "tool:code": { x: 400, y: 330 },
  "tool:openalex": { x: 600, y: 330 },
  "tool:report": { x: 800, y: 330 },
};
const PARTNER_POS = { x: 750, y: 150 };
// Sites that join during a run. One called during the run (a peer, an MCP server) goes one row
// below the node that first called it, after the nodes already there, so that edge runs down
// between two rows instead of across the lead. One with no recorded caller (a site calling this
// one) goes in a row above the lead.
const CALLER_ROW = -150;
const CALLER_X = [375, 125, 625];
const ROWS = [...new Set([CALLER_ROW, PARTNER_POS.y, ...Object.values(STATIC_POS).map((p) => p.y)])].sort((a, b) => a - b);
const ROW_GAP = 20;
/** Rendered node widths: keep in step with the w-[…] classes in ApvNode. */
const widthOf = (kind: Kind) => (kind === "tool" ? 180 : 230);

const STROKE: Record<Status, string> = { idle: "var(--line)", active: "var(--accent)", done: "color-mix(in srgb, var(--accent) 55%, var(--line))", failed: "var(--warn)" };

const ApvNode = memo(function ApvNode({ data }: NodeProps<GraphNode>) {
  const Icon = ICONS[data.icon];
  const { status, calls, preview } = data.state;
  const external = data.kind === "network" || data.kind === "mcp" || data.kind === "slot";
  const tone = TONE[data.tone];
  return (
    <div
      className={cx(
        "rounded-xl border bg-surface px-3 py-2 shadow-card transition-colors",
        data.kind === "tool" ? "w-[180px]" : "w-[230px]",
        external ? "border-dashed" : "",
        status === "active" ? cx(tone.border, "apv-pulse") : status === "failed" ? "border-warn" : status === "done" ? tone.border : "border-line",
        data.kind === "slot" && "opacity-70",
      )}
    >
      <Handle type="target" position={Position.Top} className="!size-1.5 !min-h-0 !min-w-0 !border-0 !bg-transparent" />
      <div className="flex items-center gap-2">
        <span className={cx("grid size-6 shrink-0 place-items-center rounded-md", tone.soft, tone.text)}>
          <Icon className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 text-[12.5px] leading-tight font-semibold">{data.label}</span>
        {calls > 1 && <span className="font-mono text-[10.5px] text-faint">×{calls}</span>}
        {status === "active" && <span className={cx("size-2 rounded-full", tone.dot)} aria-label="working" />}
        {status === "done" && <Check className={cx("size-3.5", tone.text)} aria-label="done" />}
        {status === "failed" && <X className="size-3.5 text-warn" aria-label="stopped" />}
      </div>
      <div className={cx("mt-0.5 truncate text-[11px]", external ? "text-peer" : "text-muted")}>{data.sub}</div>
      {status === "active" && preview && <div className="mt-1 truncate font-mono text-[10.5px] text-faint italic">{preview.replace(/\s+/g, " ")}</div>}
      <Handle type="source" position={Position.Bottom} className="!size-1.5 !min-h-0 !min-w-0 !border-0 !bg-transparent" />
    </div>
  );
});

const nodeTypes = { apv: ApvNode };

function buildGraph(network: LoadedNetwork, links: Record<string, string>, session: Session): { nodes: GraphNode[]; edges: Edge[] } {
  const trace = deriveTrace(session.events, network);
  const nodes: GraphNode[] = [];
  const edges: Edge[] = [];
  const seen = new Set<string>();
  const stateOf = (key: string) => trace.nodes.get(key) ?? IDLE;
  const addNode = (id: string, pos: { x: number; y: number }, data: Omit<Data, "state">) => {
    if (seen.has(id)) return;
    seen.add(id);
    nodes.push({ id, type: "apv", position: pos, data: { ...data, state: stateOf(id) }, draggable: false });
  };
  const staticEdges = new Set<string>();

  for (const spec of network.definition.tools) {
    if (!isLlmAgent(spec)) continue;
    const info = AGENT_INFO[spec.name];
    addNode(`agent:${spec.name}`, STATIC_POS[`agent:${spec.name}`] ?? { x: 0, y: 480 }, { label: humanize(spec.name), sub: info?.role ?? "Agent", tone: info?.tone ?? "accent", kind: "agent", icon: "agent" });
    for (const ref of spec.tools ?? []) {
      if (typeof ref !== "string") continue;
      const from = `agent:${spec.name}`;
      let to: string | null = null;
      if (network.agents.has(ref) && isLlmAgent(network.agents.get(ref)!)) to = `agent:${ref}`;
      else if (ref.startsWith("website_") || (network.agents.has(ref) && isCodedTool(network.agents.get(ref)!))) {
        const g = groupOfTool(ref);
        if (g) {
          to = `tool:${g}`;
          const tg = TOOL_GROUPS[g]!;
          addNode(to, STATIC_POS[to] ?? { x: 0, y: 480 }, { label: tg.label, sub: tg.detail, tone: g === "openalex" ? "peer" : "muted", kind: "tool", icon: g as keyof typeof ICONS });
        }
      } else if (network.definition.link_slots?.[ref] || links[ref]) {
        const url = links[ref];
        const key = url ? netKeyOfUrl(url) : null;
        to = key ?? `slot:${ref}`;
        const host = url ? new URL(url).host : "";
        addNode(to, PARTNER_POS, key ? { label: humanize(ref), sub: `Partner site · ${host}`, tone: "peer", kind: "network", icon: "network", host } : { label: humanize(ref), sub: "Partner not connected", tone: "muted", kind: "slot", icon: "network" });
      }
      if (to) staticEdges.add(`${from}->${to}`);
    }
  }

  // The first node seen calling each target.
  const calledBy = new Map<string, string>();
  for (const key of trace.edges.keys()) {
    const [source, target] = key.split("->") as [string, string];
    if (!calledBy.has(target)) calledBy.set(target, source);
  }
  let callers = 0;
  for (const [key, d] of trace.dynamicNodes) {
    if (seen.has(key)) continue;
    const from = calledBy.get(key);
    const src = from === undefined ? undefined : nodes.find((n) => n.id === from)?.position;
    let pos: { x: number; y: number };
    if (!src) {
      pos = { x: CALLER_X[callers] ?? 875 + (callers - CALLER_X.length) * 250, y: CALLER_ROW };
      callers++;
    } else {
      const y = ROWS.find((r) => r > src.y) ?? src.y + 150;
      const row = nodes.filter((n) => n.position.y === y);
      pos = { x: row.length ? Math.max(...row.map((n) => n.position.x + widthOf(n.data.kind))) + ROW_GAP : src.x, y };
    }
    addNode(key, pos, { label: d.label, sub: `${d.kind === "mcp" ? "MCP server" : "Other site"} · ${new URL(d.origin).host}`, tone: "peer", kind: d.kind, icon: d.kind === "mcp" ? "mcp" : "network" });
  }

  const allEdges = new Set([...staticEdges, ...trace.edges.keys()]);
  for (const key of allEdges) {
    const [source, target] = key.split("->") as [string, string];
    if (!seen.has(source) || !seen.has(target)) continue;
    const st = trace.edges.get(key);
    const status = st?.status ?? "idle";
    edges.push({
      id: key,
      source,
      target,
      type: "smoothstep",
      animated: status === "active",
      ...(st && st.count > 1 ? { label: `×${st.count}` } : {}),
      labelStyle: { fill: "var(--muted)", fontSize: 10, fontFamily: "var(--font-mono)" },
      labelBgStyle: { fill: "var(--surface)" },
      style: { stroke: STROKE[status], strokeWidth: status === "idle" ? 1.25 : 2, ...(status === "failed" ? { strokeDasharray: "4 3" } : {}) },
      markerEnd: { type: MarkerType.ArrowClosed, color: STROKE[status], width: 14, height: 14 },
    });
  }
  return { nodes, edges };
}

function Graph({ session, theme }: { session: Session; theme: "light" | "dark" }) {
  const { network, userLinks, eventsVersion } = session;
  const links = useMemo(() => ({ ...(network?.links ?? {}), ...userLinks }), [network, userLinks]);
  const graph = useMemo(() => (network ? buildGraph(network, links, session) : { nodes: [], edges: [] }), [network, links, eventsVersion]);
  const flow = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  const nodeCount = graph.nodes.length;

  useEffect(() => {
    void flow.fitView({ padding: 0.12, duration: 300 });
  }, [nodeCount, flow]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => void flow.fitView({ padding: 0.12 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [flow]);

  return (
    <div ref={box} className="h-full w-full">
      <ReactFlow
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={nodeTypes}
        forceColorMode={theme}
        fitView
        fitViewOptions={{ padding: 0.12 }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnScroll={false}
        preventScrolling={false}
        minZoom={0.3}
        maxZoom={1.5}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--line)" />
      </ReactFlow>
    </div>
  );
}

export function AgentGraph({ session, theme, className }: { session: Session; theme: "light" | "dark"; className?: string }) {
  return (
    <Panel
      title="Agent network"
      icon={<Workflow className="size-4" />}
      className={className}
      actions={
        <div className="hidden items-center gap-3 text-[11px] text-muted sm:flex">
          <Legend className="border-line" label="On this site" />
          <Legend className="border-dashed border-peer" label="Other site, runs in your browser" />
        </div>
      }
    >
      {session.loadError ? (
        <p className="p-4 text-[13px] text-bad">{session.loadError}</p>
      ) : (
        <ReactFlowProvider>
          <Graph session={session} theme={theme} />
        </ReactFlowProvider>
      )}
    </Panel>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cx("h-2.5 w-4 rounded-sm border-[1.5px] bg-surface", className)} />
      {label}
    </span>
  );
}
