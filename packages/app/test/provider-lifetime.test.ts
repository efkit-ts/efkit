import type { ApplicationHookContext, LazyOptions, Token } from "@efkit/core/contracts";
import {
  createToken,
  DIContainer,
  invoke,
  OperationScope,
  Module,
  serviceKey,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Context, Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { bootstrap } from "../src/host.js";
import { serviceFacts } from "./support/service-facts.js";

const awaitResolve = <T>(container: DIContainer, token: Token<T>) =>
  Effect.runPromise(container.resolve(token));

describe("provider lifetimes", () => {
  it("rejects value, Layer and Effect-key providers that declare a scoped lifetime", async () => {
    const X = createToken<{ readonly n: number }>("x");
    @Module()
    @UseLayer({ token: X, use: { n: 1 }, lifetime: "request" })
    class Value {}
    await expect(bootstrap(Value)).rejects.toThrow("value and Layer providers are singletons");
    @Module()
    @UseLayer({ token: X, useLayer: Layer.empty, lifetime: "request" } as never)
    class Layered {}
    await expect(bootstrap(Layered)).rejects.toThrow("value and Layer providers are singletons");
    class Keyed extends Context.Service<Keyed, { readonly n: number }>()("keyed") {}
    @Module()
    @UseLayer({ token: Keyed, use: { n: 1 }, lifetime: "transient" })
    class EffectKey {}
    await expect(bootstrap(EffectKey)).rejects.toThrow(
      "Effect service key providers are singletons",
    );
  });

  it("rejects an unknown lifetime and a scoped module class", async () => {
    const X = createToken<{ readonly n: number }>("x");
    @Module()
    @UseLayer({ token: X, use: { n: 1 }, lifetime: "forever" as never })
    class Unknown {}
    await expect(bootstrap(Unknown)).rejects.toThrow('lifetime must be "singleton"');
    @Module()
    @UseModule(Unknown)
    @UseLayer({ token: Unknown, use: Unknown, lifetime: "request" })
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow(/must be a singleton|cannot access provider/);
  });

  it("rejects a singleton factory that captures a request value", async () => {
    const Work = createToken<{ readonly done: boolean }>("work");
    const Holder = createToken<unknown>("holder");
    @Module()
    @UseLayer({
      token: Holder,
      *use() {
        return yield* serviceKey(Work);
      },
    })
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        return { done: true };
      },
    })
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("cannot inject request provider");
  });

  it("rejects a scoped dynamic provider", async () => {
    const X = createToken<{ readonly n: number }>("x");
    const observed: unknown[] = [];
    @Module()
    class Root {
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        return Effect.gen(function* () {
          const rejected = yield* Effect.exit(
            container.register({ token: X, use: X, lifetime: "transient" } as never),
          );
          observed.push(Exit.isFailure(rejected) ? String(rejected.cause) : "registered");
        });
      }
    }
    const app = await bootstrap(Root);
    try {
      expect(observed).toEqual([expect.stringContaining("must be a singleton")]);
    } finally {
      await app.shutdown();
    }
  });

  it("rejects a singleton method that reads a request provider outside an operation", async () => {
    class Work {
      readonly done = true;
    }
    class Orders {
      *work() {
        return yield* serviceKey(Work, this);
      }
    }
    serviceFacts(Orders, Work);
    @Module()
    @UseLayer({ token: Work, use: Work, lifetime: "request" })
    @UseLayer(Orders)
    class Root {}
    const app = await bootstrap(Root);
    try {
      await expect(Effect.runPromise(invoke(() => app.get(Orders).work()))).rejects.toThrow(
        "needs an active operation",
      );
    } finally {
      await app.shutdown();
    }
  });

  it("rejects a configuration factory that reads a request provider before startup", async () => {
    const Work = createToken<{ readonly done: boolean }>("work");
    const Unrelated = createToken<number>("unrelated");
    let acquired = 0;
    @Module()
    class Target {
      static configure(options: LazyOptions<{ readonly work: unknown }>) {
        return { module: Target, options };
      }
    }
    @Module()
    @UseModule(
      Target.configure(function* () {
        return { work: yield* serviceKey(Work) };
      }),
    )
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        return { done: true };
      },
    })
    @UseLayer({
      token: Unrelated,
      *use() {
        acquired++;
        return 1;
      },
    })
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("before startup");
    expect(acquired).toBe(0);
  });
});

