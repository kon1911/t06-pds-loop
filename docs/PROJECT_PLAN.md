# PDS LOOP 프로젝트 계획

STEP 00(2026-12-07, Codex)에서 처음 썼고, STEP 02-1(2026-12-08, Claude Code)에서 비용 0원 원칙에 맞춰 고쳤다.

## 개발 및 테스트 환경 (2026-12-08 이 PC에서 직접 확인)
| 항목 | 확인 결과 | 결정 |
|---|---|---|
| Node.js | v26.14.0 | `package.json`의 `engines.node`를 `>=24`로 둔다 |
| pnpm | 11.25.0 (`npm install -g pnpm@11.25.0`) | `packageManager: pnpm@11.25.0`으로 고정 |
| Git | 2.56.1 (Git Bash) | 로컬 커밋만. 원격 연결은 STEP 02-B |
| 주요 라이브러리 | React 19.3.1, TypeScript 7.0.2, Vite 8.4.1, Vitest 5.1.2, Playwright 1.65.2, pg 8.23.1, node-pg-migrate 9.0.1 | lockfile 고정. Express·Zod는 STEP 02-2에서 추가 |
| 브라우저 | Playwright Chromium 1255 (기본 위치에 설치) | `pnpm exec playwright install chromium` |
| DB | Neon PostgreSQL (pds-dev / pds-test / pds-prod) | 아래 배포 구성 참조 |

## 폴더 구조
```text
t06-pds-loop/
  CLAUDE.md, README.md, .env.example, .gitignore
  package.json, pnpm-lock.yaml, tsconfig.json, playwright.config.ts, index.html
  apps/
    web/src/              # React·Vite 화면 (STEP 01)
    api/src/
      db.ts               # pg 풀, DATE 문자열 파서 (STEP 02-1)
      repositories/       # 모든 SQL이 모이는 곳 (STEP 02-2)
      services/, routes/  # 규칙·집계, HTTP (STEP 02-2)
  db/migrations/          # node-pg-migrate up/down
  contracts/pds-schema-v2.json
  scripts/db-check.ts     # dev/test 연결 확인(SELECT 1)
  tests/
    unit/                 # Vitest 단위
    db/                   # pds-test 스키마 테스트
    e2e/                  # Playwright (스크린샷은 e2e-artifacts/, Git 제외)
  docs/
    reports/              # STEP별 보고서
```

## 배포 구성 (비용 0원)
| 구성 요소 | 선택 | 비용과 한도 |
|---|---|---|
| 앱 | Vercel Hobby. 정적 파일은 Vercel CDN, `/api/*`는 Express 함수 1개 ([구조 결정](ARCHITECTURE.md)) | 무료. 월 함수 호출 100만 회, Active CPU 4시간, 데이터 전송 100GB 등. 문서상 한도를 넘으면 30일이 지나야 해당 기능을 다시 쓸 수 있다 ([Hobby 플랜](https://vercel.com/docs/plans/hobby)) |
| DB | Neon Free, 프로젝트 3개(pds-dev / pds-test / pds-prod), 리전 AWS 아시아 태평양(싱가포르) | 무료 플랜 한도 안에서 사용. 결제 수단을 등록하지 않는다 |

### 검토 후 비용 문제로 제외
| 후보 | 제외 이유 |
|---|---|
| Render (웹 서비스 + 관리형 PostgreSQL) | **검토 후 비용 문제로 제외.** STEP 00 조회 기준 월 약 $13부터. 무료 PostgreSQL은 30일 뒤 만료되어 장기 제출에 맞지 않는다 |
| Railway (앱 + PostgreSQL 볼륨) | **검토 후 비용 문제로 제외.** Hobby 월 최소 $5 |

## 진행 순서
1. STEP 02-1: STEP 01 재검증, 문서 정정, DB 계약 확정, pds-dev·pds-test 마이그레이션
2. STEP 02-2: Express API, repository 계층, 서버 집계, 화면을 실제 API로 전환
3. STEP 02-B: GitHub 연결, Vercel 배포, pds-prod 마이그레이션, 공개 URL 검증
4. 사용자가 실제 계획·실행·회고를 직접 입력해 C78~C81을 채운다
