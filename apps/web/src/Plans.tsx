// 계획 관리: 목록, 생성, 수정(변경 사유 필수 → 새 버전), 버전 이력, 보관.
import { useState, type FormEvent } from "react";
import { Archive, FolderOpen, Plus } from "lucide-react";
import { api, errorMessage, priorityLabel, type Plan, type Priority } from "./api";
import type { Shared } from "./main";
import { formatSeoul } from "./time";
import { Loaded, Modal, SaveError, formReader, useLoad } from "./ui";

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
  const [open, setOpen] = useState<Plan | null>(null);
  const [creating, setCreating] = useState(false);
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

function PlanFields({ plan }: { plan?: Plan }) {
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

function readPlan(form: HTMLFormElement) {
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
          <h4>성공 기준</h4>
          <p>{plan.successCriteria ?? "미입력"}</p>
          <h4>계획 버전 이력</h4>
          <Loaded load={versions}>
            {(items) => (
              <ol className="versions">
                {items.map((v) => (
                  <li key={v.id}>
                    V{v.versionNo} · {formatSeoul(v.createdAt)} · {v.changeReason ?? ""}
                  </li>
                ))}
              </ol>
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
