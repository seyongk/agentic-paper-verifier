# Paper & Pipeline Verifier

An open agentic website whose agents check a research paper against its own numbers, its
public record and its analysis code, in the visitor's browser. Other agentic sites can call
its agents.

Live site: <https://agentic-paper-verifier.pages.dev/>

## Background

The site follows the
[Worldwide Agentic Web MVP specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
and was built for the Open Agentic Web Challenge. It publishes its agent network as JSON and
runs it in the browser with a TypeScript runtime (`packages/core`). The visitor chooses the
model and brings the key. A visitor without one can take a shared free model, limited per day.
The server code is two small Cloudflare Workers: the stateless Effect Size MCP server, whose
tools take only the numbers they are asked to check and whose code stores nothing, and the relay
to the shared free model, which stores the day's request counts, by a hash of the visitor's
network address, and no text.

A Verification Lead plans the check and delegates to four agents:

| Agent | What it does |
| - | - |
| Claim Extractor | Reads the paper and lists the claims that can be checked |
| Evidence & Code Verifier | Recomputes reported test results, ratios against their confidence intervals, GRIM and percentages with sandboxed statistics tools, reads attached analysis code, and looks up on OpenAlex whether the paper, or a work it cites, was retracted |
| Code Checker | Compares all attached analysis code with the paper: one reader goes from the code to the paper and one from the paper to the code, at the same time, and a program checks every line and sentence they cite before it lists the differences |
| Synthesis | Weighs the evidence and publishes a claim-by-claim report on the page |

How well the Code Checker works was measured once, on 12 papers taken after the system was frozen:
with a free model it answered on all 12 in under two minutes, found 23 of 36 differences planted in
the code and marked 3 more as uncertain (together 72%, 95% interval 53-86%), and flagged 6 of 36 steps where paper and code agree. Rules,
result and limits: [`docs/eval/code-vs-methods-v2.md`](docs/eval/code-vs-methods-v2.md).

When a claim rests on an effect size or on statistical power, the Verifier hands it to an
Effect Size Checker. That agent's tools come from an MCP server on another origin
(`https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/mcp`), which checks a reported Cohen's d against its t test, an eta squared against its F test and a
Cramér's V against its chi-square test, and computes a t test's power. The same server offers the
statistics checks (p values, GRIM, percentages, ratios) to other sites and MCP clients at `/statistics/mcp`.

The Lead can also ask Methods Critic, a partner network on our own second site
(<https://apv-methods-critic.pages.dev/>), about the study design; its agent computes the smallest
effect a t test detects with 80% power at the study's sample sizes, with a tool of its own site. And, when the visitor
asks for a second opinion on a printed result, Replication Desk
(<https://replication-desk.pages.dev/>), an agent site of another team. Each site's own
tool runs on that site's page, in a hidden frame, and its agent runs here. The page asks the
visitor before an agent loads a partner network, connects to or calls the MCP server, or
looks up a DOI on OpenAlex.

The site offers five ways to run:

| Paper | Key | What runs |
| - | - | - |
| The sample paper (fictional, with planted errors) | none | A scripted replay of the model's part (tool choices and wording); the tools, consent prompts and limits are real |
| A published paper with its R script ("With code") | none | A recorded live run: a real model's replies to one question, played back word for word, those of its two readers only for the very requests they answered; every check of them runs again in the browser ([how it was made](docs/eval/recorded-run.md)) |
| A pasted paper | none | A rule-based check: reported test results, ratios with their confidence intervals, percentages and means recomputed, an eta squared after an F test checked on the Effect Size MCP server if allowed, and the DOI looked up |
| Any of these papers | OpenAI, Anthropic, Gemini, Otari, OpenRouter or any OpenAI-compatible endpoint | The agents on the visitor's chosen model |
| Any of these papers | none | The agents on the shared free model (NVIDIA Nemotron 3.5 Super on OpenRouter, or Nemotron 3 Ultra while that one is down; the page names the one in use): 44 requests a day for all visitors, 24 for one network address; a comparison of code and Methods usually takes 3 to 5, a check of a whole paper about 18 |

On the paste screen, "Open PDF" reads a PDF's text layer in the browser with Mozilla's pdf.js
(up to 25 MB and 200 pages; a scanned PDF without a text layer gives nothing, and text in
fonts that need external character maps, such as some CJK fonts, may come out empty) and puts the text
in the box to check before use. "Open from PubMed Central" takes a PMCID or DOI and reads an
open-access article's full text as JATS XML: the browser finds a DOI's record and fetches the text
with NCBI E-utilities, each table row by row, leaving out figures and references. Under the title, the page lists the code and data repositories the paper
links to; "Find scripts" lists the scripts of a GitHub repository or a Zenodo record at one commit, and the ones the visitor
picks are attached (up to 5 files and 100 KB; a Jupyter notebook as a script of its cells). "Check a list of papers" does
the same for up to 20 PMCIDs or DOIs, one after another, runs the rule-based check on each with
no model, and lists the mismatches with a CSV to download; it contacts only NCBI, so the
public-record and effect-size checks are skipped.

A pasted paper can carry up to five analysis code files, 100 KB in all (Python, R, Quarto, Stata,
SPSS, SAS, MATLAB, Julia or Stan, or a Jupyter notebook). A live model reads them; the rule-based check looks in them only for a
one-sided test and an outlier cutoff.

## Install

You need Node.js 22.18 or later, which runs the TypeScript sources directly, and npm.

```sh
git clone https://github.com/seyongk/agentic-paper-verifier.git
cd agentic-paper-verifier
npm ci
```

`npm ci` installs the versions in `package-lock.json`. When npm resolves new versions,
`.npmrc` asks it to take only versions published at least three days ago (npm versions that
support `min-release-age`) and to save exact versions.

## Usage

Run the site and the partner site locally:

```sh
npm run dev                                 # http://localhost:5173/
npm run dev -w @apv/peer-methods-critic     # http://localhost:5174/
```

In development, the site's partner slot points at the local partner site.

Type-check and test:

```sh
npm run typecheck
npm test
```

`npm test` runs the tests in `apps/web/test`, which drive whole runs through the runtime, agents and tools. They run without network access or a
browser, using fake `fetch` functions. They cover:

- the scripted demo and the partner call, including consent and peer policy;
- the read-only tools another site shares, over a stand-in for its bridge page;
- the rule-based check on pasted papers;
- the recorded live run against the agents as they are published;
- the comparison of attached code with the paper, from the question to the report, with a fake model;
- the model routers against fake provider APIs;
- the host side of the coded-tool sandbox: integrity checks, rejected imports and one worker
  per bundle.

Build for deployment, naming the partner network the published `links.json` should point to:

```sh
APV_METHODS_CRITIC_URL=https://apv-methods-critic.pages.dev/methods_critic npm run build
```

The build fails without `APV_METHODS_CRITIC_URL`; set it to `none` to publish no partner.
The site is written to `apps/web/dist`. The build also fails when the statistics bundle is out of
date or when `public/_headers` drifts from the page's security policies. The site in
`apps/web/dist` has no source maps. The deployment commands are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Check Stage 1 conformance with the checker in the specification repository. It needs Chrome
120 or later with its sandbox on.

```sh
git clone https://github.com/cognizant-ai-labs/agentic-web.git
cd agentic-web
node conformance/check_site.mjs http://localhost:5173/ --local-site
```

`scripts/interop-sweep.mjs` loads the networks of the sites on the challenge's list
(`agentic_websites.md` in the same repository) with this runtime in a browser, and asks each
site which read-only tools it shares. It runs no agent and no tool. On 30 December 2026, 418 of
429 sites had a network that loads, and 315 shared at least one tool.

The Agent Inspector (top right on the page) opens on an overview read from the published files: the
address another site lists as a tool, what each agent can use and where that runs, and what crosses
to other sites. The files themselves are in the next tabs.

In a browser, `https://agentic-paper-verifier.pages.dev/?check=<network address>` opens the
Agent Inspector with that address filled in; pressing Check validates the site's manifest and
that network with the runtime's rules. The checked address is not fetched until you press Check.

`https://agentic-paper-verifier.pages.dev/?spec-checks` opens the Inspector on "Spec checks" and runs
them at once: section 6 of the specification and two rules of its section 5, against stand-in sites the
page serves itself. No other site is contacted.

Check any agentic site's published files with the runtime's own rules, without a browser:

```sh
node packages/validator-cli/src/cli.ts https://agentic-paper-verifier.pages.dev/
```

`apv-validate` reads `agent-manifest.json`, `links.json` and every network the manifest
lists, prints each issue with its path, and exits 0 when there are no errors, 1 when there
are, and 2 when the site cannot be read. `--json` prints the same report as JSON. A
`links.json` the runtime would ignore is a warning. It does not check CORS headers, which only
a browser enforces.

## Calling it from another agentic site

| What | URL |
| - | - |
| Manifest | <https://agentic-paper-verifier.pages.dev/agent-manifest.json> |
| Network, for a slot in your `links.json` | `https://agentic-paper-verifier.pages.dev/paper_verifier` |

The statistics tools travel with the network, for a caller whose runtime supports coded-tool
bundles. They are coded tools in `verifier-tools.js`, pinned in the manifest by an integrity
hash; this site's runtime refuses a bundle that does not match. Reading a paper, reading code, looking up the public record and publishing a
report are site actions, which work only on this site. A calling site can therefore ask
whether a reported result is consistent, but not have its own paper read.

A browser with [WebMCP](https://developer.chrome.com/docs/ai/webmcp) can use the checks without
any agent site: the page registers `check_paper_text`, `check_open_access_paper` and the four
statistics tools for the browser's own agent. Chrome has it from version 149 behind a flag or an
origin trial. Agents and registries find all of this in
[`llms.txt`](https://agentic-paper-verifier.pages.dev/llms.txt) and
[`.well-known/ard.json`](https://agentic-paper-verifier.pages.dev/.well-known/ard.json).

## Repository layout

| Path | What it holds |
| - | - |
| `packages/core` | `@apv/core`: the browser runtime and the verifier domain (`@apv/core/verifier`). The runtime covers validation, the agent loop, model routers, consent, limits, peer networks and the coded-tool sandbox. |
| `apps/web` | The site: published agent files in `public/`, the React interface in `src/`, tests in `test/` |
| `apps/peer-methods-critic` | The partner site: a second, static agent site on another origin, built on the specification's reference runtime |
| `apps/mcp-effect-size` | The Effect Size MCP server, a Cloudflare Worker on its own origin |
| `apps/free-model` | The relay to the shared free model, a Cloudflare Worker that adds the site's key and limits use per day and visitor |
| `packages/validator-cli` | `apv-validate`, a command-line check of any site's published agent files |
| `scripts/build-coded-tools.mjs` | Builds `verifier-tools.js` and its integrity hash from the statistics code |
| `scripts/eval` | Draws papers with public code, runs one reader of the code comparison on them and scores the stored answers |
| `docs/ARCHITECTURE.md` | The contracts: published files, runtime API, safety rules, modes and deployment |

## Security

- **Keys:** a visitor's key stays in their browser. It is sent only to the model provider they
  chose. Keys are never committed or logged.
- **The page:** a Content Security Policy allows only the site's own scripts in the page.
  Coded-tool bundles, this site's or another site's, run only in the sandboxed worker.
- **Pasted papers:** the text, an opened PDF and any attached code files stay in the page; this
  site does not store them. The model provider receives what the agents read; with the shared free
  model it passes through our Worker, and OpenRouter's free models may keep it, which the page says before the visitor chooses. A partner network runs in this
  page on the same model: its site serves the network's files, and its own tools, where it shares any,
  receive only what the agent asks them. Both, and any other contact from the run, need the visitor's approval. OpenAlex receives the DOI or title after the visitor agrees.
  Opening a paper by PMCID or DOI sends that identifier to NCBI, without cookies
  or a referrer; the text it returns is then handled like a pasted paper.
- **Statistics tools:** they run in a worker that may not fetch anything. The tool code runs
  only when it matches the published integrity hash.
- **Other sites:** a partner network or MCP server that an agent calls is contacted only after
  the visitor agrees, and only if the site's peer policy allows it (this site's policy is
  open). The OpenAlex lookup also asks first. Model requests go to the provider the visitor
  chose, without a prompt. The Agent Inspector's network checker fetches only the address the
  visitor types into it, or one a `?check=` link filled in, and only when the visitor presses Check.

## License

MIT. See [LICENSE](LICENSE).
