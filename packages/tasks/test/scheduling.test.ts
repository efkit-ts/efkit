import type { ModuleContext, ServiceClass } from "@efkit/core";
import type { EventErrorContext, HandlerClass } from "@efkit/events";
import type { ScheduleContext, TaskContext, TaskService } from "@efkit/tasks";
import { describe, expect, it } from "@effect/vitest";
import { createApplication } from "@efkit/app";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { OnError } from "@efkit/events";
import {
  every,
  InvalidTaskSchedule,
  inProcessTasks,
  OnSchedule,
  OnTask,
  TaskQueueFull,
  TaskUnavailable,
  UnknownTaskSchedule,
  UseTasks,
} from "@efkit/tasks";
import { Clock, Cause, Deferred, Duration, Effect, Exit, Fiber } from "effect";
import { Schema } from "effect";
import { TestClock } from "effect/testing";
import { payload } from "./support/payload.js";

const Order = Schema.Struct({ orderId: Schema.Number });
const Report = Schema.Struct({ at: Schema.DateFromString });
const schemas = { order: Order, report: Report } as const;
const orderSchemas = { order: Order } as const;
type Schemas = typeof schemas;

const MINUTE = 60_000;
/** The cron `0 * * * *` fires when the epoch minute turns. */
const minuteAfter = (start: number, count = 1) => (Math.floor(start / MINUTE) + count) * MINUTE;

interface Run {
  readonly task: string;
  readonly input: unknown;
}

const settle = <A, E>(done: Deferred.Deferred<A, E>, value: A): boolean =>
  Deferred.doneUnsafe(done, Effect.succeed(value));

/** Let resumed timers, the controller and the worker take their turns. */
const turns = Effect.gen(function* () {
  for (let index = 0; index < 20; index++) {
    yield* Effect.yieldNow;
  }
});

function run<A>(
  root: (execute: (module: ModuleContext) => Effect.Effect<void, unknown>) => ServiceClass,
  body: (module: ModuleContext) => Effect.Effect<A, unknown>,
) {
  return Effect.gen(function* () {
    const done = yield* Deferred.make<A, unknown>();
    const execute = (module: ModuleContext) =>
      Effect.asVoid(Effect.onExit(body(module), (exit) => Deferred.done(done, exit)));
    const fiber = yield* Effect.forkChild(createApplication(root(execute)));
    const stopped = Effect.flatMap(
      Effect.andThen(Fiber.interrupt(fiber), Fiber.await(fiber)),
      (exit) => {
        if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
          return Effect.failCause(exit.cause);
        }
        return Effect.void;
      },
    );
    return yield* Effect.ensuring(
      Effect.raceFirst(
        Deferred.await(done),
        Effect.andThen(
          Fiber.join(fiber),
          Effect.die("Application exited before execute completed"),
        ),
      ),
      Effect.orDie(stopped),
    );
  });
}

describe("application test runner", () => {
  it.effect("propagates startup failure without waiting for execute", () =>
    Effect.gen(function* () {
      const result = yield* Effect.exit(
        run(
          (execute) => {
            @Module()
            class Root {
              onStartupStart() {
                return Effect.die(new Error("startup failed"));
              }
              onApplicationExecute(module: ModuleContext) {
                return execute(module);
              }
            }
            return Root;
          },
          () => Effect.void,
        ),
      );
      expect(Exit.isFailure(result) && Cause.pretty(result.cause)).toContain("startup failed");
    }),
  );

  it.effect("propagates shutdown failure", () =>
    Effect.gen(function* () {
      const result = yield* Effect.exit(
        run(
          (execute) => {
            @Module()
            class Root {
              onApplicationExecute(module: ModuleContext) {
                return execute(module);
              }
              onShutdownDispose() {
                return Effect.die(new Error("shutdown failed"));
              }
            }
            return Root;
          },
          () => Effect.void,
        ),
      );
      expect(Exit.isFailure(result) && Cause.pretty(result.cause)).toContain("shutdown failed");
    }),
  );
});

