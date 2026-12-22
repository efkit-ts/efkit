import { Effect } from "effect";
import { expect, it } from "vitest";
import { refreshScope } from "../src/lib/refresh-scope.js";
import { refresh } from "../src/lib/refresh.js";

it("keeps each call's refresh scope across awaits and Effect boundaries, apart from concurrent calls", async () => {
  const call = (asks: boolean) => {
    const scope = { requested: false };
    const done = refreshScope.run(scope, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await Effect.runPromise(
        Effect.sleep("5 millis").pipe(
          Effect.andThen(Effect.promise(() => Promise.resolve())),
          Effect.andThen(Effect.sync(() => (asks ? refresh() : undefined))),
        ),
      );
    });
    return done.then(() => scope.requested);
  };
  expect(await Promise.all([call(true), call(false), call(true), call(false)])).toEqual([
    true,
    false,
    true,
    false,
  ]);
  expect(refreshScope.getStore()).toBeUndefined();
});
