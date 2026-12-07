import type { ModuleContext } from "@efkit/core";
import type { TaskAdapter, TaskContext, TaskService } from "@efkit/tasks";
import type { Agenda } from "agenda";
import { MongoBackend } from "@agendajs/mongo-backend";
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
import { constant } from "agenda";
import { Cause, Effect, Exit, Fiber, Schema } from "effect";
import { type Db, MongoClient } from "mongodb";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agendaTasks } from "../src/services/agenda.js";
import { payload } from "./support/payload.js";

const uri = process.env.EFKIT_TEST_MONGODB_URI;
const Order = Schema.Struct({ orderId: Schema.Number });
const schemas = { order: Order } as const;
type Schemas = typeof schemas;
const TIMEOUT = 20_000;
const MINUTE = normalizeCron(every(1, "minutes")).text;

function unique(name: string): string {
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
      throw new Error("Timed out waiting for the expected MongoDB state");
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** A minute boundary at least 20 seconds ahead, so that registration cannot run past it. */
function boundary(): number {
  return Math.ceil((Date.now() + 20_000) / 60_000) * 60_000;
}

async function launch<T>(root: Parameters<typeof createApplication>[0], ready: Promise<T>) {
  const fiber = Effect.runFork(createApplication(root));
  const finished = Effect.runPromise(Fiber.join(fiber));
  const shutdown = async () => {
    const exit = await Effect.runPromise(
      Effect.andThen(Fiber.interrupt(fiber), Fiber.await(fiber)),
    );
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      throw Cause.squash(exit.cause);
    }
  };
  try {
    await Promise.race([
      ready,
      finished.then(() => {
        throw new Error("Application completed before becoming ready");
      }),
    ]);
    return { shutdown };
  } catch (error) {
    await shutdown();
    throw error;
  }
}

const live = uri ? describe : describe.skip;

