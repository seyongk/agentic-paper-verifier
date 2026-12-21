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
6. 둘째 탭에 `https://agentic-paper-verifier.pages.dev/real-papers`를 열어 둔다(첫 장면).
7. 셋째 탭에 `https://apv-methods-critic.pages.dev/caller/`를 열어 둔다(1:20 장면). 입력칸에 `t(58) = 2.10, p = .02`가 이미 들어 있다.
8. 리허설이 끝나면 첫 탭과 셋째 탭을 새로고침하고 녹화를 시작한다. 추천 질문 버튼은 대화가 비어 있을 때만 보이고, "Allow this site for this visit"로 허락한 동의도 새로고침해야 다시 묻는다.

## 장면 순서

발견으로 시작한다. 심사위원 패널(2026-12-21 3회차)이 빈 첫 화면 12초, 숫자가 많은 내레이션, JSON 화면 16초를 약점으로 꼽았다. 그래서 첫 장면은 실제 논문에서 찾은 불일치 표이고, 숫자는 화면 자막으로 보여 주고 소리로는 몇 개만 읽는다. 내레이션은 약 220단어로, 분당 125단어 안팎으로 천천히 읽으면 1분 45초 안팎이다. 실행이 내레이션보다 빨리 끝나면 화면을 그대로 두고 문장을 마저 읽는다. 동의 대화상자는 MCP 서버만 `Allow this site for this visit`로, 나머지는 `Allow`로 답한다(MCP 서버는 그 한 번으로 도구 호출까지 허락된다).

| 시간 | 화면에서 할 일 | 자막(편집 때 넣는다) | 내레이션(영어로 읽는다) |
| - | - | - | - |
| 0:00-0:10 | 미리 열어 둔 둘째 탭의 `Found in real papers` 표를 보여 주고, 첫 행 `t (149) = 1.301, p= 0.044`와 `0.1953`, `Changes`를 커서로 가리킨다. | `printed p = .044 → recomputed p = .195` | "This published paper prints a p value of .044. Its own test statistic gives .195. In forty papers our keyless rules had never seen, they found eleven mismatches like it, each with its DOI." |
| 0:10-0:40 | 첫 탭으로 돌아가 왼쪽 위 `Real paper`, 오른쪽 `Verify the key claims of this paper.`를 누른다. 동의 대화상자 두 개: MCP 서버 연결에 `Allow this site for this visit`, OpenAlex에 `Allow`. 보고서가 나오면 대화 칸 머리의 `Wide report`를 누르고 `C2`를 펼쳐 "If so, the printed F"로 끝나는 문장을 커서로 따라간다. | `F gives p = .058 · Wilks' Λ gives p = .048` | "Here is one, live. A published paper, quoted under CC BY, with no key and no script: fixed rules recompute the printed results they recognize. The MANOVA's F disagrees with its p. But the Wilks' lambda printed beside it agrees with the p, so the F is the likely misprint, and recomputing from Wilks' lambda still gives a significant result." |
| 0:40-1:03 | `Show agents`를 누르고 왼쪽 위 `Sample`을 누른다. 대화 끝에 "A different paper is on the left now" 아래 예시 질문이 나오면 `Verify the key claims of this paper.`를 누른다. OpenAlex 동의에 `Allow`. 보고서에서 `C1`을 펼치고 근거 `analysis/main.py line 16: alternative="greater"`를 눌러 왼쪽 코드 16번째 줄 강조를 보여 준다. | `Methods: two-tailed · code line 16: one-tailed` | "Statistics checkers stop at the numbers. These agents also read the code. On a fictional paper with planted errors, where the model's part is replayed, line sixteen runs a one-tailed test while the Methods section says two-tailed, so the headline p of .02 is really .04." |
| 1:03-1:20 | 입력창에 `Ask the methods critic whether the study design supports the causal claim.`를 붙여 넣고 `Send`. 동의 대화상자의 `apv-methods-critic.pages.dev`를 가리킨 뒤 `Allow`. 그래프의 점선 Methods Critic 노드를 가리킨다. | `apv-methods-critic.pages.dev · loaded after consent` | "Agents call agents on other sites. The lead asks Methods Critic, a separate agent website, which loads into my browser only after I agree." |
| 1:20-1:40 | 셋째 탭(`Reviewer Desk`)으로 옮겨 주소창의 `apv-methods-critic.pages.dev/caller`를 가리키고 `Ask the verifier`를 누른다. 동의 대화상자에 `Allow`. 답과 `What ran in this browser`의 세 단계를 커서로 짚는다. | `another origin · the specification's reference runtime · scripted model` | "It works the other way too. Reviewer Desk, our demo page on another origin, runs the specification's reference runtime, not ours. After I agree, it loads our network, and our tool recomputes the p value right there." |
| 1:40-1:55 | 왼쪽 위 `Paste`를 누르고 `PMCID or DOI` 칸에 `10.3389/fpsyg.2025.1612768`을 넣어 `Open from PubMed Central`을 누른다. 본문 전체가 열리는 것을 보여 준다. | `agentic-paper-verifier.pages.dev` | "Paste a paper, open a PDF, or open an open-access paper from PubMed Central by its DOI. The number check needs no key; with a key, live agents read the rest, including the code. Try it at agentic-paper-verifier.pages.dev." |

