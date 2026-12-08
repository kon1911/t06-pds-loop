// pds-dev, pds-test 연결 확인: 각 연결 문자열로 SELECT 1만 실행한다.
// 연결 문자열 값은 출력하지 않는다. 실패 시 오류 코드만 출력한다.
import { createPool } from "../apps/api/src/db.ts";

// 접미사 없음 = direct, _POOLED = pooled
const keys = [
  "DATABASE_URL",
  "DATABASE_URL_POOLED",
  "TEST_DATABASE_URL",
  "TEST_DATABASE_URL_POOLED",
];

let failed = 0;
for (const key of keys) {
  const url = process.env[key];
  if (!url) {
    console.log(`${key}: 비어 있음`);
    failed++;
    continue;
  }
  const pool = createPool(url, 1);
  try {
    const { rows } = await pool.query<{ ok: number }>("SELECT 1 AS ok");
    console.log(`${key}: ${rows[0].ok === 1 ? "OK" : "예상과 다른 응답"}`);
  } catch (e) {
    const err = e as { code?: string };
    console.log(`${key}: 실패 (code=${err.code ?? "알 수 없음"})`);
    failed++;
  } finally {
    await pool.end();
  }
}
process.exitCode = failed ? 1 : 0;
