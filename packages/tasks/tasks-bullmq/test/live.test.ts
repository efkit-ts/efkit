import type { ModuleContext } from "@efkit/core";
import type { TaskContext, TaskService } from "@efkit/tasks";
import { createApplication } from "@efkit/app";
import { createToken, Module } from "@efkit/core";
import {
  every,
  InvalidTaskSchedule,
  normalizeCron,
  OnSchedule,
  OnTask,
  taskBackendKeys,
  UnknownTask,
  UnknownTaskSchedule,
  UseTasks,
} from "@efkit/tasks";
import { Queue } from "bullmq";
import { Cause, Deferred, Effect, Exit, Fiber, Schema } from "effect";
import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bullMqTasks } from "../src/services/bullmq.js";
import { payload } from "./support/payload.js";

const url = process.env.EFKIT_TEST_REDIS_URL;
const Order = Schema.Struct({ orderId: Schema.Number });
const schemas = { order: Order } as const;
type Schemas = typeof schemas;
const TIMEOUT = 20_000;

/** The connection named by `EFKIT_TEST_REDIS_URL`; the URL itself is never printed. */
function connection() {
  const { hostname, port, password } = new URL(url as string);
  return { host: hostname, port: Number(port), ...(password ? { password } : {}) };
}

function namespace(name: string): string {
  return `efkit-test-${name}-${randomUUID().slice(0, 8)}`;
}

async function until<T>(read: () => T | Promise<T>, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 8_000;
  for (;;) {
    const value = await read();
    if (done(value)) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for the expected Redis state");
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** A minute boundary at least 20 seconds ahead, so that registration cannot run past it. */
function boundary(): number {
  return Math.ceil((Date.now() + 20_000) / 60_000) * 60_000;
}

const MINUTE = normalizeCron(every(1, "minutes")).text;

const live = url ? describe : describe.skip;

function runUntilDone(application: Effect.Effect<void, unknown>, done: Deferred.Deferred<void>) {
  return Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(application);
    const finished = yield* Effect.raceFirst(
      Deferred.await(done).pipe(Effect.as(true)),
      Fiber.join(fiber).pipe(Effect.as(false)),
    );
    expect(finished).toBe(true);
    yield* Fiber.interrupt(fiber);
    const exit = yield* Fiber.await(fiber);
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      return yield* Effect.failCause(exit.cause);
    }
  });
}

