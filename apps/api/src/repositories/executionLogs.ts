// 실행 기록 SQL은 이 파일에만 둔다. 모든 쿼리는 매개변수화한다.
// T07 확장 지점: 각 함수에 소유자 조건(ownerId)을 추가할 곳이 이 계층이다(ARCHITECTURE.md).
import type pg from "pg";

export type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

export type ExecutionLogRow = {
  id: string;
  task_id: string;
  started_at: Date;
  ended_at: Date;
  actual_minutes: number;
  actual_minutes_manual: boolean;
  blocker_reason: string | null;
  memo: string | null;
  created_at: Date;
};

const COLUMNS = `id, task_id, started_at, ended_at, actual_minutes, actual_minutes_manual,
  blocker_reason, memo, created_at`;

/** 삭제되지 않은 할 일이 있는지 확인한다. */
export async function activeTaskExists(db: Queryable, taskId: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "SELECT 1 FROM tasks WHERE id = $1 AND deleted_at IS NULL",
    [taskId],
  );
  return (rowCount ?? 0) > 0;
}

export async function listByTask(db: Queryable, taskId: string): Promise<ExecutionLogRow[]> {
  const { rows } = await db.query<ExecutionLogRow>(
    `SELECT ${COLUMNS} FROM execution_logs WHERE task_id = $1 ORDER BY started_at, created_at`,
    [taskId],
  );
  return rows;
}

export type PlanExecutionLogRow = ExecutionLogRow & { task_title: string };

/** 계획에 속한 실행 기록 전체(삭제된 할 일의 기록은 뺀다). 할 일 제목을 함께 돌려준다(카드 3 양방향 이동). */
export async function listByPlan(db: Queryable, planId: string): Promise<PlanExecutionLogRow[]> {
  const { rows } = await db.query<PlanExecutionLogRow>(
    `SELECT ${COLUMNS.split(",").map((c) => "e." + c.trim()).join(", ")}, t.title AS task_title
       FROM execution_logs e
       JOIN tasks t ON t.id = e.task_id AND t.deleted_at IS NULL
      WHERE t.plan_id = $1
      ORDER BY e.started_at, e.created_at, e.id`,
    [planId],
  );
  return rows;
}

export async function findForUpdate(db: Queryable, id: string): Promise<ExecutionLogRow | null> {
  const { rows } = await db.query<ExecutionLogRow>(
    // 삭제된 할 일의 실행 기록은 수정·되돌리기 대상이 아니다(404).
    `SELECT ${COLUMNS} FROM execution_logs e
      WHERE e.id = $1
        AND EXISTS (SELECT 1 FROM tasks t WHERE t.id = e.task_id AND t.deleted_at IS NULL)
      FOR UPDATE`,
    [id],
  );
  return rows[0] ?? null;
}

export type InsertExecutionLog = {
  taskId: string;
  startedAt: string;
  endedAt: string;
  /** null이면 DB 트리거가 종료 − 시작으로 계산한다(자동 계산). */
  actualMinutes: number | null;
  blockerReason: string | null;
  memo: string | null;
};

export async function insert(db: Queryable, input: InsertExecutionLog): Promise<ExecutionLogRow> {
  const { rows } = await db.query<ExecutionLogRow>(
    `INSERT INTO execution_logs
       (task_id, started_at, ended_at, actual_minutes, actual_minutes_manual, blocker_reason, memo)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${COLUMNS}`,
    [
      input.taskId,
      input.startedAt,
      input.endedAt,
      input.actualMinutes,
      input.actualMinutes !== null,
      input.blockerReason,
      input.memo,
    ],
  );
  return rows[0];
}

export type UpdateExecutionLog = {
  startedAt: string | Date;
  endedAt: string | Date;
  /** null이면 DB 트리거가 다시 계산한다. */
  actualMinutes: number | null;
  actualMinutesManual: boolean;
  blockerReason: string | null;
  memo: string | null;
};

export async function update(
  db: Queryable,
  id: string,
  input: UpdateExecutionLog,
): Promise<ExecutionLogRow> {
  const { rows } = await db.query<ExecutionLogRow>(
    `UPDATE execution_logs
        SET started_at = $2, ended_at = $3, actual_minutes = $4, actual_minutes_manual = $5,
            blocker_reason = $6, memo = $7
      WHERE id = $1
      RETURNING ${COLUMNS}`,
    [
      id,
      input.startedAt,
      input.endedAt,
      input.actualMinutes,
      input.actualMinutesManual,
      input.blockerReason,
      input.memo,
    ],
  );
  return rows[0];
}

/** 시각 범위의 상한(분, 내림)을 DB와 같은 식으로 계산한다. 오류 안내에만 쓴다. */
export async function minutesBetween(
  db: Queryable,
  startedAt: string | Date,
  endedAt: string | Date,
): Promise<number> {
  const { rows } = await db.query<{ minutes: number }>(
    "SELECT floor(extract(epoch FROM ($2::timestamptz - $1::timestamptz)) / 60)::integer AS minutes",
    [startedAt, endedAt],
  );
  return rows[0].minutes;
}
