// E2E 시작 전: pds-test인지 확인하고 마이그레이션을 최신으로 맞춘다.
import { assertTestDatabase, migrate } from "../helpers/testDb.ts";

export default async function globalSetup() {
  assertTestDatabase();
  await migrate("up");
}
