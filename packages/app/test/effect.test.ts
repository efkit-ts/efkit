import { Module } from "@effex/core";
import { Cause, Context, Deferred, Effect, Exit, Layer, Path } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { DIContainer, ProviderModule, UseModule, UseLayer, createToken } from "@effex/core";
import {
  Application,
  applicationLayer,
  createModuleApplication as createApplication,
} from "../src/index.js";
import type { ApplicationServices } from "../src/index.js";

describe("class-root Effect compatibility", () => {
  it("creates a lazy, reusable Effect with isolated instances and a definition snapshot", async () => {
    const calls: string[] = [];
    const Later = createToken<string>("later");
    @Module()
    class Root {
      init() {
        calls.push("init");
      }
      dispose() {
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
      init() {
        return Effect.sync(() => calls.push("init"));
      }
      stop() {
        return Effect.sync(() => calls.push("stop"));
      }
      dispose() {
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
        calls.push(`${phase}:${path.join("tmp", "effex")}`);
      });
    @Module()
    @UseLayer({
      token: Value,
      useEffect: () =>
        Effect.acquireRelease(
          Effect.gen(function* () {
            const path = yield* Path.Path;
            calls.push("acquire");
            return path.join("tmp", "effex");
          }),
          () => record("release"),
        ),
      dispose: () => record("provider:dispose"),
    })
    class Root {
      init() {
        return record("init");
      }
      start() {
        return Promise.resolve(record("start"));
      }
      ready() {
        return record("ready");
      }
      stop() {
        return record("stop");
      }
      drain() {
        return record("drain");
      }
      dispose() {
        return record("dispose");
      }
    }
    const layer = applicationLayer<typeof Root, Path.Path>(Root);
    expectTypeOf(layer).toEqualTypeOf<Layer.Layer<Application, unknown, Path.Path>>();
    const program = Effect.gen(function* () {
      const app = yield* Application;
      expect(app.get(Value)).toBe("tmp/effex");
      expect(calls).toEqual(["acquire", "init:tmp/effex", "start:tmp/effex", "ready:tmp/effex"]);
    });
    await Effect.runPromise(program.pipe(Effect.provide(Layer.provide(layer, Path.layer))));
    expect(calls.slice(4)).toEqual([
      "stop:tmp/effex",
      "drain:tmp/effex",
      "dispose:tmp/effex",
      "provider:dispose:tmp/effex",
      "release:tmp/effex",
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
            useEffect: () => Effect.map(Path.Path, (path) => path.join("tmp", "dynamic")),
          });
          expect(app.get(Value)).toBe("tmp/dynamic");
        }),
      ),
    );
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
        useEffect: () =>
          Effect.acquireRelease(Effect.succeed("resource"), () =>
            Effect.sync(() => calls.push("release")),
          ),
      })
      class Root {
        static configure() {
          return phase === "provider"
            ? { provide: [{ token: Symbol("pending"), useEffect: () => wait, inject: [Resource] }] }
            : {};
        }
        init() {
          return phase === "init" ? wait : Effect.void;
        }
        stop() {
          calls.push("stop");
        }
        dispose() {
          calls.push("dispose");
        }
      }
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
      expect(calls).toEqual(phase === "init" ? ["dispose", "release"] : ["release"]);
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
      ready() {
        return Effect.fail(startup);
      }
      stop() {
        calls.push("stop");
        return Effect.fail(stop);
      }
      drain() {
        calls.push("drain");
        return Effect.fail(drain);
      }
      dispose() {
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
      init() {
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
