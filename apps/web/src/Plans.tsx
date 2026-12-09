// 계획 관리: 목록, 생성, 수정(변경 사유 필수 → 새 버전), 버전 타임라인과 버전 비교, 보관.
// 회고 개선점을 반영해 만든 계획은 상세에 "이전 회고에서 반영한 개선점"과 원본 회고 링크를 보여 준다(C33).
// 열린 계획 상세는 URL 쿼리 open=<계획 ID>로 유지한다(새로고침·회고에서 링크로 이동).
import { useEffect, useState, type FormEvent } from "react";
import { Archive, FolderOpen, GitCompareArrows, Plus, Undo2 } from "lucide-react";
import { api, errorMessage, priorityLabel, type Plan, type PlanVersion, type Priority } from "./api";
import type { Shared } from "./main";
import { formatSeoul } from "./time";
import { Loaded, Modal, SaveError, formReader, useLoad } from "./ui";
import { readParam, writeParams } from "./urlState";

/** 대상 계획 선택. 보관된 계획도 고를 수 있다(회고 확인용). */
export function PlanPicker({ plans, plan, selectPlan }: Pick<Shared, "plans" | "plan" | "selectPlan">) {
  if (!plans.length) return null;
  return (
    <select aria-label="대상 계획" value={plan?.id ?? ""} onChange={(e) => selectPlan(e.target.value)}>
      {plans.map((p) => (
        <option key={p.id} value={p.id}>
          {p.title}
          {p.status === "archived" ? " (보관)" : ""}
        </option>
      ))}
    </select>
  );
}

export function Plans({ plans, selectPlan, reloadPlans, notify }: Shared) {
  const [open, setOpenState] = useState<Plan | null>(null);
  const [creating, setCreating] = useState(false);
  const setOpen = (p: Plan | null) => {
    setOpenState(p);
    writeParams({ open: p?.id ?? null });
  };
  useEffect(() => {
    const id = readParam("open");
    if (!id || open) return;
    const p = plans.find((x) => x.id === id);
    if (p) setOpenState(p);
  }, [plans]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="sectionhead">
        <h2>계획 목록</h2>
        <button className="secondary" onClick={() => setCreating(true)}>
          <Plus size={16} /> 새 계획 등록
        </button>
      </div>
      <div className="planlist">
        {plans.map((p) => (
          <button className="card plan" key={p.id} onClick={() => setOpen(p)}>
            <span className="tile blue">
              <FolderOpen size={19} />
            </span>
            <h3>{p.title}</h3>
            <p>
              {p.startDate} ~ {p.endDate} · 우선순위 {priorityLabel[p.priority]}
              {p.status === "archived" ? " · 보관됨" : ""}
            </p>
            <div className="row">
              <span>예상 {p.estimatedMinutes}분</span>
              <b>V{p.currentVersion}</b>
            </div>
          </button>
        ))}
      </div>
      {!plans.length && <p className="card empty">등록된 계획이 없습니다. 새 계획을 등록해 시작하세요.</p>}
      {creating && (
        <PlanForm
          close={() => setCreating(false)}
          saved={(p) => {
            setCreating(false);
            selectPlan(p.id);
            reloadPlans();
            notify("계획을 저장했습니다.");
          }}
        />
      )}
      {open && (
        <PlanDetail
          plan={open}
          close={() => setOpen(null)}
          changed={(p) => {
            setOpen(p);
            reloadPlans();
            notify("계획을 저장했습니다.");
          }}
        />
      )}
    </>
  );
}

