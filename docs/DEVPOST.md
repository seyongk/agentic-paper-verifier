# Devpost 제출 설명문

Devpost에서 "Create project"로 제출물을 만드는 사람이 각 칸에 그대로 붙여 넣는다. 코드 블록 안의 영어 본문은 심사위원이 읽는 글이다. 코드 블록 바깥의 한국어는 붙여 넣지 않는다.

## 붙여 넣기 전에 확인할 것

- 규정: 사용자가 2026-12-19 원문으로 확인했다(`docs/GOAL.md`의 "심사가 실제로 보는 것"). 필수 제출물은 사이트 URL과 심사용 접근, 영어 설명, 데모 영상, 스크린샷 1장 이상이다. 제출 양식의 칸 이름은 확인하지 못했다. 이 문서는 Devpost의 표준 프로젝트 양식(프로젝트 이름 60자, 한 줄 소개 200자, About the project, Built with, Try it out 링크, 영상 링크, 이미지)에 맞췄으므로, 칸 이름이 다르면 같은 내용을 해당 칸에 옮긴다.
- 사이트 URL: 심사 일괄 검사는 제출물에서 코드·영상·호스팅 플랫폼 주소가 아닌 첫 URL만 검사한다(규격 리포 `conformance/judging.md`). 사이트 URL을 묻는 칸과 Try it out 링크 모두 `https://agentic-paper-verifier.pages.dev/`를 맨 앞에 둔다.
- 챌린지 추가 질문(개요 페이지, Otari를 쓰는 프로젝트): Otari 계정 이메일과, Otari를 쓰며 겪은 문제 하나와 개선 제안. 이메일은 사용자가 넣는다. 문제와 제안은 아래 "Otari feedback" 초안을 쓰거나 사용자가 겪은 다른 문제로 바꾼다.
- 트랙: 규정에 트랙이나 부문이 없다(상은 1·2·3등과 직원상).
- 코드 링크: 사용자가 2026-12-21 공개·MIT를 정했고 Try it out에 리포 주소를 넣었다. 제출 전에 리포가 실제로 공개로 바뀌었는지 확인한다(비공개면 그 링크는 심사위원에게 404다).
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
- **What it does:** agents in your browser recompute a paper's statistics, compare its analysis code with its Methods section and check its public record. Evidence that names a code line or section links to it.
- **What it found:** on 40 open-access papers from 2025, held out while we built the rules that counted these mismatches, its rules, run without a model, found 11 printed p values that do not match their own test statistics, in 4 papers. For 3 the recomputed p crosses .05: two study results, and one model-fit test. For one study result the Wilks' Λ printed beside the F suggests the F is the misprint. We read each one in its paper. The list, with DOIs: agentic-paper-verifier.pages.dev/real-papers, where each row reopens its paper in the checker so anyone can rerun the rules on it.
- **What sets it apart:** statcheck and GRIM tools check numbers; these agents also read the code and ask whether it did what the Methods say. The rules are tested on held-out papers, with DOIs and a statcheck comparison. Sites on a runtime that supports coded-tool bundles (the specification's reference runtime does) can call the statistics checks, while our agents call a partner site and an MCP server only with the visitor's consent.
- **Try it with no key:** press "Real paper" for three paragraphs of one of the 40 published papers (CC BY 4.0). The check finds its mismatches and, from the Wilks' Λ printed beside one, points to the F as the likely misprint. Or press "Sample" for a fictional paper with planted errors and attached code.

## Inspiration

Tools like statcheck catch a p value that disagrees with its statistic, but they cannot ask whether the analysis code did what the Methods section says. We wanted agents that recompute the numbers, read the code, show their evidence, and that any other site on the open agentic web can use.

## What it does

It is for reviewers, editors and readers who want a paper's arithmetic and code checked before they trust a result.

- **Agents divide the work.** A lead agent delegates to Claim Extractor (lists checkable claims), Evidence & Code Verifier (tests them) and Synthesis (writes one verdict per claim: supported, contradicted, inconclusive or unverifiable). A verdict on printed numbers reads "numbers agree" or "numbers disagree", since a claim can hold while its printed numbers do not.
- **Statistics are recomputed, not trusted.** p values from t, F, r, z and chi-square statistics (the statcheck method), means by GRIM, percentages against their counts, and the paper's OpenAlex record, retractions included. A helper agent sends effect sizes to an MCP server we run on another origin: it checks Cohen's d, eta squared and Cramér's V against their tests, and gives the smallest effect a t test's sample detects with 80% power.
- **Evidence you can follow.** Click a cited code line or section and the paper scrolls to it. If a model quotes a passage that is not in the place it cites, the page marks it "quote not found". On the sample paper the headline p = .02 is the one-tailed value: line 16 of its script runs a one-tailed test, while the Methods section says two-tailed.
- **Composition both ways.** For design questions the lead calls Methods Critic, a second agent website we built on another origin; its network loads only after you agree. Other sites can list our network as a tool, and its statistics checks then run in their visitor's browser as a sandboxed coded-tool bundle. Try it on [Reviewer Desk](https://apv-methods-critic.pages.dev/caller/), a demo page on another origin that runs the specification's reference runtime, unmodified, instead of ours.
- **Every step on one screen.** Paper, live agent graph and conversation side by side, a streaming activity log, consent dialogs that name each destination an agent contacts, light and dark themes. The Agent Inspector shows our published JSON with its validation, checks any network on the web, and goes through the specification's §6 interoperability items, running the checks it can in the page.
- **Three ways to run.** The Zero-Key Demo replays only the model's part on the sample paper, while tools, consent prompts and limits run for real. Any other paper, pasted, opened as a PDF, or opened by PMCID or DOI from PubMed Central's open-access full text, gets a labelled rule-based check with no model; "Check a list of papers" runs it on up to 20 open-access papers at once and exports the mismatches as CSV. With your own key (Otari, OpenAI, Anthropic, Gemini or OpenRouter; we have run it end to end with OpenRouter), a live model checks the paper and the code you attach. The key stays in your browser and goes only to that provider, which also receives what the agents read.

## How we built it

- **On the Worldwide Agentic Web MVP Profile 0.3.** The site publishes `agent-manifest.json`, a Neuro SAN network definition (§2), `links.json` and a coded-tool bundle, all readable cross-origin (§3.3), and passes the specification's Stage 1 conformance check at its public URL.
- **Our own TypeScript browser runtime.** It validates every network before any model call, enforces depth, step and remote-call limits (§3.1), loads peer sites only after consent and without credentials or referrer (§3.2, §3.4), streams agent loops with parallel tool calls through OpenAI-compatible or Anthropic routers (§4), and keeps private context (`sly_data`) from other networks unless a rule names the field (§5).
- **Sandboxed code from other sites (§5).** A coded-tool bundle is checked against its Subresource Integrity digest when its site publishes one (ours does), then runs in its own module Web Worker whose Content-Security-Policy blocks network access and code generation, with storage and messaging APIs removed first.
- **Static site, one small MCP server.** React 19, Vite, Tailwind CSS and React Flow on Cloudflare Pages. Our only server code is the stateless Effect Size MCP server, a Cloudflare Worker built with the official MCP SDK; it stores nothing and never sees a key.
- **Checked numbers.** Tests hold the p value functions to closed-form results within 1e-9, and power and sensitivity to R's pwr package.

## Challenges we ran into

- **Running a stranger's code.** Our first sandbox shared one worker between sites, so one site's code could change another's verdicts. Each bundle now gets its own worker, and we closed the storage and code-generation paths a CSP alone leaves open.
- **Working with sites we did not write.** Our validator first rejected 10 sites listed in the specification's repository that fill open-ended fields their own way. It now reads them in the strictest safe way and warns. On 2026-12-20, 195 of the 198 listed sites served a readable manifest; it accepted 193, and the specification's own checker fails the other two.
- **Saying which number is wrong.** A recomputed p shows that printed numbers disagree, not which one is the typo. Where a sentence also prints the Wilks' Λ an F was converted from, the check recomputes F from it and points to the number that disagrees; otherwise it leaves that to the reader.

## Accomplishments that we're proud of

- **Held-out results on real papers.** 40 papers drawn at random (seed 20261221) from the first 200 PubMed Central hits for 2025 open-access papers mentioning a t test or ANOVA in Frontiers in Psychology, PLOS ONE, Royal Society Open Science and BMC Psychology: 75 test results recomputed in 11 papers, 11 mismatches in 4. We read each in its paper: as printed, each p disagrees with its statistic. Three of them, in one paper, are hierarchical regression steps whose printed p is consistent, allowing for the rounding of R², with the test of the R² change rather than with the printed F; none of the three changes significance. The 11 were counted with the rules as they stood before the run (commit 814e7e2); the Wilks' Λ check below, which names the likely misprinted number, was added afterwards, after we saw that paper, and changes no count. Three change significance at .05 when recomputed from the printed statistic, such as t(149) = 1.301 printed with p = .044, where the statistic gives p = .195; in another, the Wilks' Λ printed beside the F suggests the F, not the p, is the misprint; the third is a model-fit χ² from a factor analysis, so what changes is whether the exact-fit test rejects the model. statcheck 1.6.1 flags 7 of the 11; the other 4 are χ² values with a superscript two, which it does not read.
- **The papers we built it on.** On 34 development papers from ten journals the rules recomputed 229 results in 23 of them (the others print no degrees of freedom) and found 6 mismatches. statcheck, which reads some formats ours skips and the reverse, extracts 281 results and flags 20: our 6; 10 our rules leave to the reader with a reason (8 in papers that name a multiple-comparison correction, 2 that fit a one-tailed test); 1 past our 40-number limit; and 3 it misreads, such as a decimal comma. The MCP server agreed with 31 of 33 eta squared values; for the other 2 rounding could explain the gap, so it leaves them to the reader.
- **A live model, end to end.** On 2026-12-21 a free model (NVIDIA Nemotron 3.5 Super via OpenRouter) ran all four agents on the sample paper on the public site in 265 seconds; in that one run it found all five planted problems (see Limits for what it got wrong).
- **A boundary that holds.** Peer code runs sandboxed, the visitor's key goes only to the chosen provider, and partner sites load only after the visitor agrees.

## Limits

- On the sample paper the model's part is a scripted replay, and so is Methods Critic's answer; the page labels both. Reviewer Desk, the page that calls our network from another origin, is ours, and its model is a script: no other team's site calls our network yet.
- The rule-based check reads standard reporting formats only. A mismatch says printed numbers disagree, not which one is wrong or that the conclusion is. Results in a paper that names a multiple-comparison correction are left to the reader (19 in the 40 held-out papers, 8 in the 34).
- A live model's verdicts need the reader's eye: in the run above it also supported the paper's causal and preregistration claims, which the scripted demo leaves open.
- We ran the conformance check without a model key, so its one step that calls a real model (P2) reported INFO instead of running.
- The runtime does not follow redirects for a peer's files: §3.2 allows ordinary redirects, but §5 treats a cross-origin redirect as a new destination, so a peer must serve its files at the addresses it publishes.

## What we learned

The hard part of an open agentic web is the boundary between sites: what may cross it (a question, a filtered slice of private context, a sandboxed bundle) and what never does (the visitor's key, cookies, the page itself). Building those rules into the runtime, and showing them on screen, mattered more than any prompt.

## What's next for Paper & Pipeline Verifier

- A live-model comparison of code and Methods on published papers that share their scripts: we have collected 13 such papers with OSF code.
- Analysis code fetched from a paper's repository, so code checks need no files attached by hand.
- More checks: degrees of freedom against sample sizes, and χ² recomputed from printed counts.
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
Two agent websites and an MCP server other agentic sites can use, all public and readable from any origin. (1) Our network, paper_verifier: another site can list it as a tool, and in a runtime that supports the specification's optional coded-tool bundles (ours and the specification's reference runtime do), its statistics checks then run in that site's visitor's browser (the effect-size check calls our MCP server). Outside our page there is no paper or code to read, so it checks the statistics the caller sends: check_p_value recomputes a p value from a reported t, F, r, z or chi-square statistic (the statcheck method), grim_check tests whether a reported mean of integer data is possible for its sample size, and check_percentage checks a percentage against its count and total. Those checks are a coded-tool bundle (verifier-tools.js) published with a Subresource Integrity digest, so the caller's runtime can confirm what it runs. (2) Methods Critic, a second agent website whose one-agent network reviews a described study design for threats to validity; any site can link it as a partner. (3) The Effect Size MCP server (Streamable HTTP, no sign-in): check_effect_size says whether a reported Cohen's d agrees with its t test and group sizes, allowing for rounding, Hedges' g, the 2t/√df formula and Welch's t; check_eta_squared checks a partial eta squared against its ANOVA F test, allowing for rounding and corrected (fractional) df, and calls a smaller reported value unclear rather than wrong, since eta squared and generalized eta squared are never larger; check_cramers_v checks a Cramér's V or phi against its Pearson chi-square test, table size and N, allowing for Cohen's w, bias-corrected V and Yates' correction; and power_t_test gives the smallest d a t test's sample sizes detect with 80% power (its sensitivity, which unlike power at the observed effect does not just restate the p value), the power for a given d and the sample size for 80% power, matching R's pwr package to four decimals for Cohen's (1988) 80%-power cases, d = 0.5 with 64 per group and d = 0.8 with 26 per group. (4) A network checker anyone can link to: https://agentic-paper-verifier.pages.dev/?check=<network address> opens our Agent Inspector with that address filled in, and one click fetches the site's manifest, links file and network definition and validates them with the rules our runtime applies before a run. We ran those rules over the 198 sites listed in the specification's repository on 2026-12-20 (see Challenges).
```

## Otari feedback

개요 페이지의 "a problem you faced when using Otari and how it could improve" 질문에 넣는 초안이다. 2026-12-19에 새로 만든 키의 첫 요청이 HTTP 402로 거절된 일에 근거한다. 잔액을 채운 뒤 다른 문제를 겪으면 그것으로 바꾼다.

```text
Our first request with a newly created key failed with HTTP 402 "Insufficient funds ($0.00)", so the specification's conformance checker could not make its real-model request. A small trial credit for new keys, or a note at key creation that the balance starts at zero, would make a developer's first test call either work or fail for a reason they already know.
```

## Image gallery

[`docs/devpost/`](devpost/)의 이미지를 번호 순서대로 올리고, 각 이미지의 캡션 칸에 아래 영어 문장을 넣는다. 모두 Devpost 권장 비율 3:2(1920x1280) PNG로, 2026-12-21 14:10 KST 공개 사이트를 키 없이 브라우저 확대 125%(1536x1024 화면)로 찍어 글자가 축소판에서도 읽힌다. 장당 약 0.3-0.7 MB로 권장 한도 5 MB 이하다. 실제 모델 화면 `11-live-model.png`는 다시 찍을 때까지 목록에서 뺀다. 필수 칸 "Screenshot of your website"에는 `1-real-paper.png`를 올린다. 심사위원 패널(3회차)이 증거가 먼저 보이게 하라고 해서, 1번은 실제 논문 결과 화면에 테두리와 요약 한 줄을 얹은 그림이고(원본 `src/1-real-paper.html`), 4번은 사이트 사이 경계 그림이며(원본 `src/4-boundaries.html`, 문장은 코드와 대조했다), 5번은 동의 대화상자만 잘라 크게 찍었다. 7번은 규칙을 만들 때 쓰지 않은 40편의 결과를 깔때기 그림으로 그렸다(원본 `src/7-held-out.html`, 숫자는 GOAL.md 기록과 대조, 패널 5회차 제안으로 §6 자체 시험 화면을 대신했다). 시뮬레이션인 호출자 화면은 뺐다. 9번은 다른 출처의 Reviewer Desk가 규격의 참조 런타임으로 우리 네트워크를 실제로 부른 화면이다.

| 파일 | 캡션 |
| - | - |
| `1-real-paper.png` | `A published paper's p = .049 disagrees with its F (.058) but fits its Wilks' Λ (.048), so the keyless rules flag the F.` |
| `2-evidence-code-line.png` | `Fictional sample paper with planted errors: clicking a code citation jumps to line 16, a one-tailed test, while the Methods section says two-tailed.` |
| `3-found-in-real-papers.png` | `Eleven printed p values that disagree with their own statistics, found by the keyless rules in 40 unseen papers; each row reopens its paper in the checker.` |
| `4-boundaries.png` | `What crosses between sites: the partner, MCP server and OpenAlex wait for consent, peer code runs sandboxed, and the key reaches only the chosen provider.` |
| `5-consent.png` | `Before an agent contacts any third party, the page asks and names the destination: here the OpenAlex lookup of the paper's public record.` |
| `6-partner-site.png` | `The lead asks Methods Critic, an agent website on another origin; its network loads only after consent, and in this demo its answer is replayed.` |
| `7-held-out.png` | `Held out from the rules: 40 papers drawn from the first 200 search hits, 75 results recomputed, 11 mismatches in 4, 3 changing significance; statcheck flags 7 of the 11.` |
| `8-effect-size-mcp.png` | `Effect sizes go to our MCP server on another origin after consent: d = 0.541–0.544 fits t(58) = 2.10; 30 per group detect d ≥ 0.736.` |
| `9-caller-site.png` | `Reviewer Desk, our demo page on another origin, runs the spec's reference runtime: after consent it loads our network and our tool recomputes p there (scripted model).` |
