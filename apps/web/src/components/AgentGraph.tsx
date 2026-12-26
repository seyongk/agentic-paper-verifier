import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Background, BackgroundVariant, BaseEdge, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, getSmoothStepPath, useNodesState, useReactFlow, type BuiltInEdge, type Edge, type EdgeProps, type Node, type NodeProps } from "@xyflow/react";
import { BarChart3, BookOpenText, Check, Code2, FileCheck2, Globe2, Network, Plug, Workflow, X } from "lucide-react";
import { isCodedTool, isExternalRef, isLlmAgent, isMcpUrl, type LoadedNetwork } from "@apv/core";
import { PARTNER_POS, ROWS, STATIC_POS, isDrawn, joinOrder, latePosition, widthOf, type Kind } from "../lib/graph-layout.ts";
import { AGENT_INFO, TOOL_GROUPS, deriveTrace, groupOfTool, humanize, netKeyOfUrl, type NodeState, type Status, type Tone } from "../lib/trace.ts";
import type { Session } from "../session.ts";
import { Panel, TONE, cx } from "./ui.tsx";

type Data = { label: string; sub: string; tone: Tone; kind: Kind; icon: keyof typeof ICONS; state: NodeState; host?: string };
type GraphNode = Node<Data, "apv">;

const ICONS = { agent: Workflow, paper: BookOpenText, stats: BarChart3, code: Code2, openalex: Globe2, report: FileCheck2, network: Network, mcp: Plug };
const IDLE: NodeState = { status: "idle", calls: 0, active: 0, preview: "" };

/** How far above a row the edges into it turn, and how much higher each further lane in that gap is. */
const LANE = 30;
const LANE_STEP = 10;
/** React Flow 13 reads a bare number as pixels, not as a share of the pane. */
// The bottom keeps room for the note on agents a run has not called.
const LIST = new Intl.ListFormat("en", { type: "conjunction" });
const FIT = { padding: { top: "16px", right: "16px", left: "16px", bottom: "32px" } } as const;
const HANDLE = "!size-1.5 !min-h-0 !min-w-0 !border-0 !bg-transparent";
/** Side handles sit level with the label row, so a side edge stays straight whatever the nodes' heights. */
const SIDE = { top: 20 };

/** Edges that share a line are drawn in this order, so the line shows a running call over a
 *  failed one, and either over a finished one. */
const DRAW_ORDER: Record<Status, number> = { idle: 0, done: 1, failed: 2, active: 3 };
const STROKE: Record<Status, string> = { idle: "var(--line)", active: "var(--accent)", done: "color-mix(in srgb, var(--accent) 55%, var(--line))", failed: "var(--warn)" };

