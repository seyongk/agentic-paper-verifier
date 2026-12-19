import { memo, useEffect, useMemo, useRef } from "react";
import { Background, BackgroundVariant, BaseEdge, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, getSmoothStepPath, useReactFlow, type BuiltInEdge, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react";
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

// The pane is wider than tall at desktop and laptop sizes, so the graph is laid out as narrow as it
// can be: the zoom that fits its width sets how large the node text is.
// Paper text, which the lead, the extractor and the verifier all read, is leftmost and starts left
// of the extractor, so the lead's edge to it drops past the extractor instead of behind it.
// Rows are far enough apart that a node showing a streamed preview still ends above the lanes its
// edges turn on (see LANE), a lane one step up included.
const STATIC_POS: Record<string, { x: number; y: number }> = {
  "agent:verification_lead": { x: 314, y: 0 },
  "agent:claim_extractor": { x: 84, y: 160 },
  "agent:evidence_verifier": { x: 314, y: 160 },
  "agent:synthesis_agent": { x: 544, y: 160 },
  "tool:paper": { x: 0, y: 320 },
  "tool:stats": { x: 152, y: 320 },
  "tool:code": { x: 304, y: 320 },
  "tool:openalex": { x: 456, y: 320 },
  "tool:report": { x: 610, y: 320 },
};
/** Beside the lead that calls it, which keeps the agents' row three nodes wide. */
const PARTNER_POS = { x: 544, y: 0 };
// Sites that join during a run. One called during the run (a peer, an MCP server) goes one row
// below the node that first called it, after the nodes already there, so that edge runs down
// between two rows instead of across the lead. One with no recorded caller (a site calling this
// one) goes left of the lead, then in a row above it: the first one adds no row, which would
// shrink the graph to fit the pane's height.
const CALLER_ROW = -150;
const CALLER_POS = [{ x: 84, y: 0 }, ...[314, 84, 544].map((x) => ({ x, y: CALLER_ROW }))];
const ROWS = [...new Set([CALLER_ROW, PARTNER_POS.y, ...Object.values(STATIC_POS).map((p) => p.y)])].sort((a, b) => a - b);
const ROW_GAP = 20;
/** Wide enough for each tool's label and detail, and the bound partner's host, on one line in
 *  DejaVu Sans, the widest fallback font. */
const widthOf = (kind: Kind) => (kind === "tool" ? 142 : 208);
/** How far above a row the edges into it turn, and how much higher each further lane in that gap is. */
const LANE = 30;
const LANE_STEP = 10;
/** React Flow 13 reads a bare number as pixels, not as a share of the pane. */
const FIT = { padding: "16px" } as const;
const HANDLE = "!size-1.5 !min-h-0 !min-w-0 !border-0 !bg-transparent";
/** Side handles sit level with the label row, so a side edge stays straight whatever the nodes' heights. */
const SIDE = { top: 20 };

/** Edges that share a line are drawn in this order, so the line shows a running call over a
 *  failed one, and either over a finished one. */
const DRAW_ORDER: Record<Status, number> = { idle: 0, done: 1, failed: 2, active: 3 };
const STROKE: Record<Status, string> = { idle: "var(--line)", active: "var(--accent)", done: "color-mix(in srgb, var(--accent) 55%, var(--line))", failed: "var(--warn)" };

const ApvNode = memo(function ApvNode({ data }: NodeProps<GraphNode>) {
  const Icon = ICONS[data.icon];
  const { status, calls, preview } = data.state;
  const external = data.kind === "network" || data.kind === "mcp" || data.kind === "slot";
  const tool = data.kind === "tool";
  const tone = TONE[data.tone];
  return (
    <div
      style={{ width: widthOf(data.kind) }}
      className={cx(
        "relative rounded-xl border bg-surface py-2 shadow-card transition-colors",
        tool ? "px-2.5" : "px-3",
        data.kind === "mcp" ? "border-dotted" : external ? "border-dashed" : "",
        status === "active" ? cx(tone.border, "apv-pulse") : status === "failed" ? "border-warn" : status === "done" ? tone.border : "border-line",
        data.kind === "slot" && "opacity-70",
      )}
    >
      <Handle type="target" position={Position.Top} className={HANDLE} />
      <Handle id="left" type="target" position={Position.Left} className={HANDLE} style={SIDE} />
      <div className={cx("flex items-center", tool ? "gap-1.5" : "gap-2")}>
        <span className={cx("grid shrink-0 place-items-center rounded-md", tool ? "size-5" : "size-6", tone.soft, tone.text)}>
          <Icon className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 text-[12.5px] leading-tight font-semibold">{data.label}</span>
        {status === "active" && <span className={cx("size-2 rounded-full", tone.dot)} aria-label="working" />}
        {status === "done" && <Check className={cx("size-3.5", tone.text)} aria-label="done" />}
        {status === "failed" && <X className="size-3.5 text-warn" aria-label="stopped" />}
      </div>
      <div className={cx("mt-0.5 text-[11px] leading-snug", tool ? "truncate" : "line-clamp-2", external ? "text-peer" : "text-muted")}>{data.sub}</div>
      {data.host && (
        <div className="truncate font-mono text-[10.5px] text-peer" title={data.host}>
          {data.host}
        </div>
      )}
      {status === "active" && preview && <div className="mt-1 truncate font-mono text-[10.5px] text-faint italic">{preview.replace(/\s+/g, " ")}</div>}
      {/* On the corner, so a narrow tool node keeps its label row for the label. */}
      {calls > 1 && <span className="absolute -top-2 right-2 rounded-full border border-line bg-surface px-1.5 font-mono text-[11px] leading-4 text-muted">×{calls}</span>}
      <Handle type="source" position={Position.Bottom} className={HANDLE} />
      <Handle id="right" type="source" position={Position.Right} className={HANDLE} style={SIDE} />
    </div>
  );
});

type LaneEdge = Edge<{ turnY: number }, "lane">;

/** A step edge that turns at `turnY`, its source's lane in the gap below the source's row, rather
 *  than halfway to its target: an edge that skips the next row then turns above that row too. It
 *  never turns within the 20-unit run the path takes out of the source, which would double back. */
function Lane({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, style, markerEnd }: EdgeProps<LaneEdge>) {
  const [path] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, ...(data && { centerY: Math.max(data.turnY, sourceY + 20) }) });
  return <BaseEdge id={id} path={path} {...(style && { style })} {...(markerEnd && { markerEnd })} />;
}

