# PDS LOOP
**Plan. Do. See. Improve.**

T06 Plan-Do-See 다이어리 1은 같은 날짜의 계획과 실제 행동을 비교하고, 회고에서 정한 개선점을 다음 계획에 반영하는 서비스다.

## 현재 단계
- STEP 01: Overview, Plan, Do, See, Export 화면을 구현했다. 화면은 아직 메모리 미리보기 데이터로만 동작하며 새로고침하면 초기화된다.
- STEP 02-1: DB 계약을 확정하고 pds-dev·pds-test에 초기 마이그레이션을 적용했다. API와 화면 연결은 STEP 02-2에서 한다.
- 현재 실제 사용자 데이터는 수집하지 않는다.

## 로컬 실행 및 검증

```powershell
pnpm install --frozen-lockfile
pnpm run dev
pnpm run typecheck
pnpm run build
pnpm test
pnpm exec playwright install chromium
pnpm run test:e2e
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
