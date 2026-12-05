import type { ApplicationHookContext } from "@efkit/core/contracts";
import type { EventContext, EventErrorContext } from "@efkit/events";
import type { HandlerClass } from "@efkit/events";
import type {
  PreparedSchedule,
  TaskAdapter,
  TaskContext,
  TaskService,
  TaskStartContext,
  TaskWorker,
} from "@efkit/tasks";
import type { Scope } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { createModuleApplication } from "@efkit/app";
import { bootstrap } from "@efkit/app/host";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import {
  EventBus,
  EventModule,
  Middleware,
  On,
  OnError,
  OnStage,
  UseMiddleware,
} from "@efkit/events";
import {
  InvalidTaskInput,
  inProcessTasks,
  OnSchedule,
  OnTask,
  TaskGate,
  TaskLifecycle,
  TaskModule,
  TaskUnavailable,
  UnknownTask,
  UseTasks,
} from "@efkit/tasks";
import { Cause, Deferred, Effect, Fiber } from "effect";
import { Schema } from "effect";
import * as Cron from "effect/Cron";
import { serviceFacts } from "../../app/test/support/service-facts.js";
import { payload } from "./support/payload.js";

const Order = Schema.Struct({ orderId: Schema.Number });
const schemas = { order: Order } as const;
type Schemas = typeof schemas;

interface Stoppable {
  shutdownEffect(): Effect.Effect<void>;
}

/** Completes a Deferred from plain code, such as a handler body that is not an Effect. */
const settle = <A, E>(done: Deferred.Deferred<A, E>, value: A): boolean =>
  Deferred.doneUnsafe(done, Effect.succeed(value));

function messages(error: unknown): string[] {
  if (error instanceof AggregateError) {
    return error.errors.flatMap(messages);
  }
  return [error instanceof Error ? error.message : String(error)];
}

