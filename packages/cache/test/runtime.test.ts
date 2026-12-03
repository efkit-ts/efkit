import { it } from "@effect/vitest";
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Effect,
  Equal,
  Exit,
  Fiber,
  Hash,
  Layer,
  Option,
  Schema,
  Scope,
  Tracer,
} from "effect";
import { Persistable, Persistence } from "effect/persistence";
import { TestClock } from "effect/testing";
import { expect, expectTypeOf, vi } from "vitest";
import type { CacheAdapter } from "../src/types/cache.js";
import { CacheError } from "../src/errors/cache-error.js";
import { cache } from "../src/runtime/cache.js";
import { makePolicyHandle } from "../src/runtime/policy-handle.js";

const adapter = Effect.map(Layer.build(Persistence.layerMemory), (context): CacheAdapter => ({
  persistence: Context.get(context, Persistence.Persistence),
}));

it.effect("caches JSON data with key isolation, fresh objects, invalidation and lazy expiry", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    let loads = 0;
    const handle = yield* cache({
      adapter: store,
      policy: {
        namespace: "users",
        ttl: 500,
        localTtl: 100,
        key: (a: string, b: string) => [a, b],
        schema: Schema.Struct({ id: Schema.String, count: Schema.Number }),
      },
      load: (a: string, b: string) => Effect.sync(() => ({ id: a + b, count: ++loads })),
    });
    const first = yield* handle.get("a:b", "c");
    Object.assign(first, { count: 999 });
    expect(yield* handle.get("a:b", "c")).toEqual({ id: "a:bc", count: 1 });
    expect(yield* handle.get("a", "b:c")).toEqual({ id: "ab:c", count: 2 });
    yield* TestClock.adjust(101);
    expect((yield* handle.get("a:b", "c")).count).toBe(1);
    yield* TestClock.adjust(400);
    expect((yield* handle.get("a:b", "c")).count).toBe(3);
    yield* handle.invalidate("a:b", "c");
    expect((yield* handle.get("a:b", "c")).count).toBe(4);
  }),
);

it.effect("reports invalid keys and non-round-tripping values before writing", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    let calls = 0;
    const invalidKey = yield* cache({
      adapter: store,
      policy: { namespace: "key", ttl: 100, key: () => [], schema: Schema.String },
      load: () =>
        Effect.sync(() => {
          calls++;
          return "value";
        }),
    });
    const keyExit = yield* Effect.exit(invalidKey.get());
    expect(
      Exit.isFailure(keyExit) && Option.getOrThrow(Cause.findErrorOption(keyExit.cause)),
    ).toMatchObject({ operation: "key" });
    expect(calls).toBe(0);
    const invalidValue = yield* cache({
      adapter: store,
      policy: {
        namespace: "undefined",
        ttl: 100,
        key: () => ["one"],
        schema: Schema.Struct({ value: Schema.optional(Schema.Unknown) }),
      },
      load: () =>
        Effect.sync(() => {
          calls++;
          return { value: undefined };
        }),
    });
    for (let i = 0; i < 2; i++) {
      const exit = yield* Effect.exit(invalidValue.get());
      expect(
        Exit.isFailure(exit) && Option.getOrThrow(Cause.findErrorOption(exit.cause)),
      ).toMatchObject({ operation: "encode" });
    }
    expect(calls).toBe(2);
    const lossless = yield* cache({
      adapter: store,
      policy: {
        namespace: "lossless",
        ttl: 100,
        key: () => ["one"],
        schema: Schema.Struct({ value: Schema.UndefinedOr(Schema.String) }),
      },
      load: () => Effect.succeed({ value: undefined }),
    });
    expect(yield* lossless.get()).toEqual({ value: undefined });
    expect(yield* lossless.get()).toEqual({ value: undefined });
  }),
);

it.effect("rejects null local settings, whitespace namespaces and unsafe TTLs", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    for (const invalid of [
      { localCapacity: null },
      { localTtl: null },
      { namespace: "  \t " },
      { ttl: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      const policy = {
        namespace: "valid",
        ttl: 100,
        key: () => ["x"],
        schema: Schema.String,
        ...invalid,
      };
      const exit = yield* Effect.exit(
        cache({
          adapter: store,
          policy: policy as unknown as Parameters<typeof cache>[0]["policy"],
          load: () => Effect.succeed("value"),
        }),
      );
      expect(
        Exit.isFailure(exit) && Option.getOrThrow(Cause.findErrorOption(exit.cause)),
      ).toMatchObject({
        operation: "config",
      });
    }
  }),
);

