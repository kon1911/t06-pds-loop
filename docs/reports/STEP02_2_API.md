# STEP 02-2 API 연결

작업 폴더: `t06-pds-loop` (git 브랜치 `main`, 원격 없음, 로컬 커밋만). STEP 02-2는 사용자 승인에 따라 a(서버 기반·계획·할 일 API) → b(회고 API·회고 집계) → c(화면 전환·E2E)로 나눠 진행하고, 부분마다 이 문서에 절을 덧붙인다.

---

## 02-2a 서버 기반 · 계획 · 할 일 · 완료 멱등성 (2026-12-08)

### 1) 요약
- Express 서버 기반(pooled 연결, 서버리스용 Pool 설정, SSL 경고 0건, helmet, JSON 100kb 제한, 내부 정보 없는 단일 오류 형식, DB 상태만 주는 `/api/health`, Vite `/api` 프록시)을 만들었다.
- 계획 API(V1 생성·변경 사유 필수 수정·보관·버전 목록), 할 일 API(검색·필터·정렬·소프트 삭제), `Idempotency-Key` 필수 완료/완료 취소, 기존 실행 기록 API를 할 일 API에 연결했다.
- `pnpm run test:db` 65/65 통과(기존 39개 그대로 + 새 API 테스트 26개). 단위 4/4, E2E 6/6(아직 미리보기 데이터 화면). 빌드 번들이 개발 빌드로 커지던 문제를 찾아 고쳤다(250.33kB, `jsxDEV` 0건).

### 2) 변경 파일 목록
이 커밋에는 직전 커밋(`635cefe`) 이후 미커밋으로 남아 있던 **실행 기록 API 작업과 Git Bash PATH 조사 기록**도 함께 들어간다.

| 파일 | 변경 내용 |
|---|---|
| `apps/api/src/db.ts` | `normalizeSslMode()`(require·prefer·verify-ca → verify-full), `createPool` 서버리스 설정(max 5, idle 10초, connect 10초, allowExitOnIdle, error 이벤트는 메시지만 기록), INT8 → Number 파서, `withTransaction`, `Queryable` |
| `apps/api/src/app.ts` (신규) | `createApp(pool, { now })`: helmet, `express.json({ limit: "100kb" })`, `/api/health`, 라우트 연결, `/api` 404, 공통 오류 처리기 |
| `apps/api/src/errors.ts`, `validation.ts` (신규) | `HttpError`, `badRequest`·`notFound`·`pgError` / zod 공통 스키마(uuid, 실제 달력 날짜, 우선순위, 분, 필수·선택 텍스트, 태그) |
| `apps/api/src/server.ts` (신규) | 로컬 실행 진입점(pooled 연결, `API_PORT` → `PORT` → 3000) |
| `apps/api/src/repositories/{plans,tasks,completions,executionLogs}.ts` (신규) | 모든 SQL. 매개변수화, 정렬 기준은 허용 목록 매핑, LIKE 특수문자 이스케이프 |
| `apps/api/src/services/{plans,tasks,executionLogs}.ts` (신규) | 트랜잭션·규칙(버전 추가, 409 충돌, 보관 계획에 할 일 추가 거부, 멱등 완료, 실행 기록 400 이유) |
| `apps/api/src/routes/{plans,tasks,executionLogs}.ts` (신규) | 요청 검증(`.strict()`), 응답 형식 |
| `db/migrations/1765324800000_idempotency-keys.js` (신규) | `idempotency_keys` 테이블(키, task_id FK, action, 첫 응답 jsonb). 마이그레이션은 이제 3개 |
| `contracts/pds-schema-v2.json` | 마이그레이션 3개, `idempotency_keys` 추가, `plan_versions` 규칙 문구(생성 시 V1, 수정·보관마다 다음 버전, 변경 사유 필수) |
| `scripts/migrate.ts` (신규) | `dev|test` × `up|down` 마이그레이션 실행기(direct 연결, SSL 정규화). `package.json`의 `db:migrate:*`가 사용 |
| `tests/helpers/testDb.ts`, `tests/helpers/api.ts` (신규) | 테스트 DB 안전 확인·마이그레이션·데이터 비우기 / supertest 앱, 시각 주입, 계획·할 일 생성 도우미, 내부 정보 노출 검사 |
| `tests/api/{plans,tasks,completion,executionLogs}.test.ts` (신규) | API 통합 테스트(아래 3번) |
| `tests/db/schema.test.ts` | 공용 도우미 사용으로 정리(테스트 내용은 그대로) |
| `vite.config.ts` (신규) | `/api` 프록시, `envDir: false`(아래 6번 번들 문제) |
| `.env.example` | `NODE_ENV=development` 줄 삭제 |
| `package.json`, `pnpm-lock.yaml` | express 5.3.0, helmet 8.3.0, zod 4.6.7 / supertest 7.3.2, `@types/express`, `@types/supertest`. 스크립트 `test:db`(tests/db + tests/api, 파일 순차), `db:migrate:*`, `dev:api` |
| `tsconfig.json` | `erasableSyntaxOnly`, `allowImportingTsExtensions`, include에 `vite.config.ts` |
| `docs/ARCHITECTURE.md` | 로컬 프록시, API 서버 기반(연결·SSL·헤더·오류 형식·health), API 목록, 멱등 처리, `idempotency_keys` |
| `docs/reports/STEP02_1_DB_CONTRACT.md` | Git Bash PATH 문제 원인과 해결 방법 절(이전 작업분) |
| `docs/reports/STEP02_2_API.md` (신규) | 이 보고서 |

