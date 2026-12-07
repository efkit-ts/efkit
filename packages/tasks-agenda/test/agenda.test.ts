import type { ApplicationOptions } from "@efkit/app";
import type { ModuleContext } from "@efkit/core";
import type { ModuleClass } from "@efkit/core/contracts";
import type { TaskContext, TaskService } from "@efkit/tasks";
import type { AgendaBackend } from "agenda";
import { createApplication } from "@efkit/app";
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
import { Cause, Effect, Exit, Fiber, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { agendaTasks } from "../src/services/agenda.js";
import { payload } from "./support/payload.js";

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

function application(
  backend: AgendaBackend,
  scheduled = false,
  execute?: (
    module: ModuleContext,
    tasks: ReturnType<typeof agendaTasks<typeof schemas>>,
    token: ReturnType<typeof createToken<TaskService<typeof schemas>>>,
  ) => Promise<void>,
) {
  const completed = Promise.withResolvers<void>();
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
  class Root {
    async onApplicationExecute(module: ModuleContext) {
      await execute?.(module, tasks, Tasks);
      completed.resolve();
    }
  }
  return { Root, completed: completed.promise };
}

async function run(
  fixture: { Root: ModuleClass; completed: Promise<void> },
  options?: ApplicationOptions,
) {
  const fiber = Effect.runFork(createApplication(fixture.Root, options));
  const finished = Effect.runPromise(Fiber.join(fiber));
  try {
    await Promise.race([
      fixture.completed,
      finished.then(() => {
        throw new Error("Application completed before execute finished");
      }),
    ]);
  } finally {
    const exit = await Effect.runPromise(
      Effect.andThen(Fiber.interrupt(fiber), Fiber.await(fiber)),
    );
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      // oxlint-disable-next-line eslint/no-unsafe-finally -- A shutdown failure takes precedence.
      throw Cause.squash(exit.cause);
    }
  }
}

describe("agendaTasks", () => {
  it("rejects completion before the execute hook runs", async () => {
    @Module()
    class Root {}

    await expect(run({ Root, completed: new Promise<void>(() => {}) })).rejects.toThrow(
      "Application completed before execute finished",
    );
  });

  it("reports shutdown failures while interrupting an application", async () => {
    const completed = Promise.withResolvers<void>();
    @Module()
    class Root {
      async onApplicationExecute(_module: ModuleContext) {
        completed.resolve();
      }

      onShutdownDispose() {
        throw new Error("shutdown failed");
      }
    }

    await expect(run({ Root, completed: completed.promise })).rejects.toThrow("shutdown failed");
  });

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
    const app = application(backend, false, async (module, tasks) => {
      await expect(
        module.get(tasks.token).trigger("order", { orderId: 1n } as never),
      ).rejects.toBeInstanceOf(InvalidTaskInput);
    });
    await run(app);
    // Connected once for the adapter and its Agenda instance; the application's backend stays open.
    expect(calls).toEqual({ connect: 1, disconnect: 0 });
  });

  it("does not connect and rejects work while the process runs commands only", async () => {
    const { backend, calls } = fakeBackend();
    const app = application(backend, false, async (module, tasks, Tasks) => {
      await expect(module.get(tasks.token).trigger("order", { orderId: 1 })).rejects.toBeInstanceOf(
        TaskUnavailable,
      );
      await expect(
        module.get(Tasks).scheduleTask("order", { id: "x", at: new Date() }, { orderId: 1 }),
      ).rejects.toBeInstanceOf(TaskUnavailable);
    });
    await run(app, { app: { cli: { enable: true } } });
    expect(calls.connect).toBe(0);
  });

  it("fails startup with the backend's connection error", async () => {
    const { backend } = fakeBackend({}, () =>
      Promise.reject(new Error("the database is unreachable")),
    );
    const { Root } = application(backend, true);
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "the database is unreachable",
    );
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
    await run(application(same.backend, true));

    const other = fakeBackend({ saveJob: duplicate, queryJobs: stored("0 0 * * * *") });
    await expect(
      Effect.runPromise(createApplication(application(other.backend, true).Root)),
    ).rejects.toBeInstanceOf(InvalidTaskSchedule);
  });
});
