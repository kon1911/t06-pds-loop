/** 사용자에게 그대로 보여 줄 수 있는 이유를 가진 오류. 응답 상태 코드를 함께 갖는다. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code: string, message: string, details?: Record<string, unknown>) =>
  new HttpError(400, code, message, details);

export const notFound = (message: string) => new HttpError(404, "not_found", message);

/** node-pg가 던지는 PostgreSQL 오류에서 필요한 필드만 읽는다. */
export function pgError(e: unknown): { code?: string; constraint?: string } {
  if (typeof e === "object" && e !== null) {
    const { code, constraint } = e as { code?: unknown; constraint?: unknown };
    return {
      code: typeof code === "string" ? code : undefined,
      constraint: typeof constraint === "string" ? constraint : undefined,
    };
  }
  return {};
}
