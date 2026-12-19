# 목표

Open Agentic Web Challenge(Devpost, 제출 마감 2027-01-12 01:00 KST) 1위를 목표로, 표준 오픈 웹 기술로 만든 오픈 에이전틱 웹사이트 **Agentic Paper & Pipeline Verifier**(가칭)를 풀스택으로 만든다. 코어는 나중에 AI Co-Scientist Challenge Korea 2027(Track 2) 연구용 에이전트로 쓸 수 있게 모듈로 나눈다.

이 문서는 작업하면서 계속 고친다. 새로 알게 된 사실, 설계 결정, 진행 상태, 다음 할 일은 바로 여기에 반영한다. 목표, 마감, 성공 조건을 바꾸는 것은 사용자 승인 후에만 한다.

## 마일스톤

| 마일스톤 | 마감(KST) | 완료 기준 |
| - | - | - |
| MVP | 2026-12-27 23:59 | 코어 런타임과 동작하는 웹 UI. 로컬에서 적합성 검사 통과 |
| 최종 폴리싱 | 2027-01-07 23:59 | HTTPS 배포, 공개 URL로 적합성 검사 통과, 16:9 2분 데모 영상 녹화 준비 완료 |

## 심사가 실제로 보는 것

- 1단계는 통과·탈락 판정이다. 제출 기간 시작 시점의 [Worldwide Agentic Web MVP 규격](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)을 지키는지, 그 리포의 `conformance/check_site.mjs`로 판정한다.
- 2단계는 같은 비중의 네 기준으로 점수를 매긴다: 기술 구현(규격 활용 포함), 디자인, 잠재 영향, 아이디어의 질.
- 제출 마감은 2027-01-11 08:00 PST(2027-01-12 01:00 KST)다. 참가 신청도 이때까지 열려 있고, 따로 앞선 신청 마감은 찾지 못했다(Devpost 페이지 검색 요약, 주최 측 발표, 외부 공고 3곳).
- 제출물: 사이트 URL, 설명, 2분 미만 데모 영상(외부 공고 기준). 데모 시나리오는 1분 50초 안팎으로 짠다.
- 심사 2027-01-11부터 01-18까지, 발표는 01-19 무렵(Davos).
- 참가 자격: 거주 국가의 성년, Devpost 표준 제외국(예: 브라질, 퀘벡, 러시아, 크림, 쿠바, 이란, 북한)을 뺀 모든 국가. Devpost 규정 페이지는 자동 수집을 막아 원문으로 확인하지 못했다(사용자 확인 필요).

## 요구사항

1. 규격 준수: `agent-manifest.json`, Neuro SAN 데이터 모델을 따르는 네트워크 정의(JSON), `links.json`을 공개(CORS 허용)하고, TypeScript 브라우저 런타임(`packages/core`)으로 네트워크를 실행한다.
2. 멀티 에이전트 파이프라인: Claim Extractor, Evidence & Code Verifier, Synthesis 에이전트가 브라우저에서 협업하고, 근거 도구(사이트 액션이나 MCP)를 쓰며, 동의를 받은 뒤 다른 출처의 에이전트 네트워크를 불러온다. 다른 사이트도 우리 네트워크를 불러올 수 있다.
3. 웹 UI(`apps/web`):
   - 실행 중 에이전트 협업을 노드 그래프와 스트리밍 로그로 보여 준다.
   - 공개 JSON 파일을 보여 주는 Agent Inspector와 외부 호출 시뮬레이터를 둔다.
   - OpenAI, Anthropic, Gemini 키를 넣는 BYOK와, 심사위원이 키 없이 바로 써 보는 경로를 둔다.
   - 16:9 2분 데모 녹화에 맞는 배치, 다크·라이트 테마를 갖춘다.

## 역할 분담

| 담당 | 범위 |
| - | - |
| Claude Code | `packages/core`, `apps/web`, `docs/ARCHITECTURE.md`, `packages/core/src/types.ts` |
| Codex | `tests/`, `packages/validator-cli`, 배포 설정 |

