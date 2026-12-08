import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:4174", browserName: "chromium" },
  webServer: {
    command: "pnpm run dev --port 4174 --strictPort --bypass-lock",
    url: "http://127.0.0.1:4174",
    reuseExistingServer: true,
  },
});