/** One registration with an order task, a report task and a schedule that fires every minute. */
function rig(
  options: {
    readonly tick?: boolean;
    readonly maxPending?: number;
    readonly errorHandlers?: readonly HandlerClass[];
  } = {},
) {
  const runs: Run[] = [];
  let now = (): number => 0;
  const gate = Deferred.makeUnsafe<void, never>();
  const started = Deferred.makeUnsafe<void, never>();
  @OnTask("order")
  @payload(Order)
  class HandleOrder {
    *handle(context: TaskContext<typeof Order>) {
      if (context.payload.orderId === 1) {
        settle(started, undefined);
        yield* Deferred.await(gate);
      }
      runs.push({ task: "order", input: context.payload });
    }
  }
  @OnTask("report")
  @payload(Report)
  class HandleReport {
    handle(context: TaskContext<typeof Report>) {
      runs.push({ task: "report", input: context.payload });
    }
  }
  @OnSchedule(every(1, "minutes"), { id: "tick" })
  class Tick {
    handle(context: ScheduleContext) {
      runs.push({ task: "tick", input: context.payload });
    }
  }
  const handlers =
    options.tick === true ? [HandleOrder, HandleReport, Tick] : [HandleOrder, HandleReport];
  const tasks = inProcessTasks<typeof schemas>(
    options.maxPending === undefined ? {} : { maxPending: options.maxPending },
  );
  const Tasks = createToken<TaskService<Schemas>>("tasks");
  const root = (execute: (module: ModuleContext) => Effect.Effect<void, unknown>) => {
    @Module()
    @UseTasks({
      adapter: tasks,
      token: Tasks,
      handlers,
      schemas,
      ...(options.errorHandlers !== undefined && { errorHandlers: options.errorHandlers }),
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return execute(module);
      }
    }
    return Root;
  };
  return {
    root,
    Tasks,
    tasks,
    runs,
    gate,
    started,
    useClock(clock: Clock.Clock) {
      now = () => clock.currentTimeMillisUnsafe();
    },
    get now() {
      return now();
    },
  };
}

