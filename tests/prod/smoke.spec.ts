// 운영 공개 URL 점검. 운영 DB에 데이터를 만들지 않도록 GET/HEAD가 아닌 요청은 모두 막는다.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const SECRET_PATTERNS: [string, RegExp][] = [
  ["postgres 연결 문자열", /postgres(?:ql)?:\/\//i],
  ["환경변수 이름 DATABASE_URL", /DATABASE_URL/],
  ["Neon 비밀번호 접두사", /\bnpg_[A-Za-z0-9]{8,}/],
  // 긴 base64(소스맵 등)에서 역추적이 폭증하지 않도록 반복 없는 패턴만 쓴다.
  ["Neon 호스트", /\.neon\.tech/i],
  ["sslmode 매개변수", /sslmode=/i],
  ["VITE_ 환경변수", /VITE_/],
  ["개인 키", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

function noticeFromClaudeMd() {
  const m = /"(지금은 로그인이 없어[^"]*)"/.exec(readFileSync("CLAUDE.md", "utf8"));
  if (!m) throw new Error("CLAUDE.md에서 안내 문구를 찾지 못했습니다.");
  return m[1];
}

/** 쓰기 요청 차단 + 모든 응답 본문·콘솔 수집. */
async function guard(page: Page) {
  const blocked: string[] = [];
  const bodies: { url: string; text: string }[] = [];
  const consoleLines: string[] = [];
  await page.route("**/*", (route) => {
    const m = route.request().method();
    if (m === "GET" || m === "HEAD") return route.continue();
    blocked.push(m + " " + route.request().url());
    return route.abort("blockedbyclient");
  });
  page.on("response", async (r) => {
    try {
      const headers = Object.entries(r.headers())
        .map(([k, v]) => k + ": " + v)
        .join("\n");
      bodies.push({ url: r.url(), text: headers + "\n" + (await r.text()) });
    } catch {
      /* 본문이 없는 응답(리디렉트 등) */
    }
  });
  page.on("console", (msg) => consoleLines.push(msg.type() + ": " + msg.text()));
  page.on("pageerror", (e) => consoleLines.push("pageerror: " + e.message));
  return { blocked, bodies, consoleLines };
}

function findSecrets(texts: { where: string; text: string }[]) {
  const hits: string[] = [];
  for (const { where, text } of texts)
    for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) hits.push(`${name} @ ${where}`); // 값은 출력하지 않는다
  return hits;
}

test("로그인 없는 새 컨텍스트에서 운영 URL이 열리고 안내 문구가 CLAUDE.md와 글자 단위로 같다", async ({ page, baseURL }) => {
  await guard(page);
  const res = await page.goto("/");
  expect(res?.status()).toBe(200);
  // Vercel 배포 보호가 켜져 있으면 vercel.com 로그인으로 넘어간다.
  expect(new URL(page.url()).host).toBe(new URL(baseURL!).host);
  const notice = page.getByTestId("notice");
  await expect(notice).toBeVisible();
  const expected = noticeFromClaudeMd();
  const actual = (await notice.textContent()) ?? "";
  expect([...actual]).toEqual([...expected]);
});

test("/api/health가 DB 정상을 반환한다", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok", db: "ok" });
});

for (const path of ["/plan", "/see", "/some/deep/path", "/index.html"])
  test(`첫 화면이 아닌 경로 ${path}로 바로 열거나 새로고침해도 404가 나지 않는다`, async ({ page }) => {
    await guard(page);
    const first = await page.goto(path);
    expect(first?.status()).toBe(200);
    await expect(page.getByTestId("notice")).toBeVisible();
    const again = await page.reload();
    expect(again?.status()).toBe(200);
    await expect(page.getByTestId("notice")).toBeVisible();
  });

test("없는 API 경로는 404 JSON(화면 HTML이 아님)", async ({ request }) => {
  const res = await request.get("/api/does-not-exist");
  expect(res.status()).toBe(404);
  expect((await res.json()).error.code).toBe("not_found");
});

test("화면 전체를 둘러봐도 번들·네트워크 응답·콘솔에 연결 문자열이나 비밀값이 없고 쓰기 요청이 없다", async ({ page }) => {
  const { blocked, bodies, consoleLines } = await guard(page);
  await page.goto("/");
  await expect(page.getByTestId("notice")).toBeVisible();
  for (const id of ["overview", "plan", "do", "see", "export"]) {
    await page.goto("/#" + id);
    await page.waitForLoadState("networkidle");
  }
  // 번들 파일은 응답 수집과 별도로 직접 받아 한 번 더 확인한다.
  const assets = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>("script[src], link[href]")].map(
      (e) => (e as HTMLScriptElement).src || (e as HTMLLinkElement).href,
    ),
  );
  const assetTexts = [];
  for (const url of assets) assetTexts.push({ where: url, text: await (await page.request.get(url)).text() });
  expect(assets.length).toBeGreaterThan(0); // 운영은 assets/*.js, 로컬 사전 점검(개발 서버)은 main.tsx
  const hits = findSecrets([
    ...bodies.map((b) => ({ where: b.url, text: b.text })),
    ...assetTexts,
    { where: "console", text: consoleLines.join("\n") },
  ]);
  expect(hits).toEqual([]);
  expect(blocked).toEqual([]);
  expect(consoleLines.filter((l) => l.startsWith("error") || l.startsWith("pageerror"))).toEqual([]);
});

test("배포된 커밋 SHA가 기대값과 같다", async ({ page }) => {
  const expected = process.env.EXPECTED_SHA;
  test.skip(!expected, "EXPECTED_SHA가 없으면 건너뛴다");
  await guard(page);
  await page.goto("/");
  await expect(page.locator('meta[name="pds-commit"]')).toHaveAttribute("content", expected!);
});
