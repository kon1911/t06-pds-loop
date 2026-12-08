export const states = ["예정", "진행 중", "완료", "지연", "막힘"] as const;
export type Status = (typeof states)[number];
export type Execution = { actual: number | null; note: string; cause: string };
export type Task = {
  id: string;
  plan: string;
  title: string;
  day: string;
  status: Status;
  estimate: number | null;
  due: string | null;
  deleted?: boolean;
  logs: Execution[];
};
export type Plan = {
  id: string;
  title: string;
  goal: string;
  improvement: string;
  history: string[];
};
export type Data = { plans: Plan[]; tasks: Task[] };
export function day(offset = 0, now = new Date()) {
  const date = new Date(now.getTime() + (offset * 24 + 9) * 3_600_000);
  return date.toISOString().slice(0, 10);
}
export function minutes(task: Task) {
  const entered = task.logs.flatMap((log) =>
    log.actual === null ? [] : [log.actual],
  );
  return entered.length ? entered.reduce((sum, n) => sum + n, 0) : null;
}
export function isLate(task: Task, today = day()) {
  return task.status !== "완료" && !!task.due && task.due < today;
}
export function isBlocked(task: Task) {
  return task.logs.some((log) => log.cause.trim().length > 0);
}
export function summarize(input: Task[], today = day()) {
  const tasks = input.filter((task) => !task.deleted);
  const count = (s: Status) => tasks.filter((t) => t.status === s).length;
  const estimate = tasks.reduce((a, t) => a + (t.estimate ?? 0), 0);
  const actual = tasks.reduce((a, t) => a + (minutes(t) ?? 0), 0);
  return {
    total: tasks.length,
    done: count("완료"),
    late: tasks.filter((t) => isLate(t, today)).length,
    blocked: tasks.filter(isBlocked).length,
    rate: tasks.length ? Math.round((100 * count("완료")) / tasks.length) : 0,
    estimate,
    actual,
    diff: actual - estimate,
  };
}
export interface DiaryRepository {
  read(): Promise<Data>;
  save(data: Data): Promise<void>;
}
export type Scenario = "sample" | "empty" | "loading" | "offline" | "saveError";
