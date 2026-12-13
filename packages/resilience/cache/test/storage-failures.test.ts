import { it } from "@effect/vitest";
import { Context, Effect, Layer, Schema } from "effect";
import { Persistence } from "effect/persistence";
import { expect } from "vitest";
import type { CacheAdapter } from "../src/index.js";
import { memoryBacking } from "../src/adapters/memory-backing.js";
import { cache, CacheError } from "../src/index.js";

it.effect("wraps synchronous store throws with their original causes", () =>
  Effect.gen(function* () {
    const backing = yield* memoryBacking(4);
    const services = yield* Layer.build(
      Persistence.layer.pipe(Layer.provide(Layer.succeed(Persistence.BackingPersistence)(backing))),
    );

    const real = Context.get(services, Persistence.Persistence);
    const failure = new Error("storage threw");
    let failing: "read" | "write" | "invalidate" = "read";
    const adapter: CacheAdapter = {
      persistence: {
        make: (options) =>
          Effect.map(real.make(options), (store) => ({
            ...store,
            get: (key) => {
              if (failing === "read") {
                throw failure;
              }
              return store.get(key);
            },
            set: (key, value) => {
              if (failing === "write") {
                throw failure;
              }
              return store.set(key, value);
            },
            remove: (key) => {
              if (failing === "invalidate") {
                throw failure;
              }
              return store.remove(key);
            },
          })),
      },
    };
    const handle = yield* cache({
      adapter,
      policy: { namespace: "sync-errors", ttl: 100, key: () => ["x"], schema: Schema.String },
      load: () => Effect.succeed("value"),
    });
    for (const operation of ["read", "write", "invalidate"] as const) {
      failing = operation;
      const effect = operation === "invalidate" ? handle.invalidate() : handle.get();
      const error = yield* Effect.flip(effect);
      expect(error).toBeInstanceOf(CacheError);
      expect(error).toMatchObject({ operation, cause: failure });
    }
  }),
);

it.effect("rejects a store operation that does not return an Effect", () =>
  Effect.gen(function* () {
    const backing = yield* memoryBacking(1);
    const services = yield* Layer.build(
      Persistence.layer.pipe(Layer.provide(Layer.succeed(Persistence.BackingPersistence)(backing))),
    );
    const real = Context.get(services, Persistence.Persistence);
    const adapter: CacheAdapter = {
      persistence: {
        make: (options) =>
          Effect.map(real.make(options), (store) => ({ ...store, get: () => undefined as never })),
      },
    };
    const handle = yield* cache({
      adapter,
      policy: { namespace: "invalid-store", ttl: 100, key: () => ["x"], schema: Schema.String },
      load: () => Effect.succeed("value"),
    });
    const error = yield* Effect.flip(handle.get());
    expect(error).toMatchObject({ operation: "read", cause: expect.any(TypeError) });
  }),
);
