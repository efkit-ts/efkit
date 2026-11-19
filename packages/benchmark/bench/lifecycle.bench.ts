import { createModuleRuntime } from "@effex/core";
import { prepareTrace } from "@effex/core/runtime";
import { Context, Effect, References } from "effect";
import { beforeAll, expect, it } from "vitest";
import type { LifecycleContext, LifecycleStage } from "@effex/core/contracts";

const options = { time: 500, warmupTime: 250, iterations: 10, warmupIterations: 5 };
const run = Effect.runPromiseWith(Context.make(References.MinimumLogLevel, "None"));
const runner = createModuleRuntime().lifecycle;
const trace = prepareTrace("benchmark.trace", () => Context.empty());
const traced = trace(Effect.sync(() => 42));
const triple = trace(trace(trace(Effect.sync(() => 42))));
const capture: LifecycleStage<LifecycleContext> = {
  name: "handle",
  captureResult: true,
  hooks: [() => 42],
};

function lifecycle(name: string, stages: readonly LifecycleStage<LifecycleContext>[]) {
  const execute = runner.compile({ name, stages });
  return {
    name,
    run: () => run(execute((store) => ({ store, result: undefined }))),
  };
}

const cases = [
  { name: "prepared trace / synchronous value", run: () => run(traced) },
  { name: "three nested prepared traces / synchronous value", run: () => run(triple) },
  lifecycle("compiled lifecycle / one stage / captured value", [capture]),
  lifecycle("compiled lifecycle / handler only / three empty HTTP stages", [
    { name: "validate", hooks: [] },
    { name: "guard", hooks: [] },
    capture,
    { name: "response", hooks: [] },
  ]),
  lifecycle("compiled lifecycle / three stages / four value hooks", [
    { name: "before", hooks: [() => 1, () => 2] },
    capture,
    { name: "after", hooks: [() => 3] },
  ]),
  lifecycle("compiled lifecycle / one stage / sixteen captured values", [
    { name: "handle", captureResult: true, hooks: Array.from({ length: 16 }, () => () => 42) },
  ]),
  lifecycle("compiled lifecycle / three stages / Effect hooks", [
    { name: "before", hooks: [() => Effect.void] },
    { ...capture, hooks: [() => Effect.sync(() => 42)] },
    { name: "after", hooks: [() => Effect.void] },
  ]),
  lifecycle("compiled lifecycle / three stages / Promise hooks", [
    { name: "before", hooks: [() => Promise.resolve()] },
    { ...capture, hooks: [() => Promise.resolve(42)] },
    { name: "after", hooks: [() => Promise.resolve()] },
  ]),
];

beforeAll(async () => {
  for (const entry of cases) {
    expect(await entry.run()).toBe(42);
  }
});

it("prepared trace and compiled lifecycle execution / Promise boundary", async ({ bench }) => {
  for (const entry of cases) {
    await bench(entry.name, entry.run).run(options);
  }
}, 120_000);
