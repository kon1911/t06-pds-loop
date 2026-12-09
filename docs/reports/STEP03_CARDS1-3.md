# STEP 03 카드 1~3(C04~C27) 화면 마무리와 증거 보고서

작성: 2026-12-09 · 검증 환경: 로컬 + pds-test(자동 테스트 전용). 운영 사이트·운영 DB에는 쓰기 요청을 보내지 않았다.

## 1) 요약
- 카드 1(버전 타임라인·V1 비교·바뀐 항목 강조·변경 사유), 카드 2(정렬 문장·보조 기준·복합 필터·초기화·다중 태그·삭제 확인 대화상자·URL 상태 유지), 카드 3(실행 기록 ↔ 할 일 양방향 이동, 화면에서 완료 기록 1건·완료 수 +1 확인)을 구현했다.
- STEP 03 당시: 새 E2E 5개를 포함해 E2E 20/20, DB·API 79/79, 단위 7/7 통과, 증거 화면 9장. 2026-12-09 원문 대조 후 증거 화면을 보강해 카드 1~3 증거 화면은 16장(아래 "남길 것" 표), 최종 재실행 E2E 25/25, DB·API 92/92, 단위 10/10 통과.
- DB 스키마 변경(마이그레이션)은 없다. 기존 테이블을 조회하는 API 1개를 추가하고 1개를 확장했다.

## 점검표(구현 전, 대화로 먼저 보고한 내용)
카드 원문("통과 기준", "남길 것")은 저장소·작업 폴더·이전 대화에서 찾지 못했다. 사용자가 지시한 확인 항목과 공식 기준(C04~C27) 문구를 기준으로 점검했다.

| 카드 | 항목 | 구현 전 상태 | 판단 | 조치(구현 후) |
|---|---|---|---|---|
| 1 | 버전 타임라인 | `V번호 · 시각 · 사유` 한 줄 목록 | 부족 | 버전마다 번호·서울 시각·사유, V1은 "최초 등록", 현재 버전 표시(`aria-current`) |
| 1 | V1과 현재 버전 비교 | 없음 | 빠짐 | 항목별 비교표(제목·시작일·종료일·우선순위·예상 시간·성공 기준). 비교할 버전 선택 가능(기본 V1) |
| 1 | 바뀐 항목 강조 | 없음 | 빠짐 | 바뀐 행 배경·굵게·왼쪽 선 + "변경됨" 글자(색만으로 구분하지 않음), "바뀐 항목 N개" |
| 1 | 변경 사유 표시 | 목록 글자 | 부족 | 타임라인 각 버전에 "변경 사유: …", 비교 영역에 현재 버전의 변경 사유 |
| 2 | 정렬 기준·방향 글자 | 선택 상자만 | 부족 | "현재 정렬: 마감일 내림차순 (마감일이 늦은 날짜부터)" |
| 2 | 보조 정렬 기준 | 없음(서버는 `NULLS LAST → created_at → id`) | 빠짐 | "보조 기준: 마감일 미지정은 방향과 관계없이 맨 뒤 · 값이 같으면 등록순…, 그다음 ID 순" |
| 2 | 복합 필터 | 검색·상태·우선순위·태그(마감 기간은 서버만) | 부족 | 마감일 시작·끝 필터 추가 |
| 2 | 필터 초기화 | 없음 | 빠짐 | "필터 초기화"(검색·필터 비움, 정렬 유지, 조건 없으면 비활성) |
| 2 | 다중 태그 입력 | 쉼표 구분 글자 칸 | 부족 | 태그 칩 입력(Enter·쉼표로 추가, 중복 무시, ×·Backspace로 삭제) |
| 2 | 삭제 확인 대화상자 | 같은 폼 안 "삭제 확인" 버튼 | 부족 | 별도 확인 대화상자(`alertdialog`, 제목·영향 안내, 취소/삭제 확인) |
| 2 | 새로고침 후 유지(URL 쿼리) | 없음 | 빠짐 | `plan`, `q`, `status`, `priority`, `tag`, `due_from`, `due_to`, `sort`, `dir`, `task`를 URL 쿼리에 저장·복원 |
| 3 | 실행 기록 → 할 일 | 기록이 할 일 대화상자 안에만 있음 | 빠짐 | 계획 단위 "실행 기록 목록"에서 "할 일: 제목" 버튼으로 해당 할 일 열기 |
| 3 | 할 일 → 실행 기록 | 대화상자 안 목록만 | 부족 | 각 기록의 "목록에서 보기" → 대화상자를 닫고 목록의 해당 기록으로 이동·초점·강조 |
| 3 | 두 번 클릭 시 완료 기록 1건 | DB로만 확인 가능 | 빠짐 | 할 일 상세 "완료 기록": 유효 N건·취소 N건과 목록(서버 값) |
| 3 | 회고 완료 수 +1 | 회고 분석 화면에서만 | 부족 | 실행 기록 화면 위 "서버 회고 집계 · 계획 수 · 완료"(서버 `review-summary` 값) |

