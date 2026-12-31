# Devpost 제출 설명문

Devpost에서 "Create project"로 제출물을 만드는 사람이 각 칸에 그대로 붙여 넣는다. 코드 블록 안의 영어 본문은 심사위원이 읽는 글이다. 코드 블록 바깥의 한국어는 붙여 넣지 않는다.

## 붙여 넣기 전에 확인할 것

- 규정: 사용자가 2026-12-19 원문으로 확인했다(`docs/GOAL.md`의 "심사가 실제로 보는 것"). 필수 제출물은 사이트 URL과 심사용 접근, 영어 설명, 데모 영상, 스크린샷 1장 이상이다. 제출 양식의 칸 이름은 확인하지 못했다. 이 문서는 Devpost의 표준 프로젝트 양식(프로젝트 이름 60자, 한 줄 소개 200자, About the project, Built with, Try it out 링크, 영상 링크, 이미지)에 맞췄으므로, 칸 이름이 다르면 같은 내용을 해당 칸에 옮긴다.
- 사이트 URL: 심사 일괄 검사는 제출물에서 코드·영상·호스팅 플랫폼 주소가 아닌 첫 URL만 검사한다(규격 리포 `conformance/judging.md`). 사이트 URL을 묻는 칸과 Try it out 링크 모두 `https://agentic-paper-verifier.pages.dev/`를 맨 앞에 둔다.
- 챌린지 추가 질문(개요 페이지, Otari를 쓰는 프로젝트): Otari 계정 이메일과, Otari를 쓰며 겪은 문제 하나와 개선 제안. 이메일은 사용자가 넣는다. 문제와 제안은 아래 "Otari feedback" 초안을 쓰거나 사용자가 겪은 다른 문제로 바꾼다.
- 트랙: 규정에 트랙이나 부문이 없다(상은 1·2·3등과 직원상).
- 코드 링크: 사용자가 2026-12-21 공개·MIT를 정했고 Try it out에 리포 주소를 넣었다. 제출 전에 리포가 실제로 공개로 바뀌었는지 확인한다(비공개면 그 링크는 심사위원에게 404다).
- 영상 링크: `docs/DEMO.md`대로 녹화해 YouTube에 공개로 올린 뒤 넣는다.
- 실제 모델 확인: 본문의 실제 모델 실행은 모두 무료 OpenRouter 모델(`nvidia/nemotron-3.5-super-vl:free`)로 했다. 12편 시험과 Wilcoxon 논문 실행은 공개 사이트에서, 프롬프트 하나와의 비교는 `scripts/eval/bench.mjs`로, 12월 31일의 둘째 의견 시험은 같은 코드를 이 컴퓨터에서 빌드한 사이트에서 했다. 12편 시험은 `docs/eval/code-vs-methods-v2.md`, Wilcoxon 논문 3회 실행은 `docs/eval/recorded-run.md`의 규칙으로 돌렸다. Otari 키는 잔액 $0.00이라 쓰지 못했다.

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
A published paper says it compared its groups with pairwise Wilcoxon tests. Line 64 of the R script its authors share runs pairwise t tests. Asked one general question three times, with a live model, our agents named the t tests every time. (We had developed them on this paper, among others.) [See both passages](https://agentic-paper-verifier.pages.dev/real-papers#code).

Paper & Pipeline Verifier is a website whose agents read a paper next to its code and numbers. They put the sentence and the line that do not fit side by side, and draft a neutral question for the authors. When a printed number does not fit, they can also ask another team's site for a second opinion, if you agree.

It is for authors before they submit a paper, and for reviewers, editors and readers before they trust one. Mismatches are common: in eight major psychology journals from 1985 to 2013, half of the papers with significance tests had at least one p value that does not match its test ([Nuijten et al., 2016](https://doi.org/10.3758/s13428-015-0664-2)).

## Try it without a key

1. **Paper against code.** Open [a published paper with its R script](https://agentic-paper-verifier.pages.dev/?example=code) and press the first question. In about 11 seconds the page replays a recorded live run, four times faster. The model's replies are word for word; the checks of its quotations and line numbers run again in your browser.
2. **A second opinion.** Press "Real paper", then the last suggested question. The page recomputes a published F test and asks whether it may contact Replication Desk, a site another team built. Press "Allow once".
3. **Two answers to compare.** Both sites get p = .058, not the printed .049. Replication Desk warns that the result may no longer be significant. Our page also reads the Wilks' Λ in that sentence. For two outcomes and two effect degrees of freedom it fits the printed p, so the F may be the misprint. Now a reviewer knows what to ask.

To run a live model, reload the page of step 1, press "Use a live model without a key" and "Use the shared free model", and ask the same question. It takes 1 to 2 minutes. All visitors share 44 requests a day, and a comparison usually takes 3 to 5. When they are used up, the page says so and the recorded run still works.

## What it does

- **Code against Methods, with a model you choose.** Open a PubMed Central paper by its DOI, then fetch its scripts from the GitHub or Zenodo repository it names, or attach them. One agent reads from the code to the paper, another from the paper to the code. Then a program, not a model, looks up every cited line, and every quotation of eight or more characters, in the files.
- **Printed numbers, with no key.** Fixed rules recompute p values, check ratios against their confidence intervals, and check means and percentages. If you agree, they also ask the OpenAlex catalogue whether the paper, or a work it cites, was retracted.
- **Evidence you can click.** A citation opens its sentence in the paper or its line in the code. Each mismatch comes with a question to copy to the authors.

## Does it work?

- **Planted contradictions, live model.** We froze the agents and committed the rules. Then separate AI sessions planted 36 contradictions in the scripts of 12 papers we had not used to build them. The agents reported 23 without a doubt (64%; 95% interval 44-80%, which allows for differences between papers) and marked 3 more uncertain. By a program's count they also flagged 6 of 36 steps where paper and script agree.
- **Printed p values, no key.** We drew 40 papers at random from a search of four journals. 11 of them had test results we could recompute, 75 in all. 11 of the 75, in 4 papers, do not match their printed p value. One prints t(149) = 1.301 with p = .044; that statistic gives p = .195. [All 11 are listed](https://agentic-paper-verifier.pages.dev/real-papers#p-values).
- **Newer papers, no key.** In 116 of 300 papers from September and October 2026 the page recomputed 1,922 test results and ratios. 15 did not fit; one of those was our mistake, since fixed. The other 184 papers had none it could use.
- **Retracted references, no key.** Of 3,000 papers from the same months, 26 cite a work that Retraction Watch lists as retracted. Our check names such a work for 24 of them, and lists the other two cases apart by a rule we added after seeing them.

[Methods, full tables and a comparison with statcheck](https://agentic-paper-verifier.pages.dev/real-papers#code-test), with where we departed from our own rules.

## Why an agentic website

- **The agents run in the reader's browser,** on the model the reader chose. With your own key, the paper and the key go to the API provider you chose and to no server of ours. With the shared free model, the paper and any code you attach go through our relay to OpenRouter.
- **It asks before an agent contacts an outside site, tool or database,** and shows the text that would be sent.
- **It works with sites we did not write.** On 30 December 2026 our runtime could load the agents of 418 of the 429 entries in the specification's site list. Our second opinion calls one of them, [Replication Desk](https://replication-desk.pages.dev/), built by another team. A live model made that call and met the four criteria we had set in both test runs on 31 December; three earlier rounds each had an answer that did not.
- **Other sites can call it.** [Reviewer Desk](https://apv-methods-critic.pages.dev/caller/), our demo page on another origin, runs the specification's reference runtime instead of ours and rechecks a published p value with our tool. Through WebMCP, a browser's own agent can call six keyless checks (Chrome, behind a flag).

## How we built it

- **An open agentic site.** It implements the Worldwide Agentic Web MVP Profile 0.3, and its public URL passes the specification's Stage 1 conformance check. So does our second site, Methods Critic, on the reference runtime. That check ran without a model key, so it skipped its one real-model request. Otari is the default model router, and visitors can pick another; the live runs above used a free model on OpenRouter.
- **Our own TypeScript browser runtime.** It validates a network before any model call and limits depth, steps and remote calls. Another site's tool bundle is checked against its published digest, then runs in its own Web Worker without network access.
- **Checks you can run.** [Eight checks based on the specification](https://agentic-paper-verifier.pages.dev/?spec-checks) run in your browser against stand-in sites: a partner never receives your key or private fields, and a call cycle, a declined call or a changed tool bundle is stopped.
- **Almost no server.** React, Vite and React Flow on Cloudflare Pages, with two small Workers: an MCP server and the relay to the shared free model. The relay stores no text; the model's provider may keep it.

## Challenges we ran into

- **Our first code comparison failed.** On 2 of 2 papers it gave no answer within 9 minutes. We rebuilt it as two parallel readers and a checking program, and tested it on new papers.
- **Running a stranger's code.** In our first sandbox one site's code could change another's verdicts. Each bundle now gets its own worker.

## Limits

- An answer is a list of places to look at. It does not say which side is right, or that a result would change.
- **Two agents were not clearly better than one plain prompt.** Both shared our numbered text and the program that looks up every citation. One prompt to the model of the same name found 30 of the 36 planted changes, 21 without a doubt, with 19 reading requests. Our two readers, run again on another day and counted the same way, found 29, 23 without a doubt, with 43. Each side flagged 6 steps that agree.
- Planted changes are probably easier to find than real ones, and none of the 36 swapped a statistical test, as in the Wilcoxon paper. The test had one free model and one run per paper. By our mistake it ran without the site's 60-second limit on thinking; the run on another day had it.
- In the first of these runs the answers also made 30 other definite claims. Two judge models, neither independent of the test, both agreed with 17; no person has checked them.
- The keyless rules read tables only in papers opened from PubMed Central. Scripts on OSF must be attached by hand.
- Without a key or the shared free model, fixed rules, a script or one recorded run take the model's part, also for other sites' agents. The checks themselves run for real, Replication Desk's included.
- We know of no other team's site that calls our network yet.

## What we learned

The hard part of an open agentic web is the boundary between sites: what may cross it, and what another site never gets. Building that into the runtime, and showing it on screen, mattered more than any prompt.

## What's next for Paper & Pipeline Verifier

- Real differences between code and Methods, checked by people, and the same test for other models.
- Fetching scripts from OSF projects and archives.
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

[`docs/devpost/`](devpost/)의 이미지 8장을 번호 순서대로 올리고, 각 이미지의 캡션 칸에 아래 영어 문장을 넣는다(140자 이하). 모두 Devpost 권장 비율 3:2(1920x1280) PNG이고 장당 1 MB 이하다. 필수 칸 "Screenshot of your website"에는 `2-whole-page.png`를 올린다.

- 화면은 모두 공개 사이트에서 키 없이 찍었다. 1번과 2번은 2026-12-26 실제 실행의 저장된 답을 지금 화면에 띄운 것이고, 공개가 승인된 차이만 보인다.
- 1·3·4·7·8번은 `docs/devpost/src/`의 같은 이름 HTML에 화면 조각이나 숫자를 얹어 만든다. 4번의 숫자는 `docs/eval/code-vs-methods-v2.md`의 Result 표에서, 7번의 숫자는 `docs/eval/printed-results.md`에서 가져왔다.
- 화면의 글이나 배치가 바뀌면 다시 찍는다.

| 파일 | 캡션 |
| - | - |
| `1-code-against-methods.png` | `Published paper we developed on: Methods say Wilcoxon, line 64 of its script runs t tests. A live run named both. Below: what to ask.` |
| `2-whole-page.png` | `The page after a recorded live run: paper sentence beside script line, line 64 opened on the left, and a question to copy to the authors.` |
| `3-second-opinion.png` | `No key: another team's site gets the same p for a published F test but reads it differently. Our page adds that the F may be the misprint.` |
| `4-planted-test.png` | `Planted test on 12 papers new to the agents, free live model: 23 of 36 contradictions found, 3 more uncertain, 6 false alarms on 36 steps.` |
| `5-consent.png` | `Before an agent contacts another team's site, the page asks: it names the site and shows the exact text that would be sent.` |
| `6-caller-site.png` | `The other way round: Reviewer Desk, on another origin and the spec's own runtime, loads our network after consent. Scripted model.` |
| `7-printed-numbers.png` | `No key: a published t test gives p = .195, not .044. In 300 newer papers, 15 of 1,922 results do not fit; one of the 15 was our mistake.` |
| `8-boundaries.png` | `Your own key goes only to your model's API, and other sites wait for your yes. Eight checks based on the specification run on the page.` |
