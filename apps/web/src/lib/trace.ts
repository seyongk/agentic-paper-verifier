import { SITE_ACTION_PREFIX, type InvocationRef, type JsonValue, type LoadedNetwork, type RuntimeEvent } from "@apv/core";
import { parseRows, type Direction, type PaperDocument } from "@apv/core/verifier";
import { RECORDED_MODEL, RULE_MODEL } from "./providers.ts";

// Turns the runtime's event stream into what the UI shows: graph node and edge states, log
// rows, and the front agent's live text. Pure functions of the events, so every view stays
// consistent with the trace.

export type Tone = "accent" | "info" | "violet" | "ok" | "warn" | "bad" | "peer" | "muted";

export const AGENT_INFO: Record<string, { label: string; role: string; tone: Tone }> = {
  verification_lead: { label: "Verification Lead", role: "Front agent · plans and delegates", tone: "accent" },
  claim_extractor: { label: "Claim Extractor", role: "Finds the checkable claims", tone: "info" },
  evidence_verifier: { label: "Evidence & Code Verifier", role: "Recomputes statistics, reads code", tone: "violet" },
  synthesis_agent: { label: "Synthesis", role: "Weighs evidence, writes the report", tone: "ok" },
  effect_size_checker: { label: "Effect Size Checker", role: "Effect size and power, via MCP", tone: "violet" },
  code_checker: { label: "Code Checker", role: "Compares code with the paper", tone: "violet" },
  code_reader: { label: "Code Reader", role: "From each code line to the paper", tone: "violet" },
  methods_reader: { label: "Methods Reader", role: "From each sentence to the code", tone: "violet" },
};

export const TOOL_GROUPS: Record<string, { label: string; detail: string; tools: string[] }> = {
  paper: { label: "Paper text", detail: "outline, read, search", tools: ["get_paper_outline", "read_paper_section", "search_paper"] },
  stats: { label: "Statistics", detail: "sandboxed checks", tools: ["check_p_value", "grim_check", "check_percentage", "check_ratio_ci"] },
  code: { label: "Code", detail: "analysis files", tools: ["read_code_file", "get_code_comparison_text", "check_code_rows"] },
  openalex: { label: "OpenAlex", detail: "third-party API", tools: ["lookup_scholarly_record"] },
  report: { label: "Report", detail: "publish to this page", tools: ["publish_report", "report_code_comparison"] },
};

