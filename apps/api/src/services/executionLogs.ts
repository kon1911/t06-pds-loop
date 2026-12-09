// 실행 기록 규칙(계약: contracts/pds-schema-v2.json → execution_logs.rule, apiRules)
// - 생성: actualMinutes를 보내면 직접 입력, 비우면 자동 계산
// - 수정: 사용자가 실제 시간을 입력하면 값이 기존과 같아도 manual = true를 함께 보낸다
//         시각만 바뀌고 manual = false면 NULL을 보내 다시 계산, manual = true면 값 유지
//         유지한 값이 새 상한을 넘으면 DB가 거부하고, 400으로 이유를 알려 준다
// - 되돌리기: manual = false, actual_minutes = NULL로 다시 계산
import type pg from "pg";
import { badRequest, notFound, pgError } from "../errors.ts";
import * as repo from "../repositories/executionLogs.ts";
import type { ExecutionLogRow } from "../repositories/executionLogs.ts";

export type ExecutionLogDto = {
  id: string;
  taskId: string;
  startedAt: string;
  endedAt: string;
  actualMinutes: number;
  actualMinutesManual: boolean;
  blockerReason: string | null;
  memo: string | null;
  createdAt: string;
};

/** 시각은 UTC ISO 8601('Z')로 내보낸다. */
export function toDto(row: ExecutionLogRow): ExecutionLogDto {
  return {
    id: row.id,
    taskId: row.task_id,
    startedAt: row.started_at.toISOString(),
    endedAt: row.ended_at.toISOString(),
    actualMinutes: row.actual_minutes,
    actualMinutesManual: row.actual_minutes_manual,
    blockerReason: row.blocker_reason,
    memo: row.memo,
    createdAt: row.created_at.toISOString(),
  };
}

export type CreateInput = {
  startedAt: string;
  endedAt: string;
  actualMinutes?: number | null;
  blockerReason?: string | null;
  memo?: string | null;
};

export type UpdateInput = {
  startedAt?: string;
  endedAt?: string;
  /** 사용자가 실제 시간을 입력한 경우에만 보낸다. */
  actualMinutes?: number;
  blockerReason?: string | null;
  memo?: string | null;
};

async function inTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

function assertTimeOrder(startedAt: string | Date, endedAt: string | Date) {
  if (new Date(endedAt).getTime() <= new Date(startedAt).getTime()) {
    throw badRequest("invalid_time_range", "종료 시각은 시작 시각보다 늦어야 합니다.");
  }
}

/** DB CHECK 위반을 사용자에게 보여 줄 400 오류로 바꾼다. 나머지 오류는 그대로 던진다. */
async function translateCheckError(
  e: unknown,
  pool: pg.Pool,
  attempted: { startedAt: string | Date; endedAt: string | Date; actualMinutes: number | null },
): Promise<never> {
  const { code, constraint } = pgError(e);
  if (code === "23514") {
    if (constraint === "execution_logs_time_order_check") {
      throw badRequest("invalid_time_range", "종료 시각은 시작 시각보다 늦어야 합니다.");
    }
    if (constraint === "execution_logs_minutes_within_check") {
      const limit = await repo.minutesBetween(pool, attempted.startedAt, attempted.endedAt);
      throw badRequest(
        "actual_minutes_exceeds_range",
        `직접 입력한 실제 시간 ${attempted.actualMinutes}분이 시작~종료 시각 범위 ${limit}분을 넘습니다. ` +
          "실제 시간을 줄이거나 '자동 계산으로 되돌리기'를 선택하세요.",
        { actualMinutes: attempted.actualMinutes, maxMinutes: limit },
      );
    }
    throw badRequest("constraint_violation", "입력값이 저장 규칙에 맞지 않습니다.", { constraint });
  }
  throw e;
}

export async function list(pool: pg.Pool, taskId: string): Promise<ExecutionLogDto[]> {
  if (!(await repo.activeTaskExists(pool, taskId))) throw notFound("할 일을 찾을 수 없습니다.");
  return (await repo.listByTask(pool, taskId)).map(toDto);
}

