import { Cause, Context, Deferred, Effect, Exit, Fiber, References, Tracer } from "effect";
import { describe, expect, it } from "vitest";
import { prepareTrace } from "../src/runtime.js";

const traceEffect = <A, E, R>(effect: Effect.Effect<A, E, R>, name: string) =>
  prepareTrace(name, () => Context.empty())(effect);

describe("compiled execution tracing", () => {
  it("overlays provided services without enumerating the caller's unrelated service map", async () => {
    const Caller = Context.Service<string>("test/trace-overlay/caller");
    const Optional = Context.Service<string | undefined>("test/trace-overlay/optional");
    const Unrelated = Context.Service<object>("test/trace-overlay/unrelated");
    const value = {};
    let enumerations = 0;
    let released = false;
    let inherited = Context.make(Caller, "outer").pipe(Context.add(Unrelated, value));
    for (let index = 0; index < 120; index++) {
      inherited = Context.add(inherited, Context.Service<number>(`test/ambient/${index}`), index);
    }
    Object.defineProperty(inherited, "mapUnsafe", {
      configurable: true,
      get() {
        enumerations++;
        throw new Error("Tracing enumerated inherited services");
      },
    });
    const traced = prepareTrace("overlay", (current) => {
      expect(Context.getOrUndefined(current, Caller)).toBe("outer");
      return Context.make(Caller, "inner").pipe(Context.add(Optional, undefined));
    });
    const program = Effect.scoped(
      Effect.gen(function* () {
        yield* traced(
          Effect.gen(function* () {
            expect(yield* Caller).toBe("inner");
            expect(yield* Optional).toBeUndefined();
            expect(yield* Unrelated).toBe(value);
            yield* Effect.acquireRelease(Effect.void, () =>
              Effect.gen(function* () {
                expect(yield* Caller).toBe("inner");
                expect(yield* Unrelated).toBe(value);
                released = true;
              }),
            ).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  Reflect.deleteProperty(inherited, "mapUnsafe");
                }),
              ),
            );
          }),
        );
        expect(yield* Caller).toBe("outer");
        expect(yield* Unrelated).toBe(value);
      }),
    );
    await Effect.runPromiseWith(inherited)(program);
    expect(released).toBe(true);
    expect(enumerations).toBe(0);
  });

  it.each([false, true])("preserves span nesting and redaction with timing=%s", async (timing) => {
    const spans: Tracer.NativeSpan[] = [];
    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);
        return span;
      },
    });
    const value = { secret: "result" };
    const failure = new Error("secret error");
    const program = traceEffect(
      traceEffect(
        Effect.gen(function* () {
          expect((yield* Effect.currentSpan).name).toBe("inner");
          return value;
        }),
        "inner",
      ),
      "outer",
    );
    expect(
      await Effect.runPromise(
        program.pipe(Effect.withTracer(tracer), Effect.withTracerTiming(timing)),
      ),
    ).toBe(value);
    await expect(
      Effect.runPromise(
        traceEffect(Effect.fail(failure), "failure").pipe(
          Effect.withTracer(tracer),
          Effect.withTracerTiming(timing),
        ),
      ),
    ).rejects.toBe(failure);
    expect(spans.map((span) => span.name)).toEqual(["outer", "inner", "failure"]);
    expect(spans[1]?.parent).toMatchObject({ _tag: "Some", value: spans[0] });
    for (const span of spans) {
      expect(span.status._tag).toBe("Ended");
      if (span.status._tag !== "Ended") {
        throw new Error("Span did not end");
      }
      if (!timing) {
        expect(span.status.startTime).toBe(0n);
        expect(span.status.endTime).toBe(0n);
      }
      if (span.name === "failure") {
        expect(Exit.isFailure(span.status.exit)).toBe(true);
        if (Exit.isFailure(span.status.exit)) {
          expect(Cause.squash(span.status.exit.cause)).toBe("Efkit operation failed");
        }
      } else {
        expect(span.status.exit).toBe(Exit.void);
      }
    }
  });

  it.each([false, true])("preserves tracer finalization defects with failure=%s", async (fails) => {
    const failure = new Error("tracer failed");
    let calls = 0;
    let endings = 0;
    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        span.end = () => {
          endings++;
          throw failure;
        };
        return span;
      },
    });
    const operation = Effect.andThen(
      Effect.sync(() => ++calls),
      fails ? Effect.fail("operation failed") : Effect.succeed(42),
    );
    const program = traceEffect(operation, "operation");
    await expect(Effect.runPromise(program.pipe(Effect.withTracer(tracer)))).rejects.toBe(failure);
    expect(calls).toBe(1);
    expect(endings).toBe(1);
  });

  it("ends interrupted spans once, retains cleanup and restores the caller's span and frame", async () => {
    const entered = Deferred.makeUnsafe<void>();
    const spans: Tracer.NativeSpan[] = [];
    let releases = 0;
    let endings = 0;
    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        const end = span.end.bind(span);
        span.end = (time, exit) => {
          endings++;
          end(time, exit);
        };
        spans.push(span);
        return span;
      },
    });
    await Effect.runPromise(
      Effect.gen(function* () {
        const parent = yield* Effect.currentSpan;
        const frame = yield* References.CurrentStackFrame;
        const traced = traceEffect(
          Effect.scoped(
            Effect.gen(function* () {
              yield* Effect.acquireRelease(Effect.void, () => Effect.sync(() => releases++));
              yield* Deferred.succeed(entered, undefined);
              return yield* Effect.never;
            }),
          ),
          "interrupted",
        );
        const fiber = yield* traced.pipe(Effect.withTracer(tracer), Effect.forkChild);
        yield* Deferred.await(entered);
        yield* Fiber.interrupt(fiber);
        expect(yield* Effect.currentSpan).toBe(parent);
        expect(yield* References.CurrentStackFrame).toBe(frame);
      }).pipe(Effect.withSpan("caller")),
    );
    expect(releases).toBe(1);
    expect(endings).toBe(1);
    const status = spans[0]?.status;
    expect(status?._tag).toBe("Ended");
    if (status?._tag === "Ended" && Exit.isFailure(status.exit)) {
      expect(Cause.squash(status.exit.cause)).toBe("Efkit operation failed");
    } else {
      throw new Error("Missing redacted interrupted span exit");
    }
  });
});
