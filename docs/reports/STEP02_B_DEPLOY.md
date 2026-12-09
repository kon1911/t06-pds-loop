# STEP 02-B 배포 리허설 보고서

작성: 2026-12-09 · 운영 주소: https://t06-pds-loop.vercel.app · 소스: https://github.com/kon1911/t06-pds-loop
배포 검증 대상 커밋: `8452fe2d25b2fae1e489324bec7a8d765aadbf98`

## 1) 요약
- Vercel Hobby(함수 지역 싱가포르 sin1) + Neon pds-prod로 배포했고, 공개 URL에서 조회만으로 점검한 9개 항목이 모두 통과했다(안내 문구 글자 단위 일치, `/api/health` DB 정상, 다른 경로 새로고침 200, 비밀값 0건, 커밋 SHA 일치).
- 운영 DB는 사용자가 직접 마이그레이션 3개를 적용했고(테이블 8개, 데이터 0행), Claude Code는 pds-prod에 접속하지 않았으며 운영에 쓰기 요청을 보내지 않았다.
- 평가표: C01·C58·C82를 배포 PASS로 바꿨다(로컬 PASS 32 / 배포 PASS 3 / PENDING 9). 저장 기능은 운영에서 시험하지 않았으므로 로컬 PASS 그대로다.

## 2) 변경 파일 목록
커밋 `8452fe2`(배포 코드)
- `api/index.js` — Vercel 함수 진입점(JS). TS 앱을 불러오고, 시작 실패 시 내부 정보 없는 503
- `apps/api/src/vercel.ts` — Pool 생성 + `attachDatabasePool`, 같은 `createApp`을 감싸는 요청 처리기
- `apps/api/src/vercelUrl.ts` — rewrite된 `/api?__path=…`를 원래 경로로 복원(`__path` 제거)
- `vercel.json` — `regions: ["sin1"]`, `/api/(.*)` rewrite, SPA 대체 rewrite, 설치·빌드 명령, 출력 폴더 `dist`, `includeFiles`
- `package.json`, `pnpm-lock.yaml` — `engines.node` `>=24` → `24.x`, `@vercel/functions` 3.12.1 추가
- `vite.config.ts` — `index.html`에 `<meta name="pds-commit">`(Vercel 빌드의 커밋 SHA, 로컬은 `local`)
- `scripts/migrate.ts` — `prod up` 대상 추가(운영은 down 금지)
- `scripts/prod-url.ts` — `PROD_DATABASE_URL`(셸 임시 변수)만 읽음. 비었거나 pooled이거나 개발·테스트 DB와 같으면 거부
- `scripts/prod-check.ts` — 읽기 전용 트랜잭션에서 테이블 목록·마이그레이션 수·테이블별 행 수만 출력
- `playwright.prod.config.ts`, `tests/prod/smoke.spec.ts` — 공개 URL 점검(GET/HEAD 외 요청 차단, 빈 브라우저 컨텍스트)
- `tests/unit/vercelUrl.test.ts` — 경로 복원 단위 테스트

이번 보고 커밋
- `docs/reports/STEP02_B_DEPLOY.md`(이 파일), `docs/ACCEPTANCE_MATRIX.md`, `docs/ARCHITECTURE.md`, `README.md`

## 3) 실행한 명령과 테스트 결과

