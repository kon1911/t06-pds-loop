// 개선점 한 줄 규칙(카드 4 원문 "개선점 한 줄"). 서버 apps/api/src/services/reviews.ts의 IMPROVEMENT_MAX와 같은 값이어야 한다.
export const IMPROVEMENT_MAX = 300;

/**
 * 여러 줄 글을 한 줄로: 줄바꿈(앞뒤 공백 포함)을 공백 하나로 바꾸고 앞뒤 공백을 지운다.
 * max를 주면 그 글자 수(코드 포인트 기준, 한글·이모지가 반쪽으로 잘리지 않게)에 맞춰 자른다.
 */
export function toOneLine(text: string, max?: number): string {
  const line = text.replace(/[ \t]*[\r\n\u2028\u2029]+[ \t]*/g, " ").trim();
  if (max === undefined) return line;
  const chars = Array.from(line);
  return chars.length > max ? chars.slice(0, max).join("").trimEnd() : line;
}
