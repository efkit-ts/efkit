import { Clock, Context, Effect, Schema, Scope } from "effect";
import { Persistence } from "effect/persistence";
import type { CacheAdapter } from "../types/cache.js";
import type { makeGate } from "./gate.js";
import { CachePersistenceError } from "./persistence-error.js";

export function wrapPersistence(
  adapter: CacheAdapter,
  scope: Scope.Scope,
  clock: Clock.Clock,
  gate: ReturnType<typeof makeGate>,
): Persistence.Persistence["Service"] {
  const context = Context.make(Scope.Scope, scope).pipe(Context.add(Clock.Clock, clock));
  const stable = Context.make(Clock.Clock, clock);
  const failure = (operation: "read" | "write" | "invalidate", cause: unknown) => {
    let category: CachePersistenceError["operation"] = operation;
    if (Schema.isSchemaError(cause) && operation === "read") {
      category = "decode";
    } else if (Schema.isSchemaError(cause) && operation === "write") {
      category = "encode";
    }
    return Object.assign(
      new CachePersistenceError({ message: `Cache persistence ${category} failed`, cause }),
      { operation: category },
    );
  };
  const wrap = <A, E, R>(
    operation: "read" | "write" | "invalidate",
    run: () => Effect.Effect<A, E, R>,
  ): Effect.Effect<A, CachePersistenceError, R> =>
    Effect.flatMap(
      Effect.try({ try: run, catch: (cause) => failure(operation, cause) }),
      (effect) =>
        Effect.isEffect(effect)
          ? Effect.mapError(effect, (cause) => failure(operation, cause))
          : Effect.fail(
              failure(operation, new TypeError("Cache store operation must return an Effect")),
            ),
    );
  // PersistedCache's request schemas require no services; detached work needs only the stable clock.
  const mutate = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    gate.mutation(effect, stable as Context.Context<R>);

  return {
    make: (options) =>
      Effect.map(Effect.setContext(adapter.persistence.make(options), context), (store) => ({
        ...store,
        get: (key) => wrap("read", () => store.get(key)),
        set: (key, value) => mutate(wrap("write", () => store.set(key, value))),
        remove: (key) => mutate(wrap("invalidate", () => store.remove(key))),
      })),
  };
}
