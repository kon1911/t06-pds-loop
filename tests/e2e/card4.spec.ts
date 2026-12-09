// STEP 04 카드 4(C28~C33, C83) 화면 검증(pds-test). 데이터는 각 테스트가 만들고 끝나면 지운다(fixtures.ts).
// 증거 화면은 e2e-artifacts/cards/card4-*.png에 저장한다(docs/screenshots/로의 복사는 보고 단계에서 한다).
import type { Page } from "@playwright/test";
import { expect, test, unique } from "./fixtures.ts";

const shot = (name: string) => "e2e-artifacts/cards/" + name + ".png";
test.use({ locale: "ko-KR" });

const METRICS = [
  ["planned", "계획 수", "개"],
  ["completed", "완료", "개"],
  ["late", "지연", "개"],
  ["blocked", "막힘", "개"],
  ["expected", "예상 시간", "분"],
  ["actual", "실제 시간", "분"],
  ["difference", "차이", "분"],
] as const;
const signed = (n: number) => (n > 0 ? "+" + n : String(n));

type Summary = {
  taskCount: number;
  completedCount: number;
  lateCount: number;
  blockedCount: number;
  expectedMinutes: number;
  actualMinutes: number;
  differenceMinutes: number;
  completionRate: number;
};
const valueOf = (s: Summary, key: (typeof METRICS)[number][0]) =>
  ({
    planned: s.taskCount,
    completed: s.completedCount,
    late: s.lateCount,
    blocked: s.blockedCount,
    expected: s.expectedMinutes,
    actual: s.actualMinutes,
    difference: s.differenceMinutes,
  })[key];

const settled = (page: Page) => expect(page.getByRole("status").filter({ hasText: "불러오는 중" })).toHaveCount(0);

/** 지연·막힘·완료·실행 기록 없는 할 일(차이 음수)이 섞인 계획. 기록 시각은 서울 2026-12-08. */
async function seedPlan(seed: import("./fixtures.ts").Seeder, title: string) {
  const plan = await seed.plan({ title, startDate: "2026-12-01", endDate: "2026-12-07", estimatedMinutes: 240 });
  const a = await seed.task(plan.id, { title: "자료 조사", estimatedMinutes: 60, dueDate: "2026-12-03" });
  const b = await seed.task(plan.id, { title: "초안 작성", estimatedMinutes: 90 });
  const c = await seed.task(plan.id, { title: "검토 요청", estimatedMinutes: 30 });
  await seed.log(a.id, { startedAt: "2026-12-02T01:00:00Z", endedAt: "2026-12-02T02:30:00Z", blockerReason: "참고 자료 대기" });
  await seed.log(a.id, { startedAt: "2026-12-03T01:00:00Z", endedAt: "2026-12-03T01:20:00Z", blockerReason: "검토자 일정" });
  await seed.log(b.id, { startedAt: "2026-12-04T01:00:00Z", endedAt: "2026-12-04T02:00:00Z" });
  await seed.complete(b.id);
  return { plan, tasks: { a, b, c } };
}