it.effect("reports a throwing custom Equal implementation as an encode failure", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    const failure = new Error("comparison failure");
    class Value extends Schema.Class<Value>("test/cache-equal")({ text: Schema.String }) {
      [Hash.symbol]() {
        return 1;
      }
      [Equal.symbol]() {
        throw failure;
      }
    }
    let loads = 0;
    const handle = yield* cache({
      adapter: store,
      policy: { namespace: "equal-throws", ttl: 100, key: () => ["x"], schema: Value },
      load: () =>
        Effect.sync(() => {
          loads++;
          return new Value({ text: "value" });
        }),
    });
    for (let i = 0; i < 2; i++) {
      const exit = yield* Effect.exit(handle.get());
      const error = Exit.isFailure(exit) && Option.getOrThrow(Cause.findErrorOption(exit.cause));
      expect(error).toMatchObject({ operation: "encode", cause: failure });
    }
    expect(loads).toBe(2);
  }),
);

it.effect("preserves loader error identity and never caches failures", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    const failure = new Persistence.PersistenceError({ message: "domain" });
    let calls = 0;
    const handle = yield* cache({
      adapter: store,
      policy: {
        namespace: "fail",
        ttl: 100,
        localTtl: 100,
        key: () => ["one"],
        schema: Schema.String,
      },
      load: () =>
        Effect.suspend(() => {
          calls++;
          return Effect.fail(failure);
        }),
    });
    for (let i = 0; i < 2; i++) {
      const exit = yield* Effect.exit(handle.get());
      expect(Exit.isFailure(exit) && Option.getOrThrow(Cause.findErrorOption(exit.cause))).toBe(
        failure,
      );
    }
    expect(calls).toBe(2);
    const defect = new Error("loader defect");
    const defective = yield* cache({
      adapter: store,
      policy: { namespace: "loader-defect", ttl: 100, key: () => ["x"], schema: Schema.String },
      load: () => Effect.die(defect),
    });
    const exit = yield* Effect.exit(defective.get());
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect);
  }),
);

it.effect(
  "wraps persistence read, write and invalidation errors without confusing loader errors",
  () =>
    Effect.gen(function* () {
      const real = yield* adapter;
      let failing: "read" | "write" | "invalidate" | undefined;
      const cause = new Persistence.PersistenceError({ message: "store failed" });
      const faulty: CacheAdapter = {
        persistence: {
          make: (options) =>
            Effect.map(real.persistence.make(options), (store) => ({
              ...store,
              get: (key) => (failing === "read" ? Effect.fail(cause) : store.get(key)),
              set: (key, value) =>
                failing === "write" ? Effect.fail(cause) : store.set(key, value),
              remove: (key) => (failing === "invalidate" ? Effect.fail(cause) : store.remove(key)),
            })),
        },
      };
      const handle = yield* cache({
        adapter: faulty,
        policy: {
          namespace: "errors",
          ttl: 1000,
          localTtl: 1000,
          key: (id: string) => [id],
          schema: Schema.String,
        },
        load: (id: string) => Effect.succeed(id),
      });
      for (const operation of ["read", "write"] as const) {
        failing = operation;
        const exit = yield* Effect.exit(handle.get(operation));
        expect(
          Exit.isFailure(exit) && Option.getOrThrow(Cause.findErrorOption(exit.cause)),
        ).toMatchObject({ operation, cause });
      }
      failing = undefined;
      expect(yield* handle.get("stored")).toBe("stored");
      failing = "invalidate";
      const invalidation = yield* Effect.exit(handle.invalidate("stored"));
      expect(
        Exit.isFailure(invalidation) &&
          Option.getOrThrow(Cause.findErrorOption(invalidation.cause)),
      ).toMatchObject({
        operation: "invalidate",
        cause,
      });
      failing = "read";
      expect(yield* handle.get("stored")).toBe("stored");
    }),
);

