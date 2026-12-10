// Vercel rewrite로 바뀐 요청 경로를 원래 경로로 되돌린다(DB 연결 없이 단위 테스트할 수 있게 분리).

/** vercel.json rewrite(/api/(.*) → /api?__path=$1)가 붙이는 내부 매개변수 이름. API가 받는 매개변수가 아니다. */
export const VERCEL_PATH_PARAM = "__path";

/**
 * Vercel 진입점에서 라우팅·검증 전에 요청 주소를 정리한다.
 * - 경로가 /api(또는 /api/)이고 __path가 있으면: /api/<__path>로 되돌린다(rewrite된 경로를 받은 경우).
 * - 경로가 이미 /api/...이면: 경로는 그대로 두고 __path만 지운다. 운영 Vercel은 원래 경로를 넘기면서
 *   rewrite의 __path도 쿼리에 남긴다(2026-12-10 운영에서 확인). __path로 경로를 바꾸지는 않는다.
 * 어느 경우든 __path는 쿼리에서 지운다. 모르는 매개변수를 400으로 거부하는 엄격한 검사는 그대로 둔다.
 */
export function restoreUrl(url: string): string {
  const parsed = new URL(url, "http://localhost");
  if (!parsed.searchParams.has(VERCEL_PATH_PARAM)) return url;
  const rest = parsed.searchParams.get(VERCEL_PATH_PARAM) ?? "";
  parsed.searchParams.delete(VERCEL_PATH_PARAM);
  const query = parsed.searchParams.toString();
  const isRoot = parsed.pathname === "/api" || parsed.pathname === "/api/";
  const pathname = isRoot && rest ? "/api/" + rest.replace(/^\/+/, "") : parsed.pathname;
  return pathname + (query ? "?" + query : "");
}

type NodeHandler<Req extends { url?: string }, Res> = (req: Req, res: Res) => void;

/**
 * Vercel 함수 처리기: 주소를 정리(restoreUrl)한 뒤 앱의 라우팅·검증으로 넘긴다. 테스트도 이 함수를 그대로 쓴다.
 * Vercel Node 런타임은 요청 객체에 자체 req.query(원래 주소를 파싱한 값, __path 포함)를 자기 속성으로 붙인다.
 * 이 속성이 Express의 req.query(정리된 req.url에서 계산)를 가리므로 지워서 Express가 다시 계산하게 한다
 * (2026-12-10 운영: 주소만 정리했을 때도 "Unrecognized key: __path"가 계속 남).
 */
export function vercelHandler<Req extends { url?: string }, Res>(app: NodeHandler<Req, Res>): NodeHandler<Req, Res> {
  return (req, res) => {
    req.url = restoreUrl(req.url ?? "/");
    if (Object.prototype.hasOwnProperty.call(req, "query")) delete (req as { query?: unknown }).query;
    app(req, res);
  };
}
