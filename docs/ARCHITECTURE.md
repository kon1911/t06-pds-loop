# PDS LOOP 아키텍처

2026-12-08 STEP 02-1에서 Vercel Hobby + Neon Free 기준으로 다시 썼다. 데이터 구조의 기준은 [DB 계약](../contracts/pds-schema-v2.json)이다.

## 배포 구조: 정적 파일은 Vercel, /api만 Express
```text
브라우저 ──▶ Vercel CDN ── /, /assets/*  : Vite 빌드 결과(dist) 정적 제공
         └─▶ /api/*  ──▶ Vercel Function 1개(Express 앱) ──▶ repository 계층 ──▶ Neon PostgreSQL
```

과제에서 검토한 두 안 중 **(나) 정적 파일은 Vercel이 직접 제공하고 /api만 Express가 처리**하는 구조로 정했다.

근거는 Vercel 공식 문서(2026-12-08 확인)다.
- [Express on Vercel](https://vercel.com/docs/frameworks/backend/express): Express 앱은 하나의 Vercel Function이 된다. 같은 문서에 `express.static()`은 무시되어 정적 파일을 제공하지 않으며, 정적 파일은 `public/**`에 두면 CDN이 제공한다고 적혀 있다. 그래서 (가) "Express가 API와 정적 파일을 함께 처리"하는 구조는 Vercel에서 그대로 동작하지 않는다.
- [Node.js 런타임](https://vercel.com/docs/functions/runtimes/node-js): `api/` 폴더의 파일마다 별도 함수가 생기므로, 엔드포인트마다 함수를 만들지 말고 공용 핸들러 하나로 모으라고 권한다. 그래서 `/api/*`를 Express 앱 하나로 받는다.
- [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite): SPA는 `vercel.json` rewrite로 `/index.html`에 연결한다.
- 이점: 정적 파일 요청이 함수 호출 수와 CPU 시간을 쓰지 않는다. Hobby 무료 한도([Hobby 플랜](https://vercel.com/docs/plans/hobby): 월 함수 호출 100만 회, Active CPU 4시간 등)를 API 요청에만 쓰게 된다.

STEP 02-B 결과(2026-12-09, 운영 https://t06-pds-loop.vercel.app):
- 함수 진입점: `api/index.js`(JS) → `apps/api/src/vercel.ts`(TS, Node 24 타입 제거로 실행) → 같은 `createApp`. `.ts` 파일은 `vercel.json`의 `functions.includeFiles`로 함수에 넣고, 런타임 패키지는 `api/index.js`의 정적 import로 의존성 추적에 걸리게 했다. 시작 실패(환경변수 누락 등) 시 내부 정보 없는 503.
- `vercel.json` rewrite: `/api/(.*)` → `/api?__path=$1`(함수 안에서 `vercelUrl.ts`의 `restoreUrl`이 원래 경로로 복원하고 `__path`를 지운다), 그 밖의 경로 → `/index.html`. 실제 파일(`/assets/*`)은 Vercel 규칙상 rewrite보다 먼저 제공된다. 공개 URL에서 `/plan`·`/see`·`/some/deep/path` 직접 열기·새로고침 200 확인.
- 함수 지역: `"regions": ["sin1"]`(Hobby는 지역 1개 지정 가능, Vercel 문서). 응답 헤더 `x-vercel-id: icn1::sin1::…`로 서울 엣지 → 싱가포르 함수 실행을 확인했다. Neon(싱가포르)과 같은 지역이다.
- Node: `package.json` `engines.node` = `24.x`(대시보드 설정보다 우선). 로컬은 Node 26이라 pnpm이 경고만 낸다.
- 배포 커밋 확인: 빌드 시 `VERCEL_GIT_COMMIT_SHA`를 `index.html`의 `<meta name="pds-commit">`에 넣는다(로컬 빌드는 `local`).

로컬 개발에서는 Vite 개발 서버가 `/api`를 로컬 Express 프로세스(`pnpm run dev:api`, 기본 3000번, `API_PORT`로 변경)로 프록시한다(`vite.config.ts`, STEP 02-2a). `vite.config.ts`는 `envDir: false`로 루트 `.env`(서버 비밀값)를 브라우저 빌드에서 읽지 않는다.

## API 서버 기반(STEP 02-2a)
- 진입점: `apps/api/src/app.ts`의 `createApp(pool, { now })`. 로컬 실행은 `apps/api/src/server.ts`, Vercel 함수는 `api/index.js` → `apps/api/src/vercel.ts`가 같은 `createApp`을 감싼다(STEP 02-B).
- 연결: 앱은 pooled 연결(`DATABASE_URL_POOLED`)을 쓴다. 서버리스에 맞춰 Pool을 작게 둔다: `max 5`, `idleTimeoutMillis 10초`, `connectionTimeoutMillis 10초`, `allowExitOnIdle`. Pool `error` 이벤트는 메시지만 기록한다(연결 문자열 미출력). Vercel 함수에서는 Pool 생성 직후 `@vercel/functions`의 `attachDatabasePool(pool)`을 호출한다(Fluid compute에서 함수가 멈추기 전 유휴 연결 정리, STEP 02-B).
- SSL: Neon 문서는 `sslmode=verify-full`을 권장한다. pg 8은 `require`·`prefer`·`verify-ca`를 verify-full처럼 다루면서 경고를 낸다. `db.ts`의 `normalizeSslMode()`가 연결 직전에 이 값들을 `verify-full`로 바꾼다. `.env` 값은 바꾸지 않는다. 경고 0건.
- 보안 헤더: `helmet`, `x-powered-by` 제거. JSON 본문 최대 100kb(초과 413).
- 오류 형식: 모든 오류는 `{ "error": { "code", "message", "details"? } }`. 400(입력 검증 `invalid_request`, `invalid_json` 등), 404, 409(`version_conflict`), 413, 422(`idempotency_key_reused`), 500(`internal`). 응답에 스택·파일 경로·SQL·제약 이름을 넣지 않고, 500 로그에는 오류 이름만 남긴다.
- `GET /api/health`: `{ status, db }`만 돌려준다(DB 정상 200, 실패 503). 버전·호스트·환경 정보는 넣지 않는다.

## API 목록(STEP 02-2b 기준)
| 메서드·경로 | 설명 |
|---|---|
| `GET /api/plans?status=active·archived·all` | 계획 목록(기본 active) |
| `POST /api/plans` | 계획 생성 + V1 저장(한 트랜잭션) |
| `GET` · `PATCH /api/plans/:id` | 상세 · 수정(`changeReason` 필수, 선택 `expectedVersion` 불일치 시 409). 수정과 새 버전 추가는 한 트랜잭션 |
| `POST /api/plans/:id/archive` | 보관(새 버전 추가) |
| `GET /api/plans/:id/versions` | 버전 목록(스냅샷 포함) |
| `GET /api/plans/:planId/tasks` | 할 일 목록. `q`, `status`, `priority`, `tag`, `due_from`, `due_to`, `sort`(created_at·due_date·priority·title·estimated_minutes), `dir`. 정렬은 `기준 dir NULLS LAST → created_at ASC → id ASC`로 고정(마감일 없는 할 일은 방향과 관계없이 뒤) |
| `POST /api/plans/:planId/tasks` | 할 일 생성(보관된 계획이면 400) |
| `GET` · `PATCH` · `DELETE /api/tasks/:id` | 상세(실행 기록과 완료 기록 `completionRecords` 포함: `completionVersion`, `completedAt`, `cancelledAt`. STEP 03에서 화면 확인용으로 추가) · 수정 · 소프트 삭제(204) |
| `POST /api/tasks/:id/complete` · `/uncomplete` | `Idempotency-Key` 헤더 필수(8~200자, 영숫자·`_`·`-`). 같은 키 재전송은 첫 응답을 그대로 돌려주고 `Idempotent-Replayed: true`. 다른 할 일·동작에 쓴 키는 422 |
| `GET` · `POST /api/tasks/:taskId/execution-logs` | 실행 기록 목록 · 생성 |
| `GET /api/plans/:planId/execution-logs` | 계획 단위 실행 기록 목록(STEP 03). 삭제한 할 일의 기록은 뺀다. 항목마다 `taskId`, `taskTitle`을 함께 준다(실행 기록 ↔ 할 일 양방향 이동). 정렬: 시작 시각 → 생성 시각 → ID. 없는 계획 404 |
| `PATCH /api/execution-logs/:id` · `POST /api/execution-logs/:id/revert-auto` | 수정(실제 시간을 보내면 항상 직접 입력) · 자동 계산으로 되돌리기 |
| `GET` · `POST /api/plans/:planId/reviews` | 회고 목록(기간 시작일 내림차순) · 생성(02-2b). 개선점(`improvement`)은 필수·한 줄·300자 이내(STEP 04. 비우면 400 `improvement_required`, 줄바꿈이 있으면 400 `improvement_single_line`, 길면 400). 규칙 이전의 여러 줄 개선점은 다른 칸 수정·반영을 막지 않고, 반영 화면이 한 줄·300자로 정리해 성공 기준에 넣는다 |
| `GET` · `PATCH /api/reviews/:id` | 회고 상세 · 수정 |
| `GET /api/plans/:id/review-summary` | 회고 집계(C28~C32, 02-2b). 쿼리 매개변수 없음(보내면 400). 응답: `planIds`, `today`, `taskCount`, `completedCount`, `lateCount`, `blockedCount`, `expectedMinutes`, `actualMinutes`, `differenceMinutes`, `completionRate`(STEP 04, 완료 ÷ 계획 수 × 100 소수 첫째 자리, 계획 수 0이면 0) |
| `GET /api/review-summary?from=&to=` | 기간별 회고(STEP 04). 기간과 하루라도 겹치는 계획(`start_date <= to AND end_date >= from`, 보관 포함)의 할 일 전체를 같은 함수로 집계. 응답에 `kind`, `from`, `to`, `plans` 추가. from·to 필수(없으면 400 `period_required`, 순서가 틀리면 `invalid_period`) |
| `GET /api/plans/:id/review-evidence/:metric` · `GET /api/review-evidence/:metric?from=&to=` | 지표별 근거(C83, STEP 04). metric = planned·completed·late·blocked·expected·actual·difference. 응답 `{ value, listTotal, unit, items }`: value는 집계 값, listTotal은 목록 개수 또는 합계(같아야 함). actual은 실행 기록 목록, 나머지는 할 일 목록 |
| `GET /api/plans/:id/review-charts` · `GET /api/review-charts?from=&to=` | 차트 데이터(STEP 04): 할 일별 예상·실제·차이(`byTask`), 상태별 분포(`status`: done·late·inProgress, 합 = 계획 수), 막힘 사유 목록(`blockers`) |
| `POST /api/reviews/:id/apply` | 개선점을 다음 계획에 반영(C33, STEP 04). 본문은 계획 생성과 같은 규칙. 한 트랜잭션: 회고 행 `FOR UPDATE` → 이미 반영이면 409 `review_already_applied`(details.appliedPlanId) → 계획 생성(`source_review_id`) + V1 → `UPDATE reviews SET applied_plan_id WHERE applied_plan_id IS NULL`. 응답 201 `{ plan, review }` |

멱등 처리: 할 일 행을 `SELECT ... FOR UPDATE`로 잠근 뒤 `idempotency_keys`에서 키를 찾는다. 처음 보는 키면 상태를 바꾸고(완료는 `completion_records`에 새 버전 추가, 취소는 `cancelled_at` 기록) 응답 본문을 키와 함께 저장한다. 같은 할 일에 대한 요청이 잠금으로 직렬화되므로 다른 키 여러 개가 동시에 와도 완료 기록은 1건이다.

## 계층과 T07 확장 지점
```text
routes (요청 검증, 응답 형식) → services (규칙·트랜잭션·집계) → repositories (SQL) → db.ts (pg Pool)
```
- **모든 DB 접근은 `apps/api/src/repositories/`의 repository 계층 한 곳을 지난다.** routes와 services는 SQL을 쓰지 않고, 화면 코드는 DB 모듈을 import하지 않는다.
- `apps/api/src/db.ts`가 유일한 pg 연결 지점이다. DATE(OID 1082) 파서를 문자열로 바꾸는 설정도 여기서 한다.
- **T07 확장 지점**: T06에는 사용자 테이블이 없다. T07에서 로그인을 붙일 때 아래만 바꾸면 된다.
  1. 인증 미들웨어가 요청에서 사용자 ID를 꺼내 서비스에 넘긴다.
  2. repository 함수가 공통 인자로 `ownerId`를 받아 모든 SELECT·UPDATE·DELETE의 WHERE에 소유자 조건을 붙인다. 이 조건을 한 군데(repository 공통 헬퍼)에서 만든다.
  3. 마이그레이션으로 `users` 테이블과 `plans.owner_id`를 추가한다. 하위 테이블(tasks 등)은 plan을 거쳐 소유자를 판정한다. 기존 T06 데이터의 소유자 지정은 별도 데이터 이전으로 처리한다.
- T06에서는 링크를 아는 누구나 같은 데이터를 본다. 그래서 첫 화면에 공개 안내 문구를 둔다.

## 화면(apps/web) 구조 (STEP 02-2c)
- 화면은 `apps/web/src/api.ts`의 API 클라이언트로만 데이터를 받는다. **화면에서 집계를 계산하지 않는다**: 회고·대시보드의 숫자는 `review-summary` 응답, 할 일의 실제 시간 합계는 할 일 목록 응답(`actualMinutesTotal`)을 그대로 표시한다. STEP 01의 미리보기 저장소(`preview.ts`)·상태 선택기·화면 집계(`model.ts`의 `summarize`)는 삭제했다.
- 검색·필터·정렬은 서버 쿼리(`q`, `status`, `priority`, `tag`, `sort`, `dir`)로 처리하고 화면은 받은 순서대로 보여 준다.
- 불러오기 상태는 `ui.tsx`의 `useLoad`/`Loaded`로 통일한다: 로딩 → 내용 또는 오류(다시 시도 버튼). 저장 실패는 대화상자 안에 서버가 준 이유를 그대로 보여 주고 입력값을 유지한다.
- 완료 버튼은 누를 때마다 `crypto.randomUUID()`로 `Idempotency-Key`를 만들고, 네트워크 오류·5xx로 실패하면 그 키를 보관해 다시 누를 때 같은 키를 보낸다. 처리 중에는 버튼을 비활성화한다.
- 시각은 `time.ts`에서 서울(UTC+9 고정, 일광 절약 시간 없음) 입력값 ↔ UTC ISO로 바꾼다. 브라우저 시간대와 관계없다(E2E를 America/Los_Angeles 시간대로 실행해 확인).
- 실행 기록의 실제 시간 칸: 비우면 자동 계산, 값을 넣으면 같은 값이어도 "직접 입력"으로 보낸다. 자동 계산 기록을 수정할 때는 칸을 비워 두고 현재 값은 안내 문구로만 보여 준다. 기록마다 "자동 계산"/"직접 입력" 표시와, 직접 입력 기록에는 "자동 계산으로 되돌리기" 버튼이 있다.
- 사용자 입력은 모두 JSX 텍스트로만 렌더링한다(`innerHTML`·`dangerouslySetInnerHTML` 없음).
- `pnpm run build`는 `vite build` 뒤 `scripts/check-bundle.ts`로 번들에 미리보기·상태 선택기·화면 집계 문자열, React 개발 빌드(`jsxDEV`), 비밀값 이름·연결 문자열이 없는지, 안내 문구가 있는지 검사한다. 하나라도 걸리면 빌드가 실패한다.
- E2E(`pnpm run test:e2e`)는 API 서버를 `PDS_DB_TARGET=test`(pds-test pooled, 개발 DB와 같은 호스트면 시작 거부)로, Vite를 그 API로 프록시하도록 띄운다. 각 테스트가 만든 계획과 하위 데이터만 끝나면 지운다(`tests/e2e/fixtures.ts`).

## 데이터 모델 요약
| 테이블 | 역할 | 주요 규칙 |
|---|---|---|
| plans | 계획(기간·우선순위·성공 기준·예상 시간) | end_date ≥ start_date, 분 ≥ 0, current_version |
| plan_versions | 수정 전 계획 스냅샷 | UNIQUE(plan_id, version_no), UPDATE·DELETE·TRUNCATE 트리거로 거부 |
| tasks | 할 일 | status는 in_progress/done만, 소프트 삭제(deleted_at), completion_version |
| execution_logs | 실행 기록 | ended_at > started_at, 0 ≤ actual_minutes ≤ 종료 − 시작(분, 내림). 쉬는 시간을 빼고 기록할 수 있다. 값을 비워 보내면 DB 트리거가 종료 − 시작으로 채운다. `actual_minutes_manual`로 자동 계산/직접 입력을 구분하고, 자동 계산 기록은 시각을 고치면 다시 계산되며 직접 입력 값은 유지된다(새 상한 초과 시 거부 → API 400). 판정은 트리거 한 곳에서 한다 |
| completion_records | 완료 이력(멱등) | UNIQUE(idempotency_key), UNIQUE(task_id, completion_version), 취소는 cancelled_at |
| idempotency_keys | 완료·완료 취소 요청 키와 첫 응답 | key PK, action은 complete/uncomplete, task_id FK. 같은 키 재전송 시 저장된 응답을 돌려준다(STEP 02-2a 마이그레이션) |
| reviews | 회고와 개선점 | applied_plan_id ↔ plans.source_review_id로 다음 계획 반영 추적 |

"지연"과 "막힘"은 저장하는 상태가 아니라 집계 규칙으로 판정한다. STEP 01 화면의 5개 상태 선택지는 STEP 02-2에서 이 모델에 맞춰 바꾼다.

## 데이터 규칙
- 날짜(DATE)는 `'YYYY-MM-DD'` 문자열로 주고받는다. 시각은 timestamptz(UTC)로 저장하고 API는 UTC ISO 8601(`Z`)로 응답한다. 화면이 Asia/Seoul로 바꿔 표시한다.
- 시간 단위는 분(정수, ≥ 0)이다. 할 일 예상 시간의 NULL은 "미입력"으로 표시하되 집계에서는 0으로 더한다.
- 회고 집계(C28~C32)는 서버 한 곳(`apps/api/src/repositories/reviewSummary.ts` + `services/reviews.ts`)에서만 계산한다. 합계는 `COALESCE(SUM(...), 0)`으로 0을 보장한다. 문장 정의는 DB 계약의 `aggregates`에 있다.
  - **범위(사용자 결정 2026-12-08)**: 기간으로 할 일을 거르지 않는다. `GET /api/plans/:id/review-summary`는 해당 계획의 삭제되지 않은 할 일 전체를 집계하고, `from`·`to`를 보내면 400이다. 마감일 없는 할 일이 빠지면 C28과 어긋나기 때문이다.
  - **기간별 회고(STEP 04 구현)**: 선택 기간과 하루라도 겹치는 계획들의 할 일 전체를 합쳐 같은 규칙으로 집계한다. 할 일을 날짜로 자르지 않는다. 집계 함수 `summarizePlans(db, planIds, now)`를 그대로 쓴다(`services/reviews.ts`의 `resolveScope` → `scopeSummary`).
  - **오늘**: C30의 오늘은 기간과 무관하게 Asia/Seoul 기준 실제 오늘이다. 서버가 주입 가능한 현재 시각(`createApp(pool, { now })`)으로 'YYYY-MM-DD'를 계산해 SQL에 넘긴다.
  - **근거 목록**: 항목별 WHERE 조건은 `METRIC_WHERE` 한 곳에 정의하고, 집계(COUNT)와 근거 목록(`evidence()`, `logEvidence()`), 상태별 분포(`statusBreakdown()`)가 같은 조건을 쓴다(STEP 04 `metricEvidence`, `charts`).
  - **중복 반영 방지(STEP 04)**: 스키마 변경 없이 회고 행 잠금(`FOR UPDATE`)과 조건부 UPDATE(`applied_plan_id IS NULL`)로 막는다. `plans.source_review_id`에 UNIQUE를 거는 것은 추가 방어(운영 DB 마이그레이션 필요)로 남겨 두었다.
- 사용자 입력은 텍스트로만 렌더링한다(innerHTML, dangerouslySetInnerHTML 금지). SQL은 항상 매개변수화한다.

## 환경 분리와 비밀 설정
| Neon 프로젝트 | 용도 | 연결 문자열 위치 |
|---|---|---|
| pds-dev | 개발 | `.env`의 `DATABASE_URL`(direct, 마이그레이션·스키마 테스트), `DATABASE_URL_POOLED`(pooled, 앱) |
| pds-test | 자동 테스트·XSS 테스트 문자열 | `.env`의 `TEST_DATABASE_URL`(direct, 테스트·마이그레이션), `TEST_DATABASE_URL_POOLED`(pooled) |
| pds-prod | 운영(실제 데이터) | **Vercel 환경변수에만** 넣는다. `.env`에는 넣지 않는다. 마이그레이션 적용 외의 쓰기는 하지 않는다 |

- 이름 규칙: 접미사가 없는 이름이 direct, `_POOLED`가 붙은 이름이 pooled(호스트에 `-pooler`)다. 코드에서는 `connectionString(target, "direct" | "pooled")`로 고른다.
- 앱(서버리스 함수)은 pooled 연결을 쓴다. 마이그레이션과 스키마 테스트는 세션 단위 잠금·트랜잭션을 쓰므로 direct 연결을 쓴다.
- DB 테스트(`tests/db`)는 시작할 때 테스트 연결 문자열이 개발 DB와 같은 호스트를 가리키면 실행을 거부한다. `TEST_DATABASE_URL`과 `TEST_DATABASE_URL_POOLED`가 서로 다른 엔드포인트를 가리켜도 거부한다.
- 비밀값은 `.env`(Git 제외)와 Vercel 환경변수에만 둔다. `VITE_` 접두사는 쓰지 않는다. 오류 로그에는 연결 문자열을 넣지 않는다.

## 화면 상태와 URL(STEP 03)
- 대상 계획(`plan`), 할 일 검색·필터·정렬(`q`, `status`, `priority`, `tag`, `due_from`, `due_to`, `sort`, `dir`), 열린 할 일(`task`)은 URL 쿼리에 둔다(`apps/web/src/urlState.ts`). 화면 이동은 해시(`#do` 등)이고 쿼리는 유지된다. 새로고침하거나 주소를 복사해 열면 같은 상태로 복원된다.
- URL에서 읽은 값은 허용 목록·형식으로 거르고, 아니면 기본값을 쓴다(서버 400 방지). 기본값(`sort=created_at`, `dir=asc`)은 주소에 남기지 않는다. 히스토리를 늘리지 않도록 `history.replaceState`를 쓴다.
- 정렬 설명 문장(`describeSort`)은 서버 `ORDER BY 기준 dir NULLS LAST, created_at ASC, id ASC`를 글자로 옮긴 것이다. 서버 정렬을 바꾸면 이 문장도 함께 바꾼다.
- 계획 버전 비교는 서버가 준 버전 스냅샷(`plan_versions.snapshot`)의 값을 나란히 보여 주는 표시 기능이다(집계가 아니다).
## 회고 화면 상태와 URL(STEP 04)
- 회고 범위(`scope=period`, `from`, `to`)와 선택한 지표(`metric`)는 URL 쿼리에 둔다. 근거 화면은 새로고침해도 유지된다. 원본 회고 링크는 `review=<회고 ID>`로 해당 회고를 강조한다.
- 열린 계획 상세는 `open=<계획 ID>`로 유지한다(새로고침·회고에서 반영된 계획으로 이동). 닫으면 지운다.
- 화면은 지표 값·완료율·편차·차트 값을 서버 응답 그대로 표시한다. 막대 길이(비율)만 화면에서 그린다.