it.effect("does not turn a malformed persisted Exit or JSON text into a cache miss", () =>
  Effect.gen(function* () {
    let loads = 0;
    const raw = {
      make: () =>
        Effect.succeed({
          get: () => Effect.succeed({ _tag: "Success", value: 42 }),
          getMany: (keys: readonly [string, ...string[]]) =>
            Effect.succeed(keys.map(() => undefined) as [undefined, ...undefined[]]),
          set: () => Effect.void,
          setMany: () => Effect.void,
          remove: () => Effect.void,
          clear: Effect.void,
        }),
    };
    const layer = Persistence.layer.pipe(
      Layer.provide(Layer.succeed(Persistence.BackingPersistence, raw)),
    );
    const context = yield* Layer.build(layer);
    const malformed: CacheAdapter = { persistence: Context.get(context, Persistence.Persistence) };
    const badExit = yield* cache({
      adapter: malformed,
      policy: { namespace: "bad-exit", ttl: 100, key: () => ["x"], schema: Schema.String },
      load: () =>
        Effect.sync(() => {
          loads++;
          return "fallback";
        }),
    });
    const exit = yield* Effect.exit(badExit.get());
    const error = Exit.isFailure(exit) && Option.getOrThrow(Cause.findErrorOption(exit.cause));
    expect(error).toBeInstanceOf(CacheError);
    expect(error).toMatchObject({ operation: "decode" });
    expect(error && Schema.isSchemaError(error.cause)).toBe(true);
    expect(loads).toBe(0);

    const real = yield* adapter;
    class Request extends Persistable.Class<{ payload: { readonly key: string } }>()(
      "test/malformed",
      { primaryKey: ({ key }) => key, success: Schema.String, error: Schema.Unknown },
    ) {}
    const persisted = yield* real.persistence.make({ storeId: "bad-json" });
    yield* persisted.set(new Request({ key: JSON.stringify(["x"]) }), Exit.succeed("{broken"));
    const badJson = yield* cache({
      adapter: real,
      policy: { namespace: "bad-json", ttl: 100, key: () => ["x"], schema: Schema.String },
      load: () =>
        Effect.sync(() => {
          loads++;
          return "fallback";
        }),
    });
    const jsonExit = yield* Effect.exit(badJson.get());
    expect(
      Exit.isFailure(jsonExit) && Option.getOrThrow(Cause.findErrorOption(jsonExit.cause)),
    ).toMatchObject({ operation: "decode" });
    expect(loads).toBe(0);
  }),
);

it.effect("classifies persistence SchemaErrors separately from transport failures", () =>
  Effect.gen(function* () {
    const real = yield* adapter;
    const schemaError = yield* Effect.flip(
      Schema.decodeUnknownEffect(Schema.Number)("not-a-number"),
    );
    let operation: "read" | "write" = "read";
    const store: CacheAdapter = {
      persistence: {
        make: (options) =>
          Effect.map(real.persistence.make(options), (inner) => ({
            ...inner,
            get: (key) => (operation === "read" ? Effect.fail(schemaError) : inner.get(key)),
            set: (key, value) =>
              operation === "write" ? Effect.fail(schemaError) : inner.set(key, value),
          })),
      },
    };
    const handle = yield* cache({
      adapter: store,
      policy: {
        namespace: "schema-errors",
        ttl: 100,
        key: (key: string) => [key],
        schema: Schema.String,
      },
      load: (key: string) => Effect.succeed(key),
    });
    for (const [mode, category] of [
      ["read", "decode"],
      ["write", "encode"],
    ] as const) {
      operation = mode;
      const exit = yield* Effect.exit(handle.get(mode));
      expect(
        Exit.isFailure(exit) && Option.getOrThrow(Cause.findErrorOption(exit.cause)),
      ).toMatchObject({
        operation: category,
        cause: schemaError,
      });
    }
  }),
);

