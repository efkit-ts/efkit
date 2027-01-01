import type { LayoutProps, PageProps } from "@efkit/ui-platform-react";
import { useRouter } from "@efkit/ui-platform-react/router";
import { useState } from "react";

/** A list with state of its own, and the slot page `detail` where it is on the route. */
export function ListHost({ data, slots }: PageProps<unknown, "detail">) {
  const [clicks, setClicks] = useState(0);
  const router = useRouter();
  // Holds the slot page's element, as a dialog animating out does.
  const [detail, setDetail] = useState(slots.detail);
  if (slots.detail && slots.detail !== detail) {
    setDetail(slots.detail);
  }
  return (
    <div className="host">
      <button className="count" onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
      <p className="rows">{String(data)}</p>
      <a className="to-two" href="/list/2">
        two
      </a>
      <button className="refresh" onClick={() => void router.refresh()}>
        refresh
      </button>
      <span className="route">
        {JSON.stringify([
          router.route,
          router.isCurrent("/list"),
          router.isCurrent("/list", { exact: true }),
        ])}
      </span>
      <div className={slots.detail ? "modal" : "leaving"}>{slots.detail ?? detail}</div>
    </div>
  );
}

/** The slot page: its params and data change from one id to the next, its state stays. */
export function Detail({ data, params }: PageProps) {
  const [clicks, setClicks] = useState(0);
  return (
    <article className="detail">
      <button className="detail-count" onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
      <span className="detail-id">{params.id}</span>
      <span className="detail-data">{String(data)}</span>
      <a className="to-three" href="/list/3">
        three
      </a>
      <a className="close" href="/list">
        close
      </a>
    </article>
  );
}

/** A layout that hosts a slot page: with no page on the route, its `children` is nothing. */
export function DialogShell({ children, slots }: LayoutProps<unknown, "dialog">) {
  return (
    <div className="dialog-shell">
      <main className="main">{children}</main>
      {slots.dialog ? <div className="dialog">{slots.dialog}</div> : null}
    </div>
  );
}

export function Dialog({ data }: PageProps) {
  return (
    <p className="dialog-text">
      {String(data)}
      <a className="dialog-close" href="/board">
        close
      </a>
    </p>
  );
}

/** A page behind a dialog that a layout renders: it has state, and a link to open the dialog. */
export function BoardHost({ data }: PageProps) {
  const [clicks, setClicks] = useState(0);
  return (
    <div className="board">
      <button className="board-count" onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
      <span className="board-rows">{String(data)}</span>
      <a className="to-share" href="/board/share">
        share
      </a>
      <a className="to-policy" href="/policies/terms">
        terms
      </a>
    </div>
  );
}

/** A layout with state of its own, around some pages only. */
export function Frame({ children }: LayoutProps) {
  const [clicks, setClicks] = useState(0);
  return (
    <section className="frame">
      <button className="frame-count" onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
      {children}
    </section>
  );
}
