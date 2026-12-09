// 회고 분석(카드 4): 계획별·기간별 회고 집계, 지표 정의, 완료율, 편차, 차트, 지표별 근거(C83),
// 회고 작성과 다음 계획 반영(C33). 모든 숫자는 서버 응답 값이다(화면에서 집계하지 않는다).
// 범위·지표·강조할 회고는 URL 쿼리(scope, from, to, metric, review)에 두어 새로고침해도 유지한다.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  CalendarRange,
  CheckCheck,
  CircleAlert,
  Clock3,
  Gauge,
  Hourglass,
  Layers3,
  ListTree,
  Plus,
  Scale,
  Send,
  Timer,
  X,
} from "lucide-react";
import {
  api,
  errorMessage,
  statusLabel,
  type Evidence,
  type MetricKey,
  type Plan,
  type Review,
  type ReviewCharts,
  type ReviewScope,
  type ReviewSummary,
} from "./api";
import type { Shared } from "./main";
import { PlanFields, PlanPicker, readPlan } from "./Plans";
import { formatSeoul } from "./time";
import { Loaded, Modal, SaveError, formReader, useLoad } from "./ui";
import { IMPROVEMENT_MAX, toOneLine } from "./oneLine";
import { readParam, writeParams } from "./urlState";

const signed = (n: number) => (n > 0 ? "+" + n : String(n));

type MetricDef = {
  key: MetricKey;
  name: string;
  unit: "개" | "분";
  Icon: typeof Layers3;
  color: string;
  value: (s: ReviewSummary) => number;
  /** 지표 정의. target은 "이 계획" 또는 "선택한 기간과 겹치는 계획들". */
  def: (target: string, s: ReviewSummary) => string;
};

export const METRIC_DEFS: MetricDef[] = [
  { key: "planned", name: "계획 수", unit: "개", Icon: Layers3, color: "blue", value: (s) => s.taskCount, def: (t) => `${t}에 속한 삭제되지 않은 할 일 수` },
  { key: "completed", name: "완료", unit: "개", Icon: CheckCheck, color: "green", value: (s) => s.completedCount, def: () => "그중 지금 완료 상태인 할 일 수(완료 취소하면 바로 빠짐)" },
  { key: "late", name: "지연", unit: "개", Icon: Clock3, color: "amber", value: (s) => s.lateCount, def: (_t, s) => `완료하지 않았고 마감일이 서울 기준 오늘(${s.today})보다 앞선 할 일 수` },
  { key: "blocked", name: "막힘", unit: "개", Icon: CircleAlert, color: "red", value: (s) => s.blockedCount, def: () => "막힘 사유가 한 건 이상 기록된 할 일 수(사유가 여러 건이어도 1)" },
  { key: "expected", name: "예상 시간", unit: "분", Icon: Hourglass, color: "blue", value: (s) => s.expectedMinutes, def: () => "대상 할 일의 예상 시간 합계(미입력은 0분)" },
  { key: "actual", name: "실제 시간", unit: "분", Icon: Timer, color: "green", value: (s) => s.actualMinutes, def: () => "대상 할 일의 실행 기록 실제 시간 합계(기록이 없으면 0분)" },
  { key: "difference", name: "차이", unit: "분", Icon: Scale, color: "purple", value: (s) => s.differenceMinutes, def: () => "실제 시간 − 예상 시간(대상이 없으면 0)" },
];
const isMetric = (v: string | null): v is MetricKey => !!v && METRIC_DEFS.some((m) => m.key === v);

/** 편차 문장: 예상 대비 실제(분, 부호 포함). 값은 서버의 differenceMinutes 그대로. */
function deviationText(d: number) {
  if (d > 0) return `예상보다 ${d}분 더 걸렸습니다`;
  if (d < 0) return `예상보다 ${-d}분 덜 걸렸습니다`;
  return "예상과 실제가 같습니다";
}