## 과제 원문 대조(2026-12-09 추가)
구현 당시에는 원문이 없어 위 점검표로 진행했다. 2026-12-09 사용자가 카드 1~3 원문을 제공해 `docs/ASSIGNMENT_T06.md`의 카드 4 위에 글자 그대로 저장하고 줄 단위로 대조했다. 제품 코드를 바꿔야 하는 항목은 없었다. 원문 "남길 것"을 다 담지 못한 증거 화면 3건은 사용자 확인("1~3 진행")을 받은 뒤 테스트 코드(E2E 화면 캡처)만 바꿔 보강했다(아래 "보강 결과").

### 카드 1. 계획 등록과 수정 이력 보존
| 원문 | 대조 결과 | 근거 |
|---|---|---|
| C04 기간 저장 | 충족(로컬 PASS) | app.spec「계획: 생성 → … DB에 저장」 시작·종료일 화면·DB 일치 |
| C05 우선순위 저장 | 충족(로컬 PASS) | 같은 테스트, 높음 = DB high |
| C06 성공 기준 저장 | 충족(로컬 PASS) | 같은 테스트, 원문 그대로 |
| C07 예상 시간 저장 | 충족(로컬 PASS) | 같은 테스트, 0분 → 90분 |
| C08 수정해도 수정 전 계획 보존 | 충족(로컬 PASS) | V1 스냅샷이 수정 전 값 유지, 변경 사유 필수, `card1-version-compare.png` |
| 첫 행동: 본인의 실제 계획 입력 | 사용자 몫 | 운영 사이트에 사용자가 입력(C78). 자동 테스트 데이터로 대신하지 않음 |
| 첫 행동: 데이터 항목(ID·기간·우선순위·성공 기준·예상 시간) 먼저 정의 | 충족 | `contracts/pds-schema-v2.json`의 plans(id, start_date, end_date, priority, success_criteria, estimated_minutes) |
| 첫 행동: 한 번 수정해 보고 수정 전 내용이 어디에 보존되는지 확인 | 충족 | 계획 상세의 버전 타임라인·V1 비교표가 `plan_versions` 스냅샷을 보여 줌 |
| 확인 순서 ① 수정 이력을 따로 누적하는 테이블 | 확인 | `plan_versions`(계획마다 version_no, 스냅샷 jsonb, 변경 사유). UPDATE·DELETE·TRUNCATE를 트리거가 거부(append-only) |
| 확인 순서 ② 현재 값과 이전 값 분리 저장 | 확인 | 현재 값은 `plans`, 이전 값은 `plan_versions` 스냅샷. 수정과 버전 추가가 한 트랜잭션 |
| 확인 순서 ③ 계획 ID 유지, 내용만 변경 | 확인 | `UPDATE plans … WHERE id`, tests/api/plans.test.ts「수정하면 V2가 추가되고 plan_id는 유지되며 V1은 수정 전 값 그대로다」 |
| 남길 것 ① 본인이 실제로 세운 계획이 저장된 화면 | 미충족(사용자 데이터 필요) | 0장. 지금 화면은 모두 pds-test 테스트 데이터다. 사용자가 실제 계획을 넣은 뒤 운영 사이트에서 찍는다(STEP 09~10 예정, C78) |
| 남길 것 ② 계획 수정 이력이 보존된 화면 | 충족(테스트 데이터) | 1장: `card1-version-compare.png`(타임라인 V1~V3, 변경 사유, V1 비교). 운영 데이터로 다시 찍을지는 사용자 결정 |

