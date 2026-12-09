// 실행 기록 화면: 할 일 목록(검색·필터·정렬은 서버), 할 일 생성·수정·삭제, 완료/완료 취소, 실행 기록.
// 검색·필터·정렬·열린 할 일은 URL 쿼리에 두어 새로고침 후에도 유지한다(urlState.ts).
// 실행 기록 ↔ 할 일 양방향 이동: 계획 단위 실행 기록 목록에서 할 일을 열고, 할 일 상세에서 목록의 기록으로 이동한다.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Check, FilterX, ListTree, Plus, RotateCcw, Search, Trash2, Undo2, X } from "lucide-react";
import {
  api,
  ApiError,
  errorMessage,
  priorityLabel,
  statusLabel,
  type ExecutionLog,
  type PlanExecutionLog,
  type Priority,
  type Task,
  type TaskQuery,
} from "./api";
import type { Shared } from "./main";
import { PlanPicker } from "./Plans";
import { formatSeoul, seoulInputToUtc, utcToSeoulInput } from "./time";
import { Loaded, Modal, SaveError, formReader, useLoad, type Load } from "./ui";
import { DEFAULT_TASK_QUERY, describeSort, hasFilters, readParam, readTaskQuery, writeParams, writeTaskQuery } from "./urlState";

const sortOptions: [NonNullable<TaskQuery["sort"]>, string][] = [
  ["created_at", "등록순"],
  ["due_date", "마감일순"],
  ["priority", "우선순위순"],
  ["title", "제목순"],
  ["estimated_minutes", "예상 시간순"],
];