const nodeTypes = { apv: ApvNode };
const edgeTypes = { lane: Lane };

function buildGraph(network: LoadedNetwork, links: Record<string, string>, session: Session): { nodes: GraphNode[]; edges: (BuiltInEdge | LaneEdge)[] } {
  const trace = deriveTrace(session.events, network);
  const nodes: GraphNode[] = [];
  const edges: (BuiltInEdge | LaneEdge)[] = [];
  const seen = new Set<string>();
  const stateOf = (key: string) => trace.nodes.get(key) ?? IDLE;
  const addNode = (id: string, pos: { x: number; y: number }, data: Omit<Data, "state">) => {
    if (seen.has(id)) return;
    seen.add(id);
    nodes.push({ id, type: "apv", position: pos, data: { ...data, state: stateOf(id) }, draggable: false });
  };
  const staticEdges = new Set<string>();

  // Agents without a fixed place (a helper such as effect_size_checker) join, like other sites,
  // only once a run calls them, so the resting graph keeps its size.
  const late: Array<[string, Omit<Data, "state">]> = [];
  for (const spec of network.definition.tools) {
    if (!isLlmAgent(spec)) continue;
    const info = AGENT_INFO[spec.name];
    const data: Omit<Data, "state"> = { label: info?.label ?? humanize(spec.name), sub: info?.role ?? "Agent", tone: info?.tone ?? "accent", kind: "agent", icon: "agent" };
    const fixed = STATIC_POS[`agent:${spec.name}`];
    if (fixed) addNode(`agent:${spec.name}`, fixed, data);
    else if (stateOf(`agent:${spec.name}`).status !== "idle") late.push([`agent:${spec.name}`, data]);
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
        addNode(to, PARTNER_POS, key ? { label: humanize(ref), sub: "Partner site", tone: "peer", kind: "network", icon: "network", host } : { label: humanize(ref), sub: "Partner not connected", tone: "muted", kind: "slot", icon: "network" });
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
  for (const [key, d] of trace.dynamicNodes) late.push([key, { label: d.label, sub: d.kind === "mcp" ? "Its tools run on that server" : "Other site", tone: "peer", kind: d.kind, icon: d.kind === "mcp" ? "mcp" : "network", host: new URL(d.origin).host }]);
  for (const [key, data] of late) {
    if (seen.has(key)) continue;
    const from = calledBy.get(key);
    const src = from === undefined ? undefined : nodes.find((n) => n.id === from)?.position;
    let pos: { x: number; y: number };
    if (!src) {
      pos = CALLER_POS[callers] ?? { x: 774 + (callers - CALLER_POS.length) * 230, y: CALLER_ROW };
      callers++;
    } else {
      const y = ROWS.find((r) => r > src.y) ?? src.y + 150;
      const row = nodes.filter((n) => n.position.y === y);
      pos = { x: row.length ? Math.max(...row.map((n) => n.position.x + widthOf(n.data.kind))) + ROW_GAP : src.x, y };
    }
    addNode(key, pos, data);
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const centre = (n: GraphNode) => n.position.x + widthOf(n.data.kind) / 2;
  // The next node to the right in the same row is reached from the side, in a straight line: the
  // gap is narrower than the run a step edge takes out of each side.
  const beside = (s: GraphNode, t: GraphNode) =>
    s.position.y === t.position.y && t.position.x > s.position.x && !nodes.some((n) => n.position.y === s.position.y && n.position.x > s.position.x && n.position.x < t.position.x);
  const statusOf = (key: string) => trace.edges.get(key)?.status ?? "idle";
  const wires = [...new Set([...staticEdges, ...trace.edges.keys()])]
    .map((key) => {
      const [source, target] = key.split("->") as [string, string];
      return { key, s: byId.get(source), t: byId.get(target) };
    })
    .filter((l): l is { key: string; s: GraphNode; t: GraphNode } => l.s !== undefined && l.t !== undefined)
    .sort((a, b) => DRAW_ORDER[statusOf(a.key)] - DRAW_ORDER[statusOf(b.key)]);

  // Each source's edges run along its own lane in the gap below its row, from its centre to its
  // farthest target. Lanes that overlap turn at different heights, and a source whose drop falls
  // inside another lane turns above it, so lines from two sources meet only where they enter one node.
  const span = new Map<GraphNode, [number, number]>();
  for (const { s, t } of wires) {
    if (beside(s, t)) continue;
    const [lo, hi] = span.get(s) ?? [centre(s), centre(s)];
    span.set(s, [Math.min(lo, centre(t)), Math.max(hi, centre(t))]);
  }
  const sameRow = (a: GraphNode) => [...span.keys()].filter((b) => b !== a && b.position.y === a.position.y);
  const inside = (a: GraphNode, b: GraphNode) => centre(a) >= span.get(b)![0] && centre(a) <= span.get(b)![1];
  const overlap = (a: GraphNode, b: GraphNode) => span.get(a)![0] <= span.get(b)![1] && span.get(b)![0] <= span.get(a)![1];
  const stepsUp = new Map<GraphNode, number>();
  const outerFirst = (a: GraphNode) => sameRow(a).filter((b) => inside(a, b)).length;
  for (const a of [...span.keys()].sort((x, y) => outerFirst(x) - outerFirst(y) || centre(x) - centre(y))) {
    const placed = sameRow(a).filter((b) => stepsUp.has(b));
    let step = Math.max(0, ...placed.filter((b) => inside(a, b)).map((b) => stepsUp.get(b)! + 1));
    while (placed.some((b) => overlap(a, b) && stepsUp.get(b) === step)) step++;
    stepsUp.set(a, step);
  }

  for (const { key, s, t } of wires) {
    const status = statusOf(key);
    const next = ROWS.find((r) => r > s.position.y) ?? t.position.y;
    edges.push({
      id: key,
      source: s.id,
      target: t.id,
      ...(beside(s, t)
        ? { type: "straight" as const, sourceHandle: "right", targetHandle: "left" }
        : { type: "lane" as const, data: { turnY: next - LANE - LANE_STEP * (stepsUp.get(s) ?? 0) } }),
      animated: status === "active",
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
    void flow.fitView({ ...FIT, duration: 300 });
  }, [nodeCount, flow]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => void flow.fitView(FIT));
    ro.observe(el);
    return () => ro.disconnect();
  }, [flow]);

  return (
    <div ref={box} className="h-full w-full">
      <ReactFlow
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        forceColorMode={theme}
        fitView
        fitViewOptions={FIT}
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
          {session.events.some((e) => e.type === "tool.called" && e.kind === "mcp") && <Legend className="border-dotted border-peer" label="MCP server, runs on its site" />}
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
