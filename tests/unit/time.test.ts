// 화면 시각 변환: 입력·표시는 서울, 저장·전송은 UTC.
import { expect, it } from "vitest";
import { formatSeoul, seoulInputToUtc, utcToSeoulInput } from "../../apps/web/src/time";

it("서울 입력을 UTC로 바꾼다(자정 경계 포함)", () => {
  expect(seoulInputToUtc("2026-12-08T19:00")).toBe("2026-12-08T10:00:00.000Z");
  expect(seoulInputToUtc("2026-12-09T00:00")).toBe("2026-12-08T15:00:00.000Z");
  expect(seoulInputToUtc("2027-01-01T08:59")).toBe("2026-12-31T23:59:00.000Z");
});

it("UTC를 서울 입력값·표시로 되돌리면 원래 값과 같다", () => {
  for (const v of ["2026-12-08T19:00", "2026-12-09T00:00", "2026-02-28T23:30"]) {
    expect(utcToSeoulInput(seoulInputToUtc(v)!)).toBe(v);
  }
  expect(formatSeoul("2026-12-08T15:00:00.000Z")).toBe("2026-12-09 00:00");
});

it("형식이 틀리거나 없는 날짜는 null", () => {
  for (const v of ["", "2026-12-08", "2026-12-08 19:00", "2026-02-30T10:00", "2026-13-01T10:00"]) {
    expect(seoulInputToUtc(v), v).toBeNull();
  }
});
