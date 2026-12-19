import { Effect, Schema } from "effect";
import { Route } from "effect/ui";

/**
 * The dashboard's route, with the Schemas of its query: `range` is one of three values and
 * `day` when absent or not one of them, so the page never sees anything else.
 */
export const DashboardRoute = Route.union({
  Dashboard: Route.make("/dashboard", {
    search: {
      range: Schema.Literals(["day", "week", "month"]).pipe(
        Schema.withDecodingDefaultKey(Effect.succeed("day" as const)),
      ),
    },
  }),
});