두 담당 사이의 계약은 `docs/ARCHITECTURE.md`와 `packages/core/src/types.ts`다.

## 작업 규칙

1. 적합성 검사가 먼저다. 마일스톤 완료를 주장하기 전에 규격 리포의 `conformance/check_site.mjs`로 사이트를 검사하고 결과를 커밋이나 아래 진행 상태에 남긴다. 1단계 FAIL이면 다른 일보다 먼저 고친다.
2. `docs/ARCHITECTURE.md`와 `packages/core/src/types.ts`는 코드와 같은 커밋에서 맞춘다.
3. Conventional Commits로 작게 커밋하고 `origin`(비공개 리포 `seyongk/agentic-paper-verifier`)에 push한다.
4. 사용자에게 먼저 묻는 일: 목표나 성공 조건 변경, 리포 공개, 라이선스 선택, 비용 지출(유료 추론, 유료 호스팅), 데이터 삭제.
5. API 키는 커밋하거나 로그에 남기지 않는다. BYOK 키는 방문자 브라우저에만 둔다.

## 개선·검토 반복

2027-01-07 23:59 KST(최종 폴리싱 마감)까지 아래 한 바퀴를 반복한다. 그 뒤는 사용자가 영상을 녹화하고 제출하는 기간이므로 사이트를 바꾸지 않는다. goal 판정 모델은 명령을 실행하거나 파일을 읽지 못하고 대화에 나온 내용만 보므로, 판정에 쓰일 근거는 응답 본문에 적는다.

1. 시작: 이 문서를 다시 읽고 `TZ=Asia/Seoul date`를 실행한다.
2. 고르기: 할 일 하나를 고른다. 우선순위는 1단계 FAIL, 데모 흐름이 깨지는 결함, 아래 진행 상태의 미완료 항목(`사용자:` 항목 제외), 개선 후보 순이다. 같은 순위 안에서는 2단계 기준(기술 구현, 디자인, 잠재 영향, 아이디어의 질)에 더 크게 걸리는 것을 먼저 한다.
3. 개선: 구현하고 `tsc --noEmit`, `vite build`, Node 종단 시험(데모 검증 흐름과 파트너 호출 흐름)을 통과시킨다.
4. 검토:
   - 로컬 적합성 검사로 1단계 PASS가 그대로인지 확인한다.
   - 화면을 바꿨으면 1920x1080 라이트·다크 스크린샷을 찍어 직접 본다.
   - 독립 검토를 받는다. Codex에는 `codex exec -s read-only`로 바뀐 모듈 전체와 관련 `docs/ARCHITECTURE.md` 절을 stdin으로 넘기고, 검토 범위와 범위 밖을 적는다. Codex를 쓸 수 없으면(사용 한도 등) 새 서브에이전트에 내 결론 없이 코드만 넘기고, 응답에 그 사실을 적는다. 키나 비밀값은 넘기지 않는다.
   - 중대 지적은 이 바퀴 안에서 고치고 다시 검토한다. 중대 지적은 1단계 FAIL, 데모 흐름 중단, 키나 비공개 소스 노출, 틀린 검증 판정이다. 나머지는 개선 후보에 적는다.
5. 반영: 커밋하고 push한다. 사이트가 바뀌었으면 `docs/ARCHITECTURE.md`의 명령으로 배포하고 공개 URL 적합성 검사를 다시 돌린다. 진행 상태와 개선 후보를 고친다.
6. 바퀴 보고: 응답에 날짜 출력, 한 일, 검토 결과(적합성 검사 결과, 독립 검토의 중대 지적 수), 커밋 해시를 적는다.