it.effect("coalesces by key using the first caller and cancels only after the last waiter", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    const Caller = Context.Service<string>("test/cache-caller");
    const ready = yield* Deferred.make<void>();
    const finish = yield* Deferred.make<string>();
    let calls = 0;
    let cancelled = 0;
    const handle = yield* makePolicyHandle<[string], string, "effect", never, string>({
      adapter: store,
      kind: "effect",
      policy: {
        namespace: "concurrency",
        ttl: 1000,
        localTtl: 1000,
        key: (key) => [key],
        schema: Schema.String,
      },
    });
    const load = () =>
      Effect.gen(function* () {
        calls++;
        const caller = yield* Caller;
        yield* Deferred.succeed(ready, undefined);
        yield* Deferred.await(finish);
        return caller;
      }).pipe(
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            cancelled++;
          }),
        ),
      );
    const a = yield* handle
      .getEffect(["same"], load)
      .pipe(Effect.provideService(Caller, "first"), Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(ready);
    const b = yield* handle
      .getEffect(["same"], load)
      .pipe(Effect.provideService(Caller, "second"), Effect.forkChild({ startImmediately: true }));
    yield* Effect.yieldNow;
    yield* Fiber.interrupt(a);
    expect(cancelled).toBe(0);
    yield* Deferred.succeed(finish, "done");
    expect(yield* Fiber.join(b)).toBe("first");
    expect(calls).toBe(1);
    expectTypeOf(handle.getEffect(["x"], load)).toEqualTypeOf<
      Effect.Effect<string, CacheError, string>
    >();

    const started = yield* Deferred.make<void>();
    const never = () =>
      Effect.gen(function* () {
        yield* Deferred.succeed(started, undefined);
        return yield* Effect.never;
      }).pipe(
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            cancelled++;
          }),
        ),
      );
    const x = yield* handle
      .getEffect(["other"], never)
      .pipe(Effect.provideService(Caller, "x"), Effect.forkChild({ startImmediately: true }));
    yield* Deferred.await(started);
    const y = yield* handle
      .getEffect(["other"], never)
      .pipe(Effect.provideService(Caller, "y"), Effect.forkChild({ startImmediately: true }));
    yield* Effect.yieldNow;
    yield* Fiber.interrupt(x);
    expect(cancelled).toBe(0);
    yield* Fiber.interrupt(y);
    expect(cancelled).toBe(1);
  }),
);

it.effect("uses the acquisition clock for both cache tiers even with different caller clocks", () =>
  Effect.gen(function* () {
    const store = yield* adapter;
    const acquisitionClock = yield* Clock.Clock;
    const scope = yield* Effect.scope;
    const clockA = yield* TestClock.make();
    const clockB = yield* TestClock.make();
    yield* clockA.adjust(1000000);
    let calls = 0;
    const handle = yield* cache({
      adapter: store,
      policy: {
        namespace: "clock",
        ttl: 1000,
        localTtl: 100,
        key: () => ["x"],
        schema: Schema.Number,
      },
      load: () => Effect.sync(() => ++calls),
    });
    expect(yield* handle.get().pipe(Effect.provideService(Clock.Clock, clockA))).toBe(1);
    yield* clockB.adjust(5000);
    expect(yield* handle.get().pipe(Effect.provideService(Clock.Clock, clockB))).toBe(1);
    yield* TestClock.adjust(101);
    expect(yield* handle.get().pipe(Effect.provideService(Clock.Clock, clockB))).toBe(1);
    yield* TestClock.adjust(900);
    expect(yield* handle.get().pipe(Effect.provideService(Clock.Clock, clockA))).toBe(2);
    expect(yield* Clock.Clock).toBe(acquisitionClock);
    expect(yield* Effect.scope).toBe(scope);
  }),
);

