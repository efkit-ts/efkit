import type { ApplicationHookContext } from "@efkit/core";
import { Module, serviceKey } from "@efkit/core";
import { DIContainer, ProviderModule, UseModule, UseLayer, createToken } from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Cause, Context, Deferred, Effect, Exit, Layer, Path } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import * as app from "../src/index.js";
import { createApplication } from "../src/index.js";

describe("class-root Effect compatibility", () => {
  it("exports only the application program and configuration from the package root", () => {
    expect(Object.keys(app).sort()).toEqual(["ApplicationConfig", "createApplication"]);
  });

  it("creates a lazy, reusable Effect with isolated instances and a definition snapshot", async () => {
    const calls: string[] = [];
    const instances: Root[] = [];
    const Later = createToken<string>("later");
    @Module()
    class Root {
      onStartupInit() {
        calls.push("init");
      }
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(() => context.get(Later)).toThrow("Missing provider");
        instances.push(context.get(Root));
      }
      onShutdownDispose() {
        calls.push("dispose");
      }
    }
    const application = createApplication(Root);
    expect(Effect.isEffect(application)).toBe(true);
    expect(calls).toEqual([]);
    UseLayer(Later, "late")(Root);
    await Promise.all([application, application].map((effect) => Effect.runPromise(effect)));
    expect(instances[0]).not.toBe(instances[1]);
    expect(calls.filter((call) => call === "init")).toHaveLength(2);
    expect(calls.filter((call) => call === "dispose")).toHaveLength(2);
  });

  it("can run a fully synchronous application and its cleanup with runSync", () => {
    const calls: string[] = [];
    @Module()
    class Root {
      onStartupInit() {
        return Effect.sync(() => calls.push("init"));
      }
      onShutdownStop() {
        return Effect.sync(() => calls.push("stop"));
      }
      onShutdownDispose() {
        return Effect.sync(() => calls.push("dispose"));
      }
    }
    Effect.runSync(createApplication(Root));
    expect(calls).toEqual(["init", "stop", "dispose"]);
  });

  it("composes with a real platform layer across providers, hooks and finalizers", async () => {
    const Value = createToken<string>("path");
    const calls: string[] = [];
    const record = (phase: string) =>
      Effect.gen(function* () {
        const path = yield* Path.Path;
        calls.push(`${phase}:${path.join("tmp", "efkit")}`);
      });
    @Module()
    @UseLayer({
      token: Value,
      *use() {
        return yield* Effect.acquireRelease(
          Effect.gen(function* () {
            const path = yield* Path.Path;
            calls.push("acquire");
            return path.join("tmp", "efkit");
          }),
          () => record("release"),
        );
      },
      dispose: () => record("provider:dispose"),
    })
    class Root {
      onStartupInit() {
        return record("init");
      }
      onStartupStart() {
        return Promise.resolve(record("start"));
      }
      onStartupReady() {
        return record("ready");
      }
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(context.get(Value)).toBe("tmp/efkit");
        expect(calls).toEqual(["init:tmp/efkit", "acquire", "start:tmp/efkit", "ready:tmp/efkit"]);
      }
      onShutdownStop() {
        return record("stop");
      }
      onShutdownDrain() {
        return record("drain");
      }
      onShutdownDispose() {
        return record("dispose");
      }
    }
    const program = createApplication<typeof Root, Path.Path>(Root);
    expectTypeOf(program).toEqualTypeOf<Effect.Effect<void, unknown, Path.Path>>();
    await Effect.runPromise(program.pipe(Effect.provide(Path.layer)));
    expect(calls.slice(4)).toEqual([
      "stop:tmp/efkit",
      "drain:tmp/efkit",
      "provider:dispose:tmp/efkit",
      "release:tmp/efkit",
      "dispose:tmp/efkit",
    ]);
  });

  it("retains application platform services for dynamic provider acquisition", async () => {
    const Value = createToken<string>("dynamic-path");
    @Module()
    @UseModule(ProviderModule)
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        yield* context.get(DIContainer).register({
          token: Value,
          *use() {
            return yield* Effect.map(Path.Path, (path) => path.join("tmp", "dynamic"));
          },
        });
        expect(context.get(Value)).toBe("tmp/dynamic");
      }
    }
    await Effect.runPromise(
      createApplication<typeof Root, Path.Path>(Root).pipe(Effect.provide(Path.layer)),
    );
  });

  it("hides managed ancestor keys from child Effects while retaining ambient services", async () => {
    const Secret = Context.Service<never, string>("test/private-ancestor");
    const Own = Context.Service<never, string>("test/child-service");
    const Ambient = Context.Service<never, string>("test/ambient-service");
    const Static = createToken<string | undefined>("static-ancestor-read");
    const Dynamic = createToken<{
      secret: string | undefined;
      own: string | undefined;
      ambient: string | undefined;
    }>("dynamic-ancestor-read");
    const observed: unknown[] = [];
    let parentAcquired = false;
    const read = Effect.contextWith((context: Context.Context<never>) =>
      Effect.succeed({
        secret: Context.getOrUndefined(context, Secret),
        own: Context.getOrUndefined(context, Own),
        ambient: Context.getOrUndefined(context, Ambient),
      }),
    );
    @Module()
    @UseLayer(Own, "own")
    class Child {
      onStartupInit(_config: unknown, context: ApplicationHookContext) {
        context.useLayer({
          token: Static,
          *use() {
            return (yield* read).secret;
          },
        });
      }
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        return Effect.gen(function* () {
          expect(parentAcquired).toBe(true);
          observed.push(yield* read);
          yield* context.get(DIContainer).register({
            token: Dynamic,
            *use() {
              return yield* read;
            },
          });
        }).pipe(Effect.provideService(Ambient, "request"));
      }
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(context.get(Static)).toBeUndefined();
        expect(context.get(Dynamic)).toEqual({ secret: undefined, own: "own", ambient: "request" });
        expect(observed).toEqual([{ secret: undefined, own: "own", ambient: "request" }]);
      }
    }
    @Module()
    @UseModule(Child)
    @UseLayer({
      token: Secret,
      *use() {
        parentAcquired = true;
        return "parent";
      },
    })
    class Parent {
      onStartupInit() {}
    }
    methodDependency(
      Object.getOwnPropertyDescriptor(Parent.prototype, "onStartupInit")!.value,
      Secret,
    );
    @Module()
    @UseModule(Parent, { shared: true })
    class Root {}
    await Effect.runPromise(
      createApplication(Root).pipe(
        Effect.provideService(Secret, "outside"),
        Effect.provideService(Ambient, "ambient"),
      ),
    );
  });

  it("hides native Layer exports from a shared ancestor's child", async () => {
    const Secret = Context.Service<never, string>("test/private-native-ancestor");
    const Own = Context.Service<never, string>("test/native-child");
    const Result = createToken<readonly (string | undefined)[]>("native-visibility");
    @Module()
    @UseLayer(Own, "own")
    @UseLayer({
      token: Result,
      *use() {
        return yield* Effect.contextWith((context: Context.Context<never>) =>
          Effect.succeed([
            Context.getOrUndefined(context, Secret),
            Context.getOrUndefined(context, Own),
          ]),
        );
      },
    })
    class Child {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(context.get(Result)).toEqual([undefined, "own"]);
      }
    }
    @Module()
    @UseLayer(Layer.succeed(Secret)("parent"))
    @UseModule(Child)
    class Parent {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(context.get(Secret)).toBe("parent");
      }
    }
    @Module()
    @UseModule(Parent, { shared: true })
    class Root {}
    await Effect.runPromise(createApplication(Root).pipe(Effect.provideService(Secret, "outside")));
  });

  it("refreshes the owner Effect view after a dynamic registration", async () => {
    const Dynamic = Context.Service<never, string>("test/dynamic-owner-view");
    let observed: string | undefined;
    @Module()
    class Root {
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        return context.get(DIContainer).register({ token: Dynamic, use: "registered" });
      }
      onStartupReady() {
        return Effect.map(Dynamic, (value) => {
          observed = value;
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(observed).toBe("registered");
  });

  it.each(["provider", "init"] as const)(
    "interrupts pending %s startup and releases acquired resources",
    async (phase) => {
      const pending = Deferred.makeUnsafe<void>();
      const calls: string[] = [];
      const wait = Effect.andThen(Deferred.succeed(pending, undefined), Effect.never);
      const Resource = createToken<string>("resource");
      @Module()
      @UseLayer({
        token: Resource,
        *use() {
          return yield* Effect.acquireRelease(Effect.succeed("resource"), () =>
            Effect.sync(() => calls.push("release")),
          );
        },
      })
      class Root {
        onStartupInit(_config: unknown, context: ApplicationHookContext) {
          if (phase === "provider") {
            context.useLayer({
              token: Symbol("pending"),
              *use() {
                yield* serviceKey(Resource);
                return yield* wait;
              },
            });
          }
          return phase === "init" ? wait : Effect.void;
        }
        onShutdownStop() {
          calls.push("stop");
        }
        onShutdownDispose() {
          calls.push("dispose");
        }
      }
      methodDependency(
        Object.getOwnPropertyDescriptor(Root.prototype, "onStartupInit")!.value,
        Resource,
      );
      const controller = new AbortController();
      const running = Effect.runPromiseExit(createApplication(Root), {
        signal: controller.signal,
      });
      await Effect.runPromise(Deferred.await(pending));
      controller.abort();
      const exit = await running;
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
      }
      expect(calls).toEqual(["dispose", "release"]);
    },
  );

  it("keeps startup and cleanup failures observable without skipping shutdown stages", async () => {
    const startup = new Error("ready");
    const stop = new Error("stop");
    const drain = new Error("drain");
    const dispose = new Error("dispose");
    const calls: string[] = [];
    @Module()
    class Root {
      onStartupReady() {
        return Effect.fail(startup);
      }
      onShutdownStop() {
        calls.push("stop");
        return Effect.fail(stop);
      }
      onShutdownDrain() {
        calls.push("drain");
        return Effect.fail(drain);
      }
      onShutdownDispose() {
        calls.push("dispose");
        return Effect.fail(dispose);
      }
    }
    const exit = await Effect.runPromiseExit(createApplication(Root));
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      const error = Cause.squash(exit.cause);
      expect(error).toBeInstanceOf(AggregateError);
      if (!(error instanceof AggregateError)) {
        throw new Error("Expected startup failure aggregate");
      }
      expect(error.errors[0]).toBe(startup);
      expect(error.errors[1]).toBeInstanceOf(AggregateError);
      expect(error.errors[1].errors).toEqual([stop, drain, dispose]);
    }
    expect(calls).toEqual(["stop", "drain", "dispose"]);
  });

  it("leaves runtime choice and long-lived work to the platform program", async () => {
    const Started = Context.Service<never, string>("started");
    let stopped = false;
    const ready = Deferred.makeUnsafe<void>();
    @Module()
    class Root {
      onStartupInit() {
        return Effect.map(Started, (value) => expect(value).toBe("platform"));
      }
      onApplicationExecute() {
        return Effect.andThen(Deferred.succeed(ready, undefined), Effect.never);
      }
      onShutdownDispose() {
        stopped = true;
      }
    }
    const controller = new AbortController();
    const running = Effect.runPromiseExit(
      createApplication(Root).pipe(Effect.provideService(Started, "platform")),
      { signal: controller.signal },
    );
    await Effect.runPromise(Deferred.await(ready));
    expect(stopped).toBe(false);
    controller.abort();
    const exit = await running;
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    expect(stopped).toBe(true);
  });
});
