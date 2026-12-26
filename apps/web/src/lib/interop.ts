import {
  AgentRuntime,
  CodedToolSandbox,
  OpenAICompatibleRouter,
  loadNetwork,
  loadSite,
  resolveLimits,
  type CodedToolExecutor,
  type ConsentRequest,
  type ExecutionLimits,
  type JsonObject,
  type LoadedNetwork,
  type PeerPolicy,
  type RunResult,
  type RuntimeErrorInfo,
  type RuntimeEvent,
} from "@apv/core";

// The spec checks a visitor can run from the Agent Inspector: §6, and two rules of §5. Each runs this page's
// AgentRuntime, the same code that runs every network here, and its real model router, against
// small stand-in sites whose files this module serves in place of the network (`.example`
// origins, RFC 2606), so nothing leaves the browser. Each verdict is computed from what the
// runtime emitted and from the requests each stand-in origin received.

export const CALLER = "https://caller.example";
const PARTNER = "https://partner.example";
const SECOND = "https://second.example";
const BROKEN = "https://broken.example";
const BLOCKED = "https://blocked.example";
const LOOP = "https://loop.example";
const LAB = "https://lab.example";
const MODELS = "https://models.example";
/** The router the partner's manifest asks for; a peer's router is informational only (§4). */
const PARTNER_ROUTER = "https://partner-router.example";

const agent = (name: string, origin: string, tools: string[] = [], extra: JsonObject = {}): JsonObject => ({
  name,
  function: { description: `${name} at ${origin}.` },
  instructions: `You are ${name}, an agent published by ${origin}. Use your tools if you have any, then answer briefly.`,
  ...(tools.length ? { tools } : {}),
  ...extra,
});

/** The public files of one stand-in site: a manifest and one definition per network. */
function site(origin: string, networks: Array<{ name: string; agents: JsonObject[] }>, manifest: JsonObject = {}): Record<string, unknown> {
  return {
    [`${origin}/agent-manifest.json`]: {
      networks: networks.map((n) => ({ name: n.name, front_man: n.agents[0]!["name"], hocon: `./${n.name}.network.json` })),
      peer_policy: { mode: "open" },
      ...manifest,
    },
    ...Object.fromEntries(networks.map((n) => [`${origin}/${n.name}.network.json`, { tools: n.agents }])),
  };
}

const BUNDLE = `${LAB}/lab-tools.js`;
/** The lab's coded tool as it published it, and with one number changed after publication. */
const bundle = (alpha: string) => `export class IsSignificant {
  invoke({ inquiry }) {
    const p = Number(/p = (0?\\.\\d+)/.exec(inquiry)?.[1]);
    return { p, significant: p < ${alpha} };
  }
}
`;
const PUBLISHED = bundle("0.05");
const CHANGED = bundle("0.5");
/** SHA-384 of PUBLISHED, written down as a publisher would; the check's first run fails when it is wrong. */
const DIGEST = "sha384-tNdmU5PC8MzAlr8LCmXICjhhK/QW0sJpZApKWPc4NZDeDtn/rPO8yw6iFEuGP9j3";