export type PlanExecutionLogDto = ExecutionLogDto & { taskTitle: string };

/** 계획 단위 실행 기록 목록. 계획이 없으면 404. */
export async function listByPlan(pool: pg.Pool, planId: string): Promise<PlanExecutionLogDto[]> {
  const { rowCount } = await pool.query("SELECT 1 FROM plans WHERE id = $1", [planId]);
  if (!rowCount) throw notFound("계획을 찾을 수 없습니다.");
  return (await repo.listByPlan(pool, planId)).map((r) => ({ ...toDto(r), taskTitle: r.task_title }));
}

export async function create(
  pool: pg.Pool,
  taskId: string,
  input: CreateInput,
): Promise<ExecutionLogDto> {
  if (!(await repo.activeTaskExists(pool, taskId))) throw notFound("할 일을 찾을 수 없습니다.");
  assertTimeOrder(input.startedAt, input.endedAt);
  const actualMinutes = input.actualMinutes ?? null;
  try {
    const row = await repo.insert(pool, {
      taskId,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      actualMinutes,
      blockerReason: input.blockerReason ?? null,
      memo: input.memo ?? null,
    });
    return toDto(row);
  } catch (e) {
    return translateCheckError(e, pool, { ...input, actualMinutes });
  }
}

export async function update(
  pool: pg.Pool,
  id: string,
  input: UpdateInput,
): Promise<ExecutionLogDto> {
  let attempted = { startedAt: "" as string | Date, endedAt: "" as string | Date, actualMinutes: null as number | null };
  try {
    return await inTransaction(pool, async (client) => {
      const current = await repo.findForUpdate(client, id);
      if (!current) throw notFound("실행 기록을 찾을 수 없습니다.");
      const startedAt = input.startedAt ?? current.started_at;
      const endedAt = input.endedAt ?? current.ended_at;
      assertTimeOrder(startedAt, endedAt);
      const timesChanged =
        new Date(startedAt).getTime() !== current.started_at.getTime() ||
        new Date(endedAt).getTime() !== current.ended_at.getTime();

      let actualMinutes: number | null;
      let manual: boolean;
      if (input.actualMinutes !== undefined) {
        // 사용자가 입력한 값: 기존과 같은 숫자여도 직접 입력으로 고정한다.
        actualMinutes = input.actualMinutes;
        manual = true;
      } else if (!current.actual_minutes_manual && timesChanged) {
        actualMinutes = null; // 자동 계산 기록은 다시 계산
        manual = false;
      } else {
        actualMinutes = current.actual_minutes; // 직접 입력 값은 유지
        manual = current.actual_minutes_manual;
      }
      attempted = { startedAt, endedAt, actualMinutes };

      const row = await repo.update(client, id, {
        startedAt,
        endedAt,
        actualMinutes,
        actualMinutesManual: manual,
        blockerReason: input.blockerReason !== undefined ? input.blockerReason : current.blocker_reason,
        memo: input.memo !== undefined ? input.memo : current.memo,
      });
      return toDto(row);
    });
  } catch (e) {
    return translateCheckError(e, pool, attempted);
  }
}

/** '자동 계산으로 되돌리기': 직접 입력 표시를 지우고 종료 − 시작으로 다시 계산한다. */
export async function revertToAuto(pool: pg.Pool, id: string): Promise<ExecutionLogDto> {
  return inTransaction(pool, async (client) => {
    const current = await repo.findForUpdate(client, id);
    if (!current) throw notFound("실행 기록을 찾을 수 없습니다.");
    const row = await repo.update(client, id, {
      startedAt: current.started_at,
      endedAt: current.ended_at,
      actualMinutes: null,
      actualMinutesManual: false,
      blockerReason: current.blocker_reason,
      memo: current.memo,
    });
    return toDto(row);
  });
}
