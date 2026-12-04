import type { ApplicationHookContext } from "@efkit/core";
import { Module, serviceKey } from "@efkit/core";
import { DIContainer, ProviderModule, UseModule, UseLayer, createToken } from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Cause, Context, Deferred, Effect, Exit, Layer, Path } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { ApplicationServices } from "../src/index.js";
import {
  Application,
  applicationLayer,
  createModuleApplication as createApplication,
} from "../src/index.js";

describe("class-root Effect compatibility", () => {
  it("creates a lazy, reusable Effect with isolated instances and a definition snapshot", async () => {
    const calls: string[] = [];
    const Later = createToken<string>("later");
    @Module()
    class Root {
      onStartupInit() {
        calls.push("init");
      }
      onShutdownDispose() {
        calls.push("dispose");
      }
    }
    const application = createApplication(Root);
    expect(Effect.isEffect(application)).toBe(true);
    expect(calls).toEqual([]);
    UseLayer(Later, "late")(Root);
    const instances = await Promise.all(
      [application, application].map((effect) =>
        Effect.runPromise(
          Effect.scoped(
            Effect.map(effect, (app) => {
              expect(app.state).toBe("running");
              expect(() => app.get(Later)).toThrow("Missing provider");
              return app.get(Root);
            }),
          ),
        ),
      ),
    );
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
    const app = Effect.runSync(Effect.scoped(createApplication(Root)));
    expect(app.state).toBe("stopped");
    expect(calls).toEqual(["init", "stop", "dispose"]);
    expect(() => app.get(Root)).toThrow("shut down");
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
    const layer = applicationLayer<typeof Root, Path.Path>(Root);
    expectTypeOf(layer).toEqualTypeOf<Layer.Layer<Application, unknown, Path.Path>>();
    const program = Effect.gen(function* () {
      const app = yield* Application;
      expect(app.get(Value)).toBe("tmp/efkit");
      expect(calls).toEqual(["init:tmp/efkit", "acquire", "start:tmp/efkit", "ready:tmp/efkit"]);
    });
    await Effect.runPromise(program.pipe(Effect.provide(Layer.provide(layer, Path.layer))));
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
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createApplication<typeof Root, Path.Path>(Root).pipe(
            Effect.provide(Path.layer),
          );
          yield* app.get(DIContainer).register({
            token: Value,
            *use() {
              return yield* Effect.map(Path.Path, (path) => path.join("tmp", "dynamic"));
            },
          });
          expect(app.get(Value)).toBe("tmp/dynamic");
        }),
      ),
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
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createApplication(Root);
          expect(app.get(Static)).toBeUndefined();
          expect(app.get(Dynamic)).toEqual({ secret: undefined, own: "own", ambient: "request" });
          expect(observed).toEqual([{ secret: undefined, own: "own", ambient: "request" }]);
        }),
      ).pipe(Effect.provideService(Secret, "outside"), Effect.provideService(Ambient, "ambient")),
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
    class Child {}
    @Module()
    @UseLayer(Layer.succeed(Secret)("parent"))
    @UseModule(Child)
    class Parent {}
    @Module()
    @UseModule(Parent, { shared: true })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createApplication(Root);
          expect(app.get(Result)).toEqual([undefined, "own"]);
          expect(app.get(Secret)).toBe("parent");
        }),
      ).pipe(Effect.provideService(Secret, "outside")),
    );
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
    await Effect.runPromise(Effect.scoped(createApplication(Root)));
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
      const running = Effect.runPromiseExit(Effect.scoped(createApplication(Root)), {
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
    const exit = await Effect.runPromiseExit(Effect.scoped(createApplication(Root)));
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
    let application: ApplicationServices | undefined;
    @Module()
    class Root {
      onStartupInit() {
        return Effect.map(Started, (value) => expect(value).toBe("platform"));
      }
    }
    const ready = Deferred.makeUnsafe<void>();
    const controller = new AbortController();
    const running = Effect.runPromiseExit(
      Effect.scoped(
        Effect.gen(function* () {
          application = yield* createApplication(Root);
          yield* Deferred.succeed(ready, undefined);
          return yield* Effect.never;
        }),
      ).pipe(Effect.provideService(Started, "platform")),
      { signal: controller.signal },
    );
    await Effect.runPromise(Deferred.await(ready));
    expect(application?.state).toBe("running");
    controller.abort();
    await running;
    expect(application?.state).toBe("stopped");
  });
});
