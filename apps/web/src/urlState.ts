// 화면 상태(대상 계획, 할 일 검색·필터·정렬, 열린 할 일)를 URL 쿼리에 둔다.
// 새로고침하거나 주소를 복사해 열어도 같은 상태로 복원된다. 화면 이동은 해시(#do 등)로 하며 쿼리는 유지된다.
import type { Priority, TaskQuery, TaskStatus } from "./api";

export function readParam(name: string): string | null {
  const v = new URLSearchParams(location.search).get(name);
  return v === null || v === "" ? null : v;
}

/** 값이 비면 쿼리에서 지운다. 브라우저 기록을 늘리지 않도록 replaceState를 쓴다. */
export function writeParams(patch: Record<string, string | null | undefined>) {
  const params = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || v === "") params.delete(k);
    else params.set(k, v);
  }
  const search = params.toString();
  history.replaceState(history.state, "", location.pathname + (search ? "?" + search : "") + location.hash);
}

const SORTS = ["created_at", "due_date", "priority", "title", "estimated_minutes"] as const;
const STATUSES: TaskStatus[] = ["in_progress", "done"];
const PRIORITIES: Priority[] = ["high", "medium", "low"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_TASK_QUERY: TaskQuery = { sort: "created_at", dir: "asc" };

/** URL에서 할 일 조회 조건을 읽는다. 허용하지 않는 값은 버리고 기본값을 쓴다(서버 400 방지). */
export function readTaskQuery(): TaskQuery {
  const pick = <T extends string>(name: string, allowed: readonly T[]) => {
    const v = readParam(name);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
  };
  const date = (name: string) => {
    const v = readParam(name);
    return v && DATE.test(v) ? v : undefined;
  };
  const q = readParam("q")?.slice(0, 100);
  const tag = readParam("tag")?.trim().slice(0, 30);
  return {
    ...(q ? { q } : {}),
    ...(pick("status", STATUSES) ? { status: pick("status", STATUSES) } : {}),
    ...(pick("priority", PRIORITIES) ? { priority: pick("priority", PRIORITIES) } : {}),
    ...(tag ? { tag } : {}),
    ...(date("due_from") ? { dueFrom: date("due_from") } : {}),
    ...(date("due_to") ? { dueTo: date("due_to") } : {}),
    sort: pick("sort", SORTS) ?? "created_at",
    dir: pick("dir", ["asc", "desc"] as const) ?? "asc",
  };
}

export function writeTaskQuery(q: TaskQuery) {
  writeParams({
    q: q.q,
    status: q.status,
    priority: q.priority,
    tag: q.tag,
    due_from: q.dueFrom,
    due_to: q.dueTo,
    // 기본값은 주소에 남기지 않는다.
    sort: q.sort === "created_at" ? null : q.sort,
    dir: q.dir === "asc" ? null : q.dir,
  });
}

/** 검색·필터 조건(정렬 제외)이 하나라도 있는지. */
export const hasFilters = (q: TaskQuery) => !!(q.q || q.status || q.priority || q.tag || q.dueFrom || q.dueTo);

const SORT_TEXT: Record<NonNullable<TaskQuery["sort"]>, { name: string; asc: string; desc: string }> = {
  created_at: { name: "등록순", asc: "먼저 등록한 할 일부터", desc: "나중에 등록한 할 일부터" },
  due_date: { name: "마감일", asc: "마감일이 빠른 날짜부터", desc: "마감일이 늦은 날짜부터" },
  priority: { name: "우선순위", asc: "높음 → 보통 → 낮음", desc: "낮음 → 보통 → 높음" },
  title: { name: "제목", asc: "문자 코드 순(숫자·영문 대문자·소문자·한글)", desc: "문자 코드 역순" },
  estimated_minutes: { name: "예상 시간", asc: "짧은 시간부터", desc: "긴 시간부터" },
};

/**
 * 서버 정렬 규칙을 글자로 설명한다(apps/api/src/repositories/tasks.ts의 ORDER BY와 같아야 한다).
 * ORDER BY <기준> <방향> NULLS LAST, created_at ASC, id ASC
 */
export function describeSort(q: TaskQuery) {
  const sort = q.sort ?? "created_at";
  const dir = q.dir ?? "asc";
  const t = SORT_TEXT[sort];
  const primary = `${t.name} ${dir === "asc" ? "오름차순" : "내림차순"} (${t[dir]})`;
  const nulls =
    sort === "due_date" ? "마감일 미지정은 방향과 관계없이 맨 뒤" : sort === "estimated_minutes" ? "예상 시간 미입력은 방향과 관계없이 맨 뒤" : null;
  const tie = sort === "created_at" ? "등록 시각이 같으면 ID 순" : "값이 같으면 등록순(먼저 등록한 할 일부터), 그다음 ID 순";
  return { primary, secondary: [nulls, tie].filter(Boolean).join(" · ") };
}
