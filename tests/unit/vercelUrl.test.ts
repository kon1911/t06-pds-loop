// Vercel rewrite(/api/<경로> → /api?__path=<경로>) 후 원래 경로 복원과 __path 제거.
import { describe, expect, it } from "vitest";
import { restoreUrl } from "../../apps/api/src/vercelUrl.ts";

describe("restoreUrl", () => {
  it("경로가 /api이면 __path를 원래 경로로 되돌리고 다른 쿼리는 유지한다", () => {
    expect(restoreUrl("/api?__path=health")).toBe("/api/health");
    expect(restoreUrl("/api?__path=plans%2Fabc%2Ftasks&status=todo")).toBe("/api/plans/abc/tasks?status=todo");
    expect(restoreUrl("/api?status=todo&__path=plans/abc/tasks")).toBe("/api/plans/abc/tasks?status=todo");
    expect(restoreUrl("/api/?__path=/health")).toBe("/api/health");
  });

  it("운영 Vercel 방식(원래 경로 + ?__path=…): 경로는 그대로 두고 __path만 지운다", () => {
    expect(restoreUrl("/api/plans/abc/tasks?__path=plans/abc/tasks")).toBe("/api/plans/abc/tasks");
    expect(restoreUrl("/api/plans/abc/tasks?status=in_progress&sort=due_date&__path=plans%2Fabc%2Ftasks")).toBe(
      "/api/plans/abc/tasks?status=in_progress&sort=due_date",
    );
    expect(restoreUrl("/api/review-summary?from=2026-01-01&to=2026-01-31&__path=review-summary")).toBe(
      "/api/review-summary?from=2026-01-01&to=2026-01-31",
    );
    // 한글 검색어 등 다른 쿼리 값은 같은 값으로 남는다
    const out = new URL(restoreUrl("/api/plans/abc/tasks?q=%ED%9A%8C%EC%9D%98&__path=plans/abc/tasks"), "http://x");
    expect(out.searchParams.get("q")).toBe("회의");
    expect(out.searchParams.has("__path")).toBe(false);
  });

  it("__path로 경로를 바꾸지 못하고, 여러 개여도 모두 지운다", () => {
    expect(restoreUrl("/api/plans/x/review-summary?__path=y")).toBe("/api/plans/x/review-summary");
    expect(restoreUrl("/api/health?__path=a&__path=b")).toBe("/api/health");
  });

  it("__path가 없으면 그대로 둔다", () => {
    expect(restoreUrl("/api/health")).toBe("/api/health");
    expect(restoreUrl("/api/plans/x/tasks?status=done")).toBe("/api/plans/x/tasks?status=done");
    expect(restoreUrl("/api")).toBe("/api");
  });
});
