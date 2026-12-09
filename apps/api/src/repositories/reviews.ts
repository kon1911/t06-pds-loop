// 회고 SQL. T07 확장 지점: 소유자 조건은 이 파일의 WHERE에 추가한다(계획을 거쳐 판정).
import type { Queryable } from "../db.ts";

export type ReviewRow = {
  id: string;
  plan_id: string;
  period_start: string;
  period_end: string;
  went_well: string | null;
  to_improve: string | null;
  gap_note: string | null;
  blocker_note: string | null;
  improvement: string | null;
  applied_plan_id: string | null;
  created_at: Date;
  updated_at: Date;
};

export type ReviewFields = {
  periodStart: string;
  periodEnd: string;
  wentWell: string | null;
  toImprove: string | null;
  gapNote: string | null;
  blockerNote: string | null;
  improvement: string | null;
};

const COLUMNS = `id, plan_id, period_start, period_end, went_well, to_improve, gap_note, blocker_note,
  improvement, applied_plan_id, created_at, updated_at`;

export async function listByPlan(db: Queryable, planId: string): Promise<ReviewRow[]> {
  const { rows } = await db.query<ReviewRow>(
    `SELECT ${COLUMNS} FROM reviews WHERE plan_id = $1
      ORDER BY period_start DESC, created_at DESC, id`,
    [planId],
  );
  return rows;
}

export async function find(db: Queryable, id: string, lock = false): Promise<ReviewRow | null> {
  const { rows } = await db.query<ReviewRow>(
    `SELECT ${COLUMNS} FROM reviews WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  return rows[0] ?? null;
}

export async function insert(db: Queryable, planId: string, f: ReviewFields): Promise<ReviewRow> {
  const { rows } = await db.query<ReviewRow>(
    `INSERT INTO reviews (plan_id, period_start, period_end, went_well, to_improve, gap_note, blocker_note, improvement)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
    [planId, f.periodStart, f.periodEnd, f.wentWell, f.toImprove, f.gapNote, f.blockerNote, f.improvement],
  );
  return rows[0];
}

export async function update(db: Queryable, id: string, f: ReviewFields): Promise<ReviewRow> {
  const { rows } = await db.query<ReviewRow>(
    `UPDATE reviews
        SET period_start = $2, period_end = $3, went_well = $4, to_improve = $5,
            gap_note = $6, blocker_note = $7, improvement = $8
      WHERE id = $1
      RETURNING ${COLUMNS}`,
    [id, f.periodStart, f.periodEnd, f.wentWell, f.toImprove, f.gapNote, f.blockerNote, f.improvement],
  );
  return rows[0];
}

/** 아직 반영하지 않은 회고에만 반영 계획을 연결한다(조건부 UPDATE). 이미 연결돼 있으면 null. */
export async function setAppliedPlan(db: Queryable, id: string, planId: string): Promise<ReviewRow | null> {
  const { rows } = await db.query<ReviewRow>(
    `UPDATE reviews SET applied_plan_id = $2
      WHERE id = $1 AND applied_plan_id IS NULL
      RETURNING ${COLUMNS}`,
    [id, planId],
  );
  return rows[0] ?? null;
}
