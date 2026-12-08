import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { badRequest } from "../errors.ts";
import * as service from "../services/reviews.ts";
import { calendarDate, optionalText, uuid } from "../validation.ts";

const text = (label: string) => optionalText(label, 4000);

const createBody = z
  .object({
    periodStart: calendarDate,
    periodEnd: calendarDate,
    wentWell: text("잘된 점").default(null),
    toImprove: text("개선할 점").default(null),
    gapNote: text("차이 메모").default(null),
    blockerNote: text("막힘 메모").default(null),
    improvement: text("다음 개선점").default(null),
  })
  .strict();

const updateBody = z
  .object({
    periodStart: calendarDate.optional(),
    periodEnd: calendarDate.optional(),
    wentWell: text("잘된 점").optional(),
    toImprove: text("개선할 점").optional(),
    gapNote: text("차이 메모").optional(),
    blockerNote: text("막힘 메모").optional(),
    improvement: text("다음 개선점").optional(),
  })
  .strict();

export function reviewRoutes(pool: pg.Pool): Router {
  const router = Router();

  router.get("/plans/:planId/reviews", async (req, res) => {
    res.json({ items: await service.list(pool, uuid.parse(req.params.planId)) });
  });

  router.post("/plans/:planId/reviews", async (req, res) => {
    res.status(201).json(await service.create(pool, uuid.parse(req.params.planId), createBody.parse(req.body)));
  });

  router.get("/reviews/:id", async (req, res) => {
    res.json(await service.get(pool, uuid.parse(req.params.id)));
  });

  router.patch("/reviews/:id", async (req, res) => {
    res.json(await service.update(pool, uuid.parse(req.params.id), updateBody.parse(req.body)));
  });

  // 계획 하나의 할 일 전체를 집계한다. 기간(from·to)으로 할 일을 거르지 않는다(사용자 결정 2026-12-08).
  // 기간별 회고는 STEP 06의 별도 API(기간이 겹치는 계획들을 합산)에서 다룬다.
  router.get("/plans/:id/review-summary", async (req, res) => {
    const id = uuid.parse(req.params.id);
    const keys = Object.keys(req.query);
    if (keys.includes("from") || keys.includes("to")) {
      throw badRequest(
        "period_not_supported",
        "계획 회고 집계는 기간을 받지 않습니다. 계획의 할 일 전체를 집계합니다(기간별 회고는 별도 기능).",
      );
    }
    if (keys.length > 0) throw badRequest("invalid_request", `알 수 없는 쿼리 매개변수입니다: ${keys.join(", ")}`);
    const now = (req.app.get("now") as () => Date)();
    res.json(await service.planSummary(pool, id, now));
  });

  return router;
}