### 3) 실행한 명령과 테스트 결과
| 명령 | 결과 |
|---|---|
| `pnpm run typecheck` | 오류 0 |
| `pnpm test` (Vitest 단위) | 4/4 통과 |
| `pnpm run test:db` (pds-test, tests/db + tests/api) | **65/65 통과** — 스키마 29, 실행 기록 API 10(기존 39개 유지), 계획 API 9, 할 일 API 9, 완료 멱등성 8 |
| `pnpm run db:migrate:dev` | pds-dev에 `1765324800000_idempotency-keys` 적용(이제 3개 모두 적용). pds-test는 테스트가 시작할 때 up |
| `pnpm run db:check` | 4/4 OK, SSL 경고 0건(값 미출력) |
| `pnpm run build` 1회차 | 성공했지만 JS 번들 **474.84kB**(이전 250.33kB), `jsxDEV` 281건 → 6번 참조 |
| `pnpm run build` 수정 후 | JS **250.33kB**(gzip 78.94kB), CSS 13.62kB, `jsxDEV` 0건. 번들에 express·helmet·pg-pool·zod·`process.env` 문자열 0건 |
| `pnpm run test:e2e` (Playwright Chromium) | 6/6 통과(화면은 아직 미리보기 데이터. 실제 API 연결은 02-2c) |

