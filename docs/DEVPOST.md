# Devpost 제출 설명문

Devpost에서 "Create project"로 제출물을 만드는 사람이 각 칸에 그대로 붙여 넣는다. 코드 블록 안의 영어 본문은 심사위원이 읽는 글이다. 코드 블록 바깥의 한국어는 붙여 넣지 않는다.

## 붙여 넣기 전에 확인할 것

- 규정: 사용자가 2026-12-19 원문으로 확인했다(`docs/GOAL.md`의 "심사가 실제로 보는 것"). 필수 제출물은 사이트 URL과 심사용 접근, 영어 설명, 데모 영상, 스크린샷 1장 이상이다. 제출 양식의 칸 이름은 확인하지 못했다. 이 문서는 Devpost의 표준 프로젝트 양식(프로젝트 이름 60자, 한 줄 소개 200자, About the project, Built with, Try it out 링크, 영상 링크, 이미지)에 맞췄으므로, 칸 이름이 다르면 같은 내용을 해당 칸에 옮긴다.
- 사이트 URL: 심사 일괄 검사는 제출물에서 코드·영상·호스팅 플랫폼 주소가 아닌 첫 URL만 검사한다(규격 리포 `conformance/judging.md`). 사이트 URL을 묻는 칸과 Try it out 링크 모두 `https://agentic-paper-verifier.pages.dev/`를 맨 앞에 둔다.
- 챌린지 추가 질문(개요 페이지, Otari를 쓰는 프로젝트): Otari 계정 이메일과, Otari를 쓰며 겪은 문제 하나와 개선 제안. 이메일은 사용자가 넣는다. 문제와 제안은 아래 "Otari feedback" 초안을 쓰거나 사용자가 겪은 다른 문제로 바꾼다.
- 트랙: 규정에 트랙이나 부문이 없다(상은 1·2·3등과 직원상).
- 코드 링크: 사용자가 2026-12-21 공개·MIT를 정했고 Try it out에 리포 주소를 넣었다. 제출 전에 리포가 실제로 공개로 바뀌었는지 확인한다(비공개면 그 링크는 심사위원에게 404다).
- 영상 링크: `docs/DEMO.md`대로 녹화해 YouTube에 공개로 올린 뒤 넣는다.
- 실제 모델 확인: 본문의 실제 모델 실행은 모두 공개 사이트에서 무료 OpenRouter 모델(`nvidia/nemotron-3.5-super-vl:free`)로 했다. 12편 시험은 `docs/eval/code-vs-methods-v2.md`, Wilcoxon 논문 3회 실행은 `docs/eval/recorded-run.md`의 규칙으로 돌렸다. Otari 키는 잔액 $0.00이라 쓰지 못했다.

## Project name

```text
Paper & Pipeline Verifier
```

## Elevator pitch

200자 제한 안이다(공백 포함 196자).

```text
A paper says Wilcoxon; its shared script runs t tests. Browser agents check a paper against its own code and numbers, name the line, and ask before they contact an outside agent, tool or database.
```

## About the project

Devpost 본문은 Markdown을 지원한다. 아래 블록 전체를 붙여 넣는다.

