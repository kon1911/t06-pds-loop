// Vercel 진입점 방식 요청(?__path=… 포함)이 모든 조회 API에서 통과하는지(pds-test).
// 운영 Vercel은 원래 경로(/api/plans/:id/tasks)를 넘기면서 rewrite의 __path도 쿼리에 남긴다(2026-12-10 운영에서 확인).
// 진입점(vercel.ts)이 쓰는 vercelHandler를 그대로 감싸 시험한다. 엄격한 쿼리 검사는 그대로여야 한다.
// Vercel Node 런타임처럼 요청 객체에 원래 주소(__path 포함)를 파싱한 req.query를 자기 속성으로 먼저 붙인다
// (주소만 고치고 이 속성을 두면 운영처럼 400이 난다).
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "../../apps/api/src/app.ts";
import { vercelHandler } from "../../apps/api/src/vercelUrl.ts";
import { api, createPlan, createTask, useApi } from "../helpers/api.ts";

const ctx = useApi();
let vercel: ReturnType<typeof request>;
let bare: ReturnType<typeof request>;
/** Vercel 런타임 흉내: 원래 주소의 쿼리를 req.query 자기 속성(설정 가능, 지연 계산 아님)으로 붙인 뒤 처리기를 부른다. */
function likeVercelRuntime(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const query = Object.fromEntries(new URL(req.url ?? "/", "http://localhost").searchParams);
    Object.defineProperty(req, "query", { value: query, configurable: true, enumerable: true, writable: true });
    handler(req, res);
  };
}
type Handler = (req: IncomingMessage, res: ServerResponse) => void;
beforeAll(() => {
  const app = createApp(ctx.pool, { now: () => ctx.clock.now });
  vercel = request(likeVercelRuntime(vercelHandler(app) as unknown as Handler));
  bare = request(likeVercelRuntime(app as unknown as Handler));
});

