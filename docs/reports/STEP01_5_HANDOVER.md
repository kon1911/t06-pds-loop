# STEP 01.5 인수인계 검증 (Codex → Claude Code)

작성일: 2026-12-08 · 작업 폴더: `t06-pds-loop` (git 브랜치 `main`, 첫 커밋 전)

## 1) 요약
- 이 PC의 PowerShell·Git Bash 어디에서도 Node.js와 pnpm을 찾지 못했다. 그래서 STEP 01에서 보고된 설치·타입 검사·빌드·Vitest 4개·Playwright 6개를 **재실행하지 못했다**. 판정은 모두 "확인 못함"이다.
- 실행 없이 확인할 수 있는 것은 확인했다. 평가 기준 44개는 중복·누락 없이 모두 있다. 첫 화면 문구는 CLAUDE.md와 바이트 단위로 같다. 비밀값으로 보이는 문자열은 찾지 못했다.
- 점검에서 STEP 02 전에 고쳐야 할 차이를 찾았다. 회고 집계가 서버가 아니라 화면 코드에 있고, 미리보기 데이터가 프로덕션 빌드에 들어가며, 배포 문서가 유료 Render/Railway를 전제로 한다. 수정은 하지 않고 목록으로만 제안한다.

## 2) 변경 파일 목록
| 파일 | 변경 내용 |
|---|---|
| `docs/ACCEPTANCE_MATRIX.md` | C82 판정을 `PASS` → `로컬 PASS`로 정정하고, 배포 PASS가 PENDING이라는 점과 이번 단계에서 재실행하지 못했다는 점을 검증 방법 칸에 적음 |
| `.gitignore` | `.vercel/`, `blob-report/`, `*.pem`, `*.key` 추가 (기존 node_modules·dist·test-results·playwright-report·.env 규칙은 유지) |
| `docs/reports/STEP01_5_HANDOVER.md` | 이 보고서 (신규) |

`CLAUDE.md`는 STEP 01.5 직전에 사용자 지시로 만들었다. 이번 첫 커밋에 함께 포함된다.

## 3) 실행한 명령과 테스트 결과

### 도구 버전
| 도구 | 명령 | 결과 |
|---|---|---|
| Git | `git --version` (Git Bash) | `git version 2.56.1.windows.2`. PowerShell PATH에는 git이 없다. |
| Node.js | `node --version` (PowerShell, Git Bash) | **명령 없음**. `Program Files\nodejs`, nvm, fnm, Volta 기본 경로에도 없다. |
| pnpm | `pnpm --version`, `corepack --version` | **명령 없음** |

STEP 00 보고서에는 Node v24.22.3과 pnpm 11.25.0이 실행됐다고 적혀 있다. 지금 PC에서는 그 실행 파일을 찾을 수 없다. Codex가 쓰던 별도 실행 환경에만 있었던 것으로 **추정**되지만 확인하지는 못했다.

### STEP 01 보고 항목 재검증
| 항목 | Codex 보고(STEP01_QA.md) | STEP 01.5 결과 | 비고 |
|---|---|---|---|
| `pnpm install --frozen-lockfile` | (명시적 기록 없음, 설치 완료 상태) | **미실행** | Node·pnpm 없음. `node_modules/`는 이미 존재(약 5,000개 파일) |
| `pnpm run typecheck` | PASS | **미실행** | 같은 이유 |
| `pnpm run build` | PASS | **미실행** | `dist/`는 2026-12-07 22:35 산출물로, 소스 최종 수정(22:35:34) 직후에 생성됨 |
| Vitest | PASS 4개 | **미실행** | `tests/unit/model.test.ts`에 `it` 4개가 있는 것은 확인함 (통과 여부는 확인 못함) |
| Playwright Chromium E2E | PASS 6개 | **미실행** | `tests/e2e/ui.spec.ts`의 테스트 정의 수는 3(화면 폭 반복) + 3 = 6개로 보고 수와 같음. `test-results/.last-run.json`은 `"status": "passed"`(2026-12-08 09:04)지만 몇 개를 실행했는지는 기록이 없음 |

