import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDownToLine,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  Compass,
  FlaskConical,
  Grid2X2,
  Info,
  Layers2,
  ListChecks,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  X,
} from "lucide-react";
import { previewRepository } from "./preview";
import { type Data, type Scenario } from "./model";
import { Overview } from "./Overview";
import { ExportPage, Plans, See, Tasks } from "./Pages";
import { Editor, type EditorState } from "./Editor";
import "./style.css";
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
    [mode, S] = useState<Scenario>("sample"),
    [attempt, R] = useState(0),
    [data, B] = useState<Data | null>(null),
    [failed, F] = useState(false),
    [view, V] = useState<EditorState | null>(null),
    [toast, T] = useState("");
  const repo = useRef(previewRepository("sample")),
    menuButton = useRef<HTMLButtonElement>(null),
    drawer = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    function sync() {
      P(current());
      M(false);
      V(null);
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
    let active = true;
    repo.current = previewRepository(mode);
    B(null);
    F(false);
    V(null);
    T("");
    repo.current
      .read()
      .then((d) => {
        if (active) B(d);
      })
      .catch(() => {
        if (active) F(true);
      });
    return () => {
      active = false;
    };
  }, [mode, attempt]);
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
  async function save(next: Data) {
    try {
      await repo.current.save(next);
      B(next);
      T("미리보기에 반영했습니다.");
      return true;
    } catch {
      return false;
    }
  }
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
            <span className="previewdot" />
            미리보기 워크스페이스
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
              }).format(new Date())}
            </span>
            <button
              className="primary"
              disabled={!data}
              onClick={() => V({ kind: "plan" })}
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
            <label className="preview">
              <FlaskConical size={14} />
              <select
                aria-label="미리보기 상태"
                value={mode}
                onChange={(e) => S(e.target.value as Scenario)}
              >
                {Object.entries({
                  sample: "미리보기 데이터",
                  empty: "미리보기 · 빈 상태",
                  loading: "미리보기 · 로딩",
                  offline: "미리보기 · 연결 실패",
                  saveError: "미리보기 · 저장 실패",
                }).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="notice">
            <Info size={17} />
            <span>
              지금은 로그인이 없어 링크를 아는 사람은 누구나 볼 수 있습니다.
              남이 봐도 괜찮은 내용만 넣으세요
            </span>
          </div>
          {failed ? (
            <section className="card empty" role="alert">
              <h3>서버 연결 실패 미리보기</h3>
              <p>데이터를 불러올 수 없습니다.</p>
              <button
                className="secondary"
                onClick={() => {
                  S("sample");
                  R((a) => a + 1);
                }}
              >
                <RefreshCw size={14} /> 미리보기 다시 연결
              </button>
            </section>
          ) : !data ? (
            <p role="status" className="card empty">
              미리보기 데이터를 불러오는 중…
            </p>
          ) : (
            <div className="content" key={page.id}>
              {page.id === "overview" ? (
                <Overview
                  data={data}
                  go={go}
                  openPlan={(id) =>
                    V({
                      kind: "detail",
                      plan: data.plans.find((p) => p.id === id),
                    })
                  }
                />
              ) : page.id === "plan" ? (
                <Plans
                  data={data}
                  open={(plan) => V({ kind: "detail", plan })}
                  add={() => V({ kind: "plan" })}
                />
              ) : page.id === "do" ? (
                <Tasks
                  data={data}
                  edit={(task) => V({ kind: "task", task })}
                  add={() => V({ kind: "task" })}
                />
              ) : page.id === "see" ? (
                <See data={data} />
              ) : (
                <ExportPage data={data} />
              )}
            </div>
          )}
        </main>
      </div>
      {view && data && (
        <Editor
          key={view.kind}
          view={view}
          data={data}
          change={V}
          close={() => V(null)}
          save={save}
        />
      )}{" "}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
