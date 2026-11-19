import { createModuleRuntime } from "@effex/core";
import { CurrentLifecycleContext, EventTiming } from "@effex/core/runtime";
import { Clock, Effect, Logger, References } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { EventBus } from "../src/index.js";
import type { EventContext } from "../src/index.js";
import type { TimingRecord } from "@effex/core/contracts";

afterEach(() => vi.unstubAllEnvs());

interface RequestContext extends EventContext<string> {
  readonly requestId: string;
  shared?: object;
}

interface RouteContext extends RequestContext {
  readonly route: string;
}

it.each(["1", "0"])(
  "inherits event context without sharing stores and records a tree only with timing=%s",
  async (enabled) => {
    vi.stubEnv("EFFEX_TRACE_TIMING", enabled);
    const bus = new EventBus(new Map(), createModuleRuntime().lifecycle);
    const clock = Clock.Clock.defaultValue();
    let monotonicReads = 0;
    const observedClock = {
      currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe(),
      currentTimeMillis: clock.currentTimeMillis,
      currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
      currentTimeNanos: clock.currentTimeNanos,
      monotonicTimeNanos: clock.monotonicTimeNanos,
      sleep: clock.sleep.bind(clock),
      monotonicTimeNanosUnsafe: () => {
        monotonicReads++;
        return clock.monotonicTimeNanosUnsafe();
      },
    };
    let parent: RequestContext | undefined;
    let child: RouteContext | undefined;
    const calls: string[] = [];
    const route = bus.prepareEvent<RouteContext>(
      Symbol("Route"),
      {
        before: [
          {
            name: "validate",
            hooks: [
              (context) => {
                child = context;
                calls.push("validate");
                expect(context.shared).toBe(parent?.shared);
                expect(context.parent).toBe(parent);
                expect(Object.getPrototypeOf(context)).toBe(parent);
                expect(context.store).not.toBe(parent?.store);
                expect(context.metadata.causationId).toBe(parent?.metadata.invocationId);
                expect(context.metadata.correlationId).toBe("workflow");
                return Effect.addFinalizer(() =>
                  Effect.sync(() => {
                    calls.push("route.cleanup");
                  }),
                );
              },
            ],
          },
        ],
        handler: {
          handle(context) {
            calls.push("route");
            context.store.set(Symbol.for("test-child"), 1);
            return `${context.requestId}:${context.route}`;
          },
        },
        after: [
          {
            name: "result",
            hooks: [
              (context) => {
                if (typeof context.result !== "string") {
                  throw new TypeError("Expected route result text");
                }
                context.result = `${context.result}!`;
                calls.push("result");
              },
            ],
          },
        ],
      },
      { source: "test" },
    );
    const request = bus.prepareEvent<RequestContext>(
      Symbol("Request"),
      {
        before: [
          {
            name: "request",
            hooks: [
              (context) => {
                parent = context;
                context.shared = {};
                calls.push("request");
              },
            ],
          },
        ],
        handler: {
          handle(context) {
            return Effect.gen(function* () {
              expect(yield* CurrentLifecycleContext).toBe(context);
              const output = yield* route((store) => ({
                input: "route input",
                requestId: context.requestId,
                route: "/example",
                store,
                result: undefined,
              }));
              expect(context.store.has(Symbol.for("test-child"))).toBe(false);
              return output;
            });
          },
        },
        after: [
          {
            name: "response",
            hooks: [
              () => {
                calls.push("response");
              },
            ],
          },
        ],
      },
      { source: "test", correlationId: "workflow" },
    );
    const logger = Logger.layer([Logger.make(() => {})]);
    const result = await Effect.runPromise(
      request((store) => ({
        input: "request input",
        requestId: "req-1",
        store,
        result: undefined,
      })).pipe(
        Effect.provide(logger),
        Effect.provideService(Clock.Clock, observedClock),
        Effect.provideService(References.MinimumLogLevel, "Debug"),
      ),
    );
    expect(result).toBe("req-1:/example!");
    expect(calls).toEqual(["request", "validate", "route", "result", "route.cleanup", "response"]);
    expect(parent?.input).toBe("request input");
    expect(parent?.metadata.invocationId).not.toBe(child?.metadata.invocationId);
    if (enabled === "0") {
      expect(parent?.timings).toBeUndefined();
      expect(child?.timings).toBeUndefined();
      expect(monotonicReads).toBe(0);
    } else {
      expect(monotonicReads).toBeGreaterThan(0);
      expect(parent?.timings).toBe(child?.timings);
      const records = parent!.timings!;
      const byName = new Map<string, TimingRecord>();
      const visit = (nodes: readonly TimingRecord[]) => {
        for (const record of nodes) {
          byName.set(record.name, record);
          expect(record.durationMs).toEqual(expect.any(Number));
          expect(record.outcome).toBe("completed");
          for (const nested of record.children) {
            expect(nested.parentId).toBe(record.id);
          }
          visit(record.children);
        }
      };
      for (const record of records) {
        expect(records[record.id]).toBe(record);
      }
      visit(records[0] ? [records[0]] : []);
      const outer = byName.get("Symbol(Request)");
      const inner = byName.get("Symbol(Route)");
      expect(outer).toBeDefined();
      expect(inner).toBeDefined();
      expect(byName.get("event:Symbol(Route):validate")?.kind).toBe("stage");
      expect([...byName.values()].some((record) => record.kind === "hook")).toBe(true);
      expect(inner!.durationMs!).toBeLessThanOrEqual(outer!.durationMs!);
    }
  },
);

it("keeps overlapping operation timing trees and data isolated, including failed cleanup", async () => {
  vi.stubEnv("EFFEX_TRACE_TIMING", "1");
  const bus = new EventBus(new Map(), createModuleRuntime().lifecycle);
  const contexts: EventContext<string>[] = [];
  const failure = new Error("failed cleanup");
  const dispatch = bus.prepareEvent<EventContext<string>>(Symbol("Operation"), {
    before: [],
    handler: {
      handle(context) {
        contexts.push(context);
        return Effect.andThen(
          Effect.addFinalizer(() => (context.input === "bad" ? Effect.die(failure) : Effect.void)),
          Effect.succeed(context.input),
        );
      },
    },
    after: [],
  });
  const runs = ["good", "bad"].map((input) =>
    Effect.exit(dispatch((store) => ({ input, store, result: undefined }))),
  );
  const outcomes = await Effect.runPromise(
    Effect.all(runs, { concurrency: "unbounded" }).pipe(
      Effect.provide(Logger.layer([Logger.make(() => {})])),
      Effect.provideService(References.MinimumLogLevel, "Debug"),
    ),
  );
  expect(outcomes.map((exit) => exit._tag)).toEqual(["Success", "Failure"]);
  expect(contexts[0]?.parent).toBeUndefined();
  expect(contexts[1]?.parent).toBeUndefined();
  expect(contexts[0]?.timings).not.toBe(contexts[1]?.timings);
  const failed = contexts.find((context) => context.input === "bad");
  expect(failed?.timings?.[0]?.outcome).toBe("failed");
  expect(await Effect.runPromise(EventTiming.read)).toBeUndefined();
});
