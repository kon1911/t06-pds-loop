import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CheckCheck,
  CircleAlert,
  Clock3,
  Flag,
  Layers3,
  ListChecks,
  Timer,
  TrendingUp,
} from "lucide-react";
import { minutes, day, states, summarize, type Data, type Task } from "./model";
export const colors = ["#8796af", "#5077f4", "#239c83", "#d59237", "#d86776"];
export function TimeChart({
  tasks,
  days = 7,
}: {
  tasks: Task[];
  days?: number;
}) {
  const buckets = Array.from({ length: 7 }, (_, i) => {
    const start = -days + 1 + Math.floor((i * days) / 7),
      end = -days + Math.floor(((i + 1) * days) / 7);
    return {
      label: day(end).slice(5).replace("-", "/"),
      ...summarize(
        tasks.filter((t) => t.day >= day(start) && t.day <= day(end)),
      ),
    };
  });
  const max = Math.max(
    60,
    Math.ceil(
      Math.max(...buckets.flatMap((b) => [b.actual, b.estimate])) / 60,
    ) * 60,
  );
  return (
    <section className="card">
      <div className="cardhead">
        <div>
          <small>TIME ANALYSIS</small>
          <h3>예상 시간과 실제 시간</h3>
        </div>
        <span className="unit">최근 {days}일 · 분</span>
      </div>
      <div className="legend">
        <i />
        예상 시간
        <i />
        실제 시간
      </div>
      <div className="plot">
        <div className="axis">
          {[max, max / 2, 0].map((v) => (
            <span key={v}>{v}</span>
          ))}
        </div>
        <div className="bars">
          {buckets.map((b) => (
            <div
              className="pair"
              key={b.label}
              aria-label={
                b.label + " 예상 " + b.estimate + "분, 실제 " + b.actual + "분"
              }
              title={"예상 " + b.estimate + "분 / 실제 " + b.actual + "분"}
            >
              <b style={{ height: (b.estimate / max) * 100 + "%" }} />
              <b style={{ height: (b.actual / max) * 100 + "%" }} />
              <label>{b.label}</label>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
export function StatusChart({ tasks }: { tasks: Task[] }) {
  const s = summarize(tasks);
  let angle = 0;
  const gradient = states
    .map((v, i) => {
      const start = angle;
      angle +=
        (tasks.filter((t) => t.status === v).length / (s.total || 1)) * 360;
      return colors[i] + " " + start + "deg " + angle + "deg";
    })
    .join(",");
  return (
    <section className="card">
      <small>STATUS MIX</small>
      <h3>할 일 상태 분포</h3>
      <div className="mix">
        <div
          className="ring"
          style={{
            background: s.total
              ? "conic-gradient(" + gradient + ")"
              : "var(--line)",
          }}
        >
          <div>
            <strong>{s.rate}%</strong>
            <span>완료율</span>
          </div>
        </div>
        <div className="mixlist">
          {states.map((v, i) => (
            <div key={v}>
              <i style={{ background: colors[i] }} />
              {v}
              <b>{tasks.filter((t) => t.status === v).length}</b>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
export function Metrics({
  tasks,
  select,
}: {
  tasks: Task[];
  select?: (name: string) => void;
}) {
  const s = summarize(tasks);
  const Tile = select ? "button" : "div";
  return (
    <div className="metrics">
      {[
        { name: "전체 할 일", n: s.total, Icon: Layers3, color: "blue" },
        { name: "완료", n: s.done, Icon: CheckCheck, color: "green" },
        { name: "지연", n: s.late, Icon: Clock3, color: "amber" },
        { name: "막힘", n: s.blocked, Icon: CircleAlert, color: "red" },
        { name: "완료율", n: s.rate, Icon: TrendingUp, color: "purple" },
      ].map(({ name, n, Icon, color }) => (
        <Tile
          className="metric"
          key={name}
          onClick={select ? () => select(name) : undefined}
        >
          <span className={"tile " + color}>
            <Icon size={17} />
          </span>
          <span>{name}</span>
          <strong>
            {n}
            <em>{name === "완료율" ? "%" : "개"}</em>
          </strong>
        </Tile>
      ))}
    </div>
  );
}
export function Overview({
  data,
  openPlan,
  go,
}: {
  data: Data;
  openPlan: (id: string) => void;
  go: (p: string) => void;
}) {
  const p =
    data.plans.find((p) =>
      data.tasks.some((t) => t.plan === p.id && t.status !== "완료"),
    ) ?? data.plans[0];
  const s = summarize(data.tasks.filter((t) => t.plan === p?.id));
  return (
    <>
      <div className="hero">
        <div className="ribbon" aria-hidden="true">
          {Array.from({ length: 16 }, (_, i) => (
            <i
              key={i}
              style={{
                transform:
                  "translate(" +
                  i * 2.3 +
                  "px," +
                  i * 1.8 +
                  "px) rotate(-29deg)",
              }}
            />
          ))}
        </div>
        <div className="herocopy">
          <small>
            <span className="live" /> CURRENT PLAN
          </small>
          <h2>{p?.title ?? "진행 중인 계획이 없습니다"}</h2>
          <p>{p?.goal ?? "새 계획을 등록해 순환을 시작하세요."}</p>
          <button disabled={!p} onClick={() => p && openPlan(p.id)}>
            계획 상세 보기 <ArrowUpRight size={15} />
          </button>
        </div>
        <div className="heroprogress">
          <span>
            계획 진행률 <b>{s.rate}%</b>
          </span>
          <progress max={100} value={s.rate} />
        </div>
      </div>
      <div className="cycle">
        {[
          { n: "Plan", ko: "계획", I: Flag },
          { n: "Do", ko: "실행", I: ListChecks },
          { n: "See", ko: "회고", I: Activity },
          { n: "Improve", ko: "개선", I: TrendingUp },
        ].map(({ n, ko, I }, i) => (
          <div key={n}>
            <span className={"phase p" + i}>
              <I size={16} />
            </span>
            <b>{n}</b>
            <em>{ko}</em>
            {i < 3 && <ArrowRight size={15} className="cyclearrow" />}
          </div>
        ))}
      </div>
      <div className="sectionhead">
        <h2>실행 현황</h2>
        <span>
          <Timer size={14} /> 전체 기간
        </span>
      </div>
      <Metrics tasks={data.tasks} />
      <div className="charts">
        <TimeChart tasks={data.tasks.filter((t) => t.day >= day(-6))} />
        <StatusChart tasks={data.tasks} />
      </div>
      <div className="charts">
        <section className="card">
          <small>ACTIVITY LOG</small>
          <h3>최근 실행 기록</h3>
          {data.tasks
            .filter((t) => minutes(t) !== null)
            .sort((a, b) => b.day.localeCompare(a.day))
            .slice(0, 3)
            .map((t) => (
              <p className="row" key={t.id}>
                <span>{t.title}</span>
                <b>{minutes(t)}분</b>
              </p>
            ))}
          {!data.tasks.some((t) => minutes(t) !== null) && (
            <p>실행 기록이 없습니다.</p>
          )}
        </section>
        <section className="card">
          <small>NEXT LOOP</small>
          <h3>다음 계획 개선점</h3>
          <p>{p?.improvement || "등록된 개선점이 없습니다."}</p>
          <button className="linkbtn" onClick={() => go("see")}>
            회고 분석 열기 <ArrowRight size={14} />
          </button>
        </section>
      </div>
    </>
  );
}