export function Tasks({ plans, plan, selectPlan, notify }: Shared) {
  const [query, setQuery] = useState<TaskQuery>(readTaskQuery);
  const [openId, setOpenIdState] = useState<string | null>(() => readParam("task"));
  const [focusLog, setFocusLog] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [rowError, setRowError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const tasks = useLoad(() => (plan ? api.listTasks(plan.id, query) : Promise.resolve([])), [plan?.id, query]);
  // 완료 수 확인용 서버 집계와 계획 단위 실행 기록 목록. 화면에서 계산하지 않는다.
  const summary = useLoad(() => (plan ? api.reviewSummary(plan.id) : Promise.resolve(null)), [plan?.id]);
  const planLogs = useLoad(() => (plan ? api.listPlanLogs(plan.id) : Promise.resolve([])), [plan?.id]);
  const refresh = () => {
    tasks.reload();
    summary.reload();
    planLogs.reload();
  };
  useEffect(() => writeTaskQuery(query), [query]);
  function setOpenId(id: string | null) {
    setOpenIdState(id);
    writeParams({ task: id });
  }
  // 할 일 상세의 "목록에서 보기": 대화상자를 닫고 목록의 해당 실행 기록으로 이동해 강조한다.
  useEffect(() => {
    if (!focusLog || planLogs.state !== "ready") return;
    const el = document.getElementById("planlog-" + focusLog);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
    const timer = setTimeout(() => setFocusLog(null), 4000);
    return () => clearTimeout(timer);
  }, [focusLog, planLogs.state]);
  // 완료 버튼: 누를 때마다 새 키를 만들고, 실패하면 키를 남겨 두었다가 재시도 때 같은 키를 다시 보낸다.
  const pendingKeys = useRef(new Map<string, string>());

  async function toggle(task: Task) {
    const action = task.status === "done" ? "uncomplete" : "complete";
    const slot = task.id + ":" + action;
    let key = pendingKeys.current.get(slot);
    if (!key) {
      key = crypto.randomUUID();
      pendingKeys.current.set(slot, key);
    }
    setBusy(task.id);
    setRowError("");
    try {
      await api.setCompletion(task.id, action, key);
      pendingKeys.current.delete(slot);
      refresh();
      notify(action === "complete" ? "완료로 바꿨습니다." : "진행 중으로 되돌렸습니다.");
    } catch (e) {
      // 같은 키로 다시 보내도 서버는 첫 결과만 적용한다. 키가 다른 요청에 쓰였다는 응답이면 새 키로 바꾼다.
      if (e instanceof ApiError && e.status !== 0 && e.status < 500) pendingKeys.current.delete(slot);
      setRowError(`‘${task.title}’ 상태를 바꾸지 못했습니다. ${errorMessage(e)} 다시 누르면 같은 요청으로 재시도합니다.`);
    } finally {
      setBusy(null);
    }
  }

  if (!plan) return <p className="card empty">등록된 계획이 없습니다. 계획 관리에서 계획을 먼저 등록하세요.</p>;
  const set = (patch: Partial<TaskQuery>) => setQuery((q) => ({ ...q, ...patch }));
  return (
    <section className="card">
      <div className="cardhead">
        <h3>할 일 목록</h3>
        <button className="secondary" disabled={plan.status === "archived"} onClick={() => setCreating(true)}>
          <Plus size={14} /> 할 일 추가
        </button>
      </div>
      <div className="filters">
        <PlanPicker plans={plans} plan={plan} selectPlan={selectPlan} />
        <label className="search">
          <Search size={16} />
          <input
            aria-label="할 일 검색"
            placeholder="제목·설명 검색"
            maxLength={100}
            value={query.q ?? ""}
            onChange={(e) => set({ q: e.target.value })}
          />
        </label>
        <select aria-label="상태 필터" value={query.status ?? ""} onChange={(e) => set({ status: e.target.value as TaskQuery["status"] })}>
          <option value="">전체 상태</option>
          <option value="in_progress">진행 중</option>
          <option value="done">완료</option>
        </select>
        <select
          aria-label="우선순위 필터"
          value={query.priority ?? ""}
          onChange={(e) => set({ priority: e.target.value as TaskQuery["priority"] })}
        >
          <option value="">전체 우선순위</option>
          {(Object.keys(priorityLabel) as Priority[]).map((k) => (
            <option key={k} value={k}>
              {priorityLabel[k]}
            </option>
          ))}
        </select>
        <input
          aria-label="태그 필터"
          placeholder="태그"
          maxLength={30}
          value={query.tag ?? ""}
          onChange={(e) => set({ tag: e.target.value.trim() })}
        />
        <label className="inline">
          마감 시작
          <input
            type="date"
            aria-label="마감일 시작"
            value={query.dueFrom ?? ""}
            onChange={(e) => set({ dueFrom: e.target.value || undefined })}
          />
        </label>
        <label className="inline">
          마감 끝
          <input type="date" aria-label="마감일 끝" value={query.dueTo ?? ""} onChange={(e) => set({ dueTo: e.target.value || undefined })} />
        </label>
        <select aria-label="정렬" value={query.sort} onChange={(e) => set({ sort: e.target.value as TaskQuery["sort"] })}>
          {sortOptions.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select aria-label="정렬 방향" value={query.dir} onChange={(e) => set({ dir: e.target.value as TaskQuery["dir"] })}>
          <option value="asc">오름차순</option>
          <option value="desc">내림차순</option>
        </select>
        <button
          className="secondary"
          disabled={!hasFilters(query)}
          onClick={() => setQuery((q) => ({ ...DEFAULT_TASK_QUERY, sort: q.sort, dir: q.dir }))}
        >
          <FilterX size={14} /> 필터 초기화
        </button>
      </div>
      <SortNote query={query} />
      <Loaded load={summary}>
        {(s) =>
          s && (
            <p className="summarystrip" data-testid="task-summary">
              서버 회고 집계 · 계획 수 <b data-metric="계획 수">{s.taskCount}개</b> · 완료 <b data-metric="완료">{s.completedCount}개</b>{" "}
              <a href="#see">회고 분석에서 보기</a>
            </p>
          )
        }
      </Loaded>
      <SaveError message={rowError} />
      <Loaded load={tasks}>
        {(items) =>
          items.length ? (
            <ul className="tasklist">
              {items.map((t) => (
                <li className="taskrow" key={t.id} data-task-id={t.id}>
                  <button className="taskopen" onClick={() => setOpenId(t.id)}>
                    <b>{t.title}</b>
                    <small>
                      마감 {t.dueDate ?? "미지정"} · 우선순위 {priorityLabel[t.priority]}
                      {t.tags.length ? " · #" + t.tags.join(" #") : ""} · 예상{" "}
                      {t.estimatedMinutes === null ? "미입력" : t.estimatedMinutes + "분"} · 실제 {t.actualMinutesTotal}분 (기록{" "}
                      {t.executionLogCount}건)
                    </small>
                  </button>
                  <span className={"status " + (t.status === "done" ? "s2" : "s1")}>{statusLabel[t.status]}</span>
                  <button
                    className="secondary"
                    disabled={busy === t.id}
                    aria-label={(t.status === "done" ? "완료 취소: " : "완료: ") + t.title}
                    onClick={() => void toggle(t)}
                  >
                    {t.status === "done" ? <Undo2 size={14} /> : <Check size={14} />}
                    {t.status === "done" ? "완료 취소" : "완료"}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">조건에 맞는 할 일이 없습니다.</p>
          )
        }
      </Loaded>
      <PlanLogList load={planLogs} focusId={focusLog} open={setOpenId} />
      {creating && (
        <TaskForm
          planId={plan.id}
          close={() => setCreating(false)}
          saved={() => {
            setCreating(false);
            refresh();
            notify("할 일을 저장했습니다.");
          }}
        />
      )}
      {openId && (
        <TaskDetail
          id={openId}
          close={() => setOpenId(null)}
          changed={(message) => {
            refresh();
            notify(message);
          }}
          removed={() => {
            setOpenId(null);
            refresh();
            notify("할 일을 삭제했습니다.");
          }}
          showInList={(logId) => {
            setOpenId(null);
            setFocusLog(logId);
          }}
        />
      )}
    </section>
  );
}

/** 현재 정렬 기준·방향과 보조 기준을 글자로 보여 준다(서버 ORDER BY와 같은 규칙). */
function SortNote({ query }: { query: TaskQuery }) {
  const { primary, secondary } = describeSort(query);
  return (
    <p className="sortnote" data-testid="sort-description" aria-live="polite">
      <b>현재 정렬:</b> {primary} <span>· 보조 기준: {secondary}</span>
    </p>
  );
}

/** 계획 단위 실행 기록 목록. 각 기록에서 연결된 할 일을 연다. */
function PlanLogList({
  load,
  focusId,
  open,
}: {
  load: Load<PlanExecutionLog[]>;
  focusId: string | null;
  open: (taskId: string) => void;
}) {
  return (
    <section className="planlogs" aria-labelledby="planlogs-title">
      <h3 id="planlogs-title">
        <ListTree size={16} /> 실행 기록 목록
      </h3>
      <p className="hint">이 계획의 실행 기록 전체입니다(시작 시각순). 할 일 이름을 누르면 그 할 일과 실행 기록이 열립니다.</p>
      <Loaded load={load}>
        {(logs) =>
          logs.length ? (
            <ul className="loglist">
              {logs.map((log) => (
                <li
                  key={log.id}
                  id={"planlog-" + log.id}
                  tabIndex={-1}
                  className={"planlog" + (focusId === log.id ? " highlight" : "")}
                  data-plan-log-id={log.id}
                  data-task-id={log.taskId}
                >
                  <span>
                    {formatSeoul(log.startedAt)} ~ {formatSeoul(log.endedAt)} · 실제 {log.actualMinutes}분{" "}
                    <span className={"status " + (log.actualMinutesManual ? "s3" : "s1")}>
                      {log.actualMinutesManual ? "직접 입력" : "자동 계산"}
                    </span>
                  </span>
                  {log.blockerReason && <small>막힘: {log.blockerReason}</small>}
                  <button className="linkbtn" aria-label={"할 일 열기: " + log.taskTitle} onClick={() => open(log.taskId)}>
                    할 일: {log.taskTitle}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">이 계획에는 실행 기록이 없습니다.</p>
          )
        }
      </Loaded>
    </section>
  );
}

/** 여러 태그 입력: Enter 또는 쉼표로 추가, ×로 삭제. 폼에는 숨은 칸(tags)으로 쉼표 구분 값을 보낸다. */
function TagInput({ initial }: { initial: string[] }) {
  const [tags, setTags] = useState(initial);
  const [text, setText] = useState("");
  function add(raw: string[]) {
    const next = [...tags];
    for (const t of raw.map((x) => x.trim()).filter(Boolean)) if (!next.includes(t)) next.push(t);
    setTags(next);
  }
  function change(value: string) {
    if (value.includes(",")) {
      const parts = value.split(",");
      add(parts.slice(0, -1));
      setText(parts[parts.length - 1]);
    } else setText(value);
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      add([text]);
      setText("");
    } else if (e.key === "Backspace" && text === "" && tags.length) setTags(tags.slice(0, -1));
  }
  const pending = text.trim() && !tags.includes(text.trim()) ? [text.trim()] : [];
  return (
    <div className="taginput">
      <label>
        태그 (Enter 또는 쉼표로 추가)
        <input value={text} maxLength={30} placeholder="예: 글쓰기" onChange={(e) => change(e.target.value)} onKeyDown={key} />
      </label>
      <input type="hidden" name="tags" value={[...tags, ...pending].join(",")} />
      <ul className="chips" aria-label="입력한 태그">
        {tags.map((t) => (
          <li key={t}>
            #{t}
            <button type="button" className="iconbtn" aria-label={"태그 삭제: " + t} onClick={() => setTags(tags.filter((x) => x !== t))}>
              <X size={12} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TaskFields({ task }: { task?: Task }) {
  return (
    <>
      <label>
        제목
        <input name="title" required maxLength={120} defaultValue={task?.title} />
      </label>
      <label>
        설명
        <textarea name="description" maxLength={2000} defaultValue={task?.description ?? ""} />
      </label>
      <div className="formpair">
        <label>
          마감일
          <input type="date" name="dueDate" defaultValue={task?.dueDate ?? ""} />
        </label>
        <label>
          우선순위
          <select name="priority" defaultValue={task?.priority ?? "medium"}>
            {(Object.keys(priorityLabel) as Priority[]).map((k) => (
              <option key={k} value={k}>
                {priorityLabel[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="formpair">
        <TagInput initial={task?.tags ?? []} />
        <label>
          예상 시간 (분)
          <input type="number" name="estimatedMinutes" min={0} step={1} placeholder="미입력" defaultValue={task?.estimatedMinutes ?? ""} />
        </label>
      </div>
    </>
  );
}

function readTask(form: HTMLFormElement) {
  const r = formReader(form);
  return {
    title: r.str("title"),
    description: r.opt("description"),
    dueDate: r.opt("dueDate"),
    priority: r.str("priority") as Priority,
    tags: r.tags("tags"),
    estimatedMinutes: r.num("estimatedMinutes"),
  };
}

function TaskForm({ planId, close, saved }: { planId: string; close: () => void; saved: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.createTask(planId, readTask(e.currentTarget));
      saved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="할 일 추가" label="DO" onClose={close}>
      <form onSubmit={submit}>
        <TaskFields />
        <SaveError message={error} />
        <button className="primary" type="submit" disabled={busy}>
          할 일 저장
        </button>
      </form>
    </Modal>
  );
}

function TaskDetail({
  id,
  close,
  changed,
  removed,
  showInList,
}: {
  id: string;
  close: () => void;
  changed: (message: string) => void;
  removed: () => void;
  showInList: (logId: string) => void;
}) {
  const detail = useLoad(() => api.getTask(id), [id]);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logForm, setLogForm] = useState<ExecutionLog | "new" | null>(null);
  const done = (message: string) => {
    detail.reload();
    changed(message);
  };
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.updateTask(id, readTask(e.currentTarget));
      done("할 일을 저장했습니다.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api.deleteTask(id);
      removed();
    } catch (err) {
      setError(errorMessage(err));
      setConfirming(false);
      setBusy(false);
    }
  }
  return (
    <Modal title="할 일 및 실행 기록" label="DO" onClose={close}>
      <Loaded load={detail}>
        {(task) => (
          <>
            <form onSubmit={save} key={task.updatedAt}>
              <TaskFields task={task} />
              <SaveError message={error} />
              <div className="actions">
                <button type="button" className="secondary danger" onClick={() => setConfirming(true)}>
                  <Trash2 size={14} /> 삭제
                </button>
                <button className="primary" type="submit" disabled={busy}>
                  할 일 저장
                </button>
              </div>
            </form>
            {confirming && (
              <Modal title="할 일 삭제" label="확인" role="alertdialog" onClose={() => setConfirming(false)}>
                <p>
                  ‘{task.title}’을(를) 삭제할까요? 목록과 회고 집계에서 빠지고, 실행 기록 {task.executionLogCount}건도 함께 보이지 않게
                  됩니다.
                </p>
                <div className="actions">
                  <button type="button" className="secondary" onClick={() => setConfirming(false)}>
                    취소
                  </button>
                  <button type="button" className="primary danger" disabled={busy} onClick={() => void remove()}>
                    삭제 확인
                  </button>
                </div>
              </Modal>
            )}
            <h4>완료 기록</h4>
            <p className="completion" data-testid="completion-records">
              현재 상태 <b>{statusLabel[task.status]}</b> · 유효한 완료 기록{" "}
              <b data-count="active">{task.completionRecords.filter((r) => r.cancelledAt === null).length}건</b> · 취소된 기록{" "}
              <b data-count="cancelled">{task.completionRecords.filter((r) => r.cancelledAt !== null).length}건</b>
            </p>
            {task.completionRecords.length > 0 && (
              <ol className="versions completions">
                {task.completionRecords.map((r) => (
                  <li key={r.id}>
                    {r.completionVersion}번째 완료 · {formatSeoul(r.completedAt)}
                    {r.cancelledAt ? ` · 취소 ${formatSeoul(r.cancelledAt)}` : " · 유효"}
                  </li>
                ))}
              </ol>
            )}
            <h4>실행 기록</h4>
            <p className="hint">시각은 서울 시간으로 입력·표시합니다. 실제 시간 합계 {task.actualMinutesTotal}분</p>
            <ul className="loglist">
              {task.executionLogs.map((log) => (
                <LogItem
                  key={log.id}
                  log={log}
                  edit={() => setLogForm(log)}
                  reverted={() => done("자동 계산으로 되돌렸습니다.")}
                  showInList={() => showInList(log.id)}
                />
              ))}
            </ul>
            {!task.executionLogs.length && <p className="empty">실행 기록이 없습니다.</p>}
            {logForm ? (
              <LogForm
                key={logForm === "new" ? "new" : logForm.id}
                taskId={task.id}
                log={logForm === "new" ? undefined : logForm}
                cancel={() => setLogForm(null)}
                saved={() => {
                  setLogForm(null);
                  done("실행 기록을 저장했습니다.");
                }}
              />
            ) : (
              <button className="secondary" onClick={() => setLogForm("new")}>
                <Plus size={14} /> 실행 기록 추가
              </button>
            )}
          </>
        )}
      </Loaded>
    </Modal>
  );
}

function LogItem({
  log,
  edit,
  reverted,
  showInList,
}: {
  log: ExecutionLog;
  edit: () => void;
  reverted: () => void;
  showInList: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function revert() {
    setBusy(true);
    setError("");
    try {
      await api.revertLog(log.id);
      reverted();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="logitem" data-log-id={log.id}>
      <span>
        {formatSeoul(log.startedAt)} ~ {formatSeoul(log.endedAt)} · 실제 {log.actualMinutes}분{" "}
        <span className={"status " + (log.actualMinutesManual ? "s3" : "s1")}>{log.actualMinutesManual ? "직접 입력" : "자동 계산"}</span>
      </span>
      {log.blockerReason && <small>막힘: {log.blockerReason}</small>}
      {log.memo && <small>메모: {log.memo}</small>}
      <SaveError message={error} />
      <div className="actions">
        <button className="linkbtn" onClick={edit}>
          수정
        </button>
        <button className="linkbtn" onClick={showInList}>
          <ListTree size={13} /> 목록에서 보기
        </button>
        {log.actualMinutesManual && (
          <button className="linkbtn" disabled={busy} onClick={() => void revert()}>
            <RotateCcw size={13} /> 자동 계산으로 되돌리기
          </button>
        )}
      </div>
    </li>
  );
}

function LogForm({
  taskId,
  log,
  cancel,
  saved,
}: {
  taskId: string;
  log?: ExecutionLog;
  cancel: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = formReader(e.currentTarget);
    const startedAt = seoulInputToUtc(r.str("startedAt"));
    const endedAt = seoulInputToUtc(r.str("endedAt"));
    if (!startedAt || !endedAt) {
      setError("시작·종료 시각을 날짜와 시간까지 입력하세요.");
      return;
    }
    const actual = r.num("actualMinutes");
    // 실제 시간 칸에 값을 넣으면 항상 "직접 입력"으로 보낸다(값이 같아도). 비우면 보내지 않는다.
    const input = {
      startedAt,
      endedAt,
      ...(actual === null ? {} : { actualMinutes: actual }),
      blockerReason: r.opt("blockerReason"),
      memo: r.opt("memo"),
    };
    setBusy(true);
    setError("");
    try {
      if (log) await api.updateLog(log.id, input);
      else await api.createLog(taskId, input);
      saved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="logform" aria-label={log ? "실행 기록 수정" : "실행 기록 추가"}>
      <div className="formpair">
        <label>
          시작 (서울)
          <input type="datetime-local" name="startedAt" required defaultValue={log ? utcToSeoulInput(log.startedAt) : ""} />
        </label>
        <label>
          종료 (서울)
          <input type="datetime-local" name="endedAt" required defaultValue={log ? utcToSeoulInput(log.endedAt) : ""} />
        </label>
      </div>
      <label>
        실제 시간 (분)
        <input
          type="number"
          name="actualMinutes"
          min={0}
          step={1}
          defaultValue={log?.actualMinutesManual ? log.actualMinutes : ""}
          placeholder={log && !log.actualMinutesManual ? `자동 계산 (현재 ${log.actualMinutes}분)` : "비우면 자동 계산"}
        />
      </label>
      <p className="hint">
        비워 두면 종료 − 시작(분)으로 자동 계산합니다. 값을 넣으면 쉬는 시간을 뺀 “직접 입력” 값으로 저장하며, 종료 − 시작보다 클 수
        없습니다.
        {log?.actualMinutesManual ? " 직접 입력을 없애려면 목록의 ‘자동 계산으로 되돌리기’를 누르세요." : ""}
      </p>
      <div className="formpair">
        <label>
          막힘 사유
          <input name="blockerReason" maxLength={500} defaultValue={log?.blockerReason ?? ""} />
        </label>
        <label>
          메모
          <input name="memo" maxLength={2000} defaultValue={log?.memo ?? ""} />
        </label>
      </div>
      <SaveError message={error} />
      <div className="actions">
        <button type="button" className="secondary" onClick={cancel}>
          취소
        </button>
        <button className="primary" type="submit" disabled={busy}>
          실행 기록 저장
        </button>
      </div>
    </form>
  );
}
