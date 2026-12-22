import type { RouteOptions } from "@efkit/ui-platform/router";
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

  it("takes a route, an address or a route constructor to move to or compare", () => {
    const People = EffectRoute.union({ Person: Dashboard });
    // Only the types are under test: the calls are checked, not run.
    const check = (router: ReturnType<typeof useRouter>) => {
      void router.navigate(href("/users/:id", { id: 7 }));
      void router.navigate(People.Person, { params: { id: 7 } }, { replace: true });
      router.isCurrent(href("/users"));
      router.isCurrent(People.routes.Person);
      void router.navigate("/users/7");
      // @ts-expect-error the argument is what the route's Schemas take: `id` is a string to decode
      void router.navigate(People.Person, { params: { id: {} } });
      router.isCurrent("/users");
      router.isCurrent("/users", { exact: true });
      router.isCurrent(href("/users"), { exact: true });
      router.isCurrent(People.routes.Person, { exact: true });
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

  it("uses encoded schema values and requires a required search field", () => {
    const Order = EffectRoute.make("/orders/:id", {
      params: { id: Schema.NumberFromString },
      search: { status: Schema.Literals(["open", "closed"]) },
    });
    type Options = RouteOptions<"/orders/:id", { readonly routes: readonly [typeof Order] }>;
    const check = () => {
      const valid: Options = { params: { id: "7" }, query: { status: "open" } };
      // @ts-expect-error encoded ids are strings
      const wrongId: Options = { params: { id: 7 }, query: { status: "open" } };
      // @ts-expect-error the search field is required
      const missingQuery: Options = { params: { id: "7" } };
      // @ts-expect-error search values come from the schema
      const wrongQuery: Options = { params: { id: "7" }, query: { status: "other" } };
      return [valid, wrongId, missingQuery, wrongQuery];
    };
    expectTypeOf(check).toBeFunction();
  });
});
