// 회고 API와 회고 집계(C28~C32) 통합 테스트(pds-test). 각 테스트 전에 데이터를 비운다.
import { describe, expect, it } from "vitest";
import * as summaryRepo from "../../apps/api/src/repositories/reviewSummary.ts";
import { seoulToday, summarizePlans } from "../../apps/api/src/services/reviews.ts";
import { api, createPlan, createTask, leaksInternals, useApi } from "../helpers/api.ts";

const ctx = useApi();
const MISSING = "00000000-0000-4000-8000-000000000000";

const complete = (id: string) => api(ctx).post(`/api/tasks/${id}/complete`).set("Idempotency-Key", crypto.randomUUID());
const uncomplete = (id: string) => api(ctx).post(`/api/tasks/${id}/uncomplete`).set("Idempotency-Key", crypto.randomUUID());
const remove = (id: string) => api(ctx).delete(`/api/tasks/${id}`);
async function log(taskId: string, body: Record<string, unknown> = {}) {
  const res = await api(ctx)
    .post(`/api/tasks/${taskId}/execution-logs`)
    .send({ startedAt: "2026-12-08T01:00:00Z", endedAt: "2026-12-08T03:00:00Z", ...body });
  if (res.status !== 201) throw new Error("실행 기록 생성 실패: " + JSON.stringify(res.body));
  return res.body;
}
async function summary(planId: string) {
  const res = await api(ctx).get(`/api/plans/${planId}/review-summary`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

describe("회고 API", () => {
  it("생성·조회·목록·수정: 값과 날짜 문자열이 그대로 저장되고 빈 문자열은 null이다", async () => {
    const plan = await createPlan(ctx);
    const created = await api(ctx)
      .post(`/api/plans/${plan.id}/reviews`)
      .send({ periodStart: "2026-12-01", periodEnd: "2026-12-07", wentWell: "A", toImprove: "", improvement: "B" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      planId: plan.id,
      periodStart: "2026-12-01",
      periodEnd: "2026-12-07",
      wentWell: "A",
      toImprove: null,
      gapNote: null,
      blockerNote: null,
      improvement: "B",
      appliedPlanId: null,
    });
    const id = created.body.id;
    expect((await api(ctx).get(`/api/reviews/${id}`)).body).toEqual(created.body);

    const patched = await api(ctx).patch(`/api/reviews/${id}`).send({ gapNote: "C", wentWell: null });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ wentWell: null, gapNote: "C", improvement: "B", periodEnd: "2026-12-07" });

    await api(ctx).post(`/api/plans/${plan.id}/reviews`).send({ periodStart: "2026-12-08", periodEnd: "2026-12-14", improvement: "x" });
    const other = await createPlan(ctx);
    await api(ctx).post(`/api/plans/${other.id}/reviews`).send({ periodStart: "2026-12-01", periodEnd: "2026-12-01", improvement: "x" });
    const list = (await api(ctx).get(`/api/plans/${plan.id}/reviews`)).body.items;
    expect(list.map((r: { periodStart: string }) => r.periodStart)).toEqual(["2026-12-08", "2026-12-01"]);
  });

  it("잘못된 입력은 400, 없는 계획·회고는 404이고 내부 정보가 없다", async () => {
    const plan = await createPlan(ctx);
    const base = { periodStart: "2026-12-01", periodEnd: "2026-12-07", improvement: "다음엔 일찍 시작" };
    const cases: [Record<string, unknown>, string][] = [
      [{ ...base, improvement: undefined }, "improvement_required"],
      [{ ...base, improvement: "   " }, "improvement_required"],
      [{ ...base, periodEnd: "2026-11-30" }, "invalid_period"],
      [{ ...base, periodStart: "2026-02-30" }, "invalid_request"],
      [{ ...base, appliedPlanId: plan.id }, "invalid_request"],
      [{ periodStart: "2026-12-01" }, "invalid_request"],
    ];
    for (const [body, code] of cases) {
      const res = await api(ctx).post(`/api/plans/${plan.id}/reviews`).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe(code);
      expect(leaksInternals(res.body)).toBe(false);
    }
    const review = (await api(ctx).post(`/api/plans/${plan.id}/reviews`).send(base)).body;
    expect((await api(ctx).patch(`/api/reviews/${review.id}`).send({ periodStart: "2026-12-08" })).body.error.code).toBe(
      "invalid_period",
    );
    expect((await api(ctx).post(`/api/plans/${MISSING}/reviews`).send(base)).status).toBe(404);
    expect((await api(ctx).get(`/api/plans/${MISSING}/reviews`)).status).toBe(404);
    expect((await api(ctx).get(`/api/reviews/${MISSING}`)).status).toBe(404);
    expect((await api(ctx).patch(`/api/reviews/${MISSING}`).send({ gapNote: "x" })).status).toBe(404);
    expect((await api(ctx).get("/api/reviews/abc")).status).toBe(400);
  });
});

