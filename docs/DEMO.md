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
5. 한 번 미리 돌려 본다. 각 장면의 실제 소요 시간(공개 사이트 기준): 실제 논문 검사 약 5초, 예제 논문 검증 약 15초(동의 대기 제외), 파트너 호출 약 5초. 보고서 `C1`을 펼쳤을 때 근거 `analysis/main.py line 16…` 앞에 조준 모양 아이콘이 있어야 한다. 없으면 배포된 사이트가 이 대본보다 오래된 것이다.
6. 리허설이 끝나면 페이지를 새로고침하고 녹화를 시작한다. 추천 질문 버튼은 대화가 비어 있을 때만 보이고, "Allow this site for this visit"로 허락한 동의도 새로고침해야 다시 묻는다.

## 장면 순서

실제 논문으로 시작한다. 심사위원 패널이 "키 없이, 각본 없이 실제 논문에서 찾은 것"을 가장 먼저 보여 주라고 했고, 가상 호출자 장면은 시뮬레이션이라 줄였다. 내레이션은 약 245단어로, 분당 140단어 안팎으로 읽으면 1분 50초 안팎이다. 실행이 내레이션보다 빨리 끝나면 화면을 그대로 두고 문장을 마저 읽는다. 동의 대화상자는 MCP 서버만 `Allow this site for this visit`로, 나머지는 `Allow`로 답한다(MCP 서버는 그 한 번으로 도구 호출까지 허락된다).

| 시간 | 화면에서 할 일 | 내레이션(영어로 읽는다) |
| - | - | - |
| 0:00-0:12 | 첫 화면을 그대로 보여 준다. | "From 1985 to 2013, in eight major psychology journals, half the papers that used significance tests printed a p value that didn't match its own test statistic. Here, agents check a paper against its own numbers, code and public record." |
| 0:12-0:42 | 왼쪽 위 `Real paper`를 누르고 오른쪽 `Verify the key claims of this paper.`를 누른다. 동의 대화상자 두 개가 나온다. MCP 서버 연결에 `Allow this site for this visit`(도구 호출은 다시 묻지 않는다), OpenAlex에 `Allow`. 보고서가 나오면 `C2`를 펼치고 "Wilks"로 시작하는 문장을 커서로 따라간다. | "This is a published 2025 paper, quoted under CC BY. There is no key and no script: fixed rules recompute every printed result. Three sets of printed numbers disagree. The MANOVA prints F equals 2.304 with p equals .049, but that F gives .058. The rules don't stop there: the Wilks' lambda printed beside it gives .048, so the misprint is the F, not the conclusion." |
| 0:42-1:05 | 왼쪽 위 `Sample`을 누르고 `Verify the key claims of this paper.`를 누른다. OpenAlex 동의에 `Allow`. 보고서에서 `C1`을 펼치고 근거 `analysis/main.py line 16: alternative="greater"`를 눌러 왼쪽 코드 16번째 줄 강조를 보여 준다. | "Statistics checkers stop at the numbers. This one also reads the code. On a fictional paper with planted errors, where the model's part is replayed, the headline p of .02 is really .04: line sixteen runs a one-tailed test, while the Methods section says two-tailed." |
| 1:05-1:22 | 입력창에 `Ask the methods critic whether the study design supports the causal claim.`를 붙여 넣고 `Send`. 동의 대화상자의 `apv-methods-critic.pages.dev`를 가리킨 뒤 `Allow`. 그래프의 점선 Methods Critic 노드를 가리킨다. | "Agents call agents on other sites. The lead asks Methods Critic, a separate agent website, which loads into my browser only after I agree; here its answer is replayed." |
| 1:22-1:38 | 오른쪽 위 `Agent Inspector`를 열고 `paper_verifier.network.json` 탭의 `Valid` 표시를 보여 준 뒤 닫는다. | "The manifest and network are public JSON. Any agentic site can list this network as a tool; in a runtime that runs coded tools, as ours does, its statistics checks then run in that site's visitor's browser, sandboxed." |
| 1:38-1:55 | 위쪽 `Found in real papers`를 누른다. 새 탭의 표(40편, 11행)를 보여 주고 "Changes" 표시가 있는 행을 커서로 가리킨다. | "On forty papers the rules had never seen, they found eleven printed p values that don't match their own statistics, each with its DOI. Try it at agentic-paper-verifier.pages.dev." |

실제 모델 장면(2026-12-22 이후 녹화한 실행이 있으면): 1:22-1:38 장면 대신 실제 모델 실행을 빨리 감아 12초 넣고 화면 아래에 "live model, sped up ×20"과 모델 이름·날짜를 단다. 내레이션: "With a key, a live model runs the same agents; here a free model, sped up."

