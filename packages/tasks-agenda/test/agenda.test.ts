import type { TaskContext, TaskService } from "@efkit/tasks";
import type { AgendaBackend } from "agenda";
import { createModuleApplication } from "@efkit/app";
import { bootstrap } from "@efkit/app/host";
import { createToken, Module } from "@efkit/core";
import {
  every,
  InvalidTaskInput,
  InvalidTaskSchedule,
  normalizeCron,
  OnSchedule,
  OnTask,
  TaskUnavailable,
  UseTasks,
} from "@efkit/tasks";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { payload } from "../../tasks/test/support/payload.js";
import { agendaTasks } from "../src/services/agenda.js";

const Order = Schema.Struct({ orderId: Schema.Number });
const schemas = { order: Order } as const;

interface Calls {
  connect: number;
  disconnect: number;
}

/** A backend whose storage answers every call with nothing, except the overrides. */
function fakeBackend(
  overrides: Record<string, (...args: unknown[]) => unknown> = {},
  connect: () => Promise<void> = () => Promise.resolve(),
): { backend: AgendaBackend; calls: Calls } {
  const calls: Calls = { connect: 0, disconnect: 0 };
  const repository = new Proxy(overrides, {
    get: (target, key) =>
      typeof key === "string" && key in target ? target[key] : () => Promise.resolve(undefined),
  });
  const backend = {
    name: "fake",
    repository,
    connect: () => {
      calls.connect += 1;
      return connect();
    },
    disconnect: () => {
      calls.disconnect += 1;
      return Promise.resolve();
    },
  } as unknown as AgendaBackend;
  return { backend, calls };
}

function application(backend: AgendaBackend, scheduled = false) {
  @OnTask("order")
  @payload(Order)
  class HandleOrder {
    handle(_context: TaskContext<typeof Order>) {}
  }
  @OnSchedule(every(1, "minutes"), { id: "tick" })
  class Tick {
    handle() {}
  }
  const tasks = agendaTasks<typeof schemas>({ backend, namespace: "efkit-unit" });
  const Tasks = createToken<TaskService<typeof schemas>>("tasks");
  @Module()
  @UseTasks({
    adapter: tasks,
    token: Tasks,
    handlers: scheduled ? [HandleOrder, Tick] : [HandleOrder],
    schemas,
  })
  class Root {}
  return { Root, tasks, Tasks };
}

describe("agendaTasks", () => {
  it("validates the namespace and the backend when it is called", () => {
    const { backend } = fakeBackend();
    expect(() => agendaTasks({ backend, namespace: "bad:name" })).toThrow(TypeError);
    expect(() => agendaTasks({ backend: {} as AgendaBackend, namespace: "ok" })).toThrow(
      /Agenda backend/,
    );
    expect(
      agendaTasks({ backend: createToken<AgendaBackend>("backend"), namespace: "ok" }),
    ).toEqual(expect.objectContaining({ token: expect.anything(), agenda: expect.anything() }));
  });

  it("rejects input that is not JSON before anything reaches the backend", async () => {
    const { backend, calls } = fakeBackend();
    const { Root, tasks } = application(backend);
    const app = await bootstrap(Root);
    try {
      await expect(
        app.get(tasks.token).trigger("order", { orderId: 1n } as never),
      ).rejects.toBeInstanceOf(InvalidTaskInput);
    } finally {
      await app.shutdown();
    }
    // Connected once for the adapter and its Agenda instance; the application's backend stays open.
    expect(calls).toEqual({ connect: 1, disconnect: 0 });
  });

  it("does not connect and rejects work while the process runs commands only", async () => {
    const { backend, calls } = fakeBackend();
    const { Root, tasks, Tasks } = application(backend);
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
        }),
      ),
    );
    expect(calls.connect).toBe(0);
  });

  it("fails startup with the backend's connection error", async () => {
    const { backend } = fakeBackend({}, () =>
      Promise.reject(new Error("the database is unreachable")),
    );
    const { Root } = application(backend, true);
    await expect(bootstrap(Root)).rejects.toThrow("the database is unreachable");
  });

  it("accepts a duplicate-key error when the stored schedule matches, and fails on another one", async () => {
    const marker = (cron: string) => ({
      id: "tick",
      cron,
      timezone: "UTC",
      startFrom: null,
    });
    const duplicate = () =>
      Promise.reject(Object.assign(new Error("E11000 duplicate key"), { code: 11000 }));
    const stored = (cron: string) => () =>
      Promise.resolve({ jobs: [{ type: "single", data: { schedule: marker(cron) } }], total: 1 });
    const minute = normalizeCron(every(1, "minutes")).text;

    const same = fakeBackend({ saveJob: duplicate, queryJobs: stored(minute) });
    const app = await bootstrap(application(same.backend, true).Root);
    await app.shutdown();

    const other = fakeBackend({ saveJob: duplicate, queryJobs: stored("0 0 * * * *") });
    await expect(bootstrap(application(other.backend, true).Root)).rejects.toBeInstanceOf(
      InvalidTaskSchedule,
    );
  });
});