describe("회고 집계(C28~C32)", () => {
  it("할 일이 없으면 모든 값이 0이다", async () => {
    const plan = await createPlan(ctx, { estimatedMinutes: 500 });
    expect(await summary(plan.id)).toMatchObject({
      planIds: [plan.id],
      taskCount: 0,
      completedCount: 0,
      lateCount: 0,
      blockedCount: 0,
      expectedMinutes: 0,
      actualMinutes: 0,
      differenceMinutes: 0,
    });
  });

  it("삭제한 할 일과 다른 계획의 할 일·실행 기록은 빠지고, 계획 자체의 예상 시간은 쓰지 않는다", async () => {
    const plan = await createPlan(ctx, { estimatedMinutes: 999 });
    const other = await createPlan(ctx);
    const kept = await createTask(ctx, plan.id, { estimatedMinutes: 30 });
    const deleted = await createTask(ctx, plan.id, { estimatedMinutes: 40, dueDate: "2026-01-01" });
    const foreign = await createTask(ctx, other.id, { estimatedMinutes: 50 });
    await log(kept.id, { actualMinutes: 20 });
    await log(deleted.id, { actualMinutes: 70, blockerReason: "삭제될 기록" });
    await log(foreign.id, { actualMinutes: 80, blockerReason: "다른 계획" });
    await complete(deleted.id);
    expect((await remove(deleted.id)).status).toBe(204);
    expect(await summary(plan.id)).toMatchObject({
      taskCount: 1,
      completedCount: 0,
      lateCount: 0,
      blockedCount: 0,
      expectedMinutes: 30,
      actualMinutes: 20,
      differenceMinutes: -10,
    });
  });

  it("완료 수는 현재 상태 기준: 완료 취소하면 바로 빠지고 다시 완료하면 1건으로 센다", async () => {
    const plan = await createPlan(ctx);
    const a = await createTask(ctx, plan.id);
    await createTask(ctx, plan.id);
    await complete(a.id);
    expect((await summary(plan.id)).completedCount).toBe(1);
    await uncomplete(a.id);
    expect((await summary(plan.id)).completedCount).toBe(0);
    await complete(a.id);
    expect(await summary(plan.id)).toMatchObject({ taskCount: 2, completedCount: 1 });
  });

  it("막힘은 할 일 단위로 한 번만 센다(사유 2건이어도 1)", async () => {
    const plan = await createPlan(ctx);
    const a = await createTask(ctx, plan.id);
    const b = await createTask(ctx, plan.id);
    await log(a.id, { blockerReason: "자료 부족" });
    await log(a.id, { blockerReason: "회의 지연" });
    await log(b.id, { blockerReason: null });
    expect((await summary(plan.id)).blockedCount).toBe(1);
  });

  it("C32: 실행 기록이 없는 할 일은 실제 0, 차이 = 실제 − 예상(음수 가능), 예상 미입력은 0으로 더한다", async () => {
    const plan = await createPlan(ctx);
    const noLog = await createTask(ctx, plan.id, { estimatedMinutes: 60 });
    const withLogs = await createTask(ctx, plan.id, { estimatedMinutes: 30 });
    const noEstimate = await createTask(ctx, plan.id);
    await log(withLogs.id, { actualMinutes: 25 });
    await log(withLogs.id, { startedAt: "2026-12-09T01:00:00Z", endedAt: "2026-12-09T01:40:00Z" }); // 자동 40
    await log(noEstimate.id, { actualMinutes: 0 });
    const s = await summary(plan.id);
    expect(s).toMatchObject({ taskCount: 3, expectedMinutes: 90, actualMinutes: 65, differenceMinutes: -25 });
    // 할 일 하나만 있고 실행 기록이 없을 때: 실제 0, 차이 = −예상
    const solo = await createPlan(ctx);
    await createTask(ctx, solo.id, { estimatedMinutes: 45 });
    expect(await summary(solo.id)).toMatchObject({ expectedMinutes: 45, actualMinutes: 0, differenceMinutes: -45 });
    expect(noLog.estimatedMinutes).toBe(60);
  });

  it("C30 지연: 서울 기준 오늘보다 마감이 앞선 미완료만 센다(서울 자정 경계, 오늘 마감·완료 제외)", async () => {
    const plan = await createPlan(ctx);
    const due8 = await createTask(ctx, plan.id, { dueDate: "2026-12-08" });
    await createTask(ctx, plan.id, { dueDate: "2026-12-07" });
    const doneLate = await createTask(ctx, plan.id, { dueDate: "2026-12-01" });
    await createTask(ctx, plan.id); // 마감일 없음 → 지연 아님
    await complete(doneLate.id);

    // 2026-12-08 23:59:59 서울(= 14:59:59Z): 오늘은 12-08 → 12-07 마감 1건만 지연
    ctx.clock.now = new Date("2026-12-08T14:59:59Z");
    let s = await summary(plan.id);
    expect(s.today).toBe("2026-12-08");
    expect(s.lateCount).toBe(1);

    // 2026-12-09 00:00:00 서울(= 15:00:00Z): 오늘은 12-09 → 12-08 마감도 지연, UTC 날짜는 아직 12-08
    ctx.clock.now = new Date("2026-12-08T15:00:00Z");
    s = await summary(plan.id);
    expect(s.today).toBe("2026-12-09");
    expect(s.lateCount).toBe(2);

    // 완료하면 지연에서 빠진다(중복 집계 없음)
    await complete(due8.id);
    s = await summary(plan.id);
    expect(s).toMatchObject({ lateCount: 1, completedCount: 2, taskCount: 4 });
    // 근거 목록에서도 중복이 없다: 완료 목록과 지연 목록이 겹치지 않고, 상태별 분포의 합 = 계획 수
    const ids = async (m: string) =>
      ((await api(ctx).get(`/api/plans/${plan.id}/review-evidence/${m}`)).body.items as { id: string }[]).map((i) => i.id);
    const [doneIds, lateIds] = [await ids("completed"), await ids("late")];
    expect(doneIds.sort()).toEqual([doneLate.id, due8.id].sort());
    expect(lateIds.filter((id) => doneIds.includes(id))).toEqual([]);
    const charts = (await api(ctx).get(`/api/plans/${plan.id}/review-charts`)).body;
    expect(charts.status).toEqual({ done: 2, late: 1, inProgress: 1 });
  });

  it("from·to 등 쿼리 매개변수를 보내면 무시하지 않고 400, 없는 계획은 404", async () => {
    const plan = await createPlan(ctx);
    for (const q of ["from=2026-12-01", "to=2026-12-31", "from=2026-12-01&to=2026-12-31"]) {
      const res = await api(ctx).get(`/api/plans/${plan.id}/review-summary?${q}`);
      expect(res.status, q).toBe(400);
      expect(res.body.error.code).toBe("period_not_supported");
    }
    const unknown = await api(ctx).get(`/api/plans/${plan.id}/review-summary?x=1`);
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe("invalid_request");
    expect((await api(ctx).get(`/api/plans/${MISSING}/review-summary`)).status).toBe(404);
    expect((await api(ctx).get("/api/plans/abc/review-summary")).status).toBe(400);
  });
});

