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

200자 제한 안이다(공백 포함 188자).

```text
Does a paper say what its own code and numbers say? Browser agents read both, name the line that disagrees, quote the sentence it contradicts, and ask you before they contact another site.
```

## About the project

Devpost 본문은 Markdown을 지원한다. 아래 블록 전체를 붙여 넣는다.

```markdown
One published paper says its groups were compared with pairwise Wilcoxon tests. Line 64 of the R script its authors share runs pairwise t tests. The journal's own S1 File is the same script, byte for byte. [See this case](https://agentic-paper-verifier.pages.dev/real-papers#code).

Paper & Pipeline Verifier is a website whose agents read a paper next to its code and numbers. They name the line or number that does not fit, quote the sentence it contradicts, and draft a neutral question for the authors.

Disagreements inside one paper are not rare. In eight major psychology journals from 1985 to 2013, half of the papers with significance tests printed at least one p value that does not match its test ([Nuijten et al., 2016](https://doi.org/10.3758/s13428-015-0664-2)). Of 25 articles in *Psychological Science* with an open data badge, only 9 could be reproduced without the authors' help, mainly because the analysis was not reported clearly ([Hardwicke et al., 2021](https://doi.org/10.1098/rsos.201494)).

It is for authors who want to check their paper and scripts before they submit, and for reviewers, editors and readers who want them checked before they trust a result.

## What it does

- **Code against Methods, with a model you choose.** Open a PubMed Central paper by its DOI and ask about its scripts: fetch them from the GitHub or Zenodo repository the paper names, or attach them from your disk. One agent reads from the code to the paper, another from the paper to the code. Then a program, not a model, checks each cited line and quotation (of eight characters or more) against the files and writes the list.
- **Printed statistics, with no key.** Fixed rules recompute p values, check odds and hazard ratios against their confidence intervals, and test means and percentages. If you agree, they also ask the OpenAlex catalogue whether the paper, or any work it cites, was retracted.
- **Evidence you can click, and a question instead of an accusation.** A citation goes to its sentence in the paper, or its line in the code, and marks it. A p value that does not fit its statistic, or a code line that contradicts a sentence, comes with a neutral question you can copy to the authors. The whole report copies as text for a review.

## Try it without a key

1. Open [the site](https://agentic-paper-verifier.pages.dev/) and press "Real paper".
2. Press the last suggested question. This page recomputes a published F test and asks whether it may contact Replication Desk, a site another team built.
3. Press "Allow once". Replication Desk checks the same sentence on its own page, and both sites get p = .058, not the printed .049. Replication Desk warns that the result may no longer be significant. Our page also reads the Wilks' Λ in that sentence, which does fit the printed p, so the F may be the misprint. Two answers side by side show the reviewer what to ask.

To see what a live model answers, open [a published paper with its R script](https://agentic-paper-verifier.pages.dev/?example=code) and press the first question. In about 11 seconds the page replays one of our three recorded runs, four times faster. The model's replies are word for word; every quotation and line number is checked again in your browser.

To ask a live model yourself, reload that page, press "Use a live model without a key", then "Use the shared free model", and ask the same question. It takes 1 to 2 minutes, and the answer can differ from the recorded one. All visitors share 44 requests a day, and one comparison usually takes 3 to 5.

[This link](https://agentic-paper-verifier.pages.dev/?spec-checks) runs eight checks from the specification in your browser, against stand-in sites: what a partner site never receives (your model key, private fields) and what gets stopped (an invalid network, a call cycle, an over-budget request, a blocked site, a declined call, a changed tool bundle).

## Does it work?

- **Contradictions we planted: 23 of 36 found, and 3 more marked uncertain.** They were in the scripts of 12 papers the agents had not seen. Together that is 72% (95% interval 53-86%). The agents also raised 6 false alarms on 36 steps where paper and script agree. A paper took 40 to 112 seconds on the public site, with a free OpenRouter model and our own key.
- **How we kept that test fair.** We froze the agents and committed the rules, then took the first 12 papers of a random order that passed screening. Separate AI sessions planted the contradictions. The report lists where we departed from the rules, all before the first run.
- **A real one.** We had developed the agents on the Wilcoxon paper, among others. Asked one general question three times on 26 December 2026, they named the t tests every time, in 43 to 93 seconds. [The first of the three can be replayed](https://agentic-paper-verifier.pages.dev/?example=code) without a key.
- **Printed p values, no key.** We drew 40 papers at random, none of them used to build the mismatch rules. Of 75 results we could recompute, 11, in 4 papers, do not match their printed p value. One prints t(149) = 1.301 with p = .044; that statistic gives p = .195. [All 11 are listed](https://agentic-paper-verifier.pages.dev/real-papers#p-values), each with a link that opens the paper for the same check.
- **Text and tables, no key.** In 300 papers from September and October 2026 the page recomputed 1,922 results, most of them ratios with confidence intervals. 15 do not fit, in 7 papers; one of the 15 was our mistake, since fixed. Of 100 table results drawn at random, 98 were read as printed.
- **Retracted references, no key.** Of 3,000 open-access papers from September and October 2026, 26 cite a work that Retraction Watch lists as retracted. For 24 of these 26 papers our check names at least one such work. In the other two the work was replaced or taken down for a time, and the check shows it apart.
- **Next to statcheck,** the standard tool for test results: from the text of those 300 papers it reads 103. Our check reads 99 of these and 74 that statcheck does not.

[Methods, tables and limits of these tests](https://agentic-paper-verifier.pages.dev/real-papers#code-test).

## Why an agentic website

- **The agents run in the reader's browser,** on the model the reader chose. With your own key, the paper and the key go to the API provider you chose and to no server of ours. With the shared free model, the paper text and any code you attach go through our relay to OpenRouter.
- **It asks before an agent contacts an outside site, tool or database.** Nothing is sent to Replication Desk, to our second agent site Methods Critic, to the OpenAlex catalogue or to our effect size MCP server until you agree.
- **It works with sites we did not write.** On 26 December 2026 our runtime could fetch and validate a network from 327 of the 335 entries of the specification's site list. Replication Desk is one that our agents call. On 27 December 2026 its agent and ours also ran together on the shared free model, in 78 seconds.
- **Other sites can call it.** [Reviewer Desk](https://apv-methods-critic.pages.dev/caller/), our demo page on another origin, runs the specification's reference runtime instead of ours and recomputes a published paper's p value with our published tool.
- **So can the browser's own agent.** The specification lists WebMCP, the proposed standard for this, as future work. Where a browser has it (Chrome, behind a flag, from version 149), our page offers its agent six checks that need no key and no model. We tested them in Chromium 160.

## How we built it

- **An open agentic site.** It implements the Worldwide Agentic Web MVP Profile 0.3, and its public URL passes the specification's Stage 1 conformance check. Our second site, Methods Critic, runs on the specification's reference runtime and passes too. We ran both checks without a model key, so their one real-model request was skipped. The manifest, network definition and tool bundle are public files that any origin can read.
- **Our own TypeScript browser runtime.** It validates a network before any model call, limits depth, steps and remote calls, gives other sites' agents no credentials, and keeps private context from them unless a rule names the field.
- **Sandboxed code from other sites.** A site's tool bundle is checked against its digest when it publishes one, then runs in its own Web Worker, where a Content-Security-Policy blocks network access and string evaluation.
- **Almost no server.** React, Vite and React Flow on Cloudflare Pages. Server code is two small Cloudflare Workers: the stateless MCP server and a relay to a shared free model. The relay counts requests and stores no text; the model's provider may keep it.

## Challenges we ran into

- **Our first code comparison failed.** On 2 of 2 papers it gave no answer within 9 minutes. We rebuilt it as two parallel readers and a checking program, wrote new rules for the test and drew new papers.
- **Running a stranger's code.** Our first sandbox shared one worker between sites, so one site's code could change another's verdicts. Each bundle now gets its own.

## Limits

- An answer is a list of places to look at, not a verdict. It does not say which side is right, or that a result would change.
- Besides the 72 places we watched, the answers made 30 other definite claims. Two judge models agreed with 17 of them. Neither is independent of the test (one had checked it, the other is from the family that wrote it), and no person has checked any.
- Planted differences are probably easier to find than real ones, and the test had one free model and one run per paper.
- **Our two readers were not clearly better than one plain prompt.** On another day we gave the free model of the same name one prompt, with our numbered text and our checking program. By the same automatic count, the prompt found 30 of the 36 planted changes and flagged 6 of 36 steps that agree, with 19 requests. Our readers found 28 and flagged 6. That first test ran without the site's 60-second limit on thinking, by our mistake. With the limit they found 29 and flagged 6, with 43 requests.
- The keyless rules read tables only in papers opened from PubMed Central, and only results whose columns show which p belongs to which test.
- Without a key or the shared free model, fixed rules, a script or one recorded run take the model's part, including what the other sites' agents say. The checks themselves run for real, Replication Desk's included. We know of no other team's site that calls our network yet.

## What we learned

The hard part of an open agentic web is the boundary between sites: what may cross it, and what another site never gets. Building those rules into the runtime, and showing them on screen, mattered more than any prompt.

## What's next for Paper & Pipeline Verifier

- Real differences between code and Methods, checked by people, the same test for other models, and agents that beat one plain prompt.
- Fetching scripts from OSF projects and archives, which still have to be attached by hand.
```

