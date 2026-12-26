# Devpost 제출 설명문

Devpost에서 "Create project"로 제출물을 만드는 사람이 각 칸에 그대로 붙여 넣는다. 코드 블록 안의 영어 본문은 심사위원이 읽는 글이다. 코드 블록 바깥의 한국어는 붙여 넣지 않는다.

## 붙여 넣기 전에 확인할 것

- 규정: 사용자가 2026-12-19 원문으로 확인했다(`docs/GOAL.md`의 "심사가 실제로 보는 것"). 필수 제출물은 사이트 URL과 심사용 접근, 영어 설명, 데모 영상, 스크린샷 1장 이상이다. 제출 양식의 칸 이름은 확인하지 못했다. 이 문서는 Devpost의 표준 프로젝트 양식(프로젝트 이름 60자, 한 줄 소개 200자, About the project, Built with, Try it out 링크, 영상 링크, 이미지)에 맞췄으므로, 칸 이름이 다르면 같은 내용을 해당 칸에 옮긴다.
- 사이트 URL: 심사 일괄 검사는 제출물에서 코드·영상·호스팅 플랫폼 주소가 아닌 첫 URL만 검사한다(규격 리포 `conformance/judging.md`). 사이트 URL을 묻는 칸과 Try it out 링크 모두 `https://agentic-paper-verifier.pages.dev/`를 맨 앞에 둔다.
- 챌린지 추가 질문(개요 페이지, Otari를 쓰는 프로젝트): Otari 계정 이메일과, Otari를 쓰며 겪은 문제 하나와 개선 제안. 이메일은 사용자가 넣는다. 문제와 제안은 아래 "Otari feedback" 초안을 쓰거나 사용자가 겪은 다른 문제로 바꾼다.
- 트랙: 규정에 트랙이나 부문이 없다(상은 1·2·3등과 직원상).
- 코드 링크: 사용자가 2026-12-21 공개·MIT를 정했고 Try it out에 리포 주소를 넣었다. 제출 전에 리포가 실제로 공개로 바뀌었는지 확인한다(비공개면 그 링크는 심사위원에게 404다).
- 영상 링크: `docs/DEMO.md`대로 녹화해 YouTube에 공개로 올린 뒤 넣는다.
- 실제 모델 확인: 2026-12-21 무료 OpenRouter 모델(`nvidia/nemotron-3.5-super-vl:free`)로 공개 사이트에서 예제 논문을 끝까지 돌린 결과를 성과와 What it does에 적었다(`docs/GOAL.md` 진행 상태의 "실제 모델 완주"). Otari 키는 잔액 $0.00이라 쓰지 못했다. 실제 공개 논문은 한 편을 한 절 질문으로 돌렸다.

## Project name

```text
Paper & Pipeline Verifier
```

## Elevator pitch

200자 제한 안이다(공백 포함 193자).

```text
Browser agents check a paper against its own numbers and code. In one, they found a script running t tests where the Methods say Wilcoxon. Separate rules recompute printed p values with no key.
```

## About the project

Devpost 본문은 Markdown을 지원한다. 아래 블록 전체를 붙여 넣는다.

