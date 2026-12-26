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

창을 두 개 쓴다. 같은 브라우저 프로필에서 새로 열거나 새로고침한 탭은 저장한 키를 읽으므로, 실제 모델 장면은 일반 창(창 1), 키 없는 장면은 시크릿 창(창 2)에서 찍는다.

1. 화면 해상도 1920x1080, 브라우저 확대 100%, 전체 화면(F11). 노트북 화면이 작으면 외부 모니터나 1920x1080 가상 화면을 쓴다. 1280x720에서는 그래프 글자가 작아진다.
2. 테마는 하나로 정한다(라이트를 권장, 영상 압축 후에도 글자가 선명하다). 오른쪽 위 해·달 버튼으로 바꾼다.
3. 녹화 프로그램(예: OBS)은 1920x1080, 30fps로 둔다. 마우스 커서는 보이게 둔다.
4. 창 1(일반 창):
   1. [OSF](https://osf.io/smu45/files/osfstorage/681b03f48349892c55c0dc89)에서 저자의 `S3.R`을 내려받는다.
   2. `https://agentic-paper-verifier.pages.dev/?paper=10.1371/journal.pone.0326750`을 연다. 논문이 저절로 열린다.
   3. 논문 제목 아래 `Attach code`로 `S3.R`을 붙인다.
   4. `Use your own model`을 펼쳐 OpenRouter 키(`sk-or-…`)를 붙여 넣고 `Save key`를 누른 뒤 다시 접는다. 모델은 `nvidia/nemotron-3.5-super-vl:free`가 저절로 들어간다. 위쪽 배지가 "Live model"로 바뀐다. 키를 넣는 화면은 녹화하지 않는다.
   5. 무료 한도는 하루 50회이고 09:00 KST에 새로 생긴다. 한 번 실행에 3-4회 쓴다. 리허설 한 번과 녹화 한 번이면 넉넉하다.
   6. 2026-12-26에 같은 질문을 세 번 했을 때 43-93초 걸렸고 세 번 모두 64번째 줄을 지목했다. 답은 매번 조금 다르다. 끝까지 답이 나온 첫 실행을 쓰고, 마음에 드는 답이 나올 때까지 되풀이하지 않는다. 64번째 줄이 빠진 답이 나오면 아래 "키 없이 찍는 첫 장면"으로 바꾼다.
5. 창 2(시크릿 창). 저장된 키가 없어야 위쪽에 "Zero-Key Demo"가 뜬다.
   1. 첫 탭: `https://agentic-paper-verifier.pages.dev/real-papers#code-test`, 확대 150%.
   2. 둘째 탭: `https://agentic-paper-verifier.pages.dev/`.
   3. 셋째 탭: `https://apv-methods-critic.pages.dev/caller/`, 확대 150%. 입력칸에 출판된 논문의 값 `t (149) = 1.301, p= 0.044`가 이미 들어 있다.
6. 키 없는 장면을 한 번씩 미리 돌려 본다. 공개 사이트에서 잰 시간: Replication Desk 호출 약 4초, 실제 논문 검사 약 5초(동의를 기다리는 시간 제외). Replication Desk는 다른 팀의 사이트라 녹화하는 날 멈춰 있을 수 있다. 그때는 `Ask the methods critic whether the study design supports the causal claim.`를 쓰고, 내레이션의 "Replication Desk checks … not point oh two."를 "the other site's agent loads into this page and answers."로, 자막의 앞부분을 `Methods Critic: a second site we built`로 바꾼다.
7. 리허설이 끝나면 창 2의 둘째 탭과 셋째 탭을 새로고침한다. 동의와 대화는 새로고침해야 잊힌다. 창 1을 새로고침했으면 `S3.R`을 다시 붙인다.
8. 녹화가 끝나면 창 1에서 `Forget key`를 누른다.

## 장면 순서

실제 모델이 실제 논문의 코드를 읽는 장면으로 시작한다. 숫자는 화면 자막으로 보여 주고 소리로는 몇 개만 읽는다. 내레이션은 229단어로, 분당 120단어로 읽으면 1분 55초쯤 걸린다. 실행이 내레이션보다 빨리 끝나면 화면을 그대로 두고 문장을 마저 읽고, 늦게 끝나면 편집 때 빨리 감는다.

| 시간 | 화면에서 할 일 | 자막(편집 때 넣는다) | 내레이션(영어로 읽는다) |
| - | - | - | - |
| 0:00-0:13 | 창 1(실제 모델). 왼쪽 논문의 제목과 `S3.R` 표시를 커서로 가리킨다. 입력창에 `Does the attached code do what this paper says was done? List every difference, each with the file, the line number and the paper's sentence.`를 붙여 넣고 `Send`. | `published paper, doi:10.1371/journal.pone.0326750 · live free model` | "This published paper says it compared its groups with pairwise Wilcoxon tests. Its authors share their R script. Does the script do that?" |
| 0:13-0:41 | 그래프에서 `Code Reader`와 `Methods Reader`가 함께 켜지는 것을 가리킨다. 기다리는 시간은 편집 때 빨리 감고 배속과 실제 걸린 초를 자막에 적는다. 답이 나오면 약 1초 뒤 보고서가 저절로 넓게 열린다. Wilcoxon 문장의 줄을 펼치고 근거 `S3.R line 64: pairwise.t.test(…)`를 눌러 왼쪽 스크립트 64번째 줄 강조를 보여 준다. | `live run, sped up N× (took NN s) · nvidia/nemotron-3.5-super-vl:free` | "Two agents read at once, one from the code to the paper, one from the paper to the code. Then a program, not the model, checks every quotation and line number. And here it is: line sixty-four runs pairwise t tests. One click opens the line." |
| 0:41-1:01 | 창 2의 첫 탭(`/real-papers#code-test`) 표. `26 of 36`과 `6 of 36` 행을 가리킨다. | `26 of 36 planted changes found (95% interval 53-86%) · 6 false alarms on 36 agreeing steps · 2026-12-26` | "How often does it find other differences we plant? We froze the agents, then planted thirty-six contradictions in the scripts of twelve new papers. A free model found twenty-six, with six false alarms. So an answer is a list of places to look, not a verdict." |
| 1:01-1:21 | 창 2의 둘째 탭(예제 논문). 예시 질문 `Ask Replication Desk for a second opinion on t(58) = 2.10, p = .02.`를 누른다. 동의 대화상자의 `replication-desk.pages.dev`와 `Request`의 문장을 가리키고 `No`. 그래프의 Replication Desk에 `You declined this call`이 뜬다. 같은 질문을 입력창에 붙여 넣어 다시 보내고 `Allow`. 노드에 `On its page: check_passage`가 뜨고 답이 나온다(약 4초). 답의 `p = .0401`을 가리킨다. | `Replication Desk: a site of another team · fictional sample, scripted model · consent and both checks are real` | "Agents here can ask other teams' sites, and the page asks me first. If I say no, that site gets nothing. If I agree, Replication Desk checks the same result with its own tool, on its own page. It gets point oh four, not point oh two." |
| 1:21-1:37 | 창 2의 셋째 탭(`Reviewer Desk`). 제목 위에 적힌 `https://apv-methods-critic.pages.dev`를 가리키고 `Ask the verifier`를 누른다. 동의 대화상자에 `Allow`. 답의 `p = 0.1953`과 `What ran in this browser`의 세 단계를 커서로 짚는다. | `published p = .044, recomputed .195 (doi:10.1186/s40359-025-03823-5) · the specification's reference runtime · scripted model` | "It works the other way too. Reviewer Desk, our demo page on another origin, runs the specification's own runtime. After I agree, it loads our network, and our tool recomputes a published p value there." |
| 1:37-1:54 | 창 2의 둘째 탭에서 왼쪽 위 `Real paper`를 누르고, 대화 끝의 "A different paper is on the left now" 아래 `Verify the key claims of this paper.`를 누른다. 동의 대화상자 두 개: MCP 서버 연결에 `Allow this site for this visit`, OpenAlex에 `Allow`. 실행(약 5초)과 동의는 편집 때 줄인다. 보고서의 `2 numbers disagree`와 `C2`의 쉬운 말 한 줄("The printed F and p do not fit each other…")을 가리킨다. | `published paper (excerpt), no key, no model · agentic-paper-verifier.pages.dev` | "And with no key at all, fixed rules recompute p values from a published paper's test statistics. Here an F and its p value do not fit each other. Try it at agentic-paper-verifier.pages.dev." |

## 내레이션 전문

녹화 전에 소리 내어 두세 번 읽어 본다. 빈 줄은 장면이 바뀌는 곳이다.

> This published paper says it compared its groups with pairwise Wilcoxon tests. Its authors share their R script. Does the script do that?
>
> Two agents read at once, one from the code to the paper, one from the paper to the code. Then a program, not the model, checks every quotation and line number. And here it is: line sixty-four runs pairwise t tests. One click opens the line.
>
> How often does it find other differences we plant? We froze the agents, then planted thirty-six contradictions in the scripts of twelve new papers. A free model found twenty-six, with six false alarms. So an answer is a list of places to look, not a verdict.
>
> Agents here can ask other teams' sites, and the page asks me first. If I say no, that site gets nothing. If I agree, Replication Desk checks the same result with its own tool, on its own page. It gets point oh four, not point oh two.
>
> It works the other way too. Reviewer Desk, our demo page on another origin, runs the specification's own runtime. After I agree, it loads our network, and our tool recomputes a published p value there.
>
> And with no key at all, fixed rules recompute p values from a published paper's test statistics. Here an F and its p value do not fit each other. Try it at agentic-paper-verifier.pages.dev.

## 내레이션 뜻(한국어)

읽는 사람이 뜻을 확인하는 용도다. 영상에서는 위 영어 문장만 읽는다.

1. 이 출판 논문은 집단 쌍마다 Wilcoxon 검정으로 비교했다고 적었다. 저자들은 R 스크립트를 공개했다. 스크립트도 그렇게 하는가?
2. 에이전트 둘이 동시에 읽는다. 하나는 코드에서 논문으로, 하나는 논문에서 코드로. 그다음 모델이 아니라 프로그램이 인용과 줄 번호를 모두 확인한다. 여기 있다. 64번째 줄은 집단 쌍마다 t 검정을 돌린다. 한 번 누르면 그 줄이 열린다.
3. 일부러 심은 다른 차이는 얼마나 자주 찾을까? 에이전트를 고정한 뒤 새 논문 12편의 스크립트에 모순 36곳을 심었다. 무료 모델이 26곳을 찾고 6곳을 잘못 지목했다. 그러니 답은 판결이 아니라 살펴볼 곳의 목록이다.
4. 여기 에이전트는 다른 팀의 사이트에 물을 수 있고, 그 전에 페이지가 나에게 먼저 묻는다. 거절하면 그 사이트는 아무것도 받지 않는다. 동의하면 Replication Desk가 자기 페이지에서 자기 도구로 같은 결과를 검사한다. .02가 아니라 .04가 나온다.
5. 반대 방향도 된다. 다른 출처에 있는 우리 시연 페이지 Reviewer Desk는 규격의 자체 런타임으로 돈다. 내가 동의하면 우리 네트워크를 불러오고, 우리 도구가 그 자리에서 출판된 논문의 p값을 다시 계산한다.
6. 키가 전혀 없어도 정해진 규칙이 출판 논문의 검정 통계량에서 p값을 다시 계산한다. 여기서는 F와 p값이 서로 맞지 않는다. agentic-paper-verifier.pages.dev에서 써 보라.

## 키 없이 찍는 첫 장면

키를 쓰지 않거나 실제 실행이 실패하면 앞의 두 장면(0:00-0:41)을 아래로 바꾼다. 나머지는 같다.

| 시간 | 화면에서 할 일 | 자막 | 내레이션 |
| - | - | - | - |
| 0:00-0:14 | 창 2에 `/real-papers#code` 탭을 하나 더 열어 두고, `One paper's code against its Methods` 표 첫 행의 Wilcoxon, `pairwise.t.test`, `64`를 차례로 가리킨다. | `published paper, doi:10.1371/journal.pone.0326750 · Methods: pairwise Wilcoxon · script, line 64: pairwise.t.test` | "This published paper says it compared its groups with pairwise Wilcoxon tests. The R script its authors share runs pairwise t tests, on line sixty-four. Our agents found that by reading the two side by side." |
| 0:14-0:41 | 창 2의 둘째 탭에서 `Verify the key claims of this paper.`를 누른다. OpenAlex 동의에 `Allow`. 실행(약 14초) 동안 그래프를 따라간다. 보고서가 열리면 `C1`을 펼치고 `analysis/main.py line 16: alternative="greater"`를 눌러 16번째 줄 강조를 보여 준다. 그다음 장면을 위해 `Show agents`를 누른다. | `fictional sample, model scripted · Methods: two-tailed · code line 16: one-tailed` | "Here they are at work, on a fictional sample paper with the model's part scripted. A lead agent delegates: one agent lists the claims, one recomputes the statistics and reads the code, one writes the report. One click on the evidence opens the line: a one-tailed test, where the Methods say two-tailed." |

실제 모델 실행 기록의 재생이 사이트에 공개되면(`docs/GOAL.md`의 `사용자:` 항목) 키 없이도 `/?example=code`에서 첫 두 장면을 찍을 수 있다(약 11초). 자막에 "recorded live run, replayed 4× faster"를 단다.

시간이 남으면 넣을 수 있는 장면: `Agent Inspector`의 `Spec checks`에서 `Run all`(대역 사이트로 하는 자체 시험). 또는 예제 논문의 다섯째 예시 질문("Is the effect size d = 0.54 consistent…")을 누르면 Effect Size Checker가 다른 출처의 MCP 서버를 불러, 그룹당 30명이면 d = 0.736 이상만 80% 검정력으로 잡는다고 답한다. 내레이션 예: "Effect sizes go to an MCP server on another site, again only after you agree."

## 녹화 뒤 확인

- 길이가 2분 미만인지 확인한다(YouTube 업로드 화면에 표시된다).
- 화면에 API 키, 개인 이메일, 브라우저 북마크가 보이지 않는지 확인한다.
- 실제 논문 보고서가 "2 numbers disagree"(C1, C2)와 판단 필요 1(C3, η²는 Λ와 맞고 오인쇄로 보이는 F와만 다름), (키 없이 찍었으면) 예제 논문 보고서가 반박 5를 보이는지 확인한다(내레이션과 맞는지).
- 빨리 감은 구간의 자막에 배속과 실제 걸린 초가 적혀 있고, 화면의 답이 내레이션(64번째 줄, t 검정)과 맞는지 확인한다.
