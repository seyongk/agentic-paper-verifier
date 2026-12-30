/**
 * Contract of @apv/core.
 *
 * Everything another package or a test depends on is declared here: the public artifacts an
 * agent site publishes (Worldwide Agentic Web MVP Profile 0.3, §3.3), the Neuro SAN network
 * data model those artifacts carry, and the runtime's inputs, outputs and event stream.
 * Field names of published artifacts are snake_case because they mirror the spec and Neuro SAN
 * verbatim; runtime types are camelCase.
 *
 * Changing a type here is a contract change: update docs/ARCHITECTURE.md in the same commit.
 */

// ─────────────────────────────────────────────────────────────────────────────
// JSON primitives
// ─────────────────────────────────────────────────────────────────────────────

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

/**
 * The JSON Schema subset Neuro SAN honors for agent parameters: `type: "object"` with
 * `properties`. Other keywords pass through to the model unchanged; `validateArgs` enforces
 * only `required`, `type`, `enum`, `minimum`, `maximum`, `maxLength`, `minItems` and `items`.
 */
export interface JsonSchema {
  type?: "object" | "string" | "number" | "integer" | "boolean" | "array" | "null" | "int" | "float" | "bool";
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: JsonValue[];
  default?: JsonValue;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  format?: string;
  additionalProperties?: boolean | JsonSchema;
  [extension: `x-${string}`]: JsonValue | undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Published artifacts (MVP spec §3.3). Served from the site base with CORS.
// ─────────────────────────────────────────────────────────────────────────────

/** `agent-manifest.json`: the site's public index of agent networks. */
export interface AgentManifest {
  brand?: string;
  networks: ManifestNetworkEntry[];
  /** Top-site inference metadata. A peer's router metadata is informational only (spec §4). */
  llm_router?: LlmRouterMetadata;
  /** Peer origins this site's networks may contact, after consent. */
  allowed_peers?: string[];
  /** Always set after validation: a missing or unusable policy is read as `{ mode: "closed" }`, keeping any denied origins it lists. */
  peer_policy: PeerPolicy;
  agent_mcp?: AgentMcpMetadata;
  theme?: { primary?: string; logo?: string };
  linking?: LinkingMetadata;
  deployment?: DeploymentMetadata;
  actions?: ActionsMetadata;
  coded_tools?: CodedToolsMetadata;
  [extension: string]: unknown;
}

export interface ManifestNetworkEntry {
  /** Exact network name; the final path component of a peer-network URL. */
  name: string;
  /** Name of the front agent; must be the first agent of the network definition. */
  front_man: string;
  /** Network definition location, relative to the site base or absolute http(s). */
  hocon: string;
  description?: string;
  tags?: string[];
  sample_queries?: string[];
}

export interface LlmRouterMetadata {
  /** OpenAI-compatible base URL of the site's default router. */
  base_url: string;
  /** Default model id at that router. */
  model?: string;
  /** True when the router is a scripted/mock model rather than a real one. */
  mock?: boolean;
  /** Base URL used when the visitor brings their own key. */
  byok_router?: string;
  /** The publisher pays: the runtime calls `base_url` with no key (spec §4 "Default inference"). */
  publisher_funded?: boolean;
}

export interface PeerPolicy {
  /** `closed`: only `allowed_peers`. `open`: any https origin not in `deny_origins`. */
  mode: "closed" | "open";
  deny_origins?: string[];
  note?: string;
}

export interface AgentMcpMetadata {
  protocol: string;
  network: string;
  front_man: string;
  available: boolean;
  reason?: string;
}

export interface LinkingMetadata {
  protocol: string;
  exports: Array<{ network: string; front_man: string; aliases?: string[]; url: string }>;
  imports: Array<{ name: string; url: string }>;
  link_updates?: { mode: "browser-local" | "none" };
}

export interface DeploymentMetadata {
  mode: "static" | "hosted";
  self_contained_runtime?: boolean;
  browser_mock?: boolean;
  direct_byok?: boolean;
  direct_mcp_requires_cors?: boolean;
  public_mcp_facade?: boolean;
}

/**
 * Optional coded-tool bundle (spec §3.3): one self-contained ES module whose exported classes
 * implement the network's `class` tools. This runtime runs it only from the network's own
 * origin, after checking `integrity` when given, inside an isolated Web Worker.
 */
export interface CodedToolsMetadata {
  /** Bundle location, relative to the site base or absolute on the same origin. */
  bundle: string;
  /**
   * Subresource Integrity metadata: one or more space-separated `sha256-`, `sha384-` or
   * `sha512-` base64 digests. The bundle must match a digest of the strongest algorithm listed.
   */
  integrity?: string;
}

export interface ActionsMetadata {
  version: 1;
  /** Site-action names offered to agents as `website_<name>` tools. */
  agentTools: string[];
  /** Effect of each action, so callers and checkers know which ones need confirmation. */
  effects?: Partial<Record<"read" | "reversible" | "irreversible", string[]>>;
  module?: string;
  bridge?: string;
}

/** `links.json`: publisher-owned bindings from symbolic peer names to peer-network URLs. */
export interface LinksFile {
  version: 1;
  /** network name → (symbolic name → peer-network URL) */
  networks: Record<string, Record<string, string>>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Network definition: Neuro SAN agent-network data model, resolved, as JSON.
// ─────────────────────────────────────────────────────────────────────────────

export interface AgentNetworkDefinition {
  metadata?: { description?: string; tags?: string[]; sample_queries?: string[]; [k: string]: JsonValue | undefined };
  llm_config?: LlmConfig;
  max_steps?: number;
  max_execution_seconds?: number;
  commondefs?: { replacement_strings?: Record<string, string>; replacement_values?: Record<string, JsonValue> };
  /** Human-readable labels for external references, keyed by the reference string. */
  link_labels?: Record<string, string>;
  /** Symbolic peer references that may stay unbound until links.json or the visitor binds them. */
  link_slots?: Record<string, { description?: string }>;
  /** Agents. The first entry is the front man. */
  tools: AgentSpec[];
  [extension: string]: unknown;
}

export interface LlmConfig {
  model_name?: string;
  temperature?: number;
  max_tokens?: number;
  [k: string]: JsonValue | undefined;
}

export interface FunctionSpec {
  description: string;
  parameters?: JsonSchema | null;
  sly_data_schema?: JsonSchema;
  sly_data_output_schema?: JsonSchema;
  /** Structured output schema (extension used by this site's agents; ignored by other runtimes). */
  "x-output_schema"?: JsonSchema;
}

/** An entry of an agent's `tools` list. */
export type ToolReference = string | McpToolReference;

/** An MCP server reference, optionally restricted to named tools. */
export interface McpToolReference {
  url: string;
  tools?: string[];
}

/** One of Neuro SAN's three sly_data rule forms. `"*"` in a list names a field called `*`. */
export type SlyDataRule = string[] | Record<string, boolean | string> | boolean;

export interface AllowPolicy {
  connectivity?: boolean;
  sly_data?: SlyDataRule;
  to_downstream?: { sly_data?: SlyDataRule };
  from_downstream?: { sly_data?: SlyDataRule };
  to_upstream?: { sly_data?: SlyDataRule };
}

/** An LLM-driven agent. */
export interface LlmAgentSpec {
  name: string;
  function?: FunctionSpec;
  /** Short form of `function.description`. */
  description?: string;
  instructions: string;
  tools?: ToolReference[];
  allow?: AllowPolicy;
  llm_config?: LlmConfig;
  max_message_history?: number;
  /** Model steps for this agent; pushed down from the network. Capped by `ExecutionLimits.maxStepsPerAgent`. */
  max_steps?: number;
  display_as?: string;
  /**
   * Runtime extensions of this repository. Other runtimes ignore them and follow `instructions`;
   * this one ignores a value of the wrong shape, since a peer site's network can carry any.
   *
   * Tool calls the runtime makes before the first model turn: stages in order, the calls of a stage
   * in parallel. In `args`, the string "$input" stands for the agent's input. The tools must be in
   * `tools`; they are not offered to the model.
   */
  "x-run_first"?: Array<Array<{ tool: string; args?: JsonObject }>>;
  /**
   * The tool that gets the agent's final text in argument `text_arg`; its result becomes the agent's
   * answer. Not offered to the model. With `cut_arg`, a text cut off at the output limit is used up to
   * its last complete line and that argument is true; without it, such a text fails the agent.
   */
  "x-run_last"?: { tool: string; args?: JsonObject; text_arg: string; cut_arg?: string };
  /** Tools whose result, when it was the agent's first and only call, is this agent's answer word for word. After other work the agent answers itself, so that work is not lost. */
  "x-answer_as_is"?: string[];
  /** Settings of this agent's model turns; see `ModelRequest`. */
  "x-turn"?: { effort?: ModelEffort; max_tokens?: number; think_ms?: number };
  /** Closing line of the user message, after the results of `x-run_first`. */
  "x-ask"?: string;
}

/** A toolbox agent: executes a registered capability without an LLM. A `tools` list in it is ignored. */
export interface ToolboxAgentSpec {
  name: string;
  toolbox: string;
  args?: JsonObject;
  function?: FunctionSpec;
  display_as?: string;
}

/**
 * A Neuro SAN coded tool (`class`): an exported class of the site's coded-tool bundle, as
 * `module.Class` or `Class`. Runs only when the manifest declares a bundle and the host
 * supplies a `CodedToolRunner`; the network is rejected otherwise.
 */
export interface CodedToolAgentSpec {
  name: string;
  class: string;
  description?: string;
  function?: FunctionSpec;
  args?: JsonObject;
}

export type AgentSpec = LlmAgentSpec | ToolboxAgentSpec | CodedToolAgentSpec;

// ─────────────────────────────────────────────────────────────────────────────
// 3. Validation
// ─────────────────────────────────────────────────────────────────────────────

export type ValidationCode =
  | "malformed"
  | "no_agents"
  | "duplicate_agent"
  | "invalid_agent_name"
  | "missing_reference"
  | "invalid_front_man"
  | "unsupported_executable"
  | "missing_description"
  | "missing_instructions"
  | "toolbox_with_tools"
  | "invalid_parameters"
  | "unresolved_placeholder"
  | "invalid_external_reference"
  | "manifest_invalid"
  | "manifest_network_missing"
  | "links_invalid";

export interface ValidationIssue {
  code: ValidationCode;
  severity: "error" | "warning";
  /** JSON-pointer-like path into the checked document, e.g. `/tools/2/tools/0`. */
  path: string;
  message: string;
}

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  issues: ValidationIssue[];
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Inference: OpenAI-compatible chat completions (spec §4)
// ─────────────────────────────────────────────────────────────────────────────

export type ProviderId = "openai" | "anthropic" | "gemini" | "openrouter" | "otari" | "custom" | "publisher" | "demo";

/** How the current run reaches a model. Never serialized with `apiKey`. */
export interface RouterProfile {
  mode: "default" | "byok" | "demo";
  provider: ProviderId;
  /** OpenAI-compatible base URL, e.g. `https://api.openai.com/v1`; `AnthropicRouter` uses only its origin. Empty for `demo`. */
  baseUrl: string;
  model: string;
  /** BYOK credential. Sent only to `baseUrl`, only in the Authorization header. */
  apiKey?: string;
}

export interface ChatToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
  /** Provider-specific data that must round-trip (e.g. Gemini thought signatures). */
  extra_content?: JsonValue;
}

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: ChatToolCall[];
      /** Opaque provider-native content (e.g. Claude thinking blocks) replayed unchanged by the router that produced it. */
      providerContent?: JsonValue;
    }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ModelToolSchema {
  type: "function";
  function: { name: string; description: string; parameters: JsonSchema };
}