실제 모델 장면(2026-12-22 이후 녹화한 실행이 있으면): 0:40-1:03 장면을 그 실행으로 바꾼다. 빨리 감아 넣고 화면 아래에 "live model, sped up ×20"과 모델 이름·날짜를 단 뒤, 같은 방식으로 16번째 줄 근거를 누른다. 내레이션의 "where the model's part is replayed"를 "here a free live model, sped up,"으로 바꾼다.

## 내레이션 전문

녹화 전에 소리 내어 두세 번 읽어 본다. 빈 줄은 장면이 바뀌는 곳이다. 숫자는 이렇게 읽는다: "point oh four four"(.044), "point one nine five"(.195), "forty"(40), "eleven"(11), "p of point oh two"(.02), "point oh four"(.04).

> This published paper prints a p value of .044. Its own test statistic gives .195. In forty papers our keyless rules had never seen, they found eleven mismatches like it, each with its DOI.
>
> Here is one, live. A published paper, quoted under CC BY, with no key and no script: fixed rules recompute the printed results they recognize. The MANOVA's F disagrees with its p. But the Wilks' lambda printed beside it agrees with the p, so the F is the likely misprint, and recomputing from Wilks' lambda still gives a significant result.
>
> Statistics checkers stop at the numbers. These agents also read the code. On a fictional paper with planted errors, where the model's part is replayed, line sixteen runs a one-tailed test while the Methods section says two-tailed, so the headline p of .02 is really .04.
>
> Agents call agents on other sites. The lead asks Methods Critic, a separate agent website, which loads into my browser only after I agree.
>
> It works the other way too. Reviewer Desk, our demo page on another origin, runs the specification's reference runtime, not ours. After I agree, it loads our network, and our tool recomputes the p value right there.
>
> Paste a paper, open a PDF, or open an open-access paper from PubMed Central by its DOI. The number check needs no key; with a key, live agents read the rest, including the code. Try it at agentic-paper-verifier.pages.dev.

## 내레이션 뜻(한국어)

읽는 사람이 뜻을 확인하는 용도다. 영상에서는 위 영어 문장만 읽는다.

1. 이 출판 논문은 p = .044라고 적었다. 그런데 자기 검정 통계량은 .195를 준다. 우리 규칙은 한 번도 본 적 없는 논문 40편에서 이런 불일치 11개를 DOI와 함께 찾았다.
2. 그중 하나를 직접 돌려 본다. CC BY로 인용한 출판 논문이고, 키도 각본도 없다. 정해진 규칙이 알아보는 인쇄된 결과를 다시 계산한다. MANOVA의 F가 p와 맞지 않는다. 그런데 옆에 적힌 Wilks' Λ는 p와 맞으므로, F가 오인쇄로 보이고 Wilks' Λ로 다시 계산해도 결과는 유의하다.
3. 통계 검사기는 숫자에서 멈춘다. 이 에이전트들은 코드도 읽는다. 오류를 심은 가상 논문(모델 부분은 재생)에서 16번째 줄은 단측 검정을 돌리는데 Methods 절은 양측이라고 써서, 대표 p = .02는 실제로 .04다.
4. 에이전트는 다른 사이트의 에이전트를 부른다. 리드가 별도 에이전트 웹사이트인 Methods Critic에 묻고, 그것은 내가 동의한 뒤에만 내 브라우저로 불려 온다.
5. 반대 방향도 된다. 다른 출처에 있는 우리 시연 페이지 Reviewer Desk는 우리 런타임이 아니라 규격의 참조 런타임으로 돈다. 내가 동의하면 우리 네트워크를 불러오고, 우리 도구가 바로 그 자리에서 p값을 다시 계산한다.
6. 논문을 붙여 넣거나, PDF를 열거나, PubMed Central의 공개 논문을 DOI로 열어 보라. 숫자 검사는 키가 필요 없고, 키가 있으면 실제 에이전트가 코드까지 나머지를 읽는다. agentic-paper-verifier.pages.dev에서 써 보라.

시간이 남으면 넣을 수 있는 장면: `Agent Inspector`의 `§6 checks`에서 `Run all`(대역 사이트로 하는 자체 시험). 또는 예제 논문의 다섯째 예시 질문("Is the effect size d = 0.54 consistent…")을 누르면 Effect Size Checker가 다른 출처의 MCP 서버를 불러, 그룹당 30명이면 d = 0.736 이상만 80% 검정력으로 잡는다고 답한다. 내레이션 예: "Effect sizes go to an MCP server on another site, again only after you agree."

## 녹화 뒤 확인

- 길이가 2분 미만인지 확인한다(YouTube 업로드 화면에 표시된다).
- 화면에 API 키, 개인 이메일, 브라우저 북마크가 보이지 않는지 확인한다.
- 실제 논문 보고서가 "2 numbers disagree"(C1, C2)와 판단 필요 1(C3, η²는 Λ와 맞고 오인쇄로 보이는 F와만 다름), 예제 논문 보고서가 반박 5를 보이는지 확인한다(내레이션과 맞는지).