통과 수/전체 수: **0/0 실행** (5개 항목 모두 미실행)
실패 원인 조사: 실패가 아니라 실행 환경이 없다. 코드는 고치지 않았다.

### 실행 없이 한 점검(정적 확인)
- 평가표 ID 추출 후 기대 목록(C01, C04~C36, C57~C60, C78~C83)과 `diff` → 동일, 44개, 중복 0
- 안내 문구: CLAUDE.md, `tests/e2e/ui.spec.ts` 상수, `dist` 번들 문자열을 서로 비교 → 세 곳이 바이트 단위로 같다(135바이트, NBSP·탭 없음). 소스 `apps/web/src/main.tsx:259-260`은 JSX 두 줄로 나뉘어 있어, 렌더링될 때 공백 하나로 합쳐진다
- `innerHTML`·`dangerouslySetInnerHTML`: `apps/` 안에 사용처 0건
- 비밀값 패턴 검색(DB 연결 문자열, Neon `npg_`, password/secret/token/api_key 할당, `sk-`, `ghp_`, `github_pat_`, AWS 키, 개인키 헤더, vercel 토큰). 작업 폴더(node_modules·.git 제외)와 `dist/` 모두 **0건**. 값은 출력하지 않았다
- `.env` 계열 파일: `.env.example`만 있다. 값이 채워진 키는 `NODE_ENV`, `PORT`뿐이고, `DATABASE_URL`, `TEST_DATABASE_URL`은 비어 있다

### 첫 커밋 전 점검 ([첫 커밋 주의] 지시)
- `git add -A --dry-run` 대상: 이 보고서를 빼고 30개 파일. `.env.example`, `.gitignore`, `CLAUDE.md`, `README.md`, `apps/web/src/*` 8개, `contracts/pds-schema-v2.json`, `docs/*.md` 4개, `docs/screenshots/*.png` 6개, `index.html`, `package.json`, `playwright.config.ts`, `pnpm-lock.yaml`, `tests/e2e/ui.spec.ts`, `tests/unit/model.test.ts`, `tsconfig.json`
- 제외 확인: `node_modules`, `dist`, `test-results`, `playwright-report`, `blob-report`, `.env`/`.env.*`(`.env.example` 제외)는 **포함되지 않았다**. 그래서 `.gitignore`는 수정 없이도 기준을 충족했고, 위 4개 규칙은 예방 차원에서 덧붙였다
- `git add -A` 후 스테이징 목록 재확인: 31개, 금지 대상 0개
- 스테이징 파일 비밀값 검사(`git grep --cached`, 위와 같은 패턴): 1건이 걸렸지만, 이 보고서가 검사 패턴 이름(`github_pat_`)을 본문에 적은 부분이라 **오탐**이다. 실제 비밀값은 0건이다. 앱 코드의 `VITE_` 사용도 0건이다
- 커밋 대상 수와 용량: 31개, 약 1.16MB(이 보고서 수정 전 측정값 1,159,907바이트). 10MB 한도 미만이다

## 4) 평가 기준별 판정 변화
| 기준 | 이전 | 이후 | 이유 |
|---|---|---|---|
| T06-C82 | PASS | 로컬 PASS | 공개 배포 전이라 배포 PASS가 아니다. CLAUDE.md 규칙 7의 판정 구분을 따름. 이번 단계에서 E2E를 재실행하지 못한 점도 표에 적음 |
| 나머지 43개 | PENDING | PENDING | 변화 없음 |

