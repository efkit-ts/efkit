import type { TaskContext, TaskService } from "@efkit/tasks";
import { MongoBackend } from "@agendajs/mongo-backend";
import { bootstrap } from "@efkit/app/host";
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
import { Schema } from "effect";
import { type Db, MongoClient } from "mongodb";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { payload } from "../../tasks/test/support/payload.js";
import { agendaTasks } from "../src/services/agenda.js";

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
  async function start(name: string, options: { retry?: boolean } = {}) {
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
    @Module()
    @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
    class Root {}
    const app = await bootstrap(Root);
    return { app, ns, tasks, Tasks, ran, calls, jobs: db.collection(collection) };
  }

  it(
    "delivers a triggered job, leaves a job it did not define alone, and keeps the backend open",
    async () => {
      const { app, tasks, ran, jobs } = await start("deliver");
      try {
        await app.get(tasks.token).trigger("order", { orderId: 7 });
        await until(
          () => ran.length,
          (count) => count === 1,
        );
        expect(ran).toEqual([7]);
        // Agenda fetches only the names it defines: a job of another producer waits, it does not fail.
        await app.get(tasks.agenda).now("unknown", { anything: 1 });
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(await jobs.findOne({ name: "unknown" })).toMatchObject({ lastRunAt: null });
        await expect(
          app.get(tasks.token).trigger("nope" as "order", { orderId: 1 } as never),
        ).rejects.toBeInstanceOf(UnknownTask);
      } finally {
        await app.shutdown();
      }
      // The application's client is still connected after shutdown.
      expect(await db.command({ ping: 1 })).toMatchObject({ ok: 1 });
    },
    TIMEOUT,
  );

  it(
    "retries a failed job when a backoff is configured",
    async () => {
      const { app, tasks, ran, calls } = await start("retry", { retry: true });
      try {
        await app.get(tasks.token).trigger("order", { orderId: 1 });
        await until(
          () => ran.length,
          (count) => count === 1,
        );
        expect(calls).toEqual([1, 1]);
      } finally {
        await app.shutdown();
      }
    },
    TIMEOUT,
  );

  it(
    "stores schedules in MongoDB, replaces them across kinds and cancels them by id",
    async () => {
      const { app, ns, Tasks, ran, jobs } = await start("schedule");
      const service = app.get(Tasks);
      const name = `efkit-scheduled-${ns.length}-${ns}`;
      const stored = (id: string) => jobs.find({ name, "data.id": id }).toArray();
      try {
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
      } finally {
        await app.shutdown();
      }
    },
    TIMEOUT,
  );

  /** A registration over `collection` with the order task and one `@OnSchedule` handler per schedule. */
  function declare(
    collection: string,
    ns: string,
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
    class Root {}
    return Root;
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
      const [one, two] = await Promise.all([
        bootstrap(declare(collection, ns, { id: "tick" })),
        bootstrap(declare(collection, ns, { id: "tick" })),
      ]);
      try {
        expect(await jobs.countDocuments({ name })).toBe(1);
      } finally {
        await one.shutdown();
        await two.shutdown();
      }
      const again = await bootstrap(declare(collection, ns, { id: "tick" }));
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
      const app = await bootstrap(
        declare(
          collection,
          ns,
          { id: "on-boundary", startFrom: new Date(at) },
          { id: "between", startFrom: new Date(at + 20_000) },
        ),
      );
      try {
        expect(await next("on-boundary")).toBe(at);
        expect(await next("between")).toBe(at + 60_000);
      } finally {
        await app.shutdown();
      }
      // Agenda's upsert of a single job moves a pending occurrence: every worker declares the same schedule.
      const later = await bootstrap(
        declare(collection, ns, { id: "on-boundary", startFrom: new Date(at + 120_000) }),
      );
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
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
      class Root {}
      const app = await bootstrap(Root);
      try {
        await app.get(tasks.token).trigger("order", { orderId: 5 });
        await started.promise;
        let done = false;
        const shutdown = app.shutdown().then(() => {
          done = true;
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
        expect(done).toBe(false);
        release();
        await shutdown;
      } finally {
        release();
        await app.shutdown();
      }
      // The job finished through the task lifecycle, finalizers included, before the event bus stopped.
      expect(ran).toEqual([5]);
    },
    TIMEOUT,
  );
});
