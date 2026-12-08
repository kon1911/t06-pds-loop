// 할 일 SQL. 삭제된 할 일(deleted_at IS NOT NULL)은 어떤 조회에도 나오지 않는다.
// T07 확장 지점: 소유자 조건은 이 파일의 WHERE(plan을 거쳐)에 추가한다.
import type { Queryable } from "../db.ts";

export type TaskRow = {
  id: string;
  plan_id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: "high" | "medium" | "low";
  tags: string[];
  estimated_minutes: number | null;
  status: "in_progress" | "done";
  completion_version: number;
  created_at: Date;
  updated_at: Date;
  actual_minutes_total: number;
  execution_log_count: number;
};

const SELECT = `SELECT t.id, t.plan_id, t.title, t.description, t.due_date, t.priority, t.tags,
    t.estimated_minutes, t.status, t.completion_version, t.created_at, t.updated_at,
    COALESCE(l.actual_minutes_total, 0)::int AS actual_minutes_total,
    COALESCE(l.execution_log_count, 0)::int AS execution_log_count
  FROM tasks t
  LEFT JOIN LATERAL (
    SELECT SUM(e.actual_minutes) AS actual_minutes_total, COUNT(*) AS execution_log_count
      FROM execution_logs e WHERE e.task_id = t.id
  ) l ON true`;

export type SortKey = "created_at" | "due_date" | "priority" | "title" | "estimated_minutes";

// 정렬 식은 고정 목록에서만 고른다(사용자 입력을 SQL에 직접 넣지 않는다).
const SORT_EXPR: Record<SortKey, string> = {
  created_at: "t.created_at",
  due_date: "t.due_date",
  priority: "CASE t.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END",
  title: 't.title COLLATE "C"',
  estimated_minutes: "t.estimated_minutes",
};

export type ListFilter = {
  q?: string;
  status?: "in_progress" | "done";
  priority?: "high" | "medium" | "low";
  tag?: string;
  dueFrom?: string;
  dueTo?: string;
  sort: SortKey;
  dir: "asc" | "desc";
};

/** LIKE 패턴의 특수 문자(%, _, \)를 문자 그대로 찾도록 이스케이프한다. */
export function likePattern(q: string) {
  return "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
}

/**
 * 계획별 할 일 목록.
 * 정렬: 선택한 기준 → created_at ASC → id ASC(고정 보조 기준). 값이 없는 행(마감일·예상 시간 미입력)은
 * 방향과 관계없이 항상 마지막(NULLS LAST)에 둔다.
 */
export async function listByPlan(db: Queryable, planId: string, f: ListFilter): Promise<TaskRow[]> {
  const where = ["t.plan_id = $1", "t.deleted_at IS NULL"];
  const params: unknown[] = [planId];
  const add = (sql: (n: number) => string, value: unknown) => {
    params.push(value);
    where.push(sql(params.length));
  };
  if (f.q) add((n) => `(t.title ILIKE $${n} ESCAPE '\\' OR COALESCE(t.description, '') ILIKE $${n} ESCAPE '\\')`, likePattern(f.q));
  if (f.status) add((n) => `t.status = $${n}`, f.status);
  if (f.priority) add((n) => `t.priority = $${n}`, f.priority);
  if (f.tag) add((n) => `t.tags @> ARRAY[$${n}::text]`, f.tag);
  if (f.dueFrom) add((n) => `t.due_date >= $${n}`, f.dueFrom);
  if (f.dueTo) add((n) => `t.due_date <= $${n}`, f.dueTo);
  const dir = f.dir === "desc" ? "DESC" : "ASC";
  const { rows } = await db.query<TaskRow>(
    `${SELECT} WHERE ${where.join(" AND ")}
      ORDER BY ${SORT_EXPR[f.sort]} ${dir} NULLS LAST, t.created_at ASC, t.id ASC`,
    params,
  );
  return rows;
}

export async function find(db: Queryable, id: string): Promise<TaskRow | null> {
  const { rows } = await db.query<TaskRow>(`${SELECT} WHERE t.id = $1 AND t.deleted_at IS NULL`, [id]);
  return rows[0] ?? null;
}

/** 완료 처리용: 할 일 행을 잠근다(같은 할 일에 대한 요청을 차례로 처리). */
export async function lockActive(
  db: Queryable,
  id: string,
): Promise<{ id: string; status: TaskRow["status"]; completion_version: number } | null> {
  const { rows } = await db.query<{ id: string; status: TaskRow["status"]; completion_version: number }>(
    "SELECT id, status, completion_version FROM tasks WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    [id],
  );
  return rows[0] ?? null;
}

export type TaskFields = {
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: "high" | "medium" | "low";
  tags: string[];
  estimatedMinutes: number | null;
};

export async function insert(db: Queryable, planId: string, f: TaskFields): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO tasks (plan_id, title, description, due_date, priority, tags, estimated_minutes)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [planId, f.title, f.description, f.dueDate, f.priority, f.tags, f.estimatedMinutes],
  );
  return rows[0].id;
}

export async function update(db: Queryable, id: string, f: TaskFields): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE tasks SET title = $2, description = $3, due_date = $4, priority = $5, tags = $6,
            estimated_minutes = $7
      WHERE id = $1 AND deleted_at IS NULL`,
    [id, f.title, f.description, f.dueDate, f.priority, f.tags, f.estimatedMinutes],
  );
  return (rowCount ?? 0) > 0;
}

export async function softDelete(db: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "UPDATE tasks SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL",
    [id],
  );
  return (rowCount ?? 0) > 0;
}

export async function setStatus(
  db: Queryable,
  id: string,
  status: TaskRow["status"],
  completionVersion: number,
): Promise<void> {
  await db.query("UPDATE tasks SET status = $2, completion_version = $3 WHERE id = $1", [
    id,
    status,
    completionVersion,
  ]);
}
