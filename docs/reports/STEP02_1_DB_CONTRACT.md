# STEP 02-1 STEP 01 재검증 · DB 계약 확정 · pds-dev/pds-test 마이그레이션

작성일: 2026-12-08 · 작업 폴더: `t06-pds-loop` (git 브랜치 `main`, 이번 단계 변경은 미커밋)

## 1) 요약
- 4개 DB 연결(pds-dev·pds-test 각각 direct·pooled)에 `SELECT 1`이 모두 OK였고, pds-dev·pds-test에 초기 마이그레이션을 적용했다(두 DB 모두 데이터 0행).
- 환경변수 이름을 `DATABASE_URL`(direct) / `DATABASE_URL_POOLED`(pooled)와 같은 규칙으로 확정하고 코드·스크립트·테스트·문서를 맞췄다. 사용자 결정에 따라 `execution_logs.actual_minutes`를 "0 ≤ 값 ≤ 종료 − 시작(분, 내림), 비우면 자동 계산"으로 바꿨다.
- STEP 01 재검증: 타입 검사·빌드 통과, Vitest 4/4, Playwright 6/6, DB 스키마 테스트 19/19 통과.

## 2) 변경 파일 목록
이번 작업(STEP 02-1 후반)에서 바꾼 파일:

| 파일 | 변경 내용 |
|---|---|
| `.env.example` | `DATABASE_URL_UNPOOLED` → `DATABASE_URL_POOLED`, `TEST_DATABASE_URL_UNPOOLED` → `TEST_DATABASE_URL_POOLED`. 접미사 없음 = direct라는 이름 규칙 주석 |
| `package.json` | `db:migrate:dev`·`db:migrate:test`가 `DATABASE_URL`·`TEST_DATABASE_URL`(direct)을 쓰도록 변경 |
| `apps/api/src/db.ts` | `connectionString(target, kind)`의 두 번째 인자를 `"direct" \| "pooled"`로 바꾸고 `_POOLED` 접미사 규칙 적용 |
| `scripts/db-check.ts` | 확인 대상 키 4개를 새 이름으로 변경 |
| `db/migrations/1765152000000_initial-schema.js` | `execution_logs_minutes_match_check`(같음 강제)를 `execution_logs_minutes_within_check`(상한)로 교체. 빈 값을 채우는 함수 `pds_fill_actual_minutes()`와 트리거 `execution_logs_fill_actual_minutes` 추가, down에 함수 삭제 추가 |
| `contracts/pds-schema-v2.json` | `units.executionMinutes`, `execution_logs.checks`·`triggers`·`rule`, `revision` 갱신 |
| `tests/db/schema.test.ts` | 새 키 이름 사용. test direct·pooled가 다른 엔드포인트면 거부. actual_minutes 테스트 7개로 교체. UNIQUE 조회의 `name[]`을 `text[]`로 캐스트(아래 3번 참조) |
| `docs/ARCHITECTURE.md` | 환경 분리 표의 키 이름·용도, 이름 규칙, execution_logs 규칙 갱신 |
| `docs/ACCEPTANCE_MATRIX.md` | C25 검증 방법을 새 규칙(0분·쉬는 시간 제외 값·미입력 자동 계산·초과 거부)에 맞게 수정. 판정은 그대로 PENDING |
| `README.md` | STEP 02-1 상태, DB 명령, 환경변수 표 추가. 이 PC 전용 경로(`../../work/chromium`) 안내 삭제 |
| `docs/reports/STEP02_1_DB_CONTRACT.md` | 이 보고서 |

같은 STEP 02-1 앞부분에서 이미 바뀌어 있던 파일(이번 작업 시작 시점에 미커밋 상태로 존재): `.gitignore`, `docs/PROJECT_PLAN.md`, `pnpm-lock.yaml`, `tests/e2e/ui.spec.ts`(스크린샷을 `e2e-artifacts/`로), `tsconfig.json`, 신규 `apps/api/`, `db/`, `scripts/`, `tests/db/`. `.env`는 사용자가 값을 넣었고 Git 제외 대상이다.

