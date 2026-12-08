// pds-prod 조회 전용 점검: 테이블 목록, 적용된 마이그레이션 수·이름, 테이블별 행 수만 출력한다.
// 실행: node scripts/prod-check.ts  (PROD_DATABASE_URL을 이 창에서 임시로 넣은 뒤)
// 읽기 전용 트랜잭션(BEGIN READ ONLY) 안에서 SELECT만 실행하고 ROLLBACK으로 끝낸다. 데이터 값은 출력하지 않는다.
import pg from "pg";
import { normalizeSslMode } from "../apps/api/src/db.ts";
import { prodUrl } from "./prod-url.ts";

const EXPECTED_TABLES = [
  "completion_records",
  "execution_logs",
  "idempotency_keys",
  "pgmigrations",
  "plan_versions",
  "plans",
  "reviews",
  "tasks",
];

const client = new pg.Client({ connectionString: normalizeSslMode(prodUrl()), connectionTimeoutMillis: 15_000 });
await client.connect();
let ok = true;
try {
  await client.query("BEGIN READ ONLY");
  const tables = (
    await client.query<{ name: string }>(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1",
    )
  ).rows.map((r) => r.name);
  console.log(`테이블 ${tables.length}개: ${tables.join(", ")}`);
  const missing = EXPECTED_TABLES.filter((t) => !tables.includes(t));
  if (missing.length) {
    ok = false;
    console.log(`없는 테이블: ${missing.join(", ")}`);
  }

  if (tables.includes("pgmigrations")) {
    const migrations = (await client.query<{ name: string }>("SELECT name FROM pgmigrations ORDER BY run_on, id")).rows;
    console.log(`적용된 마이그레이션 ${migrations.length}개: ${migrations.map((m) => m.name).join(", ")}`);
    if (migrations.length !== 3) ok = false;
  }

  let total = 0;
  for (const t of tables.filter((n) => n !== "pgmigrations")) {
    // 테이블 이름은 information_schema에서 온 값이며, 식별자로 안전하게 감싼다.
    const { rows } = await client.query<{ n: string }>(`SELECT count(*)::text AS n FROM "${t.replaceAll('"', '""')}"`);
    const n = Number(rows[0].n);
    total += n;
    console.log(`  ${t}: ${n}행`);
  }
  console.log(`데이터 행 합계(pgmigrations 제외): ${total}행`);
  if (total !== 0) ok = false;
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
}
console.log(ok ? "결과: 정상(테이블 8개, 마이그레이션 3개, 데이터 0행)" : "결과: 확인 필요(위 항목 참고)");
process.exit(ok ? 0 : 1);
