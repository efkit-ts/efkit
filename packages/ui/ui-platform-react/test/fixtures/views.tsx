import type { ErrorPageProps, LayoutProps, PageProps, SlotProps } from "@efkit/ui-platform-react";
import type { ReactNode } from "react";
import { Suspense, useContext, use } from "react";
import { LevelEnvironment } from "../../src/services/level-environment.js";

/** The shell: a layout that renders its slot before the level inside it. */
export function AppLayout({ data, children, slots }: LayoutProps<unknown, "MottoSlot">) {
  return (
    <div className="app">
      <h1>{`Users ${String(data)}`}</h1>
      {slots.MottoSlot}
      {children}
    </div>
  );
}

export function UserLayout({ data, children }: LayoutProps) {
  return (
    <section className="users">
      <h2>{String(data)}</h2>
      {children}
    </section>
  );
}

/** A page that shows every prop it is given. */
export function UserPage({
  params,
  data,
  parents,
  context,
  search,
  slots,
}: PageProps<unknown, "UserDetailSlot", [unknown, unknown]>) {
  return (
    <article className="user">
      <h3>{String(data)}</h3>
      <p className="section">{String(parents[1])}</p>
      <p className="id">{params.id}</p>
      <p className="query">{context.query.q}</p>
      {search && <p className="search">{String(search.range)}</p>}
      {slots.UserDetailSlot}
    </article>
  );
}

/** The detail, shown by the page as a slot. */
export function UserDetail({ data }: SlotProps) {
  return <div className="modal">{String(data)}</div>;
}

/** A page that writes the document's head from inside its tree. */
export function Titled() {
  return (
    <>
      <title>Dashboard</title>
      <meta name="description" content="stats" />
      <link rel="icon" href="/favicon.ico" />
      <main className="data">titled</main>
    </>
  );
}

/** An error page, with the status it shows. */
export function NotFound({ status, context }: ErrorPageProps) {
  return (
    <section className="error-page">
      <title>Page not found</title>
      <h1>{`${status}: nothing here`}</h1>
      <p>{new URL(context.url).pathname}</p>
    </section>
  );
}

/** A component that fails while the shell is built. */
export function Boom(): never {
  throw new Error("boom");
}

const reads = new Map<string, Promise<string>>();
/** A component that suspends must throw the same promise on each attempt while it is pending, as a data cache does. */
const read = (key: string, ms: number) => {
  let pending = reads.get(key);
  if (!pending) {
    pending = new Promise((resolve) => setTimeout(() => resolve("settled"), ms));
    reads.set(key, pending);
    void pending.then(() => reads.delete(key));
  }
  return pending;
};

/** A component that waits for data before it renders. */
function Late() {
  return <p className="late">{use(read("late", 40))}</p>;
}

/** A shell with a boundary that is still waiting when the shell goes out. */
export function Waiting() {
  return (
    <>
      <p className="shell">shell</p>
      <Suspense fallback={<p className="pending">pending</p>}>
        <Late />
      </Suspense>
    </>
  );
}

/** A component that fails only once its boundary's content renders. */
function LateBoom(): never {
  use(read("late-boom", 40));
  throw new Error("late boom");
}

export function WaitingBoom() {
  return (
    <>
      <p className="shell">shell</p>
      <Suspense fallback={<p className="pending">pending</p>}>
        <LateBoom />
      </Suspense>
    </>
  );
}

/** A component that never settles: only an abort ends its boundary. */
function Never(): never {
  throw read("never", 60_000);
}

export function WaitingForever() {
  return (
    <>
      <p className="shell">shell</p>
      <Suspense fallback={<p className="pending">pending</p>}>
        <Never />
      </Suspense>
    </>
  );
}

/** Shows which environment it reads, by a `name` the test gives each level's environment. */
export function EnvironmentName({ children }: { readonly children?: ReactNode }) {
  const environment = useContext(LevelEnvironment) as { name?: string } | undefined;
  return (
    <>
      <p className="environment">{environment?.name ?? "none"}</p>
      {children}
    </>
  );
}