- 개선 후보가 비면 심사 관점 전체 검토를 한다. 공개 사이트를 1분 50초 데모 순서로 돌려 스크린샷을 찍고, 독립 검토자에게 2단계 네 기준별 약점을 찾게 한다. 두 번 연속 할 만한 후보가 나오지 않으면 멈추고 사용자에게 보고한다.
- 사용자 판단이 필요한 일(작업 규칙 4번)은 `사용자:` 항목으로 적고 다른 일로 넘어간다. 답을 기다리며 멈추지 않는다.
- 2027-01-04 00:00 KST부터는 새 기능을 넣지 않고 결함 수정과 화면·문구 다듬기만 한다.
- 턴을 끝낼 때 dev 서버 같은 백그라운드 작업을 남기지 않는다. 백그라운드 작업이 돌고 있으면 goal 판정이 미뤄져 반복이 멈춘다.
- Codex는 2026-12-24 22:12 KST까지 사용 한도에 걸려 있다(2026-12-19 확인). 그때까지는 서브에이전트로 독립 검토를 받는다.

### 개선 후보

검토에서 나온 지적 중 그 바퀴에 고치지 않은 것을 적는다. 고친 항목은 지운다(이력은 커밋에 남는다).

- 우리 네트워크의 toolbox 항목 값(`"toolbox": "website_<name>"`)은 페이지에 등록된 액션인지 검사하지 않는다(값에 오타가 있으면 실행 때 그 도구만 빠진다). 공개 네트워크의 사이트 액션 6개가 모두 이 형식이므로, 페이지 자기 네트워크를 검사할 때(`siteActions`) toolbox 값도 등록 여부를 확인한다.
- coded tool 워커는 자기 CSP 중 문자열 실행 차단만 스스로 확인한다. 네트워크 차단(`connect-src 'none'`)도 콘솔 오류를 내지 않고 확인할 방법을 찾아 넣는다.
- 실행 중 불려 온 사이트(다른 사이트를 부르는 쪽이 아니라 불리는 쪽, 예: MCP 서버)도 리드 위 줄에 놓여, 그 연결선이 리드 노드를 가로지를 수 있다. 부르는 쪽과 불리는 쪽을 구분해 배치한다.
- 배포 빌드에서 `APV_METHODS_CRITIC_URL`을 빠뜨리면 파트너 슬롯이 빈 채 배포되고 공개 URL 적합성 검사도 PASS(P5 "No partner")다. 빌드 경고(`vite.config.ts`)는 다른 경고에 묻힌다(2026-12-19에 한 번 이렇게 배포했다가 약 10분 뒤 다시 배포). 두 사이트 빌드와 배포를 `docs/ARCHITECTURE.md` 순서대로 하는 스크립트 하나로 묶는다(배포 설정은 Codex 담당).

## 진행 상태

완료한 항목은 체크하고 근거(커밋, 명령 출력)를 붙인다. 사용자만 할 수 있는 항목은 `사용자:`로 시작한다.

### MVP