## Built with

Devpost의 Built with 칸에 하나씩 넣는다.

```text
typescript, react, vite, tailwindcss, react-flow, pdf.js, model-context-protocol, webmcp, web-workers, subresource-integrity, content-security-policy, cloudflare-pages, cloudflare-workers, openalex, otari, openrouter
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

2. Methods Critic, a one-agent network that reviews a study design you describe for threats to validity: https://apv-methods-critic.pages.dev/methods_critic. When you give it the sample sizes, it computes the smallest effect a t test detects with 80% power. That tool runs on our page and is shared with every site through the specification's action bridge.

3. Two MCP endpoints (Streamable HTTP, no sign-in, our code stores nothing), for agentic sites and any other MCP client. The statistics endpoint, https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/statistics/mcp, serves the four checks of item 1. The effect size endpoint, https://apv-effect-size-mcp.apv-mcp-effect-size.workers.dev/mcp: check_effect_size, check_eta_squared and check_cramers_v say whether a reported effect size fits its test, allowing for rounding and common variants. power_t_test gives the smallest effect a sample detects with 80% power, matching R's pwr package.

4. A network checker you can link to: https://agentic-paper-verifier.pages.dev/?check=<network address> opens our Agent Inspector with that address filled in; one click on Check fetches the site's agent files and validates them with the rules our runtime applies before a run.
```

