// API 통합 테스트 공통 준비: pds-test 연결, 앱 생성, 테스트마다 데이터 초기화.
import request from "supertest";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { createApp, type AppOptions } from "../../apps/api/src/app.ts";
import { createPool, pg } from "../../apps/api/src/db.ts";
import { assertTestDatabase, migrate, resetData, testUrl } from "./testDb.ts";

export type Ctx = { pool: pg.Pool; app: ReturnType<typeof createApp>; clock: { now: Date } };

/** describe 파일 맨 위에서 호출한다. clock.now를 바꾸면 앱이 보는 현재 시각이 바뀐다. */
export function useApi(): Ctx {
  const ctx = { clock: { now: new Date() } } as Ctx;
  beforeAll(async () => {
    assertTestDatabase();
    await migrate("up");
    ctx.pool = createPool(testUrl, 5);
    const options: AppOptions = { now: () => ctx.clock.now };
    ctx.app = createApp(ctx.pool, options);
  }, 120_000);
  beforeEach(async () => {
    ctx.clock.now = new Date();
    await resetData(ctx.pool);
  }, 60_000);
  afterAll(async () => {
    if (ctx.pool) {
      await resetData(ctx.pool);
      await ctx.pool.end();
    }
  }, 60_000);
  return ctx;
}

export const api = (ctx: Ctx) => request(ctx.app);

export async function createPlan(ctx: Ctx, body: Record<string, unknown> = {}) {
  const res = await api(ctx)
    .post("/api/plans")
    .send({ title: "테스트 계획", startDate: "2026-12-01", endDate: "2026-12-31", estimatedMinutes: 120, ...body });
  if (res.status !== 201) throw new Error("계획 생성 실패: " + JSON.stringify(res.body));
  return res.body as { id: string; currentVersion: number; estimatedMinutes: number };
}

export async function createTask(ctx: Ctx, planId: string, body: Record<string, unknown> = {}) {
  const res = await api(ctx).post(`/api/plans/${planId}/tasks`).send({ title: "테스트 할 일", ...body });
  if (res.status !== 201) throw new Error("할 일 생성 실패: " + JSON.stringify(res.body));
  return res.body as { id: string; status: string; estimatedMinutes: number | null };
}

/** 응답에 스택·내부 경로·SQL 흔적이 없는지 확인할 때 쓴다. */
export function leaksInternals(body: unknown) {
  const text = JSON.stringify(body);
  return /stack|\bat\s+\S+\s+\(|node_modules|\.ts:\d+|SELECT |INSERT |postgres(ql)?:\/\//i.test(text);
}
