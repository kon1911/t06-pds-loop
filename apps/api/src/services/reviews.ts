// 회고 CRUD, 회고 집계(계획 하나·기간별), 지표별 근거(C83), 차트 데이터, 개선점을 다음 계획에 반영(C33).
import type pg from "pg";
import { withTransaction, type Queryable } from "../db.ts";
import { HttpError, badRequest, notFound } from "../errors.ts";
import * as plans from "../repositories/plans.ts";
import type { PlanFields } from "../repositories/plans.ts";
import { toDto as planDto } from "./plans.ts";
import * as repo from "../repositories/reviews.ts";
import type { ReviewFields, ReviewRow } from "../repositories/reviews.ts";
import * as summary from "../repositories/reviewSummary.ts";

export function toDto(r: ReviewRow) {
  return {
    id: r.id,
    planId: r.plan_id,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    wentWell: r.went_well,
    toImprove: r.to_improve,
    gapNote: r.gap_note,
    blockerNote: r.blocker_note,
    improvement: r.improvement,
    appliedPlanId: r.applied_plan_id,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

function assertPeriod(f: { periodStart: string; periodEnd: string }) {
  if (f.periodEnd < f.periodStart) throw badRequest("invalid_period", "회고 기간의 종료일은 시작일과 같거나 늦어야 합니다.");
}

async function requirePlan(db: Queryable, planId: string) {
  if (!(await plans.find(db, planId))) throw notFound("계획을 찾을 수 없습니다.");
}

export async function list(pool: pg.Pool, planId: string) {
  await requirePlan(pool, planId);
  return (await repo.listByPlan(pool, planId)).map(toDto);
}

export async function get(pool: pg.Pool, id: string) {
  const row = await repo.find(pool, id);
  if (!row) throw notFound("회고를 찾을 수 없습니다.");
  return toDto(row);
}

/**
 * 개선점 최대 글자 수. 반영할 때 새 계획의 성공 기준(최대 2000자)으로 넘어가므로 그 한도 이하로 둔다.
 * 원문(카드 4) "개선점 한 줄"에 맞춰 짧은 한 줄로 제한한다.
 */
export const IMPROVEMENT_MAX = 300;

/** 다음 계획에 반영할 개선점은 필수(C33). */
function assertImprovement(f: { improvement: string | null }) {
  if (!f.improvement || !f.improvement.trim()) {
    throw badRequest("improvement_required", "다음 계획에 반영할 개선점을 한 줄로 적으세요.");
  }
}

/**
 * 새로 입력한 개선점은 한 줄이어야 한다(줄바꿈이 있으면 저장 거부).
 * 입력에 개선점이 없을 때(다른 칸만 수정)는 검사하지 않는다: 규칙 이전에 저장된 여러 줄 개선점도 다른 칸은 고칠 수 있다.
 */
function assertSingleLine(improvement: string | null | undefined) {
  if (improvement && /[\r\n\u2028\u2029]/.test(improvement)) {
    throw badRequest("improvement_single_line", "개선점은 한 줄로 적으세요. 줄바꿈은 넣을 수 없습니다.");
  }
}

export async function create(pool: pg.Pool, planId: string, input: ReviewFields) {
  await requirePlan(pool, planId);
  assertPeriod(input);
  assertImprovement(input);
  assertSingleLine(input.improvement);
  return toDto(await repo.insert(pool, planId, input));
}

export async function update(pool: pg.Pool, id: string, input: Partial<ReviewFields>) {
  const current = await repo.find(pool, id);
  if (!current) throw notFound("회고를 찾을 수 없습니다.");
  const pick = <K extends keyof ReviewFields>(k: K, fallback: ReviewFields[K]) => (input[k] !== undefined ? input[k] : fallback);
  const next: ReviewFields = {
    periodStart: pick("periodStart", current.period_start),
    periodEnd: pick("periodEnd", current.period_end),
    wentWell: pick("wentWell", current.went_well),
    toImprove: pick("toImprove", current.to_improve),
    gapNote: pick("gapNote", current.gap_note),
    blockerNote: pick("blockerNote", current.blocker_note),
    improvement: pick("improvement", current.improvement),
  };
  assertPeriod(next);
  assertImprovement(next);
  assertSingleLine(input.improvement);
  return toDto(await repo.update(pool, id, next));
}

/** Asia/Seoul 기준 오늘('YYYY-MM-DD'). now는 테스트에서 주입한다. */
export function seoulToday(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * 계획 ID 목록에 대한 회고 집계(C28~C32). 지금은 계획 1개로만 호출한다.
 * STEP 06 기간별 회고는 기간이 겹치는 계획 ID 목록으로 이 함수를 그대로 호출한다.
 */
export async function summarizePlans(db: Queryable, planIds: string[], now: Date) {
  const today = seoulToday(now);
  const r = await summary.summarize(db, planIds, today);
  return {
    today,
    // 완료율(%) = 완료 ÷ 계획 수 × 100, 소수 첫째 자리 반올림. 계획 수가 0이면 0.
    completionRate: r.planned ? Math.round((r.completed / r.planned) * 1000) / 10 : 0,
    taskCount: r.planned,
    completedCount: r.completed,
    lateCount: r.late,
    blockedCount: r.blocked,
    expectedMinutes: r.expected_minutes,
    actualMinutes: r.actual_minutes,
    differenceMinutes: r.actual_minutes - r.expected_minutes,
  };
}

export async function planSummary(pool: pg.Pool, planId: string, now: Date) {
  await requirePlan(pool, planId);
  return { planIds: [planId], ...(await summarizePlans(pool, [planId], now)) };
}

/** 회고 대상 범위: 계획 하나 또는 기간(겹치는 계획들). */
export type Scope = { planId: string } | { from: string; to: string };

export async function resolveScope(db: Queryable, scope: Scope) {
  if ("planId" in scope) {
    const plan = await plans.find(db, scope.planId);
    if (!plan) throw notFound("계획을 찾을 수 없습니다.");
    return {
      kind: "plan" as const,
      planIds: [plan.id],
      plans: [{ id: plan.id, title: plan.title, startDate: plan.start_date, endDate: plan.end_date, status: plan.status }],
    };
  }
  if (scope.to < scope.from) throw badRequest("invalid_period", "기간의 끝은 시작과 같거나 늦어야 합니다.");
  const rows = await summary.plansOverlapping(db, scope.from, scope.to);
  return {
    kind: "period" as const,
    from: scope.from,
    to: scope.to,
    planIds: rows.map((r) => r.id),
    plans: rows.map((r) => ({ id: r.id, title: r.title, startDate: r.start_date, endDate: r.end_date, status: r.status })),
  };
}

/** 범위 회고 집계. 계획 하나든 기간이든 summarizePlans 하나로 계산한다. */
export async function scopeSummary(pool: pg.Pool, scope: Scope, now: Date) {
  const target = await resolveScope(pool, scope);
  return { ...target, ...(await summarizePlans(pool, target.planIds, now)) };
}

export const METRICS = ["planned", "completed", "late", "blocked", "expected", "actual", "difference"] as const;
export type MetricKey = (typeof METRICS)[number];

/**
 * 지표별 근거(C83). 집계와 같은 WHERE 조건(reviewSummary.METRIC_WHERE)으로 목록을 만들고,
 * 목록의 개수 또는 합계(listTotal)와 회고 값(value)을 함께 돌려준다. 둘은 항상 같아야 한다.
 */
export async function metricEvidence(pool: pg.Pool, scope: Scope, metric: MetricKey, now: Date) {
  const target = await resolveScope(pool, scope);
  const today = seoulToday(now);
  const s = await summarizePlans(pool, target.planIds, now);
  const taskItem = (r: summary.EvidenceRow) => {
    const expected = r.estimated_minutes ?? 0;
    return {
      kind: "task" as const,
      id: r.id,
      planId: r.plan_id,
      title: r.title,
      status: r.status,
      dueDate: r.due_date,
      estimatedMinutes: r.estimated_minutes,
      actualMinutes: r.actual_minutes,
      differenceMinutes: r.actual_minutes - expected,
    };
  };
  const base = { ...target, today, metric };
  switch (metric) {
    case "planned":
    case "completed":
    case "late":
    case "blocked": {
      const items = (await summary.evidence(pool, metric, target.planIds, today)).map(taskItem);
      const value = { planned: s.taskCount, completed: s.completedCount, late: s.lateCount, blocked: s.blockedCount }[metric];
      return { ...base, unit: "count" as const, value, listTotal: items.length, items };
    }
    case "expected": {
      const items = (await summary.evidence(pool, "planned", target.planIds, today)).map(taskItem);
      return { ...base, unit: "minutes" as const, value: s.expectedMinutes, listTotal: items.reduce((n, i) => n + (i.estimatedMinutes ?? 0), 0), items };
    }
    case "difference": {
      const items = (await summary.evidence(pool, "planned", target.planIds, today)).map(taskItem);
      return { ...base, unit: "minutes" as const, value: s.differenceMinutes, listTotal: items.reduce((n, i) => n + i.differenceMinutes, 0), items };
    }
    case "actual": {
      const items = (await summary.logEvidence(pool, target.planIds, today)).map(logItem);
      return { ...base, unit: "minutes" as const, value: s.actualMinutes, listTotal: items.reduce((n, i) => n + i.actualMinutes, 0), items };
    }
  }
}

const logItem = (r: summary.LogEvidenceRow) => ({
  kind: "log" as const,
  id: r.id,
  taskId: r.task_id,
  taskTitle: r.task_title,
  planId: r.plan_id,
  startedAt: r.started_at.toISOString(),
  endedAt: r.ended_at.toISOString(),
  actualMinutes: r.actual_minutes,
  actualMinutesManual: r.actual_minutes_manual,
  blockerReason: r.blocker_reason,
});

/** 차트 데이터: 할 일별 예상 대 실제, 상태별 분포, 막힘 사유 목록. 모두 서버 계산. */
export async function charts(pool: pg.Pool, scope: Scope, now: Date) {
  const target = await resolveScope(pool, scope);
  const today = seoulToday(now);
  const [byTask, status, blockers] = await Promise.all([
    summary.evidence(pool, "planned", target.planIds, today),
    summary.statusBreakdown(pool, target.planIds, today),
    summary.logEvidence(pool, target.planIds, today, true),
  ]);
  return {
    ...target,
    today,
    byTask: byTask.map((r) => ({
      taskId: r.id,
      title: r.title,
      expectedMinutes: r.estimated_minutes ?? 0,
      actualMinutes: r.actual_minutes,
      differenceMinutes: r.actual_minutes - (r.estimated_minutes ?? 0),
    })),
    status: { done: status.done, late: status.late, inProgress: status.in_progress },
    blockers: blockers.map(logItem),
  };
}

/**
 * 개선점을 다음 계획에 반영(C33). 한 트랜잭션에서 회고 행을 잠그고(FOR UPDATE),
 * 새 계획(source_review_id = 회고) + V1 버전을 만든 뒤 회고의 applied_plan_id를 연결한다.
 * 이미 반영한 회고는 409. 동시에 두 번 요청해도 두 번째는 잠금을 기다린 뒤 409가 된다.
 */
export async function applyToNextPlan(pool: pg.Pool, reviewId: string, input: PlanFields) {
  if (input.endDate < input.startDate) throw badRequest("invalid_period", "종료일은 시작일과 같거나 늦어야 합니다.");
  return withTransaction(pool, async (client) => {
    const review = await repo.find(client, reviewId, true);
    if (!review) throw notFound("회고를 찾을 수 없습니다.");
    if (review.applied_plan_id) {
      throw new HttpError(409, "review_already_applied", "이 회고의 개선점은 이미 다음 계획에 반영했습니다.", {
        appliedPlanId: review.applied_plan_id,
      });
    }
    // 규칙 이전에 저장된 여러 줄·긴 개선점도 반영은 거부하지 않는다(필수 여부만 본다).
    assertImprovement(review);
    const plan = await plans.insert(client, input, review.id);
    await plans.appendVersion(client, plan.id, "회고 개선점 반영으로 생성");
    const linked = await repo.setAppliedPlan(client, review.id, plan.id);
    if (!linked) throw new HttpError(409, "review_already_applied", "이 회고의 개선점은 이미 다음 계획에 반영했습니다.");
    return { plan: planDto(plan), review: toDto(linked) };
  });
}