## Otari feedback

개요 페이지의 "a problem you faced when using Otari and how it could improve" 질문에 넣는 초안이다. 2026-12-19에 새로 만든 키의 첫 요청이 HTTP 402로 거절된 일에 근거한다. 잔액을 채운 뒤 다른 문제를 겪으면 그것으로 바꾼다.

```text
Our first request with a newly created key failed with HTTP 402 "Insufficient funds ($0.00)", so the specification's conformance checker could not make its real-model request. A small trial credit for new keys, or a note at key creation that the balance starts at zero, would make a developer's first test call either work or fail for a reason they already know.
```

## Thumbnail

"Project overview"의 썸네일 칸에 [`devpost/thumbnail.png`](devpost/thumbnail.png)를 올린다(1200x800, 약 60 KB). 목록에서 가장 먼저 보이는 그림이고 약 300픽셀 너비로 줄어드므로 큰 글자만 썼다. 원본은 `devpost/src/thumbnail.html`이고, 링크 미리보기 그림(`apps/web/public/og.png`)도 같은 원본에서 1200x630으로 찍는다.

## Image gallery

[`docs/devpost/`](devpost/)의 이미지를 번호 순서대로 올리고, 각 이미지의 캡션 칸에 아래 영어 문장을 넣는다. 모두 Devpost 권장 비율 3:2(1920x1280) PNG다. 화면을 찍은 것은 키 없이 브라우저 확대 125%(1536x1024 화면)로 찍어 글자가 축소판에서도 읽힌다. 장당 약 0.3-0.7 MB로 권장 한도 5 MB 이하다. 필수 칸 "Screenshot of your website"에는 `2-real-paper.png`를 올린다. 심사위원 패널(3회차)이 증거가 먼저 보이게 하라고 해서, 2번은 실제 논문 결과 화면에 요약 한 줄을 얹은 그림이고(원본 `src/2-real-paper.html`), 9번은 열쇠와 요청이 어디로 가는지 상자 셋으로 줄인 그림 아래에 `Spec checks` 8개의 실제 화면을 두 단으로 놓은 것이며(원본 `src/9-boundaries.html`, 패널 11회차가 주장만 있는 그림이라고 지적했다), 6번은 `Real paper`에서 마지막 제안 질문을 눌렀을 때 뜨는 Replication Desk 동의 대화상자를 크게 찍은 것이다(패널 11회차 제안). 8번은 규칙을 만들 때 쓰지 않은 40편의 결과다. 예 하나를 크게 놓고 논문 40편과 결과 75개를 칸으로 그렸다(원본 `src/8-held-out.html`, 숫자는 GOAL.md 기록과 대조, statcheck 비교는 `/real-papers`에만 둔다). 시뮬레이션인 호출자 화면은 뺐다. 5번은 다른 출처의 Reviewer Desk가 규격의 참조 런타임으로 우리 네트워크를 실제로 부른 화면이다. 1번은 2026-12-26 실제 실행(43초)의 저장된 답을 지금 화면에 띄워, 논문 문장과 스크립트 64번째 줄이 나란히 나오는 항목을 크게 찍고 그 아래에 스크립트의 그 자리와 저자에게 보낼 질문을 붙인 그림이다(원본 `src/1-code-against-methods.html`, 패널 11회차 제안). 공개가 승인된 차이만 보인다. 4번은 심은 차이 시험의 결과 그림이다(원본 `src/4-planted-test.html`, 숫자는 `docs/eval/code-vs-methods-v2.md`의 Result 표, 패널 9회차 제안). 전의 4번(실제 논문 표)은 8번과 겹쳐 뺐다. 10번은 공개 사이트에서 동의를 거절한 실행과 `Spec checks`의 바뀐 꾸러미 검사를 잘라 붙인 그림이다(원본 `src/10-refusals.html`, 패널 8회차 제안). 화면은 모두 2026-12-27에 배포한 공개 사이트(6번과 7번은 `50291b5`)에서 찍었다. 7번은 공개 사이트에서 찍은 답과 그래프를 왼쪽의 비교 카드 옆에 놓은 그림이다(원본 `src/7-partner-site.html`, 패널 12회차가 두 사이트의 해석 차이가 더 좋은 이야기라고 했다). 효과 크기 MCP 화면은 목록에서 뺐다(`src/effect-size-mcp.png`).

