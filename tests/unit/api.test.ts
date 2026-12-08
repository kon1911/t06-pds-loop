// API 클라이언트: 서버 오류 메시지를 그대로 전달하고, 네트워크 실패를 구분한다.
import { afterEach, expect, it, vi } from "vitest";
import { api, ApiError } from "../../apps/web/src/api";

afterEach(() => vi.unstubAllGlobals());

it("서버의 400 이유를 message로 그대로 전달한다", async () => {
  const body = { error: { code: "actual_minutes_exceeds_range", message: "직접 입력한 실제 시간 90분이 범위 60분을 넘습니다.", details: { maxMinutes: 60 } } };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status: 400 })));
  const err = await api.updateLog("x", { actualMinutes: 90 }).catch((e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err).toMatchObject({ status: 400, code: "actual_minutes_exceeds_range", message: body.error.message });
});

it("네트워크 실패는 status 0, 완료 요청에는 Idempotency-Key 헤더를 붙인다", async () => {
  const fetch = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  vi.stubGlobal("fetch", fetch);
  const err = await api.setCompletion("t1", "complete", "key-12345678").catch((e) => e);
  expect(err).toMatchObject({ status: 0, code: "network" });
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/tasks/t1/complete");
  expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("key-12345678");
});
