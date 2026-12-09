// 회고 집계 SQL(C28~C32). 집계는 서버의 이 파일 한 곳에서만 계산한다.
// 대상 범위는 "계획 ID 목록"으로 받는다. 계획 하나의 회고는 [계획 ID], 기간별 회고는 기간이 겹치는 계획들의
// ID 목록을 넘겨 같은 함수를 그대로 쓴다(STEP 04). 할 일을 날짜로 자르지 않는다.
// 지표별 근거 목록(C83)과 차트 데이터도 아래 같은 WHERE 조건으로 만든다. 조건을 두 곳에 따로 쓰지 않는다.
import type { Queryable } from "../db.ts";

export type Metric = "planned" | "completed" | "late" | "blocked";

/**
 * 항목별 WHERE 조건. t = tasks 별칭, p = PARAMS의 매개변수 행(p.plan_ids = 계획 ID 배열,
 * p.today = 서울 기준 오늘). 모든 조건은 범위 조건(scope)을 포함한다.
 */
const SCOPE = `t.plan_id = ANY(p.plan_ids) AND t.deleted_at IS NULL`;
export const METRIC_WHERE: Record<Metric, string> = {
  // C28 계획 수: 선택한 계획의 삭제되지 않은 할 일
  planned: SCOPE,
  // C29 완료 수: 현재 상태가 done(완료 취소하면 바로 빠진다)
  completed: `${SCOPE} AND t.status = 'done'`,
  // C30 지연 수: 미완료이면서 마감일 < 서울 기준 오늘(오늘 마감은 지연 아님, 완료는 제외)
  late: `${SCOPE} AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date < p.today`,
  // C31 막힘 수: 막힘 사유가 있는 실행 기록이 한 건 이상인 할 일(할 일 단위로 한 번만)
  blocked: `${SCOPE} AND EXISTS (
    SELECT 1 FROM execution_logs e WHERE e.task_id = t.id AND e.blocker_reason IS NOT NULL)`,
};

/** 매개변수를 한 번만 받아 모든 조건이 같은 값을 보게 한다. $1 = uuid[], $2 = 'YYYY-MM-DD'. */
const PARAMS = `WITH p AS (SELECT $1::uuid[] AS plan_ids, $2::date AS today)`;

export type SummaryRow = {
  planned: number;
  completed: number;
  late: number;
  blocked: number;
  expected_minutes: number;
  actual_minutes: number;
};

/**
 * C32: 예상 시간은 할 일만, 실제 시간은 실행 기록만 따로 더한다(조인 중복 합산 방지).
 * 대상이 없으면 COUNT·COALESCE로 모두 0이다.
 */
export async function summarize(db: Queryable, planIds: string[], today: string): Promise<SummaryRow> {
  const { rows } = await db.query<SummaryRow>(
    `${PARAMS}
     SELECT
       (SELECT COUNT(*) FROM tasks t WHERE ${METRIC_WHERE.planned})   AS planned,
       (SELECT COUNT(*) FROM tasks t WHERE ${METRIC_WHERE.completed}) AS completed,
       (SELECT COUNT(*) FROM tasks t WHERE ${METRIC_WHERE.late})      AS late,
       (SELECT COUNT(*) FROM tasks t WHERE ${METRIC_WHERE.blocked})   AS blocked,
       (SELECT COALESCE(SUM(t.estimated_minutes), 0) FROM tasks t WHERE ${METRIC_WHERE.planned}) AS expected_minutes,
       (SELECT COALESCE(SUM(x.actual_minutes), 0)
          FROM execution_logs x JOIN tasks t ON t.id = x.task_id
         WHERE ${METRIC_WHERE.planned}) AS actual_minutes
       FROM p`,
    [planIds, today],
  );
  return rows[0];
}

export type EvidenceRow = {
  id: string;
  plan_id: string;
  title: string;
  status: "in_progress" | "done";
  due_date: string | null;
  estimated_minutes: number | null;
  actual_minutes: number;
};

export type LogEvidenceRow = {
  id: string;
  task_id: string;
  task_title: string;
  plan_id: string;
  started_at: Date;
  ended_at: Date;
  actual_minutes: number;
  actual_minutes_manual: boolean;
  blocker_reason: string | null;
};

/**
 * 실행 기록 단위 근거(실제 시간 C32, 막힘 사유 목록). 대상 할 일 조건은 METRIC_WHERE.planned 그대로,
 * onlyBlocked면 막힘 사유가 있는 기록만.
 */
export async function logEvidence(
  db: Queryable,
  planIds: string[],
  today: string,
  onlyBlocked = false,
): Promise<LogEvidenceRow[]> {
  const { rows } = await db.query<LogEvidenceRow>(
    `${PARAMS}
     SELECT x.id, x.task_id, t.title AS task_title, t.plan_id, x.started_at, x.ended_at,
            x.actual_minutes, x.actual_minutes_manual, x.blocker_reason
       FROM p, execution_logs x JOIN tasks t ON t.id = x.task_id
      WHERE ${METRIC_WHERE.planned}${onlyBlocked ? " AND x.blocker_reason IS NOT NULL" : ""}
      ORDER BY x.started_at, x.created_at, x.id`,
    [planIds, today],
  );
  return rows;
}

export type StatusRow = { done: number; late: number; in_progress: number };

/** 상태별 분포(차트): 완료 / 지연(미완료·마감 지남) / 진행 중(그 밖의 미완료). 세 값의 합 = 계획 수. */
export async function statusBreakdown(db: Queryable, planIds: string[], today: string): Promise<StatusRow> {
  const { rows } = await db.query<StatusRow>(
    `${PARAMS}
     SELECT
       (SELECT COUNT(*) FROM tasks t WHERE ${METRIC_WHERE.completed})::int AS done,
       (SELECT COUNT(*) FROM tasks t WHERE ${METRIC_WHERE.late})::int AS late,
       (SELECT COUNT(*) FROM tasks t WHERE ${METRIC_WHERE.planned} AND t.status <> 'done'
          AND NOT (${METRIC_WHERE.late}))::int AS in_progress
       FROM p`,
    [planIds, today],
  );
  return rows[0];
}

export type PeriodPlanRow = { id: string; title: string; start_date: string; end_date: string; status: string };

/** 기간별 회고 대상: 계획 기간이 [from, to]와 하루라도 겹치는 계획(보관 포함). */
export async function plansOverlapping(db: Queryable, from: string, to: string): Promise<PeriodPlanRow[]> {
  const { rows } = await db.query<PeriodPlanRow>(
    `SELECT id, title, start_date, end_date, status FROM plans
      WHERE start_date <= $2::date AND end_date >= $1::date
      ORDER BY start_date, created_at, id`,
    [from, to],
  );
  return rows;
}

/** 항목별 근거 목록. 집계와 같은 METRIC_WHERE를 쓰므로 목록 길이 = 집계 값이다(STEP 06 화면용). */
export async function evidence(db: Queryable, metric: Metric, planIds: string[], today: string): Promise<EvidenceRow[]> {
  const { rows } = await db.query<EvidenceRow>(
    `${PARAMS}
     SELECT t.id, t.plan_id, t.title, t.status, t.due_date, t.estimated_minutes,
            (SELECT COALESCE(SUM(x.actual_minutes), 0) FROM execution_logs x WHERE x.task_id = t.id) AS actual_minutes
       FROM p, tasks t
      WHERE ${METRIC_WHERE[metric]}
      ORDER BY t.created_at, t.id`,
    [planIds, today],
  );
  return rows;
}