const ApvNode = memo(function ApvNode({ data }: NodeProps<GraphNode>) {
  const Icon = ICONS[data.icon];
  const { status, calls, preview, declined, ownPage } = data.state;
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
      <Handle id="leftward" type="target" position={Position.Right} className={HANDLE} style={SIDE} />
      <div className={cx("flex items-center", tool ? "gap-1.5" : "gap-2")}>
        <span className={cx("grid shrink-0 place-items-center rounded-md", tool ? "size-5" : "size-6", tone.soft, tone.text)}>
          <Icon className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 text-[12.5px] leading-tight font-semibold">{data.label}</span>
        {status === "active" && <span className={cx("size-2 rounded-full", tone.dot)} aria-label="working" />}
        {status === "done" && <Check className={cx("size-3.5", tone.text)} aria-label="done" />}
        {status === "failed" && <X className="size-3.5 text-warn" aria-label={declined ? "declined" : "stopped"} />}
      </div>
      <div className={cx("mt-0.5 text-[11px] leading-snug", tool ? "truncate" : "line-clamp-2", declined ? "text-warn" : external ? "text-peer" : "text-muted")}>{declined ? "You declined this call" : data.sub}</div>
      {data.host && (
        <div className="truncate font-mono text-[10.5px] text-peer" title={data.host}>
          {data.host}
        </div>
      )}
      {ownPage && (
        <div className="truncate text-[11px] leading-snug text-muted" title={`${ownPage} ran on that site's own page`}>
          On its page: <span className="font-mono text-[10.5px]">{ownPage}</span>
        </div>
      )}
      {status === "active" && preview && <div className="mt-1 truncate font-mono text-[10.5px] text-faint italic">{preview.replace(/\s+/g, " ")}</div>}
      {/* On the corner, so a narrow tool node keeps its label row for the label. */}
      {calls > 1 && <span className="absolute -top-2 right-2 rounded-full border border-line bg-surface px-1.5 font-mono text-[11px] leading-4 text-muted">×{calls}</span>}
      <Handle type="source" position={Position.Bottom} className={HANDLE} />
      <Handle id="right" type="source" position={Position.Right} className={HANDLE} style={SIDE} />
      <Handle id="leftward" type="source" position={Position.Left} className={HANDLE} style={SIDE} />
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

function buildGraph(network: LoadedNetwork, links: Record<string, string>, session: Session): { nodes: GraphNode[]; edges: (BuiltInEdge | LaneEdge)[]; waiting: string[] } {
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
  const waiting: string[] = [];
  for (const spec of network.definition.tools) {
    if (!isLlmAgent(spec)) continue;
    const info = AGENT_INFO[spec.name];
    const data: Omit<Data, "state"> = { label: info?.label ?? humanize(spec.name), sub: info?.role ?? "Agent", tone: info?.tone ?? "accent", kind: "agent", icon: "agent" };
    const fixed = STATIC_POS[`agent:${spec.name}`];
    if (fixed) addNode(`agent:${spec.name}`, fixed, data);
    else if (stateOf(`agent:${spec.name}`).status !== "idle") late.push([`agent:${spec.name}`, data]);
    else waiting.push(data.label);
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
          addNode(to, STATIC_POS[to] ?? { x: 0, y: 480 }, { label: tg.label, sub: tg.detail, tone: "muted", kind: "tool", icon: g as keyof typeof ICONS });
        }
      } else if (network.definition.link_slots?.[ref] || links[ref]) {
        const url = links[ref];
        const key = url ? netKeyOfUrl(url) : null;
        to = key ?? `slot:${ref}`;
        const host = url ? new URL(url).host : "";
        addNode(to, PARTNER_POS, key ? { label: humanize(ref), sub: url === network.links[ref] ? "Our second site" : "Partner site", tone: "peer", kind: "network", icon: "network", host } : { label: humanize(ref), sub: "Partner not connected", tone: "muted", kind: "slot", icon: "network" });
      }
      // A site named by its address joins, like a helper, only once a run calls it.
      else if (isExternalRef(ref) && !isMcpUrl(ref)) {
        const key = netKeyOfUrl(ref, network.siteBase);
        if (key && !trace.dynamicNodes.has(key)) waiting.push(humanize(key.slice(4, key.lastIndexOf("@"))));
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
  for (const [key, d] of trace.dynamicNodes) late.push([key, { label: d.label, sub: d.kind === "mcp" ? "Its tools run on that server" : "Other site", tone: "peer", kind: d.kind, icon: d.kind === "mcp" ? "mcp" : "network", host: new URL(d.origin).host }]);
  const box = (n: GraphNode) => ({ ...n.position, kind: n.data.kind });
  for (const [key, data] of joinOrder(late, trace.edges.keys())) {
    if (seen.has(key)) continue;
    const from = calledBy.get(key);
    const src = from === undefined ? undefined : nodes.find((n) => n.id === from);
    addNode(key, latePosition(nodes.map(box), data.kind, src && box(src)), data);
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const centre = (n: GraphNode) => n.position.x + widthOf(n.data.kind) / 2;
  // The next node to the right (or left) in the same row is reached from the side, in a straight line: the
  // gap is narrower than the run a step edge takes out of each side.
  const beside = (s: GraphNode, t: GraphNode) =>
    s.position.y === t.position.y && t.position.x > s.position.x && !nodes.some((n) => n.position.y === s.position.y && n.position.x > s.position.x && n.position.x < t.position.x);
  const sideways = (s: GraphNode, t: GraphNode) => beside(s, t) || beside(t, s);
  const statusOf = (key: string) => trace.edges.get(key)?.status ?? "idle";
  const wires = [...new Set([...staticEdges, ...trace.edges.keys()])]
    .map((key) => {
      const [source, target] = key.split("->") as [string, string];
      return { key, s: byId.get(source), t: byId.get(target) };
    })
    .filter((l): l is { key: string; s: GraphNode; t: GraphNode } => l.s !== undefined && l.t !== undefined && isDrawn(box(l.s), box(l.t)))
    .sort((a, b) => DRAW_ORDER[statusOf(a.key)] - DRAW_ORDER[statusOf(b.key)]);

  // Each source's edges run along its own lane in the gap below its row, from its centre to its
  // farthest target. Lanes that overlap turn at different heights, and a source whose drop falls
  // inside another lane turns above it, so lines from two sources meet only where they enter one node.
  const span = new Map<GraphNode, [number, number]>();
  for (const { s, t } of wires) {
    if (sideways(s, t)) continue;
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
        : beside(t, s)
          ? { type: "straight" as const, sourceHandle: "leftward", targetHandle: "leftward" }
          : { type: "lane" as const, data: { turnY: next - LANE - LANE_STEP * (stepsUp.get(s) ?? 0) } }),
      animated: status === "active",
      style: { stroke: STROKE[status], strokeWidth: status === "idle" ? 1.25 : 2, ...(status === "failed" ? { strokeDasharray: "4 3" } : {}) },
      markerEnd: { type: MarkerType.ArrowClosed, color: STROKE[status], width: 14, height: 14 },
    });
  }
  return { nodes, edges, waiting };
}

function Graph({ session, theme }: { session: Session; theme: "light" | "dark" }) {
  const { network, userLinks, eventsVersion } = session;
  const links = useMemo(() => ({ ...(network?.links ?? {}), ...userLinks }), [network, userLinks]);
  const graph = useMemo(() => (network ? buildGraph(network, links, session) : { nodes: [], edges: [], waiting: [] }), [network, links, eventsVersion]);
  const flow = useReactFlow();
  // React Flow hides a node until it has measured it, and a new node object starts unmeasured:
  // rebuilt on every run event, the whole graph blanked for seconds while events streamed in.
  // The nodes live in state, which takes React Flow's size changes (onNodesChange), and each
  // rebuilt node keeps the size last stored there. Both go through setNodes in order, so a
  // resize that lands between two run events is not overwritten by an older size.
  const [nodes, setNodes, onNodesChange] = useNodesState<GraphNode>([]);
  useLayoutEffect(() => {
    setNodes((prev) => {
      const sized = new Map(prev.map((n) => [n.id, n.measured]));
      return graph.nodes.map((n) => {
        const m = sized.get(n.id);
        return m?.width && m.height ? { ...n, measured: m } : n;
      });
    });
  }, [graph, setNodes]);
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
    <div ref={box} className="relative h-full w-full">
      {/* The activity log counts every agent this site's network loaded; name the ones the graph does not show. */}
      {graph.waiting.length > 0 && (
        <p className="pointer-events-none absolute bottom-2 left-3 z-10 max-w-[calc(100%-7rem)] truncate text-[11px] text-muted">
          Shown when called: {LIST.format(graph.waiting)}
        </p>
      )}
      <ReactFlow
        nodes={nodes}
        onNodesChange={onNodesChange}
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
