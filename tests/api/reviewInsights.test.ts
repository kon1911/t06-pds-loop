// STEP 04 카드 4: 기간별 회고, 지표별 근거(C83), 차트 데이터, 다음 계획 반영(C33). pds-test 전용.
import { describe, expect, it } from "vitest";
import { api, createPlan, createTask, leaksInternals, useApi } from "../helpers/api.ts";

const ctx = useApi();
const MISSING = "00000000-0000-4000-8000-000000000000";
const METRICS = ["planned", "completed", "late", "blocked", "expected", "actual", "difference"] as const;

const complete = (id: string) => api(ctx).post(`/api/tasks/${id}/complete`).set("Idempotency-Key", crypto.randomUUID());
const uncomplete = (id: string) => api(ctx).post(`/api/tasks/${id}/uncomplete`).set("Idempotency-Key", crypto.randomUUID());
const remove = (id: string) => api(ctx).delete(`/api/tasks/${id}`);
async function log(taskId: string, body: Record<string, unknown> = {}) {
  const res = await api(ctx)
    .post(`/api/tasks/${taskId}/execution-logs`)
    .send({ startedAt: "2026-12-08T01:00:00Z", endedAt: "2026-12-08T03:00:00Z", ...body });
  if (res.status !== 201) throw new Error("실행 기록 생성 실패: " + JSON.stringify(res.body));
  return res.body as { id: string };
}
async function get(path: string) {
  const res = await api(ctx).get(path);
  expect(res.status, path + " " + JSON.stringify(res.body)).toBe(200);
  return res.body;
}

/** 모든 지표에서 근거 목록의 개수·합계(listTotal)와 회고 값(value)이 같고, 회고 집계 응답과도 같은지 확인한다. */
async function expectEvidenceMatches(prefix: string, suffix = "") {
  const summary = await get(`${prefix.replace("review-evidence", "review-summary")}${suffix}`);
  const fromSummary: Record<(typeof METRICS)[number], number> = {
    planned: summary.taskCount,
    completed: summary.completedCount,
    late: summary.lateCount,
    blocked: summary.blockedCount,
    expected: summary.expectedMinutes,
    actual: summary.actualMinutes,
    difference: summary.differenceMinutes,
  };
  const out: Record<string, { value: number; items: { id: string }[] }> = {};
  for (const m of METRICS) {
    const ev = await get(`${prefix}/${m}${suffix}`);
    expect(ev.value, m).toBe(fromSummary[m]);
    expect(ev.listTotal, m).toBe(ev.value);
    // 목록에서 다시 세거나 더해도 같다(서버가 준 listTotal을 믿지 않고 확인).
    const recount =
      ev.unit === "count"
        ? ev.items.length
        : m === "expected"
          ? ev.items.reduce((n: number, i: { estimatedMinutes: number | null }) => n + (i.estimatedMinutes ?? 0), 0)
          : m === "actual"
            ? ev.items.reduce((n: number, i: { actualMinutes: number }) => n + i.actualMinutes, 0)
            : ev.items.reduce((n: number, i: { differenceMinutes: number }) => n + i.differenceMinutes, 0);
    expect(recount, m).toBe(ev.value);
    out[m] = ev;
  }
  return { summary, ev: out };
}