### 푸시 전(로컬)
| 명령 | 결과 |
|---|---|
| `pnpm run typecheck` | 통과 |
| `pnpm test` | 7/7 통과(단위, `vercelUrl` 2건 추가) |
| `pnpm run build` | 통과. 번들 검사 금지 문자열 17종 0건, 안내 문구 포함 |
| `pnpm run test:db` | 76/76 통과(pds-test) |
| `pnpm run test:e2e` | 15/15 통과(pds-test). 끝난 뒤 pds-test 데이터 0행 |
| `api/index.js`를 로컬 http 서버로 실행(pds-test pooled, GET만) | `/api/health` 200, `/api?__path=health` 200, 기간 매개변수 400 `period_not_supported`, 원래 경로에 `__path`를 붙이면 400(경로 바꾸기 불가), 없는 경로 404. 환경변수 없을 때 503 + 이름만 담긴 로그 |
| `scripts/prod-check.ts`, `migrate.ts prod`를 pds-test로 대신 실행 | 테이블 8개·마이그레이션 3개·0행 출력, pooled 주소·변수 없음·`prod down` 모두 거부(종료 코드 2) |
| `tests/prod/smoke.spec.ts`를 로컬(Vite+API, pds-test)로 사전 실행 | 9/9 통과. 처음 실행 때 비밀값 패턴 하나(`[a-z0-9-]+\.[a-z0-9-]+\.aws\.neon\.tech`)가 개발 서버의 긴 base64 소스맵에서 역추적으로 멈춰, 반복 없는 패턴(`\.neon\.tech`)으로 바꿨다 |

### [0] Git 전체 이력 비밀값 검사
- gitleaks는 설치돼 있지 않아(다운로드는 별도 허락 필요) 같은 수준의 패턴 검사 스크립트로 대신했다. 값은 출력하지 않았다.
- 범위: `git rev-list --all --objects`의 모든 blob 130개(경로 79개), 모든 커밋 메시지, 공개될 작업 트리 파일 83개.
- 패턴 10종: 자격 증명이 든 postgres 연결 문자열, Neon 비밀번호(`npg_`), Neon 호스트(`ep-…neon.tech`), AWS 키, GitHub 토큰, Vercel 토큰, 개인 키, Slack 토큰, JWT, `sk-` 형식 키. 추가로 `.env`의 실제 비밀번호·호스트 8개가 그대로 들어 있는지 문자열 비교.
- 결과: **0건**, 이력 안 `.env` 계열 파일 경로 0개. 검사기가 동작하는지 `.env` 자체에 돌려 양성(검출)을 확인했다.
- 공개 파일: 83개, 약 1.48MB(루트 12, apps 31, tests 16, docs 13, scripts 6, db 3, contracts 1, api 1). 가장 큰 파일은 `docs/screenshots/*.png`(최대 약 246KB, 테스트 데이터 화면).

### [1] GitHub
- `git remote add origin https://github.com/kon1911/t06-pds-loop.git` → `git ls-remote`로 비어 있음 확인 → `git push -u origin main`.
- push 후 `git ls-remote origin` = 로컬 HEAD = `8452fe2d…`. 원격 트리의 env 관련 경로는 `.env.example`, `apps/web/src/vite-env.d.ts`뿐(`.env` 없음).

### [2] 운영 DB 마이그레이션(사용자 실행, 결과는 사용자 보고)
- `node scripts/migrate.ts prod up` → `prod: up 3개 적용 — 1765152000000_initial-schema, 1765238400000_execution-logs-manual-flag, 1765324800000_idempotency-keys`
- 다시 실행 → `prod: 적용할 마이그레이션 없음`
- `node scripts/prod-check.ts` → `결과: 정상(테이블 8개, 마이그레이션 3개, 데이터 0행)`
- 임시 환경변수 삭제 완료.

### [3] Vercel(사용자 설정, 결과는 사용자 보고)
- Hobby 가입·Import 후 배포 성공(28초). `DATABASE_URL_POOLED`는 Production에만. Vercel Authentication = Standard Protection(운영 주소 공개). 대시보드에 "Node.js Version Override" 경고(`package.json`의 24.x 적용).
- 함수 지역(Vercel 문서 확인): Hobby는 지역 1개를 지정할 수 있고 `vercel.json`의 `regions`로 코드에서 지정할 수 있다. 싱가포르 = `sin1`. 그래서 코드로 지정했다.

### [4] 공개 URL 점검(조회만)
`PROD_URL=https://t06-pds-loop.vercel.app EXPECTED_SHA=<HEAD> pnpm exec playwright test -c playwright.prod.config.ts` → **9/9 통과**(14.0초). 모든 테스트에서 GET/HEAD 외 요청은 차단하도록 했고 차단된 요청은 0건이었다.

