// Where the agent graph's nodes go, in flow units. Kept apart from the React Flow component so the
// layout can be tested in Node.

export type Kind = "agent" | "tool" | "network" | "mcp" | "slot";
export type Pos = { x: number; y: number };
export type Box = Pos & { kind: Kind };

// The pane is wider than tall at desktop and laptop sizes, so the graph is laid out as narrow as it
// can be: the zoom that fits its width sets how large the node text is.
// Paper text, which the lead, the extractor and the verifier all read, is leftmost and starts left
// of the extractor, so the lead's edge to it drops past the extractor instead of behind it.
// Rows are far enough apart that a node showing a streamed preview still ends above the lanes its
// edges turn on (see LANE in AgentGraph.tsx), a lane one step up included.
const TOOL_ROW = 320;
/** Wide enough for an edge to drop between two tool nodes without touching either. */
const TOOL_STEP = 158;
export const STATIC_POS: Record<string, Pos> = {
  "agent:verification_lead": { x: 314, y: 0 },
  "agent:claim_extractor": { x: 84, y: 160 },
  "agent:evidence_verifier": { x: 314, y: 160 },
  "agent:synthesis_agent": { x: 544, y: 160 },
  ...Object.fromEntries(["paper", "stats", "code", "openalex", "report"].map((g, i) => [`tool:${g}`, { x: i * TOOL_STEP, y: TOOL_ROW }])),
};
/** Beside the lead that calls it, which keeps the agents' row three nodes wide. */
export const PARTNER_POS: Pos = { x: 544, y: 0 };
// Sites and helper agents that join during a run. One with no recorded caller (a site calling this
// one) goes left of the lead, then in a row above it: the first one adds no row, which would
// shrink the graph to fit the pane's height. A site the lead calls takes the same first place.
const CALLER_ROW = -150;
const CALLER_POS: Pos[] = [{ x: 84, y: 0 }, ...[314, 84, 544].map((x) => ({ x, y: CALLER_ROW }))];
/** Just below the tools, which never grow, leaving room for the arrow into it. The pane has some
 *  height to spare and none in width, so a row here costs far less zoom than widening one. */
const LATE_ROW = 400;
export const ROWS = [...new Set([CALLER_ROW, PARTNER_POS.y, LATE_ROW, ...Object.values(STATIC_POS).map((p) => p.y)])].sort((a, b) => a - b);
export const ROW_GAP = 20;
/** Room left between an edge dropping through the tool row and the tool nodes beside it. */
const CLEAR = 6;
/** Wide enough for each tool's label and detail, and the bound partner's host, on one line in
 *  DejaVu Sans, the widest fallback font. */
export const widthOf = (kind: Kind) => (kind === "tool" ? 142 : 208);

const rightOf = (row: Box[]) => Math.max(...row.map((n) => n.x + widthOf(n.kind)));

/** The place of a node that joins during a run, given the nodes already placed and the node that
 *  first called it (`src`), if any.
 *  - One without a caller, and a site called by the lead, goes beside the lead while that place is
 *    free, which adds neither a row nor width.
 *  - One called by an agent above the tools goes in the row below them, centred on the gap between
 *    tools nearest its caller's centre (or past either end of the tool row), so its edge drops
 *    straight through the tool row without crossing a node, and nodes in that row do not overlap.
 *  - One called by a node in that row goes after the row's last node. It is reached by a straight
 *    edge when its caller is that last node, as the helper agent that calls an MCP server is.
 *  - Any other goes one row below its caller, after the nodes already there, so that edge runs
 *    down between two rows instead of across the lead. */
export function latePosition(placed: Box[], kind: Kind, src: Box | undefined): Pos {
  const free = (p: Pos) => !placed.some((n) => n.x === p.x && n.y === p.y);
  if (!src) {
    let p = CALLER_POS.find(free);
    for (let x = 774; !p; x += 230) if (free({ x, y: CALLER_ROW })) p = { x, y: CALLER_ROW };
    return p;
  }
  const lead = STATIC_POS["agent:verification_lead"]!;
  if (kind === "network" && src.x === lead.x && src.y === lead.y && free(CALLER_POS[0]!)) return CALLER_POS[0]!;
  const w = widthOf(kind);
  const next = ROWS.find((r) => r > src.y);
  const y = next === TOOL_ROW ? LATE_ROW : src.y === LATE_ROW ? LATE_ROW : (next ?? src.y + 150);
  const row = placed.filter((n) => n.y === y);
  if (y !== LATE_ROW || src.y === LATE_ROW) return { x: row.length ? rightOf(row) + ROW_GAP : src.x, y };

  const tools = placed.filter((n) => n.y === TOOL_ROW).sort((a, b) => a.x - b.x);
  const want = src.x + widthOf(src.kind) / 2;
  // Ranges the new node's centre may take so its edge clears every tool node.
  const gaps: Array<[number, number]> = [];
  if (!tools.length) gaps.push([-Infinity, Infinity]);
  else {
    gaps.push([-Infinity, tools[0]!.x - CLEAR]);
    for (let i = 1; i < tools.length; i++) {
      const lo = tools[i - 1]!.x + widthOf(tools[i - 1]!.kind) + CLEAR;
      const hi = tools[i]!.x - CLEAR;
      // Mid-gap, as far from both tools as the gap allows.
      if (lo <= hi) gaps.push([(lo + hi) / 2, (lo + hi) / 2]);
    }
    gaps.push([rightOf(tools) + CLEAR, Infinity]);
  }
  const clearOfRow = (x: number) => row.every((n) => x + w + ROW_GAP <= n.x || x >= n.x + widthOf(n.kind) + ROW_GAP);
  const fits = gaps
    .map(([lo, hi]) => Math.min(Math.max(want, lo), hi))
    .filter((c) => clearOfRow(c - w / 2))
    .sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
  if (fits.length) return { x: fits[0]! - w / 2, y };
  // Past the row's last node, and past the tools so the edge drops clear of them.
  const x = Math.max(rightOf(row) + ROW_GAP, (tools.length ? rightOf(tools) + CLEAR : -Infinity) - w / 2);
  return { x, y };
}

/** Whether an edge is drawn. An agent that joined in the row below the tools can use a tool above it;
 *  that edge would run back up across the nodes in between, so only the tool's node shows the call. */
export const isDrawn = (source: Box, target: Box): boolean => target.kind !== "tool" || target.y > source.y;

/** The nodes that join during a run, in the order the run first touched them (as caller or
 *  callee, edges listed in the order they were first seen), so a node keeps its place when a later
 *  one joins: placing helper agents before sites moved a site that had joined first. */
export function joinOrder<T extends [string, unknown]>(late: T[], edgeKeys: Iterable<string>): T[] {
  const first = new Map<string, number>();
  for (const key of edgeKeys) for (const end of key.split("->")) if (!first.has(end)) first.set(end, first.size);
  return late.map((l, i) => [l, i] as const).sort(([a, i], [b, j]) => (first.get(a[0]) ?? Infinity) - (first.get(b[0]) ?? Infinity) || i - j).map(([l]) => l);
}
