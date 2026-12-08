// 마이그레이션 실행: node --env-file-if-exists=.env scripts/migrate.ts <dev|test> [up|down]
// direct 연결(DATABASE_URL / TEST_DATABASE_URL)만 사용한다. pds-prod는 이 스크립트로 다루지 않는다.
// sslmode를 Neon 권장값(verify-full)으로 맞춰 pg 경고 없이 연결한다. 연결 문자열은 출력하지 않는다.
import { runner } from "node-pg-migrate";
import { connectionString } from "../apps/api/src/db.ts";

const [target, direction = "up"] = process.argv.slice(2);
if ((target !== "dev" && target !== "test") || (direction !== "up" && direction !== "down")) {
  console.error("사용법: scripts/migrate.ts <dev|test> [up|down]");
  process.exit(2);
}

const applied = await runner({
  databaseUrl: connectionString(target === "dev" ? "app" : "test", "direct"),
  dir: "db/migrations",
  migrationsTable: "pgmigrations",
  direction,
  count: direction === "down" ? 1 : Infinity,
  checkOrder: true,
  log: () => {},
});
console.log(
  applied.length
    ? `${target}: ${direction} ${applied.map((m) => m.name).join(", ")}`
    : `${target}: 적용할 마이그레이션 없음`,
);