## 3) 실행한 명령과 테스트 결과
| 명령 | 결과 |
|---|---|
| `pnpm run db:check` | `DATABASE_URL`, `DATABASE_URL_POOLED`, `TEST_DATABASE_URL`, `TEST_DATABASE_URL_POOLED` 모두 OK (4/4). 값은 출력하지 않음 |
| 마이그레이션 상태 조회(임시 스크립트, SELECT만) | 적용 전: pds-dev·pds-test 모두 `pgmigrations` 없음, public 테이블 0개 → 초기 마이그레이션 파일을 직접 수정해도 되는 상태로 판단 |
| `pnpm install --frozen-lockfile` | 성공(이미 최신) |
| `pnpm run typecheck` | 오류 0 |
| `pnpm run build` | 성공 |
| `pnpm test` (Vitest) | 4/4 통과 |
| `pnpm run test:e2e` (Playwright Chromium) | 6/6 통과 |
| `pnpm run test:db` (pds-test) 1회차 | 18/19. 실패 1건: `FK·UNIQUE·트리거가 계약과 같다` — `TypeError: r.cols.join is not a function`. `array_agg(attname)`의 결과 타입 `name[]`을 node-pg가 배열로 파싱하지 않아 문자열로 받은 것이 원인. 이번 계약 변경과 무관한 테스트 코드 문제 |
| `pnpm run test:db` 2회차(`attname::text`로 수정 후) | **19/19 통과** (마이그레이션 up→down→up, 컬럼·FK·UNIQUE·트리거 계약 비교, 제약 조건) |
| `pnpm run db:migrate:dev` | `1765152000000_initial-schema` 적용 완료 |
| 적용 후 상태 조회 | pds-dev·pds-test 모두 마이그레이션 1개, public 테이블 7개(6개 + pgmigrations), plans 0행, execution_logs 0행 |
| 비밀값 검사(작업 폴더, `.env`·node_modules·.git 제외) | 연결 문자열·Neon 비밀번호·토큰·개인키 패턴 0건. `VITE_` 사용 0건. `UNPOOLED` 이름 잔존 0건(STEP 01.5 보고서 제외) |
| `git check-ignore` | `.env`, `dist/`, `e2e-artifacts/` 모두 Git 제외 확인 |

actual_minutes 관련 새 테스트(모두 pds-test에서 트랜잭션 안에서 실행 후 ROLLBACK):
- 종료 − 시작(30분 59초 → 30분)보다 큰 45, 31을 거부
- 음수를 거부
- 30(같음), 20(쉬는 시간 제외), 0을 저장
- NULL로 보내면 30으로 채움, 컬럼을 생략하면 75로 채움(1시간 15분 30초)
- 값을 비워도 종료가 시작보다 이르면 거부
- UPDATE로 종료 시각을 당겨 상한을 넘으면 거부, `actual_minutes = NULL`과 함께 바꾸면 40으로 다시 계산

### 커밋 전 추가 확인: actual_minutes 트리거의 UPDATE 동작
트리거 `execution_logs_fill_actual_minutes`는 `BEFORE INSERT OR UPDATE`이고, `NEW.actual_minutes IS NULL`일 때만 값을 채운다. UPDATE 문에서 해당 컬럼을 지정하지 않으면 `NEW.actual_minutes`는 기존 값이므로 다시 계산되지 않는다. 상한 CHECK(`execution_logs_minutes_within_check`)는 트리거가 끝난 뒤의 행에 적용된다. 이 분석으로 원하는 세 동작을 이미 만족한다고 판단했고, **트리거와 마이그레이션은 수정하지 않았다**. 아래 테스트 4개를 `tests/db/schema.test.ts`에 추가했다(10:00~11:00, 상한 60분, 직접 넣은 값 50분).

