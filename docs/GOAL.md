# 목표

Open Agentic Web Challenge(Devpost, 제출 마감 2027-01-11) 1위를 목표로, 표준 오픈 웹 기술로 만든 오픈 에이전틱 웹사이트 **Agentic Paper & Pipeline Verifier**(가칭)를 풀스택으로 만든다. 코어는 나중에 AI Co-Scientist Challenge Korea 2027(Track 2) 연구용 에이전트로 쓸 수 있게 모듈로 나눈다.

이 문서는 작업하면서 계속 고친다. 새로 알게 된 사실, 설계 결정, 진행 상태, 다음 할 일은 바로 여기에 반영한다. 목표, 마감, 성공 조건을 바꾸는 것은 사용자 승인 후에만 한다.

## 마일스톤

| 마일스톤 | 마감(KST) | 완료 기준 |
| - | - | - |
| MVP | 2026-12-27 23:59 | 코어 런타임과 동작하는 웹 UI. 로컬에서 적합성 검사 통과 |
| 최종 폴리싱 | 2027-01-07 23:59 | HTTPS 배포, 공개 URL로 적합성 검사 통과, 16:9 2분 데모 영상 녹화 준비 완료 |

## 심사가 실제로 보는 것

- 1단계는 통과·탈락 판정이다. 제출 기간 시작 시점의 [Worldwide Agentic Web MVP 규격](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)을 지키는지, 그 리포의 `conformance/check_site.mjs`로 판정한다.
- 2단계는 같은 비중의 네 기준으로 점수를 매긴다: 기술 구현(규격 활용 포함), 디자인, 잠재 영향, 아이디어의 질.
- Devpost 규정 페이지는 자동 수집을 막는다. 참가 자격(한국 거주자 가능 여부), 영상 길이 등 제출 세부는 브라우저로 직접 확인해야 한다(사용자 확인 필요).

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

## 진행 상태

완료한 항목은 체크하고 근거(커밋, 명령 출력)를 붙인다. 사용자만 할 수 있는 항목은 `사용자:`로 시작한다.

### MVP

- [x] 모노레포 구조(npm workspaces), Node 26 LTS 설치
- [ ] `docs/ARCHITECTURE.md` 작성
- [ ] `packages/core/src/types.ts` 계약 작성
- [ ] 코어 런타임: 네트워크 검증, 에이전트 루프, 라우터(OpenAI 호환), 동의, 실행 한도, sly_data 필터, 피어 로딩, 사이트 액션
- [ ] 공개 파일: `agent-manifest.json`, 네트워크 정의, `links.json`
- [ ] 웹 UI 기본 골격: 실행 화면(그래프·로그), Inspector, BYOK 설정, 키 없는 체험, 테마
- [ ] 로컬 적합성 검사 통과(명령과 결과 기록)
- [ ] 사용자: GitHub 로그인(`gh auth login`) 또는 빈 비공개 리포 생성 → 원격 push

### 최종 폴리싱

- [ ] HTTPS 배포와 공개 URL 적합성 검사 통과
- [ ] 데모 시나리오와 녹화용 화면 다듬기
- [ ] 사용자: Devpost 규정 확인, 데모 영상 녹화, 제출

## 열린 결정

- 키 없는 체험의 방식: 규격의 기본 라우터 요건을 지키면서 비용 없이 하려면 브라우저 안 재생 모델(데모)과 실제 기본 라우터를 함께 둬야 할 수 있다. 적합성 검사 규칙을 확인한 뒤 정하고, 비용이 드는 방식(게시자 부담 프록시)은 사용자 승인 후에만 쓴다.
