// API 통합 테스트 공통 준비: pds-test 연결, 앱 생성, 테스트마다 "이 파일이 만든 데이터만" 정리.
import express from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { createApp, type AppOptions } from "../../apps/api/src/app.ts";
import { createPool, pg } from "../../apps/api/src/db.ts";
import { assertTestDatabase, deleteOwnData, migrate, testUrl } from "./testDb.ts";

export type Ctx = {
  pool: pg.Pool;
  app: express.Express;
  clock: { now: Date };
  /** 이 파일이 API로 만든 계획 ID. 정리할 때 이 계획과 하위 데이터만 지운다. */
  createdPlanIds: Set<string>;
};

/** describe 파일 맨 위에서 호출한다. clock.now를 바꾸면 앱이 보는 현재 시각이 바뀐다. */
export function useApi(): Ctx {
  const ctx = { clock: { now: new Date() }, createdPlanIds: new Set<string>() } as Ctx;
  const cleanup = async () => {
    const ids = [...ctx.createdPlanIds];
    ctx.createdPlanIds.clear();
    await deleteOwnData(ctx.pool, ids);
  };
  beforeAll(async () => {
    assertTestDatabase();
    await migrate("up");
    ctx.pool = createPool(testUrl, 5);
    const options: AppOptions = { now: () => ctx.clock.now };
    // POST /api/plans·회고 반영이 201로 만든 계획 ID를 기록한다(앱 코드는 바꾸지 않고 바깥에서 감싼다).
    const outer = express();
    outer.use((req, res, next) => {
      // 회고 반영(POST /api/reviews/:id/apply)으로 만든 계획도 기록한다(응답 { plan: { id } }).
      if (req.method === "POST" && (req.path === "/api/plans" || /^\/api\/reviews\/[^/]+\/apply$/.test(req.path))) {
        const json = res.json.bind(res);
        res.json = (body: unknown) => {
          const b = body as { id?: unknown; plan?: { id?: unknown } } | null;
          const id = b?.plan?.id ?? b?.id;
          if (res.statusCode === 201 && typeof id === "string") ctx.createdPlanIds.add(id);
          return json(body);
        };
      }
      next();
    });
    outer.use(createApp(ctx.pool, options));
    ctx.app = outer;
  }, 120_000);
  beforeEach(() => {
    ctx.clock.now = new Date();
  });
  afterEach(cleanup, 60_000);
  afterAll(async () => {
    if (ctx.pool) {
      await cleanup();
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