test("카드 4: 지표 7개 정의·편차·차트, 지표 선택 → 근거 이동 → 새로고침 유지, 목록 합계 = 회고 값", async ({ page, seed }) => {
  const { plan } = await seedPlan(seed, unique("회고 근거"));
  const summary = await seed.get<Summary>(`/plans/${plan.id}/review-summary`);
  expect(summary).toMatchObject({ taskCount: 3, completedCount: 1, lateCount: 1, blockedCount: 1, expectedMinutes: 180, actualMinutes: 170, differenceMinutes: -10 });

  await page.setViewportSize({ width: 1280, height: 1700 });
  await page.goto(`/?plan=${plan.id}#see`);
  await settled(page);
  const tiles = page.getByTestId("summary");
  for (const [, name, unit] of METRICS) {
    await expect(tiles.locator(`[data-metric="${name}"] .def`)).toContainText(name + " = ");
  }
  await expect(tiles.locator('[data-metric="계획 수"] .def')).toHaveText("계획 수 = 이 계획에 속한 삭제되지 않은 할 일 수");
  await expect(page.getByTestId("deviation").locator("strong").first()).toHaveText("-10분");
  await expect(page.getByTestId("deviation")).toContainText("예상보다 10분 덜 걸렸습니다");
  await expect(page.getByTestId("completion-rate").locator("strong")).toHaveText(summary.completionRate + "%");
  await expect(page.getByTestId("status-breakdown").locator('[data-status="done"] b')).toHaveText("1개");
  await expect(page.getByTestId("status-breakdown").locator('[data-status="late"] b')).toHaveText("1개");
  await expect(page.getByTestId("status-breakdown").locator('[data-status="inProgress"] b')).toHaveText("1개");
  await expect(page.getByTestId("blockers").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByTestId("blockers")).toContainText("참고 자료 대기");
  await page.screenshot({ path: shot("card4-summary-charts"), fullPage: true, animations: "disabled" });

  // 지표 7개 각각: 선택 → 근거 → "목록 개수(또는 합계) = 회고 값", 값은 서버 집계와 같다
  for (const [key, name, unit] of METRICS) {
    await tiles.locator(`[data-metric="${name}"]`).click();
    await expect(page).toHaveURL(new RegExp(`metric=${key}`));
    const ev = page.getByTestId("evidence");
    await expect(ev.locator("#evidence-title")).toContainText("근거: " + name);
    const v = valueOf(summary, key);
    const text = (key === "difference" ? signed(v) : String(v)) + unit;
    await expect(ev.getByTestId("evidence-value")).toHaveText(text);
    await expect(ev.getByTestId("evidence-total")).toHaveText(text);
    await expect(ev.getByTestId("evidence-check")).toContainText("일치");
    if (unit === "개") await expect(ev.locator("tbody tr")).toHaveCount(v);
  }
  // 막힘 근거로 이동한 뒤 새로고침해도 같은 근거 화면이 유지된다
  await tiles.locator('[data-metric="막힘"]').click();
  await expect(page.getByTestId("evidence").locator("tbody tr")).toHaveCount(1);
  await page.reload();
  await settled(page);
  await expect(page).toHaveURL(/metric=blocked/);
  await expect(page.getByTestId("evidence").locator("#evidence-title")).toContainText("근거: 막힘");
  await expect(page.getByTestId("evidence").locator("tbody tr")).toContainText("자료 조사");
  await tiles.locator('[data-metric="실제 시간"]').click();
  await expect(page.getByTestId("evidence").locator("tbody tr")).toHaveCount(3);
  await page.getByTestId("evidence").scrollIntoViewIfNeeded();
  await page.screenshot({ path: shot("card4-evidence"), fullPage: true, animations: "disabled" });
});

test("카드 4: 기간별 회고는 겹치는 계획만 합치고, 기간·지표가 주소에 남는다", async ({ page, seed }) => {
  // 다른 데이터와 섞이지 않도록 먼 미래 기간을 쓴다.
  const inside = await seed.plan({ title: unique("기간 안"), startDate: "2032-05-03", endDate: "2032-05-09" });
  const edge = await seed.plan({ title: unique("경계"), startDate: "2032-04-20", endDate: "2032-05-01" });
  const outside = await seed.plan({ title: unique("기간 밖"), startDate: "2032-06-01", endDate: "2032-06-30" });
  await seed.task(inside.id, { estimatedMinutes: 40 });
  await seed.task(edge.id, { estimatedMinutes: 20 });
  await seed.task(outside.id, { estimatedMinutes: 999 });

  await page.goto(`/?plan=${inside.id}&scope=period&from=2032-05-01&to=2032-05-31&metric=expected#see`);
  await settled(page);
  const plans = page.getByTestId("period-plans");
  await expect(plans).toContainText("대상 계획 2개");
  await expect(plans).toContainText(inside.title);
  await expect(plans).toContainText(edge.title);
  await expect(plans).not.toContainText(outside.title);
  await expect(page.getByTestId("summary").locator('[data-metric="계획 수"] strong')).toHaveText("2개");
  await expect(page.getByTestId("summary").locator('[data-metric="계획 수"] .def')).toContainText("선택한 기간과 겹치는 계획들");
  await expect(page.getByTestId("evidence-total")).toHaveText("60분");
  await expect(page.getByTestId("evidence-value")).toHaveText("60분");

  await page.getByLabel("기간 끝").fill("2032-06-15");
  await expect(plans).toContainText("대상 계획 3개");
  await expect(page).toHaveURL(/to=2032-06-15/);
  await page.reload();
  await settled(page);
  await expect(page.getByLabel("기간 끝")).toHaveValue("2032-06-15");
  await expect(page.getByTestId("evidence-value")).toHaveText("1059분");
});