## 5) 사용자가 직접 해야 할 일
1. **Node.js 24 LTS 설치**: nodejs.org의 Windows Installer(.msi)를 쓰면 설치 중 "Add to PATH" 항목이 기본으로 켜져 있다. 설치 후 새 PowerShell 창에서 `node --version`으로 확인한다.
2. **pnpm 11.25.0 사용 준비**: `package.json`의 `packageManager`가 `pnpm@11.25.0`으로 고정돼 있다. Node 설치 후 `corepack enable`을 쓰거나 pnpm 공식 설치 방법 중 하나를 고른다(어느 쪽이든 무료).
3. (선택) PowerShell에서도 `git`이 실행되게 하려면, Git for Windows의 `cmd` 폴더를 시스템 환경변수 PATH에 추가한다. 위치: 설정 → 시스템 → 정보 → 고급 시스템 설정 → 환경 변수.
4. 위 설치를 마치면 STEP 01 재검증(설치·타입 검사·빌드·Vitest·Playwright)을 다시 요청한다.

## 6) 남은 문제와 위험 (STEP 02 수정 제안, 이번 단계에서는 미수정)

### 6-1. 현황 요약
- 구조: `apps/web/src`(React 화면 5개: Overview·Plan·Do·See·Export), `tests/unit`, `tests/e2e`, `contracts/`, `docs/`. **서버(Express)·DB·마이그레이션 코드는 아직 없다.** STEP 00 계획에 있던 `apps/api`, `db/migrations`, `pnpm-workspace.yaml`, `packages/contracts`도 아직 없다.
- 의존성: react 19.3.1, vite 8.4.1, typescript 7.0.2, vitest 5.1.2, @playwright/test 1.65.2, lucide-react. express, pg, zod는 아직 `package.json`에 없다.
- 데이터: `apps/web/src/preview.ts`의 메모리 저장소(`previewRepository`)만 있다. `DiaryRepository` 인터페이스는 `read()`/`save(전체 Data)` 일괄 저장 방식이다.

### 6-2. 메모리 미리보기 데이터
- 위치: `apps/web/src/preview.ts`의 `sample()` (계획 2개, 할 일 12개)
- `main.tsx:22`에서 무조건 import하므로 **프로덕션 빌드에 포함된다**. `dist/assets/index-*.js`에서 "리서치 범위 정의", "제품 리서치 스프린트", "검토 의견 대기" 문자열을 각각 1회씩 확인했다.
- 위험: 배포한 화면에 합성 데이터가 실제 기록처럼 보일 수 있다(C78~C81 판정 혼동). 미리보기 상태 선택기(빈 상태·연결 실패 등)도 운영 화면에 노출된다.

### 6-3. 회고 집계 로직과 C32
- 위치: `apps/web/src/model.ts:39`의 `summarize()`. `Overview.tsx`(4곳)와 `Pages.tsx`(2곳)에서 브라우저가 직접 계산한다 → **CLAUDE.md 규칙 9(서버 한 곳에서만 계산)와 맞지 않는다.**
- C32 수치 자체는 문구와 같다. 미입력(null)은 합계에서 0으로 더하고, 대상이 없으면 0이며, 차이 = 실제 − 예상이다. 단위 테스트 2번이 이 규칙을 검증한다.
- 충돌 또는 위험 요소:
  1. `contracts/pds-schema-v2.json`의 `actual`, `expected`를 SQL `SUM`으로 그대로 옮기면, 대상은 있지만 값이 모두 NULL일 때 결과가 0이 아니라 NULL이 된다. `COALESCE(SUM(...), 0)`이 필요하다는 점이 계약에 없다.
  2. `Pages.tsx:168-172`의 "실제 시간" 근거 목록은 `minutes(t) !== null`인 할 일만 보여 준다. 실행 기록이 없는 할 일은 C32 계산 대상(예상 시간에 포함)인데 근거 목록에서 빠지므로, C83의 근거 대조 때 건수가 다르게 보일 수 있다.
  3. `docs/ARCHITECTURE.md:11`(STEP 00 설계)은 "계획·실행 시간이 모두 있는 행만 차이를 표시"한다. 활동별 표시 규칙이라고 따로 밝혀 두었지만, 기간 집계에 잘못 적용하면 C32와 충돌한다.
  4. 화면 상태값에 "지연", "막힘"이 저장 상태로 있다(`model.ts:1`). C30, C31은 지연과 막힘을 계산으로 판정한다. 상태를 "지연"으로 저장한 할 일은 마감일 조건과 상관없이 미완료로 남을 뿐 지연 수에는 들어가지 않는다. 그래서 사용자가 보는 상태와 지연 수가 다를 수 있다. 계약의 `status`는 `'done'` 외 값이 정의되지 않았다.

