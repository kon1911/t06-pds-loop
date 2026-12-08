// Express 앱 생성. 서버 시작(listen)은 server.ts, Vercel 진입점은 STEP 02-B에서 분리한다.
// 계층: 라우터(입력 검증 zod) → 서비스 → repository(SQL) → db.ts
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import type pg from "pg";
import { ZodError } from "zod";
import { HttpError } from "./errors.ts";
import { executionLogRoutes } from "./routes/executionLogs.ts";
import { planRoutes } from "./routes/plans.ts";
import { reviewRoutes } from "./routes/reviews.ts";
import { taskRoutes } from "./routes/tasks.ts";

export type AppOptions = {
  /** 현재 시각. 테스트에서 서울 자정 경계 등을 재현할 때 주입한다. */
  now?: () => Date;
};

export function createApp(pool: pg.Pool, options: AppOptions = {}) {
  const now = options.now ?? (() => new Date());
  const app = express();
  app.disable("x-powered-by");
  app.set("now", now);
  app.use(helmet());
  app.use(express.json({ limit: "100kb" }));

  // DB 연결 상태만 돌려준다(버전·호스트 등 내부 정보는 넣지 않는다).
  app.get("/api/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ok", db: "ok" });
    } catch {
      res.status(503).json({ status: "error", db: "unavailable" });
    }
  });

  app.use("/api", planRoutes(pool));
  app.use("/api", taskRoutes(pool));
  app.use("/api", executionLogRoutes(pool));
  app.use("/api", reviewRoutes(pool));
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: { code: "not_found", message: "없는 API 경로입니다." } });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({
        error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
      });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: "invalid_request",
          message: err.issues[0]?.message ?? "요청 형식이 올바르지 않습니다.",
          details: { issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
        },
      });
      return;
    }
    const type = typeof err === "object" && err !== null ? (err as { type?: string }).type : undefined;
    if (type === "entity.parse.failed") {
      res.status(400).json({ error: { code: "invalid_json", message: "요청 본문이 올바른 JSON이 아닙니다." } });
      return;
    }
    if (type === "entity.too.large") {
      res.status(413).json({ error: { code: "payload_too_large", message: "요청 본문이 너무 큽니다(최대 100KB)." } });
      return;
    }
    // 스택·SQL·연결 문자열 등 내부 정보는 응답에 넣지 않는다. 로그에도 오류 종류만 남긴다.
    console.error("[api] unexpected error:", err instanceof Error ? err.name : typeof err);
    res.status(500).json({ error: { code: "internal", message: "서버 오류가 발생했습니다." } });
  });

  return app;
}