it("waits for interrupted underlying Promise settlement before scope cleanup", async () => {
  const scope = await Effect.runPromise(Scope.make());
  const context = await Effect.runPromise(Layer.buildWithScope(Persistence.layerMemory, scope));
  const store = { persistence: Context.get(context, Persistence.Persistence) };
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    release = resolve;
  });
  let settle!: (value: string) => void;
  const source = new Promise<string>((resolve) => {
    settle = resolve;
  });
  let adapterReleased = false;
  await Effect.runPromise(
    Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        adapterReleased = true;
      }),
    ),
  );
  const handle = await Effect.runPromise(
    makePolicyHandle({
      adapter: store,
      kind: "promise",
      policy: { namespace: "promise", ttl: 1000, key: () => ["x"], schema: Schema.String },
    }).pipe(Effect.provideService(Scope.Scope, scope)),
  );
  const fiber = Effect.runFork(
    handle.getPromise([], () => {
      release();
      return source;
    }),
  );
  await started;
  await Effect.runPromise(Fiber.interrupt(fiber));
  let closed = false;
  const closing = Effect.runPromise(Scope.close(scope, Exit.void)).then(() => {
    closed = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(closed).toBe(false);
  expect(adapterReleased).toBe(false);
  const rejected = await Effect.runPromiseExit(
    handle.getPromise([], () => Promise.resolve("late")),
  );
  expect(
    Exit.isFailure(rejected) && Option.getOrThrow(Cause.findErrorOption(rejected.cause)),
  ).toMatchObject({ operation: "acquire" });
  settle("done");
  await closing;
  expect(adapterReleased).toBe(true);
});

it.each(["read", "write"] as const)(
  "interrupts a pending %s caller and finalizes storage safely",
  async (operation) => {
    const scope = await Effect.runPromise(Scope.make());
    const context = await Effect.runPromise(Layer.buildWithScope(Persistence.layerMemory, scope));
    const real = Context.get(context, Persistence.Persistence);
    const unblock = Deferred.makeUnsafe<void>();
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let cleaned = false;
    let finalized = false;
    const wait = Effect.onInterrupt(
      Effect.andThen(Effect.sync(markStarted), Deferred.await(unblock)),
      () =>
        Effect.sync(() => {
          cleaned = true;
        }),
    ).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          finalized = true;
        }),
      ),
    );
    const store: CacheAdapter = {
      persistence: {
        make: (options) =>
          Effect.map(real.make(options), (inner) => ({
            ...inner,
            get: (key) =>
              operation === "read" ? Effect.andThen(wait, inner.get(key)) : inner.get(key),
            set: (key, value) =>
              operation === "write"
                ? Effect.andThen(wait, inner.set(key, value))
                : inner.set(key, value),
          })),
      },
    };
    const handle = await Effect.runPromise(
      cache({
        adapter: store,
        policy: {
          namespace: `cancel-${operation}`,
          ttl: 100,
          key: () => ["x"],
          schema: Schema.String,
        },
        load: () => Effect.succeed("value"),
      }).pipe(Effect.provideService(Scope.Scope, scope)),
    );
    const fiber = Effect.runFork(handle.get());
    await started;
    const interrupt = Effect.runPromise(Fiber.interrupt(fiber));
    const completed = await Promise.race([
      interrupt.then(() => true),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), 30)),
    ]);
    if (!completed) {
      await Effect.runPromise(Deferred.succeed(unblock, undefined));
    }
    await interrupt;
    const cleanedBeforeRelease = cleaned;
    const finalizedBeforeRelease = finalized;
    let closed = false;
    const closing = Effect.runPromise(Scope.close(scope, Exit.void)).then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const closedBeforeRelease = closed;
    await Effect.runPromise(Deferred.succeed(unblock, undefined));
    await closing;
    expect(completed).toBe(true);
    if (operation === "read") {
      expect(cleanedBeforeRelease).toBe(true);
      expect(finalizedBeforeRelease).toBe(true);
      expect(closedBeforeRelease).toBe(true);
    } else {
      expect(cleanedBeforeRelease).toBe(false);
      expect(finalizedBeforeRelease).toBe(false);
      expect(closedBeforeRelease).toBe(false);
      expect(cleaned).toBe(false);
      expect(finalized).toBe(true);
    }
  },
);

it.effect("preserves storage defects instead of converting them into CacheError", () =>
  Effect.gen(function* () {
    const real = yield* adapter;
    const defect = new Error("storage defect");
    let operation: "read" | "write" = "read";
    const store: CacheAdapter = {
      persistence: {
        make: (options) =>
          Effect.map(real.persistence.make(options), (inner) => ({
            ...inner,
            get: (key) => (operation === "read" ? Effect.die(defect) : inner.get(key)),
            set: (key, value) =>
              operation === "write" ? Effect.die(defect) : inner.set(key, value),
          })),
      },
    };
    const handle = yield* cache({
      adapter: store,
      policy: { namespace: "defect", ttl: 100, key: (key: string) => [key], schema: Schema.String },
      load: () => Effect.succeed("value"),
    });
    for (const mode of ["read", "write"] as const) {
      operation = mode;
      const exit = yield* Effect.exit(handle.get(mode));
      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect);
    }
  }),
);

