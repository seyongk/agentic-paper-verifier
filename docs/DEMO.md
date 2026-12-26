# 데모 영상 녹화 대본

Devpost 제출용 데모 영상(2분 미만)의 대본이다. 화면은 Claude 세션이 실제 사이트를 자동으로 조작해 찍고 자막까지 넣으므로, 참가자는 아래 "목소리 녹음"만 하면 된다. 목표 길이는 1분 50초 안팎이다. 직접 화면을 찍고 싶으면 "녹화 준비"부터 따른다.

## 제출 조건

2026-12-19에 사용자가 Devpost 규정 페이지와 개요 페이지에서 확인한 조건이다.

- 길이: 2분 미만.
- 업로드: YouTube에 공개(Public)로 올린다.
- 내용: 브라우저에서 실제로 동작하는 모습을 보여 준다.
- 내레이션: 참가자 본인이 영어로 설명한다(AI 음성 아님).
- 제출물 언어: 영어.
- 허락받지 않은 제3자 상표와 저작권 음악을 넣지 않는다.

## 목소리 녹음

1. 대본이 확정된 뒤에 녹음한다(확정되면 `docs/GOAL.md`의 `사용자:` 항목에 적는다). 조용한 방에서 휴대폰 녹음 앱을 켜고 아래 "내레이션 전문"의 일곱 문단을 차례로 읽는다. 보통 말하는 속도면 1분 40초쯤 걸린다.
2. 문단 사이는 2초쯤 쉬고, 문장 사이는 짧게 쉰다. 쉬는 곳을 기준으로 화면을 맞추므로 문장 가운데에서는 길게 멈추지 않는다.
3. 틀리면 그 문단을 처음부터 다시 읽는다. 틀린 부분을 지우기 어려우면 문단마다 따로 녹음해 `1.m4a`부터 `7.m4a`까지 이름을 붙인다.
4. 파일을 이 리포가 있는 컴퓨터의 `~/workspace/apv-private-notes/video/voice/`에 넣고 Claude 세션에 알린다. 세션이 화면과 합쳐 영상(mp4)과 영어 자막 파일(srt)을 만든다.
5. 완성본을 보고 YouTube에 공개(Public)로 올린 뒤 주소를 Devpost 초안에 붙인다.

## 녹화 준비

창을 두 개 쓴다. 같은 브라우저 프로필에서 새로 열거나 새로고침한 탭은 저장한 키를 읽으므로, 실제 모델 장면은 일반 창(창 1), 키 없는 장면은 시크릿 창(창 2)에서 찍는다.

