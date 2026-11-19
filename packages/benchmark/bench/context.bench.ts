import { createModuleRuntime } from "@effex/core";
import { Context, Effect, References } from "effect";
import { beforeAll, expect, it } from "vitest";

const options = { time: 500, warmupTime: 250, iterations: 10, warmupIterations: 5 };
const execute = createModuleRuntime().lifecycle.compile({
  name: "context-scaling",
  stages: [{ name: "handle", captureResult: true, hooks: [() => 42] }],
});
const cases = [0, 18, 120].map((size) => {
  let context: Context.Context<never> = Context.make(References.MinimumLogLevel, "None");
  for (let index = 0; index < size; index++) {
    context = Context.add(context, Context.Service<number>(`benchmark/ambient/${index}`), index);
  }
  const run = Effect.runPromiseWith(context);
  return {
    name: `compiled lifecycle / ${size} unused inherited services`,
    run: () => run(execute((store) => ({ store, result: undefined }))),
  };
});

beforeAll(async () => {
  for (const entry of cases) {
    expect(await entry.run()).toBe(42);
  }
});

it("lifecycle inherited-context scaling / one handler / Promise boundary", async ({ bench }) => {
  for (const entry of cases) {
    await bench(entry.name, entry.run).run(options);
  }
}, 120_000);
