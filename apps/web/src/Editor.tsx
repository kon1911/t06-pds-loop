import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  day,
  states,
  type Data,
  type Plan,
  type Task,
  type Status,
} from "./model";
export type EditorState =
  | { kind: "plan" | "detail" | "remove"; plan?: Plan }
  | { kind: "task"; task?: Task };
export function Editor({
  view,
  data,
  change,
  close,
  save,
}: {
  view: EditorState;
  data: Data;
  change: (v: EditorState) => void;
  close: () => void;
  save: (d: Data) => Promise<boolean>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, E] = useState("");
  useEffect(() => {
    const dlg = ref.current!;
    dlg.showModal();
    return () => dlg.close();
  }, []);
  const p = "plan" in view ? view.plan : undefined,
    t = "task" in view ? view.task : undefined;
  const title =
    view.kind === "detail"
      ? p!.title
      : view.kind === "remove"
        ? "계획을 삭제할까요?"
        : view.kind === "task"
          ? "할 일 및 실행 기록"
          : p
            ? "계획 수정"
            : "새 계획 등록";
  async function persist(d: Data) {
    if (await save(d)) close();
    else E("저장에 실패했습니다. 입력 내용을 확인한 뒤 다시 시도하세요.");
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const str = (k: string) => String(f.get(k) ?? "").trim(),
      num = (k: string) => (str(k) === "" ? null : Number(str(k)));
    if (!str("title")) {
      E("제목을 입력하세요.");
      return;
    }
    if (view.kind === "task") {
      const next: Task = {
        id: t?.id ?? crypto.randomUUID(),
        plan: str("plan"),
        title: str("title"),
        day: str("day"),
        status: str("status") as Status,
        estimate: num("estimate"),
        due: str("due") || null,
        logs: [
          ...(t?.logs.slice(0, -1) ?? []),
          { actual: num("actual"), note: str("note"), cause: str("cause") },
        ],
      };
      void persist({
        ...data,
        tasks: t
          ? data.tasks.map((x) => (x.id === t.id ? next : x))
          : [...data.tasks, next],
      });
    } else {
      const next: Plan = {
        id: p?.id ?? crypto.randomUUID(),
        title: str("title"),
        goal: str("goal"),
        improvement: str("improvement"),
        history: [
          ...(p?.history ?? []),
          new Date().toLocaleString("ko-KR") +
            " · " +
            (p ? "계획 수정" : "계획 등록") +
            " · " +
            str("title"),
        ],
      };
      void persist({
        ...data,
        plans: p
          ? data.plans.map((x) => (x.id === p.id ? next : x))
          : [...data.plans, next],
      });
    }
  }
  return (
    <dialog
      ref={ref}
      aria-labelledby="dialogtitle"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="cardhead">
        <small>PREVIEW WORKSPACE</small>
        <button className="iconbtn" aria-label="닫기" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <h2 id="dialogtitle">{title}</h2>
      {error && <p role="alert">{error}</p>}
      {view.kind === "detail" && p ? (
        <>
          <h4>계획 목표</h4>
          <p>{p.goal || "미입력"}</p>
          <h4>다음 계획 개선점</h4>
          <p>{p.improvement || "미입력"}</p>
          <h4>계획 수정 이력</h4>
          {p.history.map((v, i) => (
            <p key={i}>{v}</p>
          ))}
          <div className="actions">
            <button
              className="secondary danger"
              onClick={() => change({ kind: "remove", plan: p })}
            >
              삭제
            </button>
            <button
              className="primary"
              onClick={() => change({ kind: "plan", plan: p })}
            >
              계획 수정
            </button>
          </div>
        </>
      ) : view.kind === "remove" && p ? (
        <>
          <p>
            ‘{p.title}’ 계획과 연결된 할 일{" "}
            {data.tasks.filter((t) => t.plan === p.id).length}개가 미리보기에서
            삭제됩니다.
          </p>
          <div className="actions">
            <button
              className="secondary"
              onClick={() => change({ kind: "detail", plan: p })}
            >
              취소
            </button>
            <button
              className="primary danger"
              onClick={() =>
                void persist({
                  plans: data.plans.filter((x) => x.id !== p.id),
                  tasks: data.tasks.filter((x) => x.plan !== p.id),
                })
              }
            >
              삭제 확인
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <label>
            제목
            <input
              name="title"
              required
              maxLength={120}
              defaultValue={p?.title ?? t?.title}
            />
          </label>
          {view.kind === "task" ? (
            <>
              <label>
                계획
                <select name="plan" defaultValue={t?.plan}>
                  {data.plans.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                마감일
                <input type="date" name="due" defaultValue={t?.due ?? ""} />
              </label>
              <div className="formpair">
                <label>
                  날짜
                  <input
                    type="date"
                    name="day"
                    required
                    defaultValue={t?.day ?? day()}
                  />
                </label>
                <label>
                  진행 상태
                  <select name="status" defaultValue={t?.status}>
                    {states.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="formpair">
                {[
                  ["estimate", "예상 시간 (분)", t?.estimate],
                  ["actual", "실제 시간 (분)", t?.logs.at(-1)?.actual],
                ].map(([k, l, v]) => (
                  <label key={String(k)}>
                    {l}
                    <input
                      type="number"
                      min={0}
                      max={10080}
                      name={String(k)}
                      defaultValue={v ?? ""}
                      placeholder="미입력"
                    />
                  </label>
                ))}
              </div>
              <label>
                실행 기록
                <textarea name="note" defaultValue={t?.logs.at(-1)?.note} />
              </label>
              <label>
                막힘 원인
                <input name="cause" defaultValue={t?.logs.at(-1)?.cause} />
              </label>
            </>
          ) : (
            <>
              <label>
                계획 목표
                <textarea name="goal" defaultValue={p?.goal} />
              </label>
              <label>
                다음 계획 개선점
                <textarea name="improvement" defaultValue={p?.improvement} />
              </label>
            </>
          )}
          <p>이 화면에서만 유지되는 미리보기입니다.</p>
          <button className="primary" type="submit">
            미리보기 저장
          </button>
        </form>
      )}
    </dialog>
  );
}