describe("tasks with the in-process adapter", () => {
  it.effect(
    "decodes the payload, gives each invocation its own context and the owner's services",
    () =>
      Effect.gen(function* () {
        const contexts: TaskContext<typeof Order>[] = [];
        const seen: string[] = [];
        const done = Deferred.makeUnsafe<void, never>();
        class Multiplier {
          readonly factor = 2;
        }
        class Greeter {
          readonly hello = "hi";
        }
        @OnTask("order")
        @payload(Order)
        class HandleOrder {
          async *handle(context: TaskContext<typeof Order>) {
            // Dependencies of the owner, read where they are used.
            const multiplier = yield* serviceKey(Multiplier, this);
            const greeter = yield* serviceKey(Greeter, this);
            seen.push(`${multiplier.factor}:${greeter.hello}`);
            contexts.push(context);
            if (contexts.length === 2) {
              settle(done, undefined);
            }
          }
        }
        serviceFacts(HandleOrder, Multiplier, Greeter);
        const tasks = inProcessTasks<typeof schemas>();
        const Tasks = createToken<TaskService<Schemas>>("tasks");
        @Module()
        @UseLayer(Multiplier)
        @UseLayer(Greeter)
        @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
        class Root {}
        const app = yield* createModuleApplication(Root);
        const adapter = app.get(tasks.token);
        const input = { orderId: 21 };
        const accepted = adapter.trigger("order", input);
        // The input was snapshotted at the call: changing it afterwards changes nothing.
        input.orderId = 1;
        yield* Effect.promise(() => accepted);
        yield* Effect.promise(() => adapter.trigger("order", { orderId: 5 }));
        yield* Deferred.await(done);
        expect(contexts.map((context) => context.payload)).toEqual([
          { orderId: 21 },
          { orderId: 5 },
        ]);
        expect(contexts[0]?.store).not.toBe(contexts[1]?.store);
        expect(contexts[0]?.metadata.invocationId).not.toBe(contexts[1]?.metadata.invocationId);
        expect(contexts[0]?.metadata).toMatchObject({ source: "tasks", eventName: "task:order" });
        expect(seen).toEqual(["2:hi", "2:hi"]);
      }),
  );

  it.effect("resolves TaskModule options from a generator that reads a provider", () =>
    Effect.gen(function* () {
      const payloads: number[] = [];
      const done = Deferred.makeUnsafe<void, never>();
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        handle(context: TaskContext<typeof Order>) {
          payloads.push(context.payload.orderId);
          settle(done, undefined);
        }
      }
      const tasks = inProcessTasks<typeof schemas>();
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      const Registry = createToken<Schemas>("task-schemas");
      let resolutions = 0;
      @Module()
      @UseLayer(Registry, schemas)
      @UseModule(EventModule.configure({ handlers: [HandleOrder], lifecycle: TaskLifecycle }), {
        shared: true,
      })
      @UseModule(
        TaskModule.configure(function* () {
          resolutions++;
          return {
            adapter: tasks.token,
            token: Tasks,
            handlers: [HandleOrder],
            schemas: yield* serviceKey(Registry),
          };
        }),
      )
      @UseLayer(tasks.provider)
      class Root {}
      const app = yield* createModuleApplication(Root);
      yield* Effect.promise(() => app.get(tasks.token).trigger("order", { orderId: 21 }));
      yield* Deferred.await(done);
      expect(payloads).toEqual([21]);
      expect(typeof app.get(Tasks).scheduleTask).toBe("function");
      expect(resolutions).toBe(1);
    }),
  );

  it.effect("runs sync, Promise, Effect and generator handlers in FIFO order", () =>
    Effect.gen(function* () {
      const ran: string[] = [];
      const done = Deferred.makeUnsafe<void, never>();
      const record = (style: string, context: TaskContext<typeof Order>) => {
        ran.push(`${style}:${context.payload.orderId}`);
        if (ran.length === 4) {
          settle(done, undefined);
        }
      };
      @OnTask("sync")
      @payload(Order)
      class Sync {
        handle(context: TaskContext<typeof Order>) {
          record("sync", context);
        }
      }
      @OnTask("promise")
      @payload(Order)
      class PromiseHandler {
        async handle(context: TaskContext<typeof Order>) {
          await Promise.resolve();
          record("promise", context);
        }
      }
      @OnTask("effect")
      @payload(Order)
      class EffectHandler {
        handle(context: TaskContext<typeof Order>) {
          return Effect.sync(() => record("effect", context));
        }
      }
      @OnTask("generator")
      @payload(Order)
      class Generator {
        *handle(context: TaskContext<typeof Order>) {
          const orderId = yield* Effect.succeed(context.payload.orderId);
          record(`generator+${orderId}`, context);
        }
      }
      const all = { sync: Order, promise: Order, effect: Order, generator: Order } as const;
      const tasks = inProcessTasks<typeof all>();
      const Tasks = createToken<TaskService<typeof all>>("tasks");
      @Module()
      @UseTasks({
        adapter: tasks,
        token: Tasks,
        handlers: [Sync, PromiseHandler, EffectHandler, Generator],
        schemas: all,
      })
      class Root {}
      const app = yield* createModuleApplication(Root);
      const adapter = app.get(tasks.token);
      for (const name of ["sync", "promise", "effect", "generator"] as const) {
        yield* Effect.promise(() => adapter.trigger(name, { orderId: 7 }));
      }
      yield* Deferred.await(done);
      expect(ran).toEqual(["sync:7", "promise:7", "effect:7", "generator+7:7"]);
    }),
  );

  it.effect("resolves trigger at acceptance, before the handler finishes", () =>
    Effect.gen(function* () {
      const gate = Deferred.makeUnsafe<void, never>();
      const started = Deferred.makeUnsafe<void, never>();
      const finished = Deferred.makeUnsafe<void, never>();
      let settled = false;
      @OnTask("order")
      @payload(Order)
      class Blocking {
        *handle() {
          settle(started, undefined);
          yield* Deferred.await(gate);
          settle(finished, undefined);
        }
      }
      const tasks = inProcessTasks<typeof schemas>();
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [Blocking], schemas })
      class Root {}
      const app = yield* createModuleApplication(Root);
      yield* Effect.promise(() =>
        app
          .get(tasks.token)
          .trigger("order", { orderId: 1 })
          .then(() => {
            settled = true;
          }),
      );
      yield* Deferred.await(started);
      expect(settled).toBe(true);
      expect(Deferred.isDoneUnsafe(finished)).toBe(false);
      yield* Deferred.succeed(gate, undefined);
      yield* Deferred.await(finished);
    }),
  );

  it.effect("rejects an unknown task and input that is not JSON, before acceptance", () =>
    Effect.gen(function* () {
      const ran: number[] = [];
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        handle(context: TaskContext<typeof Order>) {
          ran.push(context.payload.orderId);
        }
      }
      const tasks = inProcessTasks<typeof schemas>();
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
      class Root {}
      const app = yield* createModuleApplication(Root);
      const adapter = app.get(tasks.token);
      const service = app.get(Tasks);
      const at = new Date();
      yield* Effect.promise(() =>
        expect(adapter.trigger("unknown" as "order", { orderId: 1 })).rejects.toBeInstanceOf(
          UnknownTask,
        ),
      );
      yield* Effect.promise(() =>
        expect(adapter.trigger("order", { orderId: Number.NaN })).rejects.toBeInstanceOf(
          InvalidTaskInput,
        ),
      );
      yield* Effect.promise(() =>
        expect(
          adapter.trigger("order", { orderId: 1, when: new Date() } as never),
        ).rejects.toBeInstanceOf(InvalidTaskInput),
      );
      yield* Effect.promise(() =>
        expect(
          service.scheduleTask("unknown" as "order", { id: "x", at }, {} as never),
        ).rejects.toThrow(UnknownTask),
      );
      yield* Effect.promise(() =>
        expect(
          service.scheduleTask("order", { id: "x", at }, { orderId: 1n } as never),
        ).rejects.toBeInstanceOf(InvalidTaskInput),
      );
      yield* Effect.yieldNow;
      expect(ran).toEqual([]);
    }),
  );

  it.effect(
    "routes a handler failure to the owner's error handlers and keeps the worker running",
    () =>
      Effect.gen(function* () {
        class Boom extends Error {}
        const reports: unknown[] = [];
        const steps: string[] = [];
        const ran: number[] = [];
        const done = Deferred.makeUnsafe<void, never>();
        @OnTask("order")
        @payload(Order)
        class HandleOrder {
          handle(context: TaskContext<typeof Order>) {
            ran.push(context.payload.orderId);
            if (context.payload.orderId === 1) {
              throw new Boom("nope");
            }
            if (ran.length === 2) {
              settle(done, undefined);
            }
          }
        }
        @OnError(Boom)
        class Report {
          handle(context: EventErrorContext) {
            reports.push(Cause.squash(context.cause));
            steps.push(context.step);
          }
        }
        const tasks = inProcessTasks<typeof schemas>();
        const Tasks = createToken<TaskService<Schemas>>("tasks");
        @Module()
        @UseTasks({
          adapter: tasks,
          token: Tasks,
          handlers: [HandleOrder],
          schemas,
          errorHandlers: [Report],
        })
        class Root {}
        const app = yield* createModuleApplication(Root);
        const adapter = app.get(tasks.token);
        yield* Effect.promise(() => adapter.trigger("order", { orderId: 1 }));
        yield* Effect.promise(() => adapter.trigger("order", { orderId: 2 }));
        yield* Deferred.await(done);
        expect(reports).toHaveLength(1);
        expect(reports[0]).toBeInstanceOf(Boom);
        expect(steps).toEqual(["task.handle"]);
        expect(ran).toEqual([1, 2]);
      }),
  );

  it.effect("runs handler and module middleware on the task lifecycle", () =>
    Effect.gen(function* () {
      const order: string[] = [];
      const done = Deferred.makeUnsafe<void, never>();
      const Stamped = createToken<boolean>("stamp");
      @Middleware()
      class Stamp {
        @OnStage(TaskLifecycle, "validate")
        validate(context: EventContext) {
          order.push(`validate:${context.metadata.eventName}`);
          context.store.set(Stamped, true);
        }

        @OnStage(TaskLifecycle, "result")
        result(context: EventContext) {
          order.push(`result:${context.store.get(Stamped)}`);
          settle(done, undefined);
        }
      }
      @Middleware()
      class Audit {
        @OnStage(TaskLifecycle, "validate")
        validate(context: EventContext) {
          order.push(`audit:${context.metadata.module?.name}`);
        }
      }
      @OnTask("order")
      @payload(Order)
      @UseMiddleware(Stamp)
      class HandleOrder {
        handle(context: TaskContext<typeof Order>) {
          order.push(`handle:${context.payload.orderId}`);
        }
      }
      const tasks = inProcessTasks<typeof schemas>();
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      @Module()
      @UseTasks({
        adapter: tasks,
        token: Tasks,
        handlers: [HandleOrder],
        schemas,
        middleware: [Audit],
      })
      class Root {}
      const app = yield* createModuleApplication(Root);
      yield* Effect.promise(() => app.get(tasks.token).trigger("order", { orderId: 1 }));
      yield* Deferred.await(done);
      expect(order).toEqual(["audit:Root", "validate:task:order", "handle:1", "result:true"]);
    }),
  );

  it.effect("dispatches nothing before the application is ready", () =>
    Effect.gen(function* () {
      const done = Deferred.makeUnsafe<void, never>();
      let ran = 0;
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        handle() {
          ran += 1;
          settle(done, undefined);
        }
      }
      const tasks = inProcessTasks<typeof schemas>();
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      let ranWhenReadyHookFinished: number | undefined;
      @Module()
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
      class Root {
        onStartupReady(_module: unknown, app: ApplicationHookContext) {
          return Effect.gen(function* () {
            // Accepted while the application is still starting.
            yield* Effect.promise(() => app.get(tasks.token).trigger("order", { orderId: 1 }));
            ranWhenReadyHookFinished = ran;
          });
        }
      }
      yield* createModuleApplication(Root);
      expect(ranWhenReadyHookFinished).toBe(0);
      yield* Deferred.await(done);
      expect(ran).toBe(1);
    }),
  );
  it.effect("drains accepted tasks at shutdown while EventBus still dispatches", () =>
    Effect.gen(function* () {
      const gate = Deferred.makeUnsafe<void, never>();
      const started = Deferred.makeUnsafe<void, never>();
      const order: string[] = [];
      let ping: Effect.Effect<unknown, unknown> = Effect.void;
      @OnTask("order")
      @payload(Order)
      class HandleOrder {
        *handle(context: TaskContext<typeof Order>) {
          if (context.payload.orderId === 1) {
            settle(started, undefined);
            yield* Deferred.await(gate);
          }
          // A task that drains at shutdown still dispatches through EventBus.
          yield* ping;
          order.push(`order:${context.payload.orderId}`);
        }
      }
      @On("pinged")
      class Pinged {
        handle() {
          order.push("ping");
        }
      }
      const tasks = inProcessTasks<typeof schemas>();
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      @Module()
      @UseModule(EventModule.configure({ handlers: [Pinged] }))
      @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
      class Root {}
      const app = yield* createModuleApplication(Root);
      ping = app.get(EventBus).dispatchEffect("pinged");
      const adapter = app.get(tasks.token);
      // Read before shutdown: `get` refuses while the application stops.
      const service = app.get(Tasks);
      for (const orderId of [1, 2, 3]) {
        yield* Effect.promise(() => adapter.trigger("order", { orderId }));
      }
      yield* Deferred.await(started);
      const shutdown = yield* (app as unknown as Stoppable)
        .shutdownEffect()
        .pipe(Effect.forkChild());
      yield* Effect.yieldNow;
      yield* Effect.yieldNow;
      yield* Effect.promise(() =>
        expect(adapter.trigger("order", { orderId: 4 })).rejects.toBeInstanceOf(TaskUnavailable),
      );
      yield* Effect.promise(() =>
        expect(
          service.scheduleTask("order", { id: "late", at: new Date() }, { orderId: 4 }),
        ).rejects.toBeInstanceOf(TaskUnavailable),
      );
      yield* Deferred.succeed(gate, undefined);
      yield* Fiber.join(shutdown);
      expect(order).toEqual(["ping", "order:1", "ping", "order:2", "ping", "order:3"]);
    }),
  );

  it("rejects work while the process runs commands only", async () => {
    @OnTask("order")
    @payload(Order)
    class HandleOrder {
      handle() {}
    }
    const tasks = inProcessTasks<typeof schemas>();
    const Tasks = createToken<TaskService<Schemas>>("tasks");
    @Module()
    @UseTasks({ adapter: tasks, token: Tasks, handlers: [HandleOrder], schemas })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root, { app: { cli: { enable: true } } });
          const adapter = app.get(tasks.token);
          yield* Effect.promise(() =>
            expect(adapter.trigger("order", { orderId: 1 })).rejects.toThrow(TaskUnavailable),
          );
          yield* Effect.promise(() =>
            expect(
              app.get(Tasks).scheduleTask("order", { id: "x", at: new Date() }, { orderId: 1 }),
            ).rejects.toThrow(TaskUnavailable),
          );
          yield* Effect.promise(() =>
            expect(app.get(Tasks).unscheduleTask("x")).rejects.toThrow(TaskUnavailable),
          );
        }),
      ),
    );
  });

  describe("app.timezone", () => {
    /** An adapter that records the zone of each declared and runtime schedule it receives. */
    class Recording implements TaskAdapter<Schemas>, TaskWorker {
      readonly declared: string[] = [];
      readonly scheduled: string[] = [];

      trigger(): Promise<void> {
        return Promise.resolve();
      }

      start(
        context: TaskStartContext,
      ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope> {
        this.declared.push(...context.plan.schedules.map(({ cron }) => cron.timezone));
        return Effect.succeed(Effect.asVoid(context.ready));
      }

      schedule(prepared: PreparedSchedule): Promise<void> {
        this.scheduled.push(prepared.repeat?.timezone ?? "once");
        return Promise.resolve();
      }

      unschedule(): Promise<void> {
        return Promise.resolve();
      }

      reject(): void {}

      stop(): Promise<void> {
        return Promise.resolve();
      }
    }

    /** One registration of `handlers` over a recording adapter. */
    function compose(handlers: readonly HandlerClass[]) {
      const adapter = new Recording();
      const Adapter = createToken<TaskAdapter<Schemas>>("adapter");
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      @Module()
      @UseLayer(Adapter, adapter)
      @UseTasks({ adapter: Adapter, token: Tasks, handlers, schemas })
      class Root {}
      return { Root, adapter, Tasks };
    }

    @OnTask("order")
    @payload(Order)
    class HandleOrder {
      handle() {}
    }

    it.effect("evaluates declared and runtime schedules without a zone in the application's", () =>
      Effect.gen(function* () {
        @OnSchedule("0 0 8 * * *")
        class Morning {
          handle() {}
        }
        const { Root, adapter, Tasks } = compose([Morning, HandleOrder]);
        const app = yield* createModuleApplication(Root, { app: { timezone: "Asia/Bangkok" } });
        yield* Effect.promise(() =>
          app
            .get(Tasks)
            .scheduleTask("order", { id: "daily", repeat: "0 0 8 * * *" }, { orderId: 1 }),
        );
        expect(adapter.declared).toEqual(["Asia/Bangkok"]);
        expect(adapter.scheduled).toEqual(["Asia/Bangkok"]);
      }),
    );

    it.effect("lets a schedule's own timezone and a Cron's own zone take precedence", () =>
      Effect.gen(function* () {
        @OnSchedule("0 0 8 * * *", { timezone: "Europe/Paris" })
        class Declared {
          handle() {}
        }
        @OnSchedule(Cron.parseUnsafe("0 0 8 * * *", "Europe/Paris"))
        class Carried {
          handle() {}
        }
        @OnSchedule("0 0 8 * * *")
        class Inherited {
          handle() {}
        }
        const { Root, adapter, Tasks } = compose([Declared, Carried, Inherited, HandleOrder]);
        const app = yield* createModuleApplication(Root, { app: { timezone: "Asia/Bangkok" } });
        yield* Effect.promise(() =>
          app
            .get(Tasks)
            .scheduleTask(
              "order",
              { id: "daily", repeat: "0 0 8 * * *", timezone: "Europe/Paris" },
              { orderId: 1 },
            ),
        );
        expect(adapter.declared).toEqual(["Europe/Paris", "Europe/Paris", "Asia/Bangkok"]);
        expect(adapter.scheduled).toEqual(["Europe/Paris"]);
      }),
    );

    it("rejects a UTC offset as the application zone before any worker starts", async () => {
      const { Root } = compose([HandleOrder]);
      await expect(
        Effect.runPromise(
          Effect.scoped(createModuleApplication(Root, { app: { timezone: "+07:00" } })),
        ),
      ).rejects.toThrow("app.timezone must be a named timezone");
    });
  });

  it("rejects an adapter that is registered twice", async () => {
    class Fake implements TaskAdapter<Schemas>, TaskWorker {
      trigger(): Promise<void> {
        return Promise.resolve();
      }

      start(
        context: TaskStartContext,
      ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope> {
        return Effect.succeed(Effect.asVoid(context.ready));
      }

      schedule(): Promise<void> {
        return Promise.resolve();
      }

      unschedule(): Promise<void> {
        return Promise.resolve();
      }

      reject(): void {}

      stop(): Promise<void> {
        return Promise.resolve();
      }
    }
    const Adapter = createToken<TaskAdapter<Schemas>>("adapter");
    @OnTask("order")
    @payload(Order)
    class HandleOrder {
      handle() {}
    }
    @Module()
    @UseLayer(Adapter, new Fake())
    @UseTasks({
      adapter: Adapter,
      token: createToken<TaskService<Schemas>>("one"),
      handlers: [HandleOrder],
      schemas,
    })
    @UseTasks({
      adapter: Adapter,
      token: createToken<TaskService<Schemas>>("two"),
      handlers: [HandleOrder],
      schemas,
    })
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      /registered more than once/,
    );
  });
});

