import { Cause, Context, Data, Effect, Exit, Layer, Logger, Path, Ref, References } from "effect";
import { describe, expect, expectTypeOf, it } from "vitest";
import { CurrentLifecycle, moduleLayer } from "@effex/core";
import { createProgram as createApplication } from "../src/index.js";

class MissingValue extends Data.TaggedError("MissingValue")<{}> {}
class SetupFailed extends Data.TaggedError("SetupFailed")<{}> {}
class Value extends Context.Service<Value, string>()("test/program-value") {}

describe("Effect application programs", () => {
  it("preserves program values, typed errors and unprovided requirements", async () => {
    const application = createApplication(
      Effect.gen(function* () {
        const value = yield* Value;
        if (!value) return yield* Effect.fail(new MissingValue());
        return value;
      }),
    );
    expectTypeOf(application).toEqualTypeOf<Effect.Effect<string, MissingValue, Value>>();
    // @ts-expect-error An application with unprovided services cannot run.
    const missing: Effect.Effect<string, MissingValue> = application;
    void missing;
    expect(await Effect.runPromise(application.pipe(Effect.provideService(Value, "native")))).toBe(
      "native",
    );
  });

  it("composes native service layers without a host object or manual requirement declarations", async () => {
    const program = Effect.flatMap(Value, (value) =>
      value ? Effect.succeed(value) : Effect.fail(new MissingValue()),
    );
    const layer = Layer.effect(
      Value,
      Effect.flatMap(Path.Path, (path) =>
        path.join("tmp", "value") ? Effect.succeed("value") : Effect.fail(new SetupFailed()),
      ),
    );
    const application = createApplication(program, layer);
    expectTypeOf(application).toEqualTypeOf<
      Effect.Effect<string, MissingValue | SetupFailed, Path.Path>
    >();
    expect(await Effect.runPromise(application.pipe(Effect.provide(Path.layer)))).toBe("value");
  });

  it("owns scoped resources and composes Ref state directly as an Effect service", async () => {
    class Counter extends Context.Service<Counter, Ref.Ref<number>>()("test/program-counter") {}
    let released = false;
    const services = Layer.effect(
      Counter,
      Effect.acquireRelease(Ref.make(0), () =>
        Effect.sync(() => {
          released = true;
        }),
      ),
    );
    const program = Effect.gen(function* () {
      const counter = yield* Counter;
      yield* Effect.forEach(
        Array.from({ length: 100 }),
        () => Ref.update(counter, (value) => value + 1),
        { concurrency: "unbounded" },
      );
      expect(released).toBe(false);
      return yield* Ref.get(counter);
    });
    expect(await Effect.runPromise(createApplication(program, services))).toBe(100);
    expect(released).toBe(true);
    expectTypeOf(
      createApplication(Effect.acquireRelease(Effect.succeed("scoped"), () => Effect.void)),
    ).toEqualTypeOf<Effect.Effect<string>>();
  });

  it("uses the caller's Effect logger throughout module startup and cleanup", async () => {
    const entries: { message: unknown; lifecycle: unknown; stage: unknown }[] = [];
    class Settings extends Context.Service<Settings, { readonly port: number }>()(
      "test/program-settings",
    ) {}
    const record = (phase: string) =>
      Effect.gen(function* () {
        const settings = yield* Settings;
        const current = yield* CurrentLifecycle;
        expect(settings.port).toBe(9000);
        expect(current.stage).toBe(phase);
        yield* Effect.logInfo(phase);
      });
    const services = moduleLayer(Layer.succeed(Settings, { port: 9000 }), {
      name: "settings",
      init: record("init"),
      ready: record("ready"),
      stop: record("stop"),
      drain: record("drain"),
    });
    const logger = Logger.make(({ message, fiber }) => {
      const annotations = fiber.getRef(References.CurrentLogAnnotations);
      entries.push({ message, lifecycle: annotations.lifecycle, stage: annotations.stage });
    });
    const application = createApplication(
      Effect.map(Settings, (settings) => settings.port),
      services,
    );
    expect(await Effect.runPromise(application.pipe(Effect.provide(Logger.layer([logger]))))).toBe(
      9000,
    );
    expect(entries).toEqual(
      ["init", "ready", "stop", "drain"].map((stage) => ({
        message: [stage],
        lifecycle: "settings",
        stage,
      })),
    );
  });

  it("logs one safe failure and preserves the original typed error for filtering", async () => {
    let used = false;
    const messages: unknown[] = [];
    const services = moduleLayer(Layer.effect(Value, Effect.fail(new SetupFailed())), {
      name: "service",
    });
    const application = createApplication(
      Effect.map(Value, () => {
        used = true;
        return "used";
      }),
      services,
    );
    expectTypeOf(application).toEqualTypeOf<Effect.Effect<string, SetupFailed>>();
    const exit = await Effect.runPromiseExit(
      application.pipe(
        Effect.provide(Logger.layer([Logger.make(({ message }) => messages.push(message))])),
      ),
    );
    expect(used).toBe(false);
    expect(messages).toEqual([["Application failed"]]);
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Context.getOrUndefined(Cause.annotations(exit.cause), CurrentLifecycle)).toEqual({
        name: "service",
        stage: "acquire",
      });
    }
    expect(
      await Effect.runPromise(
        application.pipe(
          Effect.provideService(References.MinimumLogLevel, "None"),
          Effect.catchTag("SetupFailed", () => Effect.succeed("setup rejected")),
        ),
      ),
    ).toBe("setup rejected");
  });

  it("allows log-level configuration and never turns cancellation into success", async () => {
    const messages: unknown[] = [];
    const logLevel = Layer.succeed(References.MinimumLogLevel, "None");
    const program = Effect.andThen(Effect.logInfo("work"), Effect.interrupt);
    const application = createApplication(program, logLevel).pipe(
      Effect.provide(Logger.layer([Logger.make(({ message }) => messages.push(message))])),
    );
    const exit = await Effect.runPromiseExit(application);
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    expect(messages).toEqual([]);
  });
});
