// 회고 분석: 회고 집계는 서버(GET /api/plans/:id/review-summary) 값만 표시한다. 회고 작성·수정.
import { useState, type FormEvent } from "react";
import { CheckCheck, CircleAlert, Clock3, Layers3, Plus, Timer } from "lucide-react";
import { api, errorMessage, type Review, type ReviewSummary } from "./api";
import type { Shared } from "./main";
import { PlanPicker } from "./Plans";
import { formatSeoul } from "./time";
import { Loaded, Modal, SaveError, formReader, useLoad } from "./ui";

/** 서버 집계 값 표시. 화면에서 다시 계산하지 않는다. */
export function SummaryView({ summary }: { summary: ReviewSummary }) {
  const signed = (n: number) => (n > 0 ? "+" + n : String(n));
  const tiles = [
    { name: "계획 수", value: summary.taskCount, unit: "개", Icon: Layers3, color: "blue" },
    { name: "완료", value: summary.completedCount, unit: "개", Icon: CheckCheck, color: "green" },
    { name: "지연", value: summary.lateCount, unit: "개", Icon: Clock3, color: "amber" },
    { name: "막힘", value: summary.blockedCount, unit: "개", Icon: CircleAlert, color: "red" },
  ];
  return (
    <>
      <div className="metrics" data-testid="summary">
        {tiles.map(({ name, value, unit, Icon, color }) => (
          <div className="metric" key={name} data-metric={name}>
            <span className={"tile " + color}>
              <Icon size={17} />
            </span>
            <span>{name}</span>
            <strong>
              {value}
              <em>{unit}</em>
            </strong>
          </div>
        ))}
      </div>
      <section className="card" data-testid="time-summary">
        <small>TIME REVIEW</small>
        <h3>예상 시간과 실제 시간</h3>
        <p className="row">
          <span>예상 시간</span>
          <b data-metric="예상 시간">{summary.expectedMinutes}분</b>
        </p>
        <p className="row">
          <span>실제 시간</span>
          <b data-metric="실제 시간">{summary.actualMinutes}분</b>
        </p>
        <p className="row">
          <span>차이 (실제 − 예상)</span>
          <b data-metric="차이">{signed(summary.differenceMinutes)}분</b>
        </p>
        <p className="hint">
          <Timer size={13} /> 지연 기준일(서울): {summary.today} · 대상: 이 계획의 삭제되지 않은 할 일 전체
        </p>
      </section>
    </>
  );
}

export function See({ plans, plan, selectPlan, notify }: Shared) {
  const summary = useLoad(() => (plan ? api.reviewSummary(plan.id) : Promise.resolve(null)), [plan?.id]);
  const reviews = useLoad(() => (plan ? api.listReviews(plan.id) : Promise.resolve([])), [plan?.id]);
  const [editing, setEditing] = useState<Review | "new" | null>(null);
  if (!plan) return <p className="card empty">등록된 계획이 없습니다. 계획 관리에서 계획을 먼저 등록하세요.</p>;
  return (
    <>
      <div className="sectionhead">
        <h2>회고 집계</h2>
        <div className="filters">
          <PlanPicker plans={plans} plan={plan} selectPlan={selectPlan} />
        </div>
      </div>
      <Loaded load={summary}>{(s) => s && <SummaryView summary={s} />}</Loaded>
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
                {items.map((r) => (
                  <li key={r.id} className="reviewitem">
                    <b>
                      {r.periodStart} ~ {r.periodEnd}
                    </b>
                    {(
                      [
                        ["잘된 점", r.wentWell],
                        ["개선할 점", r.toImprove],
                        ["계획과 실제의 차이", r.gapNote],
                        ["막힘", r.blockerNote],
                        ["다음 계획 개선점", r.improvement],
                      ] as const
                    ).map(([label, value]) =>
                      value ? (
                        <p key={label}>
                          {label}: {value}
                        </p>
                      ) : null,
                    )}
                    <small>수정 {formatSeoul(r.updatedAt)}</small>
                    <button className="linkbtn" onClick={() => setEditing(r)}>
                      수정
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">작성한 회고가 없습니다.</p>
            )
          }
        </Loaded>
      </section>
      {editing && (
        <ReviewForm
          planId={plan.id}
          review={editing === "new" ? undefined : editing}
          defaults={{ start: plan.startDate, end: plan.endDate }}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null);
            reviews.reload();
            notify("회고를 저장했습니다.");
          }}
        />
      )}
    </>
  );
}

function ReviewForm({
  planId,
  review,
  defaults,
  close,
  saved,
}: {
  planId: string;
  review?: Review;
  defaults: { start: string; end: string };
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
  const text = (name: keyof Review, label: string) => (
    <label>
      {label}
      <textarea name={name} maxLength={4000} defaultValue={(review?.[name] as string | null) ?? ""} />
    </label>
  );
  return (
    <Modal title={review ? "회고 수정" : "회고 작성"} label="SEE" onClose={close}>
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
        {text("wentWell", "잘된 점")}
        {text("toImprove", "개선할 점")}
        {text("gapNote", "계획과 실제의 차이")}
        {text("blockerNote", "막힘")}
        {text("improvement", "다음 계획 개선점")}
        <SaveError message={error} />
        <button className="primary" type="submit" disabled={busy}>
          회고 저장
        </button>
      </form>
    </Modal>
  );
}
