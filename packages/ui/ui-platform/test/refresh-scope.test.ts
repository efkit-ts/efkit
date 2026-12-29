import * as Effect from "effect/Effect";
import { expect, it } from "vitest";
import { refreshScope } from "../src/lib/refresh-scope.js";
import { refresh } from "../src/lib/refresh.js";

it("marks the refresh scope of the call that asks, apart from concurrent calls", async () => {
  const call = (asks: boolean) => {
    const scope = { requested: false };
    return Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.sleep("5 millis");
        yield* Effect.promise(() => Promise.resolve());
        if (asks) {
          yield* Effect.sync(() => refresh());
        }
      }).pipe(Effect.provideService(refreshScope, scope)),
    ).then(() => scope.requested);
  };
  expect(await Promise.all([call(true), call(false), call(true), call(false)])).toEqual([
    true,
    false,
    true,
    false,
  ]);
});

it("throws when no action is running", () => {
  expect(() => refresh()).toThrow("refresh() is for a server action, called while it runs");
});