```markdown
## In short

A published paper says its groups were compared with pairwise Wilcoxon tests. The R script its authors share calls `pairwise.t.test`, on lines 64 and 76. On the public site, our agents found that and named the lines; we checked them.

- **What agents add:** a statistics checker stops at the numbers. With your own model key, our agents also read the analysis code and ask whether it did what the Methods section says. [This case, with its DOI and script](https://agentic-paper-verifier.pages.dev/real-papers#code). On 12 papers taken after we froze the agents, they found 26 of 36 differences planted in the code, [with 6 false alarms on 36 steps that agree](https://agentic-paper-verifier.pages.dev/real-papers#code-test).
- **What works with no key:** fixed rules recompute printed statistics. One 2025 paper prints t(149) = 1.301 with p = .044; that statistic gives p = .195. In 40 papers we had not used to build the rules, 11 of 75 recomputed results do not match their own p value. [Every one is listed](https://agentic-paper-verifier.pages.dev/real-papers) with a link that reruns it.
- **Why agentic websites:** a reviewer's manuscript is confidential. Here the agents, a partner site's included, run in the reviewer's own browser with the model the reviewer chose, and a partner is contacted only after the reviewer agrees. The chosen model provider does receive the text.
- **Try it with no key:** press "Real paper" to check three paragraphs of one of those papers (CC BY 4.0). Press "Sample" to see the full agent workflow on a fictional paper with planted errors, with the model's part replayed.
- **Other sites can call it:** [Reviewer Desk](https://apv-methods-critic.pages.dev/caller/), our demo page on another origin, runs the specification's reference runtime instead of ours and recomputes a p value with our published tool.

## Inspiration

In eight major psychology journals from 1985 to 2013, half of the papers that used significance tests printed at least one p value that does not match its test statistic (Nuijten et al., 2016). Tools such as statcheck find these, but they cannot ask whether the analysis code did what the paper says. We wanted agents that check both, show their evidence, and can be used by other sites.

## What it does

It is for reviewers, editors and readers who want a paper's arithmetic and code checked before they trust a result.

- **Agents divide the work.** A lead agent delegates to Claim Extractor, Evidence & Code Verifier and Synthesis, which writes one verdict per claim. You watch them on a live graph and log.
- **It recomputes the statistics.** p values from t, F, r, z and chi-square tests, odds and hazard ratios against their confidence intervals, means by GRIM, percentages, and, through our MCP server on another origin, effect sizes. It also looks up the paper's public record, retractions included.
- **It says what a mismatch means.** In the keyless check, a p value that does not fit its statistic gets the full recomputation, usually a plain sentence, and a neutral question you can copy to the authors.
- **You can follow the evidence.** Click a citation and the paper scrolls to that section or code line. On the sample paper, line 16 of the script runs a one-tailed test while the Methods section says two-tailed. If a model quotes a passage that is not where it says, the page marks it "quote not found".
- **It works on your papers.** Paste text, open a PDF, or open an open-access paper from PubMed Central by DOI. "Check a list of papers" checks up to 20 and exports a CSV.
- **It asks first.** The lead can consult Methods Critic, a second agent website we built. Its network, like every other site an agent contacts, loads only after you agree.

## How we built it

- **An open agentic site.** It implements the Worldwide Agentic Web MVP Profile 0.3 and passes the specification's Stage 1 conformance check at its public URL. The manifest, network definition and tool bundle are public JSON and JavaScript that any origin can read.
- **Our own TypeScript browser runtime.** It validates a network before any model call, limits depth, steps and remote calls, sends peers no credentials, and keeps private context from other networks unless a rule names the field.
- **Sandboxed code from other sites.** A tool bundle is checked against its published integrity digest, then runs in its own Web Worker, where a Content-Security-Policy blocks network access and code generation.
- **Almost no server.** React, Vite and React Flow on Cloudflare Pages. The only server code is the stateless MCP server, a Cloudflare Worker.

## Challenges we ran into

- **Running a stranger's code.** Our first sandbox shared one worker between sites, so one site's code could change another's verdicts. Each bundle now gets its own.
- **Working with sites we did not write.** Our validator first rejected 10 of the sites listed in the specification's repository. On 2026-12-20, 195 of the 198 listed sites served a readable manifest and it accepted 193; the specification's own checker fails the other two.
- **Our first test of the code comparison failed.** On 2026-12-22 the agents gave no answer within 9 minutes on 2 of 2 papers, and we stopped. We rebuilt it: two readers now work at the same time, one from the code to the paper and one back, and a program, not the model, numbers the lines, checks every quotation against the files and writes the list. Then we wrote new rules and drew new papers.
- **Saying which number is wrong.** A recomputed p shows that printed numbers disagree, not which one is the typo. Where a sentence also prints the Wilks' Λ behind an F, the check uses it to point to the likely misprint; otherwise it leaves that to the reader.

## Accomplishments that we're proud of

- **A test on papers we had not seen.** We drew 40 papers at random (seed 20261221) from the first 200 PubMed Central hits for 2025 papers mentioning a t test or ANOVA in four journals, and froze the counting rules first (commit 814e7e2). We then read every mismatch in its paper. Of the 11, recomputing moves 3 across .05: a study result, t(149) above; a study result whose F is probably the misprint, so its significance likely stands; and a model-fit test. The other 8 stay on the same side of .05, and 3 of those are regression steps whose p fits a different test, of the change between models.
- **A comparison with statcheck.** statcheck 1.6.1 flags 7 of the 11. The other 4 are written χ², which it does not read. It flags 19 more, all in the paper with t(149), which names a Bonferroni correction. A correction makes p larger, so it can explain those 19 and our rules leave them to the reader; it cannot explain t(149), whose printed p is smaller than the recomputed one.
- **A second test, on ratios, which statcheck does not check.** We fixed the interval rule on 50 medical papers, then drew 60 others. Of 468 ratios, 448 fit their interval, 17 are left to the reader and 3 lie outside it. We read those 3: in one, the paper's own table prints a different limit; the other two look like intervals of the log ratio, and after this run we taught the rule to say so.
- **Code against Methods, measured.** We froze the agents and committed the rules. A public random number (drand) then put 287 open-access papers in order, and we took the first 12 that passed our screening: scripts shared on OSF, and at least six steps where paper and script clearly agree. AI sessions that had not seen our prompts planted three contradictions in each paper's code; a model from another developer checked them. The public site got each paper once, on 2026-12-26, with a free model: 12 of 12 answered, in 40 to 112 seconds; 26 of 36 planted differences found (72%, 95% interval 53-86%); 6 false alarms on 36 steps where paper and code agree; and no printed quotation or line number that is not in the files, because a program checks each one. Of 30 other claims it stated without a doubt (a step differs, or the paper leaves it out), two judge models both confirmed 17. [The table and its limits](https://agentic-paper-verifier.pages.dev/real-papers#code-test).
- **Code against Methods on a published paper.** We gave the public site [an open-access paper](https://doi.org/10.1371/journal.pone.0326750) and the R script its authors share (the same file is the journal's S1 File), and asked whether the script does what the statistics section says. A free model answered in 160 seconds. Three of the differences it named, each with line numbers: The text says pairwise Wilcoxon tests; the script runs pairwise t tests. The text says log base 10 for the plots; the script takes the natural log. The text says square roots for the plots; the script uses them only in tests. We checked each line. This shows the two differ, not which is right or that a result would change. [See the table](https://agentic-paper-verifier.pages.dev/real-papers#code).
- **A live model, end to end.** On 2026-12-21 a free model (NVIDIA Nemotron 3.5 Super through OpenRouter) ran all four agents on the sample paper on the public site and found all five planted problems. It was one run, took 265 seconds, and also supported two claims it should have left open.

## Limits

- The 72% is for planted differences, which are probably easier to find than real ones, with one free model and one run per paper, on papers that describe their analysis clearly (6 of 18 had too few steps to match). No person labelled the results, and we ran no other method for comparison. An answer is a list of places to look at, not a verdict.
- We chose the published paper in the first example after another model's review of 13 suggested a difference there. That was one run of an earlier version, with a question about that section only.
- On the sample paper the model's part is a scripted replay, as is Methods Critic's answer; the page labels both. Reviewer Desk is ours and its model is a script: no other team's site calls our network yet.
- The rules read standard reporting formats only: in 29 of the 40 papers they recomputed nothing, mostly because the text prints no t, F or χ² test. They do not read tables. Results in papers that name a multiple-comparison correction are left to the reader (19 in the 40).
- The Wilks' Λ check was added after we saw that paper. It changes no count.
- We ran the conformance check without a model key, so its one step that calls a real model (P2) reported INFO. The end-to-end live run described above used OpenRouter; we have not reported one through the other providers.

## What we learned

The hard part of an open agentic web is the boundary between sites: what may cross it (a question, a filtered slice of private context, a sandboxed bundle) and what never does (the visitor's key, cookies, the page itself). Building those rules into the runtime, and showing them on screen, mattered more than any prompt.

## What's next for Paper & Pipeline Verifier

- Real, unplanted differences between code and Methods, checked by people, and the same test for other models and for one long prompt.
- Analysis code fetched from a paper's repository, so no files need attaching by hand.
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
https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/statistics/mcp
```

