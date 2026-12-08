// pnpm run test:db: DB·API 통합 테스트(pds-test)를 파일 순차로 실행하고, 출력 전체를
// test-logs/db/test-db-<UTC 시각>.log에 남긴다(Git 제외 폴더. test-results/는 Playwright가 실행마다 비우므로 쓰지 않는다). 간헐 실패의 원문을 보존하기 위함이다.
// 시간 제한 30초는 네트워크 지연 대비다. 재시도(retry)는 넣지 않는다(실패를 가리지 않기 위해).
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { join } from "node:path";

const dir = join("test-logs", "db");
mkdirSync(dir, { recursive: true });
const file = join(dir, `test-db-${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
const log = createWriteStream(file);

const args = [
  "node_modules/vitest/vitest.mjs",
  "run",
  "tests/db",
  "tests/api",
  "--no-file-parallelism",
  "--testTimeout=30000",
  ...process.argv.slice(2),
];
const child = spawn(process.execPath, args, { env: process.env, stdio: ["inherit", "pipe", "pipe"] });
child.stdout.on("data", (d) => {
  process.stdout.write(d);
  log.write(d);
});
child.stderr.on("data", (d) => {
  process.stderr.write(d);
  log.write(d);
});
child.on("close", (code) => {
  log.end(() => {
    console.log(`\n[test:db] 출력 저장: ${file}`);
    process.exit(code ?? 1);
  });
});