### 카드 2. 할 일 CRUD와 검색·필터링·정렬
| 원문 | 대조 결과 | 근거 |
|---|---|---|
| C09 생성 · C10 수정 | 충족(로컬 PASS) | app.spec「할 일: 생성·수정, …」 목록·DB 재조회 |
| C11 완료 · C12 완료 취소 | 충족(로컬 PASS) | app.spec「완료: 실패 후 재시도는 …, 완료 취소·삭제」 |
| C13 삭제 | 충족(로컬 PASS) | 같은 테스트 + cards.spec 삭제 확인 대화상자, `card2-delete-confirm.png` |
| C14 마감일 · C15 우선순위 · C16 태그 · C17 예상 시간 | 충족(로컬 PASS) | app.spec 할 일 테스트, 태그는 `card2-tag-input.png` |
| C18 검색 | 충족(로컬 PASS) | 제목·설명 부분 검색, 새로고침 유지 |
| C19 필터링 | 충족(로컬 PASS) | 상태·우선순위·태그·마감 기간 복합 필터 = API 결과 |
| C20 표시한 정렬 기준대로 정렬 | 충족(로컬 PASS) | 정렬 문장 + 화면 순서 = API 순서 = 기대 순서, 20회 반복 동일 |
| 첫 행동: 실제 할 일 5개 이상 | 사용자 몫 | C79 |
| 첫 행동: 마감일·우선순위·태그·예상 시간 저장 | 충족 | C14~C17 |
| 첫 행동: 검색·필터·정렬 추가, 정렬 기준 화면 표시 | 충족 | "현재 정렬: …" 문장(`sort-description`) |
| 확인 순서 ① 정렬 기준 화면 표시 | 확인 | 같은 문장 |
| 확인 순서 ② 보조 정렬 기준(tie-breaker) | 확인 | 서버 `ORDER BY 기준 NULLS LAST, created_at, id`, 문장에도 표시 |
| 확인 순서 ③ 필터·정렬 처리 위치 | 확인 | 서버(SQL). 화면은 서버 결과를 그대로 표시, E2E가 화면 순서 = API 순서 대조 |
| 남길 것 ① 생성·수정·완료·완료 취소·삭제 결과 화면 | 충족(테스트 데이터, 보강 완료) | 5장: `card2-crud-1-created.png`, `card2-crud-2-edited.png`, `card2-crud-3-completed.png`, `card2-crud-4-uncompleted.png`, `card2-crud-5-deleted.png`(각 단계에서 화면 = DB = 서버 집계 확인). 보조: `card2-delete-confirm.png`, `card2-tag-input.png` |
| 남길 것 ② 검색·필터링·정렬이 표시한 기준대로 동작한 화면 | 충족(테스트 데이터, 보강 완료) | 1장: `card2-search-filter-sort.png`(검색어 "회의" + 상태·우선순위·태그·마감 기간 필터 + "현재 정렬: 마감일 내림차순 …" 문장 + 결과 2건 = 같은 조건 API 결과). 이전 `card2-sort-filter.png`를 대체(삭제) |

