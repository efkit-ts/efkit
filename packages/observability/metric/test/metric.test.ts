import type { ModuleContext } from "@efkit/core";
import type { EventLifecycle, HandlerClass } from "@efkit/events";
import { it } from "@effect/vitest";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { DispatcherLifecycle, EventBus, EventModule, Middleware, On, OnStage } from "@efkit/events";
import { Data, Effect, Metric as EffectMetric } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect } from "vitest";
import { Metric, MetricKind } from "../src/index.js";

class Boom extends Data.TaggedError("Boom") {}

const Lifecycle = { before: ["guard", "validate"], after: ["result"] } as const;

@Middleware()
class Slow {
  @OnStage(Lifecycle, "validate")
  validate() {
    return TestClock.adjust("20 millis");
  }
}

const series = (name: string) =>
  Effect.map(EffectMetric.snapshot, (snapshots) =>
    snapshots
      .filter((snapshot) => snapshot.id === name)
      .map(({ attributes, state }) => ({ attributes, state })),
  );

const run = (
  handlers: readonly HandlerClass[],
  body: (bus: EventBus) => Effect.Effect<void, unknown>,
  lifecycle: EventLifecycle = Lifecycle,
) => {
  @Module()
  @UseModule(
    EventModule.configure({
      handlers,
      lifecycle,
      middleware: lifecycle === Lifecycle ? [Slow] : [],
    }),
  )
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return body(module.get(EventBus));
    }
  }
  return createApplication(Root).pipe(
    Effect.provideService(EffectMetric.MetricRegistry, new Map()),
  );
};

describe("@Metric", () => {
  it.effect("counts each execution with its outcome and identity attributes", () => {
    let fail = false;
    return run(
      [
        (() => {
          @Metric(MetricKind.Counter, {
            name: "orders_total",
            description: "Orders",
            attributes: { plan: "free" },
          })
          @On("order")
          class Order {
            handle() {
              if (fail) {
                throw new Error("rejected");
              }
            }
          }
          return Order;
        })(),
      ],
      (bus) =>
        Effect.gen(function* () {
          yield* bus.dispatchEffect("order");
          yield* bus.dispatchEffect("order");
          fail = true;
          yield* Effect.flip(bus.dispatchEffect("order"));
          const counts = yield* series("orders_total");
          expect(counts).toEqual([
            {
              attributes: {
                plan: "free",
                handler: "Order",
                lifecycle: "event:order",
                outcome: "success",
              },
              state: expect.objectContaining({ count: 2 }),
            },
            {
              attributes: {
                plan: "free",
                handler: "Order",
                lifecycle: "event:order",
                outcome: "failure",
              },
              state: expect.objectContaining({ count: 1 }),
            },
          ]);
        }),
    );
  });

  it.effect("times the whole lifecycle and each listed stage separately", () =>
    run(
      [
        (() => {
          @Metric(MetricKind.Timer, { name: "scan_duration" })
          @Metric(MetricKind.Timer, { name: "scan_stage_duration", stages: ["validate", "handle"] })
          @On("scan")
          class Scan {
            handle() {
              return TestClock.adjust("50 millis");
            }
          }
          return Scan;
        })(),
      ],
      (bus) =>
        Effect.gen(function* () {
          yield* bus.dispatchEffect("scan");
          const [whole] = yield* series("scan_duration");
          expect(whole).toMatchObject({
            attributes: { handler: "Scan", outcome: "success", time_unit: "milliseconds" },
            state: { count: 1, sum: 70 },
          });
          const stages = yield* series("scan_stage_duration");
          expect(
            stages.map(({ attributes, state }) => [attributes?.stage, attributes?.outcome, state]),
          ).toEqual([
            ["validate", "success", expect.objectContaining({ count: 1, sum: 20 })],
            ["handle", "success", expect.objectContaining({ count: 1, sum: 50 })],
          ]);
        }),
    ),
  );

  it.effect("records a failed stage and returns in-flight gauges to zero", () => {
    let observed: unknown;
    return run(
      [
        (() => {
          @Metric(MetricKind.InFlight, { name: "jobs_in_flight" })
          @Metric(MetricKind.Timer, { name: "job_handle_duration", stages: ["handle"] })
          @On("job")
          class Job {
            handle() {
              return Effect.gen(function* () {
                observed = (yield* series("jobs_in_flight"))[0]?.state;
                yield* TestClock.adjust("5 millis");
                return yield* Effect.fail(new Boom());
              });
            }
          }
          return Job;
        })(),
      ],
      (bus) =>
        Effect.gen(function* () {
          yield* Effect.exit(bus.dispatchEffect("job"));
          expect(observed).toEqual({ value: 1 });
          expect((yield* series("jobs_in_flight"))[0]?.state).toEqual({ value: 0 });
          expect((yield* series("job_handle_duration"))[0]).toMatchObject({
            attributes: { stage: "handle", outcome: "failure" },
            state: { count: 1, sum: 5 },
          });
        }),
      DispatcherLifecycle,
    );
  });

  it.effect("leaves handlers without @Metric unmeasured", () =>
    run(
      [
        (() => {
          @On("plain")
          class Plain {
            handle() {
              return "ok";
            }
          }
          return Plain;
        })(),
      ],
      (bus) =>
        Effect.gen(function* () {
          expect(yield* bus.dispatchEffect("plain")).toBe("ok");
          expect(yield* EffectMetric.snapshot).toEqual([]);
        }),
    ),
  );

  it("rejects reserved attributes, empty stages and boundaries outside a timer", () => {
    expect(() => Metric(MetricKind.Counter, { name: "x", attributes: { outcome: "ok" } })).toThrow(
      /reserved/,
    );
    expect(() => Metric(MetricKind.Counter, { name: "x", stages: [] })).toThrow(/stages/);
    expect(() => Metric(MetricKind.Counter, { name: "x", boundaries: [1] })).toThrow(/boundaries/);
  });
});