describe("지표별 근거(C83): 집계값 == 근거 목록 개수 또는 합계", () => {
  it("완료 취소·삭제 제외·막힘 여러 건·실행 기록 없는 할 일(차이 음수)·서울 자정 경계에서 7개 지표가 모두 일치", async () => {
    const plan = await createPlan(ctx);
    const lateToday = await createTask(ctx, plan.id, { title: "12-08 마감", dueDate: "2026-12-08", estimatedMinutes: 30 });
    const late = await createTask(ctx, plan.id, { title: "12-07 마감", dueDate: "2026-12-07", estimatedMinutes: 60 });
    const blocked = await createTask(ctx, plan.id, { title: "막힘 두 번", estimatedMinutes: 20 });
    const undone = await createTask(ctx, plan.id, { title: "완료 취소", estimatedMinutes: 10 });
    const noLog = await createTask(ctx, plan.id, { title: "기록 없음", estimatedMinutes: 45 });
    const noEstimate = await createTask(ctx, plan.id, { title: "예상 미입력" });
    const deleted = await createTask(ctx, plan.id, { title: "삭제됨", estimatedMinutes: 999, dueDate: "2026-01-01" });
    await log(blocked.id, { blockerReason: "자료 대기", actualMinutes: 50 });
    await log(blocked.id, { blockerReason: "회의 지연", actualMinutes: 40 });
    await log(late.id, {}); // 자동 계산 120분
    await log(noEstimate.id, { actualMinutes: 15 });
    await log(deleted.id, { actualMinutes: 100, blockerReason: "삭제될 기록" });
    await complete(undone.id);
    await uncomplete(undone.id); // 완료 취소 → 완료에서 빠짐
    await complete(noLog.id);
    await remove(deleted.id);

    const prefix = `/api/plans/${plan.id}/review-evidence`;
    // 서울 2026-12-08 23:59:59 → 오늘 12-08: 지연은 12-07 마감 1건
    ctx.clock.now = new Date("2026-12-08T14:59:59Z");
    let { summary, ev } = await expectEvidenceMatches(prefix);
    expect(summary).toMatchObject({
      today: "2026-12-08",
      taskCount: 6,
      completedCount: 1,
      lateCount: 1,
      blockedCount: 1,
      expectedMinutes: 30 + 60 + 20 + 10 + 45,
      actualMinutes: 50 + 40 + 120 + 15,
      differenceMinutes: 225 - 165,
      completionRate: 16.7,
    });
    expect(ev.late.items.map((i) => i.id)).toEqual([late.id]);
    expect(ev.blocked.items.map((i) => i.id)).toEqual([blocked.id]); // 사유 2건이어도 할 일 1건
    expect(ev.completed.items.map((i) => i.id)).toEqual([noLog.id]);
    expect(ev.actual.items).toHaveLength(4); // 삭제한 할 일의 기록 제외
    const noLogRow = (ev.difference.items as unknown as { id: string; differenceMinutes: number; actualMinutes: number }[]).find(
      (i) => i.id === noLog.id,
    );
    expect(noLogRow).toMatchObject({ actualMinutes: 0, differenceMinutes: -45 });
    expect(ev.planned.items.some((i) => i.id === deleted.id)).toBe(false);

    // 서울 2026-12-09 00:00:00(= 12-08 15:00Z) → 오늘 12-09: 12-08 마감도 지연
    ctx.clock.now = new Date("2026-12-08T15:00:00Z");
    ({ summary, ev } = await expectEvidenceMatches(prefix));
    expect(summary.today).toBe("2026-12-09");
    expect(ev.late.items.map((i) => i.id).sort()).toEqual([late.id, lateToday.id].sort());
  });

  it("빈 데이터: 할 일이 없는 계획은 7개 지표 모두 0, 근거 목록은 비어 있고 완료율 0", async () => {
    const plan = await createPlan(ctx);
    const { summary, ev } = await expectEvidenceMatches(`/api/plans/${plan.id}/review-evidence`);
    expect(summary).toMatchObject({ taskCount: 0, completedCount: 0, lateCount: 0, blockedCount: 0, expectedMinutes: 0, actualMinutes: 0, differenceMinutes: 0, completionRate: 0 });
    for (const m of METRICS) expect(ev[m].items).toEqual([]);
  });

  it("잘못된 지표·쿼리는 400, 없는 계획은 404이고 내부 정보가 없다", async () => {
    const plan = await createPlan(ctx);
    for (const path of [
      `/api/plans/${plan.id}/review-evidence/unknown`,
      `/api/plans/${plan.id}/review-evidence/late?from=2026-12-01`,
      `/api/plans/${plan.id}/review-charts?x=1`,
    ]) {
      const res = await api(ctx).get(path);
      expect(res.status, path).toBe(400);
      expect(leaksInternals(res.body)).toBe(false);
    }
    expect((await api(ctx).get(`/api/plans/${MISSING}/review-evidence/late`)).status).toBe(404);
    expect((await api(ctx).get(`/api/plans/${MISSING}/review-charts`)).status).toBe(404);
  });
});