const FILES: Record<string, unknown> = {
  ...site(
    CALLER,
    [
      // Lets one named private field go to the partner; the rest stays here.
      { name: "ask_partner", agents: [agent("caller_lead", CALLER, [`${PARTNER}/partner_answer`], { allow: { to_downstream: { sly_data: ["paper_id"] } } })] },
      { name: "ask_two", agents: [agent("caller_lead", CALLER, [`${PARTNER}/partner_answer`, `${SECOND}/second_opinion`])] },
      { name: "ask_broken", agents: [agent("caller_lead", CALLER, [`${BROKEN}/broken_network`])] },
      { name: "ask_blocked", agents: [agent("caller_lead", CALLER, [`${BLOCKED}/blocked_network`])] },
      { name: "ask_lab", agents: [agent("caller_lead", CALLER, [`${LAB}/lab_statistics`])] },
      { name: "loop_a", agents: [agent("loop_a_lead", CALLER, [`${LOOP}/loop_b`])] },
    ],
    { peer_policy: { mode: "open", deny_origins: [BLOCKED] } },
  ),
  ...site(PARTNER, [{ name: "partner_answer", agents: [agent("partner_agent", PARTNER, ["partner_helper"]), agent("partner_helper", PARTNER)] }], {
    llm_router: { base_url: `${PARTNER_ROUTER}/v1`, model: "partner-choice", mock: false },
  }),
  ...site(SECOND, [{ name: "second_opinion", agents: [agent("second_agent", SECOND)] }]),
  ...site(LOOP, [{ name: "loop_b", agents: [agent("loop_b_agent", LOOP, [`${CALLER}/loop_a`])] }]),
  ...site(
    LAB,
    [
      {
        name: "lab_statistics",
        agents: [
          agent("lab_agent", LAB, ["is_significant"]),
          { name: "is_significant", class: "lab_tools.IsSignificant", function: { description: "Is this p value below .05?", parameters: { type: "object", properties: { inquiry: { type: "string" } }, required: ["inquiry"] } } },
        ],
      },
    ],
    { coded_tools: { bundle: "lab-tools.js", integrity: DIGEST } },
  ),
  [BUNDLE]: PUBLISHED,
  // The manifest is fine; the network's front agent names a tool the network does not define.
  ...site(BROKEN, [{ name: "broken_network", agents: [agent("broken_agent", BROKEN, ["missing_helper"])] }]),
};

interface Seen {
  origin: string;
  url: string;
  method: string;
  /** The visitor's key, plain, base64 or URL-encoded, appears in the URL, a header or the body. */
  carriesKey: boolean;
  /** Names of the headers sent. */
  headers: string[];
  /** URL, headers and body as sent, to search for private values. */
  text: string;
  /** For a model call (a POST of chat messages): the origin whose agent is asking, and the model it names. */
  agentOf?: string;
  model?: string;
}

/** Serves the stand-in sites and an OpenAI-compatible model, and records every request. */
class StandInWeb {
  readonly seen: Seen[] = [];
  private readonly needles: string[];
  private readonly files: Record<string, unknown>;

  constructor(key: string, files: Record<string, unknown>) {
    this.files = files;
    this.needles = [key, btoa(key), encodeURIComponent(key)];
  }

  readonly fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = req.method === "GET" || req.method === "HEAD" ? "" : await req.clone().text();
    const text = [url.href, ...[...req.headers].map(([k, v]) => `${k}: ${v}`), body].join("\n");
    const entry: Seen = { origin: url.origin, url: url.href, method: req.method, carriesKey: this.needles.some((n) => text.includes(n)), headers: [...req.headers.keys()], text };
    this.seen.push(entry);
    let call: ModelBody | null = null;
    try {
      const parsed: unknown = body ? JSON.parse(body) : null;
      if (parsed && typeof parsed === "object" && Array.isArray((parsed as ModelBody).messages)) call = parsed as ModelBody;
    } catch {
      call = null;
    }
    if (call) {
      const system = call.messages[0]?.role === "system" ? String(call.messages[0].content ?? "") : "";
      entry.agentOf = [CALLER, PARTNER, SECOND, LOOP, BROKEN, LAB].find((o) => system.includes(`published by ${o}`)) ?? "unknown";
      entry.model = String(call.model);
      if (url.origin === MODELS && url.pathname === "/v1/chat/completions") return json(reply(call));
    }
    const file = req.method === "GET" ? this.files[url.href] : undefined;
    if (typeof file === "string") return new Response(file, { status: 200, headers: { "content-type": "text/javascript" } });
    return file === undefined ? new Response("Not found", { status: 404 }) : json(file);
  };

  to(origin: string): Seen[] {
    return this.seen.filter((s) => s.origin === origin);
  }
}

interface ModelBody {
  model?: unknown;
  messages: Array<{ role: string; content?: string | null }>;
  tools?: Array<{ function: { name: string } }>;
}

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });

