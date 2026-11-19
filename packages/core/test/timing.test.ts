import { Cause, Clock, Effect, Exit, Logger, References } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createModuleRuntime } from "../src/index.js";
import { runLifecycle } from "../src/runtime.js";
import type { LifecycleContext } from "../src/contracts.js";

function harness(logCostMs = 0) {
  let nanos = 0n;
  let reads = 0;
  const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => 0,
    currentTimeMillis: Effect.succeed(0),
    currentTimeNanosUnsafe: () => 0n,
    currentTimeNanos: Effect.succeed(0n),
    monotonicTimeNanosUnsafe: () => {
      reads++;
      return nanos;
    },
    monotonicTimeNanos: Effect.suspend(() => Effect.succeed(nanos)),
    sleep: () => Effect.void,
  };
  const logger = Logger.layer([
    Logger.make((options) => {
      records.push(Logger.formatStructured.log(options));
      nanos += BigInt(logCostMs * 1_000_000);
    }),
  ]);
  return {
    records,
    reads: () => reads,
    advance: (milliseconds: number) => {
      nanos += BigInt(milliseconds * 1_000_000);
    },
    provide: <A, E, R>(
      effect: Effect.Effect<A, E, R>,
      level: "Debug" | "Info" | "None" = "Debug",
    ) =>
      effect.pipe(
        Effect.provide(logger),
        Effect.provideService(Clock.Clock, clock),
        Effect.provideService(References.MinimumLogLevel, level),
      ),
  };
}

