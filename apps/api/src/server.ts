// 로컬 실행용 API 서버. 실행: pnpm run dev:api (pds-dev, pooled 연결)
// E2E는 PDS_DB_TARGET=test로 실행해 pds-test(pooled)에 연결한다(playwright.config.ts).
import { createApp } from "./app.ts";
import { connectionString, createPool } from "./db.ts";

const target = process.env.PDS_DB_TARGET === "test" ? "test" : "app";
if (target === "test") {
  // 테스트 대상이 개발 DB와 같은 호스트면 실행하지 않는다(값은 출력하지 않음).
  const host = (key: string) => {
    try {
      return new URL(process.env[key] ?? "").hostname.replace("-pooler", "");
    } catch {
      return "";
    }
  };
  const testHost = host("TEST_DATABASE_URL_POOLED");
  if (!testHost || testHost === host("DATABASE_URL_POOLED") || testHost === host("DATABASE_URL")) {
    console.error("[api] PDS_DB_TARGET=test인데 TEST_DATABASE_URL_POOLED가 비었거나 개발 DB와 같습니다. 실행하지 않습니다.");
    process.exit(1);
  }
}
const pool = createPool(connectionString(target, "pooled"));
const port = Number(process.env.API_PORT ?? process.env.PORT ?? 3000);
createApp(pool).listen(port, "127.0.0.1", () => {
  console.log(`[api] http://127.0.0.1:${port}/api (${target === "test" ? "pds-test" : "pds-dev"})`);
});