describe("transient providers", () => {
  it("builds a new value on every read through a class method", async () => {
    let constructed = 0;
    class Draft {
      readonly id = ++constructed;
    }
    class Orders {
      *twice() {
        const first = yield* serviceKey(Draft, this);
        const second = yield* serviceKey(Draft, this);
        return [first, second] as const;
      }
    }
    serviceFacts(Orders, Draft);
    @Module()
    @UseLayer({ token: Draft, use: Draft, lifetime: "transient" })
    @UseLayer(Orders)
    class Root {}
    const app = await bootstrap(Root);
    try {
      const [first, second] = await Effect.runPromise(invoke(() => app.get(Orders).twice()));
      expect(first).not.toBe(second);
      expect(constructed).toBe(2);
      expect(() => app.get(Draft)).toThrow("has transient lifetime");
    } finally {
      await app.shutdown();
    }
  });

  it("reads a transient symbol token through a class method", async () => {
    let constructed = 0;
    const Draft = createToken<{ readonly id: number }>("draft");
    class Orders {
      *twice() {
        const first = yield* serviceKey(Draft, this);
        const second = yield* serviceKey(Draft, this);
        return [first.id, second.id] as const;
      }
    }
    Object.defineProperty(Orders, Symbol.for("efkit:service-dependencies"), {
      value: Object.freeze({ dependencies: () => [Draft] }),
    });
    @Module()
    @UseLayer({
      token: Draft,
      lifetime: "transient",
      *use() {
        return { id: ++constructed };
      },
    })
    @UseLayer(Orders)
    class Root {}
    const app = await bootstrap(Root);
    try {
      expect(await Effect.runPromise(invoke(() => app.get(Orders).twice()))).toEqual([1, 2]);
    } finally {
      await app.shutdown();
    }
  });

  it("resolves a transient factory per read through the container", async () => {
    let count = 0;
    const Counter = createToken<{ readonly n: number }>("counter");
    @Module()
    @UseLayer({
      token: Counter,
      lifetime: "transient",
      *use() {
        return { n: ++count };
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const container = app.get(DIContainer);
      const first = awaitResolve(container, Counter);
      const second = awaitResolve(container, Counter);
      const [a, b] = await Promise.all([first, second]);
      expect(a).not.toBe(b);
      expect([a.n, b.n]).toEqual(expect.arrayContaining([1, 2]));
    } finally {
      await app.shutdown();
    }
  });

  it("disposes a disposable transient with the caller's scope", async () => {
    const disposed: unknown[] = [];
    const Temp = createToken<{ readonly id: number }>("temp");
    let count = 0;
    @Module()
    @UseLayer({
      token: Temp,
      lifetime: "transient",
      dispose: (value) => {
        disposed.push(value.id);
      },
      *use() {
        return { id: ++count };
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const container = app.get(DIContainer);
      const ids = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const first = yield* container.resolve(Temp);
            const second = yield* container.resolve(Temp);
            expect(disposed).toEqual([]);
            return [first.id, second.id] as const;
          }),
        ),
      );
      expect(ids).toEqual([1, 2]);
      expect(disposed).toEqual([2, 1]);
      await expect(Effect.runPromise(container.resolve(Temp))).rejects.toThrow(
        "is a disposable transient provider",
      );
    } finally {
      await app.shutdown();
    }
  });

  it("releases a transient factory's resources with the scope that read it", async () => {
    const calls: string[] = [];
    const Resource = createToken<string>("resource");
    @Module()
    @UseLayer({
      token: Resource,
      lifetime: "transient",
      *use() {
        return yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
            return "resource";
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const container = app.get(DIContainer);
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            expect(yield* container.resolve(Resource)).toBe("resource");
            expect(calls).toEqual(["acquire"]);
          }),
        ),
      );
      expect(calls).toEqual(["acquire", "release"]);
    } finally {
      await app.shutdown();
    }
  });

  it("gives a transient class the singletons app.get returns", async () => {
    class Clock {
      now() {
        return "now";
      }
    }
    class Reader {
      *read() {
        return (yield* serviceKey(Clock, this)).now();
      }
    }
    serviceFacts(Reader, Clock);
    @Module()
    @UseLayer({ token: Reader, use: Reader, lifetime: "transient" })
    @UseLayer(Clock)
    class Root {}
    const app = await bootstrap(Root);
    try {
      const container = app.get(DIContainer);
      const reader = await Effect.runPromise(container.resolve(Reader));
      expect(await Effect.runPromise(invoke(() => reader.read()))).toBe("now");
      expect(reader).not.toBe(await Effect.runPromise(container.resolve(Reader)));
    } finally {
      await app.shutdown();
    }
  });

  it("rejects a transient class with a method dependency on another transient", async () => {
    const Work = createToken<() => string>("work");
    class Consumer {
      run() {
        return runWork(this);
      }
    }
    const runWork = methodDependency(
      Object.getOwnPropertyDescriptor(Consumer.prototype, "run")!.value,
      Work,
    );
    @Module()
    @UseLayer({
      token: Work,
      lifetime: "transient",
      *use() {
        return () => "work";
      },
    })
    @UseLayer({ token: Consumer, use: Consumer, lifetime: "transient" })
    class Root {}
    const app = await bootstrap(Root);
    try {
      await expect(Effect.runPromise(app.get(DIContainer).resolve(Consumer))).rejects.toThrow(
        "must be a singleton",
      );
    } finally {
      await app.shutdown();
    }
  });

  it("rejects a cycle between transient factories", async () => {
    const A = createToken<unknown>("A");
    const B = createToken<unknown>("B");
    @Module()
    @UseLayer({
      token: A,
      lifetime: "transient",
      *use() {
        return yield* serviceKey(B);
      },
    })
    @UseLayer({
      token: B,
      lifetime: "transient",
      *use() {
        return yield* serviceKey(A);
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const rejected = await Effect.runPromise(
        Effect.scoped(Effect.exit(app.get(DIContainer).resolve(A))),
      );
      expect(String(rejected)).toContain("Provider cycle:");
    } finally {
      await app.shutdown();
    }
  });

  it("rejects a dynamic singleton factory that reads a transient", async () => {
    const Temp = createToken<number>("temp");
    const Late = createToken<number>("late");
    @Module()
    @UseLayer({
      token: Temp,
      lifetime: "transient",
      *use() {
        return 1;
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const rejected = await Effect.runPromise(
        Effect.exit(
          app.get(DIContainer).register({
            token: Late,
            *use() {
              return yield* serviceKey(Temp);
            },
          }),
        ),
      );
      expect(String(rejected)).toContain("cannot inject transient provider");
    } finally {
      await app.shutdown();
    }
  });

  it("disposes a transient whose scope is interrupted right after acquisition", async () => {
    const calls: string[] = [];
    const acquired = Deferred.makeUnsafe<void>();
    const Slow = createToken<string>("slow");
    @Module()
    @UseLayer({
      token: Slow,
      lifetime: "transient",
      *use() {
        return yield* Effect.acquireRelease(
          Effect.sync(() => {
            Deferred.doneUnsafe(acquired, Exit.void);
            return "slow";
          }),
          () =>
            Effect.sync(() => {
              calls.push("release");
            }),
        );
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const container = app.get(DIContainer);
      const fiber = Effect.runFork(
        Effect.scoped(
          Effect.gen(function* () {
            yield* container.resolve(Slow);
            return yield* Effect.never;
          }),
        ),
      );
      await Effect.runPromise(Deferred.await(acquired));
      await Effect.runPromise(Fiber.interrupt(fiber));
      expect(calls).toEqual(["release"]);
    } finally {
      await app.shutdown();
    }
  });
});

describe("request providers", () => {
  const requestRoot = (use: () => Generator<unknown, { readonly id: number }, unknown>) => {
    const Work = createToken<{ readonly id: number }>("request-work");
    @Module()
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        return yield* use();
      },
    })
    class Root {}
    return { Work, Root };
  };

  it("resolves once per operation and once per operation again", async () => {
    let count = 0;
    const { Work, Root } = requestRoot(function* () {
      return { id: ++count };
    });
    const app = await bootstrap(Root);
    try {
      const operations = app.get(OperationScope);
      const container = app.get(DIContainer);
      const ids = await Effect.runPromise(
        operations.run(
          Effect.gen(function* () {
            const first = yield* container.resolve(Work);
            const second = yield* container.resolve(Work);
            return [first.id, second.id, first === second] as const;
          }),
        ),
      );
      expect(ids).toEqual([1, 1, true]);
      const next = await Effect.runPromise(operations.run(container.resolve(Work)));
      expect(next.id).toBe(2);
    } finally {
      await app.shutdown();
    }
  });

  it("shares one acquisition between concurrent first reads", async () => {
    let count = 0;
    const { Work, Root } = requestRoot(function* () {
      yield* Effect.sleep("10 millis");
      return { id: ++count };
    });
    const app = await bootstrap(Root);
    try {
      const operations = app.get(OperationScope);
      const container = app.get(DIContainer);
      const [first, second] = await Effect.runPromise(
        operations.run(
          Effect.all([container.resolve(Work), container.resolve(Work)], {
            concurrency: "unbounded",
          }),
        ),
      );
      expect(first).toBe(second);
      expect(count).toBe(1);
    } finally {
      await app.shutdown();
    }
  });

  it("releases request values when the operation succeeds, fails or is interrupted", async () => {
    const disposed: number[] = [];
    let count = 0;
    const Work = createToken<{ readonly id: number }>("released-work");
    @Module()
    @UseLayer({
      token: Work,
      lifetime: "request",
      dispose: (value) => {
        disposed.push(value.id);
      },
      *use() {
        return { id: ++count };
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const operations = app.get(OperationScope);
      const container = app.get(DIContainer);
      await Effect.runPromise(operations.run(container.resolve(Work)));
      expect(disposed).toEqual([1]);
      const failed = await Effect.runPromise(
        operations
          .run(
            Effect.gen(function* () {
              yield* container.resolve(Work);
              return yield* Effect.fail("failed");
            }),
          )
          .pipe(Effect.exit),
      );
      expect(Exit.isFailure(failed)).toBe(true);
      expect(disposed).toEqual([1, 2]);
      const entered = Deferred.makeUnsafe<void>();
      const fiber = Effect.runFork(
        operations.run(
          Effect.gen(function* () {
            yield* container.resolve(Work);
            Deferred.doneUnsafe(entered, Exit.void);
            return yield* Effect.never;
          }),
        ),
      );
      await Effect.runPromise(Deferred.await(entered));
      await Effect.runPromise(Fiber.interrupt(fiber));
      expect(disposed).toEqual([1, 2, 3]);
    } finally {
      await app.shutdown();
    }
  });

  it("does not cache a failed acquisition", async () => {
    let fail = true;
    const { Work, Root } = requestRoot(function* () {
      if (fail) {
        fail = false;
        throw new Error("first attempt");
      }
      return { id: 1 };
    });
    const app = await bootstrap(Root);
    try {
      const operations = app.get(OperationScope);
      const container = app.get(DIContainer);
      const [first, second] = await Effect.runPromise(
        operations.run(
          Effect.all([Effect.exit(container.resolve(Work)), Effect.exit(container.resolve(Work))]),
        ),
      );
      expect(Exit.isFailure(first)).toBe(true);
      expect(Exit.isSuccess(second)).toBe(true);
    } finally {
      await app.shutdown();
    }
  });

  it("shares one request value between singleton methods in one operation", async () => {
    let count = 0;
    class Work {
      readonly id = ++count;
    }
    class Inventory {
      *reserve() {
        return (yield* serviceKey(Work, this)).id;
      }
      *peek() {
        return yield* serviceKey(Work, this);
      }
    }
    serviceFacts(Inventory, Work);
    @Module()
    @UseLayer({ token: Work, use: Work, lifetime: "request" })
    @UseLayer(Inventory)
    class Root {}
    const app = await bootstrap(Root);
    try {
      const operations = app.get(OperationScope);
      const inventory = app.get(Inventory);
      const [reserved, peeked] = await Effect.runPromise(
        operations.run(
          Effect.all([invoke(() => inventory.reserve()), invoke(() => inventory.peek())]),
        ),
      );
      expect(reserved).toBe(peeked.id);
      expect(count).toBe(1);
    } finally {
      await app.shutdown();
    }
  });

  it("gives each operation a new transient dependency", async () => {
    class Draft {}
    const Work = createToken<{ readonly draft: Draft }>("draft-work");
    @Module()
    @UseLayer({ token: Draft, use: Draft, lifetime: "transient" })
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        return { draft: yield* serviceKey(Draft) };
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const operations = app.get(OperationScope);
      const container = app.get(DIContainer);
      const first = await Effect.runPromise(operations.run(container.resolve(Work)));
      const second = await Effect.runPromise(operations.run(container.resolve(Work)));
      expect(first.draft).not.toBe(second.draft);
    } finally {
      await app.shutdown();
    }
  });

  it("returns the effect unchanged without request providers", async () => {
    @Module()
    class Root {}
    const app = await bootstrap(Root);
    try {
      const effect = Effect.succeed(1);
      expect(app.get(OperationScope).run(effect)).toBe(effect);
    } finally {
      await app.shutdown();
    }
  });

  it("rejects a cycle between request factories inside one operation", async () => {
    const A = createToken<unknown>("request-A");
    const B = createToken<unknown>("request-B");
    @Module()
    @UseLayer({
      token: A,
      lifetime: "request",
      *use() {
        return yield* serviceKey(B);
      },
    })
    @UseLayer({
      token: B,
      lifetime: "request",
      *use() {
        return yield* serviceKey(A);
      },
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const operations = app.get(OperationScope);
      const container = app.get(DIContainer);
      const rejected = await Effect.runPromise(
        operations.run(Effect.exit(container.resolve(A)).pipe(Effect.timeout("2 seconds"))),
      );
      expect(String(rejected)).toContain("Provider cycle:");
    } finally {
      await app.shutdown();
    }
  });
});
