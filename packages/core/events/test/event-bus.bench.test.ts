import type { ApplicationContext, ModuleClass } from "@efkit/core/contracts";
import type { LifecycleStore } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import { Module, UseLayer, UseModule, createModuleRuntime, serviceKey } from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { EventContext, HandlerClass } from "../src/index.js";
import { prepareEventBus } from "../src/events/prepare-event-bus.js";
import { EventBus, EventModule, On } from "../src/index.js";
import { parseEventPattern } from "../src/index.js";
import { reportMedianAsyncNs } from "./support/median-async.js";

/**
 * Synthetic component numbers for event-bus dispatch: per-operation selection
 * and execution costs on this machine, never application throughput. Skipped
 * during normal `pnpm test` runs; run with `pnpm bench:bus` (BENCH_SEAMS=1).
 */

const enabled = process.env.BENCH_SEAMS === "1";

@Module()
class Owner {}

const owner = Owner as ModuleClass;
const runner = createModuleRuntime().lifecycle;
const handlers = Array.from({ length: 32 }, (_, index) => {
  class Handler {
    handle() {
      return index;
    }
  }
  return Handler as unknown as HandlerClass & { handle(): number };
});

describe.skipIf(!enabled)("event bus bench", () => {
  it("measures literal, pattern and miss dispatch", async () => {
    const literalRoute = Symbol("ping");
    const patternRoute = Symbol("room1.{id}");
    const bus = prepareEventBus({
      routes: new Map([
        [
          literalRoute,
          {
            handler: { handle: (context: EventContext<unknown>) => context.store },
            before: [],
            after: [],
          },
        ],
        [patternRoute, { handler: { handle: () => "pattern" }, before: [], after: [] }],
      ]),
      runner,
      module: owner,
      matchers: new Map([
        [
          handlers[0] as HandlerClass,
          { event: literalRoute, matcher: { kind: "text", text: "ping" } },
        ],
        [
          handlers[1] as HandlerClass,
          {
            event: patternRoute,
            matcher: { kind: "pattern", pattern: parseEventPattern("room1.{id}") },
          },
        ],
      ]),
    });
    const literalHandlers = Object.freeze([handlers[0] as HandlerClass]);
    const patternHandlers = Object.freeze([handlers[1] as HandlerClass]);
    const allHandlers = Object.freeze([handlers[0] as HandlerClass, handlers[1] as HandlerClass]);
    const context = (store: LifecycleStore) => ({ input: "ping", store, result: undefined });

    const prepared = bus.prepareMessageDispatch(literalHandlers, {
      source: "events",
      module: owner,
    });
    await reportMedianAsyncNs("pre-bound literal dispatch", async () => {
      return await Effect.runPromise(prepared("ping", context));
    });
    await reportMedianAsyncNs("generic literal dispatch", async () => {
      return await Effect.runPromise(
        bus.dispatchMessageContextEffect("ping", literalHandlers, context as never),
      );
    });
    await reportMedianAsyncNs("pattern tier dispatch", async () => {
      return await Effect.runPromise(
        bus.dispatchMessageContextEffect("room1.42", patternHandlers, context as never),
      );
    });
    await reportMedianAsyncNs("selection miss (throws)", async () => {
      return await Effect.runPromise(
        bus.dispatchMessageContextEffect("absent", allHandlers, context as never),
      ).then(
        () => 0,
        () => 0,
      );
    });
    expect(bus.handlerCount).toBe(2);
    await bus.close();
  });
});

class Counter {
  value = 7;
}

@On("bench.plain")
class PlainHandler {
  handle() {
    return "plain";
  }
}

@On("bench.service-key")
class ServiceKeyHandler {
  *handle() {
    const counter = yield* serviceKey(Counter, this);
    return counter.value;
  }
}
// The class fact exactly as the compiler emits it (Vitest does not run the injection plugin).
Object.defineProperty(ServiceKeyHandler, Symbol.for("efkit:service-dependencies"), {
  value: Object.freeze({ dependencies: () => [Counter] }),
});