```text
Four things other agentic sites can use, all public, free and readable from any origin.

1. paper_verifier, our agent network. List https://agentic-paper-verifier.pages.dev/paper_verifier as a tool. After consent, its statistics checks run in your visitor's browser: check_p_value (t, F, r, z, chi-square), grim_check (is this mean of whole numbers possible for this n?), check_percentage and check_ratio_ci (does this odds or hazard ratio fit its confidence interval and p?). They are a coded-tool bundle with an integrity digest, so your runtime needs the specification's optional coded-tool support; its reference runtime has it. Without that support, use the statistics MCP endpoint in item 3. Working example: https://apv-methods-critic.pages.dev/caller/

2. Methods Critic, a one-agent network that reviews a study design you describe for threats to validity: https://apv-methods-critic.pages.dev/methods_critic

3. Two MCP endpoints (Streamable HTTP, no sign-in, our code stores nothing), for agentic sites and any other MCP client. The statistics endpoint, https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/statistics/mcp, serves the four checks of item 1. The effect size endpoint, https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/mcp: check_effect_size, check_eta_squared and check_cramers_v say whether a reported effect size fits its test, allowing for rounding and common variants. power_t_test gives the smallest effect a sample detects with 80% power, matching R's pwr package.

4. A network checker you can link to: https://agentic-paper-verifier.pages.dev/?check=<network address> opens our Agent Inspector with that address filled in; one click on Check fetches the site's agent files and validates them with the rules our runtime applies before a run.
```