새 API 테스트(이름 그대로):
- 계획(`tests/api/plans.test.ts`): 생성하면 V1이 저장된다 / 수정하면 V2가 추가되고 plan_id는 유지되며 V1은 수정 전 값 그대로다 / 변경 사유가 없거나 공백이면 400이고 버전은 늘지 않는다 / 다른 곳에서 먼저 수정했으면(expectedVersion 불일치) 409 / 보관하면 status = archived, 새 버전이 추가되고 기본 목록에서 빠진다 / 잘못된 입력은 400 / 없는 ID는 404, 잘못된 ID 형식은 400 / 오류 응답에는 스택·내부 경로·SQL이 없고 형식이 같다 / /api/health는 DB 상태만 돌려주고 보안 헤더가 붙는다
- 할 일(`tests/api/tasks.test.ts`): 생성·수정 값이 그대로 저장되고 날짜는 문자열 그대로 돌아온다 / 삭제는 소프트 삭제: 이후 조회·수정·완료·실행 기록은 404, 목록에서 빠진다 / 상세 조회에 실행 기록이 함께 나온다 / 잘못된 입력·쿼리는 400, 없는 계획·할 일은 404이고 내부 정보가 없다 / 검색 q는 제목·설명에서 찾고 %, _를 문자 그대로 다루며 다른 계획은 섞이지 않는다 / 상태·우선순위·태그·마감 기간 필터와 조합 / 정렬 기준·방향대로 정렬되고 값이 없는 행은 방향과 관계없이 마지막이다 / 정렬 값이 모두 같아도 같은 조건으로 20회 조회한 순서가 매번 같다 / 실행 기록을 저장·수정해도 계획·할 일의 예상 시간과 계획 버전은 그대로다
- 완료 멱등성(`tests/api/completion.test.ts`): 헤더가 없거나 형식이 틀리면 400 / 같은 키를 다시 보내면 첫 결과를 그대로 돌려주고 완료 기록은 1건이다 / 다른 키 2개를 동시에 보내도 완료 기록은 1건이다 / 같은 키 2개를 동시에 보내도 완료 기록은 1건이고 두 응답이 같다 / 완료 취소 후 다시 완료하면 새 완료 기록이 생기고 이전 기록은 취소 표시가 남는다 / 예전 키를 다시 보내면 첫 응답만 돌려주고 상태는 바뀌지 않는다 / 이미 목표 상태면 기록을 만들지 않는다(changed = false) / 다른 할 일이나 다른 동작에 쓴 키는 422로 거부하고 상태를 바꾸지 않는다

작업 중 실패와 수정(원문 요약):
- 실행 기록 생성에서 종료 < 시작이고 실제 시간을 비우면 500이 났다. 트리거가 음수 값을 채워 `actual_minutes_check`에 먼저 걸린 것이 원인이다. 서비스에서 시각 순서를 먼저 검사(400 `invalid_time_range`)하고, 그 밖의 CHECK 위반(23514)도 400 `constraint_violation`으로 바꿨다.
- 완료 테스트 1회차에서 `Invalid character in header content`. **테스트 코드 실수**다: "형식이 틀린 키" 예로 한글 헤더 값을 보냈는데, HTTP 헤더에 넣을 수 없는 값이라 요청이 서버에 닿기 전에 클라이언트에서 실패했다. 값을 `"short"`(8자 미만)로 바꿨고 API 코드는 바꾸지 않았다.

### 4) 평가 기준별 판정 변화
`docs/ACCEPTANCE_MATRIX.md`는 이번에 고치지 않았다. 사용자와 합의한 대로 화면까지 실제 API로 바꾼 뒤(02-2c) 테스트 이름과 함께 한 번에 반영한다. 아래는 API 수준 통합 테스트(pds-test, 로컬)로 확인된 범위이며, 화면 기준 판정은 아직 PENDING이다.

| 기준 | API 수준에서 확인한 것 | 매트릭스 판정 |
|---|---|---|
| C08 계획 버전 | V1 생성, 수정 시 V2 추가·plan_id 유지, 변경 사유 필수, 보관 시 새 버전 | PENDING(02-2c에서 로컬 PASS 후보) |
| C18~C20 검색·필터·정렬 | q·상태·우선순위·태그·마감 기간, 정렬과 고정 순서(20회 동일) | PENDING(위와 같음) |
| C21·C22 완료·멱등 | 같은 키 재전송, 다른 키 동시 전송, 완료 취소 후 재완료, 예전 키 재전송 | PENDING(위와 같음) |
| C25·C27 실행 기록 | 자동/직접 입력, 상한 400, 되돌리기, 저장 후 예상 시간 불변 | PENDING(위와 같음) |
| 오류 처리·보안 헤더 관련 기준 | 400/404/409/413/422 형식, 스택·SQL 미노출, helmet | PENDING(위와 같음) |

