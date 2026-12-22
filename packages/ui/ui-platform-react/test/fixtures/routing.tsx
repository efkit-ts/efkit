import type { LayoutProps } from "@efkit/ui-platform-react";
import { href, useRouter } from "@efkit/ui-platform-react/router";
import { Schema } from "effect";
import { Route as EffectRoute } from "effect/ui";

const PeopleRoute = EffectRoute.union({
  Person: EffectRoute.make("/two/:id", { params: { id: Schema.NumberFromString } }),
});

/** How many times each component rendered: one reads the router, the other does not. */
export const renders = { reading: 0, plain: 0 };

/** Reads the router: it renders again when the address or the shown route changes. */
function Reading() {
  renders.reading += 1;
  const router = useRouter();
  return <p className="reading">{`at ${router.url.pathname}`}</p>;
}

/** Reads nothing of the router: a navigation leaves it alone. */
function Plain() {
  renders.plain += 1;
  return <p className="plain">plain</p>;
}

/** A layout that holds both: a navigation moves the router under it, and the layout itself does not render again. */
export function Nav({ children }: LayoutProps) {
  return (
    <nav className="nav">
      <Reading />
      <Plain />
      {children}
    </nav>
  );
}

export function RouterOne() {
  const router = useRouter();
  return (
    <>
      <Reading />
      <Plain />
      <p className="where">{`one ${router.url.pathname} ${router.route?.params.id ?? "-"} ${router.url.searchParams.get("tab") ?? "-"}`}</p>
      <p className="current">
        {JSON.stringify([
          router.route,
          router.isCurrent(href("/one")),
          router.isCurrent(href("/")),
          router.isCurrent(href("/tw")),
        ])}
      </p>
      <a className="to-two" href="/two/7?tab=x">
        two
      </a>
      <a className="away" href="https://example.com/">
        away
      </a>
      <button className="go" onClick={() => void router.navigate(href("/two/:id", { id: 9 }))}>
        go
      </button>
      <button
        className="go-path"
        onClick={() =>
          void router.navigate("/two/:id", {
            params: { id: 7 },
            query: { tab: "x" },
            replace: true,
          })
        }
      >
        go path
      </button>
      <button
        className="go-route"
        onClick={() =>
          void router.navigate(PeopleRoute.Person, { params: { id: 7 } }, { replace: true })
        }
      >
        route
      </button>
    </>
  );
}

export function RouterTwo() {
  const router = useRouter();
  // Read while the page renders: the address a component sees as it starts.
  const address = globalThis.location.pathname;
  return (
    <>
      <p className="at">{address}</p>
      <button className="refresh" onClick={() => void router.refresh()}>
        refresh
      </button>
      <button className="go-nine" onClick={() => void router.navigate(href("/two/:id", { id: 9 }))}>
        nine
      </button>
      <p className="where">{`two ${router.url.pathname} ${router.route?.params.id ?? "-"} ${router.url.searchParams.get("tab") ?? "-"}`}</p>
      <p className="current">
        {JSON.stringify([
          router.isCurrent("/two"),
          router.isCurrent("/two/:id", { params: { id: 7 } }),
          router.isCurrent("/two/:id", { params: { id: 9 } }),
          router.isCurrent(PeopleRoute.routes.Person),
        ])}
      </p>
    </>
  );
}
