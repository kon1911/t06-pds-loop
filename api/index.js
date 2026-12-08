// Vercel 함수 진입점(/api/*). vercel.json rewrite가 모든 /api 요청을 이 함수로 보낸다.
// API 소스는 TypeScript(.ts)이며 Node 24의 타입 제거(type stripping)로 그대로 실행한다.
// .ts 파일은 vercel.json functions.includeFiles로 함수에 포함한다.
// 아래 정적 import는 Vercel 의존성 추적이 런타임 패키지를 함수에 넣도록 하기 위한 것이다.
import "express";
import "helmet";
import "pg";
import "zod";
import "@vercel/functions";

let loading;

export default async function handler(req, res) {
  loading ??= import("../apps/api/src/vercel.ts");
  let handle;
  try {
    ({ handle } = await loading);
  } catch (err) {
    loading = undefined;
    // 환경변수 누락 등 시작 실패. 이름만 담긴 메시지를 남기고, 응답에는 내부 정보를 넣지 않는다.
    console.error("[api] 시작 실패:", err instanceof Error ? err.message : "알 수 없는 오류");
    res.statusCode = 503;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ status: "error", db: "unavailable" }));
    return;
  }
  handle(req, res);
}
