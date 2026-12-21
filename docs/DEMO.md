# 데모 영상 녹화 대본

Devpost 제출용 데모 영상(2분 미만)을 녹화하는 사람이 이 순서대로 화면을 조작하고 내레이션을 읽는다. 목표 길이는 1분 55초다.

## 제출 조건

공식 Devpost 페이지는 자동 수집을 막아 원문을 확인하지 못했다. 아래는 외부 공고 두 곳(startupgrantsindia.com, internshala.com)이 적은 조건이다. 녹화 전에 Devpost의 Rules 탭 원문과 대조한다.

- 길이: 2분 미만.
- 업로드: YouTube에 공개(Public)로 올린다.
- 내용: 브라우저에서 실제로 동작하는 모습을 보여 준다.
- 내레이션: 참가자 본인이 영어로 설명한다(AI 음성 아님).
- 제출물 언어: 영어.

## 녹화 준비

1. 화면 해상도 1920x1080, 브라우저 확대 100%, 전체 화면(F11)으로 `https://agentic-paper-verifier.pages.dev/`를 연다. 노트북 화면이 작으면 외부 모니터나 1920x1080 가상 화면을 쓴다. 1280x720에서는 그래프 글자가 작아진다.
2. 시크릿 창으로 연다. 저장된 키가 없어야 상단에 "Zero-Key Demo"가 뜬다. 동의는 페이지를 새로고침하면 잊히므로, 새로고침한 뒤에는 대화상자가 다시 나온다.
3. 테마는 하나로 정한다(라이트를 권장, 영상 압축 후에도 글자가 선명하다). 오른쪽 위 해·달 버튼으로 바꾼다.
4. 녹화 프로그램(예: OBS)은 1920x1080, 30fps로 둔다. 마우스 커서는 보이게 둔다.
5. 한 번 미리 돌려 본다. 각 장면의 실제 소요 시간(공개 사이트 기준): 검증 실행 약 15초(동의 대기 제외), 파트너 호출 약 5초, 외부 호출 시뮬레이션 약 5초. 보고서 `C1`을 펼쳤을 때 근거 `analysis/main.py line 16…` 앞에 조준 모양 아이콘이 있어야 한다. 없으면 배포된 사이트가 이 대본보다 오래된 것이다.
6. 리허설이 끝나면 페이지를 새로고침하고 녹화를 시작한다. 추천 질문 버튼은 대화가 비어 있을 때만 보이고, "Allow for this visit"로 허락한 동의도 새로고침해야 다시 묻는다.

## 장면 순서

내레이션은 약 270단어로, 분당 140단어 안팎으로 읽으면 1분 55초에 맞는다. 실행이 내레이션보다 빨리 끝나면 화면을 그대로 두고 문장을 마저 읽는다. 리허설에서 2분에 가까우면 마지막 장면의 "Bring your own key …" 문장을 뺀다(약 6초).

| 시간 | 화면에서 할 일 | 내레이션(영어로 읽는다) |
| - | - | - |
| 0:00-0:18 | 첫 화면을 그대로 보여 준다. 왼쪽 논문 제목에 커서를 잠깐 둔다. | "In eight major psychology journals, half the papers that use significance tests print a p value that doesn't match its own test statistic. Paper & Pipeline Verifier is an open agentic website: its agents check a paper against its own numbers, its analysis code and its public record." |
| 0:18-0:44 | 오른쪽 추천 질문 `Verify the key claims of this paper.`를 누른다. 실행 6초쯤에 동의 대화상자가 뜬다. OpenAlex 문장을 말할 때까지 열어 두고, 목적지(`https://api.openalex.org`)를 커서로 가리킨 뒤 `Allow`를 누른다. | "With no API key, the site replays the model's choices from a script, the partner's answer included, while the tools, consent prompts and limits run for real. Claim Extractor reads the paper; Evidence and Code Verifier recomputes the reported tests, a mean and a percentage, and reads the analysis code. Before any third-party contact, here OpenAlex, the page asks me." |
| 0:44-1:02 | 보고서가 나오면 `C1`을 펼친다. "line sixteen"을 말하면서 근거 `analysis/main.py line 16: alternative="greater"`를 눌러 왼쪽 코드 16번째 줄이 강조되는 것을 보여 준다(강조는 다른 근거를 누를 때까지 남는다). 이어서 `C6`을 펼치고 `Methods: two-tailed t tests…` 근거를 눌러 Methods 절을 보여 준다. | "Five of eight claims are contradicted. The headline result reports p equals .02, but the recomputed two-tailed p is .04. The evidence shows why: line sixteen runs a one-tailed test, while the Methods section says two-tailed." |
| 1:02-1:18 | 아래 입력창에 `Ask the methods critic whether the study design supports the causal claim.`를 붙여 넣고 `Send`를 누른다. 동의 대화상자에서 `apv-methods-critic.pages.dev`를 가리킨 뒤 `Allow`를 누른다. 그래프의 Methods Critic 노드가 점선 테두리(다른 사이트)로 동작하는 것을 보여 준다. | "Agents can call agents on other sites. The lead hands the design question to Methods Critic, a separate agent website. It loads into my browser only after I agree, and runs here, not on their server." |
| 1:18-1:40 | 오른쪽 위 `Agent Inspector`를 연다. `paper_verifier.network.json` 탭의 `Valid` 표시를 보여 준다. `Call simulator` 탭에서 `Run simulated call`을 누르고 동의 대화상자에서 `Allow`를 누른다. 대화 칸에 "Returned to https://caller.example" 아래 "inconsistent with reported p = .02"가 나오는 것을 보여 준다. | "Everything is published as open JSON: the manifest, the agent network and its links. Any agentic site can use this network as a tool. Here a simulated caller site asks about a p value, and our statistics tool runs in the caller's browser, in a sandboxed worker." |
| 1:40-1:55 | 모델 바의 공급자 목록을 펼쳐 Otari, OpenAI, Anthropic, Google Gemini, OpenRouter, Other (OpenAI-compatible)를 보여 주고 닫는다. 주소창이 보이지 않으면 주소를 말로 읽는다. | "Bring your own key from five providers or any OpenAI-compatible endpoint; it goes only to the one you pick. With no model at all, its rules found six mismatched p values in the 34 open-access papers we developed them on. Try it at agentic-paper-verifier.pages.dev." |