| 확인 항목 | 결과 |
|---|---|
| 로그인 상태 없는 새 브라우저 컨텍스트(쿠키·저장소 비움)에서 운영 URL | 200, 다른 호스트(Vercel 로그인)로 이동 없음 |
| 첫 화면 안내 문구 = CLAUDE.md 원문(코드 포인트 배열 비교) | 일치 |
| `/api/health` | 200 `{"status":"ok","db":"ok"}` |
| 첫 화면이 아닌 경로 `/plan`, `/see`, `/some/deep/path`, `/index.html` 직접 열기 + 새로고침 | 모두 200, 안내 문구 표시(404 없음 → rewrite 수정 불필요) |
| 없는 API 경로 `/api/does-not-exist` | 404 JSON(화면 HTML 아님) |
| 번들(HTML·JS·CSS 직접 받기)·네트워크 응답(헤더 포함)·콘솔 — 화면 5개 순회 | 연결 문자열·`DATABASE_URL`·`npg_`·`neon.tech`·`sslmode=`·`VITE_`·개인 키 0건, 콘솔 오류 0건 |
| 커밋 SHA | 배포 `<meta name="pds-commit">` = GitHub `origin/main` = 로컬 HEAD = `8452fe2d25b2fae1e489324bec7a8d765aadbf98` |

추가 curl 확인(GET만): `/api/plans` → 200 `{"items":[]}`(운영 계획 0개), `/api/plans/<없는 id>/review-summary?from=…` → 400 `period_not_supported`, `/api` → 404 JSON. 응답 헤더에 `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff` 있음.

소스 URL(C01): 로그인 없는 요청으로 `https://github.com/kon1911/t06-pds-loop`, 고정 SHA 트리 `…/tree/8452fe2…`, 파일 `…/blob/8452fe2…/CLAUDE.md` 모두 200(로그인 페이지로 이동 없음). GitHub API `visibility: public`.

**함수 실제 지역**: `/api/health` 응답 헤더 `X-Vercel-Id: icn1::sin1::…` → 서울(icn1) 엣지가 받아 싱가포르(sin1) 함수가 실행했다. 정적 파일 응답은 `icn1::…`(함수 없음).

**응답 시간**(curl `time_total`, 2026-12-09 07:45:59Z부터 연속 측정, 측정 PC → 공개 URL)
| 요청 | 1회째 | 2회째 | 3회째 |
|---|---|---|---|
| `GET /api/health`(함수 + DB) | **2.76초**(첫 바이트 2.71초) | 0.43초 | 0.49초 |
| `GET /`(정적 HTML) | 0.53초 | 0.13초 | — |

- 배포 직후 Vercel이 미리보기 화면을 만들며 CDN 요청 15회가 있었다(사용자 보고). 이 요청이 `/api`를 불렀는지는 확인하지 못했다. 다만 `/api/health` 1회째가 2.76초로 이후보다 2.3초 길어, 함수 첫 실행(콜드 스타트) 또는 Neon compute 재시작이 포함된 것으로 보인다. 둘 중 어느 쪽이 얼마인지는 나누어 측정하지 않았다.

## 4) 평가 기준별 판정 변화
| 번호 | 이전 | 이후 | 근거 |
|---|---|---|---|
| T06-C01 | PENDING | **배포 PASS** | 빈 브라우저 컨텍스트에서 운영 URL 열림, 소스 URL(저장소·고정 SHA) 로그인 없이 200. 최종 제출 URL이 바뀌면 다시 확인 |
| T06-C58 | PENDING | **배포 PASS** | 브라우저 코드·배포 파일·네트워크 응답·콘솔(공개 URL) + Git 전체 이력 모두 0건 |
| T06-C82 | 로컬 PASS | **배포 PASS** | 공개 URL 첫 화면·다른 경로에서 CLAUDE.md 원문과 글자 단위 일치 |
| 그 밖 | 변화 없음 | — | 저장·집계 기능(C04~C35, C57)은 운영 DB 쓰기 금지로 배포 환경에서 시험하지 않음 → 로컬 PASS 유지 |

