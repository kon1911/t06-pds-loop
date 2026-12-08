import { defineConfig, type Plugin } from "vite";

// 배포된 커밋을 공개 URL에서 확인할 수 있도록 index.html에 커밋 SHA를 넣는다.
// Vercel 빌드에서는 시스템 환경변수 VERCEL_GIT_COMMIT_SHA(공개 저장소의 커밋 번호, 비밀값 아님)를, 로컬에서는 "local"을 쓴다.
function commitMeta(): Plugin {
  const sha = /^[0-9a-f]{7,40}$/.test(process.env.VERCEL_GIT_COMMIT_SHA ?? "")
    ? process.env.VERCEL_GIT_COMMIT_SHA!
    : "local";
  return {
    name: "pds-commit-meta",
    transformIndexHtml: () => [{ tag: "meta", attrs: { name: "pds-commit", content: sha }, injectTo: "head" }],
  };
}

export default defineConfig({
  // 루트 .env는 서버 비밀값 파일이다. 브라우저 번들은 환경변수를 쓰지 않으므로 Vite가 .env를 읽지 않게 한다.
  // (읽으면 .env의 NODE_ENV=development가 프로덕션 빌드에 섞여 React 개발 빌드가 들어간다.)
  envDir: false,
  plugins: [commitMeta()],
  // 로컬 개발: /api 요청을 Express(pnpm run dev:api, 기본 3000번)로 넘긴다.
  // 배포(Vercel)에서는 정적 파일은 CDN, /api는 api/index.js 함수가 처리한다(ARCHITECTURE.md, vercel.json).
  server: {
    proxy: {
      "/api": `http://127.0.0.1:${process.env.API_PORT ?? 3000}`,
    },
  },
});
