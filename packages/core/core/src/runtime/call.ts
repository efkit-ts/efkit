import * as Effect from "effect/Effect";

export function call(thunk: () => unknown): Effect.Effect<unknown, unknown> {
  return Effect.suspend(() => {
    try {
      const value = thunk();
      if (value instanceof Promise) {
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        return Effect.tryPromise({ try: () => Promise.resolve(value), catch: (error) => error });
      }
      if (value !== null && (typeof value === "object" || typeof value === "function")) {
        const then: unknown = Reflect.get(value, "then");
        if (typeof then === "function") {
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          return Effect.tryPromise({
            // Use the captured method without reading the accessor again.
            try: () =>
              Promise.resolve().then(
                () =>
                  new Promise<unknown>((resolve, reject) => {
                    Reflect.apply(then, value, [resolve, reject]);
                  }),
              ),
            catch: (error) => error,
          });
        }
      }
      return Effect.succeed(value);
    } catch (error) {
      return Effect.fail(error);
    }
  });
}