@Module()
@UseLayer(Counter)
@UseModule(EventModule.configure({ handlers: [PlainHandler] }))
class PlainRoot {}

@Module()
@UseLayer(Counter)
@UseModule(EventModule.configure({ handlers: [ServiceKeyHandler] }))
class ServiceKeyRoot {}

async function registered(
  root: ModuleClass,
  event: string,
  expected: unknown,
  body: (
    measure: (name: string, blocks?: number, inner?: number) => Promise<number>,
  ) => Promise<void>,
) {
  @Module()
  @UseModule(root)
  @UseModule(EventModule.configure({}))
  class Harness {
    async onApplicationExecute(_module: unknown, app: ApplicationContext) {
      const dispatch = app.get(EventBus).dispatchEffect(event);
      expect(await Effect.runPromise(dispatch)).toBe(expected);
      await body((name, blocks = 30, inner = 200) =>
        reportMedianAsyncNs(name, () => Effect.runPromise(dispatch), inner, blocks),
      );
    }
  }
  await Effect.runPromise(createApplication(Harness));
}

async function measureRegistered(
  name: string,
  root: ModuleClass,
  event: string,
  expected: unknown,
): Promise<void> {
  await registered(root, event, expected, async (measure) => {
    await measure(name);
  });
}

function median(values: number[]): number {
  return values.sort((left, right) => left - right)[Math.floor(values.length / 2)]!;
}

describe.skipIf(!enabled)("registered dispatch bench", () => {
  it("measures handlers registered through EventModule in a bootstrapped application", async () => {
    await measureRegistered("registered plain dispatch", PlainRoot, "bench.plain", "plain");
  });
});

describe.skipIf(!enabled)("registered serviceKey read bench", () => {
  it("measures a bound serviceKey read", async () => {
    const serviceKeyBlocks: number[] = [];
    await registered(ServiceKeyRoot, "bench.service-key", 7, async (measure) => {
      for (let round = 0; round < 5; round++) {
        serviceKeyBlocks.push(await measure("registered serviceKey read", 10, 1000));
      }
    });
    process.stderr.write(
      `registered serviceKey read (median of blocks): ${median(serviceKeyBlocks).toFixed(0)} ns/op\n`,
    );
  });
});

class MethodToken {}
class KeyToken {}

const startupProviders = Array.from({ length: 128 }, () => {
  class Provider {
    *read() {
      return [readMethod(this), yield* serviceKey(KeyToken, this)] as const;
    }
  }
  const readMethod = methodDependency(
    Object.getOwnPropertyDescriptor(Provider.prototype, "read")!.value,
    MethodToken,
  );
  Object.defineProperty(Provider, Symbol.for("efkit:service-dependencies"), {
    value: Object.freeze({ dependencies: () => [KeyToken] }),
  });
  return Provider;
});

@Module()
@UseLayer(MethodToken)
@UseLayer(KeyToken)
class StartupRoot {
  async onApplicationExecute(_module: unknown, app: ApplicationContext) {
    const instance = app.get(startupProviders[0]!);
    const [method, key] = await Effect.runPromise(Effect.gen(() => instance.read()));
    expect(method).toBe(app.get(MethodToken));
    expect(key).toBe(app.get(KeyToken));
  }
}
@Module()
@UseLayer(MethodToken)
@UseLayer(KeyToken)
class MeasuredStartupRoot {}
for (const provider of startupProviders) {
  UseLayer(provider)(StartupRoot);
  UseLayer(provider)(MeasuredStartupRoot);
}

describe.skipIf(!enabled)("synthetic startup and shutdown bench", () => {
  it("measures planning and binding for 128 class providers", async () => {
    await Effect.runPromise(createApplication(StartupRoot));
    const median = await reportMedianAsyncNs(
      "synthetic startup + shutdown",
      async () => {
        await Effect.runPromise(createApplication(MeasuredStartupRoot));
      },
      10,
      30,
    );
    expect(median).toBeGreaterThan(0);
  });
});