### 카드 3. 실행 기록과 중복 완료 방지
| 원문 | 대조 결과 | 근거 |
|---|---|---|
| C23 시작 시각 · C24 종료 시각 | 충족(로컬 PASS) | 서울 입력 → UTC 저장, 서울 표시 |
| C25 실제 소요 시간 | 충족(로컬 PASS) | 자동 계산·직접 입력, 상한 초과 거부 |
| C26 막힘 사유 | 충족(로컬 PASS) | 저장·표시, 계획 단위 목록에도 표시 |
| C27 원래 계획 값 덮어쓰지 않음 | 충족(로컬 PASS) | 기록 저장·수정 후 계획 예상 시간·버전, 할 일 예상 시간 불변 |
| C21 두 번 눌러도 완료 기록 1건 | 충족(로컬 PASS) | 더블클릭·재시도·같은 키/다른 키 동시 모두 1건 |
| C22 회고 완료 수 정확히 +1 | 충족(로컬 PASS) | 반복 완료 전후 차이 1 |
| 첫 행동: 별도 실행 기록 + 할 일에 연결 | 충족 | `execution_logs.task_id` → tasks |
| 첫 행동: 기록 저장 뒤 계획 값 불변 확인 | 충족 | C27 |
| 첫 행동: 두 번 눌러 완료 기록·회고 집계 각 1회 증가 확인 | 충족 | C21·C22 |
| 확인 순서 ① 멱등성 키 | 확인 | `Idempotency-Key` 헤더 필수, `idempotency_keys`에 첫 응답 저장, 같은 키는 같은 응답 |
| 확인 순서 ② DB 유니크 제약 | 확인 | `completion_records` UNIQUE(idempotency_key), UNIQUE(task_id, completion_version), `idempotency_keys` 기본 키 |
| 확인 순서 ③ 버튼 비활성화만으로 막지 않는지 | 확인 | 버튼은 처리 중 비활성화하지만, 서버가 할 일 행 잠금 + 키 + 제약으로 막는다. 버튼을 거치지 않은 API 동시 요청(다른 키 2개)도 1건(tests/api/completion.test.ts) |
| 남길 것 ① 실행 기록이 어느 할 일에 연결됐는지 보이는 화면 | 충족(테스트 데이터) | 3장: `card3-log-list.png`, `card3-task-from-log.png`, `card3-log-highlight.png` |
| 남길 것 ② 두 번 눌러도 기록 1건, 집계 1회만 증가한 결과 | 충족(테스트 데이터, 보강 완료) | 4장: 누르기 전 `card3-completion-before-records.png`(유효 완료 기록 0건)·`card3-completion-before-summary.png`(서버 집계 완료 0개) → 두 번 클릭 후 `card3-completion-after-records.png`(1건)·`card3-completion-after-summary.png`(1개). 이전 `card3-completion-once.png`·`card3-completion-summary.png`를 대체(삭제) |

### 보강 결과(2026-12-09, 테스트 코드만 변경 · 제품 코드 변경 없음)
1. 카드 2 남길 것 ①: `tests/e2e/cards.spec.ts`에 새 테스트「카드 2: 할 일 생성·수정·완료·완료 취소·삭제 결과 화면(각 단계 화면 = DB = 서버 집계)」를 추가해 결과 화면 5장(`card2-crud-1-created` ~ `card2-crud-5-deleted`)을 찍는다. 각 단계에서 목록 표시, DB 행, 서버 집계(계획 수·완료 수)를 함께 확인한다.
2. 카드 2 남길 것 ②: 기존 정렬·필터 테스트에 검색어 "회의"를 더해 검색 + 필터 + 정렬 문장이 한 화면에 보이게 다시 찍었다(`card2-search-filter-sort.png`). API 대조와 새로고침 유지 확인에도 검색어를 넣었다.
3. 카드 3 남길 것 ②: 두 번 누르기 전 화면 2장(`card3-completion-before-records`, `card3-completion-before-summary`)을 추가하고, 뒤 화면을 `card3-completion-after-records`, `card3-completion-after-summary`로 이름을 맞췄다.
- 날짜 칸 표시: 카드 1~3 테스트의 브라우저 언어를 한국어(`--lang=ko-KR`)로 실행해 날짜 칸이 `yyyy-mm-dd`로 보이게 했다(이전 `mm/dd/yyyy`).
- 화면 확인 중 고친 테스트 문제 2건: ① 포커스가 없을 때 `:focus` 요소를 기다리다 시간 초과 → 현재 포커스를 직접 해제하도록 수정. ② 수정 저장 뒤 상세 대화상자가 열린 채 남아 결과 화면을 가림 → 결과 화면 캡처 전에 대화상자를 닫도록 수정.
- 평가표 정리: STEP 03 때 카드 1~3 증거가 `docs/ACCEPTANCE_MATRIX.md` 표 위쪽에 따로 붙어 있었다(해당 행에 들어가지 않음). 이번에 C08·C13·C16·C18~C22·C26 행으로 옮기고 새 파일 이름으로 바꿨다.