## 내레이션 전문

녹화 전에 소리 내어 두세 번 읽어 본다. 빈 줄은 장면이 바뀌는 곳이다. 숫자는 이렇게 읽는다: "p equals point oh two"(p = .02), "point oh four"(.04), "thirty-four"(34).

> In eight major psychology journals, half the papers that use significance tests print a p value that doesn't match its own test statistic. Paper & Pipeline Verifier is an open agentic website: its agents check a paper against its own numbers, its analysis code and its public record.
>
> With no API key, the site replays the model's choices from a script, the partner's answer included, while the tools, consent prompts and limits run for real. Claim Extractor reads the paper; Evidence and Code Verifier recomputes the reported tests, a mean and a percentage, and reads the analysis code. Before any third-party contact, here OpenAlex, the page asks me.
>
> Five of eight claims are contradicted. The headline result reports p equals .02, but the recomputed two-tailed p is .04. The evidence shows why: line sixteen runs a one-tailed test, while the Methods section says two-tailed.
>
> Agents can call agents on other sites. The lead hands the design question to Methods Critic, a separate agent website. It loads into my browser only after I agree, and runs here, not on their server.
>
> Everything is published as open JSON: the manifest, the agent network and its links. Any agentic site can use this network as a tool. Here a simulated caller site asks about a p value, and our statistics tool runs in the caller's browser, in a sandboxed worker.
>
> Bring your own key from five providers or any OpenAI-compatible endpoint; it goes only to the one you pick. With no model at all, its rules found six mismatched p values in the 34 open-access papers we developed them on. Try it at agentic-paper-verifier.pages.dev.

## 내레이션 뜻(한국어)

읽는 사람이 뜻을 확인하는 용도다. 영상에서는 위 영어 문장만 읽는다.

1. 주요 심리학 학술지 여덟 곳에서 유의성 검정을 쓰는 논문의 절반이 자기 검정 통계량과 맞지 않는 p 값을 적고 있다. 이 사이트는 열린 에이전트 웹사이트로, 에이전트가 논문을 그 논문 자신의 숫자, 분석 코드, 공개 기록과 견준다.
2. 키가 없으면 모델의 선택을 대본으로 재생하고(파트너의 답도), 도구·동의 요청·한도는 실제로 돈다. Claim Extractor가 논문을 읽고, Evidence and Code Verifier가 보고된 검정·평균·비율을 다시 계산하고 분석 코드를 읽는다. OpenAlex 같은 제3자에 연락하기 전에는 페이지가 나에게 묻는다.
3. 주장 8개 중 5개가 반박됐다. 대표 결과는 p = .02라고 적었지만 양측으로 다시 계산하면 .04다. 근거가 이유를 보여 준다. 16번째 줄은 단측 검정을 돌리는데, Methods 절은 양측이라고 쓴다.
4. 에이전트는 다른 사이트의 에이전트를 부를 수 있다. 리드가 설계 질문을 별도 에이전트 웹사이트인 Methods Critic에 넘긴다. 그것은 내가 동의한 뒤에만 내 브라우저로 불려 와, 그 사이트 서버가 아니라 여기서 돈다.
5. 매니페스트, 에이전트 네트워크, 연결 정보가 모두 열린 JSON으로 공개돼 있다. 어떤 에이전트 사이트든 이 네트워크를 도구로 쓸 수 있다. 여기서는 가상의 호출 사이트가 p 값을 묻고, 우리 통계 도구가 호출한 쪽 브라우저의 격리된 워커에서 돈다.
6. 공급자 다섯 곳이나 OpenAI 호환 주소에 자기 키를 쓸 수 있고, 키는 고른 곳에만 간다. 모델 없이 규칙만으로, 규칙을 만들 때 쓴 오픈 액세스 논문 34편에서 맞지 않는 p 값 6개를 찾았다. agentic-paper-verifier.pages.dev에서 써 보라.

시간이 남으면 넣을 수 있는 장면: 예제 논문의 다섯째 예시 질문("Is the effect size d = 0.54 consistent…")을 누르면 Effect Size Checker가 다른 출처의 MCP 서버를 부른다. 매번 `Allow`로 답하면 동의 창이 세 번(서버 연결 1번, 도구 호출 2번) 뜨고, `Allow for this visit`을 고르면 줄어든다. 동의를 바로 누르면 약 7초 걸린다(로컬 측정). 내레이션 예: "Effect sizes go to an MCP server on another site, again only after you agree."

## 녹화 뒤 확인

- 길이가 2분 미만인지 확인한다(YouTube 업로드 화면에 표시된다).
- 화면에 API 키, 개인 이메일, 브라우저 북마크가 보이지 않는지 확인한다.
- 보고서 판정 수(지지 1, 반박 5, 불확실 1, 확인 불가 1)가 내레이션과 맞는지 확인한다.
