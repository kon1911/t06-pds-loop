# PDS LOOP
**Plan. Do. See. Improve.**

T06 Plan-Do-See 다이어리 1은 같은 날짜의 계획과 실제 행동을 비교하고, 회고에서 정한 개선점을 다음 계획에 반영하는 서비스다.

## 현재 단계
- STEP 01: Overview, Plan, Do, See, Export 화면 골격(미리보기 데이터)을 만들었다.
- STEP 02-1: DB 계약을 확정하고 pds-dev·pds-test에 마이그레이션을 적용했다.
- STEP 02-2: Express API(계획·할 일·완료 멱등·실행 기록·회고·회고 집계)를 만들고, 모든 화면을 실제 API로 전환했다. 미리보기 데이터와 화면 집계는 삭제했다. 내보내기는 STEP 08이다.
- STEP 02-B: Vercel(Hobby) + Neon pds-prod로 배포했다. 운영 주소: https://t06-pds-loop.vercel.app (함수 지역 싱가포르 sin1).
- 로그인이 없어 링크를 아는 사람은 누구나 볼 수 있다. 남이 봐도 괜찮은 내용만 넣는다.

## 배포 후 점검(공개 URL, 조회만)

```powershell
$env:PROD_URL = "https://t06-pds-loop.vercel.app"; $env:EXPECTED_SHA = git rev-parse HEAD
pnpm exec playwright test -c playwright.prod.config.ts   # GET 외 요청은 모두 차단한다
```

운영 DB 마이그레이션은 사용자가 본인 PowerShell 창에서 `PROD_DATABASE_URL`을 임시로 넣고 `node scripts/migrate.ts prod up`, `node scripts/prod-check.ts`(읽기 전용, 개수만 출력)로 실행한다(docs/reports/STEP02_B_DEPLOY.md).

## 로컬 실행 및 검증

```powershell
pnpm install --frozen-lockfile
pnpm run dev:api           # API 서버(pds-dev, 127.0.0.1:3000)
pnpm run dev               # 화면(Vite). /api는 위 API 서버로 프록시
pnpm run typecheck
pnpm run build             # vite build + 번들 검사(미리보기·개발 빌드·비밀값 문자열 없음)
pnpm test
pnpm exec playwright install chromium
pnpm run test:e2e          # API 서버(pds-test) + Vite를 띄워 실제 API로 E2E. 데이터는 테스트가 만들고 지운다
```

DB 관련 명령(`.env` 필요):

```powershell
pnpm run db:check          # 4개 연결에 SELECT 1 (값은 출력하지 않음)
pnpm run db:migrate:dev    # pds-dev에 마이그레이션 적용 (DATABASE_URL = direct)
pnpm run db:migrate:test   # pds-test에 마이그레이션 적용 (TEST_DATABASE_URL = direct)
pnpm run test:db           # pds-test: 마이그레이션·계약·제약 + API 통합 테스트(파일 순차). 출력은 test-logs/db/*.log에 저장
```

E2E 스크린샷은 `e2e-artifacts/screenshots/`에 저장되며 Git에 올리지 않는다.

- [프로젝트 계획](docs/PROJECT_PLAN.md)에서 설치 검증 결과, 폴더 구조, 배포 구성과 비용을 확인한다.
- [아키텍처](docs/ARCHITECTURE.md)에서 데이터 모델, 환경 분리와 T07 확장 지점을 확인한다.
- [DB 계약](contracts/pds-schema-v2.json)이 실제 스키마의 기준이다.
- [평가 기준 추적표](docs/ACCEPTANCE_MATRIX.md)에서 기준별 증거와 남은 검증을 확인한다.

## 환경 설정 원칙
서버 설정 키는 [.env.example](.env.example)에 있다. 이름 규칙은 접미사가 없으면 direct(마이그레이션·스키마 테스트), `_POOLED`가 붙으면 pooled(앱)다.

| 키 | 용도 |
|---|---|
| `DATABASE_URL` | pds-dev direct |
| `DATABASE_URL_POOLED` | pds-dev pooled |
| `TEST_DATABASE_URL` | pds-test direct |
| `TEST_DATABASE_URL_POOLED` | pds-test pooled |

운영(pds-prod) 접속값은 Vercel 환경변수에만 넣고 프런트엔드 빌드에 전달하지 않는다. 제출용 DB는 빈 상태로 시작하고 실제 기록은 사용자가 직접 입력한다.
