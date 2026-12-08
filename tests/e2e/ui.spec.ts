import { expect, test } from "@playwright/test";
const notice =
  "지금은 로그인이 없어 링크를 아는 사람은 누구나 볼 수 있습니다. 남이 봐도 괜찮은 내용만 넣으세요";
for (const width of [1440, 768, 390])
  test("탐색·테마·레이아웃 " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await expect(page.getByText(notice)).toBeVisible();
    async function menu() {
      if (width <= 850)
        await page.getByRole("button", { name: "메뉴 열기" }).click();
    }
    for (const theme of ["light", "dark"]) {
      if (theme === "dark") {
        await menu();
        await page
          .getByRole("button", { name: "다크 모드", exact: true })
          .click();
        if (width <= 850)
          await page.getByRole("button", { name: "메뉴 닫기" }).click();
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
        await expect(
          page.getByRole("heading", { name, exact: true, level: 1 }),
        ).toBeVisible();
        await expect(page.locator(".content")).toBeVisible();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        expect(
          await page.locator(".content").evaluate((el) => {
            const r = Array.from(el.children).map((c) =>
              c.getBoundingClientRect(),
            );
            return r.every((a, i) =>
              r
                .slice(i + 1)
                .every(
                  (b) =>
                    a.right <= b.left + 1 ||
                    b.right <= a.left + 1 ||
                    a.bottom <= b.top + 1 ||
                    b.bottom <= a.top + 1,
                ),
            );
          }),
        ).toBe(true);
        if (id === "overview") {
          await expect(page.locator(".metric")).toHaveCount(5);
          await page.screenshot({
            path:
              "e2e-artifacts/screenshots/overview-" +
              width +
              "-" +
              theme +
              ".png",
            animations: "disabled",
          });
        }
      }
    }
    expect(errors).toEqual([]);
  });
test("계획·실행·회고·삭제와 세션 격리", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (!["GET", "HEAD"].includes(r.method())) writes.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "빠른 계획 등록" }).click();
  await page.getByLabel("제목", { exact: true }).fill("QA 미리보기");
  await page.getByRole("button", { name: "미리보기 저장" }).click();
  await page.locator('nav a[href="#plan"]').click();
  await page.getByRole("button", { name: /QA 미리보기/ }).click();
  await expect(page.getByText("계획 수정 이력")).toBeVisible();
  await page.getByRole("button", { name: "계획 수정", exact: true }).click();
  await page.getByLabel("계획 목표").fill("검증용");
  await page.getByText("미리보기 저장").click();
  await page.getByRole("button", { name: /QA 미리보기/ }).click();
  await page.getByText("삭제", { exact: true }).click();
  await page.getByText("취소", { exact: true }).click();
  await page.getByText("삭제", { exact: true }).click();
  await page.getByText("삭제 확인", { exact: true }).click();
  await expect(page.getByRole("button", { name: /QA 미리보기/ })).toHaveCount(
    0,
  );
  await page.locator('nav a[href="#do"]').click();
  await page.getByLabel("할 일 검색").fill("피드백 반영");
  await page.getByRole("button", { name: /피드백 반영/ }).click();
  await page.getByLabel("실제 시간 (분)").fill("0");
  await page.getByText("미리보기 저장").click();
  await expect(page.getByText(/실제 0분/)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: /피드백 반영.*실제 미입력/ }),
  ).toBeVisible();
  await page.locator('nav a[href="#see"]').click();
  await page.getByLabel("집계 기간").selectOption("28");
  await page.getByText(/집계 근거 확인/).click();
  await expect(page.getByText(/할 일 날짜 기준/)).toBeVisible();
  expect(writes).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([
    "pds-theme",
  ]);
});
test("빈 상태·로딩·연결 실패·저장 실패·키보드", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByText("본문으로 이동")).toBeFocused();
  const scenario = page.getByLabel("미리보기 상태");
  await scenario.selectOption("empty");
  await expect(page.getByText("진행 중인 계획이 없습니다")).toBeVisible();
  await scenario.selectOption("loading");
  await expect(page.getByText("미리보기 데이터를 불러오는 중…")).toBeVisible();
  await scenario.selectOption("offline");
  await expect(page.getByRole("alert")).toContainText("서버 연결 실패");
  await page.getByText("미리보기 다시 연결").click();
  await expect(
    page.getByText("제품 리서치 스프린트", { exact: true }),
  ).toBeVisible();
  await scenario.selectOption("saveError");
  await page.getByText("빠른 계획 등록").click();
  await page.getByLabel("제목", { exact: true }).fill("QA 저장 실패");
  await page.getByText("미리보기 저장").click();
  await expect(page.getByRole("alert")).toContainText("저장에 실패");
  await expect(page.getByLabel("제목", { exact: true })).toHaveValue(
    "QA 저장 실패",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("계획별 회고 지표에서 근거로 이동한다", async ({ page }) => {
  await page.goto("/#see");
  await page.getByLabel("대상 계획").selectOption("share");
  await page.locator(".metric").filter({ hasText: "막힘" }).click();
  await expect(page.locator("summary")).toBeFocused();
  await expect(page.locator("summary")).toContainText("막힘 · 1건");
  await expect(page.locator("details .row")).toHaveCount(1);
  await expect(page.locator("details .row")).toContainText("검토 의견 대기");
  await page.getByRole("button", { name: "실제 0분", exact: true }).click();
  await expect(page.locator("summary")).toContainText("실제 시간 · 1건");
});
