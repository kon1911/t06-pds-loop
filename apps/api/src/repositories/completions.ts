// 완료 기록과 Idempotency-Key SQL.
import type { Queryable } from "../db.ts";

export type IdempotencyRow = {
  key: string;
  task_id: string;
  action: "complete" | "uncomplete";
  response: unknown;
};

export async function findKey(db: Queryable, key: string): Promise<IdempotencyRow | null> {
  const { rows } = await db.query<IdempotencyRow>(
    "SELECT key, task_id, action, response FROM idempotency_keys WHERE key = $1",
    [key],
  );
  return rows[0] ?? null;
}

export async function saveKey(
  db: Queryable,
  key: string,
  taskId: string,
  action: IdempotencyRow["action"],
  response: unknown,
): Promise<void> {
  await db.query(
    "INSERT INTO idempotency_keys (key, task_id, action, response) VALUES ($1, $2, $3, $4)",
    [key, taskId, action, JSON.stringify(response)],
  );
}

export async function insertRecord(
  db: Queryable,
  taskId: string,
  completionVersion: number,
  key: string,
): Promise<void> {
  await db.query(
    "INSERT INTO completion_records (task_id, completion_version, idempotency_key) VALUES ($1, $2, $3)",
    [taskId, completionVersion, key],
  );
}

export type CompletionRecordRow = {
  id: string;
  completion_version: number;
  completed_at: Date;
  cancelled_at: Date | null;
};

/** 할 일의 완료 기록 전체(취소된 기록 포함). 화면에서 "완료 기록 1건"을 확인하는 데 쓴다(C21). */
export async function listByTask(db: Queryable, taskId: string): Promise<CompletionRecordRow[]> {
  const { rows } = await db.query<CompletionRecordRow>(
    `SELECT id, completion_version, completed_at, cancelled_at
       FROM completion_records WHERE task_id = $1 ORDER BY completion_version`,
    [taskId],
  );
  return rows;
}

/** 현재 유효한(취소되지 않은) 완료 기록을 취소 처리한다. */
export async function cancelActive(db: Queryable, taskId: string): Promise<void> {
  await db.query(
    "UPDATE completion_records SET cancelled_at = now() WHERE task_id = $1 AND cancelled_at IS NULL",
    [taskId],
  );
}
