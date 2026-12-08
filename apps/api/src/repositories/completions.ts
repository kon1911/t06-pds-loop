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

/** 현재 유효한(취소되지 않은) 완료 기록을 취소 처리한다. */
export async function cancelActive(db: Queryable, taskId: string): Promise<void> {
  await db.query(
    "UPDATE completion_records SET cancelled_at = now() WHERE task_id = $1 AND cancelled_at IS NULL",
    [taskId],
  );
}