it.effect(
  "preserves Promise rejection identity, retries failures and rejects the wrong result kind",
  () =>
    Effect.gen(function* () {
      const store = yield* adapter;
      const failure = { message: "domain" };
      let calls = 0;
      const handle = yield* makePolicyHandle({
        adapter: store,
        kind: "promise",
        policy: {
          namespace: "promise-errors",
          ttl: 100,
          localTtl: 100,
          key: () => ["x"],
          schema: Schema.String,
        },
      });
      for (let i = 0; i < 2; i++) {
        const exit = yield* Effect.exit(
          handle.getPromise([], () => {
            calls++;
            return Promise.reject(failure);
          }),
        );
        expect(Exit.isFailure(exit) && Option.getOrThrow(Cause.findErrorOption(exit.cause))).toBe(
          failure,
        );
      }
      expect(calls).toBe(2);
      const mismatch = yield* Effect.exit(
        handle.getPromise([], (() => Effect.succeed("wrong")) as unknown as () => Promise<string>),
      );
      expect(
        Exit.isFailure(mismatch) && Option.getOrThrow(Cause.findErrorOption(mismatch.cause)),
      ).toBeInstanceOf(TypeError);
    }),
);

it("tracks a mistakenly returned Promise even after reporting an Effect kind mismatch", async () => {
  const scope = await Effect.runPromise(Scope.make());
  const context = await Effect.runPromise(Layer.buildWithScope(Persistence.layerMemory, scope));
  let settle!: () => void;
  const source = new Promise<string>((resolve) => {
    settle = () => resolve("done");
  });
  const handle = await Effect.runPromise(
    makePolicyHandle({
      adapter: { persistence: Context.get(context, Persistence.Persistence) },
      kind: "effect",
      policy: { namespace: "wrong-kind", ttl: 100, key: () => ["x"], schema: Schema.String },
    }).pipe(Effect.provideService(Scope.Scope, scope)),
  );
  const exit = await Effect.runPromiseExit(
    handle.getEffect([], (() => source) as unknown as () => Effect.Effect<string>),
  );
  expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
  expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBeInstanceOf(TypeError);
  let closed = false;
  const closing = Effect.runPromise(Scope.close(scope, Exit.void)).then(() => {
    closed = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(closed).toBe(false);
  settle();
  await closing;
});

it("does not release the adapter before an interrupted asynchronous write settles", async () => {
  const scope = await Effect.runPromise(Scope.make());
  const context = await Effect.runPromise(Layer.buildWithScope(Persistence.layerMemory, scope));
  const real = Context.get(context, Persistence.Persistence);
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  let settle!: () => void;
  const pending = new Promise<void>((resolve) => {
    settle = resolve;
  });
  let markWritten!: () => void;
  const written = new Promise<void>((resolve) => {
    markWritten = resolve;
  });
  let released = false;
  let wroteAfterRelease = false;
  await Effect.runPromise(
    Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        released = true;
      }),
    ),
  );
  const delayed: CacheAdapter = {
    persistence: {
      make: (options) =>
        Effect.map(real.make(options), (store) => ({
          ...store,
          set: () =>
            Effect.tryPromise({
              try: () => {
                markStarted();
                return pending.then(() => {
                  wroteAfterRelease = released;
                  markWritten();
                });
              },
              catch: (cause) => new Persistence.PersistenceError({ message: "write", cause }),
            }),
        })),
    },
  };
  const handle = await Effect.runPromise(
    cache({
      adapter: delayed,
      policy: { namespace: "slow-write", ttl: 100, key: () => ["x"], schema: Schema.String },
      load: () => Effect.succeed("value"),
    }).pipe(Effect.provideService(Scope.Scope, scope)),
  );
  const fiber = Effect.runFork(handle.get());
  await started;
  const interrupt = Effect.runPromise(Fiber.interrupt(fiber));
  const closing = Effect.runPromise(Scope.close(scope, Exit.void));
  await Promise.race([closing, new Promise((resolve) => setTimeout(resolve, 30))]);
  settle();
  await interrupt;
  await closing;
  await written;
  expect(released).toBe(true);
  expect(wroteAfterRelease).toBe(false);
});

