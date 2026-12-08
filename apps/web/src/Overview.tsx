// 대시보드: 선택한 계획의 서버 집계와 마감이 가까운 할 일. 숫자는 모두 서버 응답 값이다.
import { ArrowRight, ArrowUpRight, Activity, Flag, ListChecks, TrendingUp } from "lucide-react";
import { api, priorityLabel } from "./api";
import type { Shared } from "./main";
import { PlanPicker } from "./Plans";
import { SummaryView } from "./See";
import { Loaded, useLoad } from "./ui";

export function Overview({ plans, plan, selectPlan, go }: Shared & { go: (page: string) => void }) {
  const summary = useLoad(() => (plan ? api.reviewSummary(plan.id) : Promise.resolve(null)), [plan?.id]);
  const upcoming = useLoad(
    () => (plan ? api.listTasks(plan.id, { status: "in_progress", sort: "due_date", dir: "asc" }) : Promise.resolve([])),
    [plan?.id],
  );
  return (
    <>
      <div className="hero">
        <div className="ribbon" aria-hidden="true">
          {Array.from({ length: 16 }, (_, i) => (
            <i key={i} style={{ transform: "translate(" + i * 2.3 + "px," + i * 1.8 + "px) rotate(-29deg)" }} />
          ))}
        </div>
        <div className="herocopy">
          <small>
            <span className="live" /> CURRENT PLAN
          </small>
          <h2>{plan?.title ?? "진행 중인 계획이 없습니다"}</h2>
          <p>
            {plan
              ? `${plan.startDate} ~ ${plan.endDate} · 성공 기준: ${plan.successCriteria ?? "미입력"}`
              : "계획 관리에서 새 계획을 등록해 순환을 시작하세요."}
          </p>
          <button onClick={() => go(plan ? "do" : "plan")}>
            {plan ? "할 일과 실행 기록 열기" : "계획 관리 열기"} <ArrowUpRight size={15} />
          </button>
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
      {plan && (
        <>
          <div className="sectionhead">
            <h2>실행 현황</h2>
            <div className="filters">
              <PlanPicker plans={plans} plan={plan} selectPlan={selectPlan} />
            </div>
          </div>
          <Loaded load={summary}>{(s) => s && <SummaryView summary={s} />}</Loaded>
          <section className="card">
            <small>UPCOMING</small>
            <h3>진행 중인 할 일 (마감일순)</h3>
            <Loaded load={upcoming}>
              {(items) =>
                items.length ? (
                  <>
                    {items.slice(0, 5).map((t) => (
                      <p className="row" key={t.id}>
                        <span>{t.title}</span>
                        <b>
                          {t.dueDate ?? "마감 미지정"} · {priorityLabel[t.priority]}
                        </b>
                      </p>
                    ))}
                  </>
                ) : (
                  <p>진행 중인 할 일이 없습니다.</p>
                )
              }
            </Loaded>
            <button className="linkbtn" onClick={() => go("see")}>
              회고 분석 열기 <ArrowRight size={14} />
            </button>
          </section>
        </>
      )}
    </>
  );
}
