// 프로덕션 번들 검사(pnpm run build 끝에 실행). dist/의 모든 파일에서 아래를 확인한다.
// - 미리보기 데이터·상태 선택기·화면 집계 코드의 문자열이 남지 않았다(STEP 01 미리보기 제거 확인).
// - React 개발 빌드(jsxDEV)가 아니다. 서버 비밀값 이름·연결 문자열이 없다.
// - 첫 화면 안내 문구가 들어 있다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const FORBIDDEN = [
  // 미리보기 저장소·상태 선택기
  "미리보기",
  "preview",
  "Preview",
  "saveError",
  "offline",
  "PREVIEW WORKSPACE",
  // 미리보기 예시 데이터
  "제품 리서치 스프린트",
  "인사이트 공유 준비",
  "리서치 범위 정의",
  "검토 의견 대기",
  "example-",
  // 화면 집계(삭제한 model.ts의 summarize)
  "summarize",
  // 개발 빌드·비밀값
  "jsxDEV",
  "DATABASE_URL",
  "postgres://",
  "postgresql://",
  "VITE_",
];
const REQUIRED = ["지금은 로그인이 없어 링크를 아는 사람은 누구나 볼 수 있습니다. 남이 봐도 괜찮은 내용만 넣으세요"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const all = files("dist").filter((f) => /\.(js|css|html)$/.test(f));
if (!all.length) {
  console.error("[check-bundle] dist/에 검사할 파일이 없습니다. 먼저 vite build를 실행하세요.");
  process.exit(1);
}
const problems: string[] = [];
const joined = all.map((f) => readFileSync(f, "utf8")).join("\n");
for (const f of all) {
  const text = readFileSync(f, "utf8");
  for (const word of FORBIDDEN) if (text.includes(word)) problems.push(`${f}: 금지 문자열 "${word}"`);
}
for (const word of REQUIRED) if (!joined.includes(word)) problems.push(`필수 문자열 없음: "${word}"`);
if (problems.length) {
  console.error("[check-bundle] 실패\n" + problems.join("\n"));
  process.exit(1);
}
console.log(`[check-bundle] 통과: 파일 ${all.length}개, 금지 문자열 ${FORBIDDEN.length}종 0건, 안내 문구 포함`);