test("카드 4: 회고 작성(현재 집계 표시) → 다음 계획에 반영 → 새 계획에서 개선점 확인, 양방향 링크, 중복 반영 불가", async ({
  page,
  seed,
  db,
}) => {
  const { plan } = await seedPlan(seed, unique("반영 원본"));
  await page.setViewportSize({ width: 1280, height: 1300 });
  await page.goto(`/?plan=${plan.id}#see`);
  await settled(page);
  await page.getByRole("button", { name: "회고 작성" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("review-form-summary")).toContainText("계획 수 3개");
  await expect(dialog.getByTestId("review-form-summary")).toContainText("차이 -10분");
  await dialog.getByLabel("잘한 점").fill("E2E 잘한 점");
  await dialog.getByLabel("아쉬운 점").fill("E2E 아쉬운 점");
  await dialog.getByLabel("계획과 실제의 차이").fill("E2E 차이 메모");
  await dialog.getByLabel("막힘 원인").fill("E2E 막힘 원인");
  // 개선점을 비우면 저장되지 않는다(필수)
  await dialog.getByRole("button", { name: "회고 저장" }).click();
  await expect(dialog).toBeVisible();
  // 개선점은 한 줄 입력칸(최대 300자). 여러 줄을 붙여 넣어도 칸에는 한 줄만 들어간다.
  const improvementInput = dialog.getByLabel("다음 계획에 반영할 개선점");
  await expect(improvementInput).toHaveJSProperty("tagName", "INPUT");
  await expect(improvementInput).toHaveAttribute("type", "text");
  await expect(improvementInput).toHaveAttribute("maxlength", "300");
  await improvementInput.fill("E2E 개선점: 검토 시간을 먼저 잡는다");
  await dialog.getByRole("button", { name: "회고 저장" }).click();
  await expect(dialog).toHaveCount(0);

  const item = page.locator(".reviewitem");
  await item.getByRole("button", { name: "다음 계획에 반영" }).click();
  const apply = page.getByRole("dialog", { name: "다음 계획에 반영" });
  await expect(apply.getByTestId("apply-improvement")).toContainText("E2E 개선점: 검토 시간을 먼저 잡는다");
  await expect(apply.getByLabel("성공 기준")).toHaveValue("E2E 개선점: 검토 시간을 먼저 잡는다");
  await expect(apply.getByLabel("시작일")).toHaveValue("2026-12-08");
  await expect(apply.getByLabel("종료일")).toHaveValue("2026-12-14");
  // 검토하고 저장하기 전에는 아무것도 생기지 않는다
  const before = await db.query("SELECT count(*)::int AS n FROM plans WHERE source_review_id IS NOT NULL AND title LIKE $1", [plan.title + "%"]);
  expect(before.rows[0].n).toBe(0);
  const nextTitle = plan.title + " 다음";
  await apply.getByLabel("제목").fill(nextTitle);
  await apply.getByRole("button", { name: "새 계획 저장" }).click();

  // 새 계획 상세: 이전 회고에서 반영한 개선점과 원본 회고 링크
  const detail = page.getByRole("dialog", { name: nextTitle });
  await expect(detail.getByTestId("source-review")).toContainText("이전 회고에서 반영한 개선점");
  await expect(detail.getByTestId("source-review")).toContainText("E2E 개선점: 검토 시간을 먼저 잡는다");
  await expect(page).toHaveURL(/open=/);
  await page.reload();
  const reopened = page.getByRole("dialog", { name: nextTitle });
  await expect(reopened.getByTestId("source-review")).toContainText("E2E 개선점: 검토 시간을 먼저 잡는다");
  await expect(reopened.getByRole("list", { name: "버전 타임라인" }).getByRole("listitem")).toHaveCount(1);
  await expect(reopened.getByRole("list", { name: "버전 타임라인" })).toContainText("최초 등록");
  await settled(page);
  await page.getByRole("dialog").screenshot({ path: shot("card4-applied-plan"), animations: "disabled" });

  // DB: 양방향 연결
  const { rows } = await db.query(
    `SELECT p.id, p.source_review_id, r.id AS review_id, r.applied_plan_id
       FROM plans p JOIN reviews r ON r.id = p.source_review_id WHERE r.plan_id = $1`,
    [plan.id],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].applied_plan_id).toBe(rows[0].id);

  // 원본 회고로 이동 → 회고 쪽에 반영된 계획 링크, 반영 버튼은 더 없음(중복 반영 불가)
  await page.getByRole("dialog").getByRole("link", { name: /원본 회고 보기/ }).click();
  await settled(page);
  const review = page.locator(`#review-${rows[0].review_id}`);
  await expect(review).toHaveClass(/highlight/);
  await expect(review.getByTestId("applied-plan-link")).toContainText("반영된 계획: " + nextTitle);
  await expect(review.getByRole("button", { name: "다음 계획에 반영" })).toHaveCount(0);
  await page.screenshot({ path: shot("card4-review-applied"), animations: "disabled" });
  const again = await seed.request.post(`/api/reviews/${rows[0].review_id}/apply`, {
    data: { title: "x", startDate: "2026-12-08", endDate: "2026-12-14", estimatedMinutes: 0 },
  });
  expect(again.status()).toBe(409);
  await review.getByTestId("applied-plan-link").click();
  await expect(page.getByRole("dialog", { name: nextTitle })).toBeVisible();
});