describe("lifecycle timing diagnostics", () => {
  beforeEach(() => vi.stubEnv("EFFEX_TRACE_TIMING", "1"));
  afterEach(() => vi.unstubAllEnvs());

  it("does not enable duration or hook tracing just because debug logging is enabled", async () => {
    vi.stubEnv("EFFEX_TRACE_TIMING", undefined);
    const observed = harness();
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "event:OptIn",
      stages: [{ name: "handle", captureResult: true, hooks: [() => 42] }],
    });
    expect(
      await Effect.runPromise(observed.provide(execute((store) => ({ store, result: undefined })))),
    ).toBe(42);
    expect(observed.reads()).toBe(0);
    expect(observed.records.map((record) => record.message)).toEqual([
      "Lifecycle started",
      "Lifecycle completed",
    ]);
    expect(observed.records.some((record) => "durationMs" in record.annotations)).toBe(false);
  });

  it("times resolved hook work and stage totals with monotonic submillisecond precision", async () => {
    const observed = harness(15);
    const result = { secret: "handler result" };
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "event:Query",
      stages: [
        {
          name: "handle",
          captureResult: true,
          hookNames: ["Sync.run", "Promise.run", "Effect.run", "Generator.run"],
          hooks: [
            () => {
              observed.advance(1);
              return result;
            },
            () =>
              Promise.resolve().then(() => {
                observed.advance(2.25);
                return result;
              }),
            () =>
              Effect.sync(() => {
                observed.advance(3);
                return result;
              }),
            function* () {
              yield* Effect.sync(() => observed.advance(4));
              return result;
            },
          ],
        },
      ],
    });
    const program = execute((store) => ({ store, result: undefined }));
    for (let invocation = 0; invocation < 2; invocation++) {
      expect(await Effect.runPromise(observed.provide(program))).toBe(result);
    }
    const hooks = observed.records.filter(
      (record) => record.message === "Lifecycle hook completed",
    );
    expect(hooks.map((record) => record.annotations)).toEqual(
      Array.from({ length: 2 }, () =>
        [1, 2.25, 3, 4].map((durationMs, index) => ({
          lifecycle: "event:Query",
          stage: "handle",
          hook: ["Sync.run", "Promise.run", "Effect.run", "Generator.run"][index],
          hookIndex: index + 1,
          durationMs,
        })),
      ).flat(),
    );
    expect(
      observed.records
        .filter((record) => record.message === "Lifecycle completed")
        .map((record) => record.annotations),
    ).toEqual([
      { lifecycle: "event:Query", stage: "handle", durationMs: 10.25 },
      { lifecycle: "event:Query", stage: "handle", durationMs: 10.25 },
    ]);
    expect(JSON.stringify(observed.records)).not.toContain("handler result");
  });

  it("keeps nested diagnostic writes outside both clocks and preserves their stage names", async () => {
    const observed = harness(15);
    const inner = runLifecycle(
      "inner",
      "validate",
      Effect.sync(() => observed.advance(2)),
    );
    const outer = runLifecycle(
      "outer",
      "handle",
      Effect.andThen(
        inner,
        Effect.sync(() => {
          expect(observed.records).toHaveLength(0);
          observed.advance(1);
        }),
      ),
    );
    await Effect.runPromise(observed.provide(outer));
    expect(
      observed.records.filter((r) => r.message === "Lifecycle completed").map((r) => r.annotations),
    ).toEqual([
      { lifecycle: "inner", stage: "validate", durationMs: 2 },
      { lifecycle: "outer", stage: "handle", durationMs: 3 },
    ]);
  });

  it.each(["throw", "promise", "effect", "generator", "defect"] as const)(
    "logs %s failure timing without exposing or replacing the failure",
    async (variant) => {
      const observed = harness();
      const failure = new Error("private failure");
      let laterCalls = 0;
      const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
        name: "event:Failure",
        stages: [
          {
            name: "guard",
            hookNames: ["Audit.check", "Audit.later"],
            hooks: [
              () => {
                observed.advance(2.5);
                switch (variant) {
                  case "throw":
                    throw failure;
                  case "promise":
                    return Promise.reject(failure);
                  case "effect":
                    return Effect.fail(failure);
                  case "generator":
                    return (function* () {
                      yield* Effect.fail(failure);
                    })();
                  case "defect":
                    return Effect.die(failure);
                }
              },
              () => laterCalls++,
            ],
          },
        ],
      });
      const exit = await Effect.runPromiseExit(
        observed.provide(execute((store) => ({ store, result: undefined }))),
      );
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        expect(Cause.squash(exit.cause)).toBe(failure);
      }
      expect(laterCalls).toBe(0);
      expect(observed.records.map((record) => record.message)).toEqual([
        "Lifecycle started",
        "Lifecycle hook failed",
        "Lifecycle failed",
      ]);
      expect(observed.records[1]?.annotations).toEqual({
        lifecycle: "event:Failure",
        stage: "guard",
        hook: "Audit.check",
        hookIndex: 1,
        durationMs: 2.5,
      });
      expect(observed.records[2]?.annotations.durationMs).toBe(2.5);
      expect(JSON.stringify(observed.records)).not.toContain("private failure");
    },
  );

  it("logs interruption after hook cleanup without changing cancellation", async () => {
    const observed = harness();
    const started = Promise.withResolvers<void>();
    let released = false;
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "event:Cancel",
      stages: [
        {
          name: "handle",
          hookNames: ["Handler.handle"],
          hooks: [
            () =>
              Effect.gen(function* () {
                observed.advance(1);
                started.resolve();
                return yield* Effect.never;
              }).pipe(
                Effect.ensuring(
                  Effect.sync(() => {
                    observed.advance(4);
                    released = true;
                  }),
                ),
              ),
          ],
        },
      ],
    });
    const controller = new AbortController();
    const pending = Effect.runPromiseExit(
      observed.provide(execute((store) => ({ store, result: undefined }))),
      { signal: controller.signal },
    );
    await started.promise;
    controller.abort();
    const exit = await pending;
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    }
    expect(released).toBe(true);
    expect(observed.records.map((record) => record.message)).toEqual([
      "Lifecycle started",
      "Lifecycle hook interrupted",
      "Lifecycle interrupted",
    ]);
    expect(observed.records[1]?.annotations.durationMs).toBe(5);
    expect(observed.records[2]?.annotations.durationMs).toBe(5);
  });

  it.each(["Info", "None"] as const)(
    "does not read the timing clock with minimum log level %s",
    async (level) => {
      const observed = harness();
      const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
        name: "event:Disabled",
        stages: [{ name: "handle", captureResult: true, hooks: [() => 42] }],
      });
      const program = execute((store) => ({ store, result: undefined }));
      expect(await Effect.runPromise(observed.provide(program, level))).toBe(42);
      expect(observed.records).toEqual([]);
      expect(observed.reads()).toBe(0);
      expect(await Effect.runPromise(observed.provide(program))).toBe(42);
      expect(observed.reads()).toBe(4);
      expect(observed.records[1]?.message).toBe("Lifecycle hook completed");
    },
  );
});