/** 서버 집계 표시. 지표를 누르면 근거로 이동한다(onSelect). 화면에서 다시 계산하지 않는다. */
export function SummaryView({
  summary,
  target = "이 계획",
  selected,
  onSelect,
}: {
  summary: ReviewSummary;
  target?: string;
  selected?: MetricKey | null;
  onSelect?: (m: MetricKey) => void;
}) {
  const d = summary.differenceMinutes;
  return (
    <>
      <div className="deviation" data-testid="deviation" data-sign={d > 0 ? "over" : d < 0 ? "under" : "even"}>
        <span className="tile purple">
          <Scale size={17} />
        </span>
        <div>
          <small>예상 대비 실제 편차</small>
          <strong>{signed(d)}분</strong>
          <p>
            {deviationText(d)} (예상 {summary.expectedMinutes}분 · 실제 {summary.actualMinutes}분)
          </p>
        </div>
        <div className="rate" data-testid="completion-rate">
          <small>
            <Gauge size={13} /> 완료율
          </small>
          <strong>{summary.completionRate}%</strong>
          <p>완료 ÷ 계획 수 × 100 (서버 계산)</p>
        </div>
      </div>
      <div className="metrics seven" data-testid="summary">
        {METRIC_DEFS.map((m) => {
          const value = m.value(summary);
          const body = (
            <>
              <span className={"tile " + m.color}>
                <m.Icon size={17} />
              </span>
              <span>{m.name}</span>
              <strong>
                {m.key === "difference" ? signed(value) : value}
                <em>{m.unit}</em>
              </strong>
              <small className="def">
                {m.name} = {m.def(target, summary)}
              </small>
            </>
          );
          return onSelect ? (
            <button
              type="button"
              className={"metric" + (selected === m.key ? " selected" : "")}
              key={m.key}
              data-metric={m.name}
              aria-pressed={selected === m.key}
              aria-label={`${m.name} ${m.key === "difference" ? signed(value) : value}${m.unit} 근거 보기`}
              onClick={() => onSelect(m.key)}
            >
              {body}
            </button>
          ) : (
            <div className="metric" key={m.key} data-metric={m.name}>
              {body}
            </div>
          );
        })}
      </div>
      <p className="hint">
        <Timer size={13} /> 지연 기준일(서울): {summary.today} · 대상: {target}의 삭제되지 않은 할 일 전체(할 일을 날짜로 자르지 않음)
        {onSelect ? " · 지표를 누르면 그 값을 만든 목록으로 이동합니다." : ""}
      </p>
    </>
  );
}

