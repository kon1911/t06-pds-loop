// Vercel 함수용 요청 처리기. api/index.js가 불러 쓴다(로컬 서버는 server.ts).
// 운영 연결: Vercel 환경변수 DATABASE_URL_POOLED(pds-prod pooled, Production에만 입력).
import type { IncomingMessage, ServerResponse } from "node:http";
import { attachDatabasePool } from "@vercel/functions";
import { createApp } from "./app.ts";
import { connectionString, createPool } from "./db.ts";
import { vercelHandler } from "./vercelUrl.ts";

const pool = createPool(connectionString("app", "pooled"));
// 함수 인스턴스가 멈추기 전에 유휴 연결을 정리하도록 Vercel에 풀을 알린다(Fluid compute 권장 방식).
attachDatabasePool(pool);
const app = createApp(pool);
// 라우팅·검증 전에 rewrite가 붙인 __path를 쿼리에서 지운다(vercelUrl.ts).
const wrapped = vercelHandler(app);

export function handle(req: IncomingMessage, res: ServerResponse) {
  wrapped(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
