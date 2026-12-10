# STEP 04-1 운영 장애 수정: Vercel `__path` 쿼리 거부(2026-12-10)

## 1) 요약
- 운영에서 할 일·회고·근거·차트 조회가 400 "Unrecognized key: __path" / "알 수 없는 쿼리 매개변수입니다: __path"로 실패했다(계획·실행 기록·회고 목록·버전은 정상).
- 엄격한 쿼리 검사는 그대로 두고, Vercel 진입점에서 `__path`를 주소에서 지우고 Vercel 런타임이 붙인 `req.query`를 지워 Express가 정리된 주소로 다시 계산하게 했다.
- 재배포(`2cb3c6e73280c5d3195bcd69167ac43c6bb497b1`) 후 운영 GET 조회 API 27개 중 26개 200이다. 나머지 1개는 점검 요청을 잘못 만든 것이다(아래 3).

## 원인
- `vercel.json` rewrite가 `/api/(.*)`를 `/api?__path=$1`로 보낸다. 운영 Vercel은 함수에 원래 경로(`/api/plans/:id/tasks`)를 넘기면서 `__path`를 쿼리에 남겼다. 기존 `restoreUrl`은 경로가 `/api`일 때만 `__path`를 지웠으므로 그대로 통과됐다.
- 1차 수정(`1e0c83a`, 경로와 관계없이 `__path` 삭제)을 배포한 뒤에도 같은 400이 났다. Vercel Node 런타임이 요청 객체에 자체 `req.query`(원래 주소를 파싱한 값, `__path` 포함)를 자기 속성으로 붙여, 정리된 `req.url`에서 계산하는 Express의 `req.query`를 가렸기 때문이다. 2차 수정(`2cb3c6e`)에서 진입점이 이 자기 속성을 지운다.
- 엄격한 검사를 쓰는 조회(`/plans/:id/tasks`, `review-summary`, `review-evidence`, `review-charts`)만 실패했다. 쿼리를 검사하지 않는 조회(실행 기록, 회고 목록, 버전)와 `.strict()`가 아닌 계획 목록은 그래서 정상이었다.

## 2) 변경 파일 목록
- `apps/api/src/vercelUrl.ts`: `restoreUrl`이 항상 `__path`를 지운다(경로 복원은 `/api`로 들어온 경우만, `__path`로 경로를 바꿀 수 없음). `vercelHandler`를 새로 만들어 주소 정리와 런타임 `req.query` 삭제를 한 뒤 앱으로 넘긴다.
- `apps/api/src/vercel.ts`: `vercelHandler(app)` 사용.
- `tests/unit/vercelUrl.test.ts`: 운영 방식(원래 경로 + `__path`), 여러 개 `__path`, 한글 쿼리 유지 사례 추가(테스트 2 → 4개, 단위 총 12개).
- `tests/api/vercelEntry.test.ts`(새 파일, 4개): Vercel 런타임 흉내(원래 주소의 `req.query`를 자기 속성으로 먼저 붙임) + `vercelHandler`로 모든 조회 API 시험.
- `tests/api/vercelEntry.test.ts` 보강(같은 날 추가 커밋): 쓰기 요청 테스트를 모든 쓰기 경로로 넓혔다. 계획 생성·수정·보관, 할 일 생성·수정·완료(같은 키 재요청 포함, 집계 1회)·완료 취소·삭제, 실행 기록 저장·수정·자동 계산 되돌리기, 회고 저장·수정·다음 계획 반영을 Vercel 방식 주소로 보내고 다시 조회해 결과를 확인한다.
- `tests/prod/smoke.spec.ts`: 운영 조회 API 200 확인 테스트 1개 추가(GET만, 응답 내용 출력 없음).

## 3) 실행한 명령과 테스트 결과
| 명령 | 결과 |
|---|---|
| `pnpm run typecheck` | 통과 |
| `pnpm test` | 12/12 통과 |
| `pnpm run build` | 통과(번들 검사 금지 문자열 17종 0건) |
| `pnpm run test:db` (pds-test) | 96/96 통과(새 4개 포함) |
| `pnpm exec playwright test` (pds-test) | 25/25 통과. 끝난 뒤 pds-test 계획 0개 |
| 운영 스모크 `playwright.prod.config.ts` (GET만) | 10/10 통과(새 조회 API 테스트 포함, SHA `2cb3c6e…` 일치) |