export function humanize(name: string): string {
  return AGENT_INFO[name]?.label ?? name.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const AGENTS = [...Object.keys(AGENT_INFO), "methods_critic", "replication_desk"];
/**
 * Words an answer may show, with agents named as the graph names them: a model writes their identifiers even when
 * told not to. A name that the open paper, its code or the visitor's questions also use stays, as the answer may
 * be about it.
 */
export function agentLabeller(paper: PaperDocument | null, questions: readonly string[] = []): (text: string) => string {
  const own = JSON.stringify([paper, questions]);
  const names = AGENTS.filter((n) => !own.includes(n));
  if (!names.length) return (text) => text;
  const identifier = new RegExp(`(?<![\\w-])(?:${names.join("|")})(?![\\w-])`, "g");
  return (text) => text.replace(identifier, humanize);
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

/** The two agents that write one row per comparison, and the way each reads. */
export const READERS: Record<string, Direction> = { code_reader: "code_to_paper", methods_reader: "paper_to_code" };

/** How many comparisons a reader has written so far. The line it is on does not count: a word in it
 *  can look like the verdict until the row goes on. */
export const rowsIn = (agent: string, text: string) => (READERS[agent] ? parseRows(text.slice(0, text.lastIndexOf("\n") + 1), READERS[agent]).rows.length : 0);

const TAIL = 34;
/** What an agent is writing, short enough for its node: a count while it writes a list this site's
 *  agents write (claims, verdicts, comparisons), else the last words. */
export function writing(agent: string | null, text: string): string {
  const count = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? "" : "s"} so far` : "");
  if (agent && READERS[agent]) return count(rowsIn(agent, text), "comparison");
  if ((agent === "claim_extractor" || agent === "evidence_verifier") && /```|\[\s*(?:[{\]]|$)/.test(text)) {
    return agent === "claim_extractor" ? count(text.match(/"id"\s*:/g)?.length ?? 0, "claim") : count(text.match(/"claim_id"\s*:/g)?.length ?? 0, "verdict");
  }
  const line = text.slice(-400).replace(/\s+/g, " ").trim();
  if (line.length <= TAIL) return line;
  const end = line.slice(-TAIL);
  return `…${end.slice(end.indexOf(" ") + 1)}`;
}

export type Status = "idle" | "active" | "done" | "failed";

export interface NodeState {
  status: Status;
  calls: number;
  active: number;
  /** What it writes in its current step (see `writing`). */
  preview: string;
  /** The last tool of its own site a partner's agent ran, on that site's page. */
  ownPage?: string;
  /** The visitor refused the last call to it, or every one of the last calls that overlapped. */
  declined?: boolean;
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
  // The model provider makes the call ids, so one may come back in another invocation or for another tool.
  const callKey = (e: { ref: InvocationRef; callId: string; tool: string }) => JSON.stringify([e.ref.invocationId, e.callId, e.tool]);
  const calls = new Map<string, { edge: string; to: string; target: string | null }>();
  const texts = new Map<string, string>();
  /** Calls of a partner's agent to a tool of its own site: the partner's node. */
  const pageRuns = new Map<string, string>();
  // The calls to a node that overlap in time: how many are open, and whether one was not refused.
  const overlapping = new Map<string, { open: number; allowed: boolean }>();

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
      case "run.started":
        // Calls that a stopped run left open do not overlap with this run's.
        calls.clear();
        overlapping.clear();
        break;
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
        texts.set(keyOfRef(e.ref), "");
        break;
      case "model.delta":
        texts.set(keyOfRef(e.ref), (texts.get(keyOfRef(e.ref)) ?? "") + e.delta);
        break;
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
        } else if (e.kind === "shared_action") {
          pageRuns.set(callKey(e), from);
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
        const group = overlapping.get(to);
        if (group?.open) group.open++;
        else overlapping.set(to, { open: 1, allowed: false });
        if (nodes.get(to)?.declined) Object.assign(node(to), { status: "idle", declined: false });
        if (toolNode) {
          const n = node(to);
          n.calls++;
          n.active++;
          n.status = "active";
        }
        calls.set(callKey(e), { edge: key, to, target: toolNode ? to : null });
        break;
      }
      case "tool.completed":
      case "tool.failed": {
        const page = pageRuns.get(callKey(e));
        if (page && e.type === "tool.completed") node(page).ownPage = e.tool.replace(/^website_/, "");
        const c = calls.get(callKey(e));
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
        // A refused partner never starts, so its node has no event of its own.
        const group = overlapping.get(c.to)!;
        group.open = Math.max(0, group.open - 1);
        if (e.type !== "tool.failed" || e.error.code !== "consent_declined") {
          group.allowed = true;
          if (nodes.get(c.to)?.declined) node(c.to).declined = false;
        } else if (!group.open && !group.allowed) Object.assign(node(c.to), { status: "failed", declined: true });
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
  for (const [key, text] of texts) if (node(key).status === "active") node(key).preview = writing(key.startsWith("agent:") ? key.slice(6) : null, text);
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
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const hasText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** A verdict on printed numbers (one that names them in `checks`) reads as the report labels it. */
const statusWords = (item: Record<string, unknown>) =>
  hasText(item["checks"]) && item["status"] === "contradicted" ? "numbers disagree" : hasText(item["checks"]) && item["status"] === "supported" ? "numbers agree" : String(item["status"]);
/** "2 numbers disagree", but "1 with numbers that disagree". */
export const countLabel = (n: number, label: string) => `${n} ${n === 1 ? label.replace(/^numbers /, "with numbers that ") : label.replace(/^small point$/, "small points")}`;
/** How many items have each value of `key`, in order of first appearance: "5 contradicted, 1 supported". */
const tally = (items: Record<string, unknown>[], key: string) => {
  const counts = new Map<string, number>();
  for (const item of items) {
    const k = key === "status" ? statusWords(item) : String(item[key]);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].map(([k, n]) => countLabel(n, k)).join(", ");
};
// The claim kinds and verdict statuses this site's agents are told to use (paper_verifier.network.json).
const KINDS = new Set(["quantitative", "comparative", "causal", "methodological", "reproducibility"]);
const STATUSES = new Set(["supported", "contradicted", "inconclusive", "unverifiable"]);
const isIn = (set: Set<string>, v: unknown) => typeof v === "string" && set.has(v);

/** The JSON in text an agent wrote, when the whole text, or one fenced code block that is the
 *  whole text, is JSON; otherwise undefined. No regex over the text: a model or a peer writes it. */
function parseAgentJson(raw: string): unknown {
  let body = raw.trim();
  if (body.length >= 6 && body.startsWith("```") && body.endsWith("```")) {
    body = body.slice(3, -3).trim();
    if (body.slice(0, 4).toLowerCase() === "json") body = body.slice(4).trim();
  }
  if (!body.startsWith("[") && !body.startsWith("{")) return undefined;
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

/** Text an agent wrote, in one line: counts for the claims and verdicts this site's agents return
 *  (see the network's instructions), otherwise the text itself. Never re-serialized, so numbers
 *  read as the agent wrote them; GRIM, for one, depends on the decimals. */
export function readAgentText(raw: string): string {
  const v = parseAgentJson(raw);
  if (Array.isArray(v) && v.length > 0 && v.every(isObject)) {
    if (v.every((x) => typeof x["claim_id"] === "string" && isIn(STATUSES, x["status"]))) return `${plural(v.length, "verdict")}: ${tally(v, "status")}`;
    if (v.every((x) => typeof x["id"] === "string" && typeof x["text"] === "string" && isIn(KINDS, x["kind"]))) return `${plural(v.length, "claim")}: ${tally(v, "kind")}`;
  }
  return flat(raw);
}

/** A tool's result in one line. `tool` is the bare name of one of this site's own tools (see
 *  `verifier/actions.ts` and `verifier/coded-tools.ts` in core), or null for any other tool, such
 *  as an MCP server's or another site's: those show as their JSON, since a shape alone does not
 *  say what a result means. Text results read as text. The row opens to the full value. */
export function readResult(result: JsonValue, tool: string | null, outcome: string): string {
  const envelope = isObject(result) && result["outcome"] === outcome && "data" in result;
  const body = !envelope ? readData(result, tool) : hasText(result["receipt"]) ? flat(result["receipt"]) : readData(result["data"] as JsonValue, tool);
  return outcome === "succeeded" ? body : `${outcome}: ${body}`;
}

function readData(d: JsonValue, tool: string | null): string {
  if (typeof d === "string") return readAgentText(d);
  switch (tool) {
    case "check_p_value":
    case "grim_check":
    case "check_percentage":
    case "check_ratio_ci":
      if (isObject(d) && hasText(d["explanation"])) return flat(d["explanation"]);
      break;
    case "lookup_scholarly_record":
      if (isObject(d) && d["found"] === false) return hasText(d["note"]) ? flat(d["note"]) : "No record found";
      if (isObject(d) && d["found"] === true) {
        const cited = typeof d["cited_by_count"] === "number" ? `cited ${plural(d["cited_by_count"], "time")}` : null;
        const retracted = d["not_pulled"] === true ? "retracted but not pulled from the record" : d["withdrawn"] === true ? "withdrawn or removed" : d["is_retracted"] === true ? "retracted" : d["is_retracted"] === false ? "not retracted" : "retraction status unknown";
        const fields = [d["venue"], d["year"]].filter((x) => typeof x === "number" || hasText(x));
        const byTitle = d["matched_by"] === "title";
        // Two records share the title, one retracted: neither is shown, only why nothing is known.
        if (byTitle && !hasText(d["title"]) && hasText(d["note"])) return flat(d["note"]);
        const head = hasText(d["title"]) ? `${byTitle ? "Found by title only" : "Found"} “${flat(d["title"])}”` : byTitle ? "Found by title only, a record" : "Found a record";
        const refs = isObject(d["references"]) ? d["references"] : {};
        const cites = typeof refs["retracted_count"] === "number" && typeof refs["listed"] === "number" ? `OpenAlex marks ${refs["retracted_count"] || "none"} of the ${plural(refs["listed"], "reference")} it lists as retracted${Array.isArray(refs["not_pulled"]) ? ` and pulled, and ${refs["not_pulled"].length} as retracted but not pulled from the record` : ""}` : null;
        return [head, ...fields, cited, retracted, cites, byTitle ? "may be another work with this title" : null].filter((x) => x !== null).join(", ");
      }
      break;
    case "read_code_file":
      // Numbered lines ("  1  text"). A long file comes in parts of whole lines, each with its line range and the file's length.
      if (isObject(d) && hasText(d["path"]) && typeof d["content"] === "string") {
        const [first, last, total] = [d["first_line"], d["last_line"], d["total_lines"]];
        if (typeof first === "number" && typeof last === "number" && typeof total === "number") {
          const cut = typeof d["line_cut_short"] === "number" ? `, line ${d["line_cut_short"].toLocaleString("en-US")} cut short` : "";
          const range = first === last ? `line ${first.toLocaleString("en-US")}` : `lines ${first.toLocaleString("en-US")}–${last.toLocaleString("en-US")}`;
          return `${d["path"]}, ${range} of ${total.toLocaleString("en-US")}${cut}`;
        }
        const lines = d["content"].split("\n");
        // A file ending in a newline has a numbered empty last line.
        if (lines[lines.length - 1]!.trim() === String(lines.length)) lines.pop();
        return `${d["path"]}, ${plural(lines.length, "line")}`;
      }
      break;
    case "read_paper_section":
      // A long section comes in parts cut at fixed offsets; a part carries its offset and the section's length.
      if (isObject(d) && typeof d["heading"] === "string" && typeof d["text"] === "string") {
        const words = plural(d["text"].split(/\s+/).filter(Boolean).length, "word");
        if (typeof d["offset"] !== "number" || typeof d["total_chars"] !== "number") return `Section “${d["heading"]}”, ${words}`;
        const from = d["offset"] + 1;
        const to = d["offset"] + d["text"].length;
        return `Section “${d["heading"]}”, characters ${from.toLocaleString("en-US")}–${to.toLocaleString("en-US")} of ${d["total_chars"].toLocaleString("en-US")} (${words})`;
      }
      break;
    case "get_paper_outline":
      if (isObject(d) && typeof d["title"] === "string" && Array.isArray(d["sections"])) {
        const files = Array.isArray(d["codeFiles"]) ? `, ${plural(d["codeFiles"].length, "code file")}` : "";
        return `“${d["title"]}”: ${plural(d["sections"].length, "section")}${files}`;
      }
      break;
    case "search_paper":
      if (Array.isArray(d)) {
        const hits = d.flatMap((x) => (isObject(x) ? [x] : []));
        if (d.length === 0) return "No matching passages";
        const from = [...new Set(hits.map((x) => `“${String(x["heading"] ?? x["sectionId"])}”`))];
        if (hits.length === d.length) return `${plural(d.length, "passage")} from ${from.join(", ")}`;
      }
      break;
  }
  return JSON.stringify(d);
}

/** Tool arguments as `key: value` pairs: text as written (claims or verdicts counted), anything else as JSON. */
const briefArgs = (args: unknown) =>
  short(isObject(args) ? Object.entries(args).map(([k, v]) => `${k}: ${typeof v === "string" ? readAgentText(v) : JSON.stringify(v)}`).join(" · ") : args);

/** An agent's input: a single inquiry string, or its arguments as JSON text (see `argsToPrompt` in core), cut at 2000 characters. */
const briefInput = (input: string) => {
  const v = parseAgentJson(input);
  if (isObject(v)) return briefArgs(v);
  if (v === undefined && input.startsWith("{")) {
    // Arguments cut short. `argsToPrompt` writes them with JSON.stringify(args, null, 2), so a
    // string, number, boolean, null, {} or [] sits whole on its key's line; any other object or
    // array spans lines, and the value at the cut may be partial. Those show as "…", and keys
    // with a quote in them are left out.
    const parts = [...input.matchAll(/^ {2}"([^"\n]+)": (.*?),?$/gm)].map(([, k, raw = ""]) => {
      if (raw.startsWith('"')) {
        try {
          return `${k}: ${readAgentText(JSON.parse(raw) as string)}`;
        } catch {
          return `${k}: …`;
        }
      }
      return /^(-?\d[\d.eE+-]*|true|false|null|\[\]|\{\})$/.test(raw) ? `${k}: ${raw}` : `${k}: …`;
    });
    if (parts.length) return short(parts.join(" · "));
  }
  return short(readAgentText(input));
};

/** The bare name of a tool called from the site's own network, or null for a partner's call. */
function ownTool(tool: string, ref: InvocationRef, main: LoadedNetwork | null): string | null {
  if (!main || ref.networkOrigin !== main.origin) return null;
  return tool.startsWith(SITE_ACTION_PREFIX) ? tool.slice(SITE_ACTION_PREFIX.length) : tool;
}

function who(ref: InvocationRef, main: LoadedNetwork | null): string {
  const name = humanize(ref.agent);
  return main && ref.networkOrigin !== main.origin ? `${name} (${new URL(ref.networkOrigin).host})` : name;
}

/** Rows already built, per network and event (a buffer only appends): a log is rebuilt on every frame of a run. */
const rowCaches = new WeakMap<object, WeakMap<RuntimeEvent, LogRow | null>>();
const NO_NETWORK = {};

export function logRows(events: readonly RuntimeEvent[], main: LoadedNetwork | null): LogRow[] {
  let cache = rowCaches.get(main ?? NO_NETWORK);
  if (!cache) rowCaches.set(main ?? NO_NETWORK, (cache = new WeakMap()));
  const rows: LogRow[] = [];
  events.forEach((e, i) => {
    const id = `${e.runId}:${i}`;
    let row = cache.get(e);
    if (row === undefined || (row && row.id !== id)) cache.set(e, (row = logRow(e, id, main)));
    if (row) rows.push(row);
  });
  return rows;
}

const demoModel = (name: string) =>
  name === RULE_MODEL ? "the rule-based check (no model)" : name.startsWith(RECORDED_MODEL) ? `recorded replies of ${name.slice(RECORDED_MODEL.length)}` : "the scripted demo model";

function logRow(e: RuntimeEvent, id: string, main: LoadedNetwork | null): LogRow | null {
  switch (e.type) {
    case "run.started":
      return { id, t: e.t, tone: "accent", kind: "run", title: `Run started on ${e.router.mode === "demo" ? demoModel(e.router.model) : `${e.router.model} via ${new URL(e.router.baseUrl).host}`}`, detail: short(e.input) };
    case "network.loaded":
      return { id, t: e.t, tone: main && e.origin !== main.origin ? "peer" : "muted", kind: "network", title: `Loaded network ${e.network}`, detail: `${e.agents.length} ${e.agents.length === 1 ? "agent" : "agents"} from ${e.origin}`, origin: e.origin };
    case "network.shared":
      return { id, t: e.t, tone: "peer", kind: "network", title: `${humanize(e.network)} shares ${e.actions.length} read-only ${e.actions.length === 1 ? "tool" : "tools"}`, detail: `${e.actions.join(", ")}; they run on ${new URL(e.origin).host}`, origin: e.origin };
    case "network.invalid":
      return { id, t: e.t, tone: "bad", kind: "network", title: `Rejected network ${e.network}`, detail: e.issues.map((x) => x.message).join(" "), origin: e.origin };
    case "agent.started":
      return { id, t: e.t, tone: e.ref.depth > 0 ? "peer" : (AGENT_INFO[e.ref.agent]?.tone ?? "muted"), kind: "agent", title: `${who(e.ref, main)} started`, detail: briefInput(e.input), ...(e.input.trim() && { data: e.input }) };
    case "agent.completed":
      return { id, t: e.t, tone: "ok", kind: "agent", title: `${who(e.ref, main)} finished`, detail: short(readAgentText(e.output)), ...(e.output.trim() && { data: e.output }) };
    case "agent.failed":
      if (e.error.code === "aborted") return { id, t: e.t, tone: "muted", kind: "agent", title: `${who(e.ref, main)} stopped` };
      return { id, t: e.t, tone: "bad", kind: "agent", title: `${who(e.ref, main)} failed`, detail: e.error.message };
    case "model.retrying":
      return { id, t: e.t, tone: "warn", kind: "model", title: `${who(e.ref, main)}: retrying in ${Math.max(1, Math.round(e.delayMs / 1000))} s (${e.attempt} of ${e.of})`, detail: e.reason };
    case "tool.called":
      return { id, t: e.t, tone: e.kind === "peer_network" || e.kind === "shared_action" ? "peer" : e.kind === "agent" ? "accent" : "info", kind: "tool", title: `${who(e.ref, main)} → ${e.kind === "agent" ? humanize(e.tool) : e.tool}`, detail: briefArgs(e.args), ...(!(isObject(e.args) && Object.keys(e.args).length === 0) && { data: e.args }) };
    case "tool.completed":
      return { id, t: e.t, tone: e.outcome === "succeeded" ? "ok" : "warn", kind: "tool", title: `${AGENT_INFO[e.tool] ? humanize(e.tool) : e.tool} returned`, detail: short(readResult(e.result, ownTool(e.tool, e.ref, main), e.outcome)), ...(!(typeof e.result === "string" && !e.result.trim()) && { data: e.result }) };
    case "tool.failed":
      if (e.error.code === "aborted") return { id, t: e.t, tone: "muted", kind: "tool", title: `${e.tool} stopped` };
      return { id, t: e.t, tone: e.error.code === "consent_declined" ? "warn" : "bad", kind: "tool", title: `${e.tool} ${e.error.code === "consent_declined" ? "declined" : e.outcome === "unknown" ? "outcome unknown" : "failed"}`, detail: e.error.message };
    case "consent.requested":
      return { id, t: e.t, tone: "warn", kind: "consent", title: `Asked you: ${e.request.purpose}`, origin: e.request.origin };
    case "consent.decided":
      return { id, t: e.t, tone: e.decision.approved ? "ok" : "warn", kind: "consent", title: `${e.decision.approved ? "Allowed" : "Declined"} ${e.origin}${e.remembered ? " (remembered for this visit)" : e.decision.scope === "session" ? " for this visit" : ""}`, origin: e.origin };
    case "limit.exceeded":
      return { id, t: e.t, tone: "bad", kind: "limit", title: `Limit reached: ${e.limit}`, detail: e.detail };
    case "sly.filtered":
      return e.dropped.length ? { id, t: e.t, tone: "muted", kind: "sly", title: `Private context filtered (${e.direction})`, detail: `kept ${e.kept.join(", ") || "nothing"} · withheld ${e.dropped.join(", ")}` } : null;
    case "run.completed":
      return { id, t: e.t, tone: "ok", kind: "run", title: "Run completed", detail: short(e.answer) };
    case "run.failed":
      if (e.error.code === "aborted") return { id, t: e.t, tone: "muted", kind: "run", title: "Run stopped by you" };
      return { id, t: e.t, tone: "bad", kind: "run", title: "Run failed", detail: e.error.message };
    default:
      return null;
  }
}

/** The note over a paper section or code file an agent read. In the rule-based check no model reads
 *  anything: the agent's fixed rules do, and the note says so rather than credit the agent. */
export function readingLabel(by: string, active: boolean, rules: boolean): string {
  const who = rules ? `${by}'s rules` : by;
  return active ? `${who} ${rules ? "are" : "is"} reading` : `read by ${who}`;
}
