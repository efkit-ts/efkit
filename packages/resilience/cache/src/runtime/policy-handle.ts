import { Clock, Context, Effect, Exit, Predicate, Schema, Scope } from "effect";
import { Persistable, PersistedCache, Persistence } from "effect/persistence";
import type { CacheAdapter, CacheConfiguration, CacheKind, CachePolicy } from "../types/cache.js";
import { CacheError } from "../errors/cache-error.js";
import { makeCodec } from "./codec.js";
import { makeGate } from "./gate.js";
import { CachePersistenceError } from "./persistence-error.js";
import { wrapPersistence } from "./wrap-persistence.js";

let nextLoaderId = 0;

export interface PolicyHandle<
  Args extends readonly unknown[],
  A,
  Kind extends CacheKind,
  E = never,
  R = never,
> extends CachePolicy<Args, A, Kind, E, R> {
  readonly getEffect: (
    args: Args,
    load: () => Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E | CacheError, R>;
  readonly getPromise: (args: Args, load: () => Promise<A>) => Effect.Effect<A, unknown>;
}

export const makePolicyHandle = Effect.fnUntraced(function* <
  Args extends readonly unknown[],
  A,
  Kind extends CacheKind,
  E = never,
  R = never,
>(options: {
  readonly adapter: CacheAdapter;
  readonly policy: CacheConfiguration<Args, A>;
  readonly kind: Kind;
}): Effect.fn.Return<PolicyHandle<Args, A, Kind, E, R>, CacheError, Scope.Scope> {
  const config = yield* Effect.try({
    try: () => {
      const policy = { ...options.policy };
      if (typeof policy.namespace !== "string" || !policy.namespace.trim()) {
        throw new TypeError("Invalid cache namespace");
      }
      if (!Number.isSafeInteger(policy.ttl) || policy.ttl <= 0) {
        throw new TypeError("Invalid cache TTL");
      }
      if (policy.localCapacity === null || policy.localTtl === null) {
        throw new TypeError("Invalid local cache settings");
      }
      const localCapacity = policy.localCapacity ?? 1000;
      const localTtl = policy.localTtl ?? 0;
      if (!Number.isSafeInteger(localCapacity) || localCapacity <= 0) {
        throw new TypeError("Invalid local cache capacity");
      }
      if (!Number.isInteger(localTtl) || localTtl < 0) {
        throw new TypeError("Invalid local cache TTL");
      }
      if (typeof policy.key !== "function" || !Schema.isSchema(policy.schema)) {
        throw new TypeError("Invalid cache policy");
      }
      if (options.kind !== "effect" && options.kind !== "promise") {
        throw new TypeError("Invalid cache kind");
      }
      return { policy: { ...policy, localCapacity, localTtl }, codec: makeCodec(policy.schema) };
    },
    catch: (cause) => new CacheError({ operation: "config", cause }),
  });
  const scope = yield* Effect.scope;
  const clock = yield* Clock.Clock;
  const gate = makeGate();
  const persistence = wrapPersistence(options.adapter, scope, clock, gate);
  const construction = Context.make(Persistence.Persistence, persistence).pipe(
    Context.add(Scope.Scope, scope),
  );
  const stable = Context.make(Clock.Clock, clock);
  class Loader extends Context.Service<Loader, () => Effect.Effect<string, unknown>>()(
    `@efkit/cache/loader/${nextLoaderId++}`,
  ) {}
  class Request extends Persistable.Class<{ payload: { readonly key: string } }>()(
    "@efkit/cache/request",
    { primaryKey: ({ key }) => key, success: Schema.String, error: Schema.Unknown },
  ) {}
  const persisted = yield* Effect.setContext(
    PersistedCache.make((_request: Request) => Effect.flatMap(Loader, (load) => load()), {
      storeId: config.policy.namespace,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? config.policy.ttl : 0),
      inMemoryTTL: (exit) => (Exit.isSuccess(exit) ? config.policy.localTtl : 0),
      inMemoryCapacity: config.policy.localCapacity,
      requireServicesAt: "lookup",
    }),
    construction,
  );
  yield* Scope.addFinalizer(scope, gate.close);

  const request = (args: Args) =>
    Effect.try({
      try: () => {
        const parts = config.policy.key(...args);
        if (
          !Array.isArray(parts) ||
          parts.length === 0 ||
          !parts.every((part) => typeof part === "string")
        ) {
          throw new TypeError("Cache key must be a non-empty array of strings");
        }
        return Object.freeze(new Request({ key: JSON.stringify(parts) }));
      },
      catch: (cause) => new CacheError({ operation: "key", cause }),
    });
  const storageError = (error: unknown) =>
    error instanceof CachePersistenceError
      ? new CacheError({ operation: error.operation, cause: error.cause })
      : error;
  const get = <E2, R2>(args: Args, load: () => Effect.Effect<A, E2, R2>) =>
    gate.call(
      Effect.flatMap(request(args), (key) =>
        Effect.contextWith((caller: Context.Context<R2>) => {
          const loader = () =>
            Effect.setContext(Effect.flatMap(Effect.suspend(load), config.codec.encode), caller);
          const lookup = Context.add(stable, Loader, loader);
          return Effect.flatMap(
            Effect.mapError(Effect.setContext(persisted.get(key), lookup), storageError),
            config.codec.decode,
          );
        }),
      ),
    ) as Effect.Effect<A, E2 | CacheError, R2>;
  const invalidate = (...args: Args) =>
    gate.call(
      Effect.flatMap(request(args), (key) =>
        Effect.mapError(
          Effect.setContext(persisted.invalidate(key), stable),
          (error) => storageError(error) as CacheError,
        ),
      ),
    );

  return {
    kind: options.kind,
    getEffect: (args: Args, load: () => Effect.Effect<A, E, R>) =>
      get<E, R>(args, () => {
        const result = load();
        if (Predicate.isPromise(result)) {
          void gate.track(result);
        }
        return Effect.isEffect(result)
          ? result
          : Effect.die(new TypeError("Cache loader must return an Effect"));
      }),
    getPromise: (args: Args, load: () => Promise<A>) => get(args, () => gate.promise(load)),
    invalidate,
  };
});