### 카드 1~3 증거 화면 목록(16장, `docs/screenshots/`)
| 카드 | 남길 것 | 파일 | 장 수 |
|---|---|---|---|
| 1 | ① 본인 계획 | (사용자 데이터 필요) | 0 |
| 1 | ② 수정 이력 | `card1-version-compare.png` | 1 |
| 2 | ① 생성·수정·완료·완료 취소·삭제 결과 | `card2-crud-1-created.png`, `card2-crud-2-edited.png`, `card2-crud-3-completed.png`, `card2-crud-4-uncompleted.png`, `card2-crud-5-deleted.png` | 5 |
| 2 | ② 검색·필터·정렬 | `card2-search-filter-sort.png` | 1 |
| 2 | 보조(태그 입력, 삭제 확인) | `card2-tag-input.png`, `card2-delete-confirm.png` | 2 |
| 3 | ① 실행 기록 ↔ 할 일 연결 | `card3-log-list.png`, `card3-task-from-log.png`, `card3-log-highlight.png` | 3 |
| 3 | ② 두 번 눌러도 기록 1건·집계 1회 | `card3-completion-before-records.png`, `card3-completion-before-summary.png`, `card3-completion-after-records.png`, `card3-completion-after-summary.png` | 4 |
| 합계 | | | 16 |

## 2) 변경 파일 목록
API(조회만 추가, 스키마 변경 없음)
- `apps/api/src/repositories/executionLogs.ts`, `apps/api/src/services/executionLogs.ts`, `apps/api/src/routes/executionLogs.ts` — `GET /api/plans/:planId/execution-logs`(계획 단위 실행 기록 + `taskTitle`, 삭제한 할 일 제외, 없는 계획 404)
- `apps/api/src/repositories/completions.ts`, `apps/api/src/services/tasks.ts` — `GET /api/tasks/:id` 응답에 `completionRecords`(취소 포함) 추가

화면
- `apps/web/src/Plans.tsx` — 버전 타임라인, `VersionCompare`(버전 비교표)
- `apps/web/src/Tasks.tsx` — 정렬 문장(`SortNote`), 마감 기간 필터, 필터 초기화, 서버 집계 줄, 계획 단위 실행 기록 목록(`PlanLogList`), 태그 칩 입력(`TagInput`), 삭제 확인 대화상자, 완료 기록 표시, "목록에서 보기"
- `apps/web/src/urlState.ts`(새 파일) — URL 쿼리 읽기·쓰기, 허용 값 검사, 정렬 설명 문장
- `apps/web/src/main.tsx` — 대상 계획을 URL(`plan`)에 저장·복원
- `apps/web/src/api.ts` — 새 응답 형식, `listPlanLogs`, 마감 기간 조회 조건
- `apps/web/src/ui.tsx` — 대화상자 제목 ID를 `useId`로(대화상자 겹침 대비), `role="alertdialog"` 지원
- `apps/web/src/style.css` — 카드 1~3 화면 스타일. 할 일 행의 제목과 부가 정보가 한 줄로 붙어 보이던 문제 수정

테스트·문서
- `tests/e2e/cards.spec.ts`(새 파일, 5개 → 2026-12-09 결과 화면 테스트 1개 추가로 6개), `tests/e2e/app.spec.ts`(태그 칸 이름 변경 반영)
- `tests/api/executionLogs.test.ts`(+2), `tests/api/completion.test.ts`(+1)
- `docs/screenshots/card1-*.png`(1장), `card2-*.png`(STEP 03 당시 3장 → 2026-12-09 보강 후 8장), `card3-*.png`(5장 → 7장). 카드 1~3 합계 16장(위 "카드 1~3 증거 화면 목록")
- `docs/ACCEPTANCE_MATRIX.md`, `docs/ARCHITECTURE.md`, 이 보고서