### 5) 사용자가 직접 해야 할 일
- **로컬 `.env`에서 `NODE_ENV=development` 줄을 지워 주세요**(값 확인·수정은 사용자 몫이라 손대지 않았습니다). `vite.config.ts`의 `envDir: false`로 빌드 문제는 이미 막았으므로 지우지 않아도 빌드는 정상이지만, 서버 쪽에서 의도치 않게 개발 모드로 해석될 여지를 없애기 위함입니다.
- 그 밖에 이번 부분에서 사용자가 할 일은 없다. 운영 DB 마이그레이션(이제 3개)은 STEP 02-B 할 일 목록에 넣는다.

### 6) 남은 문제와 위험
- **번들 문제(해결)**: `.env.example`에 있던 `NODE_ENV=development`가 `.env`로 복사되어 있었고, Vite가 루트 `.env`를 읽으면서 `vite build`가 React 개발 빌드를 넣었다(474.84kB, `jsxDEV` 281건). `vite.config.ts`를 치워도 같은 크기였으므로 설정이 아닌 `.env`가 원인으로 판단했다. 브라우저 번들은 환경변수를 쓰지 않으므로 `envDir: false`로 Vite가 `.env`를 읽지 않게 했고, `.env.example`에서 해당 줄을 지웠다. 부수 효과로 서버 비밀값 파일이 Vite에 읽히는 경로 자체가 없어졌다.
- 완료 처리는 할 일 행 잠금으로 직렬화한다. 같은 할 일에 동시 요청이 몰리면 대기하지만, 1인 다이어리 규모에서는 문제가 되지 않는다고 판단했다.
- `idempotency_keys`는 지우지 않고 쌓인다. 키당 1행이며 Neon Free 용량(0.5GB) 대비 작지만, 만료 정책은 정하지 않았다.
- 화면은 아직 미리보기 데이터를 쓴다. E2E 6/6은 실제 API 연결을 검증하지 않는다(02-2c).
- Vercel 함수 진입점, `vercel.json`, `attachDatabasePool`은 STEP 02-B 대상이다.

### 7) 확인하지 못한 것
- Vercel 배포 환경에서의 동작(pooled 연결, 콜드 스타트, 리전 지연)은 실행하지 않았다.
- 413(본문 100kb 초과) 응답은 코드에만 있고 전용 테스트는 만들지 않았다.
- `/api/health`의 503(DB 불가) 응답은 테스트하지 않았다.
- `.env`에 `NODE_ENV=` 줄이 1개 있다는 것만 확인했다(다른 값은 출력하지 않음). 이 줄이 원인이라는 판단은 위 비교 실험과 `envDir: false` 적용 후 정상화로 추론한 것이다.

커밋 전 점검(02-2a): 스테이징 33개 파일, 약 225KB(10MB 미만). node_modules·dist·playwright-report·test-results·e2e-artifacts·`.env` 미포함(`.env.example`만 포함). 스테이징 파일의 연결 문자열·Neon 비밀번호·토큰·개인키·`VITE_` 변수 패턴 0건(값 미출력).

---

## 02-2b 회고 API · 회고 집계 (2026-12-08)

### 1) 요약
- 회고 API(목록·상세·생성·수정)와 `GET /api/plans/:id/review-summary`(C28~C32 서버 SQL 집계)를 만들었다. 집계 범위는 사용자 결정대로 **계획의 할 일 전체이고 기간으로 거르지 않으며, `from`·`to`를 보내면 400**이다.
- 집계 함수는 계획 ID 목록을 받고, 항목별 WHERE 조건을 한 곳(`METRIC_WHERE`)에 두어 집계와 근거 목록이 같은 조건을 쓴다(STEP 06 재사용 구조). C30의 오늘은 주입 가능한 현재 시각으로 계산한 서울 날짜다.
- `pnpm run test:db` 76/76(새 회고 테스트 11개). 중간에 간헐 실패 2종(시간 초과·원인 미확인 1건)이 있었고, 사용자 지시대로 시간 제한 30초, 정리 코드를 자기 데이터만 지우도록 변경, 실행 출력 파일 저장을 적용했다.

