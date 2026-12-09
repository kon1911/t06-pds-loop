import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import * as service from "../services/executionLogs.ts";

const uuid = z.uuid({ message: "올바른 ID 형식이 아닙니다." });
// 시각은 오프셋(또는 Z)이 있는 ISO 8601만 받는다. 저장은 timestamptz(UTC).
const instant = z.iso.datetime({ offset: true, message: "시각은 시간대가 포함된 ISO 8601 형식이어야 합니다." });
const minutes = z
  .number({ message: "실제 시간은 분 단위 정수여야 합니다." })
  .int({ message: "실제 시간은 분 단위 정수여야 합니다." })
  .min(0, { message: "실제 시간은 0분 이상이어야 합니다." })
  .max(100_000, { message: "실제 시간이 너무 큽니다." });
const blockerReason = z
  .string()
  .trim()
  .max(500, { message: "막힘 사유는 500자 이하여야 합니다." })
  .transform((v) => (v === "" ? null : v))
  .nullable();
const memo = z.string().max(2000, { message: "메모는 2000자 이하여야 합니다." }).nullable();

const createBody = z
  .object({
    startedAt: instant,
    endedAt: instant,
    actualMinutes: minutes.nullable().optional(),
    blockerReason: blockerReason.optional(),
    memo: memo.optional(),
  })
  .strict();

const updateBody = z
  .object({
    startedAt: instant.optional(),
    endedAt: instant.optional(),
    actualMinutes: minutes.optional(),
    blockerReason: blockerReason.optional(),
    memo: memo.optional(),
  })
  .strict();

export function executionLogRoutes(pool: pg.Pool): Router {
  const router = Router();

  router.get("/tasks/:taskId/execution-logs", async (req, res) => {
    const taskId = uuid.parse(req.params.taskId);
    res.json({ items: await service.list(pool, taskId) });
  });

  router.get("/plans/:planId/execution-logs", async (req, res) => {
    const planId = uuid.parse(req.params.planId);
    res.json({ items: await service.listByPlan(pool, planId) });
  });

  router.post("/tasks/:taskId/execution-logs", async (req, res) => {
    const taskId = uuid.parse(req.params.taskId);
    const body = createBody.parse(req.body);
    res.status(201).json(await service.create(pool, taskId, body));
  });

  router.patch("/execution-logs/:id", async (req, res) => {
    const id = uuid.parse(req.params.id);
    const body = updateBody.parse(req.body);
    res.json(await service.update(pool, id, body));
  });

  router.post("/execution-logs/:id/revert-auto", async (req, res) => {
    const id = uuid.parse(req.params.id);
    res.json(await service.revertToAuto(pool, id));
  });

  return router;
}