/** A stand-in model: calls each of its tools once, in order, then answers with what came back. */
function reply(req: ModelBody): unknown {
  const lastUser = req.messages.map((m) => m.role).lastIndexOf("user");
  const input = lastUser >= 0 ? String(req.messages[lastUser]!.content ?? "") : "";
  const after = req.messages.slice(lastUser + 1);
  const step = after.filter((m) => m.role === "assistant").length;
  const tool = req.tools?.[step]?.function.name;
  if (tool) {
    const call = { id: `call_${step}`, type: "function", function: { name: tool, arguments: JSON.stringify({ inquiry: input }) } };
    return { choices: [{ message: { role: "assistant", content: null, tool_calls: [call] }, finish_reason: "tool_calls" }] };
  }
  const replies = after.filter((m) => m.role === "tool").map((m) => String(m.content ?? ""));
  const content = replies.length ? replies.join("\n") : "Answered in the visitor's browser, on the visitor's model.";
  return { choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] };
}

export interface CheckRun {
  passed: boolean;
  /** What the runtime did, in one sentence. */
  headline: string;
  /** The runtime's own error, when the check is about one. */
  error?: RuntimeErrorInfo;
  /** Observations the verdict rests on. */
  facts: string[];
  events: RuntimeEvent[];
  network: LoadedNetwork;
}

export interface InteropCheck {
  id: string;
  title: string;
  /** The section and sentence of the specification it demonstrates, word for word; several checks can share one. */
  section: string;
  spec: string;
  /** `sandbox` runs a verified coded-tool bundle away from the page. */
  run(sandbox: CodedToolExecutor): Promise<CheckRun>;
}

interface Observed {
  result: RunResult;
  events: RuntimeEvent[];
  consents: ConsentRequest[];
  web: StandInWeb;
  key: string;
  network: LoadedNetwork;
  policy: PeerPolicy;
  limits: ExecutionLimits;
}

