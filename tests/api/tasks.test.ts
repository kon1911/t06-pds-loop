// 할 일 API 통합 테스트(pds-test): 생성·수정·소프트 삭제, 검색·필터·정렬, 예상 시간 불변.
import { describe, expect, it } from "vitest";
import { api, createPlan, createTask, leaksInternals, useApi } from "../helpers/api.ts";

const ctx = useApi();
const MISSING = "00000000-0000-4000-8000-000000000000";

type Item = { id: string; title: string };
const titles = (items: Item[]) => items.map((t) => t.title);

async function list(planId: string, query = "") {
  const res = await api(ctx).get(`/api/plans/${planId}/tasks${query}`);
  expect(res.status, query).toBe(200);
  return res.body.items as (Item & Record<string, unknown>)[];
}

describe("할 일 생성·수정·삭제", () => {
  it("생성·수정 값이 그대로 저장되고 날짜는 문자열 그대로 돌아온다", async () => {
    const plan = await createPlan(ctx);
    const task = await createTask(ctx, plan.id, {
      title: "자료 조사",
      description: "논문 3편",
      dueDate: "2026-12-31",
      priority: "high",
      tags: ["리서치", "리서치", "읽기"],
      estimatedMinutes: 0,
    });
    expect(task).toMatchObject({
      title: "자료 조사",
      dueDate: "2026-12-31",
      priority: "high",
      tags: ["리서치", "읽기"],
      estimatedMinutes: 0,
      status: "in_progress",
      actualMinutesTotal: 0,
      executionLogCount: 0,
    });
    const res = await api(ctx).patch(`/api/tasks/${task.id}`).send({ title: "자료 정리", dueDate: null, estimatedMinutes: 45 });
    expect(res.body).toMatchObject({ id: task.id, title: "자료 정리", dueDate: null, estimatedMinutes: 45, priority: "high" });
  });

  it("삭제는 소프트 삭제: 이후 조회·수정·완료·실행 기록은 404, 목록에서 빠진다", async () => {
    const plan = await createPlan(ctx);
    const task = await createTask(ctx, plan.id);
    const keep = await createTask(ctx, plan.id, { title: "남는 할 일" });
    const log = await api(ctx)
      .post(`/api/tasks/${task.id}/execution-logs`)
      .send({ startedAt: "2026-12-08T10:00:00Z", endedAt: "2026-12-08T10:30:00Z" });
    expect((await api(ctx).delete(`/api/tasks/${task.id}`)).status).toBe(204);
    expect((await api(ctx).delete(`/api/tasks/${task.id}`)).status).toBe(404);
    expect((await api(ctx).get(`/api/tasks/${task.id}`)).status).toBe(404);
    expect((await api(ctx).patch(`/api/tasks/${task.id}`).send({ title: "x" })).status).toBe(404);
    expect((await api(ctx).post(`/api/tasks/${task.id}/complete`).set("Idempotency-Key", crypto.randomUUID())).status).toBe(404);
    expect((await api(ctx).get(`/api/tasks/${task.id}/execution-logs`)).status).toBe(404);
    expect((await api(ctx).patch(`/api/execution-logs/${log.body.id}`).send({ memo: "x" })).status).toBe(404);
    expect(titles(await list(plan.id))).toEqual([keep.id && "남는 할 일"]);
    // 행은 지워지지 않고 deleted_at만 채워진다.
    const { rows } = await ctx.pool.query("SELECT deleted_at FROM tasks WHERE id = $1", [task.id]);
    expect(rows[0].deleted_at).toBeInstanceOf(Date);
  });

  it("상세 조회에 실행 기록이 함께 나온다", async () => {
    const plan = await createPlan(ctx);
    const task = await createTask(ctx, plan.id);
    await api(ctx)
      .post(`/api/tasks/${task.id}/execution-logs`)
      .send({ startedAt: "2026-12-08T10:00:00Z", endedAt: "2026-12-08T10:30:00Z", blockerReason: "자료 대기" });
    const { body } = await api(ctx).get(`/api/tasks/${task.id}`);
    expect(body).toMatchObject({ id: task.id, actualMinutesTotal: 30, executionLogCount: 1 });
    expect(body.executionLogs).toHaveLength(1);
    expect(body.executionLogs[0]).toMatchObject({ actualMinutes: 30, actualMinutesManual: false, blockerReason: "자료 대기" });
  });

  it("잘못된 입력·쿼리는 400, 없는 계획·할 일은 404이고 내부 정보가 없다", async () => {
    const plan = await createPlan(ctx);
    const bad = [
      await api(ctx).post(`/api/plans/${plan.id}/tasks`).send({ title: "" }),
      await api(ctx).post(`/api/plans/${plan.id}/tasks`).send({ title: "x", dueDate: "2026-13-01" }),
      await api(ctx).post(`/api/plans/${plan.id}/tasks`).send({ title: "x", tags: [""] }),
      await api(ctx).post(`/api/plans/${plan.id}/tasks`).send({ title: "x", status: "done" }),
      await api(ctx).get(`/api/plans/${plan.id}/tasks?sort=drop_table`),
      await api(ctx).get(`/api/plans/${plan.id}/tasks?dir=sideways`),
      await api(ctx).get(`/api/plans/${plan.id}/tasks?due_from=2026-12-10&due_to=2026-12-01`),
      await api(ctx).get(`/api/plans/${plan.id}/tasks?unknown=1`),
    ];
    for (const res of bad) {
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(leaksInternals(res.body)).toBe(false);
    }
    expect((await api(ctx).get(`/api/plans/${MISSING}/tasks`)).status).toBe(404);
    expect((await api(ctx).post(`/api/plans/${MISSING}/tasks`).send({ title: "x" })).status).toBe(404);
    expect((await api(ctx).get(`/api/tasks/${MISSING}`)).status).toBe(404);
  });
});

