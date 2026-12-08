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

STEP 02-B에서 확인할 것:
- `/api/*` rewrite와 SPA 대체 rewrite를 함께 쓰는 구체적 `vercel.json` 예시는 공식 문서에서 찾지 못했다. 배포 미리보기에서 직접 검증한다.
- Vercel 함수 리전을 Neon 리전(싱가포르)과 맞출 수 있는지 Hobby 설정 화면에서 확인한다.

로컬 개발에서는 Vite 개발 서버가 `/api`를 로컬 Express 프로세스로 프록시한다(STEP 02-2).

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

## 데이터 모델 요약
| 테이블 | 역할 | 주요 규칙 |
|---|---|---|
| plans | 계획(기간·우선순위·성공 기준·예상 시간) | end_date ≥ start_date, 분 ≥ 0, current_version |
| plan_versions | 수정 전 계획 스냅샷 | UNIQUE(plan_id, version_no), UPDATE·DELETE·TRUNCATE 트리거로 거부 |
| tasks | 할 일 | status는 in_progress/done만, 소프트 삭제(deleted_at), completion_version |
| execution_logs | 실행 기록 | ended_at > started_at, 0 ≤ actual_minutes ≤ 종료 − 시작(분, 내림). 쉬는 시간을 빼고 기록할 수 있다. 값을 비워 보내면 DB 트리거가 종료 − 시작으로 채운다. `actual_minutes_manual`로 자동 계산/직접 입력을 구분하고, 자동 계산 기록은 시각을 고치면 다시 계산되며 직접 입력 값은 유지된다(새 상한 초과 시 거부 → API 400). 판정은 트리거 한 곳에서 한다 |
| completion_records | 완료 이력(멱등) | UNIQUE(idempotency_key), UNIQUE(task_id, completion_version), 취소는 cancelled_at |
| reviews | 회고와 개선점 | applied_plan_id ↔ plans.source_review_id로 다음 계획 반영 추적 |

"지연"과 "막힘"은 저장하는 상태가 아니라 집계 규칙으로 판정한다. STEP 01 화면의 5개 상태 선택지는 STEP 02-2에서 이 모델에 맞춰 바꾼다.

## 데이터 규칙
- 날짜(DATE)는 `'YYYY-MM-DD'` 문자열로 주고받는다. 시각은 timestamptz(UTC)로 저장하고 API는 UTC ISO 8601(`Z`)로 응답한다. 화면이 Asia/Seoul로 바꿔 표시한다.
- 시간 단위는 분(정수, ≥ 0)이다. 할 일 예상 시간의 NULL은 "미입력"으로 표시하되 집계에서는 0으로 더한다.
- 회고 집계(C28~C32)는 서버 집계 서비스 한 곳에서만 계산한다. 합계는 `COALESCE(SUM(...), 0)`으로 0을 보장하고, 지연 판정의 오늘은 `(now() AT TIME ZONE 'Asia/Seoul')::date`다. 문장 정의는 DB 계약의 `aggregates`에 있다.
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