합계: 로컬 PASS 32 / 배포 PASS 3 / FAIL 0 / PENDING 9(C33, C36, C59, C60, C78~C81, C83).

## 5) 사용자가 직접 해야 할 일
- 지금 꼭 해야 할 일은 없다.
- (선택) Vercel 대시보드 → 프로젝트 → **Settings** → **Functions** → **Function Region**이 Singapore로 보이는지 확인. 응답 헤더로는 sin1 실행을 확인했다.
- 실제 계획 입력(C78~C81)은 사용자가 직접 한다. 아래 「실사용 시작 안내」를 본다.

## 6) 남은 문제와 위험
- **공개 범위**: 로그인이 없어 운영 주소를 아는 사람은 누구나 모든 계획·할 일·실행 기록·회고를 보고 바꿀 수 있다(T07 전까지). 개인정보·민감 정보를 넣으면 안 된다.
- **첫 요청 지연**: 한동안 요청이 없으면 첫 API 응답이 약 2.8초 걸렸다. Neon Free는 유휴 시 compute를 멈추므로 비슷한 지연이 반복될 수 있다(비용 0원 조건에서는 유지 비용을 들이는 대안을 쓰지 않는다).
- **TS를 런타임에 바로 실행**: 함수는 Node 24의 타입 제거 기능으로 `.ts`를 실행한다. Vercel이 Node 버전 기본값을 바꿔도 `engines.node` `24.x`로 고정했지만, 24.x 지원이 끝나면 다시 정해야 한다. 로컬은 Node 26이라 `pnpm`이 엔진 경고(`Unsupported engine`)를 낸다(동작에는 영향 없음).
- **pnpm 버전**: Vercel은 lockfile 9.0을 보고 pnpm 9 또는 10을 고른다고 문서에 적혀 있고, 저장소는 `packageManager: pnpm@11.25.0`이다. 이번 빌드는 성공했지만 실제로 어느 pnpm이 쓰였는지는 빌드 로그로 확인하지 않았다.
- **Preview 배포**: `DATABASE_URL_POOLED`가 Production에만 있으므로 다른 브랜치·PR의 미리보기 배포에서는 `/api`가 503을 돌려준다(의도된 동작, 운영 DB 보호).
- **노출됐던 운영 비밀번호**: 마이그레이션 때 사용자 화면에 pds-prod 문자열이 한 번 표시됐고 사용자가 Neon에서 비밀번호를 Reset했다. 배포 후 `/api/health`가 DB 정상을 돌려주므로 Vercel에는 Reset 이후의 유효한 문자열이 들어 있다.
- **비밀값 검사 도구**: gitleaks 대신 자체 패턴 검사를 썼다. 패턴에 없는 형식의 비밀값은 잡지 못할 수 있다(프로젝트 비밀값은 Neon 연결 문자열뿐이며, 실제 값 비교도 함께 했다).

## 7) 확인하지 못한 것
- Vercel 빌드 로그(실제 pnpm·Node 버전, 경고 내용)는 보지 않았다. Node 24.x는 사용자가 본 대시보드 경고로만 간접 확인했다.
- 함수 지역을 대시보드 화면에서는 확인하지 않았다(응답 헤더로만 확인).
- Import 화면에서 넣은 환경변수가 처음부터 Production에만 들어가는지는 문서로 확인하지 못했다. 현재 Production에만 있다는 것은 사용자 보고다.
- Vercel 함수 로그(런타임 로그)에 비밀값이 없는지는 보지 않았다. 코드상 연결 문자열을 로그에 쓰지 않는다.
- 운영 DB에서의 저장·수정·완료·회고 동작은 시험하지 않았다(규칙 2). 운영 데이터가 0행인지는 사용자의 `prod-check` 결과와 `GET /api/plans`의 빈 목록으로만 확인했다.
- 첫 요청 2.76초 가운데 함수 콜드 스타트와 Neon 재시작이 각각 얼마인지 나누지 않았다. Vercel 미리보기 생성 요청이 함수를 미리 깨웠는지도 확인하지 못했다.
- 이 보고서 커밋을 push한 뒤의 자동 재배포 결과는 이 파일 작성 이후에 확인한다(대화 보고에 기록).