describe("scheduleTask with the in-process adapter", () => {
  it.effect("runs once at `at`, not before, with the input decoded", () =>
    Effect.gen(function* () {
      const r = rig();
      yield* run(r.root, (module) =>
        Effect.gen(function* () {
          const clock = yield* Clock.Clock;
          r.useClock(clock);
          const start = clock.currentTimeMillisUnsafe();
          const service = module.get(r.Tasks);
          const at = start + 90_000;
          const id = yield* Effect.promise(() =>
            service.scheduleTask("report", { id: "once", at: new Date(at) }, { at: "2027-01-01" }),
          );
          expect(id).toBe("once");
          yield* TestClock.adjust(Duration.millis(89_999));
          yield* turns;
          expect(r.runs).toEqual([]);
          yield* TestClock.adjust(Duration.millis(1));
          yield* turns;
          expect(r.runs).toEqual([
            { task: "report", input: { at: new Date("2027-01-01T00:00:00.000Z") } },
          ]);
          expect(r.now).toBe(at);
          yield* TestClock.adjust(Duration.hours(1));
          yield* turns;
          expect(r.runs).toHaveLength(1);
        }),
      );
    }),
  );

  it.effect("repeats from the call, and from `at` when both are given", () =>
    Effect.gen(function* () {
      const r = rig();
      yield* run(r.root, (module) =>
        Effect.gen(function* () {
          const clock = yield* Clock.Clock;
          const start = clock.currentTimeMillisUnsafe();
          const first = minuteAfter(start);
          const service = module.get(r.Tasks);
          yield* Effect.promise(() =>
            service.scheduleTask(
              "order",
              { id: "minutely", repeat: every(1, "minutes") },
              { orderId: 2 },
            ),
          );
          // `at` is not a cron instant: the first occurrence is the first instant at or after it.
          yield* Effect.promise(() =>
            service.scheduleTask(
              "order",
              { id: "both", at: new Date(first + 30_000), repeat: every(1, "minutes") },
              {
                orderId: 3,
              },
            ),
          );
          yield* TestClock.adjust(Duration.millis(first - start - 1));
          yield* turns;
          expect(r.runs).toEqual([]);
          yield* TestClock.adjust(Duration.millis(1));
          yield* turns;
          expect(r.runs).toEqual([{ task: "order", input: { orderId: 2 } }]);
          yield* TestClock.adjust(Duration.seconds(30));
          yield* turns;
          expect(r.runs).toEqual([{ task: "order", input: { orderId: 2 } }]);
          yield* TestClock.adjust(Duration.seconds(30));
          yield* turns;
          // Both fire at the second boundary; which one is queued first follows timer registration.
          const orderId = (run: Run) => (run.input as { orderId: number }).orderId;
          expect([...r.runs].sort((left, right) => orderId(left) - orderId(right))).toEqual([
            { task: "order", input: { orderId: 2 } },
            { task: "order", input: { orderId: 2 } },
            { task: "order", input: { orderId: 3 } },
          ]);
        }),
      );
    }),
  );

  it.effect("runs a past `at` as soon as the worker can", () =>
    Effect.gen(function* () {
      const r = rig();
      yield* run(r.root, (module) =>
        Effect.gen(function* () {
          const clock = yield* Clock.Clock;
          const service = module.get(r.Tasks);
          yield* Effect.promise(() =>
            service.scheduleTask(
              "order",
              { id: "late", at: new Date(clock.currentTimeMillisUnsafe() - 5_000) },
              {
                orderId: 4,
              },
            ),
          );
          yield* turns;
          expect(r.runs).toEqual([{ task: "order", input: { orderId: 4 } }]);
        }),
      );
    }),
  );

  it.effect("rejects an invalid date or cron before acceptance, and arms nothing", () =>
    Effect.gen(function* () {
      const r = rig({ tick: true });
      yield* run(r.root, (module) =>
        Effect.gen(function* () {
          const clock = yield* Clock.Clock;
          const service = module.get(r.Tasks);
          const at = new Date(clock.currentTimeMillisUnsafe() + MINUTE);
          yield* Effect.promise(() =>
            expect(
              service.scheduleTask("order", { id: "x", at: new Date("nope") }, { orderId: 1 }),
            ).rejects.toBeInstanceOf(InvalidTaskSchedule),
          );
          yield* Effect.promise(() =>
            expect(
              service.scheduleTask("order", { id: "x", repeat: "every day" }, { orderId: 1 }),
            ).rejects.toBeInstanceOf(InvalidTaskSchedule),
          );
          yield* Effect.promise(() =>
            expect(
              service.scheduleTask("order", { id: "tick", at }, { orderId: 1 }),
            ).rejects.toThrow(/belongs to an @OnSchedule handler/),
          );
          yield* Effect.promise(() =>
            expect(
              service.scheduleTask("order", { id: "bad:id", at }, { orderId: 1 }),
            ).rejects.toBeInstanceOf(InvalidTaskSchedule),
          );
          yield* TestClock.adjust(Duration.hours(3));
          yield* turns;
          // Only the declared schedule ran; nothing was armed for the rejected calls.
          expect(r.runs.filter((run) => run.task === "order")).toEqual([]);
          expect(r.runs.filter((run) => run.task === "tick").length).toBe(180);
        }),
      );
    }),
  );

  it.effect("replaces a schedule when its id is used again: new timing and new input", () =>
    Effect.gen(function* () {
      const r = rig();
      yield* run(r.root, (module) =>
        Effect.gen(function* () {
          const clock = yield* Clock.Clock;
          const start = clock.currentTimeMillisUnsafe();
          const service = module.get(r.Tasks);
          yield* Effect.promise(() =>
            service.scheduleTask(
              "order",
              { id: "x", at: new Date(start + MINUTE) },
              { orderId: 1 },
            ),
          );
          yield* Effect.promise(() =>
            service.scheduleTask(
              "order",
              { id: "x", at: new Date(start + 2 * MINUTE) },
              { orderId: 2 },
            ),
          );
          yield* TestClock.adjust(Duration.millis(1.5 * MINUTE));
          yield* turns;
          expect(r.runs).toEqual([]);
          yield* TestClock.adjust(Duration.millis(MINUTE));
          yield* turns;
          expect(r.runs).toEqual([{ task: "order", input: { orderId: 2 } }]);
        }),
      );
    }),
  );
  it.effect("stops later occurrences on unscheduleTask without interrupting a running one", () =>
    Effect.gen(function* () {
      const r = rig();
      yield* run(r.root, (module) =>
        Effect.gen(function* () {
          const clock = yield* Clock.Clock;
          const start = clock.currentTimeMillisUnsafe();
          const first = minuteAfter(start);
          const service = module.get(r.Tasks);
          yield* Effect.promise(() =>
            service.scheduleTask(
              "order",
              { id: "each-minute", repeat: every(1, "minutes") },
              { orderId: 2 },
            ),
          );
          yield* Effect.promise(() =>
            service.scheduleTask("order", { id: "once", at: new Date(first) }, { orderId: 1 }),
          );
          yield* Effect.ensuring(
            Effect.gen(function* () {
              yield* TestClock.adjust(Duration.millis(first - start));
              // `once` fired and blocks in its handler; the first `each-minute` occurrence ran before it.
              yield* Deferred.await(r.started);
              expect(r.runs).toEqual([{ task: "order", input: { orderId: 2 } }]);
              yield* Effect.promise(() => service.unscheduleTask("each-minute"));
              yield* Effect.promise(() =>
                expect(service.unscheduleTask("each-minute")).rejects.toBeInstanceOf(
                  UnknownTaskSchedule,
                ),
              );
              yield* TestClock.adjust(Duration.minutes(3));
              yield* turns;
              expect(r.runs).toHaveLength(1);
              yield* Deferred.succeed(r.gate, undefined);
              yield* turns;
              expect(r.runs).toHaveLength(2);
            }),
            // A blocked handler must not hold the shutdown of a test that failed above.
            Effect.sync(() => settle(r.gate, undefined)),
          );
        }),
      );
    }),
  );

  it.effect("rejects scheduling after shutdown", () =>
    Effect.gen(function* () {
      const r = rig();
      const service = yield* run(r.root, (module) =>
        Effect.gen(function* () {
          const clock = yield* Clock.Clock;
          const service = module.get(r.Tasks);
          yield* Effect.promise(() =>
            service.scheduleTask(
              "order",
              { id: "x", at: new Date(clock.currentTimeMillisUnsafe() + MINUTE) },
              { orderId: 1 },
            ),
          );
          return service;
        }),
      );
      yield* Effect.promise(() =>
        expect(
          service.scheduleTask("order", { id: "y", at: new Date() }, { orderId: 1 }),
        ).rejects.toBeInstanceOf(TaskUnavailable),
      );
      yield* Effect.promise(() =>
        expect(service.unscheduleTask("x")).rejects.toBeInstanceOf(TaskUnavailable),
      );
    }),
  );

  it.effect("loses its schedules with the process: a new application starts with none", () =>
    Effect.gen(function* () {
      const r = rig();
      const at = yield* run(r.root, (module) =>
        Effect.gen(function* () {
          const clock = yield* Clock.Clock;
          const at = clock.currentTimeMillisUnsafe() + MINUTE;
          yield* Effect.promise(() =>
            module
              .get(r.Tasks)
              .scheduleTask("order", { id: "gone", at: new Date(at) }, { orderId: 8 }),
          );
          return at;
        }),
      );
      yield* run(r.root, (module) =>
        Effect.gen(function* () {
          yield* TestClock.adjust(Duration.millis(2 * MINUTE));
          yield* turns;
          expect(r.runs).toEqual([]);
          // The new application schedules under the same id with its own instance.
          yield* Effect.promise(() =>
            module
              .get(r.Tasks)
              .scheduleTask("order", { id: "gone", at: new Date(at + MINUTE) }, { orderId: 9 }),
          );
          yield* TestClock.adjust(Duration.millis(MINUTE));
          yield* turns;
          expect(r.runs).toEqual([{ task: "order", input: { orderId: 9 } }]);
        }),
      );
    }),
  );
  it.effect("lets the owner provide a service that was built with the TaskService", () =>
    Effect.gen(function* () {
      const runs: Run[] = [];
      const tasks = inProcessTasks<typeof orderSchemas>();
      const Tasks = createToken<TaskService<typeof orderSchemas>>("tasks");
      // A symbol token reaches an ordinary class through an explicit factory.
      class Later {
        constructor(private readonly tasks: TaskService<typeof orderSchemas>) {}

        inAMinute(at: Date, orderId: number): Promise<string> {
          return this.tasks.scheduleTask("order", { id: `order-${orderId}`, at }, { orderId });
        }
      }
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        handle(context: TaskContext<typeof Order>) {
          runs.push({ task: "order", input: context.payload });
        }
      }
      yield* run(
        (execute) => {
          @Module()
          @UseLayer({
            token: Later,
            *use() {
              return new Later(yield* serviceKey(Tasks));
            },
          })
          @UseTasks({
            adapter: tasks,
            token: Tasks,
            handlers: [HandleOrder],
            schemas: orderSchemas,
          })
          class Root {
            onApplicationExecute(module: ModuleContext) {
              return execute(module);
            }
          }
          return Root;
        },
        (module) =>
          Effect.gen(function* () {
            const clock = yield* Clock.Clock;
            const at = new Date(clock.currentTimeMillisUnsafe() + MINUTE);
            const id = yield* Effect.promise(() => module.get(Later).inAMinute(at, 4));
            expect(id).toBe("order-4");
            yield* TestClock.adjust(Duration.millis(MINUTE));
            yield* turns;
            expect(runs).toEqual([{ task: "order", input: { orderId: 4 } }]);
          }),
      );
    }),
  );

  it.effect("reports a scheduled occurrence it cannot queue and keeps scheduling", () =>
    Effect.gen(function* () {
      const reports: unknown[] = [];
      @OnError(TaskQueueFull)
      class ReportFull {
        handle(context: EventErrorContext) {
          reports.push(Cause.squash(context.cause));
        }
      }
      const r = rig({ maxPending: 1, errorHandlers: [ReportFull] });
      yield* run(r.root, (module) =>
        Effect.ensuring(
          Effect.gen(function* () {
            const clock = yield* Clock.Clock;
            const start = clock.currentTimeMillisUnsafe();
            const service = module.get(r.Tasks);
            yield* Effect.promise(() => module.get(r.tasks.token).trigger("order", { orderId: 1 }));
            yield* Deferred.await(r.started);
            yield* Effect.promise(() => module.get(r.tasks.token).trigger("order", { orderId: 2 }));
            yield* Effect.promise(() =>
              expect(
                module.get(r.tasks.token).trigger("order", { orderId: 3 }),
              ).rejects.toBeInstanceOf(TaskQueueFull),
            );
            yield* Effect.promise(() =>
              service.scheduleTask(
                "order",
                { id: "each-minute", repeat: every(1, "minutes") },
                { orderId: 9 },
              ),
            );
            // The queue holds the waiting order 2: the occurrence cannot join and is reported once.
            yield* TestClock.adjust(Duration.millis(minuteAfter(start) - start));
            yield* turns;
            expect(r.runs).toEqual([]);
            expect(reports).toHaveLength(1);
            expect(reports[0]).toBeInstanceOf(TaskQueueFull);
            yield* Deferred.succeed(r.gate, undefined);
            yield* turns;
            expect(r.runs).toEqual([
              { task: "order", input: { orderId: 1 } },
              { task: "order", input: { orderId: 2 } },
            ]);
            // Later occurrences are not held against the one that was dropped.
            yield* TestClock.adjust(Duration.minutes(1));
            yield* turns;
            expect(r.runs.map((run) => run.input)).toEqual([
              { orderId: 1 },
              { orderId: 2 },
              { orderId: 9 },
            ]);
            expect(reports).toHaveLength(1);
          }),
          Effect.sync(() => settle(r.gate, undefined)),
        ),
      );
    }),
  );
});

