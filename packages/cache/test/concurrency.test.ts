import { it } from "@effect/vitest";
import { Context, Deferred, Effect, Fiber, Layer, Schema } from "effect";
import { Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import type { CacheAdapter } from "../src/index.js";
import { memoryBacking } from "../src/adapters/memory-backing.js";
import { cache } from "../src/index.js";

const adapter = Effect.gen(function* () {
  const backing = yield* memoryBacking(10);
  const services = yield* Layer.build(
    Persistence.layer.pipe(Layer.provide(Layer.succeed(Persistence.BackingPersistence)(backing))),
  );
  return { persistence: Context.get(services, Persistence.Persistence) } satisfies CacheAdapter;
});

it.effect("round-trips transformed schema values without sharing object identity", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    let loads = 0;
    const handle = yield* cache({
      adapter: store,
      policy: {
        namespace: "transformed",
        ttl: 1000,
        key: () => ["x"],
        schema: Schema.Struct({ at: Schema.DateFromString, amount: Schema.BigIntFromString }),
      },
      load: () =>
        Effect.sync(() => {
          loads++;
          return { at: new Date("2026-01-01T00:00:00.000Z"), amount: 42n };
        }),
    });
    const first = yield* handle.get();
    expect(first.at.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(first.amount).toBe(42n);
    first.at.setUTCFullYear(2000);
    const second = yield* handle.get();
    expect(second.at.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(second.amount).toBe(42n);
    expect(loads).toBe(1);
  }),
);

it.effect("bounds L1 independently and expires both cache tiers on the acquisition clock", () =>
  Effect.gen(function* () {
    const base = yield* adapter;
    let reads = 0;
    let loads = 0;
    const tracked: CacheAdapter = {
      persistence: {
        make: (options) =>
          Effect.map(base.persistence.make(options), (store) => ({
            ...store,
            get: (key) =>
              Effect.sync(() => {
                reads++;
              }).pipe(Effect.andThen(store.get(key))),
          })),
      },
    };
    const handle = yield* cache({
      adapter: tracked,
      policy: {
        namespace: "capacity",
        ttl: 1000,
        localCapacity: 1,
        localTtl: 100,
        key: (id: string) => [id],
        schema: Schema.String,
      },
      load: (id: string) =>
        Effect.sync(() => {
          loads++;
          return id;
        }),
    });
    expect(yield* handle.get("a")).toBe("a");
    const context = yield* Effect.context<never>();
    expect(
      [...context.mapUnsafe.keys()].some((key) => key.startsWith("@effex/cache/loader/")),
    ).toBe(false);
    expect(yield* handle.get("a")).toBe("a");
    expect([reads, loads]).toEqual([1, 1]);
    expect(yield* handle.get("b")).toBe("b");
    expect(yield* handle.get("a")).toBe("a");
    expect([reads, loads]).toEqual([3, 2]);
    yield* TestClock.adjust("100 millis");
    expect(yield* handle.get("a")).toBe("a");
    expect([reads, loads]).toEqual([4, 2]);
    yield* TestClock.adjust("900 millis");
    expect(yield* handle.get("a")).toBe("a");
    expect([reads, loads]).toEqual([5, 3]);
  }),
);

it.effect("allows another load after a pending entry is evicted", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    const firstStarted = yield* Deferred.make<void>();
    const secondStarted = yield* Deferred.make<void>();
    const repeatStarted = yield* Deferred.make<void>();
    const firstReady = yield* Deferred.make<void>();
    const secondReady = yield* Deferred.make<void>();
    const calls: string[] = [];
    const handle = yield* cache({
      adapter: store,
      policy: {
        namespace: "pending-eviction",
        ttl: 1000,
        localCapacity: 1,
        localTtl: 1000,
        key: (id: string) => [id],
        schema: Schema.String,
      },
      load: (id: string) =>
        Effect.gen(function* () {
          calls.push(id);
          if (id === "b") {
            yield* Deferred.succeed(secondStarted, undefined);
            yield* Deferred.await(secondReady);
          } else if (calls.filter((value) => value === "a").length === 1) {
            yield* Deferred.succeed(firstStarted, undefined);
            yield* Deferred.await(firstReady);
          } else {
            yield* Deferred.succeed(repeatStarted, undefined);
          }
          return id;
        }),
    });
    const first = yield* Effect.forkChild(handle.get("a"));
    yield* Deferred.await(firstStarted);
    const second = yield* Effect.forkChild(handle.get("b"));
    yield* Deferred.await(secondStarted);
    const repeat = yield* Effect.forkChild(handle.get("a"));
    yield* Deferred.await(repeatStarted);
    expect(calls).toEqual(["a", "b", "a"]);
    yield* Deferred.succeed(firstReady, undefined);
    yield* Deferred.succeed(secondReady, undefined);
    expect(yield* Fiber.join(first)).toBe("a");
    expect(yield* Fiber.join(second)).toBe("b");
    expect(yield* Fiber.join(repeat)).toBe("a");
  }),
);

it.effect("shows remote invalidation can leave a retained local value", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    let value = "old";
    const policy = {
      namespace: "stale",
      ttl: 1000,
      localTtl: 100,
      key: (id: string) => [id],
      schema: Schema.String,
    };
    const first = yield* cache({ adapter: store, policy, load: () => Effect.sync(() => value) });
    const second = yield* cache({ adapter: store, policy, load: () => Effect.sync(() => value) });
    expect(yield* first.get("a")).toBe("old");
    expect(yield* second.get("a")).toBe("old");
    value = "new";
    yield* first.invalidate("a");
    expect(yield* second.get("a")).toBe("old");
    yield* TestClock.adjust("100 millis");
    expect(yield* second.get("a")).toBe("new");
  }),
);

it.effect("shows an in-flight load can repopulate after invalidation", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    const started = yield* Deferred.make<void>();
    const ready = yield* Deferred.make<void>();
    let calls = 0;
    const handle = yield* cache({
      adapter: store,
      policy: {
        namespace: "invalidation-race",
        ttl: 1000,
        key: () => ["x"],
        schema: Schema.String,
      },
      load: () =>
        Effect.gen(function* () {
          calls++;
          yield* Deferred.succeed(started, undefined);
          yield* Deferred.await(ready);
          return "old";
        }),
    });
    const first = yield* Effect.forkChild(handle.get());
    yield* Deferred.await(started);
    yield* handle.invalidate();
    yield* Deferred.succeed(ready, undefined);
    expect(yield* Fiber.join(first)).toBe("old");
    expect(yield* handle.get()).toBe("old");
    expect(calls).toBe(1);
  }),
);
