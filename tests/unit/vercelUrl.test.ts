// Vercel rewrite(/api/<경로> → /api?__path=<경로>) 후 원래 경로 복원.
import { describe, expect, it } from "vitest";
import { restoreUrl } from "../../apps/api/src/vercelUrl.ts";

describe("restoreUrl", () => {
  it("__path를 원래 경로로 되돌리고 다른 쿼리는 유지한다", () => {
    expect(restoreUrl("/api?__path=health")).toBe("/api/health");
    expect(restoreUrl("/api?__path=plans%2Fabc%2Ftasks&status=todo")).toBe("/api/plans/abc/tasks?status=todo");
    expect(restoreUrl("/api?status=todo&__path=plans/abc/tasks")).toBe("/api/plans/abc/tasks?status=todo");
    expect(restoreUrl("/api/?__path=/health")).toBe("/api/health");
  });
  it("이미 원래 경로면 그대로 둔다(__path를 경로 바꾸기에 쓰지 못한다)", () => {
    expect(restoreUrl("/api/health")).toBe("/api/health");
    expect(restoreUrl("/api/plans/x/review-summary?__path=y")).toBe("/api/plans/x/review-summary?__path=y");
    expect(restoreUrl("/api")).toBe("/api");
  });
});
