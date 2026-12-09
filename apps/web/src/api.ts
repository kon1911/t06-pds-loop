// 서버 API 클라이언트. 화면의 모든 데이터와 숫자는 이 모듈이 받은 서버 응답만 쓴다(화면 집계 금지).
export type Priority = "high" | "medium" | "low";
export type TaskStatus = "in_progress" | "done";

export type Plan = {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  priority: Priority;
  successCriteria: string | null;
  estimatedMinutes: number;
  currentVersion: number;
  sourceReviewId: string | null;
  status: "active" | "archived";
  createdAt: string;
  updatedAt: string;
};
export type PlanVersion = {
  id: string;
  planId: string;
  versionNo: number;
  snapshot: Record<string, unknown>;
  changeReason: string | null;
  createdAt: string;
};
export type Task = {
  id: string;
  planId: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: Priority;
  tags: string[];
  estimatedMinutes: number | null;
  status: TaskStatus;
  completionVersion: number;
  actualMinutesTotal: number;
  executionLogCount: number;
  createdAt: string;
  updatedAt: string;
};
export type ExecutionLog = {
  id: string;
  taskId: string;
  startedAt: string;
  endedAt: string;
  actualMinutes: number;
  actualMinutesManual: boolean;
  blockerReason: string | null;
  memo: string | null;
  createdAt: string;
};
/** 계획 단위 실행 기록 목록의 항목: 연결된 할 일 제목을 함께 받는다. */
export type PlanExecutionLog = ExecutionLog & { taskTitle: string };
export type CompletionRecord = {
  id: string;
  completionVersion: number;
  completedAt: string;
  cancelledAt: string | null;
};
export type TaskDetail = Task & { executionLogs: ExecutionLog[]; completionRecords: CompletionRecord[] };
export type Review = {
  id: string;
  planId: string;
  periodStart: string;
  periodEnd: string;
  wentWell: string | null;
  toImprove: string | null;
  gapNote: string | null;
  blockerNote: string | null;
  improvement: string | null;
  appliedPlanId: string | null;
  createdAt: string;
  updatedAt: string;
};
export type ScopePlan = { id: string; title: string; startDate: string; endDate: string; status: string };
/** 회고 범위: 계획 하나 또는 기간(그 기간과 겹치는 계획들). */
export type ReviewScope = { planId: string } | { from: string; to: string };
export type ReviewSummary = {
  kind?: "plan" | "period";
  from?: string;
  to?: string;
  plans?: ScopePlan[];
  planIds: string[];
  today: string;
  completionRate: number;
  taskCount: number;
  completedCount: number;
  lateCount: number;
  blockedCount: number;
  expectedMinutes: number;
  actualMinutes: number;
  differenceMinutes: number;
};
export type MetricKey = "planned" | "completed" | "late" | "blocked" | "expected" | "actual" | "difference";
export type TaskEvidence = {
  kind: "task";
  id: string;
  planId: string;
  title: string;
  status: TaskStatus;
  dueDate: string | null;
  estimatedMinutes: number | null;
  actualMinutes: number;
  differenceMinutes: number;
};
export type LogEvidence = {
  kind: "log";
  id: string;
  taskId: string;
  taskTitle: string;
  planId: string;
  startedAt: string;
  endedAt: string;
  actualMinutes: number;
  actualMinutesManual: boolean;
  blockerReason: string | null;
};
/** 지표별 근거(C83): value(회고 값)와 listTotal(목록 개수 또는 합계)은 서버가 같은 조건으로 계산한다. */
export type Evidence = {
  kind: "plan" | "period";
  plans: ScopePlan[];
  today: string;
  metric: MetricKey;
  unit: "count" | "minutes";
  value: number;
  listTotal: number;
  items: (TaskEvidence | LogEvidence)[];
};
export type ReviewCharts = {
  byTask: { taskId: string; title: string; expectedMinutes: number; actualMinutes: number; differenceMinutes: number }[];
  status: { done: number; late: number; inProgress: number };
  blockers: LogEvidence[];
};
export type TaskQuery = {
  q?: string;
  status?: TaskStatus | "";
  priority?: Priority | "";
  tag?: string;
  dueFrom?: string;
  dueTo?: string;
  sort?: "created_at" | "due_date" | "priority" | "title" | "estimated_minutes";
  dir?: "asc" | "desc";
};

/** 서버 오류 응답({ error: { code, message } }) 또는 네트워크 실패. message는 화면에 그대로 보여 줄 수 있다. */
export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const errorMessage = (e: unknown) =>
  e instanceof ApiError ? e.message : "알 수 없는 오류가 발생했습니다. 다시 시도하세요.";

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      method,
      headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "network", "서버에 연결할 수 없습니다. 네트워크 상태를 확인한 뒤 다시 시도하세요.");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "http_" + res.status,
      err?.message ?? `서버 오류가 발생했습니다(${res.status}). 잠시 뒤 다시 시도하세요.`,
      err?.details,
    );
  }
  return data as T;
}

const qs = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return s ? "?" + s : "";
};

