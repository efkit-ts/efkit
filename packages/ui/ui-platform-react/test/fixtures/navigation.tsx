import type { LayoutProps } from "@efkit/ui-platform-react";
import { useState } from "react";

/** How many times each component rendered, so a test sees what a navigation rendered again. */
export const renders = { shell: 0, section: 0, pageA: 0, pageB: 0, pageC: 0 };

/** A shell with state of its own: what a navigation must keep. */
export function Shell({ children }: LayoutProps) {
  const [clicks, setClicks] = useState(0);
  renders.shell += 1;
  return (
    <div className="shell">
      <button className="count" onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
      {children}
    </div>
  );
}

/** A layout only the pages under `/section` render inside. */
export function Section({ children }: LayoutProps) {
  renders.section += 1;
  return <section className="section">{children}</section>;
}

export function PageA() {
  renders.pageA += 1;
  return (
    <p className="page-a">
      {"a"}
      <a className="to-b" href="/b">
        b
      </a>
      <a className="to-c" href="/section/c">
        c
      </a>
    </p>
  );
}

export function PageB() {
  renders.pageB += 1;
  return (
    <p className="page-b">
      {"b"}
      <a className="to-a" href="/a">
        a
      </a>
    </p>
  );
}

export function PageC() {
  renders.pageC += 1;
  return (
    <p className="page-c">
      {"c"}
      <a className="to-a" href="/a">
        a
      </a>
    </p>
  );
}
