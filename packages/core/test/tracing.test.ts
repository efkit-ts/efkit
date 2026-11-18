import { Cause, Effect, Exit, Tracer } from "effect";
import { describe, expect, it } from "vitest";
import { traceEffect } from "../src/runtime.js";

describe("compiled execution tracing", () => {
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
          expect(Cause.squash(span.status.exit.cause)).toBe("Effex operation failed");
        }
      } else {
        expect(span.status.exit).toBe(Exit.void);
      }
    }
  });

  it.each([false, true])("preserves tracer finalization defects with failure=%s", async (fails) => {
    const failure = new Error("tracer failed");
    let calls = 0;
    const tracer = Tracer.make({
      span(options) {
        const span = new Tracer.NativeSpan(options);
        span.end = () => {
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
  });
});
