// 실행 기록 API 통합 테스트(pds-test). 실행: pnpm run test:db
// 테스트가 만든 계획·할 일·실행 기록은 끝나면 지운다.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app.ts";
import { createPool, pg } from "../../apps/api/src/db.ts";
import { assertTestDatabase, migrate, testUrl } from "../helpers/testDb.ts";

let pool: pg.Pool;
let app: ReturnType<typeof createApp>;
let planId: string;
let taskId: string;

// 10:00 ~ 11:00 → 상한 60분
const START = "2026-12-08T10:00:00Z";
const END = "2026-12-08T11:00:00Z";

beforeAll(async () => {
  assertTestDatabase();
  await migrate("up");
  pool = createPool(testUrl, 3);
  app = createApp(pool);
  planId = (
    await pool.query<{ id: string }>(
      `INSERT INTO plans (title, start_date, end_date, estimated_minutes)
       VALUES ('API 테스트 계획', '2026-12-01', '2026-12-31', 0) RETURNING id`,
    )
  ).rows[0].id;
  taskId = (
    await pool.query<{ id: string }>(
      "INSERT INTO tasks (plan_id, title) VALUES ($1, 'API 테스트 할 일') RETURNING id",
      [planId],
    )
  ).rows[0].id;
}, 120_000);

afterAll(async () => {
  if (pool) {
    await pool.query("DELETE FROM execution_logs WHERE task_id = $1", [taskId]);
    await pool.query("DELETE FROM tasks WHERE id = $1", [taskId]);
    await pool.query("DELETE FROM plans WHERE id = $1", [planId]);
    await pool.end();
  }
});

const createLog = (body: Record<string, unknown>) =>
  request(app).post(`/api/tasks/${taskId}/execution-logs`).send({ startedAt: START, endedAt: END, ...body });

