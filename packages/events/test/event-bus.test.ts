import type { ModuleClass } from "@efkit/core/contracts";
import type { LifecycleStore } from "@efkit/core/contracts";
import { Module, createModuleRuntime } from "@efkit/core";
import { Cause, Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { EventContext, EventMatcher, HandlerClass } from "../src/index.js";
import { prepareEventBus } from "../src/events/prepare-event-bus.js";
import { parseEventPattern } from "../src/index.js";

/** The real lifecycle runner: compiled dispatches run exactly as in composition. */
const runner = createModuleRuntime().lifecycle;

@Module()
class Owner {}

const owner = Owner as ModuleClass;

const text = (name: string): EventMatcher => ({ kind: "text", text: name });

const pattern = (declaration: string): EventMatcher => ({
  kind: "pattern",
  pattern: parseEventPattern(declaration),
});

const contextFactory = (store: LifecycleStore) => ({ input: "ping", store, result: undefined });

describe("EventBus (prepare-event-bus seam)", () => {
  const ping = Symbol("ping");

  it("selects, compiles and executes a literal dispatch", async () => {
    const runs: string[] = [];
    class Handler {
      handle(context: EventContext<unknown>) {
        runs.push(context.metadata.eventName);
        return "pong";
      }
    }
    const bus = prepareEventBus({
      routes: new Map([[ping, { handler: new Handler(), before: [], after: [] }]]),
      runner,
      module: owner,
      matchers: new Map([[Handler as HandlerClass, { event: ping, matcher: text("ping") }]]),
    });
    const result = await Effect.runPromise(
      bus.dispatchMessageContextEffect("ping", [Handler as HandlerClass], contextFactory),
    );
    expect(result).toBe("pong");
    expect(runs).toEqual(["ping"]);
  });

  it("dispatch metadata carries fresh identity per dispatch", async () => {
    const metadata: { invocationId: string; causationId: string }[] = [];
    class Handler {
      handle(context: EventContext<unknown>) {
        metadata.push({
          invocationId: context.metadata.invocationId,
          causationId: context.metadata.causationId ?? "",
        });
        return "ok";
      }
    }
    const bus = prepareEventBus({
      routes: new Map([[ping, { handler: new Handler(), before: [], after: [] }]]),
      runner,
      matchers: new Map([[Handler as HandlerClass, { event: ping, matcher: text("ping") }]]),
    });
    for (let index = 0; index < 2; index += 1) {
      await Effect.runPromise(
        bus.dispatchMessageContextEffect("ping", [Handler as HandlerClass], contextFactory),
      );
    }
    expect(metadata[0]!.invocationId).not.toBe(metadata[1]!.invocationId);
    expect(metadata[0]!.invocationId).not.toBe("");
  });

  it("routes pattern declarations through the pattern tier and fills params", async () => {
    let touched: EventContext<unknown> | undefined;
    class Handler {
      handle(context: EventContext<unknown>) {
        touched = context;
        return "pattern";
      }
    }
    const declaration = Symbol("room1.{id}");
    const bus = prepareEventBus({
      routes: new Map([[declaration, { handler: new Handler(), before: [], after: [] }]]),
      runner,
      matchers: new Map([
        [Handler as HandlerClass, { event: declaration, matcher: pattern("room1.{id}") }],
      ]),
    });
    const result = await Effect.runPromise(
      bus.dispatchMessageContextEffect("room1.42", [Handler as HandlerClass], contextFactory),
    );
    expect(result).toBe("pattern");
    expect({ ...touched?.params }).toEqual({ id: "42" });
  });

  it("keeps dispatch-time ambiguity and miss error identities", async () => {
    class First {
      handle() {
        return "a";
      }
    }
    class Second {
      handle() {
        return "b";
      }
    }
    const firstRoute = Symbol("ping");
    const secondRoute = Symbol("ping");
    const bus = prepareEventBus({
      routes: new Map([
        [firstRoute, { handler: new First(), before: [], after: [] }],
        [secondRoute, { handler: new Second(), before: [], after: [] }],
      ]),
      runner,
      matchers: new Map([
        [First as HandlerClass, { event: firstRoute, matcher: text("ping") }],
        [Second as HandlerClass, { event: secondRoute, matcher: text("ping") }],
      ] as const),
    });
    await expect(
      Effect.runPromise(
        bus.dispatchMessageContextEffect(
          "ping",
          [First as HandlerClass, Second as HandlerClass],
          contextFactory,
        ),
      ),
    ).rejects.toThrow("Multiple handlers match");
    await expect(
      Effect.runPromise(
        bus.dispatchMessageContextEffect(
          "miss",
          [First as HandlerClass, Second as HandlerClass],
          contextFactory,
        ),
      ),
    ).rejects.toThrow("No handler registered");
  });

  it("rejects new dispatches after stop, and drain settles in-flight work", async () => {
    const { Handler, routes } = (() => {
      class Handler {
        handle() {
          return "pong";
        }
      }
      return {
        Handler: Handler as HandlerClass,
        routes: new Map([[ping, { handler: new Handler(), before: [], after: [] }]]),
      };
    })();
    const bus = prepareEventBus({
      routes,
      runner,
      matchers: new Map([[Handler, { event: ping, matcher: text("ping") }]]),
    });
    bus.stop();
    await expect(
      Effect.runPromise(bus.dispatchMessageContextEffect("ping", [Handler], contextFactory)),
    ).rejects.toThrow("EventBus is shut down");
    await bus.drain();
    await bus.close();
  });

  it("error routes dispatch on squashed causes; reportError fails with the original cause", async () => {
    const handled: unknown[] = [];
    const bus = prepareEventBus({
      routes: new Map(),
      runner,
      module: owner,
      errors: {
        root: owner,
        routes: new Map([
          [
            owner,
            [
              {
                handler: {
                  handle: (context: EventContext<unknown>) => {
                    handled.push(context.input);
                    return "handled";
                  },
                },
                matches: (squash: unknown) =>
                  typeof squash === "object" &&
                  squash !== null &&
                  (squash as { code?: string }).code === "boom",
                fallback: false,
              },
            ],
          ],
        ]),
      },
    });
    const failure = Object.assign(new Error("origin"), { code: "boom" });
    const program = bus.reportError(Cause.fail(failure), {
      module: owner,
      source: "events",
      step: "test",
    });
    await expect(Effect.runPromise(program as Effect.Effect<never>)).rejects.toBe(failure);
    expect(handled).toEqual([failure]);
  });

  it("prepareMessageDispatch pre-binds unambiguous literals; misses and shutdown keep identities", async () => {
    class Handler {
      handle() {
        return "first";
      }
    }
    const bus = prepareEventBus({
      routes: new Map([[ping, { handler: new Handler(), before: [], after: [] }]]),
      runner,
      module: owner,
      matchers: new Map([[Handler as HandlerClass, { event: ping, matcher: text("ping") }]]),
    });
    const prepared = bus.prepareMessageDispatch([Handler as HandlerClass], {
      source: "events",
      module: owner,
    });
    expect(await Effect.runPromise(prepared("ping", contextFactory))).toBe("first");
    await expect(Effect.runPromise(prepared("miss", contextFactory))).rejects.toThrow(
      "No handler registered",
    );
    bus.stop();
    await expect(Effect.runPromise(prepared("ping", contextFactory))).rejects.toThrow(
      "EventBus is shut down",
    );
  });
});