live("the BullMQ adapter against Redis", () => {
  let observer: Redis;
  /** Every client connected to this Redis instance, except the observer itself. */
  const clients = async (): Promise<number> =>
    String(await observer.client("LIST"))
      .split("\n")
      .filter((line) => line.includes("id=")).length - 1;

  beforeAll(async () => {
    observer = new Redis({ ...connection(), maxRetriesPerRequest: 1 });
    await observer.ping();
  });

  afterAll(async () => {
    await observer.quit();
  });

  /** One application with an order task; processing order 1 fails on its first attempt. */
  async function start(
    name: string,
    work: (context: {
      module: ModuleContext;
      ns: string;
      tasks: ReturnType<typeof bullMqTasks<Schemas>>;
      Tasks: ReturnType<typeof createToken<TaskService<Schemas>>>;
      ran: number[];
      calls: number[];
    }) => Promise<void>,
    options: { attempts?: number } = {},
  ) {
    const ran: number[] = [];
    const calls: number[] = [];
    @OnTask("order")
    @payload(Order)
    class HandleOrder {
      handle(context: TaskContext<typeof Order>) {
        calls.push(context.payload.orderId);
        if (context.payload.orderId === 1 && calls.length === 1) {
          throw new Error("first attempt fails");
        }
        ran.push(context.payload.orderId);
      }
    }
    const ns = namespace(name);
    const tasks = bullMqTasks<typeof schemas>({
      connection: connection(),
      namespace: ns,
      ...(options.attempts !== undefined && {
        jobs: { attempts: options.attempts, backoff: { type: "fixed", delay: 100 } },
      }),
    });
    const Tasks = createToken<TaskService<Schemas>>("tasks");
    const done = Deferred.makeUnsafe<void>();
    @Module()
    @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          yield* Effect.promise(() => work({ module, ns, tasks, Tasks, ran, calls }));
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runUntilDone(createApplication(Root), done));
  }

  it(
    "delivers a triggered job, fails a job it did not declare, and closes its connections",
    async () => {
      await start("deliver", async ({ module, ns, tasks, ran }) => {
        const queue = module.get(tasks.queue);
        expect(queue.name).toBe(ns);
        await module.get(tasks.token).trigger("order", { orderId: 7 });
        await until(
          () => ran.length,
          (count) => count === 1,
        );
        expect(ran).toEqual([7]);
        // A job of another producer fails explicitly instead of being acknowledged.
        await queue.add(taskBackendKeys.manual("unknown"), { anything: 1 });
        const failed = await until(
          () => queue.getFailed(0, 0),
          (jobs) => jobs.length === 1,
        );
        expect(failed[0]?.failedReason).toMatch(/declares no task named "unknown"/);
        expect(ran).toEqual([7]);
        await expect(
          module.get(tasks.token).trigger("nope" as "order", { orderId: 1 } as never),
        ).rejects.toBeInstanceOf(UnknownTask);
      });
      expect(await until(clients, (count) => count === 0)).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "retries a failed job when attempts are configured",
    async () => {
      await start(
        "retry",
        async ({ module, tasks, ran, calls }) => {
          const queue = module.get(tasks.queue);
          await module.get(tasks.token).trigger("order", { orderId: 1 });
          await until(
            () => ran.length,
            (count) => count === 1,
          );
          expect(calls).toEqual([1, 1]);
          // Completed jobs are not kept; the retried job did not end as failed.
          expect(await queue.getCompletedCount()).toBe(0);
          expect(await queue.getFailedCount()).toBe(0);
        },
        { attempts: 3 },
      );
    },
    TIMEOUT,
  );

  it(
    "stores schedules in Redis, replaces and cancels them by id",
    async () => {
      await start("schedule", async ({ module, ns, tasks, Tasks, ran }) => {
        const service = module.get(Tasks);
        const queue = module.get(tasks.queue);
        const id = await service.scheduleTask(
          "order",
          { id: "once", at: new Date(Date.now() + 500) },
          { orderId: 9 },
        );
        expect(id).toBe("once");
        const once = await queue.getJob(taskBackendKeys.scheduled(ns, "once"));
        expect(once?.delay).toBeGreaterThan(0);
        await until(
          () => ran.length,
          (count) => count === 1,
        );
        expect(ran).toEqual([9]);

        await service.scheduleTask(
          "order",
          { id: "minutely", repeat: every(1, "minutes") },
          { orderId: 2 },
        );
        expect(
          await queue.getJobScheduler(taskBackendKeys.scheduled(ns, "minutely")),
        ).toMatchObject({
          pattern: normalizeCron(every(1, "minutes")).text,
          tz: "UTC",
        });
        expect(await queue.getJobSchedulersCount()).toBe(1);

        // A one-off replaced by a repeat leaves a scheduler and no delayed job.
        await service.scheduleTask(
          "order",
          { id: "once", at: new Date(Date.now() + 5_000), repeat: every(1, "minutes") },
          { orderId: 3 },
        );
        expect(await queue.getJobSchedulersCount()).toBe(2);
        // The other way round leaves a delayed job and no scheduler.
        await service.scheduleTask(
          "order",
          { id: "minutely", at: new Date(Date.now() + 5_000) },
          { orderId: 2 },
        );
        expect(await queue.getJobSchedulersCount()).toBe(1);
        expect(
          (await queue.getJob(taskBackendKeys.scheduled(ns, "minutely")))?.delay,
        ).toBeGreaterThan(0);
        await service.unscheduleTask("once");
        await service.unscheduleTask("minutely");
        expect(await queue.getJobSchedulersCount()).toBe(0);
        await expect(service.unscheduleTask("minutely")).rejects.toBeInstanceOf(
          UnknownTaskSchedule,
        );
        // ":" would break the backend's job keys, so the id is rejected before anything reaches Redis.
        await expect(
          service.scheduleTask("order", { id: "bad:id", at: new Date() }, { orderId: 4 }),
        ).rejects.toBeInstanceOf(InvalidTaskSchedule);
      });
    },
    TIMEOUT,
  );

  /** A registration in `ns` with the order task and one `@OnSchedule` handler per given schedule. */
  function declare(
    ns: string,
    schedules: readonly { id: string; startFrom?: Date }[],
    work: (
      module: ModuleContext,
      tasks: ReturnType<typeof bullMqTasks<Schemas>>,
    ) => Promise<void> | Effect.Effect<void, unknown>,
  ) {
    @OnTask("order")
    @payload(Order)
    class HandleOrder {
      handle() {}
    }
    const scheduled = (id: string, startFrom: Date | undefined) => {
      @OnSchedule(every(1, "minutes"), { id, ...(startFrom && { startFrom }) })
      class Scheduled {
        handle() {}
      }
      return Scheduled;
    };
    const tasks = bullMqTasks<typeof schemas>({ connection: connection(), namespace: ns });
    const Tasks = createToken<TaskService<Schemas>>("tasks");
    const done = Deferred.makeUnsafe<void>();
    @Module()
    @UseTasks({
      adapter: tasks,
      token: Tasks,
      handlers: [HandleOrder, ...schedules.map(({ id, startFrom }) => scheduled(id, startFrom))],
      schemas,
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const result = work(module, tasks);
          yield* Effect.isEffect(result) ? result : Effect.promise(() => result);
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    return { Root, done };
  }

  const scheduler = (ns: string, id: string): string => taskBackendKeys.schedule(ns, id);

  it(
    "keeps one scheduler definition across instances and a restart, until an operator removes it",
    async () => {
      const ns = namespace("shared");
      const ready = Deferred.makeUnsafe<void>();
      const stop = Deferred.makeUnsafe<void>();
      const first = declare(ns, [{ id: "tick" }], () =>
        Effect.gen(function* () {
          yield* Deferred.succeed(ready, undefined);
          yield* Deferred.await(stop);
        }),
      );
      await Effect.runPromise(
        Effect.gen(function* () {
          const one = yield* Effect.forkChild(
            runUntilDone(createApplication(first.Root), first.done),
          );
          const started = yield* Effect.raceFirst(
            Deferred.await(ready).pipe(Effect.as(true)),
            Fiber.join(one).pipe(Effect.as(false)),
          );
          expect(started).toBe(true);
          const second = declare(ns, [{ id: "tick" }], (module, tasks) =>
            Effect.gen(function* () {
              const count = yield* Effect.promise(() =>
                module.get(tasks.queue).getJobSchedulersCount(),
              );
              expect(count).toBe(1);
              yield* Deferred.succeed(stop, undefined);
              yield* Fiber.join(one);
            }),
          );
          yield* runUntilDone(createApplication(second.Root), second.done);
        }),
      );
      const third = declare(ns, [{ id: "tick" }], async (module, tasks) => {
        expect(await module.get(tasks.queue).getJobSchedulersCount()).toBe(1);
      });
      await Effect.runPromise(runUntilDone(createApplication(third.Root), third.done));
      // The removal procedure of an obsolete schedule: its exact scheduler id.
      const reader = new Queue(ns, { connection: connection() });
      try {
        expect(await reader.getJobSchedulersCount()).toBe(1);
        await reader.removeJobScheduler(scheduler(ns, "tick"));
        expect(await reader.getJobSchedulersCount()).toBe(0);
      } finally {
        await reader.close();
      }
    },
    TIMEOUT,
  );

  it(
    "maps `startFrom` onto the scheduler's first instant, on a boundary or between two",
    async () => {
      const at = boundary();
      const ns = namespace("start-from");
      const { Root, done } = declare(
        ns,
        [
          { id: "on-boundary", startFrom: new Date(at) },
          { id: "between", startFrom: new Date(at + 20_000) },
        ],
        async (module, tasks) => {
          const queue = module.get(tasks.queue);
          // A boundary is kept; an instant between two boundaries starts at the next one.
          expect(await queue.getJobScheduler(scheduler(ns, "on-boundary"))).toMatchObject({
            pattern: MINUTE,
            tz: "UTC",
            next: at,
          });
          expect(await queue.getJobScheduler(scheduler(ns, "between"))).toMatchObject({
            next: at + 60_000,
          });
        },
      );
      await Effect.runPromise(runUntilDone(createApplication(Root), done));
    },
    TIMEOUT,
  );

  it(
    "moves the pending occurrence when an instance registers the same schedule with a later `startFrom`",
    async () => {
      const at = boundary();
      const ns = namespace("upsert");
      const earlier = declare(ns, [{ id: "tick", startFrom: new Date(at) }], (module, tasks) =>
        Effect.gen(function* () {
          const key = scheduler(ns, "tick");
          const current = yield* Effect.promise(() => module.get(tasks.queue).getJobScheduler(key));
          expect(current?.next).toBe(at);
          // BullMQ's upsert replaces the job the first instance delayed: every worker declares the same schedule.
          const later = declare(
            ns,
            [{ id: "tick", startFrom: new Date(at + 120_000) }],
            async (laterModule, laterTasks) => {
              const queue = laterModule.get(laterTasks.queue);
              expect(await queue.getJobSchedulersCount()).toBe(1);
              expect((await queue.getJobScheduler(key))?.next).toBe(at + 120_000);
            },
          );
          yield* runUntilDone(createApplication(later.Root), later.done);
        }),
      );
      await Effect.runPromise(runUntilDone(createApplication(earlier.Root), earlier.done));
    },
    TIMEOUT,
  );

  it(
    "waits for a job that is running when shutdown begins",
    async () => {
      const started = Deferred.makeUnsafe<void>();
      let release = () => {};
      const ran: number[] = [];
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        async handle(context: TaskContext<typeof Order>) {
          Deferred.doneUnsafe(started, Effect.void);
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          ran.push(context.payload.orderId);
        }
      }
      const tasks = bullMqTasks<typeof schemas>({
        connection: connection(),
        namespace: namespace("drain"),
      });
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            yield* Effect.promise(() => module.get(tasks.token).trigger("order", { orderId: 5 }));
            return yield* Effect.never;
          });
        }
      }
      await Effect.runPromise(
        Effect.gen(function* () {
          const fiber = yield* Effect.forkChild(createApplication(Root));
          yield* Effect.gen(function* () {
            const running = yield* Effect.raceFirst(
              Deferred.await(started).pipe(Effect.as(true)),
              Fiber.join(fiber).pipe(Effect.as(false)),
            );
            expect(running).toBe(true);
            let done = false;
            const shutdown = yield* Effect.forkChild(
              Fiber.interrupt(fiber).pipe(
                Effect.tap(() =>
                  Effect.sync(() => {
                    done = true;
                  }),
                ),
              ),
            );
            yield* Effect.sleep("200 millis");
            expect(done).toBe(false);
            release();
            yield* Fiber.join(shutdown);
            const exit = yield* Fiber.await(fiber);
            if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
              return yield* Effect.failCause(exit.cause);
            }
            expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
          }).pipe(
            Effect.ensuring(
              Effect.gen(function* () {
                release();
                yield* Fiber.interrupt(fiber);
              }),
            ),
          );
        }),
      );
      // The job finished through the task lifecycle, finalizers included, before the event bus stopped.
      expect(ran).toEqual([5]);
    },
    TIMEOUT,
  );

  it(
    "leaves a client the application passed open after shutdown",
    async () => {
      const client = new Redis({ ...connection(), lazyConnect: true, maxRetriesPerRequest: null });
      const ran: number[] = [];
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        handle(context: TaskContext<typeof Order>) {
          ran.push(context.payload.orderId);
        }
      }
      const tasks = bullMqTasks<typeof schemas>({
        connection: client,
        namespace: namespace("owned"),
      });
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      const done = Deferred.makeUnsafe<void>();
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            yield* Effect.promise(() => module.get(tasks.token).trigger("order", { orderId: 3 }));
            yield* Effect.promise(() =>
              until(
                () => ran.length,
                (count) => count === 1,
              ),
            );
            expect(ran).toEqual([3]);
            yield* Deferred.succeed(done, undefined);
          });
        }
      }
      try {
        await Effect.runPromise(runUntilDone(createApplication(Root), done));
        // The submission connected the application's client; shutdown left it open and usable.
        expect(client.status).toBe("ready");
        expect(await client.ping()).toBe("PONG");
      } finally {
        client.disconnect();
      }
    },
    TIMEOUT,
  );
});
