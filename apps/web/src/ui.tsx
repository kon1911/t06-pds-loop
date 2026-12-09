// 화면 공통 부품: 서버 데이터 불러오기 상태, 대화상자, 폼 값 읽기.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { RefreshCw, X } from "lucide-react";
import { errorMessage } from "./api";

export type Load<T> =
  | { state: "loading"; reload: () => void }
  | { state: "error"; message: string; reload: () => void }
  | { state: "ready"; data: T; reload: () => void };

type Result<T> = { state: "error"; message: string } | { state: "ready"; data: T };

/**
 * 서버에서 값을 불러온다. deps가 바뀌면 로딩 상태부터 다시 불러오고, reload()는 기존 화면을 유지한 채
 * 다시 불러온다(오류 상태에서 reload하면 로딩 표시로 바뀐다).
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): Load<T> {
  const key = JSON.stringify(deps);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; value: Result<T> } | null>(null);
  useEffect(() => {
    let active = true;
    fn().then(
      (data) => active && setResult({ key, value: { state: "ready", data } }),
      (e: unknown) => active && setResult({ key, value: { state: "error", message: errorMessage(e) } }),
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  const reload = useCallback(() => {
    setResult((r) => (r && r.value.state === "error" ? null : r));
    setAttempt((n) => n + 1);
  }, []);
  if (!result || result.key !== key) return { state: "loading", reload };
  return { ...result.value, reload };
}

export function Loading({ label = "불러오는 중…" }: { label?: string }) {
  return (
    <p role="status" className="card empty">
      {label}
    </p>
  );
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <section className="card empty" role="alert">
      <h3>서버에서 데이터를 불러오지 못했습니다</h3>
      <p>{message}</p>
      <button className="secondary" onClick={retry}>
        <RefreshCw size={14} /> 다시 시도
      </button>
    </section>
  );
}

/** 불러오기 상태에 따라 로딩·오류·내용을 그린다. */
export function Loaded<T>({ load, children }: { load: Load<T>; children: (data: T) => ReactNode }) {
  if (load.state === "loading") return <Loading />;
  if (load.state === "error") return <LoadError message={load.message} retry={load.reload} />;
  return <>{children(load.data)}</>;
}

export function Modal({
  title,
  label,
  onClose,
  children,
  role,
}: {
  title: string;
  label?: string;
  onClose: () => void;
  children: ReactNode;
  /** 되돌릴 수 없는 동작을 확인하는 대화상자는 "alertdialog". */
  role?: "alertdialog";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dlg = ref.current!;
    dlg.showModal();
    return () => dlg.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      role={role}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="cardhead">
        <small>{label ?? "PDS LOOP"}</small>
        <button className="iconbtn" aria-label="닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}

/** 폼 값 읽기. 빈 문자열은 null, 숫자 칸은 입력한 그대로 Number로 바꿔 서버 검증에 맡긴다. */
export function formReader(form: HTMLFormElement) {
  const f = new FormData(form);
  const str = (k: string) => String(f.get(k) ?? "").trim();
  return {
    str,
    opt: (k: string) => str(k) || null,
    num: (k: string) => (str(k) === "" ? null : Number(str(k))),
    tags: (k: string) =>
      str(k)
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
  };
}

/** 저장 실패 메시지(서버가 준 이유 그대로). 입력값은 폼에 그대로 남는다. */
export function SaveError({ message }: { message: string }) {
  return message ? (
    <p role="alert" className="saveerror">
      {message}
    </p>
  ) : null;
}
