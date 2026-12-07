import type { ModuleContext } from "@efkit/core";
import type { EventContext } from "@efkit/events";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { EventBus, EventModule, On } from "@efkit/events";
import { Effect } from "effect";

/**
 * Dispatch-temperature benchmark: startup, cold-start
 * and warm-start over the same event-count fixtures as item 2, measured at the
 * bus level so wire overhead cannot mask the dispatch machinery. Lifecycles
 * compile lazily and memoize on first dispatch; tries build at bootstrap.
 * Run with `pnpm bench:temps`.
 */

const counts = [1, 32, 512, 2048] as const;
const warmRepeats = 20;
const rounds = 7;

/** Distinct pattern shapes: static head + param — never ambiguous. */
const literalFor = (index: number) => `evt${index}`;
const patternFor = (index: number) => `room${index}.{id}`;
const keyFor = (index: number, mix: Mix) => (mix === "map" ? literalFor(index) : `room${index}.42`);

type Mix = "map" | "pattern";

function buildRoot(count: number, mix: Mix, execute: (module: ModuleContext) => Promise<void>) {
  const handlers = Array.from({ length: count }, (_, index) => {
    const name = mix === "map" ? literalFor(index) : patternFor(index);
    class Handler {
      handle(context: EventContext) {
        return context.metadata.eventName;
      }
    }
    On(name)(Handler);
    Object.defineProperty(Handler, "name", { value: `Bench${index}` });
    return Handler;
  });
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module);
    }
  }
  Module()(Root);
  UseModule(EventModule.configure({ handlers }))(Root);
  return Root;
}

async function measure(count: number, mix: Mix) {
  let startupStarted = 0;
  let result!: {
    startupMs: number;
    coldP50: number;
    coldP99: number;
    coldMax: number;
    warmMedian: number;
  };
  const Root = buildRoot(count, mix, async (module) => {
    const startupMs = performance.now() - startupStarted;
    const bus = module.get(EventBus);
    // Cold start: first dispatch per event — route compilation plus the
    // first trie walk. Reported as a distribution across all N events.
    const cold: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const key = keyFor(index, mix);
      const started = performance.now();
      await bus.dispatch(key);
      cold.push(performance.now() - started);
    }
    cold.sort((a, b) => a - b);
    const coldP = (p: number) => cold[Math.min(cold.length - 1, Math.floor(cold.length * p))]!;
    // Warm start: steady-state dispatch on the memoized execution, median of
    // rounds over every event.
    const warm: number[] = [];
    for (let round = 0; round < rounds; round += 1) {
      const started = performance.now();
      for (let index = 0; index < count; index += 1) {
        await bus.dispatch(keyFor(index, mix));
      }
      warm.push((performance.now() - started) / count);
    }
    warm.sort((a, b) => a - b);
    const warmMedian = warm[Math.floor(warm.length / 2)]!;
    void warmRepeats;
    result = {
      startupMs,
      coldP50: coldP(0.5),
      coldP99: coldP(0.99),
      coldMax: cold.at(-1)!,
      warmMedian,
    };
  });
  startupStarted = performance.now();
  await Effect.runPromise(createApplication(Root, { app: { logger: { level: "None" } } }));
  return result;
}

const pad = (value: string, width: number) => value.padEnd(width);
console.log(
  `dispatch temperatures — bus level, lazy compile memoized (rounds=${rounds}, per-count events)`,
);
console.log(
  pad("count", 8) +
    pad("mix", 9) +
    pad("startup", 12) +
    pad("cold p50", 12) +
    pad("cold p99", 12) +
    pad("cold max", 12) +
    "warm p50",
);
for (const mix of ["map", "pattern"] as const) {
  for (const count of counts) {
    const r = await measure(count, mix);
    console.log(
      pad(String(count), 8) +
        pad(mix, 9) +
        pad(`${r.startupMs.toFixed(1)}ms`, 12) +
        pad(`${r.coldP50.toFixed(3)}ms`, 12) +
        pad(`${r.coldP99.toFixed(3)}ms`, 12) +
        pad(`${r.coldMax.toFixed(3)}ms`, 12) +
        `${r.warmMedian.toFixed(3)}ms`,
    );
  }
}
