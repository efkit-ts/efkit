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
import { createApplication } from "../src/index.js";
import { serviceFacts } from "./support/service-facts.js";

describe("provider lifetimes", () => {
  it("rejects value, Layer and Effect-key providers that declare a scoped lifetime", async () => {
    const X = createToken<{ readonly n: number }>("x");
    @Module()
    @UseLayer({ token: X, use: { n: 1 }, lifetime: "request" })
    class Value {}
    await expect(Effect.runPromise(createApplication(Value))).rejects.toThrow(
      "value and Layer providers are singletons",
    );
    @Module()
    @UseLayer({ token: X, useLayer: Layer.empty, lifetime: "request" } as never)
    class Layered {}
    await expect(Effect.runPromise(createApplication(Layered))).rejects.toThrow(
      "value and Layer providers are singletons",
    );
    class Keyed extends Context.Service<Keyed, { readonly n: number }>()("keyed") {}
    @Module()
    @UseLayer({ token: Keyed, use: { n: 1 }, lifetime: "transient" })
    class EffectKey {}
    await expect(Effect.runPromise(createApplication(EffectKey))).rejects.toThrow(
      "Effect service key providers are singletons",
    );
  });

  it("rejects an unknown lifetime and a scoped module class", async () => {
    const X = createToken<{ readonly n: number }>("x");
    @Module()
    @UseLayer({ token: X, use: { n: 1 }, lifetime: "forever" as never })
    class Unknown {}
    await expect(Effect.runPromise(createApplication(Unknown))).rejects.toThrow(
      'lifetime must be "singleton"',
    );
    @Module()
    @UseModule(Unknown)
    @UseLayer({ token: Unknown, use: Unknown, lifetime: "request" })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      /must be a singleton|cannot access provider/,
    );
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
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "cannot inject request provider",
    );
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
    await Effect.runPromise(createApplication(Root));
    expect(observed).toEqual([expect.stringContaining("must be a singleton")]);
  });

  it("rejects a startup hook that reads a request provider before operations exist", async () => {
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
    class Root {
      *onStartupStart(_config: unknown, context: ApplicationHookContext) {
        const rejected = yield* Effect.exit(invoke(() => context.get(Orders).work()));
        expect(Exit.isFailure(rejected)).toBe(true);
        expect(String(rejected)).toContain("needs an active operation");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("runs each execute hook as one operation shared by its nested calls", async () => {
    let constructed = 0;
    class Work {
      readonly id = ++constructed;
    }
    class Inner {
      *work() {
        return yield* serviceKey(Work, this);
      }
    }
    class Orders {
      *work(inner: Inner) {
        const own = yield* serviceKey(Work, this);
        const nested = yield* invoke(() => inner.work());
        return [own.id, nested.id] as const;
      }
    }
    serviceFacts(Orders, Work);
    serviceFacts(Inner, Work);
    const shared: (readonly [number, number])[] = [];
    @Module()
    @UseLayer({ token: Work, use: Work, lifetime: "request" })
    @UseLayer(Orders)
    @UseLayer(Inner)
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const orders = context.get(Orders);
        const inner = context.get(Inner);
        shared.push(yield* invoke(() => orders.work(inner)));
        shared.push(yield* invoke(() => orders.work(inner)));
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(shared).toEqual([
      [1, 1],
      [1, 1],
    ]);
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
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("before startup");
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const [first, second] = yield* invoke(() => context.get(Orders).twice());
        expect(first).not.toBe(second);
        expect(constructed).toBe(2);
        expect(() => context.get(Draft)).toThrow("has transient lifetime");
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(yield* invoke(() => context.get(Orders).twice())).toEqual([1, 2]);
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        const [a, b] = yield* Effect.all([container.resolve(Counter), container.resolve(Counter)], {
          concurrency: "unbounded",
        });
        expect(a).not.toBe(b);
        expect([a.n, b.n]).toEqual(expect.arrayContaining([1, 2]));
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("disposes a disposable transient with the caller's scope", async () => {
    const disposed: unknown[] = [];
    const Temp = createToken<{ readonly id: number }>("temp");
    let count = 0;
    let provideContainer!: (container: DIContainer) => void;
    const ready = new Promise<DIContainer>((resolve) => {
      provideContainer = resolve;
    });
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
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
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        provideContainer(context.get(DIContainer));
        return wait;
      }
    }
    const app = Effect.runPromise(createApplication(Root));
    try {
      const container = await ready;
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
      release();
      await app;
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        yield* Effect.scoped(
          Effect.gen(function* () {
            expect(yield* container.resolve(Resource)).toBe("resource");
            expect(calls).toEqual(["acquire"]);
          }),
        );
        expect(calls).toEqual(["acquire", "release"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        const reader = yield* container.resolve(Reader);
        expect(yield* invoke(() => reader.read())).toBe("now");
        expect(reader).not.toBe(yield* container.resolve(Reader));
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const rejected = yield* Effect.exit(context.get(DIContainer).resolve(Consumer));
        expect(Exit.isFailure(rejected)).toBe(true);
        expect(String(rejected)).toContain("must be a singleton");
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const rejected = yield* Effect.scoped(Effect.exit(context.get(DIContainer).resolve(A)));
        expect(String(rejected)).toContain("Provider cycle:");
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const rejected = yield* Effect.exit(
          context.get(DIContainer).register({
            token: Late,
            *use() {
              return yield* serviceKey(Temp);
            },
          }),
        );
        expect(String(rejected)).toContain("cannot inject transient provider");
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        const fiber = yield* Effect.scoped(
          Effect.gen(function* () {
            yield* container.resolve(Slow);
            return yield* Effect.never;
          }),
        ).pipe(Effect.forkChild);
        yield* Deferred.await(acquired);
        yield* Fiber.interrupt(fiber);
        expect(calls).toEqual(["release"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});

describe("request providers", () => {
  const requestRoot = (
    use: () => Generator<unknown, { readonly id: number }, unknown>,
    execute: (
      context: ApplicationHookContext,
      work: Token<{ readonly id: number }>,
    ) => Effect.Effect<void, unknown>,
  ) => {
    const Work = createToken<{ readonly id: number }>("request-work");
    @Module()
    @UseLayer({
      token: Work,
      lifetime: "request",
      *use() {
        return yield* use();
      },
    })
    class Root {
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        return execute(context, Work);
      }
    }
    return { Work, Root };
  };

  it("resolves once per operation and once per operation again", async () => {
    let count = 0;
    const { Root } = requestRoot(
      function* () {
        return { id: ++count };
      },
      (context, Work) =>
        Effect.gen(function* () {
          const operations = context.get(OperationScope);
          const container = context.get(DIContainer);
          const ids = yield* operations.run(
            Effect.gen(function* () {
              const first = yield* container.resolve(Work);
              const second = yield* container.resolve(Work);
              return [first.id, second.id, first === second] as const;
            }),
          );
          expect(ids).toEqual([1, 1, true]);
          const next = yield* operations.run(container.resolve(Work));
          expect(next.id).toBe(2);
        }),
    );
    await Effect.runPromise(createApplication(Root));
  });

  it("shares one acquisition between concurrent first reads", async () => {
    let count = 0;
    const { Root } = requestRoot(
      function* () {
        yield* Effect.sleep("10 millis");
        return { id: ++count };
      },
      (context, Work) =>
        Effect.gen(function* () {
          const operations = context.get(OperationScope);
          const container = context.get(DIContainer);
          const [first, second] = yield* operations.run(
            Effect.all([container.resolve(Work), container.resolve(Work)], {
              concurrency: "unbounded",
            }),
          );
          expect(first).toBe(second);
          expect(count).toBe(1);
        }),
    );
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onStartupStart(_config: unknown, context: ApplicationHookContext) {
        const operations = context.get(OperationScope);
        const container = context.get(DIContainer);
        yield* operations.run(container.resolve(Work));
        expect(disposed).toEqual([1]);
        const failed = yield* operations
          .run(
            Effect.gen(function* () {
              yield* container.resolve(Work);
              return yield* Effect.fail("failed");
            }),
          )
          .pipe(Effect.exit);
        expect(Exit.isFailure(failed)).toBe(true);
        expect(disposed).toEqual([1, 2]);
        const entered = Deferred.makeUnsafe<void>();
        const fiber = yield* operations
          .run(
            Effect.gen(function* () {
              yield* container.resolve(Work);
              Deferred.doneUnsafe(entered, Exit.void);
              return yield* Effect.never;
            }),
          )
          .pipe(Effect.forkChild);
        yield* Deferred.await(entered);
        yield* Fiber.interrupt(fiber);
        expect(disposed).toEqual([1, 2, 3]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("does not cache a failed acquisition", async () => {
    let fail = true;
    const { Root } = requestRoot(
      function* () {
        if (fail) {
          fail = false;
          throw new Error("first attempt");
        }
        return { id: 1 };
      },
      (context, Work) =>
        Effect.gen(function* () {
          const operations = context.get(OperationScope);
          const container = context.get(DIContainer);
          const [first, second] = yield* operations.run(
            Effect.all([
              Effect.exit(container.resolve(Work)),
              Effect.exit(container.resolve(Work)),
            ]),
          );
          expect(Exit.isFailure(first)).toBe(true);
          expect(Exit.isSuccess(second)).toBe(true);
        }),
    );
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const operations = context.get(OperationScope);
        const inventory = context.get(Inventory);
        const [reserved, peeked] = yield* operations.run(
          Effect.all([invoke(() => inventory.reserve()), invoke(() => inventory.peek())]),
        );
        expect(reserved).toBe(peeked.id);
        expect(count).toBe(1);
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onStartupStart(_config: unknown, context: ApplicationHookContext) {
        const operations = context.get(OperationScope);
        const container = context.get(DIContainer);
        const first = yield* operations.run(container.resolve(Work));
        const second = yield* operations.run(container.resolve(Work));
        expect(first.draft).not.toBe(second.draft);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("returns the effect unchanged without request providers", async () => {
    @Module()
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const effect = Effect.succeed(1);
        expect(context.get(OperationScope).run(effect)).toBe(effect);
      }
    }
    await Effect.runPromise(createApplication(Root));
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
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const operations = context.get(OperationScope);
        const container = context.get(DIContainer);
        const rejected = yield* operations.run(
          Effect.exit(container.resolve(A)).pipe(Effect.timeout("2 seconds")),
        );
        expect(String(rejected)).toContain("Provider cycle:");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});
