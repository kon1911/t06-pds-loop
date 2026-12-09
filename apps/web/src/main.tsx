import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDownToLine,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  Compass,
  Grid2X2,
  Info,
  Layers2,
  ListChecks,
  Menu,
  Moon,
  Plus,
  Sun,
  X,
} from "lucide-react";
import { api, type Plan } from "./api";
import { Overview } from "./Overview";
import { PlanForm, Plans } from "./Plans";
import { Tasks } from "./Tasks";
import { See } from "./See";
import { Loaded, useLoad } from "./ui";
import { readParam, writeParams } from "./urlState";
import "./style.css";

/** 첫 화면 안내 문구. CLAUDE.md의 문구와 글자 단위로 같아야 한다(E2E에서 비교). */
export const NOTICE = "지금은 로그인이 없어 링크를 아는 사람은 누구나 볼 수 있습니다. 남이 봐도 괜찮은 내용만 넣으세요";

/** 화면들이 함께 쓰는 값. 계획 목록은 서버에서 한 번 불러와 공유한다. */
export type Shared = {
  plans: Plan[];
  plan: Plan | null;
  selectPlan: (id: string) => void;
  reloadPlans: () => void;
  notify: (message: string) => void;
};
const pages = [
  { id: "overview", en: "Overview", ko: "대시보드", icon: Grid2X2 },
  { id: "plan", en: "Plan", ko: "계획 관리", icon: BookOpen },
  { id: "do", en: "Do", ko: "실행 기록", icon: ListChecks },
  { id: "see", en: "See", ko: "회고 분석", icon: ChartNoAxesCombined },
  { id: "export", en: "Export", ko: "데이터 내보내기", icon: ArrowDownToLine },
];
function current() {
  return pages.find((p) => p.id === location.hash.slice(1)) ?? pages[0];
}
function App() {
  const [page, P] = useState(current),
    [menu, M] = useState(false),
    [dark, D] = useState(() => {
      try {
        return localStorage.getItem("pds-theme") === "dark";
      } catch {
        return false;
      }
    }),
    // 대상 계획은 URL 쿼리(?plan=)에 두어 새로고침 후에도 유지한다.
    [planId, setPlanId] = useState<string | null>(() => readParam("plan")),
    [creating, setCreating] = useState(false),
    [toast, T] = useState("");
  const plans = useLoad(() => api.listPlans("all"), []);
  const menuButton = useRef<HTMLButtonElement>(null),
    drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    function sync() {
      P(current());
      M(false);
      setCreating(false);
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    document.title = page.ko + " · PDS LOOP";
  }, [page]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try {
      localStorage.setItem("pds-theme", dark ? "dark" : "light");
    } catch {}
  }, [dark]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => T(""), 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    if (menu) drawer.current?.showModal();
    else drawer.current?.close();
  }, [menu]);
  function go(id: string) {
    location.hash = id;
    M(false);
  }
  const list = plans.state === "ready" ? plans.data : [];
  const plan =
    list.find((p) => p.id === planId) ?? list.find((p) => p.status === "active") ?? list[0] ?? null;
  const shared = (all: Plan[]): Shared => ({
    plans: all,
    plan,
    selectPlan: (id: string) => {
      setPlanId(id);
      // 계획을 바꾸면 이전 계획의 열린 할 일은 닫는다.
      writeParams({ plan: id, task: null });
    },
    reloadPlans: plans.reload,
    notify: T,
  });
  function side() {
    return (
      <>
        <div className="brand">
          <span className="brandmark">
            <Layers2 size={25} />
          </span>
          <div>
            PDS LOOP<small>Plan. Do. See. Improve.</small>
          </div>
        </div>
        <div className="navlabel">WORKSPACE</div>
        <nav>
          {pages.map(({ id, en, ko, icon: I }) => (
            <a
              key={id}
              href={"#" + id}
              onClick={() => M(false)}
              aria-current={page.id === id ? "page" : undefined}
            >
              <I size={19} />
              <b>{en}</b>
              <span>{id === "export" ? "내보내기" : ko}</span>
            </a>
          ))}
        </nav>
        <div className="sidefoot">
          <button onClick={() => D(!dark)}>
            {dark ? <Sun size={17} /> : <Moon size={17} />}{" "}
            {dark ? "라이트 모드" : "다크 모드"}
            <i className={"switch " + (dark ? "on" : "")} />
          </button>
          <div>
            <span className="statusdot" />
            서버 저장 · 로그인 없음
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        본문으로 이동
      </a>
      <aside>{side()}</aside>
      <dialog
        className="drawer"
        ref={drawer}
        aria-label="탐색 메뉴"
        onCancel={() => M(false)}
        onClose={() => {
          M(false);
          menuButton.current?.focus();
        }}
      >
        <button
          className="drawerclose iconbtn"
          aria-label="메뉴 닫기"
          onClick={() => M(false)}
        >
          <X />
        </button>
        {menu && side()}
      </dialog>
      <div className="workspace">
        <header>
          <div>
            <button
              ref={menuButton}
              className="mobilebtn iconbtn"
              aria-label="메뉴 열기"
              onClick={() => M(true)}
            >
              <Menu size={20} />
            </button>
            <Compass size={16} />
            <span>워크스페이스</span>
            <ChevronRight size={13} />
            <b>{page.ko}</b>
          </div>
          <div>
            <span className="date">
              <CalendarDays size={15} />
              {new Intl.DateTimeFormat("ko-KR", {
                year: "numeric",
                month: "long",
                day: "numeric",
                weekday: "short",
                timeZone: "Asia/Seoul",
              }).format(new Date())}
            </span>
            <button
              className="primary"
              disabled={plans.state !== "ready"}
              onClick={() => setCreating(true)}
            >
              <Plus size={16} /> 빠른 계획 등록
            </button>
          </div>
        </header>
        <main id="main" tabIndex={-1}>
          <div className="pagehead">
            <div>
              <small>
                <i />
                {page.en.toUpperCase()}
              </small>
              <h1>{page.ko}</h1>
            </div>
          </div>
          <div className="notice">
            <Info size={17} />
            <span data-testid="notice">{NOTICE}</span>
          </div>
          <Loaded load={plans}>
            {(all) => (
              <div className="content" key={page.id}>
                {page.id === "overview" ? (
                  <Overview {...shared(all)} go={go} />
                ) : page.id === "plan" ? (
                  <Plans {...shared(all)} />
                ) : page.id === "do" ? (
                  <Tasks {...shared(all)} />
                ) : page.id === "see" ? (
                  <See {...shared(all)} />
                ) : (
                  <section className="card">
                    <small>DATA EXPORT</small>
                    <h3>데이터 내보내기</h3>
                    <p>파일 하나로 내보내는 기능은 아직 준비 중입니다.</p>
                  </section>
                )}
              </div>
            )}
          </Loaded>
        </main>
      </div>
      {creating && (
        <PlanForm
          close={() => setCreating(false)}
          saved={(p) => {
            setCreating(false);
            setPlanId(p.id);
            plans.reload();
            T("계획을 저장했습니다.");
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