/** 운영 Vercel 방식: 원래 경로 + 기존 쿼리 + __path=<경로>. */
function vercelStyle(path: string) {
  const [pathname, query] = path.split("?");
  const rest = encodeURIComponent(pathname.replace(/^\/api\//, ""));
  return `${pathname}?${query ? query + "&" : ""}__path=${rest}`;
}
/** rewrite된 경로 방식: /api?__path=<경로>&기존 쿼리. */
function rewrittenStyle(path: string) {
  const [pathname, query] = path.split("?");
  return `/api?__path=${encodeURIComponent(pathname.replace(/^\/api\//, ""))}${query ? "&" + query : ""}`;
}

async function seed() {
  const plan = await createPlan(ctx);
  const task = await createTask(ctx, plan.id, { title: "진입점 확인", estimatedMinutes: 30, dueDate: "2026-12-01" });
  await api(ctx)
    .post(`/api/tasks/${task.id}/execution-logs`)
    .send({ startedAt: "2026-12-08T01:00:00Z", endedAt: "2026-12-08T02:00:00Z", blockerReason: "대기" })
    .expect(201);
  const review = await api(ctx)
    .post(`/api/plans/${plan.id}/reviews`)
    .send({ periodStart: "2026-12-01", periodEnd: "2026-12-31", improvement: "확인" })
    .expect(201);
  return { plan, task, review: review.body as { id: string } };
}

describe("Vercel 진입점: __path를 지운 뒤 라우팅·검증", () => {
  it("모든 조회 API가 운영 Vercel 방식과 rewrite 방식 모두 200이고, 응답은 __path 없이 보낸 것과 같다", async () => {
    const { plan, task, review } = await seed();
    const metrics = ["planned", "completed", "late", "blocked", "expected", "actual", "difference"];
    const paths = [
      "/api/health",
      "/api/plans",
      "/api/plans?status=all",
      `/api/plans/${plan.id}`,
      `/api/plans/${plan.id}/versions`,
      `/api/plans/${plan.id}/tasks`,
      `/api/plans/${plan.id}/tasks?q=${encodeURIComponent("진입점")}&status=in_progress&sort=due_date&dir=desc`,
      `/api/tasks/${task.id}`,
      `/api/tasks/${task.id}/execution-logs`,
      `/api/plans/${plan.id}/execution-logs`,
      `/api/plans/${plan.id}/reviews`,
      `/api/reviews/${review.id}`,
      `/api/plans/${plan.id}/review-summary`,
      "/api/review-summary?from=2026-12-01&to=2026-12-31",
      ...metrics.map((m) => `/api/plans/${plan.id}/review-evidence/${m}`),
      ...metrics.map((m) => `/api/review-evidence/${m}?from=2026-12-01&to=2026-12-31`),
      `/api/plans/${plan.id}/review-charts`,
      "/api/review-charts?from=2026-12-01&to=2026-12-31",
    ];
    for (const path of paths) {
      const direct = await vercel.get(path);
      expect(direct.status, path + " " + JSON.stringify(direct.body)).toBe(200);
      for (const url of [vercelStyle(path), rewrittenStyle(path)]) {
        const res = await vercel.get(url);
        expect(res.status, url + " " + JSON.stringify(res.body)).toBe(200);
        if (!path.endsWith("/health")) expect(res.body, url).toEqual(direct.body);
      }
    }
  });

  it("진입점을 거치지 않으면 엄격한 검사가 __path를 거부한다(테스트가 문제를 실제로 잡는지 확인)", async () => {
    const { plan } = await seed();
    for (const path of [`/api/plans/${plan.id}/tasks`, `/api/plans/${plan.id}/review-summary`, `/api/plans/${plan.id}/review-charts`]) {
      const res = await bare.get(vercelStyle(path));
      expect(res.status, path).toBe(400);
    }
  });

  it("엄격한 검사는 그대로: 진입점을 거쳐도 __path 외의 모르는 매개변수는 400", async () => {
    const { plan } = await seed();
    for (const path of [
      `/api/plans/${plan.id}/tasks?unknown=1`,
      `/api/plans/${plan.id}/review-summary?x=1`,
      `/api/plans/${plan.id}/review-evidence/late?x=1`,
      `/api/plans/${plan.id}/review-charts?x=1`,
      "/api/review-summary?from=2026-12-01&to=2026-12-31&x=1",
    ]) {
      const res = await vercel.get(vercelStyle(path));
      expect(res.status, path + " " + JSON.stringify(res.body)).toBe(400);
      expect(JSON.stringify(res.body)).not.toContain("__path");
    }
  });

  it("모든 쓰기 요청도 Vercel 방식 주소(?__path=…)로 저장되고, 결과를 다시 조회하면 그대로다", async () => {
    const v = (method: "post" | "patch" | "delete", path: string) => vercel[method](vercelStyle(path));
    const ok = (res: { status: number; body: unknown }, status: number, what: string) =>
      expect(res.status, what + " " + JSON.stringify(res.body)).toBe(status);

    const plan = await v("post", "/api/plans").send({ title: "진입점 계획", startDate: "2026-12-01", endDate: "2026-12-31", estimatedMinutes: 120 });
    ok(plan, 201, "계획 생성");
    const pid = plan.body.id as string;
    ok(await v("patch", `/api/plans/${pid}`).send({ title: "진입점 계획 수정", changeReason: "진입점 확인" }), 200, "계획 수정");

    const task = await v("post", `/api/plans/${pid}/tasks`).send({ title: "진입점 할 일", estimatedMinutes: 30, tags: ["확인"] });
    ok(task, 201, "할 일 생성");
    const tid = task.body.id as string;
    ok(await v("patch", `/api/tasks/${tid}`).send({ title: "진입점 할 일 수정", estimatedMinutes: 45 }), 200, "할 일 수정");

    const log = await v("post", `/api/tasks/${tid}/execution-logs`).send({ startedAt: "2026-12-08T01:00:00Z", endedAt: "2026-12-08T01:40:00Z" });
    ok(log, 201, "실행 기록 저장");
    ok(await v("patch", `/api/execution-logs/${log.body.id}`).send({ actualMinutes: 30 }), 200, "실행 기록 수정");
    ok(await v("post", `/api/execution-logs/${log.body.id}/revert-auto`).send({}), 200, "자동 계산으로 되돌리기");

    const key = crypto.randomUUID();
    ok(await v("post", `/api/tasks/${tid}/complete`).set("Idempotency-Key", key), 200, "완료");
    ok(await v("post", `/api/tasks/${tid}/complete`).set("Idempotency-Key", key), 200, "같은 키로 완료 재요청");
    const afterComplete = await vercel.get(vercelStyle(`/api/plans/${pid}/review-summary`));
    expect(afterComplete.body.completedCount, "완료는 1회만 집계").toBe(1);
    ok(await v("post", `/api/tasks/${tid}/uncomplete`).set("Idempotency-Key", crypto.randomUUID()), 200, "완료 취소");

    const review = await v("post", `/api/plans/${pid}/reviews`).send({ periodStart: "2026-12-01", periodEnd: "2026-12-31", improvement: "진입점 확인" });
    ok(review, 201, "회고 저장");
    ok(await v("patch", `/api/reviews/${review.body.id}`).send({ improvement: "진입점 확인 수정" }), 200, "회고 수정");
    const applied = await v("post", `/api/reviews/${review.body.id}/apply`).send({
      title: "진입점 다음 계획", startDate: "2027-01-01", endDate: "2027-01-31", priority: "high", successCriteria: "확인", estimatedMinutes: 60,
    });
    ok(applied, 201, "다음 계획에 반영");

    const deleted = await v("delete", `/api/tasks/${tid}`);
    ok(deleted, 204, "할 일 삭제");
    ok(await v("post", `/api/plans/${pid}/archive`).send({}), 200, "계획 보관");

    // 다시 조회: 진입점을 거친 쓰기 결과가 그대로 남아 있다
    const logs = await vercel.get(vercelStyle(`/api/plans/${pid}/execution-logs`));
    ok(logs, 200, "실행 기록 조회");
    const tasks = await vercel.get(vercelStyle(`/api/plans/${pid}/tasks`));
    expect(tasks.body.items ?? tasks.body, "삭제한 할 일은 목록에 없다").toHaveLength(0);
    const reviewNow = await vercel.get(vercelStyle(`/api/reviews/${review.body.id}`));
    expect(reviewNow.body.improvement).toBe("진입점 확인 수정");
  });
});
