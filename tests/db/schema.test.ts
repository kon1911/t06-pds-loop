// pds-test 전용 스키마 테스트. 실행: pnpm run test:db (.env의 TEST_DATABASE_URL = pds-test direct 사용)
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runner } from "node-pg-migrate";
import { createPool, pg } from "../../apps/api/src/db.ts";

const TEST_KEY = "TEST_DATABASE_URL";
const url = process.env[TEST_KEY] ?? "";

/** 연결 문자열의 호스트만 비교한다(값은 출력하지 않음). pooled 호스트의 -pooler 접미사는 제거. */
function host(value: string | undefined) {
  if (!value) return "";
  try {
    return new URL(value).hostname.replace("-pooler", "");
  } catch {
    return "";
  }
}

function assertTestDatabase() {
  if (!url) throw new Error(`${TEST_KEY}가 비어 있습니다. pds-test direct 연결 문자열이 필요합니다.`);
  const testHost = host(url);
  if (!testHost) throw new Error(`${TEST_KEY} 형식을 해석할 수 없습니다.`);
  if (host(process.env.TEST_DATABASE_URL_POOLED) && host(process.env.TEST_DATABASE_URL_POOLED) !== testHost)
    throw new Error("TEST_DATABASE_URL과 TEST_DATABASE_URL_POOLED가 서로 다른 엔드포인트를 가리킵니다.");
  for (const key of ["DATABASE_URL", "DATABASE_URL_POOLED"]) {
    if (host(process.env[key]) === testHost)
      throw new Error(`${TEST_KEY}가 ${key}와 같은 DB를 가리킵니다. pds-test 외에는 테스트를 실행하지 않습니다.`);
  }
}

const migrate = (direction: "up" | "down") =>
  runner({
    databaseUrl: url,
    dir: "db/migrations",
    migrationsTable: "pgmigrations",
    direction,
    count: Infinity,
    checkOrder: true,
    log: () => {},
  });

const contract = JSON.parse(readFileSync("contracts/pds-schema-v2.json", "utf8")) as {
  tables: Record<
    string,
    {
      columns: Record<string, { type: string; nullable: boolean; default?: string }>;
      foreignKeys: Record<string, string>;
      unique: string[][];
      triggers: string[];
    }
  >;
};
const contractTables = Object.keys(contract.tables).sort();

let pool: pg.Pool;