/** 계획 입력 칸. 회고 반영 화면에서는 미리 채운 값(Partial)을 넘긴다. */
export function PlanFields({ plan }: { plan?: Partial<Plan> }) {
  return (
    <>
      <label>
        제목
        <input name="title" required maxLength={120} defaultValue={plan?.title} />
      </label>
      <div className="formpair">
        <label>
          시작일
          <input type="date" name="startDate" required defaultValue={plan?.startDate} />
        </label>
        <label>
          종료일
          <input type="date" name="endDate" required defaultValue={plan?.endDate} />
        </label>
      </div>
      <div className="formpair">
        <label>
          우선순위
          <select name="priority" defaultValue={plan?.priority ?? "medium"}>
            {(Object.keys(priorityLabel) as Priority[]).map((k) => (
              <option key={k} value={k}>
                {priorityLabel[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          예상 시간 (분)
          <input type="number" name="estimatedMinutes" min={0} step={1} required defaultValue={plan?.estimatedMinutes ?? 0} />
        </label>
      </div>
      <label>
        성공 기준
        <textarea name="successCriteria" maxLength={2000} defaultValue={plan?.successCriteria ?? ""} />
      </label>
    </>
  );
}

export function readPlan(form: HTMLFormElement) {
  const r = formReader(form);
  return {
    title: r.str("title"),
    startDate: r.str("startDate"),
    endDate: r.str("endDate"),
    priority: r.str("priority") as Priority,
    successCriteria: r.opt("successCriteria"),
    estimatedMinutes: r.num("estimatedMinutes") ?? 0,
  };
}

export function PlanForm({ close, saved }: { close: () => void; saved: (p: Plan) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      saved(await api.createPlan(readPlan(e.currentTarget)));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="새 계획 등록" label="PLAN" onClose={close}>
      <form onSubmit={submit}>
        <PlanFields />
        <SaveError message={error} />
        <button className="primary" type="submit" disabled={busy}>
          계획 저장
        </button>
      </form>
    </Modal>
  );
}

function PlanDetail({ plan, close, changed }: { plan: Plan; close: () => void; changed: (p: Plan) => void }) {
  const versions = useLoad(() => api.planVersions(plan.id), [plan.id, plan.currentVersion]);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<Plan>) {
    setBusy(true);
    setError("");
    try {
      const next = await work();
      setEditing(false);
      changed(next);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const changeReason = formReader(form).str("changeReason");
    void run(() => api.updatePlan(plan.id, { ...readPlan(form), changeReason, expectedVersion: plan.currentVersion }));
  }
  return (
    <Modal title={editing ? "계획 수정" : plan.title} label="PLAN" onClose={close}>
      {editing ? (
        <form onSubmit={submit}>
          <PlanFields plan={plan} />
          <label>
            변경 사유 (필수)
            <input name="changeReason" maxLength={500} />
          </label>
          <SaveError message={error} />
          <div className="actions">
            <button type="button" className="secondary" onClick={() => setEditing(false)}>
              취소
            </button>
            <button className="primary" type="submit" disabled={busy}>
              수정 저장
            </button>
          </div>
        </form>
      ) : (
        <>
          <h4>기간</h4>
          <p>
            {plan.startDate} ~ {plan.endDate}
          </p>
          <h4>우선순위 · 예상 시간</h4>
          <p>
            {priorityLabel[plan.priority]} · {plan.estimatedMinutes}분
          </p>
          {plan.sourceReviewId && <SourceReview reviewId={plan.sourceReviewId} />}
          <h4>성공 기준</h4>
          <p>{plan.successCriteria ?? "미입력"}</p>
          <h4>계획 버전 이력</h4>
          <Loaded load={versions}>
            {(items) => (
              <>
                <ol className="versions timeline" aria-label="버전 타임라인">
                  {items.map((v) => (
                    <li key={v.id} data-version={v.versionNo} aria-current={v.versionNo === plan.currentVersion ? "step" : undefined}>
                      <b>V{v.versionNo}</b>
                      {v.versionNo === plan.currentVersion && <span className="status s2">현재</span>}
                      <time dateTime={v.createdAt}>{formatSeoul(v.createdAt)}</time>
                      <span className="reason">
                        {v.versionNo === 1 ? "최초 등록" : "변경 사유: " + (v.changeReason ?? "기록 없음")}
                      </span>
                    </li>
                  ))}
                </ol>
                <VersionCompare versions={items} />
              </>
            )}
          </Loaded>
          <SaveError message={error} />
          <div className="actions">
            {plan.status === "active" && (
              <button className="secondary" disabled={busy} onClick={() => void run(() => api.archivePlan(plan.id))}>
                <Archive size={14} /> 보관
              </button>
            )}
            <button className="primary" onClick={() => setEditing(true)}>
              계획 수정
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** 스냅샷(plan_versions.snapshot, DB 열 이름)에서 비교할 항목. */
const COMPARE_FIELDS: { key: string; label: string; show: (v: unknown) => string }[] = [
  { key: "title", label: "제목", show: (v) => String(v ?? "") },
  { key: "start_date", label: "시작일", show: (v) => String(v ?? "") },
  { key: "end_date", label: "종료일", show: (v) => String(v ?? "") },
  { key: "priority", label: "우선순위", show: (v) => priorityLabel[v as Priority] ?? String(v ?? "") },
  { key: "estimated_minutes", label: "예상 시간", show: (v) => (v === null || v === undefined ? "" : v + "분") },
  { key: "success_criteria", label: "성공 기준", show: (v) => (v === null || v === undefined || v === "" ? "미입력" : String(v)) },
];

/** 버전 비교: 기본은 최초 버전(V1)과 현재 버전. 바뀐 항목은 강조하고 "변경됨"을 글자로도 표시한다. */
function VersionCompare({ versions }: { versions: PlanVersion[] }) {
  const latest = versions[versions.length - 1];
  const [fromNo, setFromNo] = useState(versions[0]?.versionNo ?? 1);
  const from = versions.find((v) => v.versionNo === fromNo) ?? versions[0];
  if (!from || !latest) return null;
  const rows = COMPARE_FIELDS.map((f) => {
    const a = f.show(from.snapshot[f.key]);
    const b = f.show(latest.snapshot[f.key]);
    return { ...f, a, b, changed: a !== b };
  });
  const changedCount = rows.filter((r) => r.changed).length;
  return (
    <section className="compare" aria-labelledby="compare-title">
      <h4 id="compare-title">
        <GitCompareArrows size={15} /> 버전 비교
      </h4>
      <div className="formpair">
        <label className="inline">
          비교할 버전
          <select value={from.versionNo} onChange={(e) => setFromNo(Number(e.target.value))}>
            {versions.map((v) => (
              <option key={v.id} value={v.versionNo}>
                V{v.versionNo}
                {v.versionNo === 1 ? " (최초)" : ""}
              </option>
            ))}
          </select>
        </label>
        <p className="hint" data-testid="compare-summary">
          V{from.versionNo} → 현재 V{latest.versionNo}: {versions.length === 1 ? "아직 수정한 적이 없습니다." : `바뀐 항목 ${changedCount}개`}
        </p>
      </div>
      {latest.versionNo !== from.versionNo && latest.changeReason && (
        <p className="hint">현재 버전의 변경 사유: {latest.changeReason}</p>
      )}
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th scope="col">항목</th>
              <th scope="col">V{from.versionNo}</th>
              <th scope="col">현재 V{latest.versionNo}</th>
              <th scope="col">비교</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.changed ? "changed" : undefined} data-field={r.key}>
                <th scope="row">{r.label}</th>
                <td>{r.a}</td>
                <td>{r.b}</td>
                <td>{r.changed ? <span className="status s3">변경됨</span> : <span className="muted">같음</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** 이 계획을 만든 원본 회고의 개선점과 회고로 가는 링크(C33). 값은 서버의 회고 그대로. */
function SourceReview({ reviewId }: { reviewId: string }) {
  const review = useLoad(() => api.getReview(reviewId), [reviewId]);
  return (
    <section className="sourcereview" data-testid="source-review">
      <h4>
        <Undo2 size={14} /> 이전 회고에서 반영한 개선점
      </h4>
      <Loaded load={review}>
        {(r) => (
          <>
            <p className="improvement">{r.improvement}</p>
            <a className="linkbtn" href={`?plan=${r.planId}&review=${r.id}#see`}>
              원본 회고 보기 ({r.periodStart} ~ {r.periodEnd})
            </a>
          </>
        )}
      </Loaded>
    </section>
  );
}
