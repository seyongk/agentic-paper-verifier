# Architecture

Paper & Pipeline Verifier is an open agentic website. It publishes an agent network that
checks the claims of a research paper against the paper's own numbers, its analysis code
and public records, and it runs that network, and any partner network it calls, in the
visitor's browser. It follows the
[Worldwide Agentic Web MVP Profile 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

This document is the contract between the people working on this repository. The types it
names are defined in [`packages/core/src/types.ts`](../packages/core/src/types.ts); when
the two disagree, fix both in the same commit.

## Repository layout

| Path | Owner | What it holds |
| - | - | - |
| `packages/core` | Claude Code | `@apv/core`: the browser runtime (validation, agent loop, routers, consent, limits, peers, MCP) and the verifier domain (`@apv/core/verifier`) |
| `apps/web` | Claude Code | The site: published agent files in `public/`, the React UI in `src/` |
| `apps/peer-methods-critic` | Claude Code | A second, static agent site on another origin, used as the partner network. Both its pages run on the specification's reference runtime, copied unmodified (`public/runtime/SOURCE.md`; to update, copy the files again and set the commit). The home page, Methods Critic, has that runtime's chat on the visitor's own key and one read-only tool, `detectable_effect` (`src/sensitivity.ts`, from `packages/core/src/verifier/effect.ts`): the page's form, its agent (`/site-actions.js`) and other sites' callers (`/bridge/bridge-actions.js`, shared with every origin) use the same function. Vite builds the two modules to those fixed addresses, which the manifests name. `/caller/`, Reviewer Desk, is a caller: it runs our published `paper_verifier` after consent, and only the model is a script in the page (`scripted-model.js`). Test it with its real headers: `npx wrangler@4.173.1 pages dev apps/peer-methods-critic/dist` |
| `apps/mcp-effect-size` | Claude Code | The Effect Size MCP server: a stateless Streamable HTTP endpoint at `/mcp` on a Cloudflare Worker, serving `check_effect_size`, `check_eta_squared`, `check_cramers_v` and `power_t_test` from `packages/core/src/verifier/effect.ts`. A second endpoint, `/statistics/mcp`, serves the coded tools' `check_p_value`, `grim_check`, `check_percentage` and `check_ratio_ci` for callers without coded-tool support; our own network does not list it |
| `apps/free-model` | Claude Code | The shared free model: an OpenAI-compatible `POST /v1/chat/completions` on a Cloudflare Worker for our site's origin only. It adds the site's OpenRouter key (a Worker secret), fixes the model, rebuilds the request from a text-only allowlist (no file or image parts, no router-side tools; of the reasoning settings only `{ enabled: false }` passes), limits an answer to 8,000 tokens and caps use per UTC day and per visitor, counted in one Durable Object so that two readers asking at once are both counted (a hash of the address, no text kept). When the router says that the account's own quota is used up, the day is closed. An error body reaches the page as its reason alone, since the router's own names the account. `GET /status` gives what is left for all visitors and for the one who asks, never more than OpenRouter says the account has left (our own tests use the same quota), and says off when OpenRouter refuses the key. It names the model: `MODEL`, or `BACKUP_MODEL` while OpenRouter lists the first as down (off when both are); the visitor sees the name before agreeing, and a request goes only to the model it names; when OpenRouter does not answer within 3 seconds, it gives our own count alone. It takes nothing. Off while `ENABLED` is `"false"`; the page asks from the model settings, never at load, and offers it only when `GET /status` says it is on. The manifest's default router is unchanged. `cd apps/free-model && npx wrangler@4.173.1 deploy` |
| `apps/web/test` | Claude Code | Whole-run tests of the site (runtime, agents and tools together), run by `npm test` with Node's test runner and fake `fetch` (no network, no browser): the scripted demo and partner call, the rule-based check on pasted papers, the routers against fake model APIs, and the coded-tool sandbox |
| `tests/` | Codex | Unit and integration tests for `@apv/core` and the published files (planned; not created yet) |
| `packages/validator-cli` | Codex (first version by Claude Code on 2026-12-20, while Codex was unavailable) | `apv-validate`, an open-source CLI that validates any site's published agent files |
| `scripts/eval` | Claude Code | Measuring the code comparison on real papers: `draw-papers.mjs` draws them, `bench.mjs` runs one reader's published prompt on a folder and stores the raw answer, `score.mjs` scores stored answers against a key of planted changes. Papers, keys and results stay outside the repository |
| deployment config | Codex | Static hosting with HTTPS and the CORS headers below |

`@apv/core` ships TypeScript source (`exports` point at `.ts` files). Node 22.18+ runs it
directly through type stripping, so tests and the CLI need no build step. The code uses
only erasable syntax (no enums, namespaces or parameter properties) and `.ts` import
extensions.

## Published files

The site serves these files unchanged from its base URL, each with
`Access-Control-Allow-Origin: *`, so other agentic sites can load them.

| File | Source | Contract |
| - | - | - |
| `agent-manifest.json` | [`apps/web/public/agent-manifest.json`](../apps/web/public/agent-manifest.json) | `AgentManifest`. One network, `paper_verifier`, front man `verification_lead`. Default router: Otari (`https://api.otari.ai/api/v1`, `alibaba/qwen3.8-flash`), used with the visitor's own key |
| `paper_verifier.network.json` | [`apps/web/public/paper_verifier.network.json`](../apps/web/public/paper_verifier.network.json) | `AgentNetworkDefinition` in the Neuro SAN data model. The front man is the first entry of `tools` |
| `links.json` | generated by [`apps/web/vite.config.ts`](../apps/web/vite.config.ts) | `LinksFile`. Binds the slot `methods_critic` to `APV_METHODS_CRITIC_URL` at build time; in dev, to `http://localhost:5174/methods_critic`. A build without it fails; `none` leaves the slot unbound, and the runtime then does not offer it |
| `verifier-tools.js` | generated by [`scripts/build-coded-tools.mjs`](../scripts/build-coded-tools.mjs) from [`coded-tools.ts`](../packages/core/src/verifier/coded-tools.ts) | The coded-tool bundle the manifest declares in `coded_tools` (`CodedToolsMetadata`), with its sha384 digest as `integrity`. One self-contained ES module exporting `CheckPValue`, `GrimCheck`, `CheckPercentage` and `CheckRatioCi`; each takes `invoke(args)` and returns JSON. Rerun the script after changing `coded-tools.ts` or `stats.ts`: the web build fails while the file or its digest is stale |
| `bridge/action-bridge.html` | [`apps/web/public/bridge/`](../apps/web/public/bridge/) | The action bridge the manifest names in `actions.bridge`. A caller built on the reference nsDeploy runtime frames it before it runs `paper_verifier` and asks, on the `nsdeploy-actions-v1` protocol, which website actions this site shares. It shares none, since every action reads the paper open on this site's own page; the caller then runs the network on its coded tools and instructions. Without an `actions.bridge`, such a caller framed `/undefined`, offered its visitor a popup and never ran the network. `bridge/agent-manifest.json` copies the small manifest the reference bridge reads, for checkers that expect one (our bridge reads nothing); `test/action-bridge.test.mts` checks the files and the replies |

Three more files tell agents what the site has, and `apps/web/test/page-tools.test.mts` checks
that they name what is really there: `llms.txt` (a summary in Markdown), `robots.txt`, and
`.well-known/ard.json`, a catalog for agent registries ([Agentic Resource
Discovery](https://agenticresourcediscovery.org/spec/)) with the manifest and the two MCP
endpoints. A missing file is a real 404: without `public/404.html`, Cloudflare Pages answers
every unknown path with the app's HTML and status 200, which an agent asking for a JSON file
cannot tell from the file. `_redirects` sends a person who opens the network's address to the site.

The page also registers its checks with the browser's own agent through
[WebMCP](https://developer.chrome.com/docs/ai/webmcp), where the browser has it
(`src/lib/page-tools.ts`): `check_paper_text`, `check_open_access_paper` and the network's four
coded tools. All only read; none runs a model, sees the visitor's key or changes the page, and
only `check_open_access_paper` contacts another host (NCBI).

`coded-tool-worker.js` is the page's own sandbox worker, not a published artifact. It must
be served with `Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`
(`public/_headers`, and `vite.config.ts` for dev and preview); without that policy it
refuses to run tool code.

Every other response carries the page policy in `public/_headers` (MVP spec §4: visitors'
keys live in this origin, so only the site's own files run there). It allows no inline
script, which is why the pre-paint theme script is the file `public/theme.js`; `connect-src`
stays open to HTTPS and to `localhost` for a local model, and `frame-src` to the same for
the tools a peer's site shares, which run in a hidden frame of that site. The worker rule detaches the page
policy before setting its own, since Cloudflare would otherwise join the two. The preview
server sends all three policies (page, worker, bridge); the dev server sends only the worker's
and the bridge's, because React Refresh injects an inline script into pages. The bridge rule
also detaches the page policy: its own policy has no `frame-ancestors`, so any site can frame
the bridge, which runs only its own script and reads no storage. It names the bridge's exact
paths, not `/bridge/*`, which would also cover unknown paths. The build fails when `public/_headers` drifts from the policies in
`vite.config.ts`.

The network's agents:

| Agent | Kind | Tools |
| - | - | - |
| `verification_lead` | LLM, front man | `claim_extractor`, `evidence_verifier`, `code_checker`, `synthesis_agent`, `website_get_paper_outline`, partner slot `methods_critic`, and `https://replication-desk.pages.dev/replication_desk`, another team's network, only when the visitor asks for a second opinion |
| `claim_extractor` | LLM | paper outline, section reading, passage search |
| `evidence_verifier` | LLM | coded tools `check_p_value`, `grim_check`, `check_percentage`, `check_ratio_ci`; code reading, passage search, OpenAlex lookup, `effect_size_checker`, `code_checker` |
| `effect_size_checker` | LLM | the tools of the Effect Size MCP server (`https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/mcp`), after `mcp_discovery` and `mcp_call` consent |
| `code_checker` | LLM that needs no model turn on this site | `code_reader`, `methods_reader`, `website_report_code_comparison`; see [Code compared with the paper](#code-compared-with-the-paper) |
| `code_reader`, `methods_reader` | LLM, one turn each, no tool offered | `website_get_code_comparison_text` before the turn, `website_check_code_rows` after it |
| `synthesis_agent` | LLM | `website_publish_report` |
| `website_*` (9) | toolbox entries naming site actions | none |
| `check_p_value`, `grim_check`, `check_percentage`, `check_ratio_ci` | coded tools (`class` `verifier_tools.*`) | none |

A `website_<name>` tool is a site action the page registers. A peer site that loads this
network gets no site actions, so its runtime tells the model those tools are unavailable
there; the LLM agents still run. The same holds for other sites' networks loaded here: the
engine offers a site action only to a network from the action's own origin, so another site's
network never gets this page's actions, even when run at top level. An agent may list a site
action as a toolbox entry or in the bare `website_<name>` form; the validator accepts either,
as the Stage 1 checker does, unless it is checking the page's own network against the page's
registered actions (`siteActions`): then the bare name and a toolbox entry's `website_<name>`
value must both name a registered action. The coded tools are portable: any runtime that supports
coded-tool bundles runs them from `verifier-tools.js`.

## Runtime

### Public API

| Export | Use |
| - | - |
| `loadSite(siteBase, fetch?)` | Fetch and validate a site's `agent-manifest.json` and optional `links.json` |
| `loadNetwork(site, name, { siteActions, fetch })` | Fetch, expand and validate one network; returns `LoadedNetwork`. Pass `siteActions` only for the page's own network: a bare `website_<name>`, and a toolbox entry's `website_<name>` value, must then name a registered action |
| `validateManifest`, `validateNetworkDefinition`, `validateLinks` | Pure validators returning `ValidationResult` with `ValidationIssue[]` (`code`, `severity`, `path`, `message`). The spec names no manifest fields for router metadata, peer policy or coded tools, so `validateManifest` never rejects a site over them: a shape it cannot use is read in the strictest way with a warning (no router; `peer_policy` `{ mode: "closed" }` keeping any denied origins it lists; empty `allowed_peers`; no coded tools). A missing `peer_policy` is read as closed without a warning |
| `new AgentRuntime(host).run(request)` | Run a loaded network; returns `RunResult`, streams `RuntimeEvent`s to `host.onEvent` |
| `OpenAICompatibleRouter(profile)` | Streaming chat-completions router (OpenAI, Gemini, OpenRouter, Otari, any compatible server) |
| `AnthropicRouter(profile)` | Native Claude Messages API router (`@anthropic-ai/sdk`, loaded on first use). Replays its own assistant turns from `providerContent` so thinking blocks go back unchanged, and asks for server-side refusal fallbacks (`fallbacks: "default"`) |
| `ScriptedRouter(policy)` | Router whose replies come from a script; used only by the labelled no-key modes (Zero-Key Demo, the recorded live run and the rule-based check) |
| `createVerifierActions(env)` | The nine verifier site actions, bound to the page's current paper |
| `CodedToolSandbox(executor, { fetch, timeoutMs })` | `CodedToolRunner` for `RuntimeHost.codedTools`: fetches a bundle once without credentials or redirects, rejects bundles with imports, verifies the SRI metadata before any run, times calls out (15 s) |
| `SharedActionsClient(openFrameBridge)` | `SharedActionsRunner` for `RuntimeHost.sharedActions`: lists and runs the read-only actions a peer's site shares through its `actions.bridge` page (`nsdeploy-actions-v1`), one hidden frame per request (a second one beside it if the first has not connected after 4 s). Without it, a peer's agents run without their site's tools |
| `WorkerExecutor(workerUrl)` | Browser executor for `CodedToolSandbox`: one module Worker per bundle from `coded-tool-worker.js`; a bundle's worker is terminated and restarted when one of its calls is aborted or times out |

### One run

1. The page loads the network with `loadSite` and `loadNetwork`. Validation runs before
   any model call; an invalid network never runs.
2. `run` emits `run.started` and invokes the front man with the visitor's message and up
   to `maxHistoryMessages` earlier turns.
3. Each agent loops for at most `min(limits.maxStepsPerAgent, agent.max_steps)` model
   steps. Each step streams text (`model.delta`) and may request tool calls, which run
   concurrently up to `maxConcurrency`. Only a step the model finished is used: the routers
   map providers' finish reasons to `stop`, `tool_calls`, `length` and `refusal`, and the
   engine fails the agent with `model_error` on any reason but `stop` or `tool_calls`
   (output or context-window limit, content filter, a provider error such as `error` or
   `abort`; the one exception is a text cut off on its way to an `x-run_last` with `cut_arg`, below), without running the step's tool calls, since its text or tool arguments may be
   cut off. So is a stream that ends with `[DONE]` and no finish reason. A sub-agent's failure reaches its caller as a tool error.
   Before any of a step is read, `OpenAICompatibleRouter` retries a failed connection, 408,
   409, 429 or 5xx up to twice, as the official OpenAI and Anthropic SDKs do (waiting
   `retry-after-ms` or `Retry-After` where the provider exposes it to the browser, else
   0.5 s doubling, and not retrying when asked to wait over a minute, nor a 429 that names
   OpenRouter's daily quota, `free-models-per-day`); each retry is a `model.retrying` event. Unlike the SDKs, a stream that drops before its finish reason, holds an event that is not JSON,
   or on OpenRouter does not answer within 120 s or then sends no byte for 60 s (it sends comment lines while a model thinks; other providers may be silent; an answer that is no stream has 120 s for its body, and an error whose body takes over 60 s ends the tries), is sent once more as a whole, with no retries of its own (at most
   4 requests a step, 7 when the model also thinks too long, see [Turn settings](#turn-settings));
   the engine then discards the text it streamed and, if any had streamed, re-emits
   `model.started` for the step, so the page clears its live preview.
   `AnthropicRouter` leaves the other retries to the SDK and resends a dropped stream the
   same way, with the SDK's retries off for the resent request.
4. A tool call goes to one of six kinds of target (`ToolKind`):
   - `agent`: another agent of the same network, called with its `function.parameters`
     or the default required `inquiry` string;
   - `site_action`: a page-registered action, named `website_<name>`;
   - `shared_action`: for a peer's agent, an action its own site shares, run on that site's page;
   - `coded_tool`: a `class` tool, run from the site's coded-tool bundle in a worker;
   - `peer_network`: another site's network, by URL or a `links.json` symbol;
   - `mcp`: a tool discovered from an MCP server listed in `tools`.
5. Tool results return to the model as data. A failed call returns
   `Error from <tool>: <reason>`; a declined consent returns
   `Error from <tool>: The user declined: <purpose>`.
6. The front man's final text is the answer: `run.completed`, `RunResult.answer`.

### Calls without a model turn

An agent of a published network may carry these keys, extensions of this runtime. Other
runtimes ignore them and follow the agent's `instructions`, so the instructions must describe
the same steps. A value of the wrong shape counts as absent, since any site's network can carry one.

| Key | Effect |
| - | - |
| `x-run_first` | Tool calls made before the first model turn: stages in order, the calls of a stage (8 at most) in parallel. The string `"$input"` in `args` stands for the agent's input. The results follow the input in the user message, each labelled as data |
| `x-ask` | Last line of that user message |
| `x-run_last` | The tool that gets the agent's final text in its argument `text_arg`; its result is the agent's answer. With `cut_arg`, a text cut off at the output limit is used up to its last complete line and that argument is `true`, so the tool can say what may be missing; without it, such a text fails the agent. Where the tool is not available, as a site action is not on another site's page, the text is the answer |
| `x-answer_as_is` | Tools whose result is the agent's answer word for word, when the model called one of them, alone, in its first turn, and the call succeeded. After other work, calls of `x-run_first` included, the agent answers itself |
| `x-turn` | `effort`, `max_tokens` and `think_ms` of this agent's turns; see [Turn settings](#turn-settings) |

- These calls go through the same path as a model's: argument checks, consent, confirmation of
  irreversible actions, limits, the origin rule for site actions, trace events.
- `tool` is the name a model would see (`website_<name>` for a site action), and it must be in the
  agent's `tools`. Tools of `x-run_first` and `x-run_last` are not offered to the model.
- A site action of `x-run_first` ends the agent when it returns `ActionResult.final` with a string
  (the string is the answer, after the messages of calls of the same stage that failed) or when it does not succeed (its message is the answer, after those of
  calls that failed before it). So the message of a failed action must be a sentence for the
  visitor. A failed agent, peer, MCP or coded-tool call does not end the agent.
- A read whose connection fails is sent once more after 300 ms (`readAgain` in `util.ts`): another site's
  public files, a tool bundle, an MCP server's `initialize` and `tools/list`, an OpenAlex lookup. An MCP tool
  call is not, since it may have run.
- A read of another site is given up after 15 s without an answer (`within` in `util.ts`), and an MCP tool
  call after 60 s, so a site that neither answers nor refuses costs a run that one answer, not all its time.
- Each stage uses up one of the host's `maxStepsPerAgent`.

### Turn settings

`ModelRequest.effort` and `thinkMs` come from `x-turn`. They steer one model, Nemotron 3.5 Super,
which can think for minutes before a step; for a turn with either of them, only that model on
OpenRouter or the shared free model gets `max_tokens`.

| Model and host | `effort: "medium"` | `effort: "off"` | `think_ms` |
| - | - | - | - |
| Nemotron 3.5 Super on OpenRouter or the shared model | `{reasoning effort: efficient}` after the last user message, the switch its chat template reads | `reasoning: { enabled: false }` | Counted from the first hidden token. When it runs out with nothing answered, the request is stopped and sent once more with reasoning off and the notes so far |
| Nemotron 3.5 Super elsewhere | the same text | nothing | nothing |
| Other models on OpenRouter | nothing | nothing | no clock; the same resend when the output limit went to hidden reasoning alone |
| Other providers, Anthropic included | nothing | nothing | nothing |

### Safety rules

- Consent. The runtime asks the visitor (`ConsentHandler`) before it contacts another
  origin: loading a peer network with a first request and sending it each further one
  (`peer_network`; the dialog shows the request), listing or calling an MCP server's
  tools (`mcp_discovery`, `mcp_call`), or a site action that fetches from a third party
  (`third_party_fetch`, from the action's `contacts`). It also asks before every action
  whose effect is `irreversible` (`action_confirm`). An approval with scope `session` is
  remembered for its origin for the page session and covers every contact kind with that
  origin (spec §5: scoped to the destination origin), never `action_confirm`. While
  the visitor decides, the run's clock is paused.
- Peer policy. `peer_policy.deny_origins` and, in `closed` mode, `allowed_peers` apply
  before consent; a refused origin fails closed with `origin_denied`.
- Peers run here. A peer network runs in the caller's browser on the caller's router;
  the peer never sees the visitor's key. Public files are fetched with
  `credentials: "omit"`, `redirect: "error"` and no referrer. A redirect is an error, so
  a consent is never carried to a new origin.
- Shared actions. The consent dialog for a peer says that its own tools may receive the
  request. After the visitor agrees, the runtime frames the peer's `actions.bridge` page (on
  the peer's own origin only; hidden, sandboxed, and `credentialless` where the browser has
  it) and offers the peer's agents the actions that its manifest lists in `agentTools` and
  its bridge gives to this origin. Only actions with effect `read` that need no window are
  offered; the page's own agents and other peers never get them. A call carries the
  arguments, checked against the action's schema, and an empty `slyData`; `sly_data` in the
  result is dropped, and a result that cannot be written as JSON or is over 100,000
  characters is an error. Loading the network and listing its actions is one remote call,
  and each run is another. What the framed page contacts is up to its site. A bridge that
  fails leaves the peer without those tools, and an agent that names one is told. A network
  that names no website action gives each of its agents every shared one, as the reference
  runtime does.
- Private context. `sly_data` is deny-by-default. It passes to a peer through the
  caller's `allow.to_downstream`, back through the peer front man's `allow.to_upstream`,
  and into the caller through `allow.from_downstream`; each filter emits `sly.filtered`.
  A site action sees only the keys in `slyData.reads` and may set only those in
  `slyData.writes`.
- Coded tools. A network's `class` tools run only when its manifest declares
  `coded_tools.bundle` on the network's own origin and the host passes `codedTools`;
  otherwise the network is rejected before any model call (`unsupported_executable`).
  The bundle is untrusted code: its digest is checked before it runs (W3C SRI matching:
  one or more space-separated digests, and the bundle must match one of the strongest
  algorithm listed; a non-empty `integrity` with no `sha256`, `sha384` or `sha512` digest
  drops the site's coded tools instead of running them unchecked, while an absent, `null`
  or empty one means no check), and it runs in its
  own worker (one per bundle, so one site's code cannot change another's results). The
  worker's CSP blocks network access, module loads other than blob: URLs, and string
  evaluation. What the CSP does not cover the worker removes before tool code loads:
  `navigator` (with its storage, storage buckets and locks), `indexedDB`, `caches`,
  `BroadcastChannel`, the old `webkit` file-system API and blob: URL creation; its message
  handler ignores events the host did not send. The worker gets only the tool's
  arguments: no page, key or `sly_data`. A peer's
  bundle comes from the peer's origin, which the visitor approved when the peer network
  was loaded.
- Unknown outcomes. A non-read action that times out or is aborted has the outcome
  `unknown`. The model is told not to repeat it.
- Limits. `ExecutionLimits` bound depth, agent invocations, remote calls, concurrency,
  elapsed time, steps per agent and history. Defaults are `DEFAULT_LIMITS` in
  [`limits.ts`](../packages/core/src/runtime/limits.ts); `resolveLimits` clamps overrides
  to `MAX_LIMITS`. A call cycle across networks stops with `limit.exceeded` (`cycle`).
  The page gives live-model runs `MAX_LIMITS.maxElapsedMs` and the no-key modes the
  default. Time spent waiting for the visitor's consent is not charged.
- Keys. A BYOK key is sent only to the router's base URL, in the `Authorization` header,
  and is never logged or put in an event (`run.started` carries the router profile
  without `apiKey`).

### Events

`RuntimeEvent` is the only interface the UI reads. Every event has `t` (ms since run
start) and `runId`. Agent-level events carry an `InvocationRef`
(`invocationId`, `parentInvocationId`, `agent`, `network`, `networkOrigin`, `depth`), from
which the UI builds the call graph: a node per `(network, agent)`, an edge per
`tool.called`.

## Verifier domain

Site actions from `createVerifierActions` (effects are published in the manifest's
`actions.effects`) and the coded tools in `verifier-tools.js` (`check_p_value`,
`grim_check`, `check_percentage`, `check_ratio_ci`, pure functions of their arguments).

| Tool | Effect | Does |
| - | - | - |
| `get_paper_outline` | read | Title, DOI, section ids and word counts, code file paths |
| `read_paper_section` | read | One section's text; a section over 12,000 characters comes in parts cut at fixed 12,000-character offsets, so a reader can ask for every part at once and join them exactly (`offset` in; `offset`, `total_chars` and `next_offset` out) |
| `search_paper` | read | IDF-weighted passage search with one sentence of context |
| `check_p_value` | coded tool | Recomputes a p value from a t, F, r, z or chi-square statistic, as statcheck does (Nuijten et al., 2016); flags inconsistency and decision errors. With the Wilks' Λ printed before an F (`wilks_lambda`, and `partial_eta_squared` if printed), a mismatch also says which printed number Λ backs and names the other as `possibleMisprint`, by the same code as the keyless check (`lambdaFit` in `stats.ts`), and leaves significance undecided |
| `grim_check` | coded tool | GRIM test of a reported mean (Brown & Heathers, 2017) |
| `check_percentage` | coded tool | Whether a reported percentage matches count and total |
| `check_ratio_ci` | coded tool | Whether an odds, hazard or risk ratio fits its confidence interval, and p the interval (Altman & Bland, 2011) |
| `read_code_file` | read | One analysis code file, line-numbered; a file whose numbered lines pass 16,000 characters comes in parts of whole lines (`from_line` in; `first_line`, `last_line`, `total_lines`, `next_line` and `part_starts` out, and `line_cut_short` when one line alone is longer and was cut). `part_starts` lists every part's `from_line`, so a reader can ask for the rest in one step. A file that fits comes whole, without these fields |
| `lookup_scholarly_record` | read | OpenAlex record by DOI, or by a title only when a result has the same words (then marked `matched_by: "title"`, and only a retraction is reported, since "not retracted" may be another work's, and only when no unretracted research work shares the title, in which case neither record is reported; flagged records, copies whose title carries the retraction mark and retraction notices count as evidence, letters and editorials count for nothing; a title under six words with no `year` reports no retraction; an optional `year` keeps works from within a year of it). For a DOI's own record that lists references, a second request asks which of them OpenAlex marks as retracted (`references`: `listed`, `retracted_count` and up to 25 `retracted`, or a `note` when OpenAlex did not say). The first three get the date of their retraction notice, as far as it is stated (`retracted_on`: a day, a month or a year, `notice_doi`), when OpenAlex holds one; the rules say "before" or "after this paper came out" only when that and `published` tell, and by the year alone when the notice has no day, since such a date can be that of its volume. Works that OpenAlex marks as retracted but not as pulled are listed apart (`not_pulled`): OpenAlex does so for a paper that a corrected version replaced and for a Cochrane review that went out of date; the paper's own record says the same with `not_pulled: true`, and `withdrawn: true` when it is pulled without being retracted. Both list requests ask for what OpenAlex leaves out by default (`include_pulled`, `corpus=all`). Citing a retracted work can be right, so the rules leave it to the reader and never call it contradicted. After `third_party_fetch` consent for `https://api.openalex.org` |
| `publish_report` | reversible | Publishes the structured report to the page. Each verdict needs at least one evidence string; code cited as `path line N: …` (an attached file and a line in range) and paper text as `<section heading>: quote` become links in the report. The page looks for each linked quote in that section, or within two lines of that code line, and marks one that is not there "quote not found" (`apps/web/src/lib/evidence.ts`); the verdict stays as the agent gave it. A p mismatch from the rules also gets one plain sentence and a question to copy for the authors, both read from the rationale (`apps/web/src/lib/plain.ts`). A contradicted verdict that cites both a code line and a paper quote gets such a question too, made only of the quotations found where they are cited, never of the rationale; it names the repository and commit when the script was fetched from one (`PaperCodeFile.from`). An optional `checks` names the printed numbers a verdict checks, shown under the claim; its status is then only whether those numbers agree, and the page shows supported and contradicted as "numbers agree" and "numbers disagree". The rule-based check sets it on every number verdict except a p printed as 0 that its statistic allows. An opened contradicted verdict shows its two sides next to each other (`apps/web/src/lib/sides.ts`): the printed number and the one the page recomputes itself, only when the paper prints that result and the verdict names the recomputed number, and the cited sentence and code line, only when they stand in the paper and the file letter for letter. Nothing in the tiles is a model's word, and evidence that cannot be shown this way stays in the list below |
| `get_code_comparison_text` | read | The text both readers get: the paper's sentences on methods and results as `S1`, `S2`, …, and the attached code with file letter and line number (`A12`), a star on lines that probably decide something |
| `check_code_rows` | read | Holds a reader's rows against the files and keeps them in `sly_data` (`code_rows_code_to_paper`, `code_rows_paper_to_code`) |
| `report_code_comparison` | reversible | Joins both readings, publishes them as the page's report, below the verdicts `publish_report` showed for the same question, and returns the answer (`final`). It fails when neither reading has a usable row, since no rows is not "no difference" |

### Code compared with the paper

"Does the code do what the paper says?" takes three model requests: the lead's, then the two
readers' at the same time. `code_reader` goes from each code line to the paper, `methods_reader`
from each sentence to the code. Everything else is program code in
[`compare.ts`](../packages/core/src/verifier/compare.ts):

1. `buildPack` numbers the sentences and lines. Introduction, discussion and references are left
   out by their headings. A copied block of code is named instead of printed only when it is equal
   character for character, since a name left unchanged in a copy is a common error.
2. `checkRow` drops ids that do not exist and looks for the words the reader copied. When they
   stand in exactly one other place, the row is moved there; when they stand nowhere, in several
   places or only inside a longer word, or a side that the verdict names is not quoted, it is
   marked uncertain. A quotation put together from several lines holds when each piece stands in
   the cited lines. One of the paper may shorten a sentence (five words or more, in its order) or
   join cited sentences (parts of three words in a row or more), but leave out no negation, no
   term of a formula, and no number when it quotes one next to the gap or after it.
3. `mergeRows` takes the union of both readings; nothing is voted out, and a second description on
   the same place stays unless it quotes the same words and adds nothing. An uncertain description
   is never added to a confirmed one. What one reading calls different and the other the same
   becomes uncertain, unless a confirmed row of that other reading reports it too, and does not
   count as a match. "Not in the paper" or "not in the code" is taken up by a difference about the
   same quoted words; a place or sentence that only the first one names stays listed, or its line
   counts as not compared. A reader can mark a finding as small, when no reported result can change
   by it; it is listed after the others, unless the other reading reports it without that mark.
4. `renderAnswer` and `reportOf` print the findings. Every quoted line and sentence is copied from
   the files, never from the model; the short descriptions are the model's.

| Finding | Report status |
| - | - |
| The code differs from the sentence, no doubt left by the checks (a small one says so) | contradicted |
| A step in the code that the paper does not describe; an unclear or uncertain finding | inconclusive |
| A step in the paper that no code line does | unverifiable |

A reading that gave no usable row, or stopped at the model's output limit, is named in the answer
and in the report's summary, with what can be missing because of it. So are rows that could not be
read. For a step called "not in the paper", both show one sentence that may cover it, when the
other reading paired one with that line or one names the same method; it is a pointer, not evidence.

The checks prove that a quotation and a line number are real, not that the model read them
correctly. The comparison reads the paper's text alone, without tables, figures and supplements, as it
was when it was measured, so differences that only they show are not found.

The statistical functions are tested against closed-form values to 1e-9 relative
(`apps/web/test/p-values.test.mts`) and t-test power against R's `pwr` to four decimals
(`apps/web/test/effect-size.test.mts`); there is no SciPy comparison yet.

The demo paper ([`apps/web/src/demo/paper.ts`](../apps/web/src/demo/paper.ts)) is
fictional and has planted errors. They are the expected results of the verifier and good
test fixtures:

| Claim | Reported | Expected verdict |
| - | - | - |
| C1 | t(58) = 2.10, p = .02 | contradicted: two-tailed p = .040; .02 is the one-tailed value |
| C2 | F(2, 116) = 2.91, p < .05 | contradicted: p = .0585, a decision error |
| C3 | r(58) = -.31, p = .016 | supported |
| C4 | mean age 20.45, n = 30 | contradicted: impossible by GRIM |
| C5 | 41 of 60 (73.2%) | contradicted: 68.3% |
| C6 | two-tailed tests, 2.5 SD exclusion | contradicted: `analysis/main.py` tests one-tailed (line 16) and excludes beyond 2.0 SD (line 8) |
| C7 | causal effect of training | inconclusive: waiting-list control |
| C8 | preregistered | unverifiable: no registry id |

## Web app

### Modes

| Mode | Router | When |
| - | - | - |
| Live | `AnthropicRouter` for Anthropic, `OpenAICompatibleRouter` for the other providers, with the visitor's key; or `OpenAICompatibleRouter` without a key through `apps/free-model` | After the visitor saves a key, or chooses the shared free model for this visit. The model settings are locked while a run lasts, since a run keeps the model it started with |
| Zero-Key Demo | `ScriptedRouter` with the demo script ([`script.ts`](../apps/web/src/demo/script.ts)) | Before a key is saved, on the demo paper. Labelled on screen as a scripted replay: only the model's part is scripted (tool choices and wording, verdicts included); site actions, consent, limits, the partner call, for the effect size sample query the Effect Size MCP server, and for the second-opinion query the check that Replication Desk shares ([`second-opinion.ts`](../apps/web/src/demo/second-opinion.ts)) run for real. The second opinion also works in the rule-based check, for a test result named in the question; beside a multivariate statistic the answer adds what that statistic says about the F (`besideF`). For a paper other than the sample, the page suggests that question for the first printed result whose p does not fit, one that crosses .05 first ([`samples.ts`](../apps/web/src/lib/samples.ts)) |
| Recorded live run | `ScriptedRouter` with the replies in [`recorded-run.json`](../apps/web/src/demo/recorded-run.json) ([`recorded.ts`](../apps/web/src/demo/recorded.ts)), model name `recorded: ` and the live model's | Before a key is saved, on the published paper that comes with it ("With code", or `/?example=code`) while its script is as attached, for the one question it was recorded with; any other question gets the rule-based check. The reply of a reader (`code_reader`, `methods_reader`) is given only to a request with the same SHA-256 hash of messages and tools as the one it answered live, today's date aside, so it is never shown for another paper, question or prompt; a test fails when the readers' prompts, the numbering or the runtime's notes no longer match it. The lead's one step passes the question on to the code check and is not bound to the lead's instructions, which grow with the site's other questions. The model's waits and typing are played 4 times faster; its hidden reasoning is not stored. Checking quotations and lines, joining the two readings and the report run in the page. [How the run was made and chosen](eval/recorded-run.md) |
| Rule-based check | `ScriptedRouter` with the rule policy ([`rules.ts`](../apps/web/src/demo/rules.ts)), model name `rule-based-check` | Before a key is saved, on a pasted or fetched paper or the "Real paper" excerpt (`apps/web/src/demo/real-paper.ts`, three paragraphs of a CC BY 4.0 paper) (a pasted paper may carry up to five attached analysis code files, 100 KB in all, kept in the page; the rules compare them with the paper on two points, below). The four agents run on fixed rules. The extractor reads every section except references through `read_paper_section`, all parts of a long section at once, and finds reported numbers with [`extract.ts`](../packages/core/src/verifier/extract.ts): a narrower form of statcheck's APA test patterns that also reads a p printed as "P", and percentages and means only where the text gives their total or n. It checks at most 40 numbers of the text and 80 of the tables, and the answer and report name the sections of the rest. The verifier recomputes each with the coded tools, sends an eta squared printed right after an F test and a comma (", η²p = .07", not η²G or words in between), at most 8 a run, to `effect_size_checker`, whose rule turn calls `check_eta_squared` on the Effect Size MCP server after the visitor agrees (declined, the item says the check could not run); a value larger than F allows is left to the reader, with the words quoted, when its sentence or the paper names a Welch, Brown–Forsythe or mixed-model F, or when the printed F disagrees with its p and the Wilks' Λ printed before the F gives both the printed p and this eta squared (1 − Λ^(1/s)) for some split of df1 into outcomes × effect df, since the F's own finding then names the F as the number that disagrees, and looks up a DOI printed before the first heading, applying the record only when the record's title is, word for word, the paper's first line or its first two lines together, so a comment, a title quoting another work's, or a cited work whose title extends the paper's does not lend its record. Prose never decides a verdict: a result whose p fits only a one-tailed test is consistent or contradicted only when a one- or two-tailed label is printed right after it ("p = .018 (one-tailed)"), and is otherwise left to the reader with both p values. A reported p above the recomputed range is left to the reader when its sentence or the paper has words that can describe a correction for multiple comparisons (Bonferroni, false discovery rate, Holm's method, Tukey HSD, Dunnett's test, "corrected for multiple comparisons", "p values were adjusted") or, for an F test, a Greenhouse–Geisser or Huynh–Feldt correction; the rationale quotes the words with their sentence and asks the reader whether they describe a correction applied to that p, never saying they do; covariate wording ("adjusted for multiple confounders", "BMI-adjusted p values") does not count; p = .000 is a reporting error, as in statcheck; a failed GRIM test is left to the reader, since the text does not say whether the data are whole numbers. The synthesis publishes the results, and its summary claims only what ran. Attached code is compared with the paper on two points only ([`code-rules.ts`](../apps/web/src/demo/code-rules.ts)): the test direction (K1, a test function called with a one-sided argument against a sentence that says the tests or p values are two-tailed) and the outlier cutoff (K2, a number applied to a z-score or an SD on a line that filters data, against the cutoff in the paper's exclusion sentence); each finding quotes the code line and the sentence, and anything less specific is left to a live model. Design, causal and other code claims are not judged |

A pasted paper's text can come from a PDF: "Open PDF" reads its text layer with pdf.js
([`pdf-text.ts`](../apps/web/src/lib/pdf-text.ts)), loaded only then, with its worker
served from the site (CSP `worker-src 'self'`), and puts the text in the paste box for the
visitor to check; nothing is uploaded.

An open-access paper can also be opened by PMCID or DOI ([`pmc.ts`](../apps/web/src/lib/pmc.ts)).
This is the visitor's own request, not an agent contact, so it has no consent dialog: the
Paste view names the host before the button is pressed. Everything comes from NCBI
E-utilities (`eutils.ncbi.nlm.nih.gov`): a DOI is looked up with esearch, and only a record
whose esummary DOI is the same is taken; the full text comes as JATS XML from efetch. Each
request has `credentials: "omit"`, `redirect: "error"` and no referrer, and a network error,
429 or 5xx is tried up to four more times, 1.5 s apart. [`parseJats`](../packages/core/src/verifier/jats.ts)
keeps the title, journal, year, DOI, license, abstract, body sections and tables, and leaves out
figures, display formulas and references. Each table is a section of its own (`kind: "table"`), one
line per row ([`tables.ts`](../packages/core/src/verifier/tables.ts)): a statistic, its df and its p
are written together only where the table's columns show that they belong to each other, in a form the
extractor reads, and all other values are set apart so that no pattern joins them. The paper's `source.kind` is `fetched`,
and the rule-based check runs on it as on a pasted paper. An article that PubMed Central
does not offer for download, or a DOI that is not there, gets a message, not a paper.
A link to `/?paper=<PMCID or DOI>` opens the Paste view with that identifier and presses the
button once on load; `/real-papers` links each row's paper this way, so a reader can rerun the
rules on it.

A paper's own scripts can be attached from where it says they are. `parseJats` and `parsePlainTextPaper`
collect the GitHub, Zenodo, Figshare and OSF links of the article's paragraphs, references and labelled fields, back
matter included ([`repositories.ts`](../packages/core/src/verifier/repositories.ts)); the words around a
link decide only its place in the list ("own" or mentioned), and the sentence is shown with it. The list is in
`PaperDocument.repositories`, which no agent sees. "Find scripts"
([`repository-scripts.ts`](../apps/web/src/lib/repository-scripts.ts)) is the visitor's own request too, so it has no
consent dialog; the panel names the hosts first. GitHub: the commit of the link's tag, branch or commit, else of the
newest version, and the panel says which and why (two or three API requests of the 60 an hour GitHub gives an address
without an account), then the file tree at that commit;
the picked files come from `raw.githubusercontent.com` at the same commit. Zenodo: the record's own scripts, else the
GitHub release it links to (`isSupplementTo`); archives are not unpacked. OSF lets no other origin read its API
(checked in Chromium 2026-12-26), and Figshare mostly holds data, so for these the panel only gives the link. Each
request omits credentials and referrer, stops after 30 s, and its answer is not used when it ends on another host. The files then
pass the same checks as files from the visitor's disk ([`code-files.ts`](../apps/web/src/lib/code-files.ts)); a Jupyter notebook
becomes a script of its cells, outputs left out, so line numbers are those of the script the page shows. When the paste
box gets another paper's text (`isAnotherPaper`), the scripts attached to the last one are removed, and the page says so. In a random
100 papers that mention one of the four hosts, 35 say their own code or data is on GitHub, and 17 of the first 20 of
those repositories had a script to attach (2026-12-26).

"Check a list of papers" ([`batch.ts`](../apps/web/src/lib/batch.ts), `BatchDialog.tsx`) opens up to
20 papers this way, about one a second for NCBI's limit of three requests a second without a key,
and runs each through the same runtime, network and rules as the page's rule-based check. It
declines every consent request without asking, so it contacts only NCBI: the OpenAlex and MCP
verdicts read "unverifiable". A DOI and a PMCID of the same paper are checked once. The CSV quotes
every cell and prefixes one that starts with `=`, `+`, `-` or `@`, so a spreadsheet does not run
a paper's text as a formula.

The provider is detected from the key's prefix and can be changed in the provider
select:

| Provider | Base URL | Key prefix |
| - | - | - |
| Otari | `https://api.otari.ai/api/v1` (`https://eu.api.otari.ai/api/v1` for `otk_v1_eu_`) | `otk_` |
| OpenAI | `https://api.openai.com/v1` | `sk-proj-`, `sk-` |
| Anthropic | `https://api.anthropic.com/v1` | `sk-ant-` |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `AIza` |
| OpenRouter | `https://openrouter.ai/api/v1` | `sk-or-` |

### Controls the conformance check drives

These marks are part of the contract; renaming them, or hiding the key controls anywhere but the `<details>` below, fails Stage 1.

| Element | Mark | Rule |
| - | - | - |
| API key field | `data-agent-check="key"` | `<input type="password">` inside the first `<details>` of the page, closed at load, whose summary says "Use your own model" (or "Change your model or key"): the check uses a mark only when it shows, so it opens one closed `<details>` whose summary says "model" (or settings, api key, set up, configure, preferences) and finds the field there. No other closed `<details>` with those words may come before it |
| Provider select | none | A `<select>` next to the key field whose options name the providers |
| Save button | `data-agent-check="key-save"` | Text "Save key". No button near it says demo, no key, keyless, skip or reset |
| Message box | `data-agent-check="input"` | `<textarea>`; Enter sends |
| Send button | `data-agent-check="send"` | Text "Send" |

- The final answer is shown with its Markdown (bold, lists, code) as page elements, never as HTML; a word without markup stays in one text node.
- 1.2 s after a run ends with a report, the page unmounts the graph and hides the log column so the
  report gets their room; "Show agents" or a new run brings them back, and a visitor who pressed
  "Show agents" keeps them after later runs too, until they press "Wide report".
- The report shows problems before what holds (`problemsFirst`), whatever order the agents published
  the verdicts in. The first problem starts open, and each other row that is not supported shows the
  start of its rationale.
- Consent is a native `<dialog>` with buttons "Allow once", "Allow this site for this visit" and "No"; an action that cannot be undone has "Allow" and "No".
  Escape means No. Each request starts with the focus on its title, and the second click of a double
  click is ignored, so one click or key never answers two requests.
- After an answer, a row above the message box offers up to two suggested questions not answered yet
  for the open paper (`nextQuestions` in [`samples.ts`](../apps/web/src/lib/samples.ts)): a stopped
  one again, the whole check, then the questions to other sites.
- The key is stored in `localStorage` only (`apv:key:<provider>`), never in a cookie or
  in the page's scripts.

### Local ports

| Server | Command | URL |
| - | - | - |
| Site, dev | `npm run dev` | `http://localhost:5173/` |
| Site, preview of the build | `npm run preview -w @apv/web` | `http://localhost:4173/` |
| Partner site | `npm run dev -w @apv/peer-methods-critic` | `http://localhost:5174/` (without the CSP headers; `wrangler pages dev` above sends them) |

## Conformance

Stage 1 is judged by `conformance/check_site.mjs` in the spec repository:

```sh
node conformance/check_site.mjs http://localhost:5173/ --local-site
```

It needs Chrome 120 or later with its sandbox on. A milestone is done only after this
check passes; record the command and its result in the commit or in
[`docs/GOAL.md`](GOAL.md).

## Work for Codex

- `tests/`: run with `node --test`. Cover at least the validators (every
  `ValidationCode`), `classifyToolRef`, `filterSlyData` (including that a network with no
  allow rule passes no private field), `validateArgs`, the consent gate (an approval of an
  irreversible action is never remembered), the
  `ToolCallAssembler`, the statistics against SciPy values, and one full scripted run of
  the demo (both flows: verification and partner call, with consent approved and
  declined) through `AgentRuntime` with a stub `fetch`.
- `packages/validator-cli`: `apv-validate <site-url>` loads a site the way the runtime
  does, using `fetchPublicJson`, `validateManifest`, `validateLinks`,
  `resolveCodedTools` and `validateNetworkDefinition` from `@apv/core` rather than its
  own rules, prints the issues, and
  exits 0 when there are no errors, 1 when there are, 2 when the site cannot be read.
  `--json` prints `{ site, networks: [{ name, url, issues }], issues }`, or
  `{ site, error }` when the site cannot be read. It cannot check CORS headers or the
  site actions a page registers. A `links.json` the
  runtime ignores (unreadable or invalid) is reported as warnings, and the networks are then
  checked with no links, as `loadSite` leaves them.
- Deployment: static hosting over HTTPS that serves `apps/web/dist` with
  `Access-Control-Allow-Origin: *` on `agent-manifest.json`, `*.network.json`,
  `links.json` and `verifier-tools.js`, the page CSP everywhere but `coded-tool-worker.js`, which gets the worker CSP, and the partner site on a second origin; set `APV_METHODS_CRITIC_URL` to
  the partner's network URL at build time. The host is Cloudflare Pages: each site's
  `public/_headers` sets the CORS and CSP headers there, and each site is its own Pages project
  (so its own `*.pages.dev` origin): `agentic-paper-verifier` and `apv-methods-critic`.
  Deploy the partner first, then the main site built against it:
  `npx wrangler@4.173.1 pages deploy apps/peer-methods-critic/dist --project-name apv-methods-critic --branch main`,
  `APV_METHODS_CRITIC_URL=https://apv-methods-critic.pages.dev/methods_critic npm run build`,
  `npx wrangler@4.173.1 pages deploy apps/web/dist --project-name agentic-paper-verifier --branch main`.
  Builds emit no source maps, which would publish the private repository's source.
  The Effect Size MCP server is a Worker, not a Pages project: `cd apps/mcp-effect-size && npx wrangler@4.173.1 deploy`.
  Its URL is written in `paper_verifier.network.json`. It accepts any http(s) Origin (`allowedOriginHostnames: "*"` with its own check that refuses opaque Origins), since it is a public, stateless calculator with no credentials or user data.