### 2) 변경 파일 목록
| 파일 | 변경 내용 |
|---|---|
| `apps/api/src/repositories/reviews.ts` (신규) | 회고 SQL(목록·조회·생성·수정) |
| `apps/api/src/repositories/reviewSummary.ts` (신규) | 항목별 WHERE 조건 `METRIC_WHERE`(planned·completed·late·blocked), 매개변수 CTE, `summarize()`(집계), `evidence()`(근거 목록) |
| `apps/api/src/services/reviews.ts` (신규) | 회고 규칙(기간 검사, 계획 존재 확인), `seoulToday(now)`, `summarizePlans(db, planIds, now)`, `planSummary()` |
| `apps/api/src/routes/reviews.ts` (신규) | `GET`·`POST /plans/:planId/reviews`, `GET`·`PATCH /reviews/:id`, `GET /plans/:id/review-summary`(쿼리 매개변수 거부) |
| `apps/api/src/app.ts` | 회고 라우터 연결 |
| `tests/api/reviews.test.ts` (신규) | 회고 API·집계 통합 테스트 11개 |
| `tests/helpers/testDb.ts` | `resetData`(테이블 전체 TRUNCATE) → `deleteOwnData(pool, planIds)`(지정한 계획과 하위 데이터만 삭제) |
| `tests/helpers/api.ts` | 앱을 바깥에서 감싸 `POST /api/plans` 201 응답의 계획 ID를 기록하고, 각 테스트 뒤·파일 끝에 그 데이터만 지운다(앱 코드는 바꾸지 않음) |
| `tests/api/plans.test.ts` | 전체 목록 개수에 의존하던 단언 2곳을 "이 테스트의 계획 포함 여부"와 "실패한 생성 전후 개수 동일"로 변경 |
| `scripts/test-db.ts` (신규) | `test:db` 실행기: 파일 순차, 시간 제한 30초, 출력 전체를 `test-logs/db/test-db-<UTC 시각>.log`에 저장(Git 제외 폴더, `.gitignore`에 `test-logs/` 추가). 재시도 없음 |
| `package.json` | `test:db` → `node --env-file-if-exists=.env scripts/test-db.ts` |
| `contracts/pds-schema-v2.json` | `revision`, `aggregates`에 `scopeDecision`·`planApi`·`periodReview`·`today`·`evidence` 추가, `late` 문구를 주입된 오늘 기준으로 수정 |
| `docs/ARCHITECTURE.md` | API 목록에 회고 3줄, 데이터 규칙에 집계 범위 결정·기간별 회고·오늘·근거 목록 |
| `README.md` | `test:db` 설명 갱신 |
| `.gitignore` | `test-logs/` 추가 |
| `.env` (Git 제외) | 사용자 허락에 따라 `NODE_ENV=development` 줄만 삭제(13줄 → 12줄, 값 미출력) |
| `docs/reports/STEP02_2_API.md` | 이 절 |