| 경우 | 테스트 | 결과 |
|---|---|---|
| ① UPDATE에서 NULL일 때만 채움 | `actual_minutes = NULL`로 UPDATE → 60으로 다시 채움 | 통과 |
| ② 메모만 수정하면 직접 넣은 값 유지 | `memo`만 UPDATE → 50 유지 | 통과 |
| ② (추가) 시각이 바뀌어도 상한 안이면 유지 | 종료를 12:00으로 늘림 → 50 유지(120으로 다시 계산하지 않음) | 통과 |
| ③ 새 상한을 넘으면 거부 | 시작을 10:30으로(상한 30) / 종료를 10:40으로(상한 40) → 각각 23514 거부, 값은 50 그대로 | 통과 |

| 명령 | 결과 |
|---|---|
| `pnpm run test:db` (pds-test) | **23/23 통과** (기존 19 + 추가 4) |
| `pnpm run typecheck` | 오류 0 |
| `pnpm test` (Vitest) | 4/4 통과 |
| pds-dev 조회(임시 스크립트, 카탈로그 SELECT만, 실행 후 삭제) | `execution_logs`의 CHECK 4개(`actual_minutes_check`, `blocker_reason_check`, `minutes_within_check`, `time_order_check`), 트리거 `execution_logs_fill_actual_minutes`, 함수 `pds_fill_actual_minutes` 존재, 적용된 마이그레이션 `1765152000000_initial-schema` 1개 → 현재 마이그레이션 파일과 같은 상태 |

### 사용자 결정 반영: 실제 소요 시간의 자동/직접 입력 구분
위 위험 항목에 대한 사용자 결정에 따라 아래를 바꿨다.
- 새 마이그레이션 `db/migrations/1765238400000_execution-logs-manual-flag.js`를 추가했다. 이미 적용된 초기 마이그레이션은 수정하지 않았다.
  - `execution_logs.actual_minutes_manual boolean NOT NULL DEFAULT false` 컬럼을 추가했다.
  - 기존 행은 저장된 값이 종료 − 시작과 다르면 `true`로 채운다. 적용 시점에 dev·test 모두 0행이라 실제로 바뀐 행은 없다.
  - 트리거 함수 `pds_fill_actual_minutes()`를 교체했다. down은 이전 함수로 되돌리고 컬럼을 삭제한다.
- **설계 선택(Claude 판단)**: 자동/직접 판정을 API에만 맡기지 않고, 이미 값을 계산하던 DB 트리거 한 곳에서 강제한다. API가 NULL을 보내지 않아도 자동 계산 기록은 다시 계산되고, 직접 입력값은 유지된다. API는 사용자 결정대로 NULL을 보내는 규칙을 그대로 따르며, 두 방식이 충돌하지 않는다.
  - INSERT: 값이 있으면 manual = true, 비우면 계산하고 manual = false
  - UPDATE: NULL이면 다시 계산하고 manual = false / 값을 바꾸면 manual = true / 값을 그대로 두면 manual = false인 기록만 다시 계산(시각 수정, 되돌리기)하고 manual = true인 기록은 유지한다. 유지한 값이 새 상한을 넘으면 CHECK 23514로 거부한다
- `contracts/pds-schema-v2.json`에 컬럼, 규칙, `migrations` 목록, STEP 02-2용 `apiRules`(생성·시각 수정·400 응답·되돌리기·응답 필드와 화면 표시)를 반영했다. `docs/ARCHITECTURE.md`의 데이터 모델 표에도 반영했다.