## Otari feedback

개요 페이지의 "a problem you faced when using Otari and how it could improve" 질문에 넣는 초안이다. 2026-12-19에 새로 만든 키의 첫 요청이 HTTP 402로 거절된 일에 근거한다. 잔액을 채운 뒤 다른 문제를 겪으면 그것으로 바꾼다.

```text
Our first request with a newly created key failed with HTTP 402 "Insufficient funds ($0.00)", so the specification's conformance checker could not make its real-model request. A small trial credit for new keys, or a note at key creation that the balance starts at zero, would make a developer's first test call either work or fail for a reason they already know.
```

## Image gallery

[`docs/devpost/`](devpost/)의 이미지를 번호 순서대로 올리고, 각 이미지의 캡션 칸에 아래 영어 문장을 넣는다. 모두 Devpost 권장 비율 3:2(1920x1280) PNG로(7번만 1416x944), 2026-12-21 14:10 KST 공개 사이트를 키 없이 브라우저 확대 125%(1536x1024 화면)로 찍어 글자가 축소판에서도 읽힌다. 장당 약 0.3-0.7 MB로 권장 한도 5 MB 이하다. 필수 칸 "Screenshot of your website"에는 `2-real-paper.png`를 올린다. 심사위원 패널(3회차)이 증거가 먼저 보이게 하라고 해서, 2번은 실제 논문 결과 화면에 테두리와 요약 한 줄을 얹은 그림이고(원본 `src/2-real-paper.html`), 9번은 사이트 사이 경계 그림이며(원본 `src/9-boundaries.html`, 문장은 코드와 대조했다), 6번은 동의 대화상자만 잘라 크게 찍었다. 8번은 규칙을 만들 때 쓰지 않은 40편의 결과를 깔때기 그림으로 그렸다(원본 `src/8-held-out.html`, 숫자는 GOAL.md 기록과 대조, 패널 5회차 제안으로 §6 자체 시험 화면을 대신했다). 시뮬레이션인 호출자 화면은 뺐다. 5번은 다른 출처의 Reviewer Desk가 규격의 참조 런타임으로 우리 네트워크를 실제로 부른 화면이다. 7번은 논문 칸을 잘라 낸 화면(1416x944)이다. 1번은 논문 문장, 저자 스크립트, 무료 모델의 실제 답을 나란히 놓은 그림이다(원본 `src/1-code-against-methods.html`, 패널 7회차 제안). 효과 크기 MCP 화면은 7번과 같은 구도라 목록에서 뺐다(`src/effect-size-mcp.png`).

| 파일 | 캡션 |
| - | - |
| `1-code-against-methods.png` | `Live free model on a published paper (doi:10.1371/journal.pone.0326750): Methods say pairwise Wilcoxon; the script runs pairwise t tests.` |
| `2-real-paper.png` | `A published paper's p = .049 disagrees with its F (.058) but fits its Wilks' Λ (.048), so the keyless rules flag the F.` |
| `3-evidence-code-line.png` | `Fictional sample with planted errors: a code citation jumps to line 16, a one-tailed test, while the Methods say two-tailed.` |
| `4-found-in-real-papers.png` | `11 printed p values disagree with their statistics under keyless rules in 40 unseen papers; each row reopens its paper in the checker.` |
| `5-caller-site.png` | `Reviewer Desk, on another origin, runs the spec's reference runtime: with consent it loads our network and recomputes p (scripted model).` |
| `6-consent.png` | `Before an agent contacts any third party, the page asks and names the destination: here the OpenAlex lookup of the paper's public record.` |
| `7-partner-site.png` | `The lead asks Methods Critic on another origin; its network loads only after consent, and its answer is replayed in this demo.` |
| `8-held-out.png` | `Held out from the rules: 40 papers from the first 200 search hits, 75 results recomputed, 11 mismatches in 4; statcheck flags 7 of 11.` |
| `9-boundaries.png` | `Partner, MCP server and OpenAlex wait for consent; peer code runs sandboxed; the key reaches only the chosen model provider.` |
