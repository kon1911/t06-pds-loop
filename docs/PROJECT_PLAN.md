# STEP 00 프로젝트 계획
환경 확인일은 2026-12-07이며, 대상은 이 작업 공간의 Windows PowerShell 세션이다.

## 개발 및 테스트 환경
|항목|직접 확인한 결과|설계 결정|
|---|---|---|
|Node.js / 패키지 관리자|Node v24.22.3, npm·npx 명령 미발견, pnpm 11.25.0 실행. npm 레지스트리 HTTP 200|Node 24와 pnpm 사용. 구현 시 버전과 lockfile을 저장소에 고정|
|패키지 설치|저장소 밖 임시 폴더에서 pnpm add --ignore-scripts 성공. 샌드박스의 링크 생성 제한으로 승인된 실행 환경 사용|React 19.3.1, TypeScript 7.0.2, Vite 8.4.1, Express 5.3.0 채택|
|DB와 검증|pg 8.23.1, node-pg-migrate 9.0.1, Zod 4.6.7 설치. psql, pg_ctl, Docker 명령 미발견. DATABASE_URL 미설정. 127.0.0.1:5432 연결 거부|PostgreSQL 유지. 실제 연동에는 개발·테스트용 DB 준비 필요|
|테스트|Vitest 5.1.2와 Playwright 1.65.2 CLI 버전 출력 확인, Supertest 7.3.2 설치. Playwright 기본 Chromium 실행 파일 없음|단위 테스트, 실제 DB API 통합 테스트, 브라우저 E2E를 별도 실행|
|소스 관리|Git 2.56.0.windows.4 실행, T06 독립 저장소 초기화. gh 명령 미발견|향후 GitHub 저장소 연결 및 push. Git 자체로도 연결 가능|

위 버전은 임시 설치에서 관찰한 값이다. 앱 빌드, DB 마이그레이션, 브라우저 기동과 테스트 스위트 실행은 후속 검증 대상이다. Windows 서비스 관리자 조회는 권한 제한으로 완료하지 못했다.

## 폴더 구조
STEP 00의 실제 파일은 README, docs의 문서 3개, .env.example, .gitignore다. 나머지는 구현 단계의 예정 경로다.

```text
t06-pds-loop/
  README.md
  .env.example
  .gitignore
  docs/{PROJECT_PLAN,ACCEPTANCE_MATRIX,ARCHITECTURE}.md
  package.json
  pnpm-workspace.yaml
  pnpm-lock.yaml
  apps/
    web/                  # React·Vite, 날짜별 다이어리 화면
      src/{features,api}/
    api/                  # Express, 앱 생성과 서버 시작 분리
      src/{routes,services,repositories,config}/
  packages/contracts/     # 요청·응답 타입과 Zod 스키마
  db/migrations/          # 순서가 있는 스키마 변경 이력
  tests/
    unit/                 # 차이 계산과 입력 경계값
    integration/          # Supertest + 독립 PostgreSQL
    e2e/                  # Playwright 사용자 흐름
    fixtures/             # 테스트 전용 합성 데이터
  .github/workflows/      # 테스트 DB를 사용하는 CI
```

## 공개 HTTPS 배포 후보
2026-12-07 조회 기준, USD 월 요금이다. 세금과 초과 사용료는 별도다.

|후보|앱과 영속 DB 구성|비용 및 보존 조건|
|---|---|---|
|Render|공개 TLS 웹 서비스 1개 + 관리형 PostgreSQL|소형 유료 앱 $7 + DB 컴퓨트 $6로 월 약 $13부터. 스토리지·전송량에 따라 증가. 무료 PostgreSQL은 생성 30일 뒤 만료되어 장기 제출에는 유료 DB 필요|
|Railway|HTTPS 도메인을 붙인 앱 + 별도 PostgreSQL 서비스의 데이터 볼륨|Hobby 월 최소 $5에 $5 사용량 포함. 앱·DB 자원 및 볼륨 합계가 이를 넘으면 초과분 청구. 앱 재배포 시 같은 DB 볼륨 유지 필요|

관리형 DB와 비용 예측을 우선하면 Render가 적합하다. 실제 선택 시 예상 유지 기간, 예산과 계정 상태를 확인한다. [Render 요금](https://render.com/pricing) · [무료 DB 만료](https://render.com/docs/free) · [Render 웹 서비스](https://render.com/docs/web-services) · [Railway 요금](https://railway.com/pricing) · [Railway PostgreSQL](https://docs.railway.com/databases/postgresql) · [Railway 공개 네트워크](https://docs.railway.com/networking/public-networking)

## 후속 검증 순서
1. STEP 01 지시 범위에 맞춰 구현을 시작한다. 구체적 단계 번호와 구현 범위는 해당 지시를 따른다.
2. DB 연동 전 개발·테스트 DB와 분리된 역할을 준비한다. 빈 테스트 DB에서 마이그레이션을 적용하고 재실행 시 중복 적용 여부를 확인한다.
3. 앱 구현 후 단위 → API 통합 → Chromium E2E 순서로 실행 결과와 실패 원인을 추적표에 남긴다.
4. 배포 단계에서 GitHub 연결, 호스팅 계정·예산 확인, 서버 비밀 설정, 릴리스 마이그레이션을 진행한다. 별도 검증 환경에서 재배포 전후 동일 기록을 조회하고 제출 환경에서는 HTTPS와 DB 연결 상태를 확인한다.

## STEP 01 반영
프런트엔드 진입점은 index.html 및 apps/web/src/main.tsx다. 테스트는 tests/unit과 tests/e2e에 두었다. Chromium 설치와 테스트 결과는 [STEP 01 보고서](STEP01_QA.md)에서 확인한다. PostgreSQL과 API 환경 검증은 STEP 02 범위다.
