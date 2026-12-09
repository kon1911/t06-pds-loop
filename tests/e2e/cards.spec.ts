// STEP 03 카드 1~3(C04~C27) 화면 검증(pds-test). 데이터는 각 테스트가 만들고 끝나면 지운다(fixtures.ts).
// 증거 화면은 e2e-artifacts/cards/에 저장한다(docs/screenshots/로의 복사는 보고 단계에서 한다).
import type { Page } from "@playwright/test";
import { expect, test, unique } from "./fixtures.ts";

const shot = (name: string) => "e2e-artifacts/cards/" + name + ".png";
// 증거 화면의 날짜 입력 칸이 한국어 형식으로 보이도록 한다(서버로 보내는 값은 형식과 무관하게 YYYY-MM-DD).
test.use({ locale: "ko-KR", launchOptions: { args: ["--lang=ko-KR"] } });

async function openDo(page: Page, planId: string) {
  await page.goto("/#do");
  await page.getByLabel("대상 계획").selectOption(planId);
  await expect(page.getByRole("status").filter({ hasText: "불러오는 중" })).toHaveCount(0);
}
const rowTitles = (page: Page) => page.locator(".tasklist .taskopen b").allTextContents();

test("카드 1: 버전 타임라인, V1과 현재 버전 비교, 바뀐 항목 강조, 변경 사유", async ({ page, seed }) => {
  const plan = await seed.plan({ title: unique("버전"), priority: "medium", estimatedMinutes: 120, successCriteria: "주 3회 기록" });
  const patch = async (body: Record<string, unknown>) => {
    const res = await seed.request.patch(`/api/plans/${plan.id}`, { data: body });
    expect(res.ok(), await res.text()).toBe(true);
  };
  await patch({ estimatedMinutes: 90, changeReason: "범위를 줄임", expectedVersion: 1 });
  await patch({ priority: "high", endDate: "2026-12-20", changeReason: "마감을 앞당김", expectedVersion: 2 });

  // 타임라인과 비교표가 한 화면에 들어오도록 세로를 늘린다(증거 화면용).
  await page.setViewportSize({ width: 1280, height: 1500 });
  await page.goto("/#plan");
  await page.locator(".card.plan", { hasText: plan.title }).click();
  const dialog = page.getByRole("dialog");
  const items = dialog.getByRole("list", { name: "버전 타임라인" }).getByRole("listitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText("V1");
  await expect(items.nth(0)).toContainText("최초 등록");
  await expect(items.nth(1)).toContainText("변경 사유: 범위를 줄임");
  await expect(items.nth(2)).toContainText("변경 사유: 마감을 앞당김");
  await expect(items.nth(2)).toContainText("현재");
  await expect(items.nth(2)).toHaveAttribute("aria-current", "step");

  // 기본 비교: V1 → 현재 V3. 바뀐 항목(종료일·우선순위·예상 시간)만 강조, "변경됨" 글자 표시
  await expect(dialog.getByTestId("compare-summary")).toHaveText("V1 → 현재 V3: 바뀐 항목 3개");
  const row = (field: string) => dialog.locator(`tr[data-field="${field}"]`);
  for (const [field, a, b] of [
    ["end_date", "2026-12-31", "2026-12-20"],
    ["priority", "보통", "높음"],
    ["estimated_minutes", "120분", "90분"],
  ]) {
    await expect(row(field)).toHaveClass(/changed/);
    await expect(row(field).locator("td").nth(0)).toHaveText(a);
    await expect(row(field).locator("td").nth(1)).toHaveText(b);
    await expect(row(field).locator("td").nth(2)).toHaveText("변경됨");
  }
  for (const field of ["title", "start_date", "success_criteria"]) {
    await expect(row(field)).not.toHaveClass(/changed/);
    await expect(row(field).locator("td").nth(2)).toHaveText("같음");
  }
  await expect(row("success_criteria").locator("td").nth(0)).toHaveText("주 3회 기록");
  await expect(dialog).toContainText("현재 버전의 변경 사유: 마감을 앞당김");
  await dialog.screenshot({ path: shot("card1-version-compare"), animations: "disabled" });

  // 다른 버전(V2)과 비교하면 V2 이후 바뀐 항목만 강조
  await dialog.getByLabel("비교할 버전").selectOption("2");
  await expect(dialog.getByTestId("compare-summary")).toHaveText("V2 → 현재 V3: 바뀐 항목 2개");
  await expect(row("estimated_minutes")).not.toHaveClass(/changed/);
});

test("카드 2: 정렬 기준·방향·보조 기준 글자 표시, 복합 필터·초기화, 새로고침 후 유지(URL)", async ({ page, seed }) => {
  const plan = await seed.plan();
  const t = (title: string, body: Record<string, unknown>) => seed.task(plan.id, { title, ...body });
  await t("가 회의 준비", { dueDate: "2026-12-05", priority: "high", tags: ["회의", "문서"] });
  await t("나 회의록", { dueDate: "2026-12-10", priority: "high", tags: ["회의"] });
  await t("다 자료 조사", { dueDate: "2026-12-10", priority: "low", tags: ["문서"] });
  await t("라 마감 없음", { priority: "high", tags: ["회의"] });
  const done = await t("마 끝난 회의", { dueDate: "2026-12-07", priority: "high", tags: ["회의"] });
  await seed.complete(done.id);

  await openDo(page, plan.id);
  const note = page.getByTestId("sort-description");
  await expect(note).toHaveText(
    "현재 정렬: 등록순 오름차순 (먼저 등록한 할 일부터) · 보조 기준: 등록 시각이 같으면 ID 순",
  );
  await page.getByLabel("정렬", { exact: true }).selectOption("due_date");
  await page.getByLabel("정렬 방향").selectOption("desc");
  await expect(note).toHaveText(
    "현재 정렬: 마감일 내림차순 (마감일이 늦은 날짜부터) · 보조 기준: 마감일 미지정은 방향과 관계없이 맨 뒤 · 값이 같으면 등록순(먼저 등록한 할 일부터), 그다음 ID 순",
  );
  // 같은 마감일(12-10)은 등록순, 마감 없음은 맨 뒤
  await expect.poll(() => rowTitles(page)).toEqual(["나 회의록", "다 자료 조사", "마 끝난 회의", "가 회의 준비", "라 마감 없음"]);

  // 검색 + 복합 필터: 검색 '회의' + 진행 중 + 높음 + 태그 '회의' + 마감 12-01~12-31 → 화면 = 같은 조건의 API 결과
  await page.getByLabel("할 일 검색").fill("회의");
  await page.getByLabel("상태 필터").selectOption("in_progress");
  await page.getByLabel("우선순위 필터").selectOption("high");
  await page.getByLabel("태그 필터").fill("회의");
  await page.getByLabel("마감일 시작").fill("2026-12-01");
  await page.getByLabel("마감일 끝").fill("2026-12-31");
  const api = await seed.get<{ items: { title: string }[] }>(
    `/plans/${plan.id}/tasks?q=${encodeURIComponent("회의")}&status=in_progress&priority=high&tag=${encodeURIComponent("회의")}&due_from=2026-12-01&due_to=2026-12-31&sort=due_date&dir=desc`,
  );
  expect(api.items.map((i) => i.title)).toEqual(["나 회의록", "가 회의 준비"]);
  await expect.poll(() => rowTitles(page)).toEqual(["나 회의록", "가 회의 준비"]);
  await expect(page.getByLabel("할 일 검색")).toHaveValue("회의");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.screenshot({ path: shot("card2-search-filter-sort"), fullPage: true, animations: "disabled" });

  // 새로고침해도 URL 쿼리로 계획·검색·필터·정렬이 그대로
  const url = new URL(page.url());
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    plan: plan.id,
    q: "회의",
    status: "in_progress",
    priority: "high",
    tag: "회의",
    due_from: "2026-12-01",
    due_to: "2026-12-31",
    sort: "due_date",
    dir: "desc",
  });
  await page.reload();
  await expect(page.getByLabel("대상 계획")).toHaveValue(plan.id);
  await expect(page.getByLabel("할 일 검색")).toHaveValue("회의");
  await expect(page.getByLabel("상태 필터")).toHaveValue("in_progress");
  await expect(page.getByLabel("우선순위 필터")).toHaveValue("high");
  await expect(page.getByLabel("태그 필터")).toHaveValue("회의");
  await expect(page.getByLabel("마감일 시작")).toHaveValue("2026-12-01");
  await expect(page.getByLabel("마감일 끝")).toHaveValue("2026-12-31");
  await expect(page.getByLabel("정렬", { exact: true })).toHaveValue("due_date");
  await expect(page.getByLabel("정렬 방향")).toHaveValue("desc");
  await expect.poll(() => rowTitles(page)).toEqual(["나 회의록", "가 회의 준비"]);

  // 검색어도 유지
  await page.getByLabel("할 일 검색").fill("회의록");
  await expect.poll(() => rowTitles(page)).toEqual(["나 회의록"]);
  await page.reload();
  await expect(page.getByLabel("할 일 검색")).toHaveValue("회의록");
  await expect.poll(() => rowTitles(page)).toEqual(["나 회의록"]);

  // 필터 초기화: 검색·필터는 비우고 정렬은 유지
  await page.getByRole("button", { name: "필터 초기화" }).click();
  await expect(page.getByLabel("할 일 검색")).toHaveValue("");
  await expect(page.getByLabel("상태 필터")).toHaveValue("");
  await expect(page.getByLabel("마감일 시작")).toHaveValue("");
  await expect(page.getByLabel("정렬", { exact: true })).toHaveValue("due_date");
  await expect.poll(() => rowTitles(page)).toHaveLength(5);
  await expect(page.getByRole("button", { name: "필터 초기화" })).toBeDisabled();
  const cleared = new URL(page.url()).searchParams;
  expect(["q", "status", "priority", "tag", "due_from", "due_to"].filter((k) => cleared.has(k))).toEqual([]);
});