| 사용자가 지정한 테스트 경우 | DB 테스트(pds-test) | 결과 |
|---|---|---|
| (생성 규칙) 값을 보내면 직접 입력, 비우면 자동 | 50 → manual true / NULL → 60, manual false | 통과 |
| 자동값 기록의 시각 수정 → 다시 계산 | 종료 10:40 → 40, 12:30 → 150 | 통과 |
| 직접 입력 기록의 시각 수정 → 유지 | 종료 12:30 → 50 유지 | 통과 |
| 직접 입력값이 새 상한 초과 → 400 | DB는 23514로 거부, 값 50 유지. **400 응답 변환은 API가 없어 STEP 02-2에서 API 테스트로 검증** | DB 부분 통과 / API 부분 미구현 |
| 자동 계산으로 되돌리기 → 다시 계산 | `manual = false`만 보내도, `NULL`과 함께 보내도 60으로 다시 계산 | 통과 |
| (추가) 자동 기록에 값을 직접 넣음 | 45 → manual true | 통과 |

| 명령 | 결과 |
|---|---|
| `pnpm run typecheck` | 오류 0 |
| `pnpm run test:db` (pds-test) | **29/29 통과** (기존 23 + 추가 6. up→down→up에 새 마이그레이션 포함, 계약 비교에 새 컬럼 포함) |
| `pnpm run db:migrate:dev` | `1765238400000_execution-logs-manual-flag` 적용 완료. Git Bash에서 처음 실행했을 때는 pnpm 경로 오류(`Cannot find module ...pnpm.mjs`)로 실행되지 않았고, PowerShell에서 다시 실행해 성공 |
| pds-dev 조회(임시 스크립트, SELECT만, 실행 후 삭제) | 마이그레이션 2개 적용, `actual_minutes_manual` boolean / NOT NULL / 기본값 false, 새 트리거 함수 반영, plans·execution_logs 0행 |

