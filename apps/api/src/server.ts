// 로컬 개발용 API 서버. 실행: pnpm run dev:api (pds-dev, pooled 연결)
import { createApp } from "./app.ts";
import { connectionString, createPool } from "./db.ts";

const pool = createPool(connectionString("app", "pooled"));
const port = Number(process.env.API_PORT ?? process.env.PORT ?? 3000);
createApp(pool).listen(port, "127.0.0.1", () => {
  console.log(`[api] http://127.0.0.1:${port}/api`);
});
