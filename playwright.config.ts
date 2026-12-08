// E2E: 실제 API(Express, pds-test) + Vite 개발 서버. 테스트 데이터는 각 테스트가 만들고 끝나면 지운다(tests/e2e/fixtures.ts).
import { defineConfig } from "@playwright/test";

try {
  process.loadEnvFile(".env"); // 비밀값은 출력하지 않는다
} catch {
  // .env가 없으면 아래 global-setup에서 테스트 DB 확인이 실패한다.
}
const API_PORT = "3101";
const WEB_PORT = "4174";
const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    browserName: "chromium",
    // 화면은 브라우저 시간대와 관계없이 서울 시각으로 입력·표시해야 하므로 일부러 다른 시간대로 실행한다.
    timezoneId: "America/Los_Angeles",
  },
  webServer: [
    {
      command: "node apps/api/src/server.ts",
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...env, PDS_DB_TARGET: "test", API_PORT },
    },
    {
      command: `pnpm run dev --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { ...env, API_PORT },
    },
  ],
});
