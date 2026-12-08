import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { badRequest } from "../errors.ts";
import * as service from "../services/tasks.ts";
import { calendarDate, minutes, optionalText, priority, requiredText, tags, uuid } from "../validation.ts";

const createBody = z
  .object({
    title: requiredText("제목", 120),
    description: optionalText("설명", 2000).default(null),
    dueDate: calendarDate.nullable().default(null),
    priority: priority.default("medium"),
    tags: tags.default([]),
    estimatedMinutes: minutes.nullable().default(null),
  })
  .strict();

const updateBody = z
  .object({
    title: requiredText("제목", 120).optional(),
    description: optionalText("설명", 2000).optional(),
    dueDate: calendarDate.nullable().optional(),
    priority: priority.optional(),
    tags: tags.optional(),
    estimatedMinutes: minutes.nullable().optional(),
  })
  .strict();

const listQuery = z
  .object({
    q: z.string().trim().max(100, { message: "검색어는 100자 이하여야 합니다." }).optional(),
    status: z.enum(["in_progress", "done"], { message: "status는 in_progress, done 중 하나여야 합니다." }).optional(),
    priority: priority.optional(),
    tag: z.string().trim().min(1).max(30).optional(),
    due_from: calendarDate.optional(),
    due_to: calendarDate.optional(),
    sort: z
      .enum(["created_at", "due_date", "priority", "title", "estimated_minutes"], {
        message: "sort는 created_at, due_date, priority, title, estimated_minutes 중 하나여야 합니다.",
      })
      .default("created_at"),
    dir: z.enum(["asc", "desc"], { message: "dir은 asc, desc 중 하나여야 합니다." }).default("asc"),
  })
  .strict();

// 클라이언트가 클릭마다 만드는 UUID를 기대하지만, 형식은 넓게 받는다.
const idempotencyKey = z
  .string({ message: "Idempotency-Key 헤더가 필요합니다." })
  .trim()
  .min(8, { message: "Idempotency-Key는 8자 이상이어야 합니다." })
  .max(200, { message: "Idempotency-Key는 200자 이하여야 합니다." })
  .regex(/^[A-Za-z0-9_-]+$/, { message: "Idempotency-Key에는 영문, 숫자, -, _만 쓸 수 있습니다." });

export function taskRoutes(pool: pg.Pool): Router {
  const router = Router();

  router.get("/plans/:planId/tasks", async (req, res) => {
    const q = listQuery.parse(req.query);
    const items = await service.list(pool, uuid.parse(req.params.planId), {
      q: q.q || undefined,
      status: q.status,
      priority: q.priority,
      tag: q.tag,
      dueFrom: q.due_from,
      dueTo: q.due_to,
      sort: q.sort,
      dir: q.dir,
    });
    res.json({ items });
  });

  router.post("/plans/:planId/tasks", async (req, res) => {
    res.status(201).json(await service.create(pool, uuid.parse(req.params.planId), createBody.parse(req.body)));
  });

  router.get("/tasks/:id", async (req, res) => {
    res.json(await service.get(pool, uuid.parse(req.params.id)));
  });

  router.patch("/tasks/:id", async (req, res) => {
    res.json(await service.update(pool, uuid.parse(req.params.id), updateBody.parse(req.body)));
  });

  router.delete("/tasks/:id", async (req, res) => {
    await service.remove(pool, uuid.parse(req.params.id));
    res.status(204).end();
  });

  for (const action of ["complete", "uncomplete"] as const) {
    router.post(`/tasks/:id/${action}`, async (req, res) => {
      const id = uuid.parse(req.params.id);
      const header = req.get("Idempotency-Key");
      if (header === undefined) throw badRequest("idempotency_key_required", "Idempotency-Key 헤더가 필요합니다.");
      const key = idempotencyKey.parse(header);
      const result = await service.setCompletion(pool, id, action, key);
      if (result.replayed) res.set("Idempotent-Replayed", "true");
      res.status(result.status).json(result.body);
    });
  }

  return router;
}
