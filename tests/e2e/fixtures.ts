// E2E 공통: pds-test 직접 연결(DB 대조용), 테스트가 만든 계획 기록, 끝나면 그 계획과 하위 데이터만 삭제.
import { test as base, expect, type APIRequestContext, type Page } from "@playwright/test";
import { createPool, type pg } from "../../apps/api/src/db.ts";
import { assertTestDatabase, deleteOwnData, testUrl } from "../helpers/testDb.ts";

type Fixtures = {
  created: Set<string>;
  seed: Seeder;
};
type WorkerFixtures = { db: pg.Pool };

export const unique = (label: string) => `E2E ${label} ${crypto.randomUUID().slice(0, 8)}`;

export class Seeder {
  request: APIRequestContext;
  created: Set<string>;
  constructor(request: APIRequestContext, created: Set<string>) {
    this.request = request;
    this.created = created;
  }
  async post<T>(path: string, data: unknown, headers?: Record<string, string>): Promise<T> {
    const res = await this.request.post("/api" + path, { data, headers });
    expect(res.ok(), `${path} ${res.status()} ${await res.text()}`).toBe(true);
    return (await res.json()) as T;
  }
  async get<T>(path: string): Promise<T> {
    const res = await this.request.get("/api" + path);
    expect(res.ok(), `${path} ${res.status()}`).toBe(true);
    return (await res.json()) as T;
  }
  async plan(body: Record<string, unknown> = {}) {
    const plan = await this.post<{ id: string; title: string; estimatedMinutes: number; currentVersion: number }>("/plans", {
      title: unique("계획"),
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      estimatedMinutes: 300,
      ...body,
    });
    this.created.add(plan.id);
    return plan;
  }
  task(planId: string, body: Record<string, unknown> = {}) {
    return this.post<{ id: string; title: string }>(`/plans/${planId}/tasks`, { title: unique("할 일"), ...body });
  }
  log(taskId: string, body: Record<string, unknown>) {
    return this.post<{ id: string }>(`/tasks/${taskId}/execution-logs`, body);
  }
  complete(taskId: string) {
    return this.post(`/tasks/${taskId}/complete`, undefined, { "Idempotency-Key": crypto.randomUUID() });
  }
}

/**
 * 화면에서 POST /api/plans로 만든 계획도 정리 대상에 넣는다. 응답 이벤트로 읽으면 곧바로 새로고침할 때
 * 본문을 못 읽어 ID를 놓칠 수 있어(실제로 1건 남았음), 요청을 가로채 서버 응답을 받은 뒤 그대로 돌려준다.
 */
async function trackPlans(page: Page, created: Set<string>) {
  // 계획 생성(POST /api/plans)과 회고 반영(POST /api/reviews/:id/apply → { plan })이 만든 계획을 기록한다.
  for (const pattern of ["**/api/plans", "**/api/reviews/*/apply"]) {
    await page.route(pattern, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const response = await route.fetch();
      if (response.status() === 201) {
        const body = (await response.json()) as { id?: string; plan?: { id?: string } };
        const id = body.plan?.id ?? body.id;
        if (id) created.add(id);
      }
      await route.fulfill({ response });
    });
  }
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  db: [
    async ({}, use) => {
      assertTestDatabase();
      const pool = createPool(testUrl, 2);
      await use(pool);
      await pool.end();
    },
    { scope: "worker" },
  ],
  // auto: 테스트가 이 값을 직접 쓰지 않아도 항상 실행해 화면에서 만든 계획까지 정리한다.
  created: [
    async ({ page, db }, use) => {
      const created = new Set<string>();
      await trackPlans(page, created);
      await use(created);
      await deleteOwnData(db, [...created]);
    },
    { auto: true },
  ],
  seed: async ({ request, created }, use) => {
    await use(new Seeder(request, created));
  },
});

export { expect };