### 3) 실행한 명령과 테스트 결과
| 명령 | 결과 |
|---|---|
| `pnpm run typecheck` | 오류 0 |
| `tests/api/reviews.test.ts` 1회차 | 10/11. 실패: 근거 목록 테스트 — `bind message supplies 2 parameters, but prepared statement "" requires 1`. 오늘을 쓰지 않는 조건의 근거 조회에 매개변수 2개를 넘긴 **제 코드 실수**. 매개변수를 CTE(`WITH p AS (SELECT $1::uuid[], $2::date)`)로 한 번 받아 모든 조건이 참조하게 고친 뒤 11/11 |
| `pnpm run test:db`(시간 제한 5초) | 76개 중 1건 실패가 2회: ①「정렬 기준·방향대로 정렬되고…」 5406ms(메시지 미보존) ②「상태·우선순위·태그·마감 기간 필터와 조합」 `TestTimeoutError: Test timed out in 5000ms`. 해당 테스트 단독 6회는 모두 통과 |
| `pnpm run test:db`(시간 제한 30초, 사용자 승인) | 15회 중 1회 실패: 「예전 키를 다시 보내면 첫 응답만 돌려주고 상태는 바뀌지 않는다」(오류 원문 미보존). 그 뒤 12회 연속 76/76. completion 파일 단독 8회 통과 |
| 정리 코드 변경 후 `pnpm run test:db` | 76/76, 출력 `test-results/db/test-db-2026-12-08T12-33-07-673Z.log` 저장 확인. ※ 처음에는 `test-results/db/`에 저장했는데, Playwright(E2E)가 실행할 때 `test-results/`를 비워 이 로그가 지워졌다. 그래서 저장 폴더를 `test-logs/db/`로 옮겼다. |
| 실행 후 pds-test 행 수 조회(SELECT만) | plans·plan_versions·tasks·execution_logs·completion_records·idempotency_keys·reviews 모두 0행 → 각 파일이 자기 데이터를 남기지 않음 |
| 정리 코드 변경 후 추가 3회 | 3회 모두 76/76(실행 로그 3개 저장. 그중 2개는 폴더 이동 전 `test-results/db/`에 저장되어 1개가 E2E 실행 때 지워짐, 3회차는 `test-logs/db/test-db-2026-12-08T12-40-35-370Z.log`) |

회고 테스트(이름 그대로): 생성·조회·목록·수정: 값과 날짜 문자열이 그대로 저장되고 빈 문자열은 null이다 / 잘못된 입력은 400, 없는 계획·회고는 404이고 내부 정보가 없다 / 할 일이 없으면 모든 값이 0이다 / 삭제한 할 일과 다른 계획의 할 일·실행 기록은 빠지고, 계획 자체의 예상 시간은 쓰지 않는다 / 완료 수는 현재 상태 기준: 완료 취소하면 바로 빠지고 다시 완료하면 1건으로 센다 / 막힘은 할 일 단위로 한 번만 센다(사유 2건이어도 1) / C32: 실행 기록이 없는 할 일은 실제 0, 차이 = 실제 − 예상(음수 가능), 예상 미입력은 0으로 더한다 / C30 지연: 서울 기준 오늘보다 마감이 앞선 미완료만 센다(서울 자정 경계, 오늘 마감·완료 제외) / from·to 등 쿼리 매개변수를 보내면 무시하지 않고 400, 없는 계획은 404 / 항목별 근거 목록은 같은 WHERE 조건으로 만들어 목록 길이가 집계 값과 같다 / 계획 여러 개의 ID를 넘기면 할 일 전체를 합쳐 같은 규칙으로 집계한다

서울 자정 경계 테스트: 시각을 `2026-12-08T14:59:59Z`(서울 12-08 23:59:59)로 주입하면 오늘 = 2026-12-08이고 12-07 마감만 지연(1), `2026-12-08T15:00:00Z`(서울 12-09 00:00:00, UTC 날짜는 아직 12-08)로 주입하면 오늘 = 2026-12-09이고 12-08 마감도 지연(2). 그 할 일을 완료하면 지연 1, 완료 2로 중복 없음.

### 4) 평가 기준별 판정 변화
매트릭스는 02-2c에서 화면까지 연결한 뒤 테스트 이름과 함께 반영한다(02-2a와 같음). API 수준에서 확인한 범위:

