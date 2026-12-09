// 화면 공통: 안내 문구(글자 단위), 탐색·테마·레이아웃, 키보드, 로딩·빈 상태·서버 오류·저장 실패.
import { readFileSync } from "node:fs";
import { expect, test, unique } from "./fixtures.ts";

/** CLAUDE.md에 적힌 안내 문구 원문(따옴표 안). */
function noticeFromClaudeMd() {
  const m = /"(지금은 로그인이 없어[^"]*)"/.exec(readFileSync("CLAUDE.md", "utf8"));
  if (!m) throw new Error("CLAUDE.md에서 안내 문구를 찾지 못했습니다.");
  return m[1];
}

test("첫 화면 안내 문구가 CLAUDE.md 문구와 글자 단위로 같다", async ({ page }) => {
  const expected = noticeFromClaudeMd();
  await page.goto("/");
  const notice = page.getByTestId("notice");
  await expect(notice).toBeVisible();
  const actual = (await notice.textContent()) ?? "";
  // 코드 포인트 배열로 비교해 공백·문장부호까지 같은지 본다.
  expect([...actual]).toEqual([...expected]);
  expect(actual.length).toBe(expected.length);
});

for (const width of [1440, 768, 390])
  test("탐색·테마·레이아웃 " + width, async ({ page, seed }) => {
    const plan = await seed.plan({ title: unique("레이아웃") });
    await seed.task(plan.id, { title: "레이아웃 확인용 할 일", dueDate: "2026-12-20", estimatedMinutes: 30 });
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await expect(page.getByTestId("notice")).toBeVisible();
    async function menu() {
      if (width <= 850) await page.getByRole("button", { name: "메뉴 열기" }).click();
    }
    for (const theme of ["light", "dark"]) {
      if (theme === "dark") {
        await menu();
        await page.getByRole("button", { name: "다크 모드", exact: true }).click();
        if (width <= 850) await page.getByRole("button", { name: "메뉴 닫기" }).click();
      }
      for (const [id, name] of [
        ["overview", "대시보드"],
        ["plan", "계획 관리"],
        ["do", "실행 기록"],
        ["see", "회고 분석"],
        ["export", "데이터 내보내기"],
      ]) {
        await menu();
        await page.locator('nav:visible a[href="#' + id + '"]').click();
        await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
        await expect(page.locator(".content")).toBeVisible();
        if (id === "overview" || id === "see") await page.getByLabel("대상 계획").selectOption(plan.id);
        if (id === "do") await page.getByLabel("대상 계획").selectOption(plan.id);
        await expect(page.getByRole("status").filter({ hasText: "불러오는 중" })).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect(
          await page.locator(".content").evaluate((el) => {
            const r = Array.from(el.children).map((c) => c.getBoundingClientRect());
            return r.every((a, i) =>
              r
                .slice(i + 1)
                .every(
                  (b) =>
                    a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1,
                ),
            );
          }),
        ).toBe(true);
        if (id === "overview") {
          await expect(page.getByTestId("summary")).toBeVisible();
          await page.screenshot({
            path: "e2e-artifacts/screenshots/overview-" + width + "-" + theme + ".png",
            animations: "disabled",
          });
        }
      }
    }
    expect(errors).toEqual([]);
  });

test("키보드: 본문으로 이동, Esc로 대화상자 닫기", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByText("본문으로 이동")).toBeFocused();
  await page.getByRole("button", { name: "빠른 계획 등록" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("로딩 상태와 서버 연결 실패 후 다시 시도", async ({ page }) => {
  // 로딩: 실제 서버 응답을 3초 늦춘다.
  await page.route("**/api/plans?*", async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "불러오는 중" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "불러오는 중" })).toHaveCount(0, { timeout: 20_000 });
  await page.unroute("**/api/plans?*");

  // 서버 연결 실패: 요청이 서버에 닿지 못하게 끊는다(실제 서버를 멈출 수 없으므로 네트워크 단에서 차단).
  await page.route("**/api/plans?*", (route) => route.abort("connectionrefused"));
  await page.reload();
  const alert = page.getByRole("alert").filter({ hasText: "불러오지 못했습니다" });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("서버에 연결할 수 없습니다");
  await page.unroute("**/api/plans?*");
  await alert.getByRole("button", { name: "다시 시도" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "대시보드", level: 1 })).toBeVisible();
});

test("빈 상태: 할 일이 없는 계획은 빈 목록과 0 집계를 서버 값으로 보여 준다", async ({ page, seed }) => {
  const plan = await seed.plan();
  await page.goto("/#do");
  await page.getByLabel("대상 계획").selectOption(plan.id);
  await expect(page.getByText("조건에 맞는 할 일이 없습니다.")).toBeVisible();
  await page.locator('nav:visible a[href="#see"]').click();
  await page.getByLabel("대상 계획").selectOption(plan.id);
  const summary = page.getByTestId("summary");
  for (const name of ["계획 수", "완료", "지연", "막힘"]) {
    await expect(summary.locator(`[data-metric="${name}"] strong`)).toHaveText("0개");
  }
  await expect(page.locator('[data-metric="차이"] strong')).toHaveText("0분");
  await expect(page.getByText("작성한 회고가 없습니다.")).toBeVisible();
});

test("저장 실패: 서버가 거부한 이유를 보여 주고 입력값을 유지한다", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "빠른 계획 등록" }).click();
  const title = unique("저장 실패");
  await page.getByLabel("제목", { exact: true }).fill(title);
  await page.getByLabel("시작일").fill("2026-12-10");
  await page.getByLabel("종료일").fill("2026-12-01");
  await page.getByRole("button", { name: "계획 저장" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("종료일은 시작일과 같거나 늦어야 합니다.");
  await expect(page.getByLabel("제목", { exact: true })).toHaveValue(title);
  await expect(page.getByLabel("시작일")).toHaveValue("2026-12-10");
});