### 6-4. DB 계약 vs CLAUDE.md 데이터 규칙 (표시만)
| 위치 | CLAUDE.md 규칙 | 차이 |
|---|---|---|
| `dateRules.calendarDates` | DATE는 'YYYY-MM-DD' 문자열, node-pg OID 1082 파서 | 문자열 형식은 맞지만, **OID 1082 파서 설정(문자열로 받기)에 대한 언급이 없다** |
| `dateRules.instants` | 시각은 UTC로 저장, Asia/Seoul로 표시 | "오프셋 포함 ISO 8601로 교환"만 있다. 저장과 응답을 UTC(`Z`)로 통일한다는 명시가 없다 |
| `units.duration` | 분(정수) | 문장으로는 `>= 0`이지만 `plans.estimated_minutes`, `tasks.estimated_minutes`, `execution_logs.actual_minutes` 컬럼에 CHECK 제약이 적혀 있지 않다 |
| `aggregates.actual/expected` | C32: 없으면 0 | 위 6-3-1의 NULL 합계 문제 |
| `plans.estimated_minutes` | C32는 할 일 예상 시간 합계 | 계획 단위 예상 시간과 할 일 합계 중 무엇을 표시할지 정의가 없다 |
| `stage` | 계약은 실제 스키마와 항상 일치 | 아직 실제 스키마나 마이그레이션이 없어 일치 여부를 확인할 대상이 없다 |

### 6-5. 문서 간 불일치
- `docs/PROJECT_PLAN.md`의 배포 후보는 Render(월 약 $13~)와 Railway(월 $5~)로 **유료**다 → CLAUDE.md 규칙 1, 인프라(Vercel Hobby + Neon Free)와 충돌한다.
- `docs/ARCHITECTURE.md`는 "배포 시 Express가 웹 빌드 산출물도 제공"을 전제로 한다 → Vercel 배포 구조(정적 파일과 서버리스 함수)에 맞게 다시 써야 한다.
- `docs/ARCHITECTURE.md`의 데이터 모델(`diaries`/`activities`)은 계약(`plans`/`tasks`/`execution_logs`/`reviews`)과 다르다.
- `README.md`는 `../../work/chromium` 경로에 의존한다(이 PC에만 있는 경로).

### 6-6. 기타 위험
- E2E 테스트(`ui.spec.ts:62`)가 실행될 때마다 커밋 대상인 `docs/screenshots/*.png`를 덮어쓴다. 테스트를 돌릴 때마다 Git 변경이 생긴다.
- `playwright.config.ts`의 `reuseExistingServer: true` 때문에, 4174 포트에 다른 서버가 떠 있으면 그 서버를 대상으로 테스트한다.
- STEP 01 보고서의 "Node 24, pnpm 11.25.0 사용"과 지금 PC 상태가 다르다. 보고된 PASS를 이 PC에서 재현할 수 있는지 아직 모른다.

## 7) 확인하지 못한 것
- `pnpm install --frozen-lockfile`이 현재 lockfile로 성공하는지
- `typecheck`·`build`·Vitest 4개·Playwright 6개의 실제 통과 여부(`test-results/.last-run.json`이 어느 테스트를 몇 개 실행한 결과인지 포함)
- 현재 `dist/`가 현재 소스로 다시 빌드한 결과와 같은지
- Codex가 사용한 Node·pnpm 실행 파일의 위치
- 화면 폭 3종에서 안내 문구가 실제로 보이는지(이번에는 문자열 일치만 확인)
- Neon·Vercel 계정, 프로젝트(pds-dev/pds-test/pds-prod) 생성 여부. 이번 단계 범위 밖이라 조회하지 않았다