```markdown
A paper says its groups were compared with pairwise Wilcoxon tests. The R script its authors share runs pairwise t tests, on line 64. Paper & Pipeline Verifier is a website whose agents find such differences: they read a paper next to its analysis code and answer with the code line and the sentence it contradicts. [See this case](https://agentic-paper-verifier.pages.dev/real-papers#code).

It is for authors who want to check their own paper and scripts before they submit, and for reviewers, editors and readers who want them checked before they trust a result.

## What it does

- **Code against Methods, with a model you choose.** Open an open-access paper from PubMed Central by its DOI, attach its scripts and ask. One agent reads from the code to the paper while another reads from the paper to the code. Then a program, not the model, checks every quotation and line number against the files, joins the two readings and writes the list. Where the two contradict each other, the point is normally marked uncertain.
- **Printed statistics, with no key.** Fixed rules recompute p values from t, F, r, z and chi-square tests, check odds and hazard ratios against their confidence intervals, test means with GRIM, and check percentages. Paste text, open a PDF, or open an open-access paper by its DOI.
- **Evidence you can click.** A citation scrolls the paper to that section or code line. If the words it quotes are not at or next to that place, the page marks it "quote not found" (quotes under eight characters are not checked).
- **A question, not an accusation.** In the keyless check, a p value that does not fit its statistic comes with a neutral question you can copy to the authors.

Try it without a key: "Real paper" checks three paragraphs of a published paper, and "Sample" shows the agents at work on a fictional paper, with the model's part scripted.

## Does it work?

- **Differences we planted.** We froze the agents, committed the rules, and took 12 papers by screening candidates in the order of a public random number. The test report lists where we departed from the rules. AI sessions that had not seen our prompts planted 36 contradictions in their scripts. On the public site a free model found 26 of 36, 3 of them marked as uncertain (72%, 95% interval 53-86%, widened because a paper has several). Our scoring program counted 6 false alarms on 36 steps that agree. In this test every answer came within two minutes, though in two of the 12 one reader was cut short.
- **The Wilcoxon paper.** We picked it because another model's review of 13 papers suggested a difference there, and the agents were developed on it, among others. On 26 December 2026 we asked the public site one general question three times. All three answers named the t tests, and a natural logarithm where the text says base 10, in 43 to 93 seconds.
- **Printed p values.** In 40 papers drawn at random from the first 200 search hits in four journals, none of them used to build the rules, 11 of 75 recomputed results do not match their own p value, all in 4 papers. One prints t(149) = 1.301 with p = .044; that statistic gives p = .195. statcheck, the standard tool, flags 7 of the 11, and 19 more in a paper that names a correction for multiple tests, which our rules leave to the reader. [All 11 are listed](https://agentic-paper-verifier.pages.dev/real-papers) with a link that opens the paper to run the check again.
- **Ratios, which statcheck does not check.** In 44 of 60 other medical papers our rule read 468 ratios: 448 fit their confidence interval, 17 are left to the reader and 3 lie outside it. We moved one of the 17 there after seeing the run.

[Methods, tables and limits of these tests](https://agentic-paper-verifier.pages.dev/real-papers#code-test).

## Why an agentic website

- **The agents run in the reader's browser,** on the model the reader chose. With your own key the paper goes straight to that model's provider, not through a server of ours, so with a confidential manuscript the provider must be one you may use.
- **It asks before it contacts an outside agent, tool or database.** The agents can ask Replication Desk, a site of another team, for a second opinion on a printed result: its own check runs on its own page, and the answer comes back into the conversation. They can also consult Methods Critic, a second agent website we built, look the paper up on OpenAlex, or call our effect size MCP server. Nothing is sent to any of them until you agree.
- **Other sites can call it.** [Reviewer Desk](https://apv-methods-critic.pages.dev/caller/), our demo page on another origin, runs the specification's reference runtime instead of ours and recomputes a published paper's p value with our published tool.

## How we built it

- **An open agentic site.** It implements the Worldwide Agentic Web MVP Profile 0.3 and passes the specification's Stage 1 conformance check at its public URL. Its manifest, network definition and tool bundle are public files that any origin can read.
- **Our own TypeScript browser runtime.** It validates a network before any model call, limits depth, steps and remote calls, sends peers no credentials, and keeps private context from other networks unless a rule names the field.
- **Sandboxed code from other sites.** A site's tool bundle is checked against its digest when it publishes one, then runs in its own Web Worker, where a Content-Security-Policy blocks network access and string evaluation. In the Agent Inspector, "Spec checks" shows a refused partner and a changed bundle being stopped.
- **Almost no server.** React, Vite and React Flow on Cloudflare Pages. Server code is two small Cloudflare Workers: the stateless MCP server and an optional relay for a shared free model, now switched off.

## Challenges we ran into

- **Our first code comparison failed.** On 2 of 2 papers it gave no answer within 9 minutes. We rebuilt it as two parallel readers and a checking program, wrote new rules for the test and drew new papers.
- **Running a stranger's code.** Our first sandbox shared one worker between sites, so one site's code could change another's verdicts. Each bundle now gets its own.
- **Sites we did not write.** Our validator first rejected 10 of the sites listed in the specification's repository. On 26 December 2026 our runtime could load a network from 327 of the 335 sites then listed, and 241 of them shared at least one read-only tool that it can run. This counts what loads, not how well each site's agents work.

## Limits

- An answer is a list of places to look at, not a verdict. Besides the planted changes, the answers made 30 other definite claims that a step differs or is missing from the paper; two judge models, neither independent of how the test was prepared, both confirmed 17. No person has checked any of them.
- Planted differences are probably easier to find than real ones. The test had one free model, one run per paper, papers that describe their analysis clearly, no human labels and no other method for comparison.
- A difference does not say which side is right, or that a result would change.
- The keyless rules read standard reporting formats in sentences and do not parse tables: in 29 of the 40 papers they found nothing to recompute.
- Without a key, the model's part on the sample paper is scripted, including what the other sites' agents say; Replication Desk's check itself runs for real. Reviewer Desk's model is always scripted. The pages label both. We know of no other team's site that calls our network yet.
- Our live runs used OpenRouter. The other providers are supported, but we have not reported a full run on them.

## What we learned

The hard part of an open agentic web is the boundary between sites: what may cross it (a question, a filtered slice of private context, a sandboxed bundle) and what another agent site never gets (the visitor's key, cookies, the page itself). Building those rules into the runtime, and showing them on screen, mattered more than any prompt.

## What's next for Paper & Pipeline Verifier

- Real differences between code and Methods, checked by people, and the same test for other models and for one long prompt.
- Scripts fetched from a paper's repository, so no files need attaching by hand.
```

