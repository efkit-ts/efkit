import { Effect, Schema } from "effect";
import { Route as EffectRoute } from "effect/ui";
import { describe, expectTypeOf, it } from "vitest";
import type { Route, RouteOf } from "../../src/router/index.js";
import { href, useRouter } from "../../src/router/index.js";

const Dashboard = EffectRoute.make("/dashboard/:id", {
  params: { id: Schema.NumberFromString },
  search: {
    range: Schema.Literals(["day", "week"]).pipe(
      Schema.withDecodingDefaultKey(Effect.succeed("day" as const)),
    ),
  },
});

describe("the route the router reports", () => {
  it("has the types the route's Schemas decode", () => {
    expectTypeOf<Route<typeof Dashboard>["params"]>().toEqualTypeOf<{ readonly id: number }>();
    expectTypeOf<Route<typeof Dashboard>["search"]>().toEqualTypeOf<{
      readonly range: "day" | "week";
    }>();
    expectTypeOf<ReturnType<typeof useRouter<typeof Dashboard>>["route"]>().toEqualTypeOf<
      Route<typeof Dashboard> | undefined
    >();
  });

  it("is strings and loose values for a route given as a path", () => {
    expectTypeOf<Route["params"]>().toEqualTypeOf<Readonly<Record<string, string>>>();
    expectTypeOf<Route["search"]>().toEqualTypeOf<Readonly<Record<string, unknown>>>();
  });

  it("takes a typed route to move to or to compare, and no loose string", () => {
    const People = EffectRoute.union({ Person: Dashboard });
    // Only the types are under test: the calls are checked, not run.
    const check = (router: ReturnType<typeof useRouter>) => {
      void router.navigate(href("/users/:id", { id: 7 }));
      void router.navigate(People.Person, { params: { id: 7 } }, { replace: true });
      router.isCurrent(href("/users"));
      router.isCurrent(People.routes.Person);
      // @ts-expect-error a loose string is not a route
      void router.navigate("/users/7");
      // @ts-expect-error the argument is what the route's Schemas take: `id` is a string to decode
      void router.navigate(People.Person, { params: { id: {} } });
      // @ts-expect-error a loose string is not a route
      router.isCurrent("/users");
    };
    expectTypeOf(check).toBeFunction();
  });

  it("is a union of the registered routes that narrows by path", () => {
    type Registry = { readonly routes: readonly ["/", "/users/:id", typeof Dashboard] };
    type Current = RouteOf<Registry>;
    expectTypeOf<Current["path"]>().toEqualTypeOf<"/" | "/users/:id" | "/dashboard/:id">();
    expectTypeOf<Extract<Current, { path: "/users/:id" }>["params"]>().toEqualTypeOf<{
      readonly id: string;
    }>();
    expectTypeOf<Extract<Current, { path: "/dashboard/:id" }>["params"]>().toEqualTypeOf<{
      readonly id: number;
    }>();
    expectTypeOf<Extract<Current, { path: "/dashboard/:id" }>["search"]>().toEqualTypeOf<{
      readonly range: "day" | "week";
    }>();
    // Nothing registered: any route, loosely.
    expectTypeOf<RouteOf<{}>>().toEqualTypeOf<Route>();
  });
});