const NINE = Date.parse("2027-01-01T09:00:00Z");

describe("@OnSchedule", () => {
  function clockRig(
    startFrom: Date | undefined,
    cron: Parameters<typeof OnSchedule>[0] = "0 0 9 * * *",
  ) {
    const seen: ScheduleContext[] = [];
    @OnSchedule(cron, { id: "nine", ...(startFrom !== undefined && { startFrom }) })
    class Nine {
      handle(context: ScheduleContext) {
        seen.push(context);
      }
    }
    @OnTask("order")
    @payload(Order)
    class HandleOrder {
      handle() {}
    }
    const tasks = inProcessTasks<typeof orderSchemas>();
    const Tasks = createToken<TaskService<typeof orderSchemas>>("tasks");
    const root = (execute: (module: ModuleContext) => Effect.Effect<void, unknown>) => {
      @Module()
      @UseTasks({
        adapter: tasks,
        token: Tasks,
        handlers: [HandleOrder, Nine],
        schemas: orderSchemas,
      })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return execute(module);
        }
      }
      return Root;
    };
    return { root, Tasks, seen };
  }

  it.effect("fires at each cron instant from startFrom, without a payload", () =>
    Effect.gen(function* () {
      const r = clockRig(new Date(NINE));
      yield* TestClock.setTime(Date.parse("2027-01-01T08:00:00Z"));
      yield* run(r.root, () =>
        Effect.gen(function* () {
          yield* TestClock.adjust(Duration.seconds(59 * 60 + 59));
          yield* turns;
          expect(r.seen).toEqual([]);
          yield* TestClock.adjust(Duration.seconds(1));
          yield* turns;
          expect(r.seen).toHaveLength(1);
          expect(r.seen[0]?.input).toBeUndefined();
          expect(r.seen[0]?.payload).toBeUndefined();
          expect(r.seen[0]?.metadata.eventName).toBe("task:schedule:nine");
          yield* TestClock.adjust(Duration.seconds(86_399));
          yield* turns;
          expect(r.seen).toHaveLength(1);
          yield* TestClock.adjust(Duration.seconds(1));
          yield* turns;
          expect(r.seen).toHaveLength(2);
        }),
      );
    }),
  );

  it.effect("starts at the first cron instant at or after startFrom, never before", () =>
    Effect.gen(function* () {
      const r = clockRig(new Date(NINE + 30_000));
      yield* TestClock.setTime(Date.parse("2027-01-01T08:00:00Z"));
      yield* run(r.root, () =>
        Effect.gen(function* () {
          yield* TestClock.adjust(Duration.hours(25));
          yield* turns;
          expect(r.seen).toHaveLength(1);
          yield* TestClock.adjust(Duration.seconds(86_399));
          yield* turns;
          expect(r.seen).toHaveLength(1);
          yield* TestClock.adjust(Duration.seconds(1));
          yield* turns;
          expect(r.seen).toHaveLength(2);
        }),
      );
      // Nothing fires once the application stopped.
      yield* TestClock.adjust(Duration.days(1));
      yield* turns;
      expect(r.seen).toHaveLength(2);
    }),
  );

  it.effect("arms a schedule that has no startFrom at the next instant after activation", () =>
    Effect.gen(function* () {
      const r = clockRig(undefined, every(1, "minutes"));
      yield* TestClock.setTime(Date.parse("2027-06-01T12:00:20Z"));
      yield* run(r.root, () =>
        Effect.gen(function* () {
          yield* TestClock.adjust(Duration.seconds(39));
          yield* turns;
          expect(r.seen).toEqual([]);
          yield* TestClock.adjust(Duration.seconds(1));
          yield* turns;
          expect(r.seen).toHaveLength(1);
        }),
      );
    }),
  );
});