- 새 테스트가 문제를 실제로 잡는지 확인했다. ① 새 운영 스모크 테스트를 수정 전 운영에 돌리면 실패한다(조회 API 7개 400, 응답에 `__path`). ② `vercelEntry.test.ts`는 2차 수정을 되돌리면 2개가 실패한다(운영과 같은 400).
- 진행 중 실패: 한 번은 출력 파이프(`| head`)가 일찍 닫혀 DB 테스트가 중간에 깨졌다(7개 실패, 개선점 테스트 51초 지연 포함). 이 실행은 판정에 쓰지 않았다. pds-test에 계획 1개가 남았고, 다음 정상 실행 뒤 0개로 정리된 것을 확인했다.
- 재배포 후 운영 GET 점검(curl, 응답 내용은 출력하지 않고 상태 코드만 확인):
  - 200: `health`, `plans`, `plans?status=all`, `plans/:id`, `plans/:id/versions`, `plans/:id/tasks`, `plans/:id/tasks?q=…&status=in_progress&sort=due_date&dir=desc`, `plans/:id/tasks?q=회의&priority=…&tag=…&due_from=…&due_to=…`, `plans/:id/execution-logs`, `plans/:id/reviews`, `plans/:id/review-summary`, `plans/:id/review-charts`, `review-summary?from&to`, `review-charts?from&to`, 근거 지표 7개 × (계획별·기간별) 14개.
  - 400 1건: `plans/:id/tasks?status=all…`. 할 일 `status`는 `in_progress`·`done`만 받는다는 검증 메시지로, `__path`와 무관한 점검 요청 오류다.
  - 엄격한 검사 유지: 없는 계획은 404, `zz=1` 같은 모르는 매개변수는 여전히 400이고 응답에 `__path`가 없다.

## 4) 평가 기준별 판정 변화
- 판정 변화 없음(로컬 PASS 34 / 배포 PASS 3 / PENDING 7). 이번 장애로 배포 화면의 할 일·회고 조회가 실제로는 실패하고 있었다. 배포 PASS 3개(C01·C58·C82)는 이번에 실패한 조회 API에 기대지 않는 판정이라 영향이 없었지만, 이후 배포 판정은 새 운영 스모크 테스트를 함께 통과해야 한다.

## 5) 사용자가 직접 해야 할 일
- 시크릿 창에서 운영 사이트의 할 일·실행 기록·회고 화면을 열어 오류 문구가 없는지 확인.
- 운영 화면에서 할 일 추가, 완료, 실행 기록 저장을 직접 한 번씩 해 보기(운영 DB 쓰기라 자동 점검에서 제외했다).

## 쓰기 요청 점검
- 쓰기 경로(POST·PATCH·DELETE 13종)는 어느 것도 `req.query`를 읽지 않는다(코드 검색으로 확인). 그래서 이번 `__path` 문제는 쓰기에 직접 영향을 주지 않는다.
- pds-test에서 Vercel 런타임 흉내 + 진입점으로 13종 모두 성공하고, 다시 조회한 결과도 맞다(위 테스트, DB·API 96/96).
- 운영에서는 쓰기를 시험하지 않았다(운영 데이터 생성·수정 금지). 운영에서 2026-12-09에 계획이 저장된 기록이 있어 요청 본문 처리는 같은 진입점에서 동작한 적이 있다. 할 일 추가·완료·실행 기록 저장은 사용자가 운영 화면에서 직접 한 번씩 확인해야 한다.

## 6) 남은 문제와 위험
- 진입점은 Vercel 런타임이 `req.query`를 설정 가능한 자기 속성으로 붙인다는 동작에 기댄다. Vercel이 이 방식을 바꾸면 다시 깨질 수 있다. 운영 스모크 테스트가 이를 잡는다.
- 로컬 E2E는 `server.ts`로 돌아 Vercel 진입점을 거치지 않는다. 진입점은 `vercelEntry.test.ts`(흉내)와 운영 스모크로만 확인된다.

## 7) 확인하지 못한 것
- 운영에 할 일과 회고가 아직 없어 `GET /api/tasks/:id`, `/api/tasks/:id/execution-logs`, `/api/reviews/:id`는 운영에서 200을 확인하지 못했다. pds-test에서 Vercel 방식으로 200임을 확인했다(`vercelEntry.test.ts`).
- Vercel 런타임 소스를 직접 확인하지 못했다. 원인은 운영 응답(1차 수정 후에도 같은 400)과, 런타임 동작을 흉내 낸 테스트가 수정 전에 같은 방식으로 실패한다는 결과로 판단했다.
- 브라우저에서 할 일·실행 기록 화면을 눌러 보는 확인은 하지 않았다(운영 데이터를 바꾸지 않도록 GET 점검과 화면 둘러보기 스모크만 했다).