/** 차트(서버 집계): 예상 대 실제 시간, 상태별 분포, 막힘 사유 목록. 막대 길이만 화면에서 비율로 그린다. */
function Charts({ charts }: { charts: ReviewCharts }) {
  const max = Math.max(1, ...charts.byTask.flatMap((t) => [t.expectedMinutes, t.actualMinutes]));
  const { done, late, inProgress } = charts.status;
  const total = done + late + inProgress;
  const segments = [
    { key: "done", label: "완료", n: done, cls: "green" },
    { key: "late", label: "지연", n: late, cls: "amber" },
    { key: "inProgress", label: "진행 중", n: inProgress, cls: "blue" },
  ];
  return (
    <div className="charts review" data-testid="charts">
      <section className="card" aria-labelledby="chart-time">
        <small>EXPECTED vs ACTUAL</small>
        <h3 id="chart-time">예상 대 실제 시간 (할 일별)</h3>
        {charts.byTask.length ? (
          <ul className="timebars">
            {charts.byTask.map((t) => (
              <li key={t.taskId} data-task-id={t.taskId}>
                <span className="bartitle">{t.title}</span>
                <span className="bar" role="img" aria-label={`${t.title}: 예상 ${t.expectedMinutes}분, 실제 ${t.actualMinutes}분, 차이 ${signed(t.differenceMinutes)}분`}>
                  <i className="expected" style={{ width: (t.expectedMinutes / max) * 100 + "%" }} />
                  <i className="actual" style={{ width: (t.actualMinutes / max) * 100 + "%" }} />
                </span>
                <span className="barvalue">
                  {t.expectedMinutes} → {t.actualMinutes}분 <b data-sign={t.differenceMinutes > 0 ? "over" : t.differenceMinutes < 0 ? "under" : "even"}>({signed(t.differenceMinutes)})</b>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">할 일이 없습니다.</p>
        )}
        <p className="timelegend">
          <i className="expected" /> 예상 <i className="actual" /> 실제
        </p>
      </section>
      <section className="card" aria-labelledby="chart-status">
        <small>STATUS</small>
        <h3 id="chart-status">상태별 분포</h3>
        {total ? (
          <div className="stack" role="img" aria-label={segments.map((s) => `${s.label} ${s.n}개`).join(", ")}>
            {segments.map((s) => (s.n ? <i key={s.key} className={s.cls} style={{ flexGrow: s.n }} /> : null))}
          </div>
        ) : (
          <p className="empty">할 일이 없습니다.</p>
        )}
        <ul className="statuslegend" data-testid="status-breakdown">
          {segments.map((s) => (
            <li key={s.key} data-status={s.key}>
              <i className={s.cls} /> {s.label} <b>{s.n}개</b>
            </li>
          ))}
        </ul>
        <p className="hint">완료 + 지연(미완료·마감 지남) + 진행 중(그 밖의 미완료) = 계획 수</p>
        <h3>막힘 사유 목록</h3>
        {charts.blockers.length ? (
          <ul className="blockerlist" data-testid="blockers">
            {charts.blockers.map((b) => (
              <li key={b.id}>
                <b>{b.blockerReason}</b>
                <small>
                  {b.taskTitle} · {formatSeoul(b.startedAt)}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">기록된 막힘 사유가 없습니다.</p>
        )}
      </section>
    </div>
  );
}

const taskLink = (planId: string, taskId: string) => `?plan=${planId}&task=${taskId}#do`;

/** 지표별 근거(C83). 위에 "목록 개수(또는 합계) = 회고 값"을 표시한다. 두 값 모두 서버가 준 값이다. */
function EvidencePanel({ evidence, close }: { evidence: Evidence; close: () => void }) {
  const def = METRIC_DEFS.find((m) => m.key === evidence.metric)!;
  const ok = evidence.listTotal === evidence.value;
  const unit = evidence.unit === "count" ? "개" : "분";
  const fmt = (n: number) => (evidence.metric === "difference" ? signed(n) : String(n));
  return (
    <section className="card evidence" id="evidence" data-testid="evidence" aria-labelledby="evidence-title" tabIndex={-1}>
      <div className="cardhead">
        <h3 id="evidence-title">
          <ListTree size={16} /> 근거: {def.name}
        </h3>
        <button className="iconbtn" aria-label="근거 닫기" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <p className={"evidencecheck " + (ok ? "ok" : "bad")} data-testid="evidence-check" role={ok ? undefined : "alert"}>
        {evidence.unit === "count" ? "목록 개수" : evidence.metric === "actual" ? "실행 기록 실제 시간 합계" : evidence.metric === "expected" ? "예상 시간 합계" : "할 일별 차이 합계"}{" "}
        <b data-testid="evidence-total">
          {fmt(evidence.listTotal)}
          {unit}
        </b>{" "}
        = 회고 값{" "}
        <b data-testid="evidence-value">
          {fmt(evidence.value)}
          {unit}
        </b>{" "}
        · {ok ? "일치" : "불일치"}
      </p>
      <p className="hint">{def.name} = {def.def("대상 계획", { today: evidence.today } as ReviewSummary)}</p>
      {evidence.items.length === 0 ? (
        <p className="empty">해당하는 기록이 없습니다.</p>
      ) : (
        <div className="tablewrap">
          <table className="evidencetable">
            <thead>
              {evidence.items[0].kind === "task" ? (
                <tr>
                  <th scope="col">할 일</th>
                  <th scope="col">상태</th>
                  <th scope="col">마감일</th>
                  <th scope="col">예상</th>
                  <th scope="col">실제</th>
                  <th scope="col">차이</th>
                </tr>
              ) : (
                <tr>
                  <th scope="col">실행 시각(서울)</th>
                  <th scope="col">실제</th>
                  <th scope="col">입력</th>
                  <th scope="col">막힘 사유</th>
                  <th scope="col">할 일</th>
                </tr>
              )}
            </thead>
            <tbody>
              {evidence.items.map((i) =>
                i.kind === "task" ? (
                  <tr key={i.id} data-evidence-id={i.id}>
                    <td>
                      <a href={taskLink(i.planId, i.id)}>{i.title}</a>
                    </td>
                    <td>{statusLabel[i.status]}</td>
                    <td>{i.dueDate ?? "미지정"}</td>
                    <td>{i.estimatedMinutes === null ? "미입력(0)" : i.estimatedMinutes + "분"}</td>
                    <td>{i.actualMinutes}분</td>
                    <td>{signed(i.differenceMinutes)}분</td>
                  </tr>
                ) : (
                  <tr key={i.id} data-evidence-id={i.id}>
                    <td>
                      {formatSeoul(i.startedAt)} ~ {formatSeoul(i.endedAt)}
                    </td>
                    <td>{i.actualMinutes}분</td>
                    <td>{i.actualMinutesManual ? "직접 입력" : "자동 계산"}</td>
                    <td>{i.blockerReason ?? ""}</td>
                    <td>
                      <a href={taskLink(i.planId, i.taskId)}>{i.taskTitle}</a>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function readScope(plan: Plan): ReviewScope {
  const from = readParam("from");
  const to = readParam("to");
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if (readParam("scope") === "period") {
    return { from: from && date.test(from) ? from : plan.startDate, to: to && date.test(to) ? to : plan.endDate };
  }
  return { planId: plan.id };
}

export function See({ plans, plan, selectPlan, reloadPlans, notify }: Shared) {
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(() => {
    const s = plan ? readScope(plan) : null;
    return s && "from" in s ? s : null;
  });
  const [metric, setMetric] = useState<MetricKey | null>(() => {
    const m = readParam("metric");
    return isMetric(m) ? m : null;
  });
  const scope: ReviewScope | null = plan ? (period ?? { planId: plan.id }) : null;
  const key = JSON.stringify(scope);
  const summary = useLoad(() => (scope ? api.scopeSummary(scope) : Promise.resolve(null)), [key]);
  const charts = useLoad(() => (scope ? api.charts(scope) : Promise.resolve(null)), [key]);
  const evidence = useLoad(() => (scope && metric ? api.evidence(scope, metric) : Promise.resolve(null)), [key, metric]);
  const reviews = useLoad(() => (plan ? api.listReviews(plan.id) : Promise.resolve([])), [plan?.id]);
  const [editing, setEditing] = useState<Review | "new" | null>(null);
  const [applying, setApplying] = useState<Review | null>(null);
  const focusReview = readParam("review");

  useEffect(() => {
    writeParams({ scope: period ? "period" : null, from: period?.from, to: period?.to, metric });
  }, [period, metric]);
  useEffect(() => {
    if (metric && evidence.state === "ready") document.getElementById("evidence")?.focus();
  }, [metric, evidence.state]);
  useEffect(() => {
    if (focusReview && reviews.state === "ready") document.getElementById("review-" + focusReview)?.scrollIntoView({ block: "center" });
  }, [focusReview, reviews.state]);

  if (!plan) return <p className="card empty">등록된 계획이 없습니다. 계획 관리에서 계획을 먼저 등록하세요.</p>;
  const target = period ? "선택한 기간과 겹치는 계획들" : "이 계획";
  const reload = () => {
    summary.reload();
    charts.reload();
    evidence.reload();
  };
  return (
    <>
      <div className="sectionhead">
        <h2>회고 집계</h2>
        <div className="filters">
          <div className="segmented" role="group" aria-label="회고 범위">
            <button type="button" aria-pressed={!period} onClick={() => setPeriod(null)}>
              계획별
            </button>
            <button type="button" aria-pressed={!!period} onClick={() => setPeriod({ from: plan.startDate, to: plan.endDate })}>
              <CalendarRange size={14} /> 기간별
            </button>
          </div>
          {period ? (
            <>
              <label className="inline">
                기간 시작
                <input type="date" aria-label="기간 시작" value={period.from} onChange={(e) => e.target.value && setPeriod({ ...period, from: e.target.value })} />
              </label>
              <label className="inline">
                기간 끝
                <input type="date" aria-label="기간 끝" value={period.to} onChange={(e) => e.target.value && setPeriod({ ...period, to: e.target.value })} />
              </label>
            </>
          ) : (
            <PlanPicker plans={plans} plan={plan} selectPlan={selectPlan} />
          )}
        </div>
      </div>
      <Loaded load={summary}>
        {(s) =>
          s && (
            <>
              {period && (
                <p className="hint" data-testid="period-plans">
                  대상 계획 {s.plans?.length ?? 0}개(기간 {period.from} ~ {period.to}과 하루라도 겹치는 계획):{" "}
                  {s.plans?.length ? s.plans.map((p) => `${p.title}(${p.startDate}~${p.endDate})`).join(", ") : "없음"}
                </p>
              )}
              <SummaryView
                summary={s}
                target={target}
                selected={metric}
                onSelect={(m) => setMetric((cur) => (cur === m ? null : m))}
              />
            </>
          )
        }
      </Loaded>
      {metric && <Loaded load={evidence}>{(e) => e && <EvidencePanel evidence={e} close={() => setMetric(null)} />}</Loaded>}
      <Loaded load={charts}>{(c) => c && <Charts charts={c} />}</Loaded>
      {!period && (
        <section className="card">
          <div className="cardhead">
            <h3>회고 기록</h3>
            <button className="secondary" onClick={() => setEditing("new")}>
              <Plus size={14} /> 회고 작성
            </button>
          </div>
          <Loaded load={reviews}>
            {(items) =>
              items.length ? (
                <ul className="reviewlist">
                  {items.map((r) => {
                    const applied = r.appliedPlanId ? plans.find((p) => p.id === r.appliedPlanId) : null;
                    return (
                      <li key={r.id} id={"review-" + r.id} className={"reviewitem" + (focusReview === r.id ? " highlight" : "")} data-review-id={r.id}>
                        <b>
                          {r.periodStart} ~ {r.periodEnd}
                        </b>
                        {REVIEW_FIELDS.map(([name, label]) =>
                          r[name] ? (
                            <p key={name}>
                              {label}: {r[name]}
                            </p>
                          ) : null,
                        )}
                        <small>수정 {formatSeoul(r.updatedAt)}</small>
                        <div className="actions">
                          <button className="linkbtn" onClick={() => setEditing(r)}>
                            수정
                          </button>
                          {r.appliedPlanId ? (
                            <a className="linkbtn" href={`?plan=${r.appliedPlanId}&open=${r.appliedPlanId}#plan`} data-testid="applied-plan-link">
                              반영된 계획: {applied?.title ?? "새 계획"} 열기
                            </a>
                          ) : (
                            <button className="linkbtn" disabled={!r.improvement} onClick={() => setApplying(r)}>
                              <Send size={13} /> 다음 계획에 반영
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="empty">작성한 회고가 없습니다.</p>
              )
            }
          </Loaded>
        </section>
      )}
      {editing && (
        <ReviewForm
          planId={plan.id}
          review={editing === "new" ? undefined : editing}
          defaults={{ start: plan.startDate, end: plan.endDate }}
          summary={summary.state === "ready" && !period ? summary.data : null}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null);
            reviews.reload();
            reload();
            notify("회고를 저장했습니다.");
          }}
        />
      )}
      {applying && (
        <ApplyForm
          review={applying}
          plan={plan}
          close={() => setApplying(null)}
          applied={(created) => {
            setApplying(null);
            reviews.reload();
            reloadPlans();
            selectPlan(created.id);
            writeParams({ open: created.id, scope: null, from: null, to: null, metric: null, review: null });
            notify("개선점을 반영한 다음 계획을 만들었습니다.");
            location.hash = "plan";
          }}
        />
      )}
    </>
  );
}

const REVIEW_FIELDS = [
  ["wentWell", "잘한 점"],
  ["toImprove", "아쉬운 점"],
  ["gapNote", "계획과 실제의 차이"],
  ["blockerNote", "막힘 원인"],
  ["improvement", "다음 계획에 반영할 개선점"],
] as const;

/** 작성 화면에 함께 보여 주는 현재 집계값(서버 값). */
function SummaryLine({ summary }: { summary: ReviewSummary }) {
  return (
    <p className="summaryline" data-testid="review-form-summary">
      현재 집계 · 계획 수 {summary.taskCount}개 · 완료 {summary.completedCount}개 · 지연 {summary.lateCount}개 · 막힘{" "}
      {summary.blockedCount}개 · 예상 {summary.expectedMinutes}분 · 실제 {summary.actualMinutes}분 · 차이 {signed(summary.differenceMinutes)}분 · 완료율{" "}
      {summary.completionRate}%
    </p>
  );
}

function ReviewForm({
  planId,
  review,
  defaults,
  summary,
  close,
  saved,
}: {
  planId: string;
  review?: Review;
  defaults: { start: string; end: string };
  summary: ReviewSummary | null;
  close: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const r = formReader(e.currentTarget);
    const input = {
      periodStart: r.str("periodStart"),
      periodEnd: r.str("periodEnd"),
      wentWell: r.opt("wentWell"),
      toImprove: r.opt("toImprove"),
      gapNote: r.opt("gapNote"),
      blockerNote: r.opt("blockerNote"),
      improvement: r.opt("improvement"),
    };
    setBusy(true);
    setError("");
    try {
      if (review) await api.updateReview(review.id, input);
      else await api.createReview(planId, input);
      saved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const text = (name: (typeof REVIEW_FIELDS)[number][0], label: string, extra?: ReactNode) => (
    <label>
      {label}
      {extra}
      <textarea
        name={name}
        maxLength={4000}
        required={name === "improvement"}
        defaultValue={(review?.[name] as string | null) ?? ""}
      />
    </label>
  );
  return (
    <Modal title={review ? "회고 수정" : "회고 작성"} label="SEE" onClose={close}>
      {summary && <SummaryLine summary={summary} />}
      <form onSubmit={submit}>
        <div className="formpair">
          <label>
            회고 기간 시작
            <input type="date" name="periodStart" required defaultValue={review?.periodStart ?? defaults.start} />
          </label>
          <label>
            회고 기간 종료
            <input type="date" name="periodEnd" required defaultValue={review?.periodEnd ?? defaults.end} />
          </label>
        </div>
        {text("wentWell", "잘한 점")}
        {text("toImprove", "아쉬운 점")}
        {text("gapNote", "계획과 실제의 차이")}
        {text("blockerNote", "막힘 원인")}
        <label>
          다음 계획에 반영할 개선점 (필수, 한 줄, {IMPROVEMENT_MAX}자 이내)
          <input
            type="text"
            name="improvement"
            required
            maxLength={IMPROVEMENT_MAX}
            defaultValue={review?.improvement ? toOneLine(review.improvement) : ""}
          />
        </label>
        <SaveError message={error} />
        <button className="primary" type="submit" disabled={busy}>
          회고 저장
        </button>
      </form>
    </Modal>
  );
}

function addDays(date: string, days: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * 다음 계획에 반영: 개선점이 채워진 새 계획 작성 화면. 사용자가 검토하고 저장해야 생성된다.
 * 기본값: 제목 = 원래 계획 제목 + " (다음)", 기간 = 원래 계획 바로 다음 같은 길이, 성공 기준 = 개선점.
 */
function ApplyForm({ review, plan, close, applied }: { review: Review; plan: Plan; close: () => void; applied: (p: Plan) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const length = Math.round((Date.parse(plan.endDate) - Date.parse(plan.startDate)) / 86_400_000);
  const start = addDays(plan.endDate, 1);
  // 규칙 이전에 여러 줄·긴 글로 저장된 개선점도 거부하지 않고, 줄바꿈을 공백으로 바꾸고 한도에 맞춰 잘라 넘긴다.
  const improvement = toOneLine(review.improvement ?? "", IMPROVEMENT_MAX);
  const adjusted = improvement !== (review.improvement ?? "");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { plan: created } = await api.applyReview(review.id, readPlan(e.currentTarget));
      applied(created);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="다음 계획에 반영" label="IMPROVE" onClose={close}>
      <p className="applynote" data-testid="apply-improvement">
        반영할 개선점: <b>{improvement}</b>
      </p>
      {adjusted && (
        <p className="hint" data-testid="apply-adjusted">
          이전 규칙으로 저장된 개선점이라 줄바꿈을 공백으로 바꾸고 {IMPROVEMENT_MAX}자에 맞춰 정리해 넣었습니다. 원래 글은 회고에 그대로 있습니다.
        </p>
      )}
      <p className="hint">아래 내용을 검토하고 저장해야 새 계획이 만들어집니다. 성공 기준에 개선점을 채워 두었습니다.</p>
      <form onSubmit={submit}>
        <PlanFields
          plan={{
            title: plan.title + " (다음)",
            startDate: start,
            endDate: addDays(start, Math.max(0, length)),
            priority: plan.priority,
            estimatedMinutes: plan.estimatedMinutes,
            successCriteria: improvement,
          }}
        />
        <SaveError message={error} />
        <button className="primary" type="submit" disabled={busy}>
          새 계획 저장
        </button>
      </form>
    </Modal>
  );
}