test("카드 2: 할 일 생성·수정·완료·완료 취소·삭제 결과 화면(각 단계 화면 = DB = 서버 집계)", async ({ page, seed, db }) => {
  const plan = await seed.plan();
  await seed.task(plan.id, { title: "기존 할 일" });
  await openDo(page, plan.id);
  const strip = page.getByTestId("task-summary");
  const row = (title: string) => page.locator(".taskrow", { hasText: title });
  // 결과 화면은 대화상자를 닫은 목록 상태로 찍는다(수정 저장 뒤에는 상세가 열린 채 남는다).
  const snap = async (name: string) => {
    if (await page.getByRole("dialog").count()) await page.getByRole("dialog").getByLabel("닫기", { exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.screenshot({ path: shot(name), animations: "disabled" });
  };
  const dbRow = async () =>
    (await db.query("SELECT title, status, due_date, priority, tags, estimated_minutes, deleted_at FROM tasks WHERE plan_id = $1 AND title LIKE '보고서%'", [plan.id])).rows[0];

  // 생성
  await page.getByRole("button", { name: "할 일 추가" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("제목", { exact: true }).fill("보고서 초안");
  await form.getByLabel("마감일").fill("2026-12-12");
  await form.getByLabel("우선순위").selectOption("high");
  const tag = form.getByLabel("태그 (Enter 또는 쉼표로 추가)");
  await tag.fill("문서");
  await tag.press("Enter");
  await form.getByLabel("예상 시간 (분)").fill("60");
  await form.getByRole("button", { name: "할 일 저장" }).click();
  await expect(row("보고서 초안")).toContainText("마감 2026-12-12");
  await expect(row("보고서 초안").locator(".status")).toHaveText("진행 중");
  await expect(strip.locator('[data-metric="계획 수"]')).toHaveText("2개");
  expect(await dbRow()).toMatchObject({ title: "보고서 초안", status: "in_progress", due_date: "2026-12-12", priority: "high", tags: ["문서"], estimated_minutes: 60 });
  await snap("card2-crud-1-created");

  // 수정
  await page.locator(".taskopen", { hasText: "보고서 초안" }).click();
  await page.getByRole("dialog").getByLabel("제목", { exact: true }).fill("보고서 최종본");
  await page.getByRole("dialog").getByLabel("예상 시간 (분)").fill("90");
  await page.getByRole("dialog").getByRole("button", { name: "할 일 저장" }).click();
  await expect(row("보고서 최종본")).toContainText("예상 90분");
  await expect(row("보고서 초안")).toHaveCount(0);
  expect(await dbRow()).toMatchObject({ title: "보고서 최종본", estimated_minutes: 90 });
  await snap("card2-crud-2-edited");

  // 완료
  await page.getByRole("button", { name: "완료: 보고서 최종본" }).click();
  await expect(row("보고서 최종본").locator(".status")).toHaveText("완료");
  await expect(strip.locator('[data-metric="완료"]')).toHaveText("1개");
  expect(await dbRow()).toMatchObject({ status: "done" });
  await snap("card2-crud-3-completed");

  // 완료 취소
  await page.getByRole("button", { name: "완료 취소: 보고서 최종본" }).click();
  await expect(row("보고서 최종본").locator(".status")).toHaveText("진행 중");
  await expect(strip.locator('[data-metric="완료"]')).toHaveText("0개");
  expect(await dbRow()).toMatchObject({ status: "in_progress" });
  await snap("card2-crud-4-uncompleted");

  // 삭제(확인 대화상자 → 목록에서 사라지고 계획 수 2 → 1, DB는 소프트 삭제)
  await page.locator(".taskopen", { hasText: "보고서 최종본" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "삭제", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "삭제 확인" }).click();
  await expect(row("보고서 최종본")).toHaveCount(0);
  await expect(strip.locator('[data-metric="계획 수"]')).toHaveText("1개");
  expect((await dbRow()).deleted_at).not.toBeNull();
  await snap("card2-crud-5-deleted");
});

test("카드 2: 여러 태그 입력(추가·삭제)과 삭제 확인 대화상자", async ({ page, seed, db }) => {
  const plan = await seed.plan();
  await openDo(page, plan.id);
  await page.getByRole("button", { name: "할 일 추가" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("제목", { exact: true }).fill("태그 여러 개");
  const tagInput = dialog.getByLabel("태그 (Enter 또는 쉼표로 추가)");
  await tagInput.fill("회의");
  await tagInput.press("Enter");
  await tagInput.fill("문서, 검토,");
  await tagInput.fill("임시");
  await tagInput.press("Enter");
  const chips = dialog.getByRole("list", { name: "입력한 태그" }).getByRole("listitem");
  await expect(chips).toHaveText(["#회의", "#문서", "#검토", "#임시"]);
  await dialog.getByRole("button", { name: "태그 삭제: 임시" }).click();
  await tagInput.fill("회의"); // 중복은 한 번만
  await tagInput.press("Enter");
  await expect(chips).toHaveText(["#회의", "#문서", "#검토"]);
  await dialog.screenshot({ path: shot("card2-tag-input"), animations: "disabled" });
  await dialog.getByRole("button", { name: "할 일 저장" }).click();
  await expect(page.locator(".taskrow", { hasText: "태그 여러 개" })).toContainText("#회의 #문서 #검토");
  const saved = await db.query("SELECT id, tags FROM tasks WHERE plan_id = $1 AND title = '태그 여러 개'", [plan.id]);
  expect(saved.rows[0].tags).toEqual(["회의", "문서", "검토"]);

  // 수정 화면에서도 칩으로 보이고, 삭제 후 저장하면 반영
  await page.locator(".taskopen", { hasText: "태그 여러 개" }).click();
  const detail = page.getByRole("dialog");
  await detail.getByRole("button", { name: "태그 삭제: 문서" }).click();
  await detail.getByRole("button", { name: "할 일 저장" }).click();
  await expect(page.locator(".taskrow", { hasText: "태그 여러 개" })).toContainText("#회의 #검토");

  // 삭제 확인 대화상자: 취소하면 그대로, 확인하면 삭제
  await detail.getByRole("button", { name: "삭제", exact: true }).click();
  const confirm = page.getByRole("alertdialog", { name: "할 일 삭제" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("‘태그 여러 개’을(를) 삭제할까요?");
  await confirm.screenshot({ path: shot("card2-delete-confirm"), animations: "disabled" });
  await confirm.getByRole("button", { name: "취소" }).click();
  await expect(confirm).toHaveCount(0);
  const still = await db.query("SELECT deleted_at FROM tasks WHERE id = $1", [saved.rows[0].id]);
  expect(still.rows[0].deleted_at).toBeNull();
  await detail.getByRole("button", { name: "삭제", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "삭제 확인" }).click();
  await expect(page.locator(".taskrow", { hasText: "태그 여러 개" })).toHaveCount(0);
  const gone = await db.query("SELECT deleted_at FROM tasks WHERE id = $1", [saved.rows[0].id]);
  expect(gone.rows[0].deleted_at).not.toBeNull();
});

test("카드 3: 실행 기록 ↔ 할 일 양방향 이동", async ({ page, seed }) => {
  const plan = await seed.plan();
  const a = await seed.task(plan.id, { title: "보고서 쓰기" });
  const b = await seed.task(plan.id, { title: "자료 찾기" });
  const logA = await seed.log(a.id, { startedAt: "2026-12-08T00:00:00Z", endedAt: "2026-12-08T01:00:00Z" });
  const logB = await seed.log(b.id, {
    startedAt: "2026-12-08T02:00:00Z",
    endedAt: "2026-12-08T03:00:00Z",
    actualMinutes: 40,
    blockerReason: "자료 대기",
  });
  await openDo(page, plan.id);
  const list = page.locator(".planlogs");
  await expect(list.locator(".planlog")).toHaveCount(2);
  const itemB = list.locator(`[data-plan-log-id="${logB.id}"]`);
  await expect(itemB).toContainText("2026-12-08 11:00 ~ 2026-12-08 12:00 · 실제 40분");
  await expect(itemB).toContainText("직접 입력");
  await expect(itemB).toContainText("막힘: 자료 대기");
  await expect(itemB).toHaveAttribute("data-task-id", b.id);
  await page.screenshot({ path: shot("card3-log-list"), fullPage: true, animations: "disabled" });

  // 실행 기록 → 할 일
  await itemB.getByRole("button", { name: "할 일 열기: 자료 찾기" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("제목", { exact: true })).toHaveValue("자료 찾기");
  await expect(dialog.locator(`.logitem[data-log-id="${logB.id}"]`)).toBeVisible();
  expect(new URL(page.url()).searchParams.get("task")).toBe(b.id);
  await dialog.screenshot({ path: shot("card3-task-from-log"), animations: "disabled" });

  // 새로고침해도 같은 할 일이 열린다(URL)
  await page.reload();
  await expect(page.getByRole("dialog").getByLabel("제목", { exact: true })).toHaveValue("자료 찾기");

  // 할 일 → 실행 기록(목록의 해당 기록으로 이동·강조)
  await page.getByRole("dialog").locator(`.logitem[data-log-id="${logB.id}"]`).getByRole("button", { name: "목록에서 보기" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(itemB).toBeFocused();
  await expect(itemB).toHaveClass(/highlight/);
  await expect(list.locator(`[data-plan-log-id="${logA.id}"]`)).not.toHaveClass(/highlight/);
  expect(new URL(page.url()).searchParams.get("task")).toBeNull();
  await page.screenshot({ path: shot("card3-log-highlight"), animations: "disabled" });
});

test("카드 3: 완료 버튼 두 번 클릭 → 화면에서 완료 기록 1건과 완료 수 +1 확인", async ({ page, seed, db }) => {
  const plan = await seed.plan();
  const task = await seed.task(plan.id, { title: "두 번 누르기" });
  await seed.task(plan.id, { title: "다른 할 일" });
  await openDo(page, plan.id);
  const strip = page.getByTestId("task-summary");
  await expect(strip.locator('[data-metric="완료"]')).toHaveText("0개");
  await expect(strip.locator('[data-metric="계획 수"]')).toHaveText("2개");
  // 누르기 전: 할 일 상세의 유효 완료 기록 0건, 목록 위 서버 집계 완료 0개
  await page.locator(".taskopen", { hasText: "두 번 누르기" }).click();
  const before = page.getByRole("dialog").getByTestId("completion-records");
  await expect(before.locator('[data-count="active"]')).toHaveText("0건");
  await page.getByRole("dialog").screenshot({ path: shot("card3-completion-before-records"), animations: "disabled" });
  await page.getByRole("dialog").getByLabel("닫기", { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.screenshot({ path: shot("card3-completion-before-summary"), animations: "disabled" });

  await page.getByRole("button", { name: "완료: 두 번 누르기" }).dblclick();
  await expect(page.locator(".taskrow", { hasText: "두 번 누르기" }).locator(".status")).toHaveText("완료");
  await expect(strip.locator('[data-metric="완료"]')).toHaveText("1개");

  await page.locator(".taskopen", { hasText: "두 번 누르기" }).click();
  const records = page.getByRole("dialog").getByTestId("completion-records");
  await expect(records.locator('[data-count="active"]')).toHaveText("1건");
  await expect(records.locator('[data-count="cancelled"]')).toHaveText("0건");
  await page.getByRole("dialog").screenshot({ path: shot("card3-completion-after-records"), animations: "disabled" });

  // 화면 값 = DB 값 = 서버 집계
  const { rows } = await db.query("SELECT count(*)::int AS n FROM completion_records WHERE task_id = $1", [task.id]);
  expect(rows[0].n).toBe(1);
  const summary = await seed.get<{ completedCount: number }>(`/plans/${plan.id}/review-summary`);
  expect(summary.completedCount).toBe(1);
  await page.getByRole("dialog").getByLabel("닫기", { exact: true }).click();
  await page.screenshot({ path: shot("card3-completion-after-summary"), animations: "disabled" });
});
