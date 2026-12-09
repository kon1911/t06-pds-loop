import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { badRequest } from "../errors.ts";
import * as service from "../services/reviews.ts";
import { calendarDate, minutes, optionalText, priority, requiredText, uuid } from "../validation.ts";

const text = (label: string) => optionalText(label, 4000);
// 개선점은 한 줄, 최대 service.IMPROVEMENT_MAX자(성공 기준 한도 2000자 이하). 줄바꿈 검사는 서비스에서 한다.
const improvement = () => optionalText("다음 계획에 반영할 개선점", service.IMPROVEMENT_MAX);

const createBody = z
  .object({
    periodStart: calendarDate,
    periodEnd: calendarDate,
    wentWell: text("잘된 점").default(null),
    toImprove: text("개선할 점").default(null),
    gapNote: text("차이 메모").default(null),
    blockerNote: text("막힘 메모").default(null),
    improvement: improvement().default(null),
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
    improvement: improvement().optional(),
  })
  .strict();

const periodShape = z.object({ from: calendarDate, to: calendarDate });
/** 기간 쿼리: from·to만 받는다(둘 다 필수, 'YYYY-MM-DD'). 그 밖의 매개변수는 400. */
const periodQuery = {
  parse(query: object) {
    const extra = Object.keys(query).filter((k) => k !== "from" && k !== "to");
    if (extra.length) throw badRequest("invalid_request", `알 수 없는 쿼리 매개변수입니다: ${extra.join(", ")}`);
    const q = query as Record<string, unknown>;
    if (typeof q.from !== "string" || typeof q.to !== "string") {
      throw badRequest("period_required", "기간 from, to를 하나씩 지정하세요(YYYY-MM-DD).");
    }
    return periodShape.parse(query);
  },
};

const metric = z.enum(service.METRICS, {
  message: "지표는 planned, completed, late, blocked, expected, actual, difference 중 하나여야 합니다.",
});

// 다음 계획 반영: 사용자가 검토·수정한 새 계획 내용(계획 생성과 같은 규칙).
const applyBody = z
  .object({
    title: requiredText("제목", 120),
    startDate: calendarDate,
    endDate: calendarDate,
    priority: priority.default("medium"),
    successCriteria: optionalText("성공 기준", 2000).default(null),
    estimatedMinutes: minutes,
  })
  .strict();

function noQuery(query: object) {
  const keys = Object.keys(query);
  if (keys.length > 0) throw badRequest("invalid_request", `알 수 없는 쿼리 매개변수입니다: ${keys.join(", ")}`);
}

export function reviewRoutes(pool: pg.Pool): Router {
  const router = Router();
  const now = (req: { app: { get: (k: string) => unknown } }) => (req.app.get("now") as () => Date)();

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
    res.json(await service.planSummary(pool, id, now(req)));
  });

  // 기간별 회고: 기간과 겹치는 계획들의 삭제되지 않은 할 일 전체를 같은 규칙으로 집계한다(할 일을 날짜로 자르지 않음).
  router.get("/review-summary", async (req, res) => {
    const q = periodQuery.parse(req.query);
    res.json(await service.scopeSummary(pool, q, now(req)));
  });

  // 지표별 근거(C83): 계획 하나 / 기간별
  router.get("/plans/:id/review-evidence/:metric", async (req, res) => {
    noQuery(req.query);
    const id = uuid.parse(req.params.id);
    res.json(await service.metricEvidence(pool, { planId: id }, metric.parse(req.params.metric), now(req)));
  });
  router.get("/review-evidence/:metric", async (req, res) => {
    const q = periodQuery.parse(req.query);
    res.json(await service.metricEvidence(pool, q, metric.parse(req.params.metric), now(req)));
  });

  // 차트 데이터(서버 집계): 계획 하나 / 기간별
  router.get("/plans/:id/review-charts", async (req, res) => {
    noQuery(req.query);
    res.json(await service.charts(pool, { planId: uuid.parse(req.params.id) }, now(req)));
  });
  router.get("/review-charts", async (req, res) => {
    res.json(await service.charts(pool, periodQuery.parse(req.query), now(req)));
  });

  // 개선점을 다음 계획에 반영(C33): 새 계획 생성 + 양방향 연결을 한 트랜잭션에서. 이미 반영했으면 409.
  router.post("/reviews/:id/apply", async (req, res) => {
    const id = uuid.parse(req.params.id);
    res.status(201).json(await service.applyToNextPlan(pool, id, applyBody.parse(req.body)));
  });

  return router;
}
