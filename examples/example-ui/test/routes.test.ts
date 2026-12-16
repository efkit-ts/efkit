import type { RegisteredRoute, Route, RouteOf, Router } from "@efkit/ui-platform-ripple/router";
import { href } from "@efkit/ui-platform/router";
import { describe, expectTypeOf, it } from "vitest";

describe("the routes @efkit/vite registered", () => {
  it("are every page's route, and narrow by path to what that route decodes", () => {
    expectTypeOf<RegisteredRoute["path"]>().toEqualTypeOf<
      "/" | "/counter" | "/users/:id?" | "/dashboard"
    >();
    expectTypeOf<Extract<RegisteredRoute, { path: "/dashboard" }>["search"]>().toEqualTypeOf<{
      readonly range: "day" | "week" | "month";
    }>();
    expectTypeOf<Extract<RegisteredRoute, { path: "/users/:id?" }>["params"]>().toEqualTypeOf<{
      readonly id?: string;
    }>();
    expectTypeOf<Route<"/unregistered">["params"]>().toBeAny();
    expectTypeOf<Route<"/unregistered">["search"]>().toBeAny();
    expectTypeOf<
      RouteOf<{ readonly routes: readonly ["/another/:id"] }>["params"]
    >().toEqualTypeOf<{ readonly id: string }>();
  });

  it("types registered paths while allowing addresses known only at runtime", () => {
    const check = (router: Router, savedUrl: string) => {
      href("/users/:id?", { id: 7 });
      router.navigate("/users/:id?", { params: { id: 7 }, replace: true });
      router.navigate("/users/:id?", { params: {} });
      router.isCurrent("/users/:id?", { params: { id: 7 } });
      router.navigate("/dashboard", { query: { range: "week" } });
      href("/dashboard", undefined, { query: { range: "day" } });
      router.navigate(savedUrl);
      router.isCurrent(savedUrl);
      href(savedUrl);
      router.navigate("/unknown", { params: { arbitrary: { value: true } } });

      // @ts-expect-error a registered route's id is a string or number
      href("/users/:id?", { id: true });
      // @ts-expect-error a registered route's id is a string or number
      router.navigate("/users/:id?", { params: { id: true } });
      // @ts-expect-error a path template needs its params object
      router.navigate("/users/:id?");
      // @ts-expect-error a registered route's id is a string or number
      router.isCurrent("/users/:id?", { params: { id: true } });
      // @ts-expect-error the dashboard schema does not accept this range
      router.navigate("/dashboard", { query: { range: "year" } });
      // @ts-expect-error the dashboard schema does not accept this range
      href("/dashboard", undefined, { query: { range: "year" } });
      // @ts-expect-error the dashboard schema has no other search fields
      router.navigate("/dashboard", { query: { typo: "week" } });
      // @ts-expect-error the dashboard schema has no other search fields
      href("/dashboard", undefined, { query: { typo: "week" } });
    };
    expectTypeOf(check).toBeFunction();
  });
});
