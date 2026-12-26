// Nodes that join the agent graph during a run must not widen it: the pane is wider than tall, so
// width sets the zoom and the text size. A joining node's edge must not cross a tool node.
import assert from "node:assert/strict";
import test from "node:test";
import { STATIC_POS, PARTNER_POS, isDrawn, joinOrder, latePosition, widthOf, type Box, type Kind } from "../src/lib/graph-layout.ts";

const staticBoxes = (): Box[] => [...Object.entries(STATIC_POS).map(([k, p]) => ({ ...p, kind: (k.startsWith("tool:") ? "tool" : "agent") as Kind })), { ...PARTNER_POS, kind: "network" }];
const right = (b: Box) => b.x + widthOf(b.kind);
const width = (bs: Box[]) => Math.max(...bs.map(right)) - Math.min(...bs.map((b) => b.x));
const verifier = () => ({ ...STATIC_POS["agent:evidence_verifier"]!, kind: "agent" as Kind });
const join = (placed: Box[], kind: Kind, src: Box | undefined) => {
  const b = { ...latePosition(placed, kind, src), kind };
  placed.push(b);
  return b;
};
/** The edge into a node drops at its centre: it must pass every node in the rows it crosses with room. */
const clearOfTools = (placed: Box[], b: Box, src: Box) => {
  const c = b.x + widthOf(b.kind) / 2;
  return placed.filter((n) => n.y > src.y && n.y < b.y).every((n) => c <= n.x - 8 || c >= right(n) + 8);
};
const overlaps = (a: Box, b: Box) => a.y === b.y && a.x < right(b) && b.x < right(a);

test("the effect size helper and its MCP server keep the graph about as wide as at rest", () => {
  const placed = staticBoxes();
  const rest = width(placed);
  const src = verifier();
  const helper = join(placed, "agent", src);
  const mcp = join(placed, "mcp", helper);
  // Before, the helper went right of the tools and the MCP server below it: 980 wide against 752
  // (752 at rest then; wider tool gaps make it 774 now).
  assert.ok(width(placed) <= rest + 30, `width ${width(placed)} against ${rest} at rest`);
  const toolRow = Math.max(...Object.values(STATIC_POS).map((p) => p.y));
  // A higher graph is fitted to the pane's height first: at 1920x1080 a row 160 down cost 16% zoom, 80 down 3%.
  assert.ok(helper.y > toolRow && helper.y - toolRow <= 80, `row at ${helper.y}, tools at ${toolRow}`);
  assert.ok(clearOfTools(placed, helper, src), `helper edge at ${helper.x + 104} crosses a tool node`);
  assert.equal(mcp.y, helper.y, "the MCP server sits beside the helper that calls it");
  assert.ok(mcp.x >= right(helper) + 20);
});

test("tool nodes leave a gap an edge can drop through", () => {
  const tools = Object.entries(STATIC_POS).filter(([k]) => k.startsWith("tool:")).map(([, p]) => p.x).sort((a, b) => a - b);
  for (let i = 1; i < tools.length; i++) assert.ok(tools[i]! - tools[i - 1]! - widthOf("tool") >= 12);
});

test("more joiners from the agents' row neither overlap nor cross a tool node", () => {
  const placed = staticBoxes();
  const src = verifier();
  const synthesis = { ...STATIC_POS["agent:synthesis_agent"]!, kind: "agent" as Kind };
  const extractor = { ...STATIC_POS["agent:claim_extractor"]!, kind: "agent" as Kind };
  const helper = join(placed, "agent", src);
  join(placed, "mcp", helper);
  const joined = [join(placed, "network", synthesis), join(placed, "network", extractor), join(placed, "agent", src)];
  for (const [b, s] of joined.map((b, i) => [b, [synthesis, extractor, src][i]!] as const)) assert.ok(clearOfTools(placed, b, s), `edge into ${b.x} crosses a tool node`);
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) assert.ok(!overlaps(placed[i]!, placed[j]!), `nodes ${i} and ${j} overlap`);
});

test("the first site to join, called by the lead or calling it, goes left of the lead; later ones overlap nothing", () => {
  const lead = { ...STATIC_POS["agent:verification_lead"]!, kind: "agent" as Kind };
  // One row down it stood right of three agents and widened the graph from 774 to 980.
  for (const first of [lead, undefined]) {
    const placed = staticBoxes();
    const rest = width(placed);
    const site = join(placed, "network", first);
    assert.deepEqual({ x: site.x, y: site.y }, { x: 84, y: 0 });
    assert.equal(width(placed), rest);
    for (let i = 0; i < 6; i++) join(placed, "network", i % 2 ? lead : undefined);
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) assert.ok(!overlaps(placed[i]!, placed[j]!), `nodes ${i} and ${j} overlap`);
  }
});

test("the code checker and its two readers fit without an edge across a node", () => {
  for (const caller of ["verification_lead", "evidence_verifier"]) {
    const placed = staticBoxes();
    const src = { ...STATIC_POS[`agent:${caller}`]!, kind: "agent" as Kind };
    const checker = join(placed, "agent", src);
    const readers = [join(placed, "agent", checker), join(placed, "agent", checker)];
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) assert.ok(!overlaps(placed[i]!, placed[j]!), `${caller}: nodes ${i} and ${j} overlap`);
    // The lead's row below is full, so the checker widens the graph by one agent.
    assert.ok(width(placed) <= 1040, `${caller}: ${width(placed)} wide`);
    const code = { ...STATIC_POS["tool:code"]!, kind: "tool" as Kind };
    for (const r of readers) {
      if (r.y !== checker.y) assert.ok(clearOfTools(placed, r, checker), `${caller}: the edge into ${r.x} crosses a tool node`);
      // Drawn, a reader's edge up to the code node ran through the tools and the other reader.
      assert.equal(isDrawn(r, code), false);
    }
    assert.equal(isDrawn(src, checker), true);
    if (caller === "evidence_verifier") assert.equal(isDrawn(src, code), true);
  }
});

test("nodes that join during a run are placed in the order the run reached them", () => {
  // A partner site called before the helper agent was placed after it, because helper agents were
  // always placed first; when the helper joined, the site moved.
  const late: Array<[string, string]> = [["agent:effect_size_checker", "helper"], ["net:https://other.example#x", "site"]];
  const edges = ["agent:verification_lead->agent:evidence_verifier", "agent:evidence_verifier->net:https://other.example#x", "agent:evidence_verifier->agent:effect_size_checker"];
  assert.deepEqual(joinOrder(late, edges).map(([k]) => k), ["net:https://other.example#x", "agent:effect_size_checker"]);
  // A node no edge names yet keeps its place after the ones that have been reached.
  assert.deepEqual(joinOrder([["a", 1], ["b", 2], ["c", 3]], ["x->c", "c->a"]).map(([k]) => k), ["c", "a", "b"]);
});