### 실행 환경: Git Bash에서 pnpm을 찾지 못한 문제
- **증상**: `pnpm run db:migrate:dev`를 Git Bash에서 실행하자 `Error: Cannot find module 'C:\Program Files\Git\Users\kon19\AppData\Roaming\npm\node_modules\pnpm\bin\pnpm.mjs'`가 나왔다.
- **원인(재현 확인)**: 그 명령은 Claude가 PATH 앞에 `$APPDATA/npm`을 붙여 실행한 것이다. `$APPDATA`는 Windows 형식(`C:\Users\kon19\AppData\Roaming`)이다. npm이 만든 `pnpm` 셸 스크립트는 자기 위치(`$0`)로 설치 폴더를 계산하는데, 백슬래시와 `C:` 경로가 섞이자 Git 설치 폴더(`C:\Program Files\Git`)를 기준으로 경로를 잘못 이어 붙였다. 같은 방식으로 PATH를 붙이면 지금도 같은 오류가 재현된다. `cygpath -u`로 바꾼 경로(`/c/Users/kon19/AppData/Roaming/npm`)를 붙이면 정상이다.
- **현재 상태**: Windows 사용자 PATH에 `C:\Users\kon19\AppData\Roaming\npm`, 시스템 PATH에 `C:\Program Files\nodejs\`가 등록되어 있다. Git Bash의 PATH에는 이 두 경로가 `/c/...` 형식으로 들어 있어 `node -v`(v26.14.0)와 `pnpm -v`(11.25.0)가 그대로 실행된다. 이번 API 작업의 설치·타입 검사·DB·API 테스트도 Git Bash에서 실행했다.
- **해결 방법**: 따로 고칠 설정은 없다. Git Bash에서 PATH를 손으로 붙일 때는 Windows 형식 경로를 쓰지 말고 `cygpath -u "$APPDATA"`처럼 바꾼 경로를 쓴다. Node를 설치하기 전에 연 터미널(또는 앱)은 새 PATH를 모르므로, 설치 후에는 터미널을 새로 연다. 고칠 수 있는 문제였으므로 CLAUDE.md는 바꾸지 않았다.

## 4) 평가 기준별 판정 변화
| 기준 | 이전 | 이후 | 이유 |
|---|---|---|---|
| 44개 전체 | 변화 없음 | 변화 없음 | DB 규칙만 확인했고 API·화면 연결(STEP 02-2) 전이라 판정을 바꾸지 않음. C25는 검증 방법 문구만 새 규칙에 맞게 고침 |

## 5) 사용자가 직접 해야 할 일
- `.env`를 메모장으로 열어 둔 상태라면 저장하지 말고 닫는다(저장하면 넣은 값이 빈 값으로 덮어써진다).
- 이번 변경은 사용자 지시에 따라 로컬에 커밋했다. 원격 푸시는 STEP 02-B에서 GitHub 연결 후 진행한다.

## 6) 남은 문제와 위험
- **C25 해석 변화**: "미입력"은 이제 별도 상태로 저장되지 않고 종료 − 시작으로 채워진다. 그래서 "미입력과 0분 구별"은 "빈 값 → 자동 계산, 0 → 0분으로 저장"으로 바뀐다. 검토자가 C25를 "미입력 상태 보존"으로 해석하면 충돌할 수 있다.
- **집계 영향(C32)**: 실제 시간 합계는 저장된 actual_minutes를 그대로 더한다. 쉬는 시간을 뺀 값이 들어가면 시각 차이 합계와 다를 수 있으며, 이는 의도된 동작이다.
- **pg SSL 경고**: 연결할 때마다 pg가 "sslmode 'require' 등은 'verify-full'의 별칭으로 처리되며, pg v9부터 libpq 방식으로 바뀐다"는 경고를 낸다. 지금은 동작에 문제가 없다. pg 9로 올릴 때 연결 문자열의 sslmode를 `verify-full`로 명시할지 결정해야 한다(값 변경은 사용자가 직접).
- STEP 01.5에서 지적한 미리보기 데이터의 프로덕션 번들 포함, 화면 쪽 집계 코드(`apps/web/src/model.ts`)는 STEP 02-2 범위로 남아 있다.
- ~~UPDATE 시 자동 계산 값의 고정~~ → **해결**: 사용자 결정에 따라 `actual_minutes_manual`을 추가했고, 자동 계산 기록은 시각을 고치면 다시 계산된다(위 3번 참조).
- **STEP 02-2에 남은 일**: API의 23514 → 400 변환과 이유 메시지, "자동 계산으로 되돌리기" 엔드포인트, 실행 기록마다 "자동 계산"/"직접 입력" 표시. 계약의 `execution_logs.apiRules`에 요구사항으로 적어 두었다.
- **트리거의 판정 규칙**: UPDATE에서 actual_minutes를 이전과 같은 값으로 보내면 "값을 바꾸지 않음"으로 본다. 그래서 자동 계산 기록에 우연히 같은 숫자를 직접 입력하면 직접 입력으로 바뀌지 않는다. 직접 입력으로 고정하려면 API가 `actual_minutes_manual = true`를 함께 보내야 한다. 이 경우 트리거는 manual = true와 값을 그대로 유지한다.
- pds-test 스키마 테스트는 마이그레이션 down을 실행하므로, pds-test에 남겨 둘 데이터가 생기면 함께 지워진다(pds-test 전용 규칙으로 허용).

## 7) 확인하지 못한 것
- pds-dev 스키마를 계약과 자동 비교하지는 않았다. 같은 마이그레이션 파일을 적용했고 테이블 수가 같다는 것까지만 확인했다(계약 비교 테스트는 pds-test에서만 실행).
- pooled 연결로 마이그레이션·트랜잭션 테스트가 되는지는 확인하지 않았다(설계상 direct만 사용).
- pds-prod: 이번 단계 범위 밖이라 접속하지 않았다. 배포 시 마이그레이션 2개를 순서대로 적용해야 한다.
- 직접 입력값이 새 상한을 넘을 때의 400 응답과 화면의 "자동 계산"/"직접 입력" 표시: API와 화면 연결이 STEP 02-2 범위라 구현하지도 검증하지도 않았다.