describe("검색·필터·정렬(C18~C20)", () => {
  async function seed() {
    const plan = await createPlan(ctx);
    const other = await createPlan(ctx, { title: "다른 계획" });
    await createTask(ctx, other.id, { title: "보고서 초안(다른 계획)" });
    const make = (title: string, body: Record<string, unknown> = {}) => createTask(ctx, plan.id, { title, ...body });
    const a = await make("보고서 초안", { description: "1장", priority: "high", tags: ["글쓰기"], dueDate: "2026-12-10", estimatedMinutes: 60 });
    const b = await make("자료 조사", { description: "보고서 참고문헌", priority: "low", tags: ["리서치"], dueDate: "2026-12-05", estimatedMinutes: 30 });
    const c = await make("회의 준비", { priority: "medium", tags: ["글쓰기", "회의"], estimatedMinutes: null });
    const d = await make("100% 완료 점검_v2", { priority: "high", dueDate: "2026-12-20", estimatedMinutes: 15 });
    await api(ctx).post(`/api/tasks/${b.id}/complete`).set("Idempotency-Key", crypto.randomUUID());
    return { plan, a, b, c, d };
  }

  it("검색 q는 제목·설명에서 찾고 %, _를 문자 그대로 다루며 다른 계획은 섞이지 않는다", async () => {
    const { plan } = await seed();
    expect(titles(await list(plan.id, "?q=" + encodeURIComponent("보고서")))).toEqual(["보고서 초안", "자료 조사"]);
    expect(titles(await list(plan.id, "?q=" + encodeURIComponent("100%")))).toEqual(["100% 완료 점검_v2"]);
    expect(titles(await list(plan.id, "?q=" + encodeURIComponent("%")))).toEqual(["100% 완료 점검_v2"]);
    expect(titles(await list(plan.id, "?q=" + encodeURIComponent("_v")))).toEqual(["100% 완료 점검_v2"]);
    expect(await list(plan.id, "?q=" + encodeURIComponent("없는말"))).toEqual([]);
  });

  it("상태·우선순위·태그·마감 기간 필터와 조합", async () => {
    const { plan } = await seed();
    expect(titles(await list(plan.id, "?status=done"))).toEqual(["자료 조사"]);
    expect(titles(await list(plan.id, "?status=in_progress"))).toEqual(["보고서 초안", "회의 준비", "100% 완료 점검_v2"]);
    expect(titles(await list(plan.id, "?priority=high"))).toEqual(["보고서 초안", "100% 완료 점검_v2"]);
    expect(titles(await list(plan.id, "?tag=" + encodeURIComponent("글쓰기")))).toEqual(["보고서 초안", "회의 준비"]);
    expect(titles(await list(plan.id, "?due_from=2026-12-05&due_to=2026-12-10"))).toEqual(["보고서 초안", "자료 조사"]);
    expect(titles(await list(plan.id, "?due_from=2026-12-11"))).toEqual(["100% 완료 점검_v2"]);
    expect(titles(await list(plan.id, "?priority=high&status=in_progress&due_to=2026-12-15"))).toEqual(["보고서 초안"]);
  });

  it("정렬 기준·방향대로 정렬되고 값이 없는 행은 방향과 관계없이 마지막이다", async () => {
    const { plan } = await seed();
    expect(titles(await list(plan.id, "?sort=due_date&dir=asc"))).toEqual(["자료 조사", "보고서 초안", "100% 완료 점검_v2", "회의 준비"]);
    expect(titles(await list(plan.id, "?sort=due_date&dir=desc"))).toEqual(["100% 완료 점검_v2", "보고서 초안", "자료 조사", "회의 준비"]);
    expect(titles(await list(plan.id, "?sort=estimated_minutes&dir=desc"))).toEqual(["보고서 초안", "자료 조사", "100% 완료 점검_v2", "회의 준비"]);
    // 같은 우선순위(high 2건)는 created_at → id 순서
    expect(titles(await list(plan.id, "?sort=priority&dir=asc"))).toEqual(["보고서 초안", "100% 완료 점검_v2", "회의 준비", "자료 조사"]);
    expect(titles(await list(plan.id, "?sort=priority&dir=desc"))).toEqual(["자료 조사", "회의 준비", "보고서 초안", "100% 완료 점검_v2"]);
    expect(titles(await list(plan.id, "?sort=title&dir=asc"))).toEqual(["100% 완료 점검_v2", "보고서 초안", "자료 조사", "회의 준비"]);
    expect(titles(await list(plan.id))).toEqual(["보고서 초안", "자료 조사", "회의 준비", "100% 완료 점검_v2"]);
  });

  it("정렬 값이 모두 같아도 같은 조건으로 20회 조회한 순서가 매번 같다", async () => {
    const plan = await createPlan(ctx);
    // created_at까지 같게 만들어 마지막 보조 기준(id)까지 쓰이게 한다.
    await ctx.pool.query(
      `INSERT INTO tasks (plan_id, title, priority, due_date, created_at)
       SELECT $1, '같은 할 일', 'medium', NULL, '2026-12-08T00:00:00Z' FROM generate_series(1, 12)`,
      [plan.id],
    );
    const expected = (
      await ctx.pool.query("SELECT id FROM tasks WHERE plan_id = $1 ORDER BY id", [plan.id])
    ).rows.map((r) => r.id);
    for (const query of ["?sort=priority&dir=asc", "?sort=due_date&dir=desc", "?sort=title", ""]) {
      for (let i = 0; i < 20; i++) {
        const ids = (await list(plan.id, query)).map((t) => t.id);
        expect(ids, `${query} #${i + 1}`).toEqual(expected);
      }
    }
  }, 120_000);
});

