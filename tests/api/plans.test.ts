// 계획 API 통합 테스트(pds-test). 각 테스트 전에 데이터를 비운다.
import { describe, expect, it } from "vitest";
import { api, createPlan, leaksInternals, useApi } from "../helpers/api.ts";

const ctx = useApi();
const MISSING = "00000000-0000-4000-8000-000000000000";

describe("계획 버전(C08)", () => {
  it("생성하면 V1이 저장된다", async () => {
    const plan = await createPlan(ctx, { title: "첫 계획", successCriteria: "주 3회", priority: "high" });
    expect(plan.currentVersion).toBe(1);
    const { body } = await api(ctx).get(`/api/plans/${plan.id}/versions`);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ planId: plan.id, versionNo: 1, changeReason: "계획 생성" });
    expect(body.items[0].snapshot).toMatchObject({
      id: plan.id,
      title: "첫 계획",
      start_date: "2026-12-01",
      end_date: "2026-12-31",
      priority: "high",
      success_criteria: "주 3회",
      estimated_minutes: 120,
      current_version: 1,
    });
  });

  it("수정하면 V2가 추가되고 plan_id는 유지되며 V1은 수정 전 값 그대로다", async () => {
    const plan = await createPlan(ctx, { title: "수정 전", estimatedMinutes: 60 });
    const res = await api(ctx)
      .patch(`/api/plans/${plan.id}`)
      .send({ title: "수정 후", estimatedMinutes: 90, changeReason: "범위 조정" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: plan.id, title: "수정 후", estimatedMinutes: 90, currentVersion: 2 });
    const { body } = await api(ctx).get(`/api/plans/${plan.id}/versions`);
    expect(body.items.map((v: { versionNo: number }) => v.versionNo)).toEqual([1, 2]);
    expect(body.items.every((v: { planId: string }) => v.planId === plan.id)).toBe(true);
    expect(body.items[0].snapshot).toMatchObject({ title: "수정 전", estimated_minutes: 60 });
    expect(body.items[1]).toMatchObject({ changeReason: "범위 조정" });
    expect(body.items[1].snapshot).toMatchObject({ title: "수정 후", estimated_minutes: 90 });
  });

  it("변경 사유가 없거나 공백이면 400이고 버전은 늘지 않는다", async () => {
    const plan = await createPlan(ctx);
    for (const body of [{ title: "x" }, { title: "x", changeReason: "   " }]) {
      const res = await api(ctx).patch(`/api/plans/${plan.id}`).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe("invalid_request");
    }
    const { body } = await api(ctx).get(`/api/plans/${plan.id}`);
    expect(body).toMatchObject({ title: "테스트 계획", currentVersion: 1 });
    expect((await api(ctx).get(`/api/plans/${plan.id}/versions`)).body.items).toHaveLength(1);
  });

  it("다른 곳에서 먼저 수정했으면(expectedVersion 불일치) 409", async () => {
    const plan = await createPlan(ctx);
    await api(ctx).patch(`/api/plans/${plan.id}`).send({ title: "A", changeReason: "1차" });
    const res = await api(ctx).patch(`/api/plans/${plan.id}`).send({ title: "B", changeReason: "2차", expectedVersion: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: "version_conflict", details: { currentVersion: 2 } });
  });

  it("보관하면 status = archived, 새 버전이 추가되고 기본 목록에서 빠진다", async () => {
    const plan = await createPlan(ctx);
    const res = await api(ctx).post(`/api/plans/${plan.id}/archive`).send({});
    expect(res.body).toMatchObject({ status: "archived", currentVersion: 2 });
    // 다른 데이터가 있어도 판정이 흔들리지 않게 이 계획만 본다.
    const ids = async (q: string) => (await api(ctx).get("/api/plans" + q)).body.items.map((p: { id: string }) => p.id);
    expect(await ids("")).not.toContain(plan.id);
    expect(await ids("?status=all")).toContain(plan.id);
    expect((await api(ctx).get(`/api/plans/${plan.id}/versions`)).body.items[1]).toMatchObject({ changeReason: "계획 보관" });
  });
});

describe("계획 입력 검증과 오류 응답", () => {
  it("잘못된 입력은 400", async () => {
    const before = (await api(ctx).get("/api/plans?status=all")).body.items.length;
    const base = { title: "x", startDate: "2026-12-01", endDate: "2026-12-31", estimatedMinutes: 0 };
    const cases: [Record<string, unknown>, string][] = [
      [{ ...base, endDate: "2026-11-30" }, "invalid_period"],
      [{ ...base, startDate: "2026-02-30" }, "invalid_request"],
      [{ ...base, startDate: "2026/12/01" }, "invalid_request"],
      [{ ...base, priority: "urgent" }, "invalid_request"],
      [{ ...base, estimatedMinutes: -1 }, "invalid_request"],
      [{ ...base, estimatedMinutes: 1.5 }, "invalid_request"],
      [{ ...base, title: "   " }, "invalid_request"],
      [{ ...base, unknown: 1 }, "invalid_request"],
      [{ title: "x" }, "invalid_request"],
    ];
    for (const [body, code] of cases) {
      const res = await api(ctx).post("/api/plans").send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code, JSON.stringify(body)).toBe(code);
      expect(typeof res.body.error.message).toBe("string");
    }
    expect((await api(ctx).get("/api/plans?status=all")).body.items).toHaveLength(before);
    expect(ctx.createdPlanIds.size).toBe(0);
  });

  it("없는 ID는 404, 잘못된 ID 형식은 400", async () => {
    expect((await api(ctx).get(`/api/plans/${MISSING}`)).status).toBe(404);
    expect((await api(ctx).patch(`/api/plans/${MISSING}`).send({ changeReason: "x" })).status).toBe(404);
    expect((await api(ctx).get(`/api/plans/${MISSING}/versions`)).status).toBe(404);
    expect((await api(ctx).post(`/api/plans/${MISSING}/archive`).send({})).status).toBe(404);
    expect((await api(ctx).get("/api/plans/abc")).status).toBe(400);
    expect((await api(ctx).get("/api/nothing-here")).status).toBe(404);
  });

  it("오류 응답에는 스택·내부 경로·SQL이 없고 형식이 같다", async () => {
    const responses = [
      await api(ctx).post("/api/plans").send({ title: "x" }),
      await api(ctx).get(`/api/plans/${MISSING}`),
      await api(ctx).get("/api/plans/abc"),
      await api(ctx).post("/api/plans").set("Content-Type", "application/json").send('{"title": '),
      await api(ctx).get("/api/nothing-here"),
    ];
    for (const res of responses) {
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(Object.keys(res.body)).toEqual(["error"]);
      expect(typeof res.body.error.code).toBe("string");
      expect(typeof res.body.error.message).toBe("string");
      expect(leaksInternals(res.body), JSON.stringify(res.body)).toBe(false);
    }
  });

  it("/api/health는 DB 상태만 돌려주고 보안 헤더가 붙는다", async () => {
    const res = await api(ctx).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "ok" });
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });
});
