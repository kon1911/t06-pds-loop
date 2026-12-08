// Vercel rewrite로 바뀐 요청 경로를 원래 경로로 되돌린다(DB 연결 없이 단위 테스트할 수 있게 분리).

/**
 * vercel.json rewrite가 /api/<경로>를 /api?__path=<경로>로 넘길 때 원래 경로로 되돌린다.
 * Vercel이 이미 원래 경로를 넘겨 주면(req.url이 /api/...) 그대로 둔다.
 * __path는 API가 받는 매개변수가 아니므로 반드시 지운다(회고 집계 API는 모르는 매개변수를 400으로 거부).
 */
export function restoreUrl(url: string): string {
  const parsed = new URL(url, "http://localhost");
  const rest = parsed.searchParams.get("__path");
  if (rest === null || (parsed.pathname !== "/api" && parsed.pathname !== "/api/")) return url;
  parsed.searchParams.delete("__path");
  const query = parsed.searchParams.toString();
  return "/api/" + rest.replace(/^\/+/, "") + (query ? "?" + query : "");
}