## 실사용 시작 안내

### 처음 입력하기 전에
- 운영 주소 https://t06-pds-loop.vercel.app 는 **링크를 아는 누구나 보고 수정할 수 있다.** 첫 화면 안내 문구 그대로, 남이 봐도 괜찮은 내용만 넣는다.
- 이름·전화번호·주소·회사 내부 정보·건강 정보·계정 정보 같은 개인정보와 민감 정보는 넣지 않는다.
- 운영에서는 테스트용 문자열(스크립트 형태 문자열, "E2E" 같은 제목)을 넣지 않는다. 시험은 로컬·pds-test에서만 한다.

### 첫 계획을 입력할 때 볼 것
1. **계획 관리** → **새 계획 등록**(또는 상단 **빠른 계획 등록**)에서 제목·시작일·종료일·우선순위·성공 기준·예상 시간(분)을 넣고 **계획 저장**.
2. "계획을 저장했습니다." 안내가 나오고 계획 목록에 바로 보이는지 확인한다.
3. 브라우저 **새로고침** 후에도 같은 날짜(입력한 그대로)·우선순위·예상 시간(분)이 보이면 서버 DB에 저장된 것이다.
4. 저장이 거부되면 대화상자 안에 이유(예: "종료일은 시작일과 같거나 늦어야 합니다.")가 보이고 입력값은 그대로 남는다. 고쳐서 다시 저장한다.
5. 계획을 고칠 때는 변경 사유가 필요하며, 수정 전 값은 **계획 버전 이력**에 남는다.
6. 화면에 "불러오지 못했습니다 / 서버에 연결할 수 없습니다"가 보이면 잠시 뒤 **다시 시도**를 누른다. 한동안 쓰지 않다가 처음 열면 몇 초 걸릴 수 있다.

### 할 일과 실행 기록 남기기
1. **실행 기록** 화면에서 **대상 계획**을 고르고 **할 일 추가**로 할 일(마감일·우선순위·태그·예상 시간)을 만든다. C79 기준은 할 일 5개 이상이다.
2. 할 일을 열어 **실행 기록 추가**: 시작·종료 시각은 **서울 시각**으로 날짜와 시간까지 입력한다.
3. 실제 시간(분)을 **비우면 자동 계산**(종료 − 시작)되어 "자동 계산"으로 표시된다. 쉬는 시간을 빼야 하면 직접 입력하고, 이때는 "직접 입력"으로 표시된다. 직접 입력을 없애려면 **자동 계산으로 되돌리기**를 누른다.
4. 막혔던 일이 있으면 막힘 사유를 적는다(회고의 막힘 수에 반영). C80 기준은 실행 기록 3개 이상이다.
5. 끝낸 할 일은 **완료**를 누른다. 잘못 눌렀으면 **완료 취소**로 진행 중으로 되돌린다(두 번 눌러도 완료 기록은 1건만 남는다).

### 회고 숫자 확인하기
1. **회고 분석** → **대상 계획**을 고르면 **회고 집계**에 계획 수·완료·지연·막힘·예상 시간·실제 시간·차이(실제 − 예상, 분)가 보인다. 모든 숫자는 서버가 계산한 값이다.
2. 손으로 맞춰 보는 방법:
   - 계획 수 = 그 계획의 삭제하지 않은 할 일 수
   - 완료 = 지금 완료 상태인 할 일 수
   - 지연 = 완료하지 않았고 마감일이 서울 기준 오늘보다 앞선 할 일 수(오늘 마감은 아직 지연 아님)
   - 막힘 = 막힘 사유가 하나 이상 있는 할 일 수
   - 예상 시간 = 할 일 예상 시간 합계, 실제 시간 = 실행 기록 합계(없으면 0), 차이 = 실제 − 예상(음수 가능)
3. **회고 작성**으로 잘된 점·개선할 점·다음 계획 개선점을 적는다. C81 기준은 집계 값이 모두 0은 아닌 상태다.