export type PlanInput = {
  title: string;
  startDate: string;
  endDate: string;
  priority: Priority;
  successCriteria: string | null;
  estimatedMinutes: number;
};
export type TaskInput = {
  title: string;
  description: string | null;
  dueDate: string | null;
  priority: Priority;
  tags: string[];
  estimatedMinutes: number | null;
};
export type LogInput = {
  startedAt: string;
  endedAt: string;
  actualMinutes?: number;
  blockerReason: string | null;
  memo: string | null;
};
export type ReviewInput = Omit<Review, "id" | "planId" | "appliedPlanId" | "createdAt" | "updatedAt">;

export const api = {
  listPlans: (status: "active" | "archived" | "all" = "all") =>
    request<{ items: Plan[] }>("GET", "/plans" + qs({ status })).then((r) => r.items),
  getPlan: (id: string) => request<Plan>("GET", `/plans/${id}`),
  createPlan: (input: PlanInput) => request<Plan>("POST", "/plans", input),
  updatePlan: (id: string, input: Partial<PlanInput> & { changeReason: string; expectedVersion?: number }) =>
    request<Plan>("PATCH", `/plans/${id}`, input),
  archivePlan: (id: string) => request<Plan>("POST", `/plans/${id}/archive`, {}),
  planVersions: (id: string) => request<{ items: PlanVersion[] }>("GET", `/plans/${id}/versions`).then((r) => r.items),

  listTasks: (planId: string, q: TaskQuery = {}) =>
    request<{ items: Task[] }>(
      "GET",
      `/plans/${planId}/tasks` + qs({ q: q.q, status: q.status, priority: q.priority, tag: q.tag, due_from: q.dueFrom, due_to: q.dueTo, sort: q.sort, dir: q.dir }),
    ).then((r) => r.items),
  getTask: (id: string) => request<TaskDetail>("GET", `/tasks/${id}`),
  createTask: (planId: string, input: TaskInput) => request<Task>("POST", `/plans/${planId}/tasks`, input),
  updateTask: (id: string, input: Partial<TaskInput>) => request<Task>("PATCH", `/tasks/${id}`, input),
  deleteTask: (id: string) => request<void>("DELETE", `/tasks/${id}`),
  /** key는 버튼을 누를 때마다 새로 만들고, 실패 후 재시도할 때는 같은 값을 다시 보낸다. */
  setCompletion: (id: string, action: "complete" | "uncomplete", key: string) =>
    request<{ task: Task; changed: boolean }>("POST", `/tasks/${id}/${action}`, undefined, { "Idempotency-Key": key }),

  listPlanLogs: (planId: string) =>
    request<{ items: PlanExecutionLog[] }>("GET", `/plans/${planId}/execution-logs`).then((r) => r.items),
  createLog: (taskId: string, input: LogInput) => request<ExecutionLog>("POST", `/tasks/${taskId}/execution-logs`, input),
  updateLog: (id: string, input: Partial<LogInput>) => request<ExecutionLog>("PATCH", `/execution-logs/${id}`, input),
  revertLog: (id: string) => request<ExecutionLog>("POST", `/execution-logs/${id}/revert-auto`, {}),

  listReviews: (planId: string) => request<{ items: Review[] }>("GET", `/plans/${planId}/reviews`).then((r) => r.items),
  createReview: (planId: string, input: ReviewInput) => request<Review>("POST", `/plans/${planId}/reviews`, input),
  updateReview: (id: string, input: Partial<ReviewInput>) => request<Review>("PATCH", `/reviews/${id}`, input),
  reviewSummary: (planId: string) => request<ReviewSummary>("GET", `/plans/${planId}/review-summary`),
  getReview: (id: string) => request<Review>("GET", `/reviews/${id}`),
  scopeSummary: (scope: ReviewScope) =>
    "planId" in scope
      ? request<ReviewSummary>("GET", `/plans/${scope.planId}/review-summary`)
      : request<ReviewSummary>("GET", "/review-summary" + qs({ from: scope.from, to: scope.to })),
  evidence: (scope: ReviewScope, metric: MetricKey) =>
    "planId" in scope
      ? request<Evidence>("GET", `/plans/${scope.planId}/review-evidence/${metric}`)
      : request<Evidence>("GET", `/review-evidence/${metric}` + qs({ from: scope.from, to: scope.to })),
  charts: (scope: ReviewScope) =>
    "planId" in scope
      ? request<ReviewCharts>("GET", `/plans/${scope.planId}/review-charts`)
      : request<ReviewCharts>("GET", "/review-charts" + qs({ from: scope.from, to: scope.to })),
  /** 회고 개선점을 다음 계획에 반영: 새 계획 생성 + 양방향 연결(서버 한 트랜잭션). 이미 반영했으면 409. */
  applyReview: (reviewId: string, input: PlanInput) =>
    request<{ plan: Plan; review: Review }>("POST", `/reviews/${reviewId}/apply`, input),
};

export const priorityLabel: Record<Priority, string> = { high: "높음", medium: "보통", low: "낮음" };
export const statusLabel: Record<TaskStatus, string> = { in_progress: "진행 중", done: "완료" };