describe("기간별 회고: 기간과 겹치는 계획만, 할 일은 날짜로 자르지 않음", () => {
  it("겹치는 계획만 포함(경계일 포함), 기간 밖 계획은 빠지고 근거도 같은 범위", async () => {
    // 다른 테스트·기존 데이터와 섞이지 않도록 먼 미래 기간을 쓴다.
    const inside = await createPlan(ctx, { startDate: "2031-03-05", endDate: "2031-03-10" });
    const edgeStart = await createPlan(ctx, { startDate: "2031-02-20", endDate: "2031-03-01" }); // 끝이 시작일과 같음
    const edgeEnd = await createPlan(ctx, { startDate: "2031-03-31", endDate: "2031-04-15" }); // 시작이 끝일과 같음
    const before = await createPlan(ctx, { startDate: "2031-02-01", endDate: "2031-02-28" });
    const after = await createPlan(ctx, { startDate: "2031-04-01", endDate: "2031-04-30" });
    // 계획 기간 밖 마감일을 가진 할 일도 그대로 포함된다(날짜로 자르지 않음).
    const t1 = await createTask(ctx, inside.id, { dueDate: "2031-06-30", estimatedMinutes: 10 });
    await createTask(ctx, edgeStart.id, { estimatedMinutes: 20 });
    await createTask(ctx, edgeEnd.id, { estimatedMinutes: 30 });
    await createTask(ctx, before.id, { estimatedMinutes: 1000 });
    await createTask(ctx, after.id, { estimatedMinutes: 2000 });
    await log(t1.id, { actualMinutes: 5 });

    const q = "?from=2031-03-01&to=2031-03-31";
    const s = await get(`/api/review-summary${q}`);
    expect(s.kind).toBe("period");
    expect([...s.planIds].sort()).toEqual([inside.id, edgeStart.id, edgeEnd.id].sort());
    expect(s.plans.map((p: { id: string }) => p.id)).not.toContain(before.id);
    expect(s).toMatchObject({ taskCount: 3, expectedMinutes: 60, actualMinutes: 5, differenceMinutes: -55 });
    const { ev } = await expectEvidenceMatches("/api/review-evidence", q);
    expect(ev.planned.items.map((i) => i.id)).toContain(t1.id);

    // 기간에 겹치는 계획이 없으면 모두 0
    const empty = await get("/api/review-summary?from=2031-08-01&to=2031-08-31");
    expect(empty).toMatchObject({ planIds: [], taskCount: 0, expectedMinutes: 0, differenceMinutes: 0 });
  });

  it("from·to가 없거나 순서가 틀리거나 다른 매개변수가 있으면 400", async () => {
    for (const [q, code] of [
      ["", "period_required"],
      ["?from=2031-03-01", "period_required"],
      ["?from=2031-03-31&to=2031-03-01", "invalid_period"],
      ["?from=2031-03-01&to=2031-03-31&plan=x", "invalid_request"],
      ["?from=2031-02-30&to=2031-03-31", "invalid_request"],
    ]) {
      const res = await api(ctx).get("/api/review-summary" + q);
      expect(res.status, q).toBe(400);
      expect(res.body.error.code, q).toBe(code);
    }
  });
});

describe("차트 데이터(서버 집계)", () => {
  it("상태별 분포의 합 = 계획 수, 할 일별 예상·실제 합 = 집계, 막힘 사유 목록 = 막힘 사유가 있는 실행 기록", async () => {
    const plan = await createPlan(ctx);
    const a = await createTask(ctx, plan.id, { title: "A", estimatedMinutes: 30, dueDate: "2026-01-01" });
    const b = await createTask(ctx, plan.id, { title: "B", estimatedMinutes: 60 });
    await createTask(ctx, plan.id, { title: "C" });
    await complete(b.id);
    await log(a.id, { actualMinutes: 40, blockerReason: "자료 대기" });
    await log(a.id, { actualMinutes: 10 });
    await log(b.id, { actualMinutes: 20, blockerReason: "검토 지연" });
    const c = await get(`/api/plans/${plan.id}/review-charts`);
    const s = await get(`/api/plans/${plan.id}/review-summary`);
    expect(c.status).toEqual({ done: 1, late: 1, inProgress: 1 });
    expect(c.status.done + c.status.late + c.status.inProgress).toBe(s.taskCount);
    expect(c.byTask.reduce((n: number, t: { expectedMinutes: number }) => n + t.expectedMinutes, 0)).toBe(s.expectedMinutes);
    expect(c.byTask.reduce((n: number, t: { actualMinutes: number }) => n + t.actualMinutes, 0)).toBe(s.actualMinutes);
    expect(c.byTask.find((t: { title: string }) => t.title === "A")).toMatchObject({ expectedMinutes: 30, actualMinutes: 50, differenceMinutes: 20 });
    expect(c.blockers.map((x: { blockerReason: string; taskTitle: string }) => [x.taskTitle, x.blockerReason])).toEqual([
      ["A", "자료 대기"],
      ["B", "검토 지연"],
    ]);
  });
});