## 3) 실행한 명령과 테스트 결과
| 명령 | 결과 |
|---|---|
| `pnpm run typecheck` | 통과 |
| `pnpm test` | 7/7 통과(STEP 03 당시) · 10/10 통과(2026-12-09 재실행) |
| `pnpm run test:db` (pds-test) | 79/79 통과(STEP 03 당시, 기존 76 + 새 3: 계획 단위 실행 기록 목록·404/400, 완료 기록 = DB) · 92/92 통과(2026-12-09 재실행, STEP 04 테스트 포함) |
| `pnpm run build` | 통과. 번들 검사 금지 문자열 17종 0건, 안내 문구 포함 |
| `pnpm run test:e2e` (pds-test) | 20/20 통과(STEP 03 당시, 기존 15 + 새 5) · 25/25 통과(2026-12-09 증거 보강 후 재실행: 카드 1~3 6개 + 카드 4 4개 + 기존 15개, 2.9분). 끝난 뒤 pds-test 계획 0개 |

새 E2E(`tests/e2e/cards.spec.ts`)
1. 카드 1: V1→V2→V3 수정 후 타임라인 3개(최초 등록, 사유 2개, 현재), V1↔V3 비교에서 종료일·우선순위·예상 시간만 "변경됨"·강조, 나머지 "같음", V2와 비교로 바꾸면 2개만 강조.
2. 카드 2: 정렬 문장(기본·마감일 내림차순) 원문 일치, 같은 마감일 등록순·마감 없음 맨 뒤 순서, 상태+우선순위+태그+마감 기간 복합 필터 결과 = 같은 조건 API 결과, URL 쿼리 확인 후 새로고침해도 모든 칸·목록 유지, 검색어 유지, 필터 초기화(정렬 유지, 쿼리에서 제거, 버튼 비활성).
3. 카드 2: 태그 칩(Enter·쉼표·중복 무시·× 삭제) → DB 배열 `["회의","문서","검토"]`, 수정 화면에서 칩 삭제 반영, 삭제 확인 대화상자(취소 시 DB 그대로, 삭제 확인 시 소프트 삭제).
4. 카드 3: 계획 단위 실행 기록 목록(서울 시각·직접 입력·막힘 표시), "할 일 열기" → 해당 할 일 대화상자(URL `task`), 새로고침해도 같은 할 일, "목록에서 보기" → 대화상자 닫힘·해당 기록 초점·강조.
5. 카드 3: 완료 버튼 더블클릭 → 화면 완료 0개→1개, 할 일 상세 유효 완료 기록 1건·취소 0건, DB 1건, 서버 집계 completedCount 1.

진행 중 실패·수정
- 첫 실행에서 새 E2E 5개는 모두 통과했다. 증거 화면을 확인하다 두 가지를 고쳤다. ① 카드 1 대화상자가 화면 높이에 잘려 비교표가 보이지 않음 → 증거 테스트에서 화면 세로를 1500px로 늘림. ② 할 일 행의 제목과 부가 정보가 붙어 보임 → `.taskopen`을 세로 배치로 바꿈. 고친 뒤 E2E 20개를 다시 실행해 통과했다.

## 4) 평가 기준별 판정 변화
판정 변화 없음(로컬 PASS 32 / 배포 PASS 3 / PENDING 9). 운영 DB에서 저장 기능을 시험하지 않으므로 배포 PASS로 바꾼 항목은 없다. 아래 항목에 카드 1~3 화면 증거를 추가했다.

| 번호 | 추가한 증거 |
|---|---|
| C08 | 버전 타임라인·V1 비교·변경 사유 E2E, `card1-version-compare.png` |
| C13 | 삭제 확인 대화상자(취소/확인) E2E, `card2-delete-confirm.png` · 삭제 결과 화면(계획 수 2 → 1, 소프트 삭제) `card2-crud-5-deleted.png` |
| C09~C12 | 생성·수정·완료·완료 취소 결과 화면 E2E(화면 = DB = 서버 집계), `card2-crud-1-created.png` ~ `card2-crud-4-uncompleted.png`(2026-12-09 추가) |
| C16 | 여러 태그 입력 → DB 배열 일치 E2E, `card2-tag-input.png` |
| C18 | 검색어 적용 화면 = API 결과, 새로고침 후 유지 E2E, `card2-search-filter-sort.png` |
| C19 | 검색+복합 필터 = API 결과, 필터 초기화, 새로고침 후 유지 E2E, `card2-search-filter-sort.png` |
| C20 | 정렬 기준·방향·보조 기준 문장, 같은 값·값 없음 순서 E2E, `card2-search-filter-sort.png` |
| C21 | 누르기 전 유효 완료 기록 0건 → 두 번 클릭 후 1건 = DB 1건 E2E, `card3-completion-before-records.png`, `card3-completion-after-records.png` |
| C22 | 실행 기록 화면의 서버 집계 완료 0 → 1 E2E, `card3-completion-before-summary.png`, `card3-completion-after-summary.png` |
| C26 | 막힘 사유가 계획 단위 목록에도 표시, `card3-log-list.png` |