async function userTables() {
  const { rows } = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'pgmigrations'
     ORDER BY table_name`,
  );
  return rows.map((r) => r.table_name);
}

beforeAll(async () => {
  assertTestDatabase();
  pool = createPool(url, 2);
}, 60_000);

afterAll(async () => {
  await pool?.end();
});

describe("마이그레이션 up → down → up", () => {
  it("up 후 계약의 테이블이 모두 생긴다", async () => {
    await migrate("up");
    expect(await userTables()).toEqual(contractTables);
  }, 120_000);
  it("down 후 테이블이 모두 사라진다", async () => {
    await migrate("down");
    expect(await userTables()).toEqual([]);
  }, 120_000);
  it("다시 up 하면 같은 테이블이 생긴다", async () => {
    await migrate("up");
    expect(await userTables()).toEqual(contractTables);
  }, 120_000);
});

describe("information_schema와 계약 파일 비교", () => {
  it("컬럼 이름·타입·NULL 여부·기본값이 계약과 같다", async () => {
    const { rows } = await pool.query<{
      table_name: string;
      column_name: string;
      udt_name: string;
      is_nullable: "YES" | "NO";
      column_default: string | null;
    }>(
      `SELECT table_name, column_name, udt_name, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name <> 'pgmigrations'`,
    );
    const actual: Record<string, Record<string, unknown>> = {};
    for (const r of rows) {
      (actual[r.table_name] ??= {})[r.column_name] = {
        type: r.udt_name,
        nullable: r.is_nullable === "YES",
        default: r.column_default,
      };
    }
    const problems: string[] = [];
    for (const [table, spec] of Object.entries(contract.tables)) {
      const cols = actual[table] ?? {};
      const extra = Object.keys(cols).filter((c) => !(c in spec.columns));
      if (extra.length) problems.push(`${table}: 계약에 없는 컬럼 ${extra.join(", ")}`);
      for (const [name, want] of Object.entries(spec.columns)) {
        const got = cols[name] as { type: string; nullable: boolean; default: string | null } | undefined;
        if (!got) {
          problems.push(`${table}.${name}: DB에 없음`);
          continue;
        }
        if (got.type !== want.type) problems.push(`${table}.${name}: 타입 ${got.type} ≠ ${want.type}`);
        if (got.nullable !== want.nullable) problems.push(`${table}.${name}: NULL 허용 ${got.nullable} ≠ ${want.nullable}`);
        if (want.default === undefined ? got.default !== null : !got.default?.startsWith(want.default))
          problems.push(`${table}.${name}: 기본값 ${got.default} ≠ ${want.default ?? "없음"}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("FK·UNIQUE·트리거가 계약과 같다", async () => {
    const fks = await pool.query<{ table_name: string; column_name: string; target: string }>(
      `SELECT c.conrelid::regclass::text AS table_name, a.attname AS column_name,
              c.confrelid::regclass::text || '.' || fa.attname AS target
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       JOIN pg_attribute fa ON fa.attrelid = c.confrelid AND fa.attnum = c.confkey[1]
       WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`,
    );
    const uniques = await pool.query<{ table_name: string; cols: string[] }>(
      `SELECT c.conrelid::regclass::text AS table_name,
              array_agg(a.attname::text ORDER BY k.ord) AS cols -- name[]은 node-pg가 배열로 파싱하지 않으므로 text[]로
       FROM pg_constraint c
       CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
       WHERE c.contype = 'u' AND c.connamespace = 'public'::regnamespace
       GROUP BY c.oid, c.conrelid`,
    );
    const triggers = await pool.query<{ table_name: string; name: string }>(
      `SELECT t.tgrelid::regclass::text AS table_name, t.tgname AS name
       FROM pg_trigger t JOIN pg_class r ON r.oid = t.tgrelid
       WHERE NOT t.tgisinternal AND r.relnamespace = 'public'::regnamespace`,
    );
    for (const [table, spec] of Object.entries(contract.tables)) {
      const gotFk = Object.fromEntries(
        fks.rows.filter((r) => r.table_name === table).map((r) => [r.column_name, r.target]),
      );
      expect(gotFk, `${table} FK`).toEqual(spec.foreignKeys);
      const gotUnique = uniques.rows
        .filter((r) => r.table_name === table)
        .map((r) => r.cols.join(","))
        .sort();
      expect(gotUnique, `${table} UNIQUE`).toEqual(spec.unique.map((u) => u.join(",")).sort());
      const gotTriggers = triggers.rows
        .filter((r) => r.table_name === table)
        .map((r) => r.name)
        .sort();
      expect(gotTriggers, `${table} 트리거`).toEqual([...spec.triggers].sort());
    }
  });
});

