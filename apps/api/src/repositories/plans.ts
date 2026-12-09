// 계획·계획 버전 SQL. T07 확장 지점: 소유자 조건은 이 파일의 WHERE에 추가한다.
import type { Queryable } from "../db.ts";

export type PlanRow = {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  priority: "high" | "medium" | "low";
  success_criteria: string | null;
  estimated_minutes: number;
  current_version: number;
  source_review_id: string | null;
  status: "active" | "archived";
  created_at: Date;
  updated_at: Date;
};

export type PlanVersionRow = {
  id: string;
  plan_id: string;
  version_no: number;
  snapshot: Record<string, unknown>;
  change_reason: string | null;
  created_at: Date;
};

const COLUMNS = `id, title, start_date, end_date, priority, success_criteria, estimated_minutes,
  current_version, source_review_id, status, created_at, updated_at`;

export async function list(db: Queryable, status: "active" | "archived" | "all"): Promise<PlanRow[]> {
  const { rows } = await db.query<PlanRow>(
    `SELECT ${COLUMNS} FROM plans
      WHERE ($1 = 'all' OR status = $1)
      ORDER BY start_date DESC, created_at DESC, id`,
    [status],
  );
  return rows;
}

export async function find(db: Queryable, id: string, lock = false): Promise<PlanRow | null> {
  const { rows } = await db.query<PlanRow>(
    `SELECT ${COLUMNS} FROM plans WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  return rows[0] ?? null;
}

export type PlanFields = {
  title: string;
  startDate: string;
  endDate: string;
  priority: "high" | "medium" | "low";
  successCriteria: string | null;
  estimatedMinutes: number;
};

/** sourceReviewId: 회고 개선점을 반영해 만든 계획이면 원본 회고 ID(C33). */
export async function insert(db: Queryable, f: PlanFields, sourceReviewId: string | null = null): Promise<PlanRow> {
  const { rows } = await db.query<PlanRow>(
    `INSERT INTO plans (title, start_date, end_date, priority, success_criteria, estimated_minutes, source_review_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
    [f.title, f.startDate, f.endDate, f.priority, f.successCriteria, f.estimatedMinutes, sourceReviewId],
  );
  return rows[0];
}

/** 내용을 바꾸고 버전을 1 올린다. 새 버전 스냅샷은 appendVersion으로 같은 트랜잭션에서 추가한다. */
export async function updateAndBump(
  db: Queryable,
  id: string,
  f: PlanFields & { status: "active" | "archived" },
): Promise<PlanRow> {
  const { rows } = await db.query<PlanRow>(
    `UPDATE plans
        SET title = $2, start_date = $3, end_date = $4, priority = $5, success_criteria = $6,
            estimated_minutes = $7, status = $8, current_version = current_version + 1
      WHERE id = $1
      RETURNING ${COLUMNS}`,
    [id, f.title, f.startDate, f.endDate, f.priority, f.successCriteria, f.estimatedMinutes, f.status],
  );
  return rows[0];
}

/** 현재 계획 행 전체를 current_version 번호의 스냅샷으로 저장한다. */
export async function appendVersion(db: Queryable, planId: string, changeReason: string): Promise<void> {
  await db.query(
    `INSERT INTO plan_versions (plan_id, version_no, snapshot, change_reason)
     SELECT p.id, p.current_version, to_jsonb(p) - 'created_at' - 'updated_at', $2
       FROM plans p WHERE p.id = $1`,
    [planId, changeReason],
  );
}

export async function listVersions(db: Queryable, planId: string): Promise<PlanVersionRow[]> {
  const { rows } = await db.query<PlanVersionRow>(
    `SELECT id, plan_id, version_no, snapshot, change_reason, created_at
       FROM plan_versions WHERE plan_id = $1 ORDER BY version_no`,
    [planId],
  );
  return rows;
}
