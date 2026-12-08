// 배포 후 점검(공개 URL, 조회만). 실행: $env:PROD_URL="https://<운영 주소>"; pnpm exec playwright test -c playwright.prod.config.ts
// .env를 읽지 않는다(운영 점검에는 비밀값이 필요 없다). 로컬 서버를 띄우지 않는다.
import { defineConfig } from "@playwright/test";

const PROD_URL = process.env.PROD_URL;
// 로컬 사전 점검(pds-test)용으로 http://127.0.0.1:포트도 허용한다.
if (!PROD_URL || !/^(https:\/\/|http:\/\/127\.0\.0\.1:)/.test(PROD_URL))
  throw new Error("PROD_URL(https://로 시작하는 운영 주소)을 지정하세요.");

export default defineConfig({
  testDir: "tests/prod",
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  outputDir: "test-results/prod",
  reporter: [["list"]],
  use: {
    baseURL: PROD_URL,
    browserName: "chromium",
    // 매 테스트가 쿠키·저장소가 비어 있는 새 브라우저 컨텍스트로 시작한다(시크릿 창과 같은 상태).
    storageState: { cookies: [], origins: [] },
    timezoneId: "America/Los_Angeles",
  },
});
