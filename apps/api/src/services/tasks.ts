// 할 일 규칙: 소프트 삭제, 검색·필터·정렬, 완료·완료 취소의 멱등 처리(C21·C22).
import type pg from "pg";
import { withTransaction } from "../db.ts";
import { HttpError, badRequest, notFound, pgError } from "../errors.ts";
import * as completions from "../repositories/completions.ts";
import * as plans from "../repositories/plans.ts";
import * as repo from "../repositories/tasks.ts";
import type { ListFilter, TaskFields, TaskRow } from "../repositories/tasks.ts";
import * as logs from "./executionLogs.ts";

export type TaskDto = {
  id: string;
  planId: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: TaskRow["priority"];
  tags: string[];
  estimatedMinutes: number | null;
  status: TaskRow["status"];
  completionVersion: number;
  actualMinutesTotal: number;
  executionLogCount: number;
  createdAt: string;
  updatedAt: string;
};

export function toDto(r: TaskRow): TaskDto {
  return {
    id: r.id,
    planId: r.plan_id,
    title: r.title,
    description: r.description,
    dueDate: r.due_date,
    priority: r.priority,
    tags: r.tags,
    estimatedMinutes: r.estimated_minutes,
    status: r.status,
    completionVersion: r.completion_version,
    actualMinutesTotal: r.actual_minutes_total,
    executionLogCount: r.execution_log_count,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

async function requirePlan(pool: pg.Pool | pg.PoolClient, planId: string) {
  const plan = await plans.find(pool, planId);
  if (!plan) throw notFound("계획을 찾을 수 없습니다.");
  return plan;
}

export async function list(pool: pg.Pool, planId: string, filter: ListFilter) {
  await requirePlan(pool, planId);
  if (filter.dueFrom && filter.dueTo && filter.dueTo < filter.dueFrom) {
    throw badRequest("invalid_period", "due_to는 due_from과 같거나 늦어야 합니다.");
  }
  return (await repo.listByPlan(pool, planId, filter)).map(toDto);
}

/** 할 일 상세. 실행 기록 목록과 완료 기록(취소 포함)을 함께 돌려준다. */
export async function get(pool: pg.Pool, id: string) {
  const row = await repo.find(pool, id);
  if (!row) throw notFound("할 일을 찾을 수 없습니다.");
  const records = await completions.listByTask(pool, id);
  return {
    ...toDto(row),
    executionLogs: await logs.list(pool, id),
    completionRecords: records.map((r) => ({
      id: r.id,
      completionVersion: r.completion_version,
      completedAt: r.completed_at.toISOString(),
      cancelledAt: r.cancelled_at?.toISOString() ?? null,
    })),
  };
}

export async function create(pool: pg.Pool, planId: string, input: TaskFields) {
  const plan = await requirePlan(pool, planId);
  if (plan.status === "archived") throw badRequest("plan_archived", "보관된 계획에는 할 일을 추가할 수 없습니다.");
  const id = await repo.insert(pool, planId, input);
  return toDto((await repo.find(pool, id))!);
}

export async function update(pool: pg.Pool, id: string, input: Partial<TaskFields>) {
  const current = await repo.find(pool, id);
  if (!current) throw notFound("할 일을 찾을 수 없습니다.");
  const next: TaskFields = {
    title: input.title ?? current.title,
    description: input.description !== undefined ? input.description : current.description,
    dueDate: input.dueDate !== undefined ? input.dueDate : current.due_date,
    priority: input.priority ?? current.priority,
    tags: input.tags ?? current.tags,
    estimatedMinutes: input.estimatedMinutes !== undefined ? input.estimatedMinutes : current.estimated_minutes,
  };
  if (!(await repo.update(pool, id, next))) throw notFound("할 일을 찾을 수 없습니다.");
  return toDto((await repo.find(pool, id))!);
}

export async function remove(pool: pg.Pool, id: string) {
  if (!(await repo.softDelete(pool, id))) throw notFound("할 일을 찾을 수 없습니다.");
}

export type CompletionAction = "complete" | "uncomplete";
export type CompletionResult = { status: number; body: { task: TaskDto; changed: boolean }; replayed: boolean };

/**
 * 완료·완료 취소. 할 일 행을 잠근 뒤 처리하므로 같은 할 일에 대한 요청은 차례로 실행된다.
 * - 같은 키를 다시 보내면 저장된 첫 응답을 그대로 돌려주고 상태를 바꾸지 않는다.
 * - 이미 목표 상태면 기록을 만들지 않는다(다른 키로 동시에 완료해도 완료 기록 1건).
 * - 다른 할 일이나 다른 동작에 쓴 키는 422로 거부한다.
 */
export async function setCompletion(
  pool: pg.Pool,
  taskId: string,
  action: CompletionAction,
  key: string,
): Promise<CompletionResult> {
  try {
    return await withTransaction(pool, async (client) => {
      const task = await repo.lockActive(client, taskId);
      if (!task) throw notFound("할 일을 찾을 수 없습니다.");

      const used = await completions.findKey(client, key);
      if (used) {
        if (used.task_id !== taskId || used.action !== action) {
          throw new HttpError(422, "idempotency_key_reused", "이 Idempotency-Key는 다른 요청에 이미 사용되었습니다. 새 키로 다시 보내세요.");
        }
        return { status: 200, body: used.response as CompletionResult["body"], replayed: true };
      }

      const target = action === "complete" ? "done" : "in_progress";
      let changed = false;
      if (task.status !== target) {
        changed = true;
        if (action === "complete") {
          const version = task.completion_version + 1;
          await completions.insertRecord(client, taskId, version, key);
          await repo.setStatus(client, taskId, "done", version);
        } else {
          await completions.cancelActive(client, taskId);
          await repo.setStatus(client, taskId, "in_progress", task.completion_version);
        }
      }
      const body = { task: toDto((await repo.find(client, taskId))!), changed };
      await completions.saveKey(client, key, taskId, action, body);
      return { status: 200, body, replayed: false };
    });
  } catch (e) {
    // 같은 키가 다른 연결에서 동시에 저장된 경우: 먼저 저장된 응답을 다시 읽어 돌려준다.
    if (pgError(e).code === "23505") {
      const used = await completions.findKey(pool, key);
      if (used && used.task_id === taskId && used.action === action) {
        return { status: 200, body: used.response as CompletionResult["body"], replayed: true };
      }
      throw new HttpError(422, "idempotency_key_reused", "이 Idempotency-Key는 다른 요청에 이미 사용되었습니다. 새 키로 다시 보내세요.");
    }
    throw e;
  }
}
