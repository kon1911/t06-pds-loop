# PDS LOOP
**Plan. Do. See. Improve.**

T06 Plan-Do-See 다이어리 1은 같은 날짜의 계획과 실제 행동을 비교하고, 회고에서 정한 개선점을 다음 계획에 반영하는 서비스다.

## 현재 단계
STEP 01에서 Overview, Plan, Do, See, Export 화면을 구현했다. 미리보기의 추가·수정·삭제는 메모리에서만 동작하며 새로고침 또는 미리보기 상태 변경 시 초기화된다. 현재 실제 사용자 데이터는 수집하지 않는다.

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

이 작업 공간의 설치된 Chromium을 재사용하려면 프로젝트 루트에서 먼저 아래 환경변수를 설정한다.

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH=(Resolve-Path ../../work/chromium).Path
```

[STEP 01 검증 보고서](docs/STEP01_QA.md)와 [화면 캡처](docs/screenshots/)에서 결과를 확인할 수 있다.

- [프로젝트 계획](docs/PROJECT_PLAN.md)에서 설치 검증 결과, 폴더 구조, 배포 후보와 비용을 확인한다.
- [아키텍처](docs/ARCHITECTURE.md)에서 데이터 모델, 입력 검증, 환경 분리와 T07 확장 지점을 확인한다.
- [평가 기준 추적표](docs/ACCEPTANCE_MATRIX.md)에서 기준별 증거와 남은 검증을 확인한다.

## 환경 설정 원칙
서버 설정 키는 [.env.example](.env.example)에 있다. 개발 DB와 테스트 DB를 각각 준비한 뒤 접속값을 로컬 환경 또는 배포 플랫폼의 비밀 설정에 주입한다. 운영 DB 접속값은 프런트엔드 빌드에 전달하지 않는다. 제출용 DB는 빈 상태로 시작하고 실제 기록은 사용자가 직접 입력한다.