it("drains an interrupted asynchronous invalidation before adapter release", async () => {
  const scope = await Effect.runPromise(Scope.make());
  const context = await Effect.runPromise(Layer.buildWithScope(Persistence.layerMemory, scope));
  const real = Context.get(context, Persistence.Persistence);
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  let settle!: () => void;
  const pending = new Promise<void>((resolve) => {
    settle = resolve;
  });
  let released = false;
  let removedAfterRelease = false;
  await Effect.runPromise(
    Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        released = true;
      }),
    ),
  );
  const store: CacheAdapter = {
    persistence: {
      make: (options) =>
        Effect.map(real.make(options), (inner) => ({
          ...inner,
          remove: () =>
            Effect.tryPromise({
              try: () => {
                markStarted();
                return pending.then(() => {
                  removedAfterRelease = released;
                });
              },
              catch: (cause) => new Persistence.PersistenceError({ message: "remove", cause }),
            }),
        })),
    },
  };
  const handle = await Effect.runPromise(
    cache({
      adapter: store,
      policy: { namespace: "slow-remove", ttl: 100, key: () => ["x"], schema: Schema.String },
      load: () => Effect.succeed("value"),
    }).pipe(Effect.provideService(Scope.Scope, scope)),
  );
  const fiber = Effect.runFork(handle.invalidate());
  await started;
  const interrupt = Effect.runPromise(Fiber.interrupt(fiber));
  const closing = Effect.runPromise(Scope.close(scope, Exit.void));
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(released).toBe(false);
  settle();
  await interrupt;
  await closing;
  expect(released).toBe(true);
  expect(removedAfterRelease).toBe(false);
});

it.each(["write", "invalidate"] as const)(
  "logs an abandoned %s failure without exposing its cause",
  async (operation) => {
    const logger = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const scope = await Effect.runPromise(Scope.make());
      const context = await Effect.runPromise(Layer.buildWithScope(Persistence.layerMemory, scope));
      const real = Context.get(context, Persistence.Persistence);
      let markStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      let reject!: (error: Error) => void;
      const pending = new Promise<void>((_resolve, rejectPromise) => {
        reject = rejectPromise;
      });
      const failed = Effect.tryPromise({
        try: () => {
          markStarted();
          return pending;
        },
        catch: (cause) => new Persistence.PersistenceError({ message: "private payload", cause }),
      });
      const store: CacheAdapter = {
        persistence: {
          make: (options) =>
            Effect.map(real.make(options), (inner) => ({
              ...inner,
              set: (key, value) => (operation === "write" ? failed : inner.set(key, value)),
              remove: (key) => (operation === "invalidate" ? failed : inner.remove(key)),
            })),
        },
      };
      const handle = await Effect.runPromise(
        cache({
          adapter: store,
          policy: {
            namespace: `log-${operation}`,
            ttl: 100,
            key: () => ["x"],
            schema: Schema.String,
          },
          load: () => Effect.succeed("value"),
        }).pipe(Effect.provideService(Scope.Scope, scope)),
      );
      const fiber = Effect.runFork(operation === "write" ? handle.get() : handle.invalidate());
      await started;
      await Effect.runPromise(Fiber.interrupt(fiber));
      const closing = Effect.runPromise(Scope.close(scope, Exit.void));
      reject(new Error("secret cause"));
      await closing;
      const messages = logger.mock.calls.filter((args) =>
        args.includes("Cache mutation failed after its caller was interrupted"),
      );
      expect(messages).toHaveLength(1);
      expect(messages[0]).toHaveLength(2);
      expect(JSON.stringify(messages)).not.toContain("secret cause");
      expect(JSON.stringify(messages)).not.toContain("private payload");
    } finally {
      logger.mockRestore();
    }
  },
);

