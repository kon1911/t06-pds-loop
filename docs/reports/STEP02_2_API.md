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
