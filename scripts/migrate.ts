// 마이그레이션 실행: node --env-file-if-exists=.env scripts/migrate.ts <dev|test> [up|down]
// 운영(pds-prod): node scripts/migrate.ts prod up  ← 사용자가 직접 실행(docs/reports/STEP02_B_DEPLOY.md)
// direct 연결만 사용한다. 연결 문자열은 출력하지 않는다.
// sslmode를 Neon 권장값(verify-full)으로 맞춰 pg 경고 없이 연결한다.
import { runner } from "node-pg-migrate";
import { connectionString, normalizeSslMode } from "../apps/api/src/db.ts";
import { prodUrl } from "./prod-url.ts";

const [target, direction = "up"] = process.argv.slice(2);
const valid =
  ((target === "dev" || target === "test") && (direction === "up" || direction === "down")) ||
  (target === "prod" && direction === "up"); // 운영은 적용(up)만 허용한다. 되돌리기(down)는 데이터 삭제가 될 수 있다.
if (!valid) {
  console.error("사용법: scripts/migrate.ts <dev|test> [up|down]  또는  scripts/migrate.ts prod up");
  process.exit(2);
}

const databaseUrl =
  target === "prod" ? normalizeSslMode(prodUrl()) : connectionString(target === "dev" ? "app" : "test", "direct");

const applied = await runner({
  databaseUrl,
  dir: "db/migrations",
  migrationsTable: "pgmigrations",
  direction,
  count: direction === "down" ? 1 : Infinity,
  checkOrder: true,
  log: () => {},
});
console.log(
  applied.length
    ? `${target}: ${direction} ${applied.length}개 적용 — ${applied.map((m) => m.name).join(", ")}`
    : `${target}: 적용할 마이그레이션 없음`,
);
