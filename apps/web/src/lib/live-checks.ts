import { SITE_ACTION_PREFIX, type JsonValue, type LoadedNetwork, type RuntimeEvent } from "@apv/core";
import { humanize } from "./trace.ts";

// What the conversation shows while the agents still work: the step they are at, and what the
// statistics tools have computed so far. A tool result is not a verdict: the agents weigh it next
// (a one-tailed test explains a halved p, for one), so a mismatch here only says "does not fit".

export type Fit = "fits" | "misfit" | "unclear";
export interface LiveCheck {
  fit: Fit;
  text: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether the printed numbers fit each other, by the result of one of this site's statistics tools. */
function fitOf(tool: string, r: Record<string, unknown>): Fit | null {
  switch (tool) {
    case "check_p_value":
    case "check_percentage":
      return r["consistent"] === true ? "fits" : r["consistent"] === false ? "misfit" : null;
    case "grim_check":
      // GRIM says `consistent: true` of a mean it cannot test.
      if (r["applicable"] === false) return "unclear";
      return r["consistent"] === true ? "fits" : r["consistent"] === false ? "misfit" : null;
    case "check_ratio_ci":
      // The other statuses (`differs`, `reversed`, `asymmetric`) have readings under which nothing is wrong.
      return r["status"] === "consistent" ? "fits" : r["status"] === "outside" || r["status"] === "inconsistent" ? "misfit" : typeof r["status"] === "string" ? "unclear" : null;
    default:
      return null;
  }
}

const callKey = (e: { ref: { invocationId: string }; callId: string }) => `${e.ref.invocationId} ${e.callId}`;

/** The statistics this site's own tools have recomputed in the run so far, in the order they came
 *  back; a check asked for twice, with the same arguments, counts once. */
export function liveChecks(events: readonly RuntimeEvent[], main: LoadedNetwork | null): LiveCheck[] {
  const args = new Map<string, string>();
  const found = new Map<string, LiveCheck>();
  for (const e of events) {
    if (e.type === "tool.called") args.set(callKey(e), JSON.stringify(e.args));
    if (e.type !== "tool.completed" || e.outcome !== "succeeded" || !main || e.ref.networkOrigin !== main.origin) continue;
    const r: JsonValue | undefined = isObject(e.result) && "data" in e.result ? e.result["data"] : e.result;
    const fit = isObject(r) ? fitOf(e.tool, r) : null;
    const text = isObject(r) && typeof r["explanation"] === "string" ? r["explanation"].trim() : "";
    // The text alone does not tell two checks apart: GRIM words every mean it cannot test the same.
    const key = `${e.tool} ${args.get(callKey(e))} ${text}`;
    if (fit && text && !found.has(key)) found.set(key, { fit, text });
  }
  return [...found.values()];
}

const text = (args: JsonValue, key: string) => (isObject(args) && typeof args[key] === "string" ? args[key].trim() : "");
const cut = (s: string, max = 60) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** What an agent does with one of this site's own tools, in words; null for a tool without any. */
function doing(tool: string, args: JsonValue): string | null {
  switch (tool.startsWith(SITE_ACTION_PREFIX) ? tool.slice(SITE_ACTION_PREFIX.length) : tool) {
    case "get_paper_outline":
      return "is reading the paper’s outline";
    case "read_paper_section":
      return "is reading the paper";
    case "search_paper":
      return text(args, "query") ? `is searching the paper for “${cut(text(args, "query"))}”` : "is searching the paper";
    case "read_code_file":
      return text(args, "path") ? `is reading ${cut(text(args, "path"))}` : "is reading the code";
    case "check_p_value":
    case "grim_check":
    case "check_percentage":
    case "check_ratio_ci":
      return "is recomputing printed numbers";
    case "lookup_scholarly_record":
      return "is looking up the public record on OpenAlex";
    case "get_code_comparison_text":
      return "is putting the Methods and the code side by side";
    case "check_code_rows":
      return "is checking the quotes and line numbers";
    case "report_code_comparison":
    case "publish_report":
      return "is publishing the report";
    default:
      return null;
  }
}

/** The step the run is at, in words: the question on screen, else the latest thing an agent began. */
export function workingLine(events: readonly RuntimeEvent[], main: LoadedNetwork | null): string {
  const open = new Set<string>();
  const failed = new Set<string>();
  for (const e of events) {
    if (e.type === "consent.requested") open.add(e.request.id);
    else if (e.type === "consent.decided") open.delete(e.requestId);
    else if (e.type === "tool.failed") failed.add(callKey(e)); // a declined call among them
  }
  if (open.size) return "Waiting for your answer";
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    // An agent's first step starts with it; a later one reads what its tools and agents returned.
    if (e.type === "model.started") return `${humanize(e.ref.agent)} is ${e.step > 1 ? "going through the results" : "working"}`;
    if (e.type === "agent.started") return `${humanize(e.ref.agent)} is working`;
    if (e.type === "tool.called" && !failed.has(callKey(e))) {
      const who = humanize(e.ref.agent);
      if (e.kind === "agent") return `${who} asked ${humanize(e.tool)}`;
      const own = main && e.ref.networkOrigin === main.origin && (e.kind === "site_action" || e.kind === "coded_tool") ? doing(e.tool, e.args) : null;
      return own ? `${who} ${own}` : `${who} called ${e.tool}`;
    }
  }
  return "Starting";
}