describe("집계 구조(STEP 06 재사용 대비)", () => {
  it("항목별 근거 목록은 같은 WHERE 조건으로 만들어 목록 길이가 집계 값과 같다", async () => {
    const plan = await createPlan(ctx);
    const a = await createTask(ctx, plan.id, { dueDate: "2026-01-01", estimatedMinutes: 10 });
    const b = await createTask(ctx, plan.id, { dueDate: "2026-01-02" });
    const c = await createTask(ctx, plan.id);
    const d = await createTask(ctx, plan.id);
    await complete(c.id);
    await log(a.id, { blockerReason: "x" });
    await log(a.id, { blockerReason: "y" });
    await remove(d.id);
    const s = await summary(plan.id);
    const today = seoulToday(ctx.clock.now);
    const ev = async (m: summaryRepo.Metric) =>
      (await summaryRepo.evidence(ctx.pool, m, [plan.id], today)).map((r) => r.id).sort();
    expect(await ev("planned")).toEqual([a.id, b.id, c.id].sort());
    expect(await ev("completed")).toEqual([c.id]);
    expect(await ev("late")).toEqual([a.id, b.id].sort());
    expect(await ev("blocked")).toEqual([a.id]);
    expect([s.taskCount, s.completedCount, s.lateCount, s.blockedCount]).toEqual([3, 1, 2, 1]);
  });

  it("계획 여러 개의 ID를 넘기면 할 일 전체를 합쳐 같은 규칙으로 집계한다", async () => {
    const p1 = await createPlan(ctx);
    const p2 = await createPlan(ctx);
    const p3 = await createPlan(ctx);
    const t1 = await createTask(ctx, p1.id, { estimatedMinutes: 10 });
    await createTask(ctx, p2.id, { estimatedMinutes: 20 });
    await createTask(ctx, p3.id, { estimatedMinutes: 1000 });
    await log(t1.id, { actualMinutes: 15 });
    await complete(t1.id);
    const both = await summarizePlans(ctx.pool, [p1.id, p2.id], ctx.clock.now);
    expect(both).toMatchObject({ taskCount: 2, completedCount: 1, expectedMinutes: 30, actualMinutes: 15, differenceMinutes: -15 });
    const none = await summarizePlans(ctx.pool, [], ctx.clock.now);
    expect(none).toMatchObject({ taskCount: 0, expectedMinutes: 0, actualMinutes: 0, differenceMinutes: 0 });
  });
});
