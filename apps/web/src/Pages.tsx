import { useRef, useState } from "react";
import { ArrowUpRight, Download, FolderOpen, Plus, Search } from "lucide-react";
import {
  day,
  minutes,
  isLate,
  isBlocked,
  states,
  summarize,
  type Data,
  type Plan,
  type Task,
} from "./model";
import { Metrics, StatusChart, TimeChart } from "./Overview";
export function Plans({
  data,
  open,
  add,
}: {
  data: Data;
  open: (p: Plan) => void;
  add: () => void;
}) {
  return (
    <>
      <div className="sectionhead">
        <h2>계획 목록</h2>
        <span>{data.plans.length}개 계획</span>
      </div>
      <div className="planlist">
        {data.plans.map((p) => {
          const s = summarize(data.tasks.filter((t) => t.plan === p.id));
          return (
            <button className="card plan" key={p.id} onClick={() => open(p)}>
              <span className="tile blue">
                <FolderOpen size={19} />
              </span>
              <h3>{p.title}</h3>
              <p>{p.goal}</p>
              <progress max={100} value={s.rate} />
              <div className="row">
                <span>
                  완료 {s.done} / {s.total}
                </span>
                <b>
                  {s.rate}% <ArrowUpRight size={14} />
                </b>
              </div>
            </button>
          );
        })}
      </div>
      {!data.plans.length && <p className="empty">등록된 계획이 없습니다.</p>}
      <button className="secondary" onClick={add}>
        <Plus size={16} /> 새 계획 등록
      </button>
    </>
  );
}
export function Tasks({
  data,
  edit,
  add,
}: {
  data: Data;
  edit: (t: Task) => void;
  add: () => void;
}) {
  const [q, Q] = useState(""),
    [state, S] = useState("전체 상태"),
    [sort, T] = useState("최근 날짜순");
  const rows = data.tasks
    .filter(
      (t) =>
        t.title.includes(q) && (state === "전체 상태" || t.status === state),
    )
    .sort((a, b) =>
      sort === "이름순"
        ? a.title.localeCompare(b.title, "ko")
        : b.day.localeCompare(a.day),
    );
  return (
    <section className="card">
      <div className="cardhead">
        <h3>할 일 목록</h3>
        <button
          className="secondary"
          disabled={!data.plans.length}
          onClick={add}
        >
          <Plus size={14} /> 할 일 추가
        </button>
      </div>
      <div className="filters">
        <label className="search">
          <Search size={16} />
          <input
            aria-label="할 일 검색"
            placeholder="할 일 검색"
            value={q}
            onChange={(e) => Q(e.target.value)}
          />
        </label>
        <select
          aria-label="상태 필터"
          value={state}
          onChange={(e) => S(e.target.value)}
        >
          {["전체 상태", ...states].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select
          aria-label="정렬"
          value={sort}
          onChange={(e) => T(e.target.value)}
        >
          {["최근 날짜순", "이름순"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      {rows.map((t) => (
        <button className="taskrow" key={t.id} onClick={() => edit(t)}>
          <span>
            <b>{t.title}</b>
            <small>
              {t.day} · 실제{" "}
              {minutes(t) === null ? "미입력" : minutes(t) + "분"}
            </small>
          </span>
          <span className={"status s" + states.indexOf(t.status)}>
            {t.status}
          </span>
        </button>
      ))}
      {!rows.length && <p className="empty">표시할 할 일이 없습니다.</p>}
    </section>
  );
}
export function See({ data }: { data: Data }) {
  const [days, D] = useState(0),
    [plan, P] = useState("all"),
    [metric, K] = useState("전체 할 일");
  const evidence = useRef<HTMLDetailsElement>(null);
  function reveal(name: string) {
    K(name);
    if (evidence.current) {
      evidence.current.open = true;
      evidence.current.querySelector("summary")?.focus();
      evidence.current.scrollIntoView({ block: "center" });
    }
  }
  const tasks = data.tasks.filter(
      (t) =>
        !t.deleted &&
        (plan === "all" || t.plan === plan) &&
        (!days || (t.day >= day(1 - days) && t.day <= day())),
    ),
    s = summarize(tasks);
  const causes: Record<string, number> = {};
  for (const t of tasks) {
    for (const cause of new Set(
      t.logs.map((l) => l.cause.trim()).filter(Boolean),
    ))
      causes[cause] = (causes[cause] ?? 0) + 1;
  }
  const basis = tasks.filter((t) =>
    metric === "실제 시간"
      ? minutes(t) !== null
      : metric === "예상 시간"
        ? t.estimate !== null
        : metric === "완료"
          ? t.status === "완료"
          : metric === "지연"
            ? isLate(t)
            : metric === "막힘"
              ? isBlocked(t)
              : true,
  );
  return (
    <>
      <div className="sectionhead">
        <h2>기간별 집계</h2>
        <div className="filters">
          <select
            aria-label="대상 계획"
            value={plan}
            onChange={(e) => P(e.target.value)}
          >
            <option value="all">모든 계획</option>
            {data.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <select
            aria-label="집계 기간"
            value={days}
            onChange={(e) => D(Number(e.target.value))}
          >
            <option value={0}>전체 기간</option>
            <option value={7}>최근 7일</option>
            <option value={28}>최근 28일</option>
          </select>
        </div>
      </div>
      <Metrics tasks={tasks} select={reveal} />
      <div className="charts">
        <TimeChart tasks={tasks} days={days || 7} />
        <StatusChart tasks={tasks} />
      </div>
      <div className="charts">
        <section className="card">
          <small>TIME REVIEW</small>
          <h3>시간 차이</h3>
          <button
            className="number linkbtn"
            onClick={() => reveal("시간 차이")}
          >
            {s.diff > 0 ? "+" : ""}
            {s.diff}분
          </button>
          <p>
            <button className="inlineValue" onClick={() => reveal("실제 시간")}>
              실제 {s.actual}분
            </button>{" "}
            −{" "}
            <button className="inlineValue" onClick={() => reveal("예상 시간")}>
              예상 {s.estimate}분
            </button>
          </p>
        </section>
        <section className="card">
          <small>BLOCKERS</small>
          <h3>막힘 원인 분석</h3>
          {Object.entries(causes).map(([k, n]) => (
            <p className="row" key={k}>
              {k}
              <b>{n}건</b>
            </p>
          ))}
          {!s.blocked && <p>막힘 0건</p>}
        </section>
      </div>
      <section className="card">
        <h3>다음 계획 개선점</h3>
        {data.plans
          .filter((p) => tasks.some((t) => t.plan === p.id) && p.improvement)
          .map((p) => (
            <p key={p.id}>
              {p.title} · {p.improvement}
            </p>
          ))}
        {!data.plans.some(
          (p) => p.improvement && tasks.some((t) => t.plan === p.id),
        ) && <p>등록된 개선점이 없습니다.</p>}
      </section>
      <details className="card" ref={evidence}>
        <summary>
          집계 근거 확인 · {metric} · {basis.length}건
        </summary>
        <p>
          {days ? day(1 - days) + " ~ " + day() : "전체 기간"} · 할 일 날짜 기준
          · 완료율 = 완료 수 ÷ 전체 수 × 100 (정수 반올림)
        </p>
        {basis.map((t) => (
          <p className="row" key={t.id}>
            {t.title}
            <span>
              예상 {t.estimate ?? "미입력"} / 실제 {minutes(t) ?? "미입력"} (분)
              ·{" "}
              {t.logs
                .map(
                  (l, i) =>
                    "기록 " +
                    (i + 1) +
                    ": " +
                    (l.actual ?? "미입력") +
                    (l.actual === null ? "" : "분"),
                )
                .join(", ")}{" "}
              · {t.status} · 마감 {t.due ?? "미지정"}
              {t.logs
                .filter((l) => l.cause)
                .map((l) => " · " + l.cause)
                .join("")}
            </span>
          </p>
        ))}
      </details>
    </>
  );
}
export function ExportPage({ data }: { data: Data }) {
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify({ preview: true, ...data }, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "pds-loop-preview.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="card">
      <small>DATA EXPORT</small>
      <h3>미리보기 데이터 내보내기</h3>
      <p>
        현재 화면의 계획 {data.plans.length}개와 할 일 {data.tasks.length}개를
        JSON 파일로 내려받습니다.
      </p>
      <button className="primary" onClick={download}>
        <Download size={16} /> JSON 다운로드
      </button>
    </section>
  );
}