- 실행 기록 ↔ 할 일 양방향 이동(`card3-log-list.png`, `card3-task-from-log.png`, `card3-log-highlight.png`)은 공식 기준 문구에 직접 대응하는 번호를 찾지 못해 평가표에는 넣지 않고 이 보고서에만 적었다.

## 5) 사용자가 직접 해야 할 일
- 없음. 운영 데이터로 찍는 증거 화면은 STEP 09~10에서 사용자가 데이터를 넣은 뒤 진행한다.
- 카드 1 "남길 것 ①"(본인이 실제로 세운 계획이 저장된 화면)과 카드 2 첫 행동(실제 할 일 5개 이상)은 사용자가 운영 사이트에 본인 데이터를 넣어야 한다(C78·C79, CLAUDE.md 규칙 4로 대신 넣지 않음).

## 6) 남은 문제와 위험
- **URL에 검색어가 남는다**: 검색어·태그가 주소(쿼리)에 들어가므로 주소를 공유하면 그 검색어도 함께 전달된다. 로그인이 없는 공개 서비스라 데이터 자체가 이미 공개 범위이지만, 민감한 검색어는 넣지 않는 것이 좋다.
- **정렬 문장과 서버 정렬의 일치**: 문장은 서버 `ORDER BY`를 글자로 옮긴 것이다. 서버 정렬을 바꾸면 `urlState.ts`의 `describeSort`도 함께 바꿔야 한다(ARCHITECTURE.md에 기록). E2E가 순서와 문장을 함께 검사한다.
- **버전 비교는 스냅샷 열 이름에 의존**: 비교표는 `plan_versions.snapshot`의 DB 열 이름(`start_date` 등)을 읽는다. 계획 테이블 열 이름을 바꾸는 마이그레이션이 생기면 비교표도 고쳐야 한다.
- **태그에 쉼표를 쓸 수 없다**: 입력 칸이 쉼표를 구분자로 쓴다(기존과 같음).
- **날짜 입력 칸 표시 형식**: 카드 1~3 증거 화면은 2026-12-09부터 브라우저 언어를 한국어로 실행해 `yyyy-mm-dd`로 보인다. 사용자 브라우저에서는 그 브라우저 설정 형식으로 보이며, 서버로 보내는 값은 항상 `YYYY-MM-DD`다.

## 7) 확인하지 못한 것
- 카드 1~3 원문 대조와 증거 화면 보강은 2026-12-09에 했다(위 "과제 원문 대조"). 남은 것은 운영 데이터로 찍는 "남길 것"(카드 1 ① 본인 계획 화면, C78~C81)이다. 지금 증거 화면은 모두 pds-test 테스트 데이터다.
- 공개 URL에서 새 화면 기능(버전 비교·필터·실행 기록 목록)의 동작. 운영에는 쓰기를 하지 않으므로 조회 가능한 부분만 커밋 후 재배포에서 첫 화면·health로 확인한다(아래 기록). 운영 데이터가 있는 화면은 STEP 09~10 대상이다.
- 화면 읽기 프로그램(스크린 리더)으로 실제 읽어 보는 접근성 확인은 하지 않았다(역할·이름은 E2E의 역할 기반 선택자로만 확인).
- 이 보고서 커밋의 자동 재배포 결과는 이 파일 작성 이후에 확인한다(대화 보고에 기록).
