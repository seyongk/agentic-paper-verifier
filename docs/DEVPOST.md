# Devpost 제출 설명문

Devpost에서 "Create project"로 제출물을 만드는 사람이 각 칸에 그대로 붙여 넣는다. 코드 블록 안의 영어 본문은 심사위원이 읽는 글이다. 코드 블록 바깥의 한국어는 붙여 넣지 않는다.

## 붙여 넣기 전에 확인할 것

- 규정: 사용자가 2026-12-19 원문으로 확인했다(`docs/GOAL.md`의 "심사가 실제로 보는 것"). 필수 제출물은 사이트 URL과 심사용 접근, 영어 설명, 데모 영상, 스크린샷 1장 이상이다. 제출 양식의 칸 이름은 확인하지 못했다. 이 문서는 Devpost의 표준 프로젝트 양식(프로젝트 이름 60자, 한 줄 소개 200자, About the project, Built with, Try it out 링크, 영상 링크, 이미지)에 맞췄으므로, 칸 이름이 다르면 같은 내용을 해당 칸에 옮긴다.
- 사이트 URL: 심사 일괄 검사는 제출물에서 코드·영상·호스팅 플랫폼 주소가 아닌 첫 URL만 검사한다(규격 리포 `conformance/judging.md`). 사이트 URL을 묻는 칸과 Try it out 링크 모두 `https://agentic-paper-verifier.pages.dev/`를 맨 앞에 둔다.
- 챌린지 추가 질문(개요 페이지, Otari를 쓰는 프로젝트): Otari 계정 이메일과, Otari를 쓰며 겪은 문제 하나와 개선 제안. 이메일은 사용자가 넣는다. 문제와 제안은 아래 "Otari feedback" 초안을 쓰거나 사용자가 겪은 다른 문제로 바꾼다.
- 트랙: 규정에 트랙이나 부문이 없다(상은 1·2·3등과 직원상).
- 코드 링크: 규정은 코드 저장소를 요구하지 않는다. 리포가 비공개라 본문에 코드 링크를 넣지 않았다. 공개 여부와 라이선스는 사용자가 정한다. 공개하면 Try it out 링크의 사이트 URL 뒤에 리포 주소를 더한다.
- 영상 링크: `docs/DEMO.md`대로 녹화해 YouTube에 공개로 올린 뒤 넣는다.
- 실제 모델 확인: 2026-12-21 무료 OpenRouter 모델(`nvidia/nemotron-3.5-super-vl:free`)로 공개 사이트에서 예제 논문을 끝까지 돌린 결과를 성과와 What it does에 적었다(`docs/GOAL.md` 진행 상태의 "실제 모델 완주"). Otari 키는 잔액 $0.00이라 쓰지 못했다. 실제 공개 논문을 실제 모델로 돌린 결과는 아직 없다.

## Project name

```text
Paper & Pipeline Verifier
```

## Elevator pitch

200자 제한 안이다(공백 포함 191자).

```text
Agents in your browser check a paper against itself: they recompute its statistics and compare its analysis code with its Methods. On 40 unseen papers, our rules found 11 mismatched p values.
```

## About the project

Devpost 본문은 Markdown을 지원한다. 아래 블록 전체를 붙여 넣는다.