1. 화면 해상도 1920x1080, 브라우저 확대 100%, 전체 화면(F11). 노트북 화면이 작으면 외부 모니터나 1920x1080 가상 화면을 쓴다. 1280x720에서는 그래프 글자가 작아진다.
2. 테마는 하나로 정한다(라이트를 권장, 영상 압축 후에도 글자가 선명하다). 오른쪽 위 해·달 버튼으로 바꾼다.
3. 녹화 프로그램(예: OBS)은 1920x1080, 30fps로 둔다. 마우스 커서는 보이게 둔다.
4. 창 1(일반 창):
   1. [OSF](https://osf.io/smu45/files/osfstorage/681b03f48349892c55c0dc89)에서 저자의 `S3.R`을 내려받는다.
   2. `https://agentic-paper-verifier.pages.dev/?paper=10.1371/journal.pone.0326750`을 연다. 논문이 저절로 열린다.
   3. 논문 제목 아래 `Attach code`로 `S3.R`을 붙인다.
   4. `Use your own model`을 펼쳐 OpenRouter 키(`sk-or-…`)를 붙여 넣고 `Save key`를 누른 뒤 다시 접는다. 모델은 `nvidia/nemotron-3.5-super-vl:free`가 저절로 들어간다. 위쪽 배지가 "Live model"로 바뀐다. 키를 넣는 화면은 녹화하지 않는다.
   5. 무료 한도는 하루 50회이고 09:00 KST에 새로 생긴다. 공개 사이트의 공유 무료 모델을 쓰는 방문자가 같은 한도에서 44회까지 쓸 수 있으므로 09:00 KST 직후에 찍는다. 한 번 실행에 3-4회 쓴다.
   6. 2026-12-26에 같은 질문을 세 번 했을 때 43-93초 걸렸고 세 번 모두 64번째 줄을 지목했다. 답은 매번 조금 다르다. 끝까지 답이 나온 첫 실행을 쓰고, 마음에 드는 답이 나올 때까지 되풀이하지 않는다. 64번째 줄이 빠진 답이 나오면 아래 "키 없이 찍는 첫 장면"으로 바꾼다.
5. 창 2(시크릿 창). 저장된 키가 없어야 위쪽에 "Zero-Key Demo"가 뜬다.
   1. 첫 탭: `https://agentic-paper-verifier.pages.dev/real-papers#code-test`, 확대 150%. 심은 차이 시험의 표다.
   2. 둘째 탭: `https://agentic-paper-verifier.pages.dev/`를 열고 왼쪽 위 `Real paper`를 누른다. 오른쪽 제안 질문의 맨 끝이 `Ask Replication Desk for a second opinion on F (4, 436) = 2.304, p = 0.049.`다.
   3. 셋째 탭: `https://apv-methods-critic.pages.dev/caller/`, 확대 150%. 입력칸에 출판된 논문의 값 `t (149) = 1.301, p= 0.044`가 이미 들어 있다.
   4. 넷째 탭: `https://agentic-paper-verifier.pages.dev/?spec-checks`. 여는 즉시 검사 8개가 한 번 돈다.
6. 키 없는 장면을 한 번씩 미리 돌려 본다. 공개 사이트에서 잰 Replication Desk 호출 시간은 약 4초다(동의를 기다리는 시간 제외). Replication Desk는 다른 팀의 사이트라 녹화하는 날 멈춰 있을 수 있다. 그때는 `No`까지만 찍고 `Allow once` 부분을 뺀다. 내레이션에서는 "If I agree, both sites get the same p value."를 빼고, 앞에서 `Verify the key claims of this paper.`를 돌려 나온 보고서의 Λ 설명을 보여 준다.
7. 리허설이 끝나면 창 2의 둘째 탭과 셋째 탭을 새로고침하고, 둘째 탭에서 `Real paper`를 다시 누른다. 동의와 대화는 새로고침해야 잊힌다. 창 1을 새로고침했으면 `S3.R`을 다시 붙인다.
8. 녹화가 끝나면 창 1에서 `Forget key`를 누른다.

## 장면 순서

결과를 먼저 보여 주고, 실제 모델이 그 결과를 찾는 과정과 시험 결과를 보여 준 뒤, 다른 사이트와 묻고 답하는 장면으로 간다. 자세한 숫자는 화면 자막으로 보여 주고 소리로는 몇 개만 읽는다. 내레이션은 214단어로, 분당 120단어로 읽으면 1분 47초쯤 걸린다. 창 1은 실행부터 질문 복사까지 한 번에 찍고, 편집에서 첫째·둘째·마지막 장면으로 나눠 쓴다. 실행이 내레이션보다 빨리 끝나면 화면을 그대로 두고 문장을 마저 읽고, 늦게 끝나면 빨리 감는다.

| 시간 | 화면에서 할 일 | 자막(편집 때 넣는다) | 내레이션(영어로 읽는다) |
| - | - | - | - |
| 0:00-0:13 | 창 1. 실행이 끝난 뒤의 화면으로 시작한다(둘째 장면과 한 번에 찍고 편집 때 이 부분을 맨 앞에 둔다). 넓게 열린 보고서에서 Wilcoxon 문장의 줄을 펼쳐 둔 채(보고서는 첫 문제 줄을 펼친 채 열린다. 다른 줄이면 접고 Wilcoxon 줄을 펼친다), 근거 `Methods: “A Pairwise Wilcox test …”`를 눌러 왼쪽 논문에 표시된 문장을 보여 주고, 이어서 `S3.R line 64: pairwise.t.test(…)`를 눌러 스크립트 64번째 줄 강조를 보여 준다. | `Published paper, used in development, doi:10.1371/journal.pone.0326750 · Methods: pairwise Wilcoxon · script line 64: pairwise.t.test` | "This published paper says it compared its groups with Wilcoxon tests. Line sixty-four of the script its authors share runs t tests. Our agents found that." |
| 0:13-0:32 | 창 1의 실행 과정. 입력창에 `Does the attached code do what this paper says was done? List every difference, each with the file, the line number and the paper's sentence.`를 붙여 넣고 `Send`. 그래프에서 `Code Reader`와 `Methods Reader`가 함께 켜지는 것을 가리킨다. 대화 칸에는 두 방향의 대조 수(`N comparisons so far`)가 늘어난다. 기다리는 시간은 편집 때 빨리 감고 배속과 실제 걸린 초를 자막에 적는다. 답이 나오면 약 1초 뒤 보고서가 저절로 넓게 열린다. | `Live run · nvidia/nemotron-3.5-super-vl:free · the visitor's own key, sent only to OpenRouter` (빨리 감는 동안 위쪽에 `sped up N× · took NN s`) | "Here is the live run, on an open agentic website. One agent reads from the code to the paper, another from the paper to the code. Then a program, not the model, checks the quotations and line numbers." |
| 0:32-0:51 | 창 2의 첫 탭(`/real-papers#code-test`)의 표. `26 of 36`, `23 of 36`, `6 of 36` 행을 차례로 가리킨다. | `12 papers new to the agents · 23 found + 3 uncertain = 26 of 36 (95% interval 53-86%) · 6 false alarms on 36 steps that agree` | "In the scripts of twelve new papers we planted thirty-six contradictions. With a free model, our agents found twenty-three, marked three more as uncertain, and raised six false alarms. So an answer is a list of places to look." |
| 0:51-1:21 | 창 2의 둘째 탭(`Real paper`를 눌러 둔 화면). 제안 질문 `Ask Replication Desk for a second opinion on F (4, 436) = 2.304, p = 0.049.`를 누른다. 동의 대화상자의 `replication-desk.pages.dev`와 `Request`의 문장을 가리키고 `No`. 그래프의 Replication Desk에 `You declined this call`이 뜬다. 같은 질문을 입력창에 붙여 넣어 다시 보내고 `Allow once`. 노드에 `On its page: check_passage`가 뜨고 답이 나온다(약 4초). 답의 첫 줄 `Both sites get p = .0577`을 가리키고, 이어서 같은 문단의 `This page also checked the Wilks’ Λ`를 가리킨다. | `Published paper, doi:10.3389/fpsyg.2025.1612768 · no key, no model: fixed rules · Replication Desk's check is its own` | "With no key, fixed rules check printed numbers. Here, F and p do not fit. We can ask Replication Desk, another team's site. If I say no, it gets nothing. If I agree, both sites get the same p value. But our page sees a number beside it that fits the printed p. So the F may be the misprint." |
| 1:21-1:32 | 창 2의 셋째 탭(`Reviewer Desk`). 제목 위에 적힌 `https://apv-methods-critic.pages.dev`를 가리키고 `Ask the verifier`를 누른다. 동의 대화상자에 `Allow`. 답의 `p = 0.1953`과 `What ran in this browser`의 세 단계를 커서로 짚는다. | `Published p = .044, recomputed .195 (doi:10.1186/s40359-025-03823-5) · the specification's reference runtime · scripted model` | "It works the other way too: our Reviewer Desk, on another origin, loads this network and rechecks a published p value." |
| 1:32-1:38 | 창 2의 넷째 탭(`/?spec-checks`). `Run all`을 누르고 `8 of 8 passed`를 가리킨 뒤 첫 두 검사(열쇠, 비공개 항목)를 보여 준다. | `agentic-paper-verifier.pages.dev/?spec-checks · checks from the specification, run against stand-in sites` | "Eight checks on the page show what partner sites never get." |
| 1:38-1:52 | 창 1로 돌아간다. 펼쳐 둔 Wilcoxon 줄의 `Copy a question for the authors`를 누른다(`Copied`로 바뀐다). 입력창에 붙여 넣어 질문 전체를 보여 주고 보내지는 않는다. 끝의 `Do the paper and the code describe the same step here?`를 가리킨다. | `agentic-paper-verifier.pages.dev` | "It is made for authors and reviewers: one click copies a question, not an accusation. Try it at agentic-paper-verifier.pages.dev." |

## 내레이션 전문

녹화 전에 소리 내어 두세 번 읽어 본다. 빈 줄은 장면이 바뀌는 곳이다.

> This published paper says it compared its groups with Wilcoxon tests. Line sixty-four of the script its authors share runs t tests. Our agents found that.
>
> Here is the live run, on an open agentic website. One agent reads from the code to the paper, another from the paper to the code. Then a program, not the model, checks the quotations and line numbers.
>
> In the scripts of twelve new papers we planted thirty-six contradictions. With a free model, our agents found twenty-three, marked three more as uncertain, and raised six false alarms. So an answer is a list of places to look.
>
> With no key, fixed rules check printed numbers. Here, F and p do not fit. We can ask Replication Desk, another team's site. If I say no, it gets nothing. If I agree, both sites get the same p value. But our page sees a number beside it that fits the printed p. So the F may be the misprint.
>
> It works the other way too: our Reviewer Desk, on another origin, loads this network and rechecks a published p value.
>
> Eight checks on the page show what partner sites never get.
>
> It is made for authors and reviewers: one click copies a question, not an accusation. Try it at agentic-paper-verifier.pages.dev.

## 내레이션 뜻(한국어)

읽는 사람이 뜻을 확인하는 용도다. 영상에서는 위 영어 문장만 읽는다.

1. 이 출판 논문은 집단을 Wilcoxon 검정으로 비교했다고 적었다. 저자들이 공개한 스크립트의 64번째 줄은 t 검정을 돌린다. 우리 에이전트가 찾았다.
2. 열린 에이전트 웹사이트에서 실제로 실행한 모습이다. 한 에이전트는 코드에서 논문으로, 다른 에이전트는 논문에서 코드로 읽는다. 그다음 모델이 아니라 프로그램이 인용과 줄 번호를 확인한다.
3. 새 논문 12편의 스크립트에 모순 36곳을 심었다. 우리 에이전트가 무료 모델로 23곳을 찾았고, 3곳은 불확실하다고 표시했고, 거짓 경보를 6건 냈다. 그러니 답은 살펴볼 곳의 목록이다.
4. 키가 없으면 정해진 규칙이 인쇄된 숫자를 검사한다. 여기서는 F와 p가 서로 맞지 않는다. 다른 팀의 사이트 Replication Desk에 물을 수 있다. 거절하면 그 사이트는 아무것도 받지 않는다. 동의하면 두 사이트가 같은 p값을 얻는다. 그런데 우리 페이지는 그 옆에 인쇄된 p와 맞는 숫자가 하나 더 있는 것을 본다. 그러니 F가 오타일 수 있다.
5. 반대 방향도 된다. 다른 출처에 있는 우리 Reviewer Desk가 이 네트워크를 불러와 출판된 논문의 p값을 다시 검사한다.
6. 페이지에서 바로 도는 검사 여덟 개가 상대 사이트에 절대 가지 않는 것이 무엇인지 보여 준다.
7. 저자와 심사자를 위해 만들었다. 한 번 누르면 비난이 아니라 질문이 복사된다. agentic-paper-verifier.pages.dev에서 써 보라.

## 키 없이 찍는 첫 장면

키를 쓰지 않거나 실제 실행이 실패하면 창 1로 찍는 세 장면(첫째, 둘째, 마지막)을 아래로 바꾼다. 나머지는 같다. 창 2에 `/real-papers#code` 탭과 `https://agentic-paper-verifier.pages.dev/` 탭을 하나씩 더 열어 둔다.

| 시간 | 화면에서 할 일 | 자막 | 내레이션 |
| - | - | - | - |
| 0:00-0:13 | `/real-papers#code` 탭. `One paper’s code against its Methods` 아래 나란히 놓인 두 칸에서 `Pairwise Wilcox test`, `64`, `pairwise.t.test`를 차례로 가리킨다. | 위 표와 같다 | 위 표와 같다 |
| 0:13-0:32 | 사이트 탭. `Verify the key claims of this paper.`를 누른다. OpenAlex 동의에 `Allow once`. 실행(약 14초) 동안 그래프를 따라가고, 약 5초부터 오른쪽 대화 칸에 뜨는 `Printed numbers recomputed so far: 4 do not fit, 1 fits`를 가리킨다. 보고서가 `C1`을 펼친 채 열리면 `analysis/main.py line 16: alternative="greater"`를 눌러 16번째 줄 강조를 보여 준다. | `fictional sample, model scripted · Methods: two-tailed · code line 16: one-tailed` | "Here they are at work, on a fictional sample paper with the model's part scripted. One agent lists the claims, one checks the numbers and the code. One click opens the line: a one-tailed test, where the Methods say two-tailed." |
| 1:38-1:52 | 같은 탭의 보고서에서 펼쳐진 `C1`의 `Copy a question for the authors`를 누르고, 입력창에 붙여 넣어 보여 준다(보내지 않는다). | 위 표와 같다 | 위 표와 같다 |

실제 모델 실행 기록의 재생이 사이트에 공개되면(`docs/GOAL.md`의 `사용자:` 항목) 키 없이도 `/?example=code`에서 창 1의 세 장면을 찍을 수 있다(실행 약 11초). 자막에 "recorded live run, replayed 4× faster"를 단다.

시간이 남으면 넣을 수 있는 장면: `Real paper`에서 `Verify the key claims of this paper.`(동의 두 번, 약 5초, 빨강 배지 "1 with numbers that disagree"). 또는 예제 논문의 다섯째 예시 질문("Is the effect size d = 0.54 consistent…")을 누르면 Effect Size Checker가 다른 출처의 MCP 서버를 불러, 그룹당 30명이면 d = 0.736 이상만 80% 검정력으로 잡는다고 답한다. 내레이션 예: "Effect sizes go to an MCP server on another site, again only after you agree."

## YouTube에 올릴 때 넣을 글

제목(100자 제한)과 설명이다. 공개 범위는 공개(Public), 시청자층은 "아니요, 아동용이 아닙니다"로 고른다. 자막은 세션이 만든 srt 파일을 영어 자막으로 올린다.

```text
Paper & Pipeline Verifier: open agents that check a paper against its own code
```

```text
Browser agents read a published paper next to its analysis code and its printed numbers. They name the line or number that does not fit, quote the sentence it contradicts, and ask you before they contact another site.

Try it, no key needed: https://agentic-paper-verifier.pages.dev/
What it found in real papers: https://agentic-paper-verifier.pages.dev/real-papers

Papers on screen, quoted with their DOI: doi:10.1371/journal.pone.0326750 and doi:10.3389/fpsyg.2025.1612768 (both CC BY 4.0), doi:10.1186/s40359-025-03823-5. A difference between a paper and its code does not say which side is right.

Made for the Open Agentic Web Challenge.
```

## 녹화 뒤 확인

- 길이가 2분 미만인지 확인한다(YouTube 업로드 화면에 표시된다).
- 공개 승인을 받지 않은 보고서 줄이 읽히지 않는지 확인한다(자동 촬영은 흐리게 찍는다).
- 화면에 API 키, 개인 이메일, 브라우저 북마크가 보이지 않는지 확인한다.
- 둘째 의견의 답이 `Both sites get p = .0577`로 시작하고 This page가 Λ를 말하는지, (키 없이 찍었으면) 예제 논문 보고서가 반박 5를 보이는지 확인한다(내레이션과 맞는지).
- 빨리 감은 구간의 자막에 배속과 실제 걸린 초가 적혀 있고, 화면의 답이 내레이션(64번째 줄, t 검정)과 맞는지 확인한다.