describe("실행 기록 API: 자동 계산과 직접 입력", () => {
  it("생성: 값을 비우면 자동 계산, 보내면 직접 입력. 시각은 UTC로 응답한다", async () => {
    const auto = await createLog({});
    expect(auto.status).toBe(201);
    expect(auto.body).toMatchObject({ actualMinutes: 60, actualMinutesManual: false, startedAt: "2026-12-08T10:00:00.000Z" });
    const manual = await createLog({ actualMinutes: 45 });
    expect(manual.body).toMatchObject({ actualMinutes: 45, actualMinutesManual: true });
  });

  it("같은 값을 직접 입력해도 manual = true가 된다", async () => {
    const { body: log } = await createLog({});
    expect(log).toMatchObject({ actualMinutes: 60, actualMinutesManual: false });
    const res = await request(app).patch(`/api/execution-logs/${log.id}`).send({ actualMinutes: 60 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ actualMinutes: 60, actualMinutesManual: true });
    // 직접 입력으로 고정됐으므로 종료를 늘려도 다시 계산하지 않는다.
    const later = await request(app).patch(`/api/execution-logs/${log.id}`).send({ endedAt: "2026-12-08T12:00:00Z" });
    expect(later.body).toMatchObject({ actualMinutes: 60, actualMinutesManual: true });
  });

  it("자동 계산 기록의 시각을 고치면 다시 계산한다", async () => {
    const { body: log } = await createLog({});
    const res = await request(app).patch(`/api/execution-logs/${log.id}`).send({ endedAt: "2026-12-08T10:40:00Z" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ actualMinutes: 40, actualMinutesManual: false });
  });

  it("직접 입력값이 새 상한을 넘으면 400과 이유를 돌려주고 값을 바꾸지 않는다", async () => {
    const { body: log } = await createLog({ actualMinutes: 50 });
    const res = await request(app).patch(`/api/execution-logs/${log.id}`).send({ endedAt: "2026-12-08T10:40:00Z" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({
      code: "actual_minutes_exceeds_range",
      details: { actualMinutes: 50, maxMinutes: 40 },
    });
    expect(res.body.error.message).toContain("50분");
    expect(res.body.error.message).toContain("40분");
    const { body } = await request(app).get(`/api/tasks/${taskId}/execution-logs`);
    expect(body.items.find((i: { id: string }) => i.id === log.id)).toMatchObject({
      actualMinutes: 50,
      actualMinutesManual: true,
      endedAt: "2026-12-08T11:00:00.000Z",
    });
  });

  it("생성할 때 직접 입력값이 상한을 넘어도 400을 돌려준다", async () => {
    const res = await createLog({ actualMinutes: 61 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: "actual_minutes_exceeds_range", details: { maxMinutes: 60 } });
  });

  it("자동 계산으로 되돌리면 다시 계산한다", async () => {
    const { body: log } = await createLog({ actualMinutes: 30 });
    const res = await request(app).post(`/api/execution-logs/${log.id}/revert-auto`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ actualMinutes: 60, actualMinutesManual: false });
  });

  it("메모만 고치면 직접 입력값과 표시를 유지한다", async () => {
    const { body: log } = await createLog({ actualMinutes: 20 });
    const res = await request(app).patch(`/api/execution-logs/${log.id}`).send({ memo: "메모 수정" });
    expect(res.body).toMatchObject({ actualMinutes: 20, actualMinutesManual: true, memo: "메모 수정" });
  });
});

describe("실행 기록 API: 입력 검증", () => {
  it("종료가 시작보다 이르거나 같으면 400 (생성·수정 모두)", async () => {
    for (const endedAt of ["2026-12-08T09:00:00Z", START]) {
      const res = await createLog({ endedAt });
      expect(res.status, endedAt).toBe(400);
      expect(res.body.error.code).toBe("invalid_time_range");
    }
    const { body: log } = await createLog({});
    const res = await request(app).patch(`/api/execution-logs/${log.id}`).send({ startedAt: "2026-12-08T11:30:00Z" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_time_range");
  });

  it("음수·소수 실제 시간, 시간대 없는 시각, 모르는 필드는 400", async () => {
    for (const body of [
      { actualMinutes: -1 },
      { actualMinutes: 1.5 },
      { startedAt: "2026-12-08T10:00:00" },
      { actualMinutesManual: true },
    ]) {
      const res = await createLog(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe("invalid_request");
    }
  });

  it("없는 할 일·실행 기록은 404, 잘못된 ID는 400", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    expect((await request(app).get(`/api/tasks/${missing}/execution-logs`)).status).toBe(404);
    expect((await request(app).post(`/api/execution-logs/${missing}/revert-auto`)).status).toBe(404);
    expect((await request(app).patch("/api/execution-logs/not-a-uuid").send({})).status).toBe(400);
  });
});

describe("계획 단위 실행 기록 목록(카드 3 양방향 이동)", () => {
  it("계획의 실행 기록을 할 일 ID·제목과 함께 돌려주고, 삭제한 할 일과 다른 계획의 기록은 뺀다", async () => {
    const other = (
      await pool.query<{ id: string }>(
        "INSERT INTO tasks (plan_id, title) VALUES ($1, '곧 삭제할 할 일') RETURNING id",
        [planId],
      )
    ).rows[0].id;
    try {
      const { body: kept } = await createLog({ blockerReason: "목록 확인" });
      await request(app).post(`/api/tasks/${other}/execution-logs`).send({ startedAt: START, endedAt: END });
      await pool.query("UPDATE tasks SET deleted_at = now() WHERE id = $1", [other]);
      const res = await request(app).get(`/api/plans/${planId}/execution-logs`);
      expect(res.status).toBe(200);
      const item = res.body.items.find((i: { id: string }) => i.id === kept.id);
      expect(item).toMatchObject({ taskId, taskTitle: "API 테스트 할 일", blockerReason: "목록 확인" });
      expect(res.body.items.every((i: { taskId: string }) => i.taskId === taskId)).toBe(true);
      const { rows } = await pool.query("SELECT count(*)::int AS n FROM execution_logs WHERE task_id = $1", [taskId]);
      expect(res.body.items).toHaveLength(rows[0].n);
    } finally {
      await pool.query("DELETE FROM execution_logs WHERE task_id = $1", [other]);
      await pool.query("DELETE FROM tasks WHERE id = $1", [other]);
    }
  });

  it("없는 계획은 404, 형식이 틀린 ID는 400", async () => {
    expect((await request(app).get("/api/plans/00000000-0000-4000-8000-000000000000/execution-logs")).status).toBe(404);
    expect((await request(app).get("/api/plans/nope/execution-logs")).status).toBe(400);
  });
});