describe("a failed task worker", () => {
  class Exploding implements TaskAdapter<Schemas>, TaskWorker {
    readonly gate = new TaskGate();

    trigger(): Promise<void> {
      return this.gate.wait();
    }

    start = (context: TaskStartContext): Effect.Effect<Effect.Effect<void, unknown>, unknown> =>
      Effect.sync(() => {
        this.gate.open();
        return Effect.gen(function* () {
          yield* context.ready;
          yield* Effect.sleep(5);
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          return yield* Effect.fail(new Error("worker exploded"));
        });
      });

    schedule(): Promise<void> {
      return this.gate.wait();
    }

    unschedule(): Promise<void> {
      return this.gate.wait();
    }

    reject(cause: unknown): void {
      this.gate.close(cause);
    }

    stop(): Promise<void> {
      return Promise.resolve();
    }
  }

  it("is reported once, rejects later submissions with its cause, and fails shutdown", async () => {
    const adapter = new Exploding();
    const reports: string[] = [];
    @OnTask("order")
    @payload(Order)
    class HandleOrder {
      handle() {}
    }
    @OnError(Error)
    class Report {
      handle(context: EventErrorContext) {
        reports.push(
          `${messages(Cause.squash(context.cause)).join()}:${context.step}:${context.metadata.source}`,
        );
      }
    }
    const Adapter = createToken<TaskAdapter<Schemas>>("adapter");
    const Tasks = createToken<TaskService<Schemas>>("tasks");
    @Module()
    @UseLayer(Adapter, adapter)
    @UseTasks({
      adapter: Adapter,
      token: Tasks,
      handlers: [HandleOrder],
      schemas,
      errorHandlers: [Report],
    })
    class Root {}
    const app = await bootstrap(Root);
    try {
      for (let attempt = 0; adapter.gate.status !== "closed" && attempt < 200; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(adapter.gate.status).toBe("closed");
      await expect(app.get(Adapter).trigger("order", { orderId: 1 })).rejects.toThrow(
        "worker exploded",
      );
      await expect(
        app.get(Tasks).scheduleTask("order", { id: "x", at: new Date() }, { orderId: 1 }),
      ).rejects.toThrow("worker exploded");
      expect(reports).toEqual(["worker exploded:task.worker:tasks"]);
    } finally {
      const failure = await app.shutdown().then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(messages(failure)).toContain("worker exploded");
    }
  });
});

describe("a task worker's acquisition", () => {
  /** Acquires a resource, waits for `release`, then fails with `failure` or delivers until stopped. */
  class Acquiring implements TaskAdapter<Schemas>, TaskWorker {
    readonly gate = new TaskGate();
    release: Promise<void> = Promise.resolve();
    failure: unknown;
    released = false;

    trigger(): Promise<void> {
      return this.gate.wait();
    }

    start = (
      context: TaskStartContext,
    ): Effect.Effect<Effect.Effect<void, unknown>, unknown, Scope.Scope> =>
      Effect.gen({ self: this }, function* () {
        yield* Effect.acquireRelease(Effect.void, () =>
          Effect.sync(() => {
            this.released = true;
          }),
        );
        yield* Effect.promise(() => this.release);
        if (this.failure !== undefined) {
          return yield* Effect.fail(this.failure);
        }
        this.gate.open();
        return Effect.gen({ self: this }, function* () {
          yield* context.ready;
          return yield* Effect.never;
        });
      });

    schedule(): Promise<void> {
      return this.gate.wait();
    }

    unschedule(): Promise<void> {
      return this.gate.wait();
    }

    reject(cause: unknown): void {
      this.gate.close(cause);
    }

    stop(): Promise<void> {
      return Promise.resolve();
    }
  }

  function application(adapter: Acquiring) {
    @OnTask("order")
    @payload(Order)
    class HandleOrder {
      handle() {}
    }
    const Adapter = createToken<TaskAdapter<Schemas>>("adapter");
    @Module()
    @UseLayer(Adapter, adapter)
    @UseTasks({
      adapter: Adapter,
      token: createToken<TaskService<Schemas>>("tasks"),
      handlers: [HandleOrder],
      schemas,
    })
    class Root {}
    return Root;
  }

  it("is awaited before startup resolves, without awaiting delivery", async () => {
    const adapter = new Acquiring();
    let release = () => {};
    adapter.release = new Promise<void>((resolve) => {
      release = resolve;
    });
    let settled = false;
    const pending = bootstrap(application(adapter)).then(
      (app) => {
        settled = true;
        return app;
      },
      (error: unknown) => {
        settled = true;
        throw error;
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(settled).toBe(false);
    release();
    // Delivery waits for readiness, which follows startup: awaiting it here would deadlock.
    const app = await pending;
    await app.shutdown();
    expect(adapter.released).toBe(true);
  });

  it("fails startup with its error and releases what it acquired", async () => {
    const adapter = new Acquiring();
    adapter.failure = new Error("storage is unreachable");
    await expect(bootstrap(application(adapter))).rejects.toThrow("storage is unreachable");
    expect(adapter.released).toBe(true);
  });
});
