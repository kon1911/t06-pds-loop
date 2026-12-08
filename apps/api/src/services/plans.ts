// 계획 규칙: 생성 시 V1, 수정·보관마다 새 버전(같은 트랜잭션). 수정은 변경 사유 필수(C08).
import type pg from "pg";
import { withTransaction } from "../db.ts";
import { badRequest, HttpError, notFound, pgError } from "../errors.ts";
import * as repo from "../repositories/plans.ts";
import type { PlanFields, PlanRow, PlanVersionRow } from "../repositories/plans.ts";

export type PlanDto = {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  priority: PlanRow["priority"];
  successCriteria: string | null;
  estimatedMinutes: number;
  currentVersion: number;
  sourceReviewId: string | null;
  status: PlanRow["status"];
  createdAt: string;
  updatedAt: string;
};

export function toDto(r: PlanRow): PlanDto {
  return {
    id: r.id,
    title: r.title,
    startDate: r.start_date,
    endDate: r.end_date,
    priority: r.priority,
    successCriteria: r.success_criteria,
    estimatedMinutes: r.estimated_minutes,
    currentVersion: r.current_version,
    sourceReviewId: r.source_review_id,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

const versionDto = (v: PlanVersionRow) => ({
  id: v.id,
  planId: v.plan_id,
  versionNo: v.version_no,
  snapshot: v.snapshot,
  changeReason: v.change_reason,
  createdAt: v.created_at.toISOString(),
});

function assertPeriod(startDate: string, endDate: string) {
  if (endDate < startDate) throw badRequest("invalid_period", "종료일은 시작일과 같거나 늦어야 합니다.");
}

export async function list(pool: pg.Pool, status: "active" | "archived" | "all") {
  return (await repo.list(pool, status)).map(toDto);
}

export async function get(pool: pg.Pool, id: string) {
  const row = await repo.find(pool, id);
  if (!row) throw notFound("계획을 찾을 수 없습니다.");
  return toDto(row);
}

export async function create(pool: pg.Pool, input: PlanFields) {
  assertPeriod(input.startDate, input.endDate);
  return withTransaction(pool, async (client) => {
    const row = await repo.insert(client, input);
    await repo.appendVersion(client, row.id, "계획 생성");
    return toDto(row);
  });
}

export type UpdateInput = Partial<PlanFields> & { changeReason: string; expectedVersion?: number };

export async function update(pool: pg.Pool, id: string, input: UpdateInput) {
  return withTransaction(pool, async (client) => {
    const current = await repo.find(client, id, true);
    if (!current) throw notFound("계획을 찾을 수 없습니다.");
    if (input.expectedVersion !== undefined && input.expectedVersion !== current.current_version) {
      throw new HttpError(409, "version_conflict", "다른 곳에서 계획이 먼저 수정되었습니다. 새로 불러온 뒤 다시 수정하세요.", {
        currentVersion: current.current_version,
      });
    }
    const next = {
      title: input.title ?? current.title,
      startDate: input.startDate ?? current.start_date,
      endDate: input.endDate ?? current.end_date,
      priority: input.priority ?? current.priority,
      successCriteria: input.successCriteria !== undefined ? input.successCriteria : current.success_criteria,
      estimatedMinutes: input.estimatedMinutes ?? current.estimated_minutes,
      status: current.status,
    };
    assertPeriod(next.startDate, next.endDate);
    const row = await repo.updateAndBump(client, id, next);
    await repo.appendVersion(client, id, input.changeReason);
    return toDto(row);
  }).catch((e) => {
    if (pgError(e).code === "23514") throw badRequest("constraint_violation", "입력값이 저장 규칙에 맞지 않습니다.");
    throw e;
  });
}

export async function archive(pool: pg.Pool, id: string, changeReason: string) {
  return withTransaction(pool, async (client) => {
    const current = await repo.find(client, id, true);
    if (!current) throw notFound("계획을 찾을 수 없습니다.");
    if (current.status === "archived") return toDto(current);
    const row = await repo.updateAndBump(client, id, {
      title: current.title,
      startDate: current.start_date,
      endDate: current.end_date,
      priority: current.priority,
      successCriteria: current.success_criteria,
      estimatedMinutes: current.estimated_minutes,
      status: "archived",
    });
    await repo.appendVersion(client, id, changeReason);
    return toDto(row);
  });
}

export async function versions(pool: pg.Pool, id: string) {
  if (!(await repo.find(pool, id))) throw notFound("계획을 찾을 수 없습니다.");
  return (await repo.listVersions(pool, id)).map(versionDto);
}