```markdown
## In short

- **The problem:** in eight major psychology journals from 1985 to 2013, half of the papers that used significance tests printed at least one p value that does not match its own test statistic (Nuijten et al., 2016).
- **What it does:** agents running in your browser recompute a paper's statistics, compare its attached analysis code with its Methods section and check its public record. Verdicts link to the code line or passage they cite.
- **What it found on papers it had never seen:** on 40 open-access papers from 2025 that we did not use to build it, its rules, run without a model, found 11 printed p values that do not match their own test statistics, in 4 papers; three of them change significance at .05. We read each one: all 11 are mismatches as printed. The list, with DOIs: agentic-paper-verifier.pages.dev/real-papers.
- **What sets it apart:** statistics checkers stop at the numbers. These agents also ask whether the code did what the Methods section says, and other agentic sites can call the checks.
- **Try it with no key:** open agentic-paper-verifier.pages.dev and press "Verify the key claims of this paper" on the fictional sample; press "Real paper" to run the rule-based check on three paragraphs of one of the 40 published papers (CC BY 4.0), where it finds both mismatches, one of which changes significance; or paste your own paper.

## Inspiration

In eight major psychology journals from 1985 to 2013, half of the papers that used significance tests reported at least one p value that does not match its own test statistic, and one in eight has an error that may change the conclusion (Nuijten et al., 2016, *Behavior Research Methods*). Tools like statcheck catch such numbers, but they cannot ask whether the code did what the Methods section says. We wanted agents that recompute the numbers, read the code, show their evidence, and can be used by any other site on the open agentic web.

## What it does

Paper & Pipeline Verifier checks the claims of a research paper against the paper's own numbers, its public record and, when the code is attached, its analysis code. It is for reviewers, editors and readers who want the arithmetic checked before they trust a result. Run without a model on 40 open-access papers it had never seen, its rule-based check found 11 printed p values that do not match their own test statistics; run with a free live model on our sample paper, the agents found all five planted problems, though the model also supported the causal and preregistration claims, which our scripted demo leaves open.

- **Agents divide the work.** A lead agent delegates to three agents. Claim Extractor reads the paper and lists its checkable claims, Evidence & Code Verifier tests them, and Synthesis writes a claim-by-claim report with one verdict per claim: supported, contradicted, inconclusive or unverifiable.
- **Statistics are recomputed, not trusted.** The verifier recomputes p values from t, F, r, z and chi-square statistics (the statcheck method), tests reported means with GRIM, checks percentages against their counts, compares the analysis code with what the Methods section says, and looks the paper up in OpenAlex, including whether it was retracted. For effect sizes and power, a helper agent calls an MCP server we run on another origin. It checks a Cohen's d, an eta squared and a Cramér's V against their test statistics, allowing for rounding and the common alternative formulas, and computes a t test's power; the fifth sample question runs it without a key.
- **Evidence you can follow.** Verdicts cite their evidence. Evidence that names a code line or a section is a link: click it and the paper scrolls to that line or section. In the Zero-Key Demo on the sample paper (fictional, with planted errors), five of eight claims are contradicted. The headline p = .02 is the one-tailed value: line 16 of the analysis script runs a one-tailed test, while the Methods section says two-tailed.
- **Composition both ways.** For design questions the lead calls Methods Critic, a second agent website we built on another origin; its network loads into your browser only after you agree. Other sites can list our network as a tool: our network definition passes the specification's conformance check, and our statistics checks ship as a coded-tool bundle that follows the reference runtime's calling convention and runs in the caller's browser. The Agent Inspector simulates such a caller; no other team's site calls it yet.
- **Every step on one screen.** Paper, live agent graph and conversation sit side by side in a 16:9 layout, and a streaming activity log shows each agent, tool call, consent answer and limit. Consent dialogs name each destination; reports open claim by claim; light and dark themes.
- **Inspect any site.** The Agent Inspector shows the JSON files we publish with their validation, and checks any agent network on the web with our runtime's rules. Its §6 checks tab goes through the specification's interoperability items and runs the checks it can in the page.
- **No key needed to try it.** On the sample paper, the Zero-Key Demo replays only the model's part from a script (which tools to call, and the wording of each finding and verdict) while the tools, consent prompts and limits run for real and the partner site's network is really loaded from its own origin (its answer is replayed too), and the page says so. A pasted paper or an opened PDF (read in your browser with pdf.js, never uploaded) gets a labelled rule-based check: it recomputes the test results, percentages and means it finds in standard reporting formats, checks eta squared values printed right after an F test on our MCP server if you allow it, and looks up a printed DOI. With your own key (Otari, OpenAI, Anthropic, Gemini or OpenRouter; we have run it end to end with OpenRouter), a live model checks a pasted paper and the analysis code you attach (Python, R, Stata and other languages), also read only in your browser. The key stays in your browser and goes only to the provider you pick, which also receives what the agents read.

## How we built it

- **On the Worldwide Agentic Web MVP Profile 0.3.** The site publishes `agent-manifest.json`, a network definition in the Neuro SAN data model (§2), `links.json` and a coded-tool bundle, all readable from other origins (§3.3). It passes the specification's Stage 1 conformance check at its public URL. We ran the check without a model key, so its one step that calls a real model (P2) reports INFO instead of running.
- **Our own TypeScript browser runtime.** It validates every network before any model call and enforces depth, step and remote-call limits (§3.1). It loads peer sites only after the visitor agrees (§3.2), fetching their files without credentials or referrer (§3.4). It does not follow redirects for those files, so a peer's files must be served at the addresses it publishes: §3.2 follows ordinary redirects, but §5 treats a redirect to another origin as a new destination that needs consent, and we refuse rather than ask again. It runs agent loops with streaming and parallel tool calls through an OpenAI-compatible router or a native Anthropic router (§4), and keeps private context (`sly_data`) from other networks unless a rule names the field (§5).
- **Sandboxed code from other sites (§5).** A coded-tool bundle is checked against its Subresource Integrity digest when its site publishes one (ours does); a declared digest we cannot check blocks it. Each bundle runs in its own module Web Worker whose Content-Security-Policy blocks network access and code generation, with storage and messaging APIs removed before the tool code loads. Our own bundle follows the reference runtime's calling convention.
- **Static site, one small MCP server.** React 19, Vite, Tailwind CSS and React Flow, hosted on Cloudflare Pages. Our only server code is the Effect Size MCP server, a stateless Cloudflare Worker built with the official MCP SDK; its tools take only the numbers they are asked to check, our code stores nothing, and no server of ours ever sees a key.
- **Checked numbers.** Our tests check the p value functions against closed-form results (t with 1, 2 and 4 df, F with 2 numerator df, chi-square with 2 and 4 df, normal quantiles) to within 1e-9, and the power function against R's pwr package.

## Challenges we ran into

- **Running a stranger's code.** Our first sandbox shared one worker between sites, so one site's code could change another's verdicts. Each bundle now gets its own worker, and we closed the storage and code-generation paths that the CSP alone leaves open.
- **Working with sites we did not write.** Our validator first rejected 10 of the sites listed in the specification's repository, because they write fields whose shape the specification leaves open in their own way. It now reads such a shape in the strictest safe way and warns. On our run of 2026-12-20 over the 198 sites then listed, 195 publish a manifest we could read and our validator accepts 193 of them. The other two list a network file that returns 404 or an MCP tool without a server URL, and the specification's own checker fails both.
- **Keeping a keyless demo honest.** Only the model's part is scripted: which tool to call and how to word each finding. The checks themselves (recomputed p values, GRIM, percentages, code lines) come from the real tools, the scripted wording restates them, and the page labels the replay.
- **Never passing on half an answer.** A model turn cut off at the output or context-window limit now fails that agent instead of handing truncated findings to the agent that asked.

## Accomplishments that we're proud of

- Verdicts a reader can check, with evidence down to the line of code.
- A live model, end to end: on 2026-12-21 a free model (NVIDIA Nemotron 3.5 Super through OpenRouter, with our own key) ran the four agents on the sample paper on the public site in 265 seconds. It read the paper and the analysis code through the site actions, recomputed numbers with the sandboxed statistics tools, queried OpenAlex after consent, and published a 10-claim report that finds all five planted problems (the wrong percentage, the impossible mean age, the p value halved by a one-tailed test, the non-significant F test and the code's exclusion rule). It also supported the paper's causal and preregistration claims, which the scripted demo leaves open: a live model's verdicts still need the reader's eye.
- Mismatches in real papers, found without a model (the list, with DOIs: https://agentic-paper-verifier.pages.dev/real-papers). A mismatch means the printed p value and its test statistic disagree; it does not say which of the two is wrong, or that the conclusion is.
  - **40 papers we never used to build the rules**, drawn at random (seed 20261221) from the first 200 hits of a PubMed Central search for 2025 open-access papers mentioning a t test or ANOVA in four journals (Frontiers in Psychology, PLOS ONE, Royal Society Open Science, BMC Psychology). The rules recomputed 75 test results in 11 of them and found 11 mismatches in 4 papers; we read each, and all 11 are mismatches as printed. Three change significance at .05, such as F(4, 436) = 2.304 printed with p = .049, where the statistic gives p = .058. statcheck 1.6.1, the standard tool for this check, flags 7 of the 11; the other 4 are χ² values written with a superscript two, which it does not read.
  - **34 papers from ten journals that we used to develop the rules.** The rules recomputed 229 test results in 23 of them (the other 11 print no degrees of freedom) and found 6 mismatches, such as χ²(2) = 8.63 printed with p < .001, where the statistic gives p = .013. statcheck, which reads some formats ours skips and the reverse, extracts 281 results from the same texts and flags 20: our six, plus results our rules leave to the reader with a reason (a named multiple-comparison correction, or a fit with a one-tailed test), one mixed-model F test past our limit of 40 numbers a paper (the report says when it stops), and three it misreads, such as a decimal comma (z = 1,20).
  - Results printed in a paper that names a multiple-comparison correction are left to the reader rather than called errors: 19 in the 40 papers and 8 in the 34.
  - The Effect Size MCP server checked 33 eta squared values in the 34 papers: 31 agree with their F test and 2 are left to the reader, as rounding could explain them.
- An agent network built for both directions: it calls a partner site on another origin with consent and private-context rules at each hop, and publishes files that pass the specification's conformance check, so other sites can call it.
- Peer code that runs in its own Web Worker, under a Content-Security-Policy that blocks network access, with storage and messaging APIs removed, so it cannot reach the internet, the page or the visitor's key.

## What we learned

The hard part of an open agentic web is the boundary between sites: what may cross it (a question, a filtered slice of private context, a sandboxed bundle) and what never does (the visitor's key, cookies, the page itself). Building those rules into the runtime, and showing them on screen, mattered more than any prompt.

## What's next for Paper & Pipeline Verifier

- Analysis code fetched from a paper's repository, so code checks need no files attached by hand.
- More checks: degrees of freedom against sample sizes.
```

