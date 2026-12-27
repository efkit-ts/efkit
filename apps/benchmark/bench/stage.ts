import { prepareTrace } from "@efkit/core/runtime";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as References from "effect/References";
import * as Tracer from "effect/Tracer";

/**
 * Lifecycle wrapper microbenchmark. Times one
 * operation-shaped effect through the lifecycle wrapper (`prepareTrace`,
 * the same `prepareSpan` mechanism `prepareStage` compiles to) against the
 * same effect without it, with warmed medians and operation counts. Run with
 * `pnpm bench:stage`.
 */

class State {
  readonly n = 1;
}
const CurrentState = Context.Reference<State>("bench/CurrentState", {
  defaultValue: () => new State(),
});

const inner = 100_000;
const outer = 30;
const warmup = 5;

const timed = (run: () => void): number => {
  for (let i = 0; i < warmup; i += 1) {
    run();
  }
  const samples: number[] = [];
  for (let i = 0; i < outer; i += 1) {
    const started = performance.now();
    for (let i = 0; i < inner; i += 1) {
      run();
    }
    samples.push(performance.now() - started);
  }
  samples.sort((a, b) => a - b);
  return (samples[Math.floor(samples.length / 2)]! * 1e6) / inner;
};

const trace = prepareTrace("efkit.lifecycle", () => Context.make(CurrentState, new State()));

const operation = Effect.withFiber((fiber) =>
  Effect.succeed(
    fiber.getRef(CurrentState).n + Number(fiber.getRef(References.CurrentLogAnnotations).n),
  ),
);

const services = Context.make(References.CurrentLogAnnotations, { n: 1 } as Record<
  string,
  unknown
>) as Context.Context<never>;
const wrapped = trace(operation, services);

const collected: Tracer.Span[] = [];
const collecting: Tracer.Tracer = {
  span: (options) => {
    const span = Tracer.nativeTracer.span(options);
    return {
      ...span,
      end: () => {
        collected.push(span);
      },
    } as Tracer.Span;
  },
};
const traced = Effect.provideService(wrapped, Tracer.Tracer, collecting);

const variants: [string, () => void][] = [
  ["raw", () => Effect.runSync(operation)],
  ["wrapped", () => Effect.runSync(wrapped)],
  ["wrapped+tracer", () => Effect.runSync(traced as Effect.Effect<unknown, unknown, never>)],
];

for (const [name, run] of variants) {
  console.log(`${name.padEnd(16)}${timed(run).toFixed(0).padStart(6)} ns/op  (x${inner})`);
}
if (collected.length === 0) {
  throw new Error("tracer variant created no spans");
}
