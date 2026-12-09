// 실제 API(pds-test)로 화면 흐름을 검증한다. 데이터는 각 테스트가 만들고 끝나면 지운다(fixtures.ts).
import type { Page } from "@playwright/test";
import { expect, test, unique } from "./fixtures.ts";

async function openDo(page: Page, planId: string) {
  await page.goto("/#do");
  await page.getByLabel("대상 계획").selectOption(planId);
}
const rowTitles = (page: Page) => page.locator(".tasklist .taskopen b").allTextContents();

test("계획: 생성 → 변경 사유 없이 수정 거부 → 수정(V2) → 새로고침 후 복원, DB에 저장", async ({ page, db }) => {
  const title = unique("계획");
  await page.goto("/#plan");
  await page.getByRole("button", { name: "새 계획 등록" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("제목", { exact: true }).fill(title);
  await dialog.getByLabel("시작일").fill("2026-12-01");
  await dialog.getByLabel("종료일").fill("2026-12-14");
  await dialog.getByLabel("우선순위").selectOption("high");
  await dialog.getByLabel("예상 시간 (분)").fill("0");
  await dialog.getByLabel("성공 기준").fill("주 3회 기록");
  await dialog.getByRole("button", { name: "계획 저장" }).click();
  await expect(dialog).toHaveCount(0);
  const card = page.getByRole("button", { name: new RegExp(title) });
  await expect(card).toContainText("2026-12-01 ~ 2026-12-14 · 우선순위 높음");
  await expect(card).toContainText("예상 0분");

  await card.click();
  await page.getByRole("button", { name: "계획 수정", exact: true }).click();
  await dialog.getByLabel("예상 시간 (분)").fill("90");
  await dialog.getByRole("button", { name: "수정 저장" }).click();
  await expect(dialog.getByRole("alert")).toContainText("변경 사유");
  await dialog.getByLabel("변경 사유 (필수)").fill("범위 조정");
  await dialog.getByRole("button", { name: "수정 저장" }).click();
  await expect(dialog.locator(".versions li")).toHaveCount(2);
  await expect(dialog.locator(".versions li").nth(0)).toContainText("V1");
  await expect(dialog.locator(".versions li").nth(1)).toContainText("V2");
  await expect(dialog.locator(".versions li").nth(1)).toContainText("범위 조정");

  // 새로고침 후 같은 값으로 복원(C35)
  // 열린 상세는 주소(open=계획 ID)로 유지되어 새로고침 후에도 다시 열린다(STEP 04).
  await page.reload();
  await expect(page).toHaveURL(/open=/);
  await expect(dialog).toContainText("2026-12-01 ~ 2026-12-14");
  await expect(dialog).toContainText("높음 · 90분");
  await expect(dialog).toContainText("주 3회 기록");
  await dialog.getByLabel("닫기", { exact: true }).click();
  await expect(page).not.toHaveURL(/open=/);
  await expect(page.getByRole("button", { name: new RegExp(title) })).toContainText("예상 90분");

  // 별도 DB 연결로 재조회(C34), 수정 전 V1 보존(C08)
  const { rows } = await db.query(
    `SELECT p.id, p.start_date, p.end_date, p.priority, p.success_criteria, p.estimated_minutes, p.current_version,
            (SELECT json_agg(v.snapshot->'estimated_minutes' ORDER BY v.version_no) FROM plan_versions v WHERE v.plan_id = p.id) AS history
       FROM plans p WHERE p.title = $1`,
    [title],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    start_date: "2026-12-01",
    end_date: "2026-12-14",
    priority: "high",
    success_criteria: "주 3회 기록",
    estimated_minutes: 90,
    current_version: 2,
    history: [0, 90],
  });
});

test("할 일: 생성·수정, 검색·필터·정렬이 서버 결과와 같다", async ({ page, seed, db }) => {
  const plan = await seed.plan();
  const other = await seed.plan();
  await seed.task(other.id, { title: "보고서 다른 계획" });
  await seed.task(plan.id, { title: "자료 조사", description: "보고서 참고", priority: "low", tags: ["리서치"], dueDate: "2026-12-05", estimatedMinutes: 30 });
  await seed.task(plan.id, { title: "회의 준비", priority: "medium", tags: ["회의"] });
  await openDo(page, plan.id);

  // 화면에서 생성(C09, C14~C17)
  await page.getByRole("button", { name: "할 일 추가" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("제목", { exact: true }).fill("보고서 초안");
  await dialog.getByLabel("마감일").fill("2026-12-10");
  await dialog.getByLabel("우선순위").selectOption("high");
  await dialog.getByLabel("태그 (Enter 또는 쉼표로 추가)").fill("글쓰기, 회의");
  await dialog.getByLabel("예상 시간 (분)").fill("60");
  await dialog.getByRole("button", { name: "할 일 저장" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".taskrow", { hasText: "보고서 초안" })).toContainText("마감 2026-12-10 · 우선순위 높음 · #글쓰기 #회의 · 예상 60분");

  // 수정(C10)
  await page.locator(".taskopen", { hasText: "보고서 초안" }).click();
  await dialog.getByLabel("제목", { exact: true }).fill("보고서 초안 v2");
  await dialog.getByRole("button", { name: "할 일 저장" }).click();
  await expect(page.locator(".toast")).toHaveText("할 일을 저장했습니다.");
  await dialog.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page.locator(".taskrow", { hasText: "보고서 초안 v2" })).toHaveCount(1);
  const saved = await db.query("SELECT due_date, tags, estimated_minutes FROM tasks WHERE plan_id = $1 AND title = $2", [plan.id, "보고서 초안 v2"]);
  expect(saved.rows[0]).toEqual({ due_date: "2026-12-10", tags: ["글쓰기", "회의"], estimated_minutes: 60 });

  // 검색(C18): 제목·설명, 다른 계획 제외
  await page.getByLabel("할 일 검색").fill("보고서");
  await expect.poll(() => rowTitles(page)).toEqual(["자료 조사", "보고서 초안 v2"]);
  await page.getByLabel("할 일 검색").fill("");
  // 필터(C19)
  await page.getByLabel("우선순위 필터").selectOption("high");
  await expect.poll(() => rowTitles(page)).toEqual(["보고서 초안 v2"]);
  await page.getByLabel("우선순위 필터").selectOption("");
  await page.getByLabel("태그 필터").fill("회의");
  await expect.poll(() => rowTitles(page)).toEqual(["회의 준비", "보고서 초안 v2"]);
  await page.getByLabel("태그 필터").fill("");
  // 정렬(C20): 화면 순서 = 같은 조건의 서버 응답 순서 = 기대 순서
  const cases: [string, string, string[]][] = [
    ["due_date", "asc", ["자료 조사", "보고서 초안 v2", "회의 준비"]],
    ["due_date", "desc", ["보고서 초안 v2", "자료 조사", "회의 준비"]],
    ["title", "asc", ["보고서 초안 v2", "자료 조사", "회의 준비"]],
    ["priority", "asc", ["보고서 초안 v2", "회의 준비", "자료 조사"]],
  ];
  for (const [sort, dir, expected] of cases) {
    await page.getByLabel("정렬", { exact: true }).selectOption(sort);
    await page.getByLabel("정렬 방향").selectOption(dir);
    await expect.poll(() => rowTitles(page), { message: sort + " " + dir }).toEqual(expected);
    const api = await seed.get<{ items: { title: string }[] }>(`/plans/${plan.id}/tasks?sort=${sort}&dir=${dir}`);
    expect(api.items.map((t) => t.title)).toEqual(expected);
  }
});

test("완료: 실패 후 재시도는 같은 키를 보내고 완료 기록은 1건, 회고 완료 수 +1, 완료 취소·삭제", async ({ page, seed, db }) => {
  const plan = await seed.plan();
  const task = await seed.task(plan.id, { title: "완료 대상", estimatedMinutes: 10 });
  await seed.task(plan.id, { title: "남는 할 일" });
  await openDo(page, plan.id);

  const keys: string[] = [];
  let failOnce = true;
  await page.route("**/api/tasks/*/complete", async (route) => {
    keys.push((await route.request().headerValue("idempotency-key")) ?? "");
    if (failOnce) {
      failOnce = false;
      await route.abort("connectionreset");
    } else await route.continue();
  });
  const button = page.getByRole("button", { name: "완료: 완료 대상" });
  await button.click();
  await expect(page.getByRole("alert")).toContainText("다시 누르면 같은 요청으로 재시도합니다");
  await button.click();
  await expect(page.locator(".taskrow", { hasText: "완료 대상" }).locator(".status")).toHaveText("완료");
  expect(keys).toHaveLength(2);
  expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(keys[1]).toBe(keys[0]);
  await page.unroute("**/api/tasks/*/complete");
  const records = await db.query("SELECT count(*)::int AS n FROM completion_records WHERE task_id = $1", [task.id]);
  expect(records.rows[0].n).toBe(1);

  // 같은 할 일에 완료를 다시 눌러도(이미 완료) 기록은 늘지 않는다: 지금 버튼은 "완료 취소"로 바뀌어 있다.
  await page.locator('nav:visible a[href="#see"]').click();
  await page.getByLabel("대상 계획").selectOption(plan.id);
  await expect(page.locator('[data-metric="완료"] strong')).toHaveText("1개");
  await expect(page.locator('[data-metric="계획 수"] strong')).toHaveText("2개");

  // 완료 취소(C12): 새 키, 상태·집계 되돌림
  await openDo(page, plan.id);
  await page.getByRole("button", { name: "완료 취소: 완료 대상" }).click();
  await expect(page.locator(".taskrow", { hasText: "완료 대상" }).locator(".status")).toHaveText("진행 중");
  await page.locator('nav:visible a[href="#see"]').click();
  await page.getByLabel("대상 계획").selectOption(plan.id);
  await expect(page.locator('[data-metric="완료"] strong')).toHaveText("0개");

  // 삭제(C13): 목록과 집계에서 빠진다
  await openDo(page, plan.id);
  await page.locator(".taskopen", { hasText: "완료 대상" }).click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await page.getByRole("button", { name: "삭제 확인" }).click();
  await expect(page.locator(".taskrow", { hasText: "완료 대상" })).toHaveCount(0);
  await page.locator('nav:visible a[href="#see"]').click();
  await page.getByLabel("대상 계획").selectOption(plan.id);
  await expect(page.locator('[data-metric="계획 수"] strong')).toHaveText("1개");
});

test("실행 기록: 서울 시각 입력 → UTC 저장, 자동 계산/직접 입력 표시, 400 이유, 되돌리기", async ({ page, seed, db, browser }) => {
  const plan = await seed.plan({ estimatedMinutes: 300 });
  const task = await seed.task(plan.id, { title: "실행 대상", estimatedMinutes: 120 });
  await openDo(page, plan.id);
  await page.locator(".taskopen", { hasText: "실행 대상" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "실행 기록 추가" }).click();
  const form = dialog.getByRole("form", { name: "실행 기록 추가" });
  await form.getByLabel("시작 (서울)").fill("2026-12-08T09:00");
  await form.getByLabel("종료 (서울)").fill("2026-12-08T10:30");
  await form.getByLabel("막힘 사유").fill("자료 대기");
  await form.getByRole("button", { name: "실행 기록 저장" }).click();

  const item = dialog.locator(".logitem");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("2026-12-08 09:00 ~ 2026-12-08 10:30 · 실제 90분");
  await expect(item.locator(".status")).toHaveText("자동 계산");
  await expect(item).toContainText("막힘: 자료 대기");
  // 저장은 UTC(C23·C24·C26)
  const detail = await seed.get<{ executionLogs: { startedAt: string; endedAt: string; actualMinutes: number; actualMinutesManual: boolean; blockerReason: string }[] }>(
    `/tasks/${task.id}`,
  );
  expect(detail.executionLogs[0]).toMatchObject({
    startedAt: "2026-12-08T00:00:00.000Z",
    endedAt: "2026-12-08T01:30:00.000Z",
    actualMinutes: 90,
    actualMinutesManual: false,
    blockerReason: "자료 대기",
  });

  // 상한 초과 → 서버 400 이유를 그대로 표시, 값과 표시는 그대로
  await item.getByRole("button", { name: "수정" }).click();
  const edit = dialog.getByRole("form", { name: "실행 기록 수정" });
  await expect(edit.getByLabel("실제 시간 (분)")).toHaveAttribute("placeholder", "자동 계산 (현재 90분)");
  await edit.getByLabel("실제 시간 (분)").fill("120");
  await edit.getByRole("button", { name: "실행 기록 저장" }).click();
  await expect(edit.getByRole("alert")).toContainText("120분");
  await expect(edit.getByRole("alert")).toContainText("90분");
  await expect(item.locator(".status")).toHaveText("자동 계산");

  // 직접 입력(쉬는 시간 제외) → "직접 입력" 표시(C25)
  await edit.getByLabel("실제 시간 (분)").fill("60");
  await edit.getByRole("button", { name: "실행 기록 저장" }).click();
  await expect(item).toContainText("실제 60분");
  await expect(item.locator(".status")).toHaveText("직접 입력");

  // 되돌리기 → 다시 자동 계산
  await item.getByRole("button", { name: "자동 계산으로 되돌리기" }).click();
  await expect(item).toContainText("실제 90분");
  await expect(item.locator(".status")).toHaveText("자동 계산");
  await expect(item.getByRole("button", { name: "자동 계산으로 되돌리기" })).toHaveCount(0);

  // 실행 기록을 저장해도 계획·할 일의 예상 시간은 그대로(C27)
  const after = await seed.get<{ estimatedMinutes: number; currentVersion: number }>(`/plans/${plan.id}`);
  expect(after).toMatchObject({ estimatedMinutes: 300, currentVersion: 1 });
  const taskAfter = await seed.get<{ estimatedMinutes: number }>(`/tasks/${task.id}`);
  expect(taskAfter.estimatedMinutes).toBe(120);

  // 별도 DB 연결로 재조회(C34)
  const { rows } = await db.query(
    "SELECT started_at, ended_at, actual_minutes, actual_minutes_manual, blocker_reason FROM execution_logs WHERE task_id = $1",
    [task.id],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].started_at.toISOString()).toBe("2026-12-08T00:00:00.000Z");
  expect(rows[0].ended_at.toISOString()).toBe("2026-12-08T01:30:00.000Z");
  expect(rows[0]).toMatchObject({ actual_minutes: 90, actual_minutes_manual: false, blocker_reason: "자료 대기" });

  // 새 브라우저(별도 컨텍스트)에서 열어도 같은 값·단위로 보인다(C35)
  const fresh = await browser.newContext({ timezoneId: "Europe/London" });
  const other = await fresh.newPage();
  await openDo(other, plan.id);
  await other.locator(".taskopen", { hasText: "실행 대상" }).click();
  await expect(other.locator(".logitem")).toContainText("2026-12-08 09:00 ~ 2026-12-08 10:30 · 실제 90분");
  await expect(other.locator(".logitem .status")).toHaveText("자동 계산");
  await expect(other.locator(".taskrow", { hasText: "실행 대상" })).toContainText("예상 120분 · 실제 90분 (기록 1건)");
  await fresh.close();
});

test("회고: 화면 숫자가 서버 집계 응답과 같고, 회고를 작성·수정한다", async ({ page, seed, db }) => {
  const plan = await seed.plan();
  const a = await seed.task(plan.id, { estimatedMinutes: 60, dueDate: "2026-01-01" });
  const b = await seed.task(plan.id, { estimatedMinutes: 30 });
  await seed.task(plan.id);
  await seed.log(a.id, { startedAt: "2026-12-08T00:00:00Z", endedAt: "2026-12-08T01:00:00Z", actualMinutes: 45, blockerReason: "대기" });
  await seed.log(a.id, { startedAt: "2026-12-08T02:00:00Z", endedAt: "2026-12-08T02:20:00Z", blockerReason: "대기 2" });
  await seed.log(b.id, { startedAt: "2026-12-08T03:00:00Z", endedAt: "2026-12-08T03:10:00Z" });
  await seed.complete(b.id);
  const summary = await seed.get<{
    taskCount: number;
    completedCount: number;
    lateCount: number;
    blockedCount: number;
    expectedMinutes: number;
    actualMinutes: number;
    differenceMinutes: number;
  }>(`/plans/${plan.id}/review-summary`);
  expect(summary).toMatchObject({ taskCount: 3, completedCount: 1, lateCount: 1, blockedCount: 1, expectedMinutes: 90, actualMinutes: 75, differenceMinutes: -15 });

  await page.goto("/#see");
  await page.getByLabel("대상 계획").selectOption(plan.id);
  const m = (name: string) => page.locator(`[data-metric="${name}"]`);
  await expect(m("계획 수").locator("strong")).toHaveText(summary.taskCount + "개");
  await expect(m("완료").locator("strong")).toHaveText(summary.completedCount + "개");
  await expect(m("지연").locator("strong")).toHaveText(summary.lateCount + "개");
  await expect(m("막힘").locator("strong")).toHaveText(summary.blockedCount + "개");
  await expect(m("예상 시간").locator("strong")).toHaveText(summary.expectedMinutes + "분");
  await expect(m("실제 시간").locator("strong")).toHaveText(summary.actualMinutes + "분");
  await expect(m("차이").locator("strong")).toHaveText(summary.differenceMinutes + "분");

  // 화면은 집계를 직접 계산하지 않는다: 서버 응답을 바꾸면 화면도 그 값을 그대로 보여 준다.
  await page.route(`**/api/plans/${plan.id}/review-summary`, (route) =>
    route.fulfill({ json: { ...summary, taskCount: 999, actualMinutes: 12345 } }),
  );
  await page.reload();
  await page.getByLabel("대상 계획").selectOption(plan.id);
  await expect(m("계획 수").locator("strong")).toHaveText("999개");
  await expect(m("실제 시간").locator("strong")).toHaveText("12345분");
  await page.unroute(`**/api/plans/${plan.id}/review-summary`);

  // 회고 작성·수정, 새로고침 후 유지
  await page.reload();
  await page.getByLabel("대상 계획").selectOption(plan.id);
  await page.getByRole("button", { name: "회고 작성" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("회고 기간 시작")).toHaveValue("2026-12-01");
  await dialog.getByLabel("잘한 점").fill("매일 기록");
  await dialog.getByLabel("다음 계획에 반영할 개선점").fill("검토 시간 따로 잡기");
  await dialog.getByRole("button", { name: "회고 저장" }).click();
  const review = page.locator(".reviewitem");
  await expect(review).toContainText("잘한 점: 매일 기록");
  await review.getByRole("button", { name: "수정" }).click();
  await dialog.getByLabel("막힘 원인").fill("자료 대기");
  await dialog.getByRole("button", { name: "회고 저장" }).click();
  await page.reload();
  await page.getByLabel("대상 계획").selectOption(plan.id);
  await expect(review).toContainText("막힘 원인: 자료 대기");
  await expect(review).toContainText("다음 계획에 반영할 개선점: 검토 시간 따로 잡기");
  // 별도 DB 연결로 재조회(C34)
  const saved = await db.query("SELECT period_start, went_well, blocker_note, improvement FROM reviews WHERE plan_id = $1", [plan.id]);
  expect(saved.rows).toEqual([
    { period_start: "2026-12-01", went_well: "매일 기록", blocker_note: "자료 대기", improvement: "검토 시간 따로 잡기" },
  ]);
});

test("스크립트 형태의 문자열은 실행되지 않고 텍스트로 보인다", async ({ page, seed }) => {
  const xss = ['<img src=x onerror="window.__xss=1">', "<script>window.__xss=1</script>"];
  const plan = await seed.plan({ title: unique("XSS") + " " + xss[0], successCriteria: xss[1] });
  await seed.task(plan.id, { title: xss[0], description: xss[1], tags: ["<b>t</b>"] });
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await page.goto("/");
  await page.getByLabel("대상 계획").selectOption(plan.id);
  await expect(page.locator(".hero h2")).toContainText(xss[0]);
  await expect(page.locator(".hero p")).toContainText(xss[1]);
  await openDo(page, plan.id);
  await expect(page.locator(".taskopen b")).toHaveText(xss[0]);
  await expect(page.locator(".taskopen small")).toContainText("#<b>t</b>");
  expect(await page.locator(".tasklist img, .hero img, .tasklist script").count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(dialogs).toEqual([]);
});

test("완료 버튼을 연속으로 두 번 눌러도 완료 기록은 1건이고 완료 수는 1만 는다", async ({ page, seed, db }) => {
  const plan = await seed.plan();
  const task = await seed.task(plan.id, { title: "두 번 누르기" });
  const before = await seed.get<{ completedCount: number }>(`/plans/${plan.id}/review-summary`);
  await openDo(page, plan.id);
  await page.getByRole("button", { name: "완료: 두 번 누르기" }).dblclick();
  await expect(page.locator(".taskrow", { hasText: "두 번 누르기" }).locator(".status")).toHaveText("완료");
  const records = await db.query("SELECT count(*)::int AS n FROM completion_records WHERE task_id = $1", [task.id]);
  expect(records.rows[0].n).toBe(1);
  const after = await seed.get<{ completedCount: number }>(`/plans/${plan.id}/review-summary`);
  expect(after.completedCount - before.completedCount).toBe(1);
});