## Built with

Devpost의 Built with 칸에 하나씩 넣는다.

```text
typescript, react, vite, tailwindcss, react-flow, pdf.js, model-context-protocol, web-workers, subresource-integrity, content-security-policy, cloudflare-pages, cloudflare-workers, openalex, otari, openai, anthropic, gemini, openrouter
```

## Try it out

순서를 지킨다. 첫 줄이 심사 일괄 검사 대상이다.

```text
https://agentic-paper-verifier.pages.dev/
https://apv-methods-critic.pages.dev/
https://github.com/seyongk/agentic-paper-verifier
```

## Tools we built and shared

Additional info 단계의 선택 칸 두 개(직접 만들어 공개한 도구·서비스의 URL과 설명)에 넣는다. 규정은 이 칸을 선택이지만 권장으로 두고, 잠재 영향 기준이 이를 본다. URL 칸이 하나만 받으면 첫 줄만 넣는다.

```text
https://agentic-paper-verifier.pages.dev/paper_verifier.network.json
https://apv-methods-critic.pages.dev/
https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/mcp
```

```text
Two agent websites and an MCP server other agentic sites can use, all public and readable from any origin. (1) Our network, paper_verifier: another site can list it as a tool, and in a runtime that supports the specification's optional coded-tool bundles (ours does), its statistics checks then run in that site's visitor's browser (the effect-size check calls our MCP server). Outside our page there is no paper or code to read, so it checks the statistics the caller sends: check_p_value recomputes a p value from a reported t, F, r, z or chi-square statistic (the statcheck method), grim_check tests whether a reported mean of integer data is possible for its sample size, and check_percentage checks a percentage against its count and total. Those checks are a coded-tool bundle (verifier-tools.js) published with a Subresource Integrity digest, so the caller's runtime can confirm what it runs. (2) Methods Critic, a second agent website whose one-agent network reviews a described study design for threats to validity; any site can link it as a partner. (3) The Effect Size MCP server (Streamable HTTP, no sign-in): check_effect_size says whether a reported Cohen's d agrees with its t test and group sizes, allowing for rounding, Hedges' g, the 2t/√df formula and Welch's t; check_eta_squared checks a partial eta squared against its ANOVA F test, allowing for rounding and corrected (fractional) df, and calls a smaller reported value unclear rather than wrong, since eta squared and generalized eta squared are never larger; check_cramers_v checks a Cramér's V or phi against its Pearson chi-square test, table size and N, allowing for Cohen's w, bias-corrected V and Yates' correction; and power_t_test gives a t test's power and the sample size for 80% power, matching R's pwr package to four decimals for Cohen's (1988) 80%-power cases, d = 0.5 with 64 per group and d = 0.8 with 26 per group. (4) A network checker anyone can link to: https://agentic-paper-verifier.pages.dev/?check=<network address> opens our Agent Inspector with that address filled in, and one click fetches the site's manifest, links file and network definition and validates them with the rules our runtime applies before a run. We ran those rules over the 198 sites listed in the specification's repository on 2026-12-20 (see Challenges).
```

