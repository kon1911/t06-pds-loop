// 시각 변환. 저장·전송은 UTC(ISO 8601, Z), 화면 입력·표시는 Asia/Seoul.
// 한국은 일광 절약 시간이 없어 UTC+9 고정이다(1988년 이후). 날짜(DATE)는 'YYYY-MM-DD' 문자열 그대로 다룬다.
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** datetime-local 입력값(서울 시각, 'YYYY-MM-DDTHH:mm')을 UTC ISO 문자열로 바꾼다. 형식이 틀리면 null. */
export function seoulInputToUtc(value: string): string | null {
  const m = LOCAL_INPUT.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi) - SEOUL_OFFSET_MS;
  const check = new Date(ms + SEOUL_OFFSET_MS);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return new Date(ms).toISOString();
}

/** UTC ISO 문자열을 datetime-local 입력값(서울 시각)으로 바꾼다. */
export function utcToSeoulInput(iso: string): string {
  return new Date(new Date(iso).getTime() + SEOUL_OFFSET_MS).toISOString().slice(0, 16);
}

/** UTC ISO 문자열을 서울 시각 'YYYY-MM-DD HH:mm'으로 표시한다. */
export function formatSeoul(iso: string): string {
  return utcToSeoulInput(iso).replace("T", " ");
}