live("the Agenda adapter against MongoDB", () => {
  let client: MongoClient;
  let db: Db;

  beforeAll(async () => {
    client = new MongoClient(uri as string);
    await client.connect();
    db = client.db("efkit-tasks-test");
  });

  afterAll(async () => {
    await db.dropDatabase();
    await client.close();
  });

  /** A backend over the test's own client, in a collection of its own. */
  function backend(collection: string) {
    return new MongoBackend({ mongo: db, collection });
  }

  /** One application with an order task; processing order 1 fails on its first attempt. */
  async function start(
    name: string,
    work: (context: {
      adapter: TaskAdapter<Schemas>;
      agenda: Agenda;
      service: TaskService<Schemas>;
      ns: string;
      ran: number[];
      calls: number[];
      jobs: ReturnType<Db["collection"]>;
    }) => Promise<void>,
    options: { retry?: boolean } = {},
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
    const collection = unique(name);
    const ns = unique(name);
    const tasks = agendaTasks<typeof schemas>({
      backend: backend(collection),
      namespace: ns,
      processEvery: 100,
      ...(options.retry && { jobs: { backoff: constant({ delay: 100, maxRetries: 2 }) } }),
    });
    const Tasks = createToken<TaskService<Schemas>>("tasks");
    const completed = Promise.withResolvers<void>();
    @Module()
    @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        await work({
          adapter: module.get(tasks.token),
          agenda: module.get(tasks.agenda),
          service: module.get(Tasks),
          ns,
          ran,
          calls,
          jobs: db.collection(collection),
        });
        completed.resolve();
      }
    }
    const { shutdown } = await launch(Root, completed.promise);
    await shutdown();
  }

  it(
    "delivers a triggered job, leaves a job it did not define alone, and keeps the backend open",
    async () => {
      await start("deliver", async ({ adapter, agenda, ran, jobs }) => {
        await adapter.trigger("order", { orderId: 7 });
        await until(
          () => ran.length,
          (count) => count === 1,
        );
        expect(ran).toEqual([7]);
        // Agenda fetches only the names it defines: a job of another producer waits, it does not fail.
        await agenda.now("unknown", { anything: 1 });
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(await jobs.findOne({ name: "unknown" })).toMatchObject({ lastRunAt: null });
        await expect(
          adapter.trigger("nope" as "order", { orderId: 1 } as never),
        ).rejects.toBeInstanceOf(UnknownTask);
      });
      // The application's client is still connected after shutdown.
      expect(await db.command({ ping: 1 })).toMatchObject({ ok: 1 });
    },
    TIMEOUT,
  );

  it(
    "retries a failed job when a backoff is configured",
    async () => {
      await start(
        "retry",
        async ({ adapter, ran, calls }) => {
          await adapter.trigger("order", { orderId: 1 });
          await until(
            () => ran.length,
            (count) => count === 1,
          );
          expect(calls).toEqual([1, 1]);
        },
        { retry: true },
      );
    },
    TIMEOUT,
  );

  it(
    "stores schedules in MongoDB, replaces them across kinds and cancels them by id",
    async () => {
      await start("schedule", async ({ ns, service, ran, jobs }) => {
        const name = `efkit-scheduled-${ns.length}-${ns}`;
        const stored = (id: string) => jobs.find({ name, "data.id": id }).toArray();
        expect(
          await service.scheduleTask(
            "order",
            { id: "once", at: new Date(Date.now() + 300) },
            { orderId: 9 },
          ),
        ).toBe("once");
        await until(
          () => ran.length,
          (count) => count === 1,
        );
        expect(ran).toEqual([9]);
        // A one-off that ran is removed, so there is nothing left to cancel.
        expect(
          await until(
            () => stored("once"),
            (found) => found.length === 0,
          ),
        ).toEqual([]);
        await expect(service.unscheduleTask("once")).rejects.toBeInstanceOf(UnknownTaskSchedule);

        const at = boundary();
        await service.scheduleTask(
          "order",
          { id: "minutely", at: new Date(at), repeat: every(1, "minutes") },
          { orderId: 2 },
        );
        const [repeating] = await stored("minutely");
        expect(repeating).toMatchObject({
          repeatInterval: MINUTE,
          repeatTimezone: "UTC",
          data: { id: "minutely", task: "order", input: { orderId: 2 } },
        });
        expect(repeating?.nextRunAt?.getTime()).toBe(at);

        // Replaced by a one-off: one job, no repeat left behind.
        await service.scheduleTask(
          "order",
          { id: "minutely", at: new Date(at + 5_000) },
          { orderId: 3 },
        );
        const replaced = await stored("minutely");
        expect(replaced).toHaveLength(1);
        expect(replaced[0]?.repeatInterval ?? undefined).toBeUndefined();
        expect(replaced[0]?.nextRunAt?.getTime()).toBe(at + 5_000);

        await service.unscheduleTask("minutely");
        expect(await stored("minutely")).toEqual([]);
        await expect(service.unscheduleTask("minutely")).rejects.toBeInstanceOf(
          UnknownTaskSchedule,
        );
        await expect(
          service.scheduleTask("order", { id: "bad:id", at: new Date() }, { orderId: 4 }),
        ).rejects.toBeInstanceOf(InvalidTaskSchedule);
      });
    },
    TIMEOUT,
  );

  /** A registration over `collection` with the order task and one `@OnSchedule` handler per schedule. */
  function declare(
    collection: string,
    ns: string,
    ready: () => void,
    ...schedules: readonly { id: string; startFrom?: Date }[]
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
    const tasks = agendaTasks<typeof schemas>({
      backend: backend(collection),
      namespace: ns,
      processEvery: 100,
    });
    const Tasks = createToken<TaskService<Schemas>>("tasks");
    @Module()
    @UseTasks({
      adapter: tasks,
      token: Tasks,
      handlers: [HandleOrder, ...schedules.map(({ id, startFrom }) => scheduled(id, startFrom))],
      schemas,
    })
    class Root {
      onApplicationExecute() {
        ready();
        return Effect.never;
      }
    }
    return Root;
  }

  function startDeclared(
    collection: string,
    ns: string,
    ...schedules: readonly { id: string; startFrom?: Date }[]
  ) {
    const ready = Promise.withResolvers<void>();
    return launch(declare(collection, ns, ready.resolve, ...schedules), ready.promise);
  }

  it(
    "keeps one job per declared schedule across concurrent instances and a restart, until an operator removes it",
    async () => {
      const collection = unique("shared");
      const ns = unique("shared");
      const jobs = db.collection(collection);
      // The uniqueness Agenda's single jobs rely on, created by the host.
      await jobs.createIndex(
        { name: 1, type: 1 },
        { unique: true, partialFilterExpression: { type: "single" } },
      );
      const name = taskBackendKeys.schedule(ns, "tick");
      const instances = await Promise.allSettled([
        startDeclared(collection, ns, { id: "tick" }),
        startDeclared(collection, ns, { id: "tick" }),
      ]);
      const failed = instances.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") {
        await Promise.all(
          instances.map((result) =>
            result.status === "fulfilled" ? result.value.shutdown() : Promise.resolve(),
          ),
        );
        throw failed.reason;
      }
      const [one, two] = instances.map((result) => {
        if (result.status === "rejected") {
          throw result.reason;
        }
        return result.value;
      });
      try {
        expect(await jobs.countDocuments({ name })).toBe(1);
      } finally {
        await Promise.all([one!.shutdown(), two!.shutdown()]);
      }
      const again = await startDeclared(collection, ns, { id: "tick" });
      try {
        // Persistent schedules outlive the workers that declared them.
        expect(await jobs.countDocuments({ name })).toBe(1);
      } finally {
        await again.shutdown();
      }
      // The removal procedure of an obsolete schedule: its exact job name.
      expect(await jobs.deleteOne({ name, type: "single" })).toMatchObject({ deletedCount: 1 });
    },
    TIMEOUT,
  );

  it(
    "maps `startFrom` onto the first run, on a boundary or between two, and moves it on a later registration",
    async () => {
      const at = boundary();
      const collection = unique("start-from");
      const ns = unique("start-from");
      const jobs = db.collection(collection);
      const next = async (id: string) =>
        (await jobs.findOne({ name: taskBackendKeys.schedule(ns, id) }))?.nextRunAt?.getTime();
      const app = await startDeclared(
        collection,
        ns,
        { id: "on-boundary", startFrom: new Date(at) },
        { id: "between", startFrom: new Date(at + 20_000) },
      );
      try {
        expect(await next("on-boundary")).toBe(at);
        expect(await next("between")).toBe(at + 60_000);
      } finally {
        await app.shutdown();
      }
      // Agenda's upsert of a single job moves a pending occurrence: every worker declares the same schedule.
      const later = await startDeclared(collection, ns, {
        id: "on-boundary",
        startFrom: new Date(at + 120_000),
      });
      try {
        expect(await next("on-boundary")).toBe(at + 120_000);
      } finally {
        await later.shutdown();
      }
    },
    TIMEOUT,
  );

  it(
    "waits for a job that is running when shutdown begins",
    async () => {
      const started = Promise.withResolvers<void>();
      let release = () => {};
      const ran: number[] = [];
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        async handle(context: TaskContext<typeof Order>) {
          started.resolve();
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          ran.push(context.payload.orderId);
        }
      }
      const tasks = agendaTasks<typeof schemas>({
        backend: backend(unique("drain")),
        namespace: unique("drain"),
        processEvery: 100,
      });
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      const ready = Promise.withResolvers<void>();
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
      class Root {
        async onApplicationExecute(module: ModuleContext) {
          await module.get(tasks.token).trigger("order", { orderId: 5 });
          await started.promise;
          ready.resolve();
        }
      }
      const { shutdown } = await launch(Root, ready.promise);
      try {
        let done = false;
        const stopping = shutdown().then(() => {
          done = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(done).toBe(false);
        release();
        await stopping;
      } finally {
        release();
        await shutdown();
      }
      // The job finished through the task lifecycle, finalizers included, before the event bus stopped.
      expect(ran).toEqual([5]);
    },
    TIMEOUT,
  );
});