it.skipIf(typeof globalThis.gc !== "function")(
  "releases caller arguments while an interrupted detached write remains pending",
  async () => {
    const scope = await Effect.runPromise(Scope.make());
    const context = await Effect.runPromise(Layer.buildWithScope(Persistence.layerMemory, scope));
    const real = Context.get(context, Persistence.Persistence);
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let settle!: () => void;
    const pending = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const store: CacheAdapter = {
      persistence: {
        make: (options) =>
          Effect.map(real.make(options), (inner) => ({
            ...inner,
            set: () =>
              Effect.tryPromise({
                try: () => {
                  markStarted();
                  return pending;
                },
                catch: (cause) => new Persistence.PersistenceError({ message: "write", cause }),
              }),
          })),
      },
    };
    const handle = await Effect.runPromise(
      makePolicyHandle({
        adapter: store,
        kind: "effect",
        policy: {
          namespace: "detached-weak",
          ttl: 100,
          localTtl: 100,
          key: (arg: { id: string }) => [arg.id],
          schema: Schema.String,
        },
      }).pipe(Effect.provideService(Scope.Scope, scope)),
    );
    const refs = await (async () => {
      const argument = { id: "x", value: "private" };
      const tracer = Object.assign(Object.create(Tracer.nativeTracer) as Tracer.Tracer, {
        argument,
      });
      const loader = () => Effect.sync(() => argument.value);
      const fiber = Effect.runFork(
        handle.getEffect([argument], loader).pipe(Effect.withTracer(tracer)),
      );
      await started;
      await Effect.runPromise(Fiber.interrupt(fiber));
      return [new WeakRef(argument), new WeakRef(tracer), new WeakRef(loader)];
    })();
    for (let i = 0; i < 200; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      globalThis.gc?.();
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (refs.every((ref) => !ref.deref())) {
        break;
      }
    }
    for (const ref of refs) {
      expect(ref.deref()).toBeUndefined();
    }
    settle();
    await Effect.runPromise(Scope.close(scope, Exit.void));
  },
);

it.skipIf(typeof globalThis.gc !== "function")(
  "releases transient caller and acquisition context while retaining L1",
  async () => {
    const scope = await Effect.runPromise(Scope.make());
    const context = await Effect.runPromise(Layer.buildWithScope(Persistence.layerMemory, scope));
    const store = { persistence: Context.get(context, Persistence.Persistence) };
    const Acquisition = Context.Service<object>("test/cache-acquisition");
    const acquired = await (async () => {
      const transient = { acquisition: "transient" };
      const handle = await Effect.runPromise(
        makePolicyHandle({
          adapter: store,
          kind: "effect",
          policy: {
            namespace: "weak",
            ttl: 10000,
            localTtl: 10000,
            key: (arg: { id: string }) => [arg.id],
            schema: Schema.String,
          },
        }).pipe(
          Effect.provideService(Scope.Scope, scope),
          Effect.provideService(Acquisition, transient),
        ),
      );
      return { handle, reference: new WeakRef(transient) };
    })();
    const refs = await (async () => {
      const argument = { id: "one", value: "saved" };
      const tracer = Object.assign(Object.create(Tracer.nativeTracer) as Tracer.Tracer, {
        argument,
      });
      const loader = () => Effect.sync(() => argument.value);
      expect(
        await Effect.runPromise(
          acquired.handle.getEffect([argument], loader).pipe(Effect.withTracer(tracer)),
        ),
      ).toBe("saved");
      return [new WeakRef(argument), new WeakRef(tracer), new WeakRef(loader)];
    })();
    for (let i = 0; i < 200; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      globalThis.gc?.();
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (!acquired.reference.deref() && refs.every((ref) => !ref.deref())) {
        break;
      }
    }
    expect(acquired.reference.deref()).toBeUndefined();
    for (const ref of refs) {
      expect(ref.deref()).toBeUndefined();
    }
    expect(
      await Effect.runPromise(
        acquired.handle.getEffect([{ id: "one" }], () => Effect.succeed("miss")),
      ),
    ).toBe("saved");
    await Effect.runPromise(Scope.close(scope, Exit.void));
  },
);
