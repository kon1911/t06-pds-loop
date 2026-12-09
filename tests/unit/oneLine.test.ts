// 개선점 한 줄 규칙: 화면의 한 줄 변환과 서버·화면 한도 일치.
import { describe, expect, it } from "vitest";
import { IMPROVEMENT_MAX as SERVER_MAX } from "../../apps/api/src/services/reviews.ts";
import { IMPROVEMENT_MAX, toOneLine } from "../../apps/web/src/oneLine.ts";

const LS = String.fromCharCode(0x2028);

describe("개선점 한 줄 변환(toOneLine)", () => {
  it("화면과 서버의 개선점 한도가 같고, 성공 기준 한도(2000자) 이하다", () => {
    expect(IMPROVEMENT_MAX).toBe(SERVER_MAX);
    expect(IMPROVEMENT_MAX).toBeLessThanOrEqual(2000);
  });

  it("줄바꿈(CRLF·LF·줄 구분자)과 그 앞뒤 공백을 공백 하나로 바꾸고 앞뒤 공백을 지운다", () => {
    expect(toOneLine("  첫째 줄  \r\n\r\n  둘째 줄\n셋째" + LS + "넷째  ")).toBe("첫째 줄 둘째 줄 셋째 넷째");
    expect(toOneLine("이미 한 줄")).toBe("이미 한 줄");
  });

  it("한도를 주면 글자(코드 포인트) 단위로 자르고, 한도 이하면 그대로 둔다", () => {
    expect(toOneLine("가".repeat(301), 300)).toBe("가".repeat(300));
    expect(toOneLine("가".repeat(300), 300)).toBe("가".repeat(300));
    expect(toOneLine("😀".repeat(5), 3)).toBe("😀😀😀");
    expect(toOneLine("a\nb", 300)).toBe("a b");
  });
});
