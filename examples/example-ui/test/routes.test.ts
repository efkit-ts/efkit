import type { RegisteredRoute } from "@efkit/ui-platform-ripple/router";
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
  });
});