## 내레이션 전문

녹화 전에 소리 내어 두세 번 읽어 본다. 빈 줄은 장면이 바뀌는 곳이다. 숫자는 이렇게 읽는다: "two point three oh four"(2.304), "point oh four nine"(.049), "point oh five eight"(.058), "point oh four eight"(.048), "p of point oh two"(.02), "forty"(40), "eleven"(11).

> From 1985 to 2013, in eight major psychology journals, half the papers that used significance tests printed a p value that didn't match its own test statistic. Here, agents check a paper against its own numbers, code and public record.
>
> This is a published 2025 paper, quoted under CC BY. There is no key and no script: fixed rules recompute every printed result. Three sets of printed numbers disagree. The MANOVA prints F equals 2.304 with p equals .049, but that F gives .058. The rules don't stop there: the Wilks' lambda printed beside it gives .048, so the misprint is the F, not the conclusion.
>
> Statistics checkers stop at the numbers. This one also reads the code. On a fictional paper with planted errors, where the model's part is replayed, the headline p of .02 is really .04: line sixteen runs a one-tailed test, while the Methods section says two-tailed.
>
> Agents call agents on other sites. The lead asks Methods Critic, a separate agent website, which loads into my browser only after I agree; here its answer is replayed.
>
> The manifest and network are public JSON. Any agentic site can list this network as a tool; in a runtime that runs coded tools, as ours does, its statistics checks then run in that site's visitor's browser, sandboxed.
>
> On forty papers the rules had never seen, they found eleven printed p values that don't match their own statistics, each with its DOI. Try it at agentic-paper-verifier.pages.dev.

## 내레이션 뜻(한국어)

읽는 사람이 뜻을 확인하는 용도다. 영상에서는 위 영어 문장만 읽는다.

1. 1985년부터 2013년까지 주요 심리학 학술지 여덟 곳에서 유의성 검정을 쓰는 논문의 절반이 자기 검정 통계량과 맞지 않는 p 값을 적었다. 여기서는 에이전트가 논문을 그 논문 자신의 숫자, 코드, 공개 기록과 견준다.
2. 이것은 2025년에 출판된 실제 논문으로, CC BY로 인용했다. 키도 각본도 없다. 정해진 규칙이 인쇄된 결과를 모두 다시 계산한다. 인쇄된 숫자 세 묶음이 서로 맞지 않는다. MANOVA는 F = 2.304, p = .049로 적었지만 그 F는 .058을 준다. 규칙은 거기서 멈추지 않는다. 옆에 적힌 Wilks' Λ가 .048을 주므로, 잘못 인쇄된 것은 결론이 아니라 F다.
3. 통계 검사기는 숫자에서 멈춘다. 이것은 코드도 읽는다. 오류를 심은 가상 논문(모델 부분은 재생)에서 대표 p = .02는 실제로 .04다. 16번째 줄이 단측 검정을 돌리는데 Methods 절은 양측이라고 쓴다.
4. 에이전트는 다른 사이트의 에이전트를 부른다. 리드가 별도 에이전트 웹사이트인 Methods Critic에 묻고, 그것은 내가 동의한 뒤에만 내 브라우저로 불려 온다. 여기서 그 답은 재생이다.
5. 매니페스트와 네트워크는 공개 JSON이다. 어떤 에이전트 사이트든 이 네트워크를 도구로 등록할 수 있고, 우리 것처럼 코드 도구를 돌리는 런타임이면 통계 검사가 그 사이트 방문자의 브라우저에서 격리된 채 돈다.
6. 규칙이 한 번도 본 적 없는 논문 40편에서, 자기 통계량과 맞지 않게 인쇄된 p 값 11개를 DOI와 함께 찾았다. agentic-paper-verifier.pages.dev에서 써 보라.

시간이 남으면 넣을 수 있는 장면: 예제 논문의 다섯째 예시 질문("Is the effect size d = 0.54 consistent…")을 누르면 Effect Size Checker가 다른 출처의 MCP 서버를 불러, 그룹당 30명이면 d = 0.736 이상만 80% 검정력으로 잡는다고 답한다. 내레이션 예: "Effect sizes go to an MCP server on another site, again only after you agree."

## 녹화 뒤 확인

- 길이가 2분 미만인지 확인한다(YouTube 업로드 화면에 표시된다).
- 화면에 API 키, 개인 이메일, 브라우저 북마크가 보이지 않는지 확인한다.
- 실제 논문 보고서가 "3 numbers disagree", 예제 논문 보고서가 반박 5를 보이는지 확인한다(내레이션과 맞는지).