export interface ModelRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ModelToolSchema[];
  temperature?: number;
  maxTokens?: number;
  /** How much hidden reasoning to ask for. A hint: a router acts on it only for models it knows how to steer, and sends other providers nothing. */
  effort?: ModelEffort;
  /** Longest hidden reasoning, in milliseconds, before a router that can steer the model asks once more with reasoning off. */
  thinkMs?: number;
  /** Set when the asking agent belongs to another site's network. For an in-page router that knows the page's content, which must not answer such an agent with it; no provider is sent this. */
  peer?: true;
}

export type ModelEffort = "medium" | "off";

export type ModelChunk =
  | { type: "text"; delta: string }
  | { type: "tool_call"; call: ChatToolCall }
  /**
   * `finishReason`: routers map the provider's known values to `stop`, `tool_calls`, `length`
   * (cut off at the output or context-window limit) and `refusal` (declined or content-filtered)
   * and pass others through. The engine uses a turn only when it is `stop` or `tool_calls` (the
   * latter with at least one call), and fails the agent on anything else, or on a turn with no
   * `done`, without running the turn's tool calls. One exception: of a text cut off at `length`,
   * an agent with `x-run_last` uses the complete lines. A router whose stream ends without the provider
   * saying the turn finished throws instead of yielding `done`.
   */
  | { type: "done"; finishReason: string; usage?: { inputTokens?: number; outputTokens?: number }; providerContent?: JsonValue }
  /**
   * The router is about to wait `delayMs` and send the request again (`attempt` of `of`), because
   * of `reason`. Never after a tool call of the turn; it may follow text when the connection
   * dropped mid-answer, and the engine then discards that text. The engine reports it as
   * `model.retrying`.
   */
  | { type: "retry"; attempt: number; of: number; delayMs: number; reason: string };