describe("다음 계획 반영(C33)", () => {
  const nextPlan = {
    title: "다음 계획",
    startDate: "2027-01-01",
    endDate: "2027-01-31",
    priority: "high",
    successCriteria: "검토 시간을 따로 잡는다",
    estimatedMinutes: 90,
  };
  async function review(planId: string, improvement: string | null = "검토 시간을 따로 잡는다") {
    const res = await api(ctx)
      .post(`/api/plans/${planId}/reviews`)
      .send({ periodStart: "2026-12-01", periodEnd: "2026-12-31", improvement });
    return res;
  }

  it("한 트랜잭션에서 새 계획과 양방향 링크를 만들고, V1 버전이 있으며, 두 번째 반영은 409로 거부한다", async () => {
    const plan = await createPlan(ctx);
    const r = (await review(plan.id)).body;
    const res = await api(ctx).post(`/api/reviews/${r.id}/apply`).send(nextPlan);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const created = res.body.plan;
    expect(created).toMatchObject({ ...nextPlan, sourceReviewId: r.id, currentVersion: 1 });
    expect(res.body.review).toMatchObject({ id: r.id, appliedPlanId: created.id });
    // 양방향 링크: API와 DB 모두
    expect((await get(`/api/plans/${created.id}`)).sourceReviewId).toBe(r.id);
    expect((await get(`/api/reviews/${r.id}`)).appliedPlanId).toBe(created.id);
    const { rows } = await ctx.pool.query(
      `SELECT p.source_review_id, r.applied_plan_id, (SELECT count(*)::int FROM plan_versions v WHERE v.plan_id = p.id) AS versions
         FROM plans p JOIN reviews r ON r.id = p.source_review_id WHERE p.id = $1`,
      [created.id],
    );
    expect(rows[0]).toEqual({ source_review_id: r.id, applied_plan_id: created.id, versions: 1 });

    const again = await api(ctx).post(`/api/reviews/${r.id}/apply`).send({ ...nextPlan, title: "두 번째" });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ code: "review_already_applied", details: { appliedPlanId: created.id } });
    const count = await ctx.pool.query("SELECT count(*)::int AS n FROM plans WHERE source_review_id = $1", [r.id]);
    expect(count.rows[0].n).toBe(1);
  });

  it("동시에 두 번 반영해도 계획은 1개만 생기고 하나는 409", async () => {
    const plan = await createPlan(ctx);
    const r = (await review(plan.id)).body;
    const [x, y] = await Promise.all([
      api(ctx).post(`/api/reviews/${r.id}/apply`).send(nextPlan),
      api(ctx).post(`/api/reviews/${r.id}/apply`).send(nextPlan),
    ]);
    expect([x.status, y.status].sort()).toEqual([201, 409]);
    const count = await ctx.pool.query("SELECT count(*)::int AS n FROM plans WHERE source_review_id = $1", [r.id]);
    expect(count.rows[0].n).toBe(1);
  });

  it("실패하면 아무것도 남지 않는다: 잘못된 계획 입력 400, 없는 회고 404(트랜잭션 롤백)", async () => {
    const plan = await createPlan(ctx);
    const r = (await review(plan.id)).body;
    const bad = await api(ctx).post(`/api/reviews/${r.id}/apply`).send({ ...nextPlan, endDate: "2026-12-01" });
    expect(bad.status).toBe(400);
    expect((await api(ctx).post(`/api/reviews/${MISSING}/apply`).send(nextPlan)).status).toBe(404);
    expect((await api(ctx).post(`/api/reviews/${r.id}/apply`).send({ ...nextPlan, sourceReviewId: r.id })).status).toBe(400);
    const left = await ctx.pool.query("SELECT count(*)::int AS n FROM plans WHERE source_review_id = $1", [r.id]);
    expect(left.rows[0].n).toBe(0);
    expect((await get(`/api/reviews/${r.id}`)).appliedPlanId).toBeNull();
  });

  it("개선점은 필수: 회고 생성·수정에서 비우면 400", async () => {
    const plan = await createPlan(ctx);
    expect((await review(plan.id, null)).body.error.code).toBe("improvement_required");
    const r = (await review(plan.id)).body;
    const patched = await api(ctx).patch(`/api/reviews/${r.id}`).send({ improvement: "" });
    expect(patched.status).toBe(400);
    expect(patched.body.error.code).toBe("improvement_required");
    // 빈 줄·공백만 있는 입력도 비어 있는 것으로 본다
    expect((await review(plan.id, "\n  \n\t")).body.error.code).toBe("improvement_required");
  });

  it("개선점은 한 줄: 줄바꿈(LF·CRLF·CR·줄 구분자)이 있으면 생성·수정 모두 400, 앞뒤 공백만 정리해 저장", async () => {
    const plan = await createPlan(ctx);
    for (const text of ["첫째 줄\n둘째 줄", "첫째 줄\r\n둘째 줄", "첫째 줄\r둘째 줄", "첫째 줄" + String.fromCharCode(0x2028) + "둘째 줄"]) {
      const res = await review(plan.id, text);
      expect(res.status, JSON.stringify(text)).toBe(400);
      expect(res.body.error.code).toBe("improvement_single_line");
      expect(leaksInternals(res.body)).toBe(false);
    }
    const r = (await review(plan.id, "  검토 시간을 먼저 잡는다  ")).body;
    expect(r.improvement).toBe("검토 시간을 먼저 잡는다");
    const patched = await api(ctx).patch(`/api/reviews/${r.id}`).send({ improvement: "a\nb" });
    expect(patched.status).toBe(400);
    expect(patched.body.error.code).toBe("improvement_single_line");
    expect((await get(`/api/reviews/${r.id}`)).improvement).toBe("검토 시간을 먼저 잡는다");
    const { rows } = await ctx.pool.query("SELECT count(*)::int AS n FROM reviews WHERE plan_id = $1", [plan.id]);
    expect(rows[0].n).toBe(1); // 거부된 입력은 저장되지 않았다
  });

  it("개선점 한도: 300자는 저장, 301자는 400(성공 기준 한도 2000자 이하)", async () => {
    const plan = await createPlan(ctx);
    expect((await review(plan.id, "가".repeat(300))).status).toBe(201);
    const over = await review(plan.id, "가".repeat(301));
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe("invalid_request");
    expect(over.body.error.message).toContain("300자");
  });

  it("규칙 이전에 저장된 여러 줄·긴 개선점: 다른 칸 수정은 그대로 되고, 반영도 거부하지 않는다", async () => {
    const plan = await createPlan(ctx);
    // 새 규칙 전 데이터를 흉내 낸다(pds-test에 직접 저장). API로는 이제 만들 수 없다.
    const legacy = "첫째 줄\n둘째 줄\n" + "나".repeat(400);
    const { rows } = await ctx.pool.query(
      `INSERT INTO reviews (plan_id, period_start, period_end, improvement) VALUES ($1, '2026-12-01', '2026-12-31', $2) RETURNING id`,
      [plan.id, legacy],
    );
    const id = rows[0].id as string;
    const patched = await api(ctx).patch(`/api/reviews/${id}`).send({ gapNote: "메모" });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.improvement).toBe(legacy);
    // 반영 화면은 줄바꿈을 공백으로 바꾸고 300자로 잘라 성공 기준에 넣는다. 서버는 그 값으로 계획을 만든다.
    const oneLine = ("첫째 줄 둘째 줄 " + "나".repeat(400)).slice(0, 300);
    const res = await api(ctx).post(`/api/reviews/${id}/apply`).send({ ...nextPlan, successCriteria: oneLine });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.plan.successCriteria).toBe(oneLine);
    expect(res.body.review.appliedPlanId).toBe(res.body.plan.id);
  });
});