## Otari feedback

개요 페이지의 "a problem you faced when using Otari and how it could improve" 질문에 넣는 초안이다. 2026-12-19에 새로 만든 키의 첫 요청이 HTTP 402로 거절된 일에 근거한다. 잔액을 채운 뒤 다른 문제를 겪으면 그것으로 바꾼다.

```text
Our first request with a newly created key failed with HTTP 402 "Insufficient funds ($0.00)", so the specification's conformance checker could not make its real-model request. A small trial credit for new keys, or a note at key creation that the balance starts at zero, would make a developer's first test call either work or fail for a reason they already know.
```

## Image gallery

[`docs/devpost/`](devpost/)의 이미지를 번호 순서대로 올리고, 각 이미지의 캡션 칸에 아래 영어 문장을 넣는다. 모두 Devpost 권장 비율 3:2(1920x1280)로 키 없이 찍은 PNG다(1-6, 8, 10은 2026-12-21 12:50 KST 공개 사이트, 7은 2026-12-20 배포한 것과 같은 빌드를 로컬에서, 9는 2026-12-20). 장당 약 0.6 MB로 권장 한도 5 MB 이하다. 실제 모델 화면 `11-live-model.png`는 OpenAlex 제목 검색이 다른 논문을 찾은 줄과 서식 기호가 그대로 보여 2026-12-21에 목록에서 뺐다(고친 뒤 다시 찍는다). 필수 칸 "Screenshot of your website"에는 `1-evidence-code-line.png`를 올린다(논문, 에이전트 그래프, 활동 로그, 보고서가 한 화면에 모두 보인다).

