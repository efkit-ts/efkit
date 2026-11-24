import type { ModuleClass } from "@effex/core/contracts";
import type { LifecycleStore } from "@effex/core/contracts";
import { Module, createModuleRuntime } from "@effex/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { EventContext, HandlerClass } from "../src/index.js";
import { prepareEventBus } from "../src/events/prepare-event-bus.js";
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
