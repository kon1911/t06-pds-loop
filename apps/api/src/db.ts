// 서버 전용 DB 모듈. 모든 DB 접근은 이 모듈의 풀을 쓰는 repository 계층을 거친다(ARCHITECTURE.md 참조).
import pg from "pg";

// DATE(OID 1082)를 JS Date로 바꾸지 않고 'YYYY-MM-DD' 문자열 그대로 받는다.
// Date로 변환하면 실행 환경 시간대에 따라 하루가 밀릴 수 있다.
const DATE_OID = 1082;
pg.types.setTypeParser(DATE_OID, (value: string) => value);

export type DbTarget = "app" | "test";

// 이름 규칙: 접미사 없음 = direct(마이그레이션·스키마 테스트), _POOLED = pooled(앱).
const ENV_KEYS: Record<DbTarget, string> = {
  app: "DATABASE_URL",
  test: "TEST_DATABASE_URL",
};

export type ConnectionKind = "direct" | "pooled";

/** 연결 문자열은 로그·오류 메시지에 절대 넣지 않는다. */
export function connectionString(target: DbTarget, kind: ConnectionKind): string {
  const key = ENV_KEYS[target] + (kind === "pooled" ? "_POOLED" : "");
  const value = process.env[key];
  if (!value) throw new Error(`환경변수 ${key}가 설정되지 않았습니다.`);
  return value;
}

export function createPool(url: string, max = 5): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max });
  // 연결 오류에 연결 문자열이 섞이지 않도록 메시지만 남긴다.
  pool.on("error", (err) => console.error("[db] pool error:", err.message));
  return pool;
}

export { pg };
