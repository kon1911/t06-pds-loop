// pds-test 전용 연결 확인. 테스트 연결 문자열이 개발 DB를 가리키면 실행을 거부한다(값은 출력하지 않음).
import { runner } from "node-pg-migrate";
import { normalizeSslMode } from "../../apps/api/src/db.ts";

export const TEST_KEY = "TEST_DATABASE_URL";
export const testUrl = normalizeSslMode(process.env[TEST_KEY] ?? "");

/** 연결 문자열의 호스트만 비교한다. pooled 호스트의 -pooler 접미사는 제거. */
export function host(value: string | undefined) {
  if (!value) return "";
  try {
    return new URL(value).hostname.replace("-pooler", "");
  } catch {
    return "";
  }
}

export function assertTestDatabase() {
  if (!testUrl) throw new Error(`${TEST_KEY}가 비어 있습니다. pds-test direct 연결 문자열이 필요합니다.`);
  const testHost = host(testUrl);
  if (!testHost) throw new Error(`${TEST_KEY} 형식을 해석할 수 없습니다.`);
  if (host(process.env.TEST_DATABASE_URL_POOLED) && host(process.env.TEST_DATABASE_URL_POOLED) !== testHost)
    throw new Error("TEST_DATABASE_URL과 TEST_DATABASE_URL_POOLED가 서로 다른 엔드포인트를 가리킵니다.");
  for (const key of ["DATABASE_URL", "DATABASE_URL_POOLED"]) {
    if (host(process.env[key]) === testHost)
      throw new Error(`${TEST_KEY}가 ${key}와 같은 DB를 가리킵니다. pds-test 외에는 테스트를 실행하지 않습니다.`);
  }
}

export const migrate = (direction: "up" | "down") =>
  runner({
    databaseUrl: testUrl,
    dir: "db/migrations",
    migrationsTable: "pgmigrations",
    direction,
    count: Infinity,
    checkOrder: true,
    log: () => {},
  });

/**
 * 테스트 파일이 만든 계획과 그 하위 데이터(할 일·실행 기록·완료 기록·멱등성 키·회고·계획 버전)만 지운다.
 * 테이블 전체를 지우지 않으므로 다른 테스트 파일의 데이터에 영향을 주지 않는다.
 * plan_versions의 추가 전용 트리거는 같은 트랜잭션 안에서만 잠시 끄고 다시 켠다. pds-test가 아니면 실행하지 않는다.
 */
type PoolLike = { connect(): Promise<{ query(sql: string, params?: unknown[]): Promise<unknown>; release(): void }> };
export async function deleteOwnData(pool: PoolLike, planIds: string[]) {
  assertTestDatabase();
  if (planIds.length === 0) return;
  const client = await pool.connect();
  const tasksOf = "SELECT id FROM tasks WHERE plan_id = ANY($1::uuid[])";
  try {
    await client.query("BEGIN");
    await client.query("UPDATE plans SET source_review_id = NULL WHERE id = ANY($1::uuid[])", [planIds]);
    await client.query("UPDATE reviews SET applied_plan_id = NULL WHERE applied_plan_id = ANY($1::uuid[])", [planIds]);
    await client.query(`DELETE FROM idempotency_keys WHERE task_id IN (${tasksOf})`, [planIds]);
    await client.query(`DELETE FROM completion_records WHERE task_id IN (${tasksOf})`, [planIds]);
    await client.query(`DELETE FROM execution_logs WHERE task_id IN (${tasksOf})`, [planIds]);
    await client.query("DELETE FROM tasks WHERE plan_id = ANY($1::uuid[])", [planIds]);
    await client.query("DELETE FROM reviews WHERE plan_id = ANY($1::uuid[])", [planIds]);
    await client.query("ALTER TABLE plan_versions DISABLE TRIGGER USER");
    await client.query("DELETE FROM plan_versions WHERE plan_id = ANY($1::uuid[])", [planIds]);
    await client.query("ALTER TABLE plan_versions ENABLE TRIGGER USER");
    await client.query("DELETE FROM plans WHERE id = ANY($1::uuid[])", [planIds]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
