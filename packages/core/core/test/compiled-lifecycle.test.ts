import {
  Cause,
  Context,
  Deferred,
  Effect,
  Exit,
  Logger,
  References,
  Scheduler,
  Tracer,
} from "effect";
import { describe, expect, it } from "vitest";
import type { LifecycleContext, LifecycleExecution } from "../src/contracts.js";
import { createModuleRuntime, createToken, CurrentLifecycle } from "../src/index.js";

describe("fused lifecycle execution", () => {
  it("allows cancellation between compiled synchronous hooks and releases the invocation scope", async () => {
    const controller = new AbortController();
    const calls: number[] = [];
    let releases = 0;
    let afterCalls = 0;
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "cancel-compiled-sequence",
      stages: [
        {
          name: "before",
          hooks: [() => Effect.acquireRelease(Effect.void, () => Effect.sync(() => releases++))],
        },
        {
          name: "handle",
          captureResult: true,
          hooks: Array.from({ length: 100 }, (_, index) => () => {
            calls.push(index);
            if (index === 5) {
              controller.abort();
            }
            return index;
          }),
        },
        { name: "after", hooks: [() => afterCalls++] },
      ],
    });
    const exit = await Effect.runPromiseExit(
      execute((store) => ({ store, result: undefined })).pipe(
        Effect.provideService(Scheduler.MaxOpsBeforeYield, 1),
      ),
      { signal: controller.signal },
    );
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    }
    expect(calls.length).toBeGreaterThanOrEqual(6);
    expect(calls.length).toBeLessThan(100);
    expect(calls.every((value, index) => value === index)).toBe(true);
    expect(afterCalls).toBe(0);
    expect(releases).toBe(1);
  });

  it("elides empty stages only while neither logging nor a tracing backend observes them", async () => {
    const spans: Tracer.NativeSpan[] = [];
    const logs: { message: unknown; stage: string | undefined }[] = [];
    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);
        return span;
      },
    });
    const logger = Logger.layer([
      Logger.make(({ message, fiber }) =>
        logs.push({
          message,
          stage: Context.getOrUndefined(fiber.context, CurrentLifecycle)?.stage,
        }),
      ),
    ]);
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "empty-stages",
      stages: [
        { name: "before", hooks: [] },
        { name: "handle", captureResult: true, hooks: [() => 42] },
        { name: "after", hooks: [] },
      ],
    });
    const program = execute((store) => ({ store, result: undefined }));
    expect(await Effect.runPromise(program.pipe(Effect.provide(logger)))).toBe(42);
    expect(logs).toEqual([]);
    expect(
      await Effect.runPromise(program.pipe(Effect.withTracer(tracer), Effect.provide(logger))),
    ).toBe(42);
    expect(spans.map((span) => span.name)).toEqual([
      "efkit.lifecycle",
      "efkit.lifecycle.stage",
      "efkit.lifecycle.stage",
      "efkit.lifecycle.stage",
    ]);
    for (const span of spans) {
      expect(span.status).toMatchObject({ _tag: "Ended", exit: Exit.void });
    }
    expect(
      await Effect.runPromise(
        program.pipe(
          Effect.provide(logger),
          Effect.provideService(References.MinimumLogLevel, "Debug"),
        ),
      ),
    ).toBe(42);
    expect(logs.map((entry) => entry.stage)).toEqual([
      "before",
      "before",
      "handle",
      "handle",
      "after",
      "after",
    ]);
    expect(logs.map((entry) => entry.message)).toEqual([
      ["Lifecycle started"],
      ["Lifecycle completed"],
      ["Lifecycle started"],
      ["Lifecycle completed"],
      ["Lifecycle started"],
      ["Lifecycle completed"],
    ]);
  });

  it.each(["throw", "promise", "effect", "generator", "defect"] as const)(
    "logs a failed stage without exposing or replacing the %s failure",
    async (variant) => {
      const failure = new Error("private failure");
      const later: string[] = [];
      const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
      const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
        name: "test",
        stages: [
          {
            name: "guard",
            hooks: [
              () => {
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
              () => later.push("next"),
            ],
          },
        ],
      });
      const exit = await Effect.runPromiseExit(
        execute((store) => ({ store, result: undefined })).pipe(
          Effect.provide(
            Logger.layer([
              Logger.make((options) => records.push(Logger.formatStructured.log(options))),
            ]),
          ),
          Effect.provideService(References.MinimumLogLevel, "Debug"),
        ),
      );
      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(failure);
      expect(later).toEqual([]);
      expect(records.map(({ message }) => message)).toEqual([
        "Lifecycle started",
        "Lifecycle failed",
      ]);
      expect(JSON.stringify(records)).not.toContain(failure.message);
    },
  );

  it("logs interruption after hook cleanup without changing cancellation", async () => {
    const started = Deferred.makeUnsafe<void>();
    const controller = new AbortController();
    const calls: unknown[] = [];
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "test",
      stages: [
        {
          name: "handle",
          hooks: [
            () =>
              Effect.andThen(Deferred.succeed(started, undefined), Effect.never).pipe(
                Effect.ensuring(
                  Effect.sync(() => {
                    calls.push("cleanup");
                  }),
                ),
              ),
          ],
        },
      ],
    });
    const pending = Effect.runPromiseExit(
      execute((store) => ({ store, result: undefined })).pipe(
        Effect.provide(Logger.layer([Logger.make(({ message }) => calls.push(message))])),
        Effect.provideService(References.MinimumLogLevel, "Debug"),
      ),
      { signal: controller.signal },
    );
    await Effect.runPromise(Deferred.await(started));
    controller.abort();
    const exit = await pending;
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    expect(calls).toEqual([["Lifecycle started"], "cleanup", ["Lifecycle interrupted"]]);
  });

  it("runs mixed synchronous, Effect, Promise and generator hooks in order and captures the final result", async () => {
    const calls: string[] = [];
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "mixed",
      stages: [
        {
          name: "before",
          hooks: [
            () => calls.push("sync"),
            () => Effect.sync(() => calls.push("effect")),
            () => Promise.resolve().then(() => calls.push("promise")),
            () =>
              (function* () {
                yield* Effect.sync(() => calls.push("generator"));
              })(),
          ],
        },
        {
          name: "handle",
          captureResult: true,
          hooks: [
            () => calls.push("handle:sync"),
            () =>
              Effect.succeed("value").pipe(
                Effect.tap(() => Effect.sync(() => calls.push("handle:effect"))),
              ),
          ],
        },
        {
          name: "after",
          hooks: [
            () => calls.push("after:sync"),
            () => Effect.sync(() => calls.push("after:effect")),
          ],
        },
      ],
    });
    expect(await Effect.runPromise(execute((store) => ({ store, result: undefined })))).toBe(
      "value",
    );
    expect(calls).toEqual([
      "sync",
      "effect",
      "promise",
      "generator",
      "handle:sync",
      "handle:effect",
      "after:sync",
      "after:effect",
    ]);
  });

  it("reads a stage hook thenable accessor once and preserves its failure", async () => {
    let reads = 0;
    // oxlint-disable-next-line unicorn/no-thenable -- Exercise supported PromiseLike lifecycle results.
    const value = Object.defineProperty({}, "then", {
      get() {
        reads++;
        return (resolve: (value: string) => void) => resolve("resolved");
      },
    });
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "thenable",
      stages: [{ name: "handle", captureResult: true, hooks: [() => value] }],
    });
    expect(await Effect.runPromise(execute((store) => ({ store, result: undefined })))).toBe(
      "resolved",
    );
    expect(reads).toBe(1);
    const failure = new Error("then accessor failed");
    // oxlint-disable-next-line unicorn/no-thenable -- Preserve errors from a PromiseLike accessor.
    const broken = Object.defineProperty({}, "then", {
      get() {
        throw failure;
      },
    });
    const brokenExecute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "broken-thenable",
      stages: [{ name: "handle", hooks: [() => broken] }],
    });
    await expect(
      Effect.runPromise(brokenExecute((store) => ({ store, result: undefined }))),
    ).rejects.toBe(failure);
  });

  it("releases its scope and keeps the original failure on the unobserved handler-only path", async () => {
    const failure = new Error("handler failed");
    const releases: string[] = [];
    const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
      name: "handler-only",
      stages: [
        { name: "before", hooks: [] },
        {
          name: "handle",
          captureResult: true,
          hooks: [
            () =>
              Effect.gen(function* () {
                yield* Effect.addFinalizer(() =>
                  Effect.gen(function* () {
                    releases.push((yield* CurrentLifecycle).stage);
                  }),
                );
                return yield* Effect.fail(failure);
              }),
          ],
        },
        { name: "after", hooks: [] },
      ],
    });
    const program = execute((store) => ({ store, result: undefined }));
    await expect(Effect.runPromise(program)).rejects.toBe(failure);
    expect(releases).toEqual(["handle"]);
  });

  it.each([1, 3])("enters one combined context per stage with %s stages", async (count) => {
    const runner = createModuleRuntime().lifecycle;
    const execute = runner.compile<LifecycleContext>({
      name: "compiled",
      stages: Array.from({ length: count }, (_, index) => ({
        name: `stage-${index}`,
        captureResult: true,
        hooks: [
          () =>
            Effect.gen(function* () {
              expect(yield* CurrentLifecycle).toEqual({
                name: "compiled",
                stage: `stage-${index}`,
              });
              expect(yield* References.CurrentLogAnnotations).toMatchObject({
                request: "caller",
                lifecycle: "compiled",
                stage: `stage-${index}`,
              });
              return index;
            }),
        ],
      })),
    });
    const outer = { name: "outer", stage: "outside" };
    let transitions = 0;
    await Effect.runPromise(
      Effect.gen(function* () {
        const result = yield* Effect.withFiber((fiber) => {
          const original = fiber.setContext.bind(fiber);
          fiber.setContext = (context) => {
            transitions++;
            original(context);
          };
          return execute((store) => ({ store, result: undefined })).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                fiber.setContext = original;
              }),
            ),
          );
        });
        expect(result).toBe(count - 1);
        expect(yield* CurrentLifecycle).toBe(outer);
        expect(yield* References.CurrentLogAnnotations).toEqual({ request: "caller" });
        expect((yield* Effect.currentSpan).name).toBe("caller");
      }).pipe(
        Effect.provideService(CurrentLifecycle, outer),
        Effect.provideService(References.CurrentLogAnnotations, { request: "caller" }),
        Effect.withSpan("caller"),
      ),
    );
    expect(transitions).toBeLessThanOrEqual(4 + count * 2);
  });

  it.each([1, 3])(
    "keeps observed stage spans and stack frames chained with %s stages",
    async (count) => {
      const spans: Tracer.NativeSpan[] = [];
      const tracer = Tracer.make({
        span(options) {
          const span = new Tracer.NativeSpan(options);
          spans.push(span);
          return span;
        },
      });
      const execute = createModuleRuntime().lifecycle.compile<LifecycleContext>({
        name: "observed",
        stages: Array.from({ length: count }, (_, index) => ({
          name: `stage-${index}`,
          captureResult: true,
          hooks: [
            () =>
              Effect.gen(function* () {
                const frame = yield* References.CurrentStackFrame;
                expect(frame?.name).toBe("efkit.lifecycle.stage");
                expect(frame?.parent?.name).toBe("efkit.lifecycle");
                expect(frame?.parent?.parent?.name).toBe("caller");
                return index;
              }),
          ],
        })),
      });
      await Effect.runPromise(
        Effect.gen(function* () {
          expect((yield* Effect.currentSpan).name).toBe("caller");
          const result = yield* execute((store) => ({ store, result: undefined }));
          expect(result).toBe(count - 1);
          expect((yield* Effect.currentSpan).name).toBe("caller");
        }).pipe(Effect.withSpan("caller"), Effect.withTracer(tracer)),
      );
      expect(spans.map((span) => span.name)).toEqual([
        "caller",
        "efkit.lifecycle",
        ...Array.from({ length: count }, () => "efkit.lifecycle.stage"),
      ]);
      for (const span of spans) {
        if (span.name !== "caller") {
          expect(span.status).toMatchObject({ _tag: "Ended", exit: Exit.void });
        }
      }
    },
  );

  it("isolates nested and overlapping frames and retains acquisition context for cleanup", async () => {
    interface Invocation extends LifecycleContext {
      readonly label: string;
    }
    const Caller = Context.Service<string>("test/fused-caller");
    const Stored = createToken<string>("fused-invocation");
    const ready = Deferred.makeUnsafe<void>();
    const active = new Set<string>();
    const released: string[] = [];
    let entered = 0;
    const tracer = Tracer.make({
      span: (options) => new Tracer.NativeSpan(options),
    });
    let execute: LifecycleExecution<Invocation>;
    execute = createModuleRuntime().lifecycle.compile<Invocation>({
      name: "fused",
      stages: [
        {
          name: "handle",
          captureResult: true,
          hooks: [
            (context) =>
              Effect.gen(function* () {
                expect(context.store.has(Stored)).toBe(false);
                context.store.set(Stored, context.label);
                yield* Effect.acquireRelease(
                  Effect.sync(() => active.add(context.label)),
                  () =>
                    Effect.gen(function* () {
                      expect((yield* CurrentLifecycle).stage).toBe("handle");
                      expect((yield* References.CurrentLogAnnotations).request).toBe(context.label);
                      expect((yield* Effect.currentSpan.pipe(Effect.orDie)).name).toBe(
                        "efkit.lifecycle.stage",
                      );
                      released.push(`${context.label}:${yield* Caller}`);
                      active.delete(context.label);
                    }),
                );
                if (context.label !== "child") {
                  if (++entered === 2) {
                    yield* Deferred.succeed(ready, undefined);
                  }
                  yield* Deferred.await(ready);
                }
                if (context.label === "first") {
                  expect(yield* run("child")).toBe("child!");
                }
                expect(yield* Caller).toBe(context.label);
                expect(context.store.get(Stored)).toBe(context.label);
                return context.label;
              }),
          ],
        },
        {
          name: "after",
          hooks: [
            (context) => {
              expect(active.has(context.label)).toBe(true);
              context.result = `${String(context.result)}!`;
            },
          ],
        },
      ],
    });
    const run = (label: string) =>
      execute((store) => ({ label, store, result: undefined })).pipe(
        Effect.provideService(Caller, label),
        Effect.annotateLogs({ request: label }),
        Effect.withTracer(tracer),
      );
    expect(
      await Effect.runPromise(
        Effect.all([run("first"), run("second")], { concurrency: "unbounded" }),
      ),
    ).toEqual(["first!", "second!"]);
    expect(active.size).toBe(0);
    expect(released.toSorted()).toEqual(["child:child", "first:first", "second:second"]);
  });
});