| 파일 | 캡션 |
| - | - |
| `1-code-against-methods.png` | `Published paper we developed on: Methods say Wilcoxon, line 64 of its script runs t tests. Found live, with a question for the authors.` |
| `2-real-paper.png` | `A published paper's p = .049 disagrees with its F (.058) but fits its Wilks' Λ (.045–.050), so the keyless rules flag the F.` |
| `3-evidence-code-line.png` | `Fictional sample with planted errors, no key: agents, log and report. Methods say two-tailed; code line 16 runs a one-tailed test.` |
| `4-planted-test.png` | `Planted test, 12 unseen papers, free live model: 23 of 36 contradictions found, 3 more marked uncertain, 6 false alarms on 36 other steps.` |
| `5-caller-site.png` | `Reviewer Desk, another origin on the spec's own runtime (scripted model), loads our network after consent and rechecks a published p.` |
| `6-consent.png` | `Before an agent contacts another team's site, the page asks: it names the site and shows the exact sentence that would be sent.` |
| `7-partner-site.png` | `Published paper, no key: another team's site gets the same p but reads it differently. Our page sees a Wilks' Λ that fits the printed p.` |
| `8-held-out.png` | `300 new papers, no key: 1,922 printed results recomputed from text and tables; 15 do not fit (one was our mistake), 32 left to the reader.` |
| `9-boundaries.png` | `Your key goes only to your model; other sites wait for your yes. Eight runtime checks, key routing among them, run live on the page.` |
| `10-refusals.png` | `Say no and the other site is never contacted. A tool file changed after publication is refused before any of its code runs.` |