/** A model transport. Implementations: OpenAI-compatible HTTP (+SSE), native Anthropic Messages API, scripted demo. */
export interface LlmRouter {
  readonly profile: Omit<RouterProfile, "apiKey">;
  /** Origin model requests go to, for observability; `null` for an in-page router. */
  readonly origin: string | null;
  complete(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelChunk>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Grounded capabilities: site actions and MCP
// ─────────────────────────────────────────────────────────────────────────────

/** `read` runs freely; `reversible` runs freely and is logged; `irreversible` needs confirmation. */
export type ActionEffect = "read" | "reversible" | "irreversible";

/** Business outcome of a capability call, distinct from transport success (spec §3.1). */
export type InvocationOutcome = "succeeded" | "failed" | "unknown";

export interface ActionContext {
  signal: AbortSignal;
  requestId: string;
  /** Only the sly_data keys the action declares in `slyData.reads`. */
  slyData: JsonObject;
}

export interface ActionResult {
  outcome: InvocationOutcome;
  /** What the model reads. */
  data: JsonValue;
  /** Private values, kept only for keys in `slyData.writes`; never shown to a model. */
  sly_data?: JsonObject;
  /** Receipt shown to the user for writes. */
  receipt?: string;
  /** `data` is a string that answers the calling agent's task: an agent that ran this action in `x-run_first` or `x-run_last` ends with it, without a model turn. */
  final?: true;
}

export interface SiteActionDefinition {
  /** Bare name; agents see it as `website_<name>`. */
  name: string;
  description: string;
  inputSchema: JsonSchema;
  effect: ActionEffect;
  /** Origin that owns the handler. Local actions: the page's origin. */
  origin: string;
  slyData?: { reads?: string[]; writes?: string[] };
  /** Third-party origins the handler contacts; each needs consent before the call. */
  contacts?: string[];
  handler: (args: JsonObject, ctx: ActionContext) => Promise<ActionResult>;
}

export interface McpToolDescriptor {
  name: string;
  description?: string;
  inputSchema: JsonSchema;
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. Consent and execution limits (spec §3.2, §5)
// ─────────────────────────────────────────────────────────────────────────────

export type ConsentKind =
  | "peer_network" // fetch a third-party manifest and network definition
  | "mcp_discovery"
  | "mcp_call"
  | "third_party_fetch" // a site action contacting another origin
  | "action_confirm"; // an irreversible site action

export interface ConsentRequest {
  id: string;
  kind: ConsentKind;
  /** Destination origin, e.g. `https://peer.example`. */
  origin: string;
  /** Plain-language purpose shown to the user. */
  purpose: string;
  /** What will be requested or executed (URL, tool name, arguments). Never holds secrets. */
  detail?: JsonValue;
  /** Agent that asked. */
  agent: string;
}

export interface ConsentDecision {
  approved: boolean;
  /** `session`: remember this origin (and kind) for the rest of the page session. */
  scope: "once" | "session";
}

export interface ConsentHandler {
  request(req: ConsentRequest): Promise<ConsentDecision>;
}

export interface ExecutionLimits {
  /** Peer-composition depth (0 = only the top network). */
  maxDepth: number;
  /** Agent invocations per run, across all networks. */
  maxAgentInvocations: number;
  /** Peer, MCP and third-party calls per run. */
  maxRemoteCalls: number;
  /** Concurrent tool calls within one agent step. */
  maxConcurrency: number;
  /** Wall-clock budget per run; time waiting on the user is not counted. */
  maxElapsedMs: number;
  /** Model steps per agent invocation. */
  maxStepsPerAgent: number;
  /** Messages of conversation history kept for the front agent. */
  maxHistoryMessages: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. Run events: the observable trace (spec §5 "Observable execution")
// ─────────────────────────────────────────────────────────────────────────────

interface EventBase {
  /** Monotonic ms since run start. */
  t: number;
  runId: string;
}

/** Identifies one agent invocation in the call tree. */
export interface InvocationRef {
  invocationId: string;
  parentInvocationId: string | null;
  agent: string;
  network: string;
  /** Origin of the network's site; differs from the page origin for peers. */
  networkOrigin: string;
  depth: number;
}

export type RuntimeEvent =
  | (EventBase & { type: "run.started"; network: string; router: Omit<RouterProfile, "apiKey">; input: string })
  | (EventBase & { type: "run.completed"; answer: string })
  | (EventBase & { type: "run.failed"; error: RuntimeErrorInfo })
  /** `agents` names the LLM agents only; toolbox and coded-tool entries are not listed. */
  | (EventBase & { type: "network.loaded"; network: string; origin: string; agents: string[]; frontMan: string })
  /** The read-only actions a peer's site shares with this page, by name; sent only when it shares any. */
  | (EventBase & { type: "network.shared"; ref: InvocationRef; network: string; origin: string; actions: string[] })
  | (EventBase & { type: "network.invalid"; network: string; origin: string; issues: ValidationIssue[] })
  | (EventBase & { type: "agent.started"; ref: InvocationRef; input: string })
  | (EventBase & { type: "agent.completed"; ref: InvocationRef; output: string })
  | (EventBase & { type: "agent.failed"; ref: InvocationRef; error: RuntimeErrorInfo })
  | (EventBase & { type: "model.started"; ref: InvocationRef; step: number; model: string; routerOrigin: string | null })
  | (EventBase & { type: "model.delta"; ref: InvocationRef; delta: string })
  | (EventBase & { type: "model.completed"; ref: InvocationRef; step: number; finishReason: string; toolCalls: string[] })
  | (EventBase & { type: "model.retrying"; ref: InvocationRef; attempt: number; of: number; delayMs: number; reason: string })
  | (EventBase & { type: "tool.called"; ref: InvocationRef; callId: string; tool: string; kind: ToolKind; target: string; args: JsonValue })
  | (EventBase & { type: "tool.completed"; ref: InvocationRef; callId: string; tool: string; outcome: InvocationOutcome; result: JsonValue })
  | (EventBase & { type: "tool.failed"; ref: InvocationRef; callId: string; tool: string; outcome: Exclude<InvocationOutcome, "succeeded">; error: RuntimeErrorInfo })
  | (EventBase & { type: "consent.requested"; request: ConsentRequest })
  | (EventBase & { type: "consent.decided"; requestId: string; origin: string; decision: ConsentDecision; remembered: boolean })
  | (EventBase & { type: "limit.exceeded"; limit: keyof ExecutionLimits | "cycle"; detail: string })
  | (EventBase & { type: "sly.filtered"; direction: "to_downstream" | "from_downstream" | "to_upstream"; kept: string[]; dropped: string[] });

export type ToolKind = "agent" | "peer_network" | "site_action" | "shared_action" | "mcp" | "coded_tool";

/** A read-only action another site shares with the pages that call its network. */
export interface SharedAction {
  /** Bare name; that site's agents see it as `website_<name>`. */
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

/** One call of a shared action, for a `SharedActionsRunner`. */
export interface SharedActionsRequest {
  bridgeUrl: string;
  name: string;
  args: JsonObject;
  requestId: string;
  signal: AbortSignal;
}

/** Reaches the actions a peer's site shares through its `actions.bridge` page. They run on that site's origin. */
export interface SharedActionsRunner {
  list(bridgeUrl: string, signal: AbortSignal): Promise<SharedAction[]>;
  run(request: SharedActionsRequest): Promise<JsonValue>;
}

/** One coded-tool call, for a `CodedToolRunner`. */
export interface CodedToolRequest {
  bundleUrl: string;
  integrity: string | null;
  /** The tool's `class`, `module.Class` or `Class`. */
  className: string;
  args: JsonObject;
  signal: AbortSignal;
}

/**
 * Runs coded tools as untrusted code (spec §5): fetches the bundle without credentials,
 * verifies its integrity digest when one is declared, and executes it isolated from the page.
 */
export interface CodedToolRunner {
  run(request: CodedToolRequest): Promise<JsonValue>;
}

export type RuntimeErrorCode =
  | "invalid_network"
  | "peer_not_found"
  | "peer_fetch_failed"
  | "origin_denied"
  | "consent_declined"
  | "limit_exceeded"
  | "cycle"
  | "model_error"
  | "missing_key"
  | "tool_error"
  | "invalid_arguments"
  | "unknown_outcome"
  | "aborted";

export interface RuntimeErrorInfo {
  code: RuntimeErrorCode;
  message: string;
  /** Origin involved, when relevant. */
  origin?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. Run API
// ─────────────────────────────────────────────────────────────────────────────

export interface RuntimeHost {
  /** Origin of the page hosting the runtime (the caller site). */
  pageOrigin: string;
  router: LlmRouter;
  consent: ConsentHandler;
  limits: ExecutionLimits;
  /** Site actions registered by the page. */
  actions?: SiteActionDefinition[];
  /** Caller's peer policy; from the top site's manifest. */
  peerPolicy: PeerPolicy;
  allowedPeers?: string[];
  /** Publisher and user link bindings, merged; user bindings never modify links.json. */
  links?: Record<string, string>;
  /** Defaults to globalThis.fetch. Public artifacts are always fetched with `credentials: "omit"`. */
  fetch?: typeof fetch;
  /** Runs `class` tools. Without it, networks with coded tools are rejected before any model call. */
  codedTools?: CodedToolRunner;
  /** Runs what a peer's site shares with this page. Without it, a peer's agents get none of their site's actions. */
  sharedActions?: SharedActionsRunner;
  onEvent?: (event: RuntimeEvent) => void;
}

export interface RunRequest {
  /** Network to run, already loaded by `loadSite` or `loadNetwork`. */
  network: LoadedNetwork;
  input: string;
  /** Previous turns (user/assistant only), bounded by `maxHistoryMessages`. */
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  slyData?: JsonObject;
  signal?: AbortSignal;
}

export interface RunResult {
  runId: string;
  status: "completed" | "failed" | "aborted";
  answer: string;
  /** Private values the front agent's `allow.to_upstream` lets back to the page. */
  slyData: JsonObject;
  error?: RuntimeErrorInfo;
  elapsedMs: number;
}

/** A validated network ready to run. */
export interface LoadedNetwork {
  name: string;
  /** Site base URL the network was published under (ends with `/`). */
  siteBase: string;
  origin: string;
  definitionUrl: string;
  definition: AgentNetworkDefinition;
  frontMan: string;
  /** Agents by name, with commondefs replacements applied. */
  agents: Map<string, AgentSpec>;
  /** Symbolic peer links for this network: publisher links.json merged with caller-owned bindings. */
  links: Record<string, string>;
  /** The site's action bridge and the actions its manifest offers to agents, when it names both. */
  bridge?: { url: string; agentTools: string[] };
  /** The site's coded-tool bundle, resolved; present only when the network has `class` tools. */
  codedTools?: { bundleUrl: string; integrity: string | null };
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. Verifier domain: the structured report the Synthesis agent produces.
//    Kept here so the web UI, the validator CLI and tests share one schema.
// ─────────────────────────────────────────────────────────────────────────────

export type ClaimKind = "quantitative" | "comparative" | "causal" | "methodological" | "reproducibility";

export interface Claim {
  id: string;
  text: string;
  kind: ClaimKind;
  /** Where the claim appears in the source, e.g. "Abstract", "Table 2". */
  location?: string;
  /** Numbers the claim states, for recomputation. */
  values?: Array<{ name: string; value: number; unit?: string }>;
}

export type EvidenceSource = "paper_text" | "statistic_check" | "code" | "peer_agent" | "external_record";

export interface EvidenceItem {
  claimId: string;
  source: EvidenceSource;
  summary: string;
  /** Tool call that produced it, for the trace. */
  callId?: string;
  /** Link or locator, e.g. a URL or "Table 2, row 3". */
  locator?: string;
  supports: boolean | null;
}

export type ClaimStatus = "supported" | "contradicted" | "inconclusive" | "unverifiable";

export interface ClaimVerdict {
  claimId: string;
  status: ClaimStatus;
  rationale: string;
  evidence: EvidenceItem[];
}

export interface VerificationReport {
  title: string;
  summary: string;
  claims: Claim[];
  verdicts: ClaimVerdict[];
  generatedAt: string;
  /** Router and model that produced the report, for provenance. */
  model: string;
}