| 파일 | 캡션 |
| - | - |
| `1-evidence-code-line.png` | `On the fictional sample paper with planted errors, clicking a code citation in the report jumps to that line: line 16 runs a one-tailed test, while the Methods section says two-tailed.` |
| `2-consent.png` | `Before a tool contacts a third-party service, the page asks and names the destination: here the OpenAlex lookup of the paper's public record.` |
| `3-partner-site.png` | `The lead asks Methods Critic, an agent website on another origin; its network was loaded into this browser only after the visitor agreed, and in this demo its answer is replayed.` |
| `4-published-network.png` | `The Agent Inspector shows the network definition the site publishes, validated, with its cross-origin header.` |
| `5-called-by-another-site.png` | `A call simulated from the Agent Inspector: a pretend site (caller.example) uses our network as a tool, and our statistics check, a sandboxed coded tool, recomputes the p value in the visitor's browser.` |
| `6-report-dark.png` | `Dark theme: the claim-by-claim report, with the Methods passage a verdict cites highlighted in the paper.` |
| `7-section6-checks.png` | `The Agent Inspector's §6 checks tab lists the specification's interoperability items and runs six checks in the page against stand-in sites it serves itself; all six pass, including that the visitor's key never reaches a partner site.` |
| `8-effect-size-mcp.png` | `Without a key, the fifth sample question sends an effect size check to our MCP server on another origin after three consent prompts; the answer quotes the server's results (d = 0.541–0.544 for t(58) = 2.10, 53.9% power).` |
| `9-pdf-input.png` | `Open PDF reads a paper's text layer in the browser with pdf.js and fills the paste box to check before use; nothing is uploaded. Here the fictional sample paper, saved as a PDF.` |
| `10-rule-check-pasted.png` | `Without a key, a pasted paper gets a labelled rule-based check: its reported p values are recomputed in the browser, and each eta squared printed after an F test is checked on our MCP server after consent. Here a short made-up paste; one eta squared does not fit its F test.` |