describe("제약 조건 (트랜잭션 안에서 실행 후 ROLLBACK)", () => {
  let client: pg.PoolClient;
  let planId: string;
  let taskId: string;
  let step = 0;

  /** SAVEPOINT 안에서 실행해 지정한 SQLSTATE로 거부되는지 확인한다. */
  async function rejects(sql: string, params: unknown[], code: string) {
    const sp = `sp_${++step}`;
    await client.query(`SAVEPOINT ${sp}`);
    let caught: { code?: string } | undefined;
    try {
      await client.query(sql, params);
    } catch (e) {
      caught = e as { code?: string };
    }
    await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
    expect(caught?.code, sql).toBe(code);
  }

  beforeAll(async () => {
    client = await pool.connect();
    await client.query("BEGIN");
    planId = (
      await client.query<{ id: string }>(
        `INSERT INTO plans (title, start_date, end_date, estimated_minutes)
         VALUES ('테스트 계획', '2026-12-01', '2026-12-31', 0) RETURNING id`,
      )
    ).rows[0].id;
    taskId = (
      await client.query<{ id: string }>(
        `INSERT INTO tasks (plan_id, title) VALUES ($1, '테스트 할 일') RETURNING id`,
        [planId],
      )
    ).rows[0].id;
  });

  afterAll(async () => {
    await client?.query("ROLLBACK");
    client?.release();
  });

  it("DATE 2026-12-31이 문자열 그대로 돌아온다", async () => {
    const { rows } = await client.query<{ end_date: unknown }>(
      "SELECT end_date FROM plans WHERE id = $1",
      [planId],
    );
    expect(rows[0].end_date).toBe("2026-12-31");
    expect(typeof rows[0].end_date).toBe("string");
  });

  it("역전된 계획 기간을 거부한다", () =>
    rejects(
      `INSERT INTO plans (title, start_date, end_date, estimated_minutes) VALUES ('x', '2026-12-31', '2026-12-30', 0)`,
      [],
      "23514",
    ));

  it("음수 예상 시간을 거부한다", async () => {
    await rejects(
      `INSERT INTO plans (title, start_date, end_date, estimated_minutes) VALUES ('x', '2026-12-01', '2026-12-01', -1)`,
      [],
      "23514",
    );
    await rejects(`INSERT INTO tasks (plan_id, title, estimated_minutes) VALUES ($1, 'x', -5)`, [planId], "23514");
  });

  it("종료가 시작보다 이르거나 같은 실행 기록을 거부한다", async () => {
    await rejects(
      `INSERT INTO execution_logs (task_id, started_at, ended_at, actual_minutes)
       VALUES ($1, '2026-12-08T10:00:00Z', '2026-12-08T09:00:00Z', 0)`,
      [taskId],
      "23514",
    );
    await rejects(
      `INSERT INTO execution_logs (task_id, started_at, ended_at, actual_minutes)
       VALUES ($1, '2026-12-08T10:00:00Z', '2026-12-08T10:00:00Z', 0)`,
      [taskId],
      "23514",
    );
  });

  describe("actual_minutes: 0 ≤ 값 ≤ 종료 − 시작(분, 내림), 비우면 자동 계산", () => {
    // 10:00:00 ~ 10:30:59 → 종료 − 시작 = 30분(내림)
    const insert = (minutes: string) =>
      `INSERT INTO execution_logs (task_id, started_at, ended_at, actual_minutes)
       VALUES ($1, '2026-12-08T10:00:00+09:00', '2026-12-08T10:30:59+09:00', ${minutes}) RETURNING actual_minutes`;

    it("종료 − 시작보다 큰 값을 거부한다(내림 경계 31분 포함)", async () => {
      await rejects(insert("45"), [taskId], "23514");
      await rejects(insert("31"), [taskId], "23514");
    });

    it("음수를 거부한다", () => rejects(insert("-1"), [taskId], "23514"));

    it("종료 − 시작과 같은 값, 더 작은 값(쉬는 시간 제외), 0을 받는다", async () => {
      for (const m of [30, 20, 0]) {
        const { rows } = await client.query<{ actual_minutes: number }>(insert(String(m)), [taskId]);
        expect(rows[0].actual_minutes).toBe(m);
      }
    });

    it("NULL로 보내면 종료 − 시작으로 채운다", async () => {
      const { rows } = await client.query<{ actual_minutes: number }>(insert("NULL"), [taskId]);
      expect(rows[0].actual_minutes).toBe(30);
    });

    it("컬럼을 생략해도 종료 − 시작으로 채운다", async () => {
      const { rows } = await client.query<{ actual_minutes: number }>(
        `INSERT INTO execution_logs (task_id, started_at, ended_at)
         VALUES ($1, '2026-12-08T01:00:00Z', '2026-12-08T02:15:30Z') RETURNING actual_minutes`,
        [taskId],
      );
      expect(rows[0].actual_minutes).toBe(75);
    });

    it("값을 비워도 종료가 시작보다 이르면 거부한다", () =>
      rejects(
        `INSERT INTO execution_logs (task_id, started_at, ended_at)
         VALUES ($1, '2026-12-08T10:00:00Z', '2026-12-08T09:00:00Z')`,
        [taskId],
        "23514",
      ));

    it("UPDATE로 종료 시각을 당겨 기록 시간이 상한을 넘으면 거부하고, NULL로 바꾸면 다시 계산한다", async () => {
      const id = (await client.query<{ id: string }>(
        `INSERT INTO execution_logs (task_id, started_at, ended_at, actual_minutes)
         VALUES ($1, '2026-12-08T10:00:00Z', '2026-12-08T11:00:00Z', 50) RETURNING id`,
        [taskId],
      )).rows[0].id;
      await rejects(`UPDATE execution_logs SET ended_at = '2026-12-08T10:40:00Z' WHERE id = $1`, [id], "23514");
      const { rows } = await client.query<{ actual_minutes: number }>(
        `UPDATE execution_logs SET ended_at = '2026-12-08T10:40:00Z', actual_minutes = NULL WHERE id = $1
         RETURNING actual_minutes`,
        [id],
      );
      expect(rows[0].actual_minutes).toBe(40);
    });

    describe("UPDATE 동작", () => {
      // 10:00 ~ 11:00 → 상한 60분, 사용자가 직접 넣은 값 50분
      const insertLog = async (minutes: number | null) =>
        (
          await client.query<{ id: string }>(
            `INSERT INTO execution_logs (task_id, started_at, ended_at, actual_minutes, memo)
             VALUES ($1, '2026-12-08T10:00:00Z', '2026-12-08T11:00:00Z', $2, '처음 메모') RETURNING id`,
            [taskId, minutes],
          )
        ).rows[0].id;
      const minutesOf = async (id: string) =>
        (
          await client.query<{ actual_minutes: number }>(
            "SELECT actual_minutes FROM execution_logs WHERE id = $1",
            [id],
          )
        ).rows[0].actual_minutes;

      it("① UPDATE에서 actual_minutes를 NULL로 보내면 종료 − 시작으로 다시 채운다", async () => {
        const id = await insertLog(50);
        const { rows } = await client.query<{ actual_minutes: number }>(
          "UPDATE execution_logs SET actual_minutes = NULL WHERE id = $1 RETURNING actual_minutes",
          [id],
        );
        expect(rows[0].actual_minutes).toBe(60);
      });

      it("② 메모만 수정하면 직접 넣은 값(50분)을 그대로 유지한다", async () => {
        const id = await insertLog(50);
        await client.query("UPDATE execution_logs SET memo = '메모 수정' WHERE id = $1", [id]);
        expect(await minutesOf(id)).toBe(50);
      });

      it("② 시각을 바꿔도 새 상한 안이면 직접 넣은 값을 다시 계산하지 않는다", async () => {
        const id = await insertLog(50);
        await client.query(
          "UPDATE execution_logs SET ended_at = '2026-12-08T12:00:00Z' WHERE id = $1",
          [id],
        );
        expect(await minutesOf(id)).toBe(50);
      });

      it("③ 시작·종료 시각을 바꿔 기존 값(50분)이 새 상한을 넘으면 CHECK로 거부한다", async () => {
        const id = await insertLog(50);
        await rejects(
          "UPDATE execution_logs SET started_at = '2026-12-08T10:30:00Z' WHERE id = $1",
          [id],
          "23514",
        );
        await rejects(
          "UPDATE execution_logs SET ended_at = '2026-12-08T10:40:00Z' WHERE id = $1",
          [id],
          "23514",
        );
        expect(await minutesOf(id)).toBe(50);
      });
    });

    describe("actual_minutes_manual: 자동 계산과 직접 입력 구분", () => {
      type Row = { actual_minutes: number; actual_minutes_manual: boolean };
      // 10:00 ~ 11:00 → 상한 60분
      const create = async (minutes: number | null) =>
        (
          await client.query<{ id: string } & Row>(
            `INSERT INTO execution_logs (task_id, started_at, ended_at, actual_minutes)
             VALUES ($1, '2026-12-08T10:00:00Z', '2026-12-08T11:00:00Z', $2)
             RETURNING id, actual_minutes, actual_minutes_manual`,
            [taskId, minutes],
          )
        ).rows[0];
      const update = async (id: string, set: string) =>
        (
          await client.query<Row>(
            `UPDATE execution_logs SET ${set} WHERE id = $1 RETURNING actual_minutes, actual_minutes_manual`,
            [id],
          )
        ).rows[0];

      it("생성할 때 값을 보내면 직접 입력, 비우면 자동 계산으로 표시한다", async () => {
        expect(await create(50)).toMatchObject({ actual_minutes: 50, actual_minutes_manual: true });
        expect(await create(null)).toMatchObject({ actual_minutes: 60, actual_minutes_manual: false });
      });

      it("자동 계산 기록의 시각을 고치면 다시 계산한다", async () => {
        const { id } = await create(null);
        expect(await update(id, "ended_at = '2026-12-08T10:40:00Z'")).toEqual({
          actual_minutes: 40,
          actual_minutes_manual: false,
        });
        expect(await update(id, "ended_at = '2026-12-08T12:30:00Z'")).toEqual({
          actual_minutes: 150,
          actual_minutes_manual: false,
        });
      });

      it("직접 입력 기록의 시각을 고치면 값을 유지한다", async () => {
        const { id } = await create(50);
        expect(await update(id, "ended_at = '2026-12-08T12:30:00Z'")).toEqual({
          actual_minutes: 50,
          actual_minutes_manual: true,
        });
      });

      it("직접 입력값이 새 상한을 넘으면 거부한다(API는 400으로 응답, STEP 02-2)", async () => {
        const { id } = await create(50);
        await rejects("UPDATE execution_logs SET ended_at = '2026-12-08T10:40:00Z' WHERE id = $1", [id], "23514");
        expect(await update(id, "memo = memo")).toEqual({ actual_minutes: 50, actual_minutes_manual: true });
      });

      it("자동 계산으로 되돌리면 다시 계산한다(manual = false 또는 값 NULL)", async () => {
        const a = await create(50);
        expect(await update(a.id, "actual_minutes_manual = false")).toEqual({
          actual_minutes: 60,
          actual_minutes_manual: false,
        });
        const b = await create(50);
        expect(await update(b.id, "actual_minutes_manual = false, actual_minutes = NULL")).toEqual({
          actual_minutes: 60,
          actual_minutes_manual: false,
        });
      });

      it("자동 계산 기록에 값을 직접 넣으면 직접 입력으로 바뀐다", async () => {
        const { id } = await create(null);
        expect(await update(id, "actual_minutes = 45")).toEqual({
          actual_minutes: 45,
          actual_minutes_manual: true,
        });
      });
    });
  });

  it("존재하지 않는 FK를 거부한다", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    await rejects(`INSERT INTO tasks (plan_id, title) VALUES ($1, 'x')`, [missing], "23503");
    await rejects(
      `INSERT INTO execution_logs (task_id, started_at, ended_at, actual_minutes)
       VALUES ($1, '2026-12-08T10:00:00Z', '2026-12-08T10:01:00Z', 1)`,
      [missing],
      "23503",
    );
    await rejects(`UPDATE plans SET source_review_id = $1 WHERE id = $2`, [missing, planId], "23503");
  });

  it("plan_versions의 UPDATE·DELETE를 거부한다", async () => {
    await client.query(
      `INSERT INTO plan_versions (plan_id, version_no, snapshot) VALUES ($1, 1, '{"title":"테스트 계획"}')`,
      [planId],
    );
    await rejects(`UPDATE plan_versions SET change_reason = 'x' WHERE plan_id = $1`, [planId], "23001");
    await rejects(`DELETE FROM plan_versions WHERE plan_id = $1`, [planId], "23001");
    await rejects(`TRUNCATE plan_versions`, [], "23001");
    await rejects(
      `INSERT INTO plan_versions (plan_id, version_no, snapshot) VALUES ($1, 1, '{}')`,
      [planId],
      "23505",
    );
  });

  it("completion_records UNIQUE 위반을 거부한다", async () => {
    await client.query(
      `INSERT INTO completion_records (task_id, completion_version, idempotency_key) VALUES ($1, 1, 'key-1')`,
      [taskId],
    );
    await rejects(
      `INSERT INTO completion_records (task_id, completion_version, idempotency_key) VALUES ($1, 2, 'key-1')`,
      [taskId],
      "23505",
    );
    await rejects(
      `INSERT INTO completion_records (task_id, completion_version, idempotency_key) VALUES ($1, 1, 'key-2')`,
      [taskId],
      "23505",
    );
  });
});