test("카드 4: 규칙 이전에 저장된 여러 줄·긴 개선점은 반영할 때 거부하지 않고 한 줄·300자로 정리해 넘긴다", async ({ page, seed, db }) => {
  const plan = await seed.plan({ title: unique("이전 규칙") });
  // 새 규칙 전 데이터를 흉내 낸다(pds-test에 직접 저장). 화면·API로는 이제 만들 수 없다.
  const legacy = "  첫째 줄  \r\n\r\n둘째 줄\n" + "다".repeat(400);
  const { rows } = await db.query(
    "INSERT INTO reviews (plan_id, period_start, period_end, improvement) VALUES ($1, '2026-12-01', '2026-12-31', $2) RETURNING id",
    [plan.id, legacy],
  );
  const expected = ("첫째 줄 둘째 줄 " + "다".repeat(400)).slice(0, 300);

  await page.goto(`/?plan=${plan.id}#see`);
  await settled(page);
  await page.locator(".reviewitem").getByRole("button", { name: "다음 계획에 반영" }).click();
  const apply = page.getByRole("dialog", { name: "다음 계획에 반영" });
  await expect(apply.getByTestId("apply-improvement").locator("b")).toHaveText(expected);
  await expect(apply.getByTestId("apply-adjusted")).toBeVisible();
  await expect(apply.getByLabel("성공 기준")).toHaveValue(expected);
  await apply.getByRole("button", { name: "새 계획 저장" }).click();
  await expect(page.getByRole("dialog").getByTestId("source-review")).toBeVisible();

  const saved = await db.query(
    "SELECT p.success_criteria, r.improvement, r.applied_plan_id = p.id AS linked FROM reviews r JOIN plans p ON p.source_review_id = r.id WHERE r.id = $1",
    [rows[0].id],
  );
  expect(saved.rows).toEqual([{ success_criteria: expected, improvement: legacy, linked: true }]);
});
