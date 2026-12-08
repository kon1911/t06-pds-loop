import { defineConfig } from "vite";

export default defineConfig({
  // 루트 .env는 서버 비밀값 파일이다. 브라우저 번들은 환경변수를 쓰지 않으므로 Vite가 .env를 읽지 않게 한다.
  // (읽으면 .env의 NODE_ENV=development가 프로덕션 빌드에 섞여 React 개발 빌드가 들어간다.)
  envDir: false,
  // 로컬 개발: /api 요청을 Express(pnpm run dev:api, 기본 3000번)로 넘긴다.
  // 배포(Vercel)에서는 정적 파일은 CDN, /api는 Express 함수가 처리한다(ARCHITECTURE.md).
  server: {
    proxy: {
      "/api": `http://127.0.0.1:${process.env.API_PORT ?? 3000}`,
    },
  },
});
