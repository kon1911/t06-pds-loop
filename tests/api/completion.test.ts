// 완료·완료 취소 멱등성 통합 테스트(pds-test, C21·C22).
import { describe, expect, it } from "vitest";
import { api, createPlan, createTask, useApi } from "../helpers/api.ts";

const ctx = useApi();
const key = () => crypto.randomUUID();

const complete = (taskId: string, k: string) => api(ctx).post(`/api/tasks/${taskId}/complete`).set("Idempotency-Key", k);
const uncomplete = (taskId: string, k: string) => api(ctx).post(`/api/tasks/${taskId}/uncomplete`).set("Idempotency-Key", k);

async function records(taskId: string) {
  const { rows } = await ctx.pool.query<{ completion_version: number; cancelled_at: Date | null }>(
    "SELECT completion_version, cancelled_at FROM completion_records WHERE task_id = $1 ORDER BY completion_version",
    [taskId],
  );
  return rows;
}

async function setup() {
  const plan = await createPlan(ctx);
  return createTask(ctx, plan.id);
}

describe("Idempotency-Key", () => {
  it("헤더가 없거나 형식이 틀리면 400", async () => {
    const task = await setup();
    const missing = await api(ctx).post(`/api/tasks/${task.id}/complete`);
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("idempotency_key_required");
    expect((await complete(task.id, "short")).status).toBe(400);
    expect((await complete(task.id, "has space in key")).status).toBe(400);
    expect(await records(task.id)).toHaveLength(0);
  });

  it("같은 키를 다시 보내면 첫 결과를 그대로 돌려주고 완료 기록은 1건이다", async () => {
    const task = await setup();
    const k = key();
    const first = await complete(task.id, k);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ changed: true, task: { status: "done", completionVersion: 1 } });
    for (let i = 0; i < 3; i++) {
      const again = await complete(task.id, k);
      expect(again.status).toBe(200);
      expect(again.headers["idempotent-replayed"]).toBe("true");
      expect(again.body).toEqual(first.body);
    }
    expect(await records(task.id)).toHaveLength(1);
  });

  it("다른 키 2개를 동시에 보내도 완료 기록은 1건이다", async () => {
    const task = await setup();
    const [a, b] = await Promise.all([complete(task.id, key()), complete(task.id, key())]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.body.changed, b.body.changed].sort()).toEqual([false, true]);
    expect(await records(task.id)).toHaveLength(1);
    expect((await api(ctx).get(`/api/tasks/${task.id}`)).body).toMatchObject({ status: "done", completionVersion: 1 });
  });

  it("같은 키 2개를 동시에 보내도 완료 기록은 1건이고 두 응답이 같다", async () => {
    const task = await setup();
    const k = key();
    const [a, b] = await Promise.all([complete(task.id, k), complete(task.id, k)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    expect(await records(task.id)).toHaveLength(1);
  });

  it("완료 취소 후 다시 완료하면 새 완료 기록이 생기고 이전 기록은 취소 표시가 남는다", async () => {
    const task = await setup();
    await complete(task.id, key());
    const undo = await uncomplete(task.id, key());
    expect(undo.body).toMatchObject({ changed: true, task: { status: "in_progress", completionVersion: 1 } });
    const redo = await complete(task.id, key());
    expect(redo.body).toMatchObject({ changed: true, task: { status: "done", completionVersion: 2 } });
    const rows = await records(task.id);
    expect(rows.map((r) => r.completion_version)).toEqual([1, 2]);
    expect(rows[0].cancelled_at).toBeInstanceOf(Date);
    expect(rows[1].cancelled_at).toBeNull();
  });

  it("예전 키를 다시 보내면 첫 응답만 돌려주고 상태는 바뀌지 않는다", async () => {
    const task = await setup();
    const completeKey = key();
    const uncompleteKey = key();
    const first = await complete(task.id, completeKey);
    await uncomplete(task.id, uncompleteKey);
    // 완료 키 재전송: 지금은 진행 중 상태여야 하고 그대로 유지된다.
    const replay = await complete(task.id, completeKey);
    expect(replay.body).toEqual(first.body);
    expect((await api(ctx).get(`/api/tasks/${task.id}`)).body).toMatchObject({ status: "in_progress" });
    // 다시 완료한 뒤 예전 취소 키 재전송: 완료 상태가 유지된다.
    await complete(task.id, key());
    await uncomplete(task.id, uncompleteKey);
    expect((await api(ctx).get(`/api/tasks/${task.id}`)).body).toMatchObject({ status: "done", completionVersion: 2 });
    expect(await records(task.id)).toHaveLength(2);
  });

  it("이미 목표 상태면 기록을 만들지 않는다(changed = false)", async () => {
    const task = await setup();
    const undo = await uncomplete(task.id, key());
    expect(undo.body).toMatchObject({ changed: false, task: { status: "in_progress" } });
    await complete(task.id, key());
    const again = await complete(task.id, key());
    expect(again.body).toMatchObject({ changed: false, task: { status: "done", completionVersion: 1 } });
    expect(await records(task.id)).toHaveLength(1);
  });

  it("다른 할 일이나 다른 동작에 쓴 키는 422로 거부하고 상태를 바꾸지 않는다", async () => {
    const task = await setup();
    const other = await createTask(ctx, task.id && (await createPlan(ctx)).id);
    const k = key();
    await complete(task.id, k);
    const otherTask = await complete(other.id, k);
    expect(otherTask.status).toBe(422);
    expect(otherTask.body.error.code).toBe("idempotency_key_reused");
    const otherAction = await uncomplete(task.id, k);
    expect(otherAction.status).toBe(422);
    expect((await api(ctx).get(`/api/tasks/${other.id}`)).body.status).toBe("in_progress");
    expect((await api(ctx).get(`/api/tasks/${task.id}`)).body.status).toBe("done");
  });
});

describe("할 일 상세의 완료 기록(화면 확인용)", () => {
  it("GET /api/tasks/:id가 완료 기록을 DB와 같게 돌려준다(취소 표시 포함)", async () => {
    const task = await setup();
    expect((await api(ctx).get(`/api/tasks/${task.id}`)).body.completionRecords).toEqual([]);
    const k = key();
    await Promise.all([complete(task.id, k), complete(task.id, k)]);
    let body = (await api(ctx).get(`/api/tasks/${task.id}`)).body;
    expect(body.completionRecords).toHaveLength(1);
    expect(body.completionRecords[0]).toMatchObject({ completionVersion: 1, cancelledAt: null });
    await uncomplete(task.id, key());
    await complete(task.id, key());
    body = (await api(ctx).get(`/api/tasks/${task.id}`)).body;
    const db = await records(task.id);
    expect(body.completionRecords.map((r: { completionVersion: number; cancelledAt: string | null }) => [r.completionVersion, r.cancelledAt !== null])).toEqual(
      db.map((r) => [r.completion_version, r.cancelled_at !== null]),
    );
    expect(body.completionRecords.filter((r: { cancelledAt: string | null }) => r.cancelledAt === null)).toHaveLength(1);
  });
});