describe("실행 기록과 예상 시간(C27)", () => {
  it("실행 기록을 저장·수정해도 계획·할 일의 예상 시간과 계획 버전은 그대로다", async () => {
    const plan = await createPlan(ctx, { estimatedMinutes: 120 });
    const task = await createTask(ctx, plan.id, { estimatedMinutes: 30 });
    const before = {
      plan: (await api(ctx).get(`/api/plans/${plan.id}`)).body,
      task: (await api(ctx).get(`/api/tasks/${task.id}`)).body,
      versions: (await api(ctx).get(`/api/plans/${plan.id}/versions`)).body.items.length,
    };
    const auto = await api(ctx)
      .post(`/api/tasks/${task.id}/execution-logs`)
      .send({ startedAt: "2026-12-08T10:00:00Z", endedAt: "2026-12-08T11:30:00Z" });
    await api(ctx)
      .post(`/api/tasks/${task.id}/execution-logs`)
      .send({ startedAt: "2026-12-08T13:00:00Z", endedAt: "2026-12-08T14:00:00Z", actualMinutes: 50 });
    await api(ctx).patch(`/api/execution-logs/${auto.body.id}`).send({ endedAt: "2026-12-08T12:00:00Z" });
    const after = {
      plan: (await api(ctx).get(`/api/plans/${plan.id}`)).body,
      task: (await api(ctx).get(`/api/tasks/${task.id}`)).body,
      versions: (await api(ctx).get(`/api/plans/${plan.id}/versions`)).body.items.length,
    };
    expect(after.plan.estimatedMinutes).toBe(120);
    expect(after.plan.currentVersion).toBe(before.plan.currentVersion);
    expect(after.versions).toBe(before.versions);
    expect(after.task.estimatedMinutes).toBe(30);
    expect(after.task.actualMinutesTotal).toBe(120 + 50);
  });
});
