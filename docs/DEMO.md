# 데모 영상 녹화 대본

Devpost 제출용 데모 영상(2분 미만)을 녹화하는 사람이 이 순서대로 화면을 조작하고 내레이션을 읽는다. 목표 길이는 1분 50초다.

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

내레이션은 약 250단어로, 분당 140단어 안팎으로 읽으면 1분 50초에 맞는다. 실행이 내레이션보다 빨리 끝나면 화면을 그대로 두고 문장을 마저 읽는다.

| 시간 | 화면에서 할 일 | 내레이션(영어로 읽는다) |
| - | - | - |
| 0:00-0:16 | 첫 화면을 그대로 보여 준다. 왼쪽 논문 제목에 커서를 잠깐 둔다. | "Published papers often report statistics that don't add up, and reviewers rarely recompute them. Paper & Pipeline Verifier is an open agentic website: its agents check a paper against its own numbers, its analysis code and its public record." |
| 0:16-0:42 | 오른쪽 추천 질문 `Verify the key claims of this paper.`를 누른다. 실행 7초쯤에 동의 대화상자가 뜬다. OpenAlex 문장을 말할 때까지 열어 두고, 목적지(`https://api.openalex.org`)를 커서로 가리킨 뒤 `Allow`를 누른다. | "With no API key, the site replays a model's choices from a script, while the tools, consent prompts and partner calls run for real. The lead agent delegates. Claim Extractor reads the paper; Evidence and Code Verifier recomputes the reported tests, a mean and a percentage, and reads the analysis code. Before any third-party contact, here OpenAlex, the page asks me." |
| 0:42-1:00 | 보고서가 나오면 `C1`을 펼친다. "line sixteen"을 말하면서 근거 `analysis/main.py line 16: alternative="greater"`를 눌러 왼쪽 코드 16번째 줄이 강조되는 것을 보여 준다(강조는 다른 근거를 누를 때까지 남는다). 이어서 `C6`을 펼치고 `Methods: two-tailed t tests…` 근거를 눌러 Methods 절을 보여 준다. | "Five of eight claims are contradicted. The headline result reports p equals .02, but the recomputed two-tailed p is .04. Click the evidence, and the code shows why: line sixteen runs a one-tailed test, while the Methods section says two-tailed." |
| 1:00-1:16 | 아래 입력창에 `Ask the methods critic whether the study design supports the causal claim.`를 붙여 넣고 `Send`를 누른다. 동의 대화상자에서 `apv-methods-critic.pages.dev`를 가리킨 뒤 `Allow`를 누른다. 그래프의 Methods Critic 노드가 점선 테두리(다른 사이트)로 동작하는 것을 보여 준다. | "Agents can call agents on other sites. The lead hands the design question to Methods Critic, a separate agent website. Its network loads into my browser only after I agree, and runs here, not on their server." |
| 1:16-1:38 | 오른쪽 위 `Agent Inspector`를 연다. `paper_verifier.network.json` 탭의 `Valid` 표시를 보여 준다. `Call simulator` 탭에서 `Run simulated call`을 누르고 동의 대화상자에서 `Allow`를 누른다. 답에 "inconsistent with reported p = .02"가 나오는 것을 보여 준다. | "Everything is published as open JSON: the manifest, the agent network and its links. Any agentic site can use this network as a tool. Here a simulated caller site asks about a p value, and our statistics tool runs in the caller's browser, in a sandboxed worker." |
| 1:38-1:50 | 모델 바의 공급자 목록을 펼쳐 Otari, OpenAI, Anthropic, Google Gemini, OpenRouter, Other (OpenAI-compatible)를 보여 주고 닫는다. 주소창이 보이지 않으면 주소를 말로 읽는다. | "Bring your own key from five providers or any OpenAI-compatible endpoint; it goes only to the one you pick. Built on the Worldwide Agentic Web specification. Try it at agentic-paper-verifier.pages.dev." |

시간이 남으면 넣을 수 있는 장면: 예제 논문의 다섯째 예시 질문("Is the effect size d = 0.54 consistent…")을 누르면 Effect Size Checker가 다른 출처의 MCP 서버를 부른다. 매번 `Allow`로 답하면 동의 창이 세 번(서버 연결 1번, 도구 호출 2번) 뜨고, `Allow for this visit`을 고르면 줄어든다. 동의를 바로 누르면 약 7초 걸린다(로컬 측정). 내레이션 예: "Effect sizes go to an MCP server on another site, again only after you agree."

## 녹화 뒤 확인

- 길이가 2분 미만인지 확인한다(YouTube 업로드 화면에 표시된다).
- 화면에 API 키, 개인 이메일, 브라우저 북마크가 보이지 않는지 확인한다.
- 보고서 판정 수(지지 1, 반박 5, 불확실 1, 확인 불가 1)가 내레이션과 맞는지 확인한다.