- [x] 모노레포 구조(npm workspaces), Node 26 LTS 설치
- [x] `docs/ARCHITECTURE.md` 작성(`f62bcd8`)
- [x] `packages/core/src/types.ts` 계약 작성(`1a2ab3d`, `0eaddf5`)
- [x] 코어 런타임: 네트워크 검증, 에이전트 루프, OpenAI 호환 라우터, 동의, 실행 한도, sly_data 필터, 피어 로딩, 사이트 액션, MCP 클라이언트. 근거: Node 종단 시험에서 데모 검증 흐름(도구 17회 호출, 판정 C1·C2·C4·C5·C6 contradicted, C3 supported)과 파트너 호출 흐름(동의 후 5174 출처 로딩)이 끝까지 돈다. 통계 함수는 SciPy와 1e-6 안에서 일치
- [x] 공개 파일: `agent-manifest.json`, `paper_verifier.network.json`, `links.json`(`2c1432e`). dev 서버가 `Access-Control-Allow-Origin: *`로 내보낸다(`curl -D -`로 확인)
- [x] 웹 UI 기본 골격(`7e98793`): 논문 패널(읽는 절 강조), 에이전트 그래프, 활동 로그, 대화와 보고서 카드, BYOK 모델 바(`data-agent-check` 표시), Zero-Key Demo, 동의 `<dialog>`, Agent Inspector(공개 JSON 3개와 검증 결과), 호출 시뮬레이터(외부 사이트가 우리를 부르는 경우, 파트너 링크 연결, 임의 네트워크 검사), 다크·라이트 테마. 근거: `tsc --noEmit`, `vite build` 통과, 서버 렌더링에서 표시 4개가 하나씩 있음. 실제 브라우저 화면 확인은 아래 항목에 막혀 있다
- [x] 브라우저 실행 환경: Playwright 1.66.0의 Chromium 160(`~/.cache/ms-playwright/chromium-1259/chrome-linux-arm64/chrome`)에 한정한 AppArmor 프로필 `/etc/apparmor.d/playwright-chromium`(`userns` 허용, Ubuntu 브라우저 프로필과 같은 형식)을 사용자가 sudo로 넣었다. 샌드박스를 켠 채 뜬다(`--headless=new --dump-dom` 성공). Playwright를 올리면 경로가 바뀌므로 프로필도 고친다
- [x] 실제 브라우저 화면 확인: 1920x1080에서 라이트·다크 모두 검증 흐름(동의 대화상자, 보고서 8개 판정), 파트너 호출, Agent Inspector가 동작한다(Playwright `chromiumSandbox: true`로 구동). 콘솔 오류는 OpenAlex가 가상 DOI에 돌려준 404 하나뿐이고 도구가 `found: false`로 처리한다
- [x] 로컬 적합성 검사 PASS: `node conformance/check_site.mjs http://localhost:5173/ --local-site --chrome <위 경로>`(규격 리포 `b33d11b`). 파일 검사 23개 PASS, S2(HTTPS)는 로컬이라 WARN, 페이지 검사 P1·P3·P5·P6 PASS, P2(실제 모델 수용)는 `CONFORMANCE_OTARI_API_KEY`가 없어 INFO, P4는 되돌릴 수 없는 액션이 없어 INFO
- [x] GitHub 비공개 리포 `seyongk/agentic-paper-verifier`에 `main` push(`abea812`부터)

### 최종 폴리싱

