import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import * as service from "../services/plans.ts";
import { calendarDate, minutes, optionalText, priority, requiredText, uuid } from "../validation.ts";

const createBody = z
  .object({
    title: requiredText("제목", 120),
    startDate: calendarDate,
    endDate: calendarDate,
    priority: priority.default("medium"),
    successCriteria: optionalText("성공 기준", 2000).default(null),
    estimatedMinutes: minutes,
  })
  .strict();

const updateBody = z
  .object({
    title: requiredText("제목", 120).optional(),
    startDate: calendarDate.optional(),
    endDate: calendarDate.optional(),
    priority: priority.optional(),
    successCriteria: optionalText("성공 기준", 2000).optional(),
    estimatedMinutes: minutes.optional(),
    changeReason: requiredText("변경 사유", 500),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

const archiveBody = z
  .object({ changeReason: requiredText("변경 사유", 500).default("계획 보관") })
  .strict();

const listQuery = z.object({
  status: z.enum(["active", "archived", "all"], { message: "status는 active, archived, all 중 하나여야 합니다." }).default("active"),
});

export function planRoutes(pool: pg.Pool): Router {
  const router = Router();

  router.get("/plans", async (req, res) => {
    const { status } = listQuery.parse(req.query);
    res.json({ items: await service.list(pool, status) });
  });

  router.post("/plans", async (req, res) => {
    res.status(201).json(await service.create(pool, createBody.parse(req.body)));
  });

  router.get("/plans/:id", async (req, res) => {
    res.json(await service.get(pool, uuid.parse(req.params.id)));
  });

  router.patch("/plans/:id", async (req, res) => {
    res.json(await service.update(pool, uuid.parse(req.params.id), updateBody.parse(req.body)));
  });

  router.post("/plans/:id/archive", async (req, res) => {
    const { changeReason } = archiveBody.parse(req.body ?? {});
    res.json(await service.archive(pool, uuid.parse(req.params.id), changeReason));
  });

  router.get("/plans/:id/versions", async (req, res) => {
    res.json({ items: await service.versions(pool, uuid.parse(req.params.id)) });
  });

  return router;
}
