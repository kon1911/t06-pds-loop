// 서버 전용 DB 모듈. 모든 DB 접근은 이 모듈의 풀을 쓰는 repository 계층을 거친다(ARCHITECTURE.md 참조).
import pg from "pg";

// DATE(OID 1082)를 JS Date로 바꾸지 않고 'YYYY-MM-DD' 문자열 그대로 받는다.
// Date로 변환하면 실행 환경 시간대에 따라 하루가 밀릴 수 있다.
const DATE_OID = 1082;
pg.types.setTypeParser(DATE_OID, (value: string) => value);
// COUNT(*) 등 bigint(OID 20)는 기본으로 문자열이 된다. 이 앱의 값 범위에서는 안전하므로 숫자로 받는다.
const INT8_OID = 20;
pg.types.setTypeParser(INT8_OID, (value: string) => Number(value));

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
  return normalizeSslMode(value);
}

/**
 * Neon 공식 권장(https://neon.com/docs/connect/connect-securely): sslmode=verify-full.
 * Neon 대시보드가 주는 문자열은 sslmode=require이고, pg 8.x는 이를 verify-full과 같게 처리하면서
 * 경고를 출력한다. 같은 동작을 명시적으로 지정해 경고를 없앤다(인증서 검증이 약해지지 않는다).
 * .env·Vercel 값은 바꾸지 않고 연결 직전에만 바꾼다.
 */
export function normalizeSslMode(url: string): string {
  try {
    const parsed = new URL(url);
    const mode = parsed.searchParams.get("sslmode");
    if (mode === "require" || mode === "prefer" || mode === "verify-ca") {
      parsed.searchParams.set("sslmode", "verify-full");
      return parsed.toString();
    }
    return url;
  } catch {
    return url;
  }
}

export type PoolOptions = {
  /** 동시 연결 수. 서버리스 함수 인스턴스 하나당 작게 둔다(Neon pooler가 실제 풀링을 맡는다). */
  max?: number;
  /** 유휴 연결을 닫는 시간(ms). 함수가 멈춘 동안 끊긴 연결을 오래 들고 있지 않도록 짧게 둔다. */
  idleTimeoutMillis?: number;
};

export function createPool(url: string, options: PoolOptions | number = {}): pg.Pool {
  const { max = 5, idleTimeoutMillis = 10_000 } = typeof options === "number" ? { max: options } : options;
  const pool = new pg.Pool({
    connectionString: normalizeSslMode(url),
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: true,
  });
  // Neon이 유휴 compute를 멈추면 유휴 연결이 끊긴다. 처리하지 않은 pool 오류는 프로세스를 멈추므로
  // 반드시 리스너를 둔다. 연결 문자열이 섞이지 않도록 메시지만 남긴다.
  pool.on("error", (err) => console.error("[db] pool error:", err.message));
  return pool;
}

export type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

/** 하나의 트랜잭션 안에서 work를 실행한다. 오류가 나면 ROLLBACK 후 다시 던진다. */
export async function withTransaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export { pg };