- [x] Anthropic 네이티브 어댑터(`762c1b1`, `AnthropicRouter`, `@anthropic-ai/sdk` 1.21.0). 근거: 가짜 Messages API로 돌린 시험 10개 통과(변환, 스트리밍, 사고 블록 재전달, 거절, 출력 한도에서 끊긴 도구 호출, 키 거부, 키 없음, 중단, 답하는 중 fallback, 빈 입력). 데모 전체(모델 호출 16회, 도구 17회, 파트너 호출)를 이 라우터로 돌려 판정 8개가 기존과 같다. 공개 사이트에서 실제 Chromium으로 가짜 키를 보내 api.anthropic.com이 401과 `access-control-allow-origin: *`를 돌려준다(CORS 통과). 독립 검토(서브에이전트, Codex는 사용 한도)에서 중대 지적 1건(답하는 중 fallback 앞 블록 처리)을 고친 뒤 재검토 0건. 배포 후 공개 URL 적합성 검사 PASS
- [x] 통계 도구를 다른 사이트에서도 쓰게 하는 coded tool 번들(Web Worker, SRI)(`70ceaa7`). p 값·GRIM·백분율 검사를 `verifier-tools.js`의 coded tool로 옮기고, 매니페스트의 `coded_tools.integrity`(sha384)로 실행 전에 확인한다. 번들마다 워커를 따로 두고, 워커는 CSP(네트워크·문자열 실행 차단)에 더해 도구 코드가 로드되기 전에 `navigator`, IndexedDB, 캐시, `BroadcastChannel`, 옛 파일시스템 API, blob URL 생성을 지운다. 근거: 공개 사이트에서 실제 Chromium으로 악성 번들을 돌려 외부 요청 0건, 저장소·문자열 실행 모두 차단. Zero-Key Demo 판정 8개가 기존과 같다. Inspector 호출 시뮬레이터(다른 사이트가 이 네트워크를 부름)가 방문자 브라우저 워커에서 `t(58) = 2.10, p = .02`를 다시 계산해 불일치를 찾는다. 공개 URL 적합성 검사 PASS(N12 포함). 독립 검토(서브에이전트, Codex는 사용 한도)에서 중대 지적 1건(모든 번들이 워커 하나를 같이 써서 다른 사이트 번들이 판정을 바꿀 수 있음)을 고친 뒤 재검토 중대 지적 0건
- [x] HTTPS 배포와 공개 URL 적합성 검사 PASS(2026-12-19): 본 사이트 `https://agentic-paper-verifier.pages.dev/`, 파트너 사이트 `https://apv-methods-critic.pages.dev/`(Cloudflare Pages, 사용자 계정). `node conformance/check_site.mjs https://agentic-paper-verifier.pages.dev/ --chrome <Chromium 경로>`에서 S2(HTTPS)까지 PASS, P2·P4는 로컬과 같은 이유로 INFO. 실제 브라우저에서 검증 흐름과 파트너 호출이 공개 주소로 동작한다
- [x] 데모 시나리오(1분 50초)와 녹화용 화면 다듬기(`393f283`, `427c301`). 녹화 대본은 `docs/DEMO.md`(장면 6개, 영어 내레이션 253단어). 화면: 보고서 근거를 누르면 논문 패널이 그 코드 줄이나 절로 이동해 강조하고(보고서가 검증한 논문이 열려 있을 때만), 긴 코드 줄은 줄바꿈하며, 실행 중 붙는 다른 사이트 노드는 리드 위에 놓여 그래프가 작아지지 않는다. 근거: 공개 사이트에서 대본 순서 전체를 1920x1080·1920x960 라이트, 1536x864·1920x1080 다크, 1280x720으로 촬영해 확인했고, 공개 URL 적합성 검사 PASS. 독립 검토(서브에이전트)에서 중대 지적 3건(내레이션의 과장 "every statistic", 다른 논문을 불러온 뒤에도 근거 링크가 새 논문을 가리킴, 배포 전 대본)을 고친 뒤 재검토 0건
- [x] 출력 한도나 컨텍스트 창에서 끊긴 모델 턴을 완성된 답으로 쓰지 않는다(`381bd7f`). 두 라우터 모두에서 끊긴 턴은 그 에이전트를 `model_error`로 실패시킨다. 끊긴 최종 답은 이유를 알리는 오류로 바뀌고, 끊긴 하위 에이전트 출력은 상위 에이전트에 도구 오류로 가며, 끊긴 도구 호출은 실행하지 않는다. 근거: 가짜 API로 돌린 시험 4개(최종 답, 하위 에이전트, 도구 호출, 정상 답)와 Anthropic 네이티브 `model_context_window_exceeded` 시험 통과. 기존 라우터 시험 10개, 데모 판정 8개, 파트너 호출이 그대로다. 공개 URL 적합성 검사 PASS. 독립 검토(서브에이전트, Codex는 사용 한도)에서 중대 지적 1건(Anthropic의 컨텍스트 창 초과 사유가 빠짐)을 고친 뒤 재검토 0건
- [x] 다른 사이트 매니페스트 호환(`7528460`). 규격이 이름을 정하지 않은 `llm_router`, `peer_policy`, `allowed_peers`, `coded_tools`를 이유로 사이트 전체를 거부하지 않고, 쓸 수 없는 형태는 가장 엄격하게 읽고(라우터 없음, 닫힌 정책과 적힌 거부 출처 유지, 코드 도구 없음) 경고로 알린다. `coded_tools.integrity`는 W3C SRI 규칙(여러 해시, 가장 강한 알고리즘, 대소문자 무시)으로 맞추고, 지원 해시가 없는 값은 코드 도구를 빼 실패를 닫는다. Inspector 네트워크 검사가 매니페스트 경고도 보여 준다. 근거: 규격 리포 목록 186개 사이트 매니페스트 중 거부가 10개에서 0개로 줄었고, 네트워크 191개 중 183개를 불러온다(2026-12-19). 시험 28개(매니페스트 정규화와 SRI 판정 27개, 거부 사유 표시 1개)와 coded tool 로딩 시험(지원 해시 없는 값, 여러 해시) 통과, 데모 판정 8개와 파트너 호출, 공개 사이트 호출 시뮬레이터가 그대로다. 공개 사이트에서 예전에 거부되던 3개 사이트 네트워크를 Inspector로 검사해 유효로 나온다. 공개 URL 적합성 검사 PASS. 독립 검토(서브에이전트, Codex는 사용 한도)에서 중대 지적 3건(형식이 틀린 거부 목록을 통째로 버려 거부된 출처가 통과, 알고리즘 이름 대소문자 구분, 빈 `integrity` 문서 오기)을 고친 뒤 재검토 0건
- [x] Devpost 제출 설명문 초안(`docs/DEVPOST.md`): 프로젝트 이름, 한 줄 소개(192자), About the project(Inspiration부터 What's next까지 Devpost 표준 질문), Built with, Try it out 링크와 붙여 넣기 전 확인 사항. 공식 양식은 403으로 읽지 못해 Devpost 표준 양식과 외부 공고, 규격 리포 `conformance/judging.md`에 맞췄다. 근거: 독립 검토(서브에이전트, Codex는 사용 한도)가 영어 본문의 주장을 코드와 하나씩 대조해 중대 지적 4건(근거 링크가 모든 판정에 있다는 과장, 무결성 확인이 항상 된다는 과장, 붙여 넣은 논문도 코드까지 검증한다는 과장, 다른 사이트가 이미 우리를 부른다는 과장)을 찾았고, 고친 뒤 재검토에서 1건(양방향 성과 문장), 그다음 0건. Nuijten et al.(2016) 수치는 PubMed 초록과 대조했다. 우리 통계 번들은 규격 참조 런타임의 호출 방식(`new ToolClass()`, `invoke({...args, progress_reporter}, sly)`)으로 불러도 세 도구 모두 맞는 값을 낸다(Node에서 확인)
- [x] 판정마다 근거를 요구하고 링크가 되는 인용 형식을 지시(`9941bfe`). `publish_report`의 판정은 근거가 1개 이상이어야 하고(`validateArgs`가 `minItems`를 검사), 근거 확인 에이전트와 보고서 에이전트 지시에 코드 줄(`path line N: …`)과 절 제목(`Methods: …`) 인용 형식을 넣었다. 실제 모델이 쓴 근거도 보고서에서 논문 위치로 이어질 가능성이 커진다. 근거: 근거 누락·빈 목록·문자열 아닌 항목이 거부되는 시험과 지시한 형식이 링크가 되는 시험 6개 통과, 데모 판정 8개(모든 판정에 근거)와 파트너 호출이 그대로, 공개 사이트에서 데모 전체 흐름 확인, 공개 URL 적합성 검사 PASS. 독립 검토(서브에이전트, Codex는 사용 한도): OpenAI·Anthropic·Gemini 문서에서 배열의 `minItems`와 `description`을 받는다고 확인(Otari와 OpenRouter 뒤 공급자는 문서가 없어 미확인), 중대 지적 0건
- [x] Devpost 이미지 갤러리(`docs/devpost/` PNG 6장과 `docs/DEVPOST.md` 칸별 캡션). 근거 코드 줄 이동, 제3자 연락 동의, 파트너 사이트 호출, 공개 네트워크 정의, 다른 사이트가 우리를 부르는 호출 시뮬레이터, 다크 테마 보고서 순서로 공개 사이트를 1920x1080에서 찍었다. 활동 로그의 긴 제목(동의 요청 줄)이 패널 끝에서 "…" 없이 잘리던 것을 고쳐(`c1e7df4`: 제목은 혼자 줄보다 길 때만 줄고 세부 내용이 남은 폭을 채우며, 제목과 세부 내용 전체는 마우스를 올리면 보인다. 로그 줄과 판정 줄은 Safari의 펼침 표시를 숨긴다) 배포한 뒤 다시 찍었다. 근거: `tsc --noEmit`, `vite build`(소스맵 0개), 로컬과 공개 사이트에서 1920x1080 라이트·다크, 1280x720 다크로 데모 전체를 돌려 화면 확인, 공개 URL 적합성 검사 PASS. 독립 검토(서브에이전트, Codex는 사용 한도): 첫 스크린샷 검토에서 중대 지적 0건, 제안 3건(가상 논문임을 캡션에 밝힘, Inspector 장면을 시뮬레이터 앞으로, 시뮬레이터 캡션 문구)은 모두 반영. 고친 로그 줄 배치와 새 이미지·캡션 재검토에서 중대 지적 0건, 경미 지적 중 캡션 과장 2건(모든 제3자 연락에 묻는다, 닫힌 Inspector를 주어로 씀), 세부 내용 툴팁, 중복 클래스, Safari 펼침 표시를 반영했다. 패널 스크롤 때문에 첫 줄이 반쯤 잘린 것은 고장으로 보이지 않아 그대로 둔다
- [x] 모델이 끝냈다고 알린 턴만 쓴다(`8d61a71`). OpenAI 호환 라우터는 제공자별 종료 사유 표기(대소문자, `end_turn`, Mistral `model_length`, Gemini `SAFETY` 등)를 `stop`·`tool_calls`·`length`·`refusal`로 맞추고, 종료 사유 없이 끝난 스트림(`[DONE]`만 온 경우 포함)은 실패로 돌린다. 앞선 실패 사유는 뒤에 온 `stop`이 덮지 못한다. 엔진은 `stop`이나 읽을 수 있는 호출이 있는 `tool_calls`일 때만 턴을 쓰고, 콘텐츠 필터, 제공자 오류(`error`, `abort`, `MALFORMED_FUNCTION_CALL` 등), 끊긴 턴은 그 턴의 도구를 실행하지 않고 에이전트를 실패시킨다. Anthropic 라우터도 종료 사유가 없는 응답을 실패로 돌린다. 기준: OpenAI·OpenRouter·Mistral 문서, Ollama·vLLM·Otari(mozilla-ai/otari, any-llm) 소스, 종료 사유 없는 스트림을 오류로 보는 Vercel AI SDK·LiteLLM·openai-node(2026-12-19 조사). 근거: 가짜 SSE·JSON 응답으로 라우터와 엔진을 함께 돌린 시험 38개 통과, 기존 시험(끊김 4개, Anthropic 10개, 데모 판정 8개, 파트너 호출 p = 0.0401, coded tool, 매니페스트 등)이 그대로, 로컬·공개 URL 적합성 검사 PASS(검사기의 가짜 모델 P1 포함), 공개 사이트 데모 전체 흐름 확인. 독립 검토(서브에이전트, Codex는 사용 한도): 중대 지적 0건, 경미 지적 8건 중 7건 반영(엔진이 `done` 없는 턴을 씀, `tool_calls`인데 호출이 없음, 실패 뒤 `stop`, 문자열 "null", 문자열 `error`, Anthropic 종료 사유 없음, 콘텐츠 필터 표기와 오류 문구). 남긴 1건: HTTP 200 JSON 본문에 `choices`가 없으면 제공자 문구 대신 "종료 사유 없음"으로 알린다
- [x] 다른 사이트 네트워크 호환: 사이트 액션을 toolbox 항목 없이 `website_<name>`으로만 적은 네트워크도 불러온다(`6f10840`). 규격은 사이트 액션 이름 짓는 법을 정하지 않고, 1단계 검사기 N8은 접두어가 붙은 이름을 받는다(`conformance/network_rules.mjs` `checkReference`). 페이지 자기 네트워크를 검사할 때는 여전히 등록된 액션이어야 하고, 엔진은 액션과 같은 출처의 네트워크에만 그 액션을 내준다(다른 사이트 네트워크는 최상위에서 돌아도 이 페이지 액션을 못 쓴다, 파트너로 돌 때는 참조 런타임처럼 그 도구만 빼고 돈다). links.json 이름과 링크 슬롯은 검사기 순서대로 먼저 맞춘다. Inspector 네트워크 검사가 links.json 이름을 빠진 도구로 잘못 표시하던 것도 고쳤다(`e6bad3e`). 근거: 규격 리포 목록 네트워크 191개 중 불러오는 수가 183개에서 190개로, 불러올 네트워크가 하나 이상인 사이트가 186개 중 180개에서 186개로 늘었다(2026-12-19, 남은 1개는 `url` 없는 MCP 항목이라 검사기도 거부). 시험 10개(맨 이름 허용, 자기 네트워크 오타 거부, 같은 이름 액션을 다른 사이트 네트워크가 못 씀, 링크·슬롯 우선)와 기존 시험이 그대로(데모 도구 호출 17회, 판정 8개, 파트너 호출 p = 0.0401), 로컬·공개 URL 적합성 검사 PASS, 공개 사이트 Inspector에서 예전에 거부되던 3개 네트워크가 경고 없이 유효로 나온다. 독립 검토(서브에이전트, Codex는 사용 한도): 중대 지적 0건, 경미 지적 5건 중 4건 반영(링크·슬롯 순서, 다른 사이트 네트워크의 최상위 실행 차단, 문서 2건). 남긴 1건은 공개 함수 `classifyToolRef`의 인자 하나를 뺀 것(리포 안 호출처는 모두 고쳤다)
- [ ] 사용자: Otari 키 발급(비용 여부 확인). 그 키를 `CONFORMANCE_OTARI_API_KEY` 환경 변수로 두고 적합성 검사를 다시 돌려 P2(실제 모델이 페이지 요청을 받는지)를 확인한다. 키는 명령 인자나 파일에 남기지 않는다. 같은 키로 공개 논문 한 편을 붙여 넣어 실제 모델 검증을 끝까지 돌려 본다(`docs/DEVPOST.md`는 실제 모델 결과를 주장하지 않는다)
- [x] Devpost 참가 신청(2026-12-19, 사용자). 챌린지 페이지 `https://cognizant-agenticweb.devpost.com/`에 마감 "2027년 1월 12일 @ 1:00am GMT+9", 상금 "$10,000 in cash"로 나온다
- [ ] 사용자: 규정(Rules 탭)에서 한국 참가 자격 확인
- [ ] 사용자: Devpost에서 "Create project"로 제출 초안을 만들고 `docs/DEVPOST.md`의 칸별 본문을 붙여 넣는다. 사이트 URL은 본 사이트 `https://agentic-paper-verifier.pages.dev/`를 맨 앞에 둔다(심사 일괄 검사는 코드·영상·플랫폼 주소가 아닌 첫 URL만 검사한다, 규격 리포 `conformance/judging.md`). 양식에 트랙 선택(기존 웹사이트의 에이전트화, 기술 구성요소 구축)이 있으면 고르고, Otari 계정 이메일 질문(외부 공고)에 답한다
- [ ] 사용자: `docs/DEMO.md`대로 데모 영상(2분 미만, 본인 영어 내레이션)을 녹화해 YouTube에 공개로 올리고, 2027-01-11 저녁(KST)까지 제출

## 열린 결정

- 키 없는 체험: 결정함. 매니페스트의 기본 라우터는 실제 공급자(Otari, 방문자 키)로 두고, 키가 없을 때 화면에서 "Zero-Key Demo"(모델 선택만 대본으로 재생하고 도구·동의·파트너 호출은 실제로 실행)를 쓴다. 적합성 검사는 가짜 키를 넣어 실제 라우터 경로로 검사하므로 1단계에 영향이 없다. 비용이 드는 게시자 부담 프록시는 쓰지 않는다(쓰려면 사용자 승인).
- 브라우저 실행 환경: 결정함(2026-12-19, 사용자 승인). 시스템 전체 설정(`kernel.apparmor_restrict_unprivileged_userns`)은 그대로 두고, 검사용 Chromium 바이너리 하나에만 AppArmor 프로필로 user namespace를 허용했다. 되돌리기: `sudo apparmor_parser -R /etc/apparmor.d/playwright-chromium && sudo rm /etc/apparmor.d/playwright-chromium`.