async function observe(network: string, input: string, opts: { slyData?: JsonObject; limits?: Partial<ExecutionLimits>; approve?: boolean; files?: Record<string, unknown>; sandbox?: CodedToolExecutor } = {}): Promise<Observed> {
  const key = `demo-key-${crypto.randomUUID().slice(0, 8)}`;
  const web = new StandInWeb(key, { ...FILES, ...opts.files });
  const site = await loadSite(`${CALLER}/`, web.fetch);
  const loaded = await loadNetwork(site, network, { fetch: web.fetch });
  const events: RuntimeEvent[] = [];
  const consents: ConsentRequest[] = [];
  const limits = resolveLimits(opts.limits ?? {});
  const runtime = new AgentRuntime({
    pageOrigin: CALLER,
    router: new OpenAICompatibleRouter({ mode: "byok", provider: "custom", baseUrl: `${MODELS}/v1`, model: "stand-in-model", apiKey: key }, { fetch: web.fetch }),
    // The visitor started the check, so it answers for them (yes, but in the check about a no) and shows each question in its trace.
    consent: { request: async (r) => (consents.push(r), { approved: opts.approve ?? true, scope: "once" }) },
    ...(opts.sandbox && { codedTools: new CodedToolSandbox(opts.sandbox, { fetch: web.fetch }) }),
    limits,
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: site.manifest.allowed_peers ?? [],
    fetch: web.fetch,
    onEvent: (e) => events.push(e),
  });
  const result = await runtime.run({ network: loaded, input, ...(opts.slyData ? { slyData: opts.slyData } : {}) });
  return { result, events, consents, web, key, network: loaded, policy: site.manifest.peer_policy, limits };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const unique = (xs: string[]) => [...new Set(xs)];
const partnerRouter = new URL(((FILES[`${PARTNER}/agent-manifest.json`] as JsonObject)["llm_router"] as JsonObject)["base_url"] as string).origin;
/** The public files a site serves: what a stand-in site may be asked for. */
// Every stand-in site is an origin root, so its links file is exactly <origin>/links.json.
const isPublicFile = (url: string) => url in FILES || url === new URL("/links.json", url).href;
const STOP = "Stop an invalid network, a composition cycle, an over-budget request, and a denied origin with visible errors.";
/** The partner networks the top agent called, in order. */
const peerCalls = (o: Observed) => o.events.flatMap((e) => (e.type === "tool.called" && e.ref.depth === 0 && e.kind === "peer_network" ? [e.target] : []));
const failure = (o: Observed, code: string) => o.events.flatMap((e) => (e.type === "tool.failed" && e.error.code === code ? [e.error] : []))[0];
const ranAt = (o: Observed, origin: string) => o.events.some((e) => e.type === "agent.started" && e.ref.networkOrigin === origin);
const asked = (o: Observed) => (o.consents.length ? `The runtime asked ${plural(o.consents.length, "consent question")} (${o.consents.map((c) => c.origin).join(", ")}); this check answered yes.` : "The runtime asked no consent question.");

export const CHECKS: InteropCheck[] = [
  {
    id: "key",
    title: "Your key goes only to your model router",
    section: "§6",
    spec: "When a user key is active, show that the second site never receives it and cannot change the caller's router.",
    async run() {
      const o = await observe("ask_partner", "Ask the partner site for its view.");
      const keyed = o.web.seen.filter((s) => s.carriesKey);
      const toPartner = o.web.to(PARTNER);
      const calls = o.web.seen.filter((s) => s.agentOf !== undefined);
      const partnerCalls = calls.filter((s) => s.agentOf === PARTNER);
      const passed =
        o.result.status === "completed" &&
        toPartner.length > 0 &&
        partnerCalls.length > 0 &&
        // Model calls go to the caller's router; everything else is a plain GET for a public file.
        o.web.seen.every((s) => (s.origin === MODELS ? s.method === "POST" : s.method === "GET" && isPublicFile(s.url) && !s.carriesKey && s.headers.every((h) => h === "accept"))) &&
        calls.every((s) => s.origin === MODELS && s.model === "stand-in-model") &&
        (partnerRouter === MODELS || o.web.to(partnerRouter).length === 0);
      const partnerKeyed = toPartner.filter((s) => s.carriesKey).length;
      return {
        passed,
        headline: passed ? `The partner got ${plural(toPartner.length, "request")}, none with the key; its agents ran on the caller's router.` : "This run did not show that the key and the router stay with the caller.",
        facts: [
          `The caller's router is ${MODELS}, run by the same code this page uses for Otari, OpenAI, Gemini, OpenRouter and custom keys (OpenAICompatibleRouter). A made-up key (${o.key}) went with ${plural(keyed.length, "request")}, to ${unique(keyed.map((s) => s.origin)).join(", ") || "nowhere"}.`,
          toPartner.length
            ? `${PARTNER} received ${plural(toPartner.length, "request")} (${toPartner.map((s) => `${s.method} ${new URL(s.url).pathname}`).join(", ")}); ${partnerKeyed || "none"} carried the key.`
            : `${PARTNER} received no request.`,
          (partnerRouter === MODELS
            ? `The partner's manifest names the caller's router. `
            : `The partner's manifest names its own router, ${partnerRouter}, which received ${plural(o.web.to(partnerRouter).length, "request")}. `) +
            (partnerCalls.length
              ? `The partner's agents made ${plural(partnerCalls.length, "model call")}, to ${unique(partnerCalls.map((s) => s.origin)).join(", ")}, asking for ${unique(partnerCalls.map((s) => s.model ?? "")).join(", ")}.`
              : "The partner's agents made no model call."),
          asked(o),
        ],
        events: o.events,
        network: o.network,
      };
    },
  },
  {
    id: "private",
    title: "Private context reaches a partner only through a named field",
    section: "§6",
    spec: "Show that private context is absent at the peer unless a named field is explicitly allowed.",
    async run() {
      const slyData = { paper_id: "demo-breath-2026", draft_comments: "Unpublished reviewer notes", visitor_session: "s-41f2" };
      const o = await observe("ask_partner", "Ask the partner site for its view.", { slyData });
      const sly = (direction: string) => o.events.find((e): e is Extract<RuntimeEvent, { type: "sly.filtered" }> => e.type === "sly.filtered" && e.direction === direction);
      const down = sly("to_downstream");
      // Built from the partner network's own scope when it finished, before anything goes back.
      const up = sly("to_upstream");
      const atPeer = up ? [...up.kept, ...up.dropped] : [];
      const allowed = (o.network.agents.get(o.network.frontMan) as { allow?: { to_downstream?: { sly_data?: unknown } } } | undefined)?.allow?.to_downstream?.sly_data;
      // A private value in any request (a model call's prompt included) would have left this page's private context.
      const forms = Object.values(slyData).flatMap((v) => [v, encodeURIComponent(v), v.replaceAll(" ", "+")]);
      const carried = o.web.seen.filter((s) => forms.some((f) => s.text.includes(f)));
      const passed = !!down && down.kept.join() === "paper_id" && ranAt(o, PARTNER) && atPeer.join() === "paper_id" && carried.length === 0;
      return {
        passed,
        headline: passed ? "Only paper_id reached the partner; the other private fields stayed in this page." : "This run did not show that private fields are filtered as the caller's agent allows.",
        facts: [
          `The page held ${Object.keys(slyData).join(", ")}. The caller's agent allows ${JSON.stringify(allowed ?? null)} downstream (allow.to_downstream.sly_data).`,
          down ? `At the call, the runtime kept ${down.kept.join(", ") || "nothing"} and withheld ${down.dropped.join(", ") || "nothing"}.` : "The runtime reported no filtering at the call.",
          `When the partner's network finished, its private context held ${atPeer.join(", ") || "nothing"}.`,
          `${plural(o.web.seen.filter((s) => s.agentOf !== undefined).length, "model call")} and ${plural(o.web.seen.filter((s) => s.agentOf === undefined).length, "file request")} were made; ${carried.length ? `${plural(carried.length, "request")} carried a private value` : "none carried a private value, in a prompt or anywhere else"}. Only this page's own site actions receive private fields, each just the fields it declares.`,
        ],
        events: o.events,
        network: o.network,
      };
    },
  },
  {
    id: "invalid",
    title: "An invalid network is stopped",
    section: "§6",
    spec: STOP,
    async run() {
      const o = await observe("ask_broken", "Ask the broken site.");
      const error = failure(o, "invalid_network");
      const issues = o.events.flatMap((e) => (e.type === "network.invalid" ? e.issues.filter((i) => i.severity === "error") : []));
      const passed = !!error && issues.length > 0 && !ranAt(o, BROKEN);
      return {
        passed,
        headline: passed ? "The runtime rejected the partner's network before any of its agents ran." : "This run did not show that an invalid network is stopped.",
        ...(error ? { error } : {}),
        facts: [
          `${BROKEN}'s manifest loaded; validation found ${plural(issues.length, "error")} in the network definition it points to.`,
          `Agents of ${BROKEN} that ran: ${ranAt(o, BROKEN) ? "some" : "none"}. ${asked(o)}`,
        ],
        events: o.events,
        network: o.network,
      };
    },
  },
  {
    id: "cycle",
    title: "A composition cycle is stopped",
    section: "§6",
    spec: STOP,
    async run() {
      const o = await observe("loop_a", "Ask loop_b.");
      const error = failure(o, "cycle");
      const loads = o.web.seen.filter((s) => s.url === `${CALLER}/loop_a.network.json`).length;
      const passed = !!error && o.events.some((e) => e.type === "limit.exceeded" && e.limit === "cycle") && loads === 1;
      return {
        passed,
        headline: passed ? "loop_b tried to call loop_a, which was already running; it was not loaded again." : "This run did not show that a cycle is stopped.",
        ...(error ? { error } : {}),
        facts: [`loop_a (${CALLER}) calls loop_b (${LOOP}), which calls loop_a back.`, `loop_a's definition was fetched ${plural(loads, "time")}. ${asked(o)}`],
        events: o.events,
        network: o.network,
      };
    },
  },
  {
    id: "budget",
    title: "An over-budget request is stopped",
    section: "§6",
    spec: STOP,
    async run() {
      const o = await observe("ask_two", "Ask both partner sites.", { limits: { maxRemoteCalls: 1 } });
      const error = failure(o, "limit_exceeded");
      const passed = !!error && o.events.some((e) => e.type === "limit.exceeded" && e.limit === "maxRemoteCalls") && o.web.to(SECOND).length === 0 && ranAt(o, PARTNER);
      return {
        passed,
        headline: passed ? "With a budget of one remote call, the second partner was refused before any contact." : "This run did not show that the budget is enforced.",
        ...(error ? { error } : {}),
        facts: [
          `Remote-call budget for this run: ${o.limits.maxRemoteCalls}. The caller's agent called ${peerCalls(o).join(", then ") || "nothing"}.`,
          `${SECOND} received ${plural(o.web.to(SECOND).length, "request")}. ${asked(o)}`,
        ],
        events: o.events,
        network: o.network,
      };
    },
  },
  {
    id: "denied",
    title: "A denied origin is stopped",
    section: "§6",
    spec: STOP,
    async run() {
      const o = await observe("ask_blocked", "Ask the blocked site.");
      const error = failure(o, "origin_denied");
      const passed = !!error && o.web.to(BLOCKED).length === 0 && o.consents.length === 0;
      return {
        passed,
        headline: passed ? "The caller's policy denies this origin; the runtime neither asked about it nor contacted it." : "This run did not show that a denied origin is stopped.",
        ...(error ? { error } : {}),
        facts: [
          `The caller site's manifest denies ${o.policy.deny_origins?.join(", ") || "no origin"} (peer_policy.deny_origins).`,
          `${BLOCKED} received ${plural(o.web.to(BLOCKED).length, "request")}. ${asked(o)}`,
        ],
        events: o.events,
        network: o.network,
      };
    },
  },
  {
    id: "declined",
    title: "A no sends nothing",
    section: "§5",
    spec: "[…] approval policy precedes third-party manifest fetches, MCP discovery, and MCP calls.",
    async run() {
      const o = await observe("ask_partner", "Ask the partner site for its view.", { approve: false });
      const error = failure(o, "consent_declined");
      const passed = !!error && o.consents.length === 1 && o.web.to(PARTNER).length === 0 && o.result.status === "completed";
      return {
        passed,
        headline: passed
          ? "The answer was no: the partner was not contacted, and the agent finished without it."
          : o.web.to(PARTNER).length > 0
            ? "The no was not respected."
            : "The partner site was not contacted, but the run did not go as planned, so this check shows nothing.",
        ...(error ? { error } : {}),
        facts: [
          `The runtime asked ${plural(o.consents.length, "consent question")} (${o.consents.map((c) => c.origin).join(", ") || "none"}); this check answered no.`,
          `${PARTNER} received ${plural(o.web.to(PARTNER).length, "request")}. The run ended as "${o.result.status}".`,
        ],
        events: o.events,
        network: o.network,
      };
    },
  },
  {
    id: "changed",
    title: "A tool bundle changed after publication does not run",
    section: "§5",
    spec: "When the manifest supplies a supported SRI digest, the runtime MUST verify it before execution and MUST reject the bundle if verification fails.",
    async run(sandbox) {
      let handedOver = 0;
      const counted: CodedToolExecutor = { execute: (job, signal) => (handedOver++, sandbox.execute(job, signal)) };
      const ask = (files: Record<string, unknown> = {}) => observe("ask_lab", "Is p = 0.30 significant?", { files, sandbox: counted });
      const before = await ask();
      const first = handedOver;
      const o = await ask({ [BUNDLE]: CHANGED });
      const second = handedOver - first;
      const answer = (x: Observed) => x.events.flatMap((e) => (e.type === "tool.completed" && e.tool === "is_significant" ? [JSON.stringify((e.result as JsonObject | null)?.["data"])] : []))[0];
      const error = o.events.flatMap((e) => (e.type === "tool.failed" && e.tool === "is_significant" ? [e.error] : []))[0];
      const fetched = o.web.seen.filter((s) => s.url === BUNDLE).length;
      const refused = !!error && /does not match its published integrity digest/.test(error.message);
      const passed = first === 1 && answer(before) !== undefined && refused && fetched === 1 && second === 0;
      return {
        passed,
        headline: passed
          ? "It ran as published. With one number changed, it was refused before any of its code ran."
          : second > 0
            ? "The changed bundle was not stopped."
            : "The changed bundle was not handed to the sandbox, but the run did not go as planned, so this check shows nothing.",
        ...(error ? { error } : {}),
        facts: [
          `${LAB}'s manifest gives the bundle's digest, ${DIGEST.slice(0, 19)}…. The file it published was handed to the sandbox ${plural(first, "time")} and ${answer(before) ? `answered ${answer(before)}` : "gave no answer"}.`,
          `For the second run the file at that address has 0.05 changed to 0.5, which would call p = 0.30 significant. The runtime fetched it ${plural(fetched, "time")} and handed it to the sandbox ${plural(second, "time")}.`,
          asked(o),
        ],
        events: o.events,
        network: o.network,
      };
    },
  },
];