## Built with

Devpost의 Built with 칸에 하나씩 넣는다.

```text
typescript, react, vite, tailwindcss, react-flow, pdf.js, model-context-protocol, web-workers, subresource-integrity, content-security-policy, cloudflare-pages, cloudflare-workers, openalex, otari, openrouter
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

[`docs/devpost/`](devpost/)의 이미지를 번호 순서대로 올리고, 각 이미지의 캡션 칸에 아래 영어 문장을 넣는다. 모두 Devpost 권장 비율 3:2(1920x1280) PNG다. 화면을 찍은 것은 공개 사이트를 키 없이 브라우저 확대 125%(1536x1024 화면)로 찍어(2·3·5·7번은 2026-12-26, 6번은 2026-12-21) 글자가 축소판에서도 읽힌다. 장당 약 0.3-0.7 MB로 권장 한도 5 MB 이하다. 필수 칸 "Screenshot of your website"에는 `2-real-paper.png`를 올린다. 심사위원 패널(3회차)이 증거가 먼저 보이게 하라고 해서, 2번은 실제 논문 결과 화면에 테두리와 요약 한 줄을 얹은 그림이고(원본 `src/2-real-paper.html`), 9번은 사이트 사이 경계 그림이며(원본 `src/9-boundaries.html`, 문장은 코드와 대조했다), 6번은 동의 대화상자만 잘라 크게 찍었다. 8번은 규칙을 만들 때 쓰지 않은 40편의 결과를 깔때기 그림으로 그렸다(원본 `src/8-held-out.html`, 숫자는 GOAL.md 기록과 대조, 패널 5회차 제안으로 §6 자체 시험 화면을 대신했다). 시뮬레이션인 호출자 화면은 뺐다. 5번은 다른 출처의 Reviewer Desk가 규격의 참조 런타임으로 우리 네트워크를 실제로 부른 화면이다. 1번은 2026-12-26 실제 실행(43초)의 답을 띄운 화면에서 공개가 승인된 차이 두 가지, 그 근거 줄, 스크립트 64번째 줄을 잘라 붙인 그림이다(원본 `src/1-code-against-methods.html`, 패널 9회차 제안). 4번은 심은 차이 시험의 결과 그림이다(원본 `src/4-planted-test.html`, 숫자는 `docs/eval/code-vs-methods-v2.md`의 Result 표, 패널 9회차 제안). 전의 4번(실제 논문 표)은 8번과 겹쳐 뺐다. 10번은 2026-12-26 공개 사이트에서 동의를 거절한 실행과 `Spec checks`의 바뀐 꾸러미 검사를 잘라 붙인 그림이다(원본 `src/10-refusals.html`, 패널 8회차 제안). 효과 크기 MCP 화면은 7번과 같은 구도라 목록에서 뺐다(`src/effect-size-mcp.png`).

| 파일 | 캡션 |
| - | - |
| `1-code-against-methods.png` | `A free live model's answer on a published paper (doi:10.1371/journal.pone.0326750): Methods say Wilcoxon, script line 64 runs t tests.` |
| `2-real-paper.png` | `A published paper's p = .049 disagrees with its F (.058) but fits its Wilks' Λ (.048), so the keyless rules flag the F.` |
| `3-evidence-code-line.png` | `Fictional sample with planted errors: a code citation jumps to line 16, a one-tailed test, while the Methods say two-tailed.` |
| `4-planted-test.png` | `Planted test: in 12 papers new to the agents, a free live model found 26 of 36 contradictions, with 6 false alarms on 36 agreeing steps.` |
| `5-caller-site.png` | `Reviewer Desk, another origin on the spec's own runtime (scripted model), loads our network after consent and rechecks a published p.` |
| `6-consent.png` | `Before an agent contacts any third party, the page asks and names the destination: here the OpenAlex lookup of the paper's public record.` |
| `7-partner-site.png` | `Another team's site, Replication Desk, checks the same p value with its own tool on its own page, after consent (scripted model).` |
| `8-held-out.png` | `Held out from the rules: 40 papers from the first 200 search hits, 75 results recomputed, 11 mismatches in 4; statcheck flags 7 of 11.` |
| `9-boundaries.png` | `Other agent sites, MCP server and OpenAlex wait for consent; their code runs sandboxed or on their own page; no agent site gets the key.` |
| `10-refusals.png` | `Real refusals: a visitor's no keeps the partner site from being contacted, and a tool file that fails its digest never reaches the sandbox.` |