| 기준 | API 수준에서 확인한 것 | 매트릭스 판정 |
|---|---|---|
| C28 | 삭제된 할 일·다른 계획 제외, 빈 계획 0 | PENDING(02-2c에서 로컬 PASS 후보) |
| C29 | 완료 취소 즉시 반영, 재완료 1건 | PENDING(위와 같음) |
| C30 | 서울 자정 전후, 오늘 마감 제외, 완료 제외, 마감일 없음 제외 | PENDING(위와 같음) |
| C31 | 한 할 일에 사유 2건 → 1, 사유 없는 기록 제외, 삭제된 할 일 제외 | PENDING(위와 같음) |
| C32 | 실행 기록 없음 → 실제 0·차이 음수, 예상 미입력 0, 0분 기록, 여러 기록 합계, 계획 자체 예상 시간 미사용, 빈 계획 0 | PENDING(위와 같음) |

### 5) 사용자가 직접 해야 할 일
- 없음. `.env`의 `NODE_ENV=development` 줄은 허락받아 삭제했다.

### 6) 남은 문제와 위험
- **DB·API 테스트 간헐 실패(원인 미확인)**: 76개 중 1건이 가끔 실패했다(위 3번). 사용자 가설 "테스트 파일이 병렬로 실행되며 한 파일의 정리가 다른 파일의 데이터를 지운다"를 확인한 결과:
  - 병렬 실행: **해당 없음.** `test:db`는 이미 `--no-file-parallelism`(파일 순차)이었고 별도 vitest 설정 파일이 없다. 한 파일 안의 테스트도 기본값(순차)이다.
  - 정리 범위: **해당.** `useApi`를 쓰는 4개 파일(plans·tasks·completion·reviews)이 테스트마다 7개 테이블을 모두 TRUNCATE했다. 다만 파일이 순차 실행이라 이 정리가 다른 파일의 실행 중 데이터를 지울 수는 없었으므로, 이번 실패의 원인으로 보기는 어렵다.
  - 조치(지시대로): 파일 순차 실행을 유지하고, 정리 코드를 자기가 만든 계획과 하위 데이터만 지우도록 바꿨다. 실행 후 테이블이 모두 0행임을 확인했다.
  - 결론: **원인 미확인.** 실패 2건은 `TestTimeoutError`(5초)와 5406ms였고, 30초에서의 1건은 오류 원문을 남기지 못했다. Neon(싱가포르) 왕복 지연이나 일시적 연결 문제를 의심하지만 확인하지 못했다. 이후 실패가 나면 `test-logs/db/`의 로그 원문으로 확인한다.
  - 시간 제한은 30초에서 더 늘리지 않았고, 재시도는 넣지 않았다.
- 정리가 테스트 실패·중단으로 실행되지 못하면 그 데이터가 pds-test에 남는다. 테이블 전체를 지우지 않으므로 다음 실행이 자동으로 치우지도 않는다. 전체 목록 개수에 의존하던 단언은 고쳐 두었다.
- `ALTER TABLE plan_versions DISABLE TRIGGER`는 정리 트랜잭션 동안 테이블 잠금을 잡는다. 파일 순차 실행이라 지금은 문제없지만, 나중에 파일 병렬 실행을 켜면 정리 방식을 다시 봐야 한다.
- 회고 수정에는 버전 관리·충돌 검사(409)가 없다. 과제 기준에 요구가 없어 넣지 않았다.
- 근거 목록 `evidence()`는 repository 함수와 테스트만 있고 API·화면은 STEP 06이다.

### 7) 확인하지 못한 것
- 간헐 실패의 실제 원인(위 6번).
- 30초 제한에서 실패한 1건의 오류 원문(당시 출력 미보존).
- 회고 API는 화면과 연결하지 않았다(02-2c).

커밋 전 점검(02-2b): 스테이징 16개 파일, 약 95KB(10MB 미만). node_modules·dist·playwright-report·test-results·test-logs·e2e-artifacts·`.env` 미포함. 스테이징 파일의 연결 문자열·Neon 비밀번호·토큰·개인키·`VITE_` 변수 패턴 0건(값 미출력). 이 커밋 시점에 이미 시작한 02-2c 화면 작업 파일(`apps/web/src/` 일부)은 스테이징하지 않고 제외했다.
