import type { TaskContext, TaskService } from "@efkit/tasks";
import type { Redis } from "ioredis";
import { createModuleApplication } from "@efkit/app";
import { bootstrap } from "@efkit/app/host";
import { createToken, Module } from "@efkit/core";
import {
  every,
  InvalidTaskInput,
  OnSchedule,
  OnTask,
  TaskUnavailable,
  UseTasks,
} from "@efkit/tasks";
import { Deferred, Effect } from "effect";
import { Schema } from "effect";
import { createServer, type Server } from "node:net";
import { describe, expect, it } from "vitest";
import { payload } from "../../tasks/test/support/payload.js";
import { BullMqTasks } from "../src/services/bullmq-tasks.js";
import { bullMqTasks } from "../src/services/bullmq.js";

const Order = Schema.Struct({ orderId: Schema.Number });
const schemas = { order: Order } as const;

/** A TCP server that counts connections: nothing should reach it. */
async function probe(): Promise<{
  port: number;
  connections: () => number;
  close(): Promise<void>;
}> {
  let connections = 0;
  const server: Server = createServer((socket) => {
    connections += 1;
    socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    port,
    connections: () => connections,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("bullMqTasks", () => {
  it("validates the namespace and the connection when it is called", () => {
    expect(() =>
      bullMqTasks<typeof schemas>({
        connection: { host: "127.0.0.1", port: 6379 },
        namespace: "a:b",
      }),
    ).toThrow(TypeError);
    expect(() =>
      bullMqTasks<typeof schemas>({
        connection: "redis://localhost" as never,
        namespace: "billing",
      }),
    ).toThrow(/requires an ioredis client, connection options, or a token/);
    const definition = bullMqTasks<typeof schemas>({
      connection: { host: "127.0.0.1", port: 6379 },
      namespace: "billing",
    });
    expect(definition.token.description).toBeTruthy();
    expect(definition.queue.description).toBe("tasks/bullmq:queue:billing");
    expect(definition.providers).toHaveLength(1);
  });

  it("constructs the queue from connection options without connecting", async () => {
    const tcp = await probe();
    try {
      const adapter = new BullMqTasks("efkit-probe", { host: "127.0.0.1", port: tcp.port });
      expect(adapter.queue.name).toBe("efkit-probe");
      expect((adapter.queue.opts.connection as Redis).options.lazyConnect).toBe(true);
      await pause(200);
      expect(tcp.connections()).toBe(0);
      await adapter.stop();
    } finally {
      await tcp.close();
    }
  });

  it("rejects input that is not JSON before anything reaches Redis", async () => {
    const tcp = await probe();
    try {
      const adapter = new BullMqTasks("efkit-probe", { host: "127.0.0.1", port: tcp.port });
      await expect(adapter.trigger("order", { orderId: 1n })).rejects.toBeInstanceOf(
        InvalidTaskInput,
      );
      adapter.reject(new TaskUnavailable({ message: "test" }));
      await expect(adapter.trigger("order", { orderId: 1 })).rejects.toBeInstanceOf(
        TaskUnavailable,
      );
      await expect(adapter.schedule({ id: "x" } as never)).rejects.toBeInstanceOf(TaskUnavailable);
      await expect(adapter.unschedule("x")).rejects.toBeInstanceOf(TaskUnavailable);
      await adapter.stop();
    } finally {
      await tcp.close();
    }
  });

  it("opens no connection and rejects work while the process runs commands only", async () => {
    const tcp = await probe();
    try {
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        handle(_context: TaskContext<typeof Order>) {}
      }
      const tasks = bullMqTasks<typeof schemas>({
        connection: { host: "127.0.0.1", port: tcp.port },
        namespace: "efkit-cli",
      });
      const Tasks = createToken<TaskService<typeof schemas>>("tasks");
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
      class Root {}
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const app = yield* createModuleApplication(Root, { app: { cli: { enable: true } } });
            yield* Effect.promise(() =>
              expect(app.get(tasks.token).trigger("order", { orderId: 1 })).rejects.toBeInstanceOf(
                TaskUnavailable,
              ),
            );
            yield* Effect.promise(() =>
              expect(
                app.get(Tasks).scheduleTask("order", { id: "x", at: new Date() }, { orderId: 1 }),
              ).rejects.toBeInstanceOf(TaskUnavailable),
            );
            // The queue exists for application code, but it was never connected.
            expect(app.get(tasks.queue).name).toBe("efkit-cli");
            const done = Deferred.makeUnsafe<void, never>();
            setTimeout(() => Deferred.doneUnsafe(done, Effect.void), 200);
            yield* Deferred.await(done);
            expect(tcp.connections()).toBe(0);
          }),
        ),
      );
      expect(tcp.connections()).toBe(0);
    } finally {
      await tcp.close();
    }
  });

  it("fails startup when Redis refuses the schedules declared at bootstrap", async () => {
    const tcp = await probe();
    try {
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        handle(_context: TaskContext<typeof Order>) {}
      }
      @OnSchedule(every(1, "minutes"), { id: "tick" })
      class Tick {
        handle() {}
      }
      const tasks = bullMqTasks<typeof schemas>({
        connection: {
          host: "127.0.0.1",
          port: tcp.port,
          retryStrategy: () => null,
          maxRetriesPerRequest: 1,
        },
        namespace: "efkit-unreachable",
      });
      const Tasks = createToken<TaskService<typeof schemas>>("tasks");
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder, Tick], schemas })
      class Root {}
      await expect(bootstrap(Root)).rejects.toThrow("Connection is closed");
      // The clients the adapter opened for the attempt are closed: nothing keeps reconnecting.
      await pause(100);
      const attempts = tcp.connections();
      expect(attempts).toBeGreaterThan(0);
      await pause(300);
      expect(tcp.connections()).toBe(attempts);
    } finally {
      await tcp.close();
    }
  });
});
