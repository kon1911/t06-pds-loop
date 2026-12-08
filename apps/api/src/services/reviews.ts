// 회고 CRUD와 회고 집계. 개선점을 다음 계획에 반영(applied_plan_id)하는 기능은 STEP 07이다.
import type pg from "pg";
import type { Queryable } from "../db.ts";
import { badRequest, notFound } from "../errors.ts";
import * as plans from "../repositories/plans.ts";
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

export async function create(pool: pg.Pool, planId: string, input: ReviewFields) {
  await requirePlan(pool, planId);
  assertPeriod(input);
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
