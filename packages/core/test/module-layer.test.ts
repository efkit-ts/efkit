import { Cause, Context, Data, Deferred, Effect, Exit, Layer, Scope } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { ConfigService, CurrentLifecycle, moduleLayer, runLifecycle } from "../src/index.js";

class Source extends Context.Service<Source, string>()("test/native-source") {}
class Value extends Context.Service<Value, string>()("test/native-value") {}
class NotReady extends Data.TaggedError("NotReady")<{}> {}

describe("native module layers", () => {
  it("rejects non-Effect phases before any service acquisition", () => {
    let acquired = false;
    const layer = Layer.sync(Value, () => {
      acquired = true;
      return "value";
    });
    expect(() =>
      moduleLayer(layer, {
        name: "invalid",
        // @ts-expect-error Native lifecycle phases are Effects, not callbacks.
        init: () => Effect.void,
      }),
    ).toThrow("invalid.init must be an Effect");
    expect(acquired).toBe(false);
  });

  it("snapshots lifecycle declarations rather than reconfiguring them during execution", async () => {
    const calls: string[] = [];
    const lifecycle = {
      name: "original",
      stop: Effect.sync(() => calls.push("original")),
    };
    const layer = moduleLayer(Layer.succeed(Value, "value"), lifecycle);
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* Value;
        lifecycle.stop = Effect.sync(() => calls.push("changed"));
      }).pipe(Effect.provide(layer)),
    );
    expect(calls).toEqual(["original"]);
  });

  it("provides literal and Effect-based configuration before acquiring the module", async () => {
    const Configuration = Context.Service<never, readonly unknown[]>("test/native-config");
    const configs = [
      { config: { label: "literal" }, expected: "literal" },
      {
        config: Effect.map(CurrentLifecycle, (lifecycle) => ({ label: lifecycle.stage })),
        expected: "configure",
      },
    ];
    for (const { config, expected } of configs) {
      const layer = moduleLayer(
        Layer.effect(
          Configuration,
          Effect.map(ConfigService.key, (service) => service.module),
        ),
        { name: "configured", config },
      ).pipe(Layer.provide(ConfigService.layer({})));
      expect(await Effect.runPromise(Effect.provide(Configuration, layer))).toEqual([
        { label: expected },
      ]);
    }
  });

  it("infers services, startup failures and requirements and uses native service keys", async () => {
    const layer = moduleLayer(Layer.effect(Value, Source), {
      name: "value",
      ready: Effect.gen(function* () {
        const value = yield* Value;
        const info = yield* CurrentLifecycle;
        expect(info).toEqual({ name: "value", stage: "ready" });
        if (value !== "ready") {
          return yield* Effect.fail(new NotReady());
        }
      }),
    });
    const typed: Layer.Layer<Value | ConfigService, NotReady, Source> = layer;
    const program = Effect.provide(Value, typed);
    expectTypeOf(program).toEqualTypeOf<Effect.Effect<string, NotReady, Source>>();
    expectTypeOf(program).not.toExtend<Effect.Effect<string, NotReady>>();
    expect(await Effect.runPromise(program.pipe(Effect.provideService(Source, "ready")))).toBe(
      "ready",
    );
    expect(
      await Effect.runPromise(
        program.pipe(
          Effect.provideService(Source, "waiting"),
          Effect.catchTag("NotReady", () => Effect.succeed("recovered")),
        ),
      ),
    ).toBe("recovered");
  });

  it("shares Layer dependencies once and stops dependents before releasing dependencies", async () => {
    class First extends Context.Service<First, string>()("test/native-first") {}
    class Second extends Context.Service<Second, string>()("test/native-second") {}
    const calls: string[] = [];
    const dependency = moduleLayer(
      Layer.effect(
        Source,
        Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("acquire");
            return "shared";
          }),
          () => Effect.sync(() => calls.push("release")),
        ),
      ),
      {
        name: "dependency",
        ready: Effect.sync(() => calls.push("dependency:ready")),
        stop: Effect.sync(() => calls.push("dependency:stop")),
      },
    );
    const make = <I>(key: Context.Key<I, string>, name: string) =>
      moduleLayer(
        Layer.effect(
          key,
          Effect.map(Source, (source) => {
            expect(calls).toContain("dependency:ready");
            return source;
          }),
        ),
        {
          name,
          stop: Effect.sync(() => calls.push(`${name}:stop`)),
          drain: Effect.sync(() => calls.push(`${name}:drain`)),
        },
      ).pipe(Layer.provide(dependency));
    const graph = Layer.merge(make(First, "first"), make(Second, "second"));
    await Effect.runPromise(
      Effect.gen(function* () {
        expect(yield* First).toBe("shared");
        expect(yield* Second).toBe("shared");
        expect(calls.filter((call) => call === "acquire")).toHaveLength(1);
      }).pipe(Effect.provide(graph)),
    );
    expect(calls.filter((call) => call === "release")).toHaveLength(1);
    for (const name of ["first", "second"]) {
      expect(calls.indexOf(`${name}:stop`)).toBeLessThan(calls.indexOf(`${name}:drain`));
      expect(calls.indexOf(`${name}:drain`)).toBeLessThan(calls.indexOf("dependency:stop"));
    }
    expect(calls.at(-1)).toBe("release");
  });

  it("separates temporary startup resources and rolls back a readiness failure", async () => {
    const calls: string[] = [];
    const failure = new NotReady();
    const layer = moduleLayer(
      Layer.effect(
        Value,
        Effect.acquireRelease(Effect.succeed("value"), () =>
          Effect.sync(() => calls.push("resource:release")),
        ),
      ),
      {
        name: "failed",
        init: Effect.acquireRelease(
          Effect.sync(() => calls.push("init")),
          () => Effect.sync(() => calls.push("startup:release")),
        ),
        ready: Effect.fail(failure),
        stop: Effect.sync(() => calls.push("stop")),
        drain: Effect.sync(() => calls.push("drain")),
      },
    );
    const exit = await Effect.runPromiseExit(Effect.provide(Value, layer));
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.findError(exit.cause)).toMatchObject({ success: failure });
      expect(Context.getOrUndefined(Cause.annotations(exit.cause), CurrentLifecycle)).toEqual({
        name: "failed",
        stage: "ready",
      });
    }
    expect(calls).toEqual(["init", "startup:release", "stop", "drain", "resource:release"]);
  });

  it("attempts all shutdown phases and preserves complete cleanup causes", async () => {
    const stop = new Error("stop");
    const drain = new Error("drain");
    const release = new Error("release");
    const calls: string[] = [];
    const die = (name: string, failure: Error) =>
      Effect.andThen(
        Effect.sync(() => calls.push(name)),
        Effect.die(failure),
      );
    const layer = moduleLayer(
      Layer.effect(
        Value,
        Effect.acquireRelease(Effect.succeed("value"), () => die("release", release)),
      ),
      { name: "cleanup", stop: die("stop", stop), drain: die("drain", drain) },
    );
    const exit = await Effect.runPromiseExit(Effect.provide(Value, layer));
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(
        exit.cause.reasons.flatMap((reason) => (Cause.isDieReason(reason) ? [reason.defect] : [])),
      ).toEqual([stop, drain, release]);
    }
    expect(calls).toEqual(["stop", "drain", "release"]);
  });

  it.each(["acquire", "init"] as const)(
    "interrupts pending %s and releases partial resources",
    async (phase) => {
      const pending = Deferred.makeUnsafe<void>();
      const calls: string[] = [];
      const wait = Effect.andThen(Deferred.succeed(pending, undefined), Effect.never);
      const acquire = Effect.acquireRelease(Effect.succeed("value"), () =>
        Effect.sync(() => calls.push("release")),
      );
      const layer = moduleLayer(
        Layer.effect(Value, phase === "acquire" ? Effect.andThen(acquire, wait) : acquire),
        {
          name: "pending",
          init: phase === "init" ? wait : Effect.void,
          stop: Effect.sync(() => calls.push("stop")),
        },
      );
      const controller = new AbortController();
      const running = Effect.runPromiseExit(Effect.provide(Value, layer), {
        signal: controller.signal,
      });
      await Effect.runPromise(Deferred.await(pending));
      controller.abort();
      const exit = await running;
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
      }
      expect(calls).toEqual(["release"]);
    },
  );

  it("isolates nested lifecycle context and does not recover defects through typed filters", async () => {
    const outer = { name: "outer", stage: "run" };
    const program = Effect.gen(function* () {
      expect(yield* CurrentLifecycle).toEqual(outer);
      yield* runLifecycle(
        "nested",
        "ready",
        Effect.map(CurrentLifecycle, (info) => expect(info.name).toBe("nested")),
      );
      expect(yield* CurrentLifecycle).toEqual(outer);
    });
    await Effect.runPromise(program.pipe(Effect.provideService(CurrentLifecycle, outer)));
    const defect = new Error("bug");
    const effect: Effect.Effect<never, NotReady> = Effect.die(defect);
    const exit = Effect.runSyncExit(
      runLifecycle("broken", "init", effect).pipe(
        Effect.catchTag("NotReady", () => Effect.succeed("recovered")),
      ),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.findDefect(exit.cause)).toMatchObject({ success: defect });
    }
    const scope = Effect.acquireRelease(Effect.void, () => Effect.void);
    expectTypeOf(runLifecycle("resource", "init", scope)).toEqualTypeOf<
      Effect.Effect<void, never, Scope.Scope>
    >();
  });
});
