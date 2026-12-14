import type { ApplicationContext, ModuleContext } from "@efkit/core/contracts";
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
import { createApplication } from "@efkit/app";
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
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";
import { Schema } from "effect";
import * as Cron from "effect/Cron";
import { payload } from "./support/payload.js";
import { serviceFacts } from "./support/service-facts.js";

const Order = Schema.Struct({ orderId: Schema.Number });
const schemas = { order: Order } as const;
type Schemas = typeof schemas;

/** Completes a Deferred from plain code, such as a handler body that is not an Effect. */
const settle = <A, E>(done: Deferred.Deferred<A, E>, value: A): boolean =>
  Deferred.doneUnsafe(done, Effect.succeed(value));

const runUntilCompleted = (
  program: Effect.Effect<void, unknown>,
  completed: Deferred.Deferred<void>,
) =>
  Effect.gen(function* () {
    const running = yield* program.pipe(Effect.forkChild());
    yield* Effect.raceFirst(Deferred.await(completed), Fiber.await(running)).pipe(
      Effect.ensuring(Fiber.interrupt(running)),
    );
    const exit = yield* Fiber.await(running);
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
      return yield* Effect.failCause(exit.cause);
    }
    expect(Deferred.isDoneUnsafe(completed)).toBe(true);
  });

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
        const completed = Deferred.makeUnsafe<void, never>();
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
        class Root {
          onApplicationExecute(module: ModuleContext) {
            return Effect.gen(function* () {
              const adapter = module.get(tasks.token);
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
              expect(contexts[0]?.event.id).not.toBe(contexts[1]?.event.id);
              // The task run is a CloudEvent built from the trigger's data.
              expect(contexts[0]?.event).toMatchObject({
                // The source is the module that owns the task; the identity names the type's namespace.
                source: "Root",
                subject: "task:order",
                type: "com.efkit.task.order",
              });
              expect(seen).toEqual(["2:hi", "2:hi"]);
              settle(completed, undefined);
            });
          }
        }
        yield* runUntilCompleted(createApplication(Root), completed);
      }),
  );

  it.effect("resolves TaskModule options from a generator that reads a provider", () =>
    Effect.gen(function* () {
      const payloads: number[] = [];
      const completed = Deferred.makeUnsafe<void, never>();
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
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            yield* Effect.promise(() => module.get(tasks.token).trigger("order", { orderId: 21 }));
            yield* Deferred.await(done);
            expect(payloads).toEqual([21]);
            expect(typeof module.get(Tasks).scheduleTask).toBe("function");
            expect(resolutions).toBe(1);
            settle(completed, undefined);
          });
        }
      }
      yield* runUntilCompleted(createApplication(Root), completed);
    }),
  );

  it.effect("runs sync, Promise, Effect and generator handlers in FIFO order", () =>
    Effect.gen(function* () {
      const ran: string[] = [];
      const completed = Deferred.makeUnsafe<void, never>();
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
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            const adapter = module.get(tasks.token);
            for (const name of ["sync", "promise", "effect", "generator"] as const) {
              yield* Effect.promise(() => adapter.trigger(name, { orderId: 7 }));
            }
            yield* Deferred.await(done);
            expect(ran).toEqual(["sync:7", "promise:7", "effect:7", "generator+7:7"]);
            settle(completed, undefined);
          });
        }
      }
      yield* runUntilCompleted(createApplication(Root), completed);
    }),
  );

  it.effect("resolves trigger at acceptance, before the handler finishes", () =>
    Effect.gen(function* () {
      const gate = Deferred.makeUnsafe<void, never>();
      const completed = Deferred.makeUnsafe<void, never>();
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
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            yield* Effect.promise(() =>
              module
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
            settle(completed, undefined);
          });
        }
      }
      yield* runUntilCompleted(createApplication(Root), completed);
    }),
  );

  it.effect("rejects an unknown task and input that is not JSON, before acceptance", () =>
    Effect.gen(function* () {
      const ran: number[] = [];
      const completed = Deferred.makeUnsafe<void, never>();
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
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            const adapter = module.get(tasks.token);
            const service = module.get(Tasks);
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
            settle(completed, undefined);
          });
        }
      }
      yield* runUntilCompleted(createApplication(Root), completed);
    }),
  );

  it.effect(
    "routes a handler failure to the owner's error handlers and keeps the worker running",
    () =>
      Effect.gen(function* () {
        class Boom extends Error {}
        const reports: unknown[] = [];
        const completed = Deferred.makeUnsafe<void, never>();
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
        class Root {
          onApplicationExecute(module: ModuleContext) {
            return Effect.gen(function* () {
              const adapter = module.get(tasks.token);
              yield* Effect.promise(() => adapter.trigger("order", { orderId: 1 }));
              yield* Effect.promise(() => adapter.trigger("order", { orderId: 2 }));
              yield* Deferred.await(done);
              expect(reports).toHaveLength(1);
              expect(reports[0]).toBeInstanceOf(Boom);
              expect(steps).toEqual(["task.handle"]);
              expect(ran).toEqual([1, 2]);
              settle(completed, undefined);
            });
          }
        }
        yield* runUntilCompleted(createApplication(Root), completed);
      }),
  );

  it.effect("runs handler and module middleware on the task lifecycle", () =>
    Effect.gen(function* () {
      const order: string[] = [];
      const completed = Deferred.makeUnsafe<void, never>();
      const done = Deferred.makeUnsafe<void, never>();
      const Stamped = createToken<boolean>("stamp");
      @Middleware()
      class Stamp {
        @OnStage(TaskLifecycle, "validate")
        validate(context: EventContext) {
          order.push(`validate:${context.event.subject}`);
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
          order.push(`audit:${context.module?.name}`);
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
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            yield* Effect.promise(() => module.get(tasks.token).trigger("order", { orderId: 1 }));
            yield* Deferred.await(done);
            expect(order).toEqual(["audit:Root", "validate:task:order", "handle:1", "result:true"]);
            settle(completed, undefined);
          });
        }
      }
      yield* runUntilCompleted(createApplication(Root), completed);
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
        onStartupReady(module: ModuleContext) {
          return Effect.gen(function* () {
            // Accepted while the application is still starting.
            yield* Effect.promise(() => module.get(tasks.token).trigger("order", { orderId: 1 }));
            ranWhenReadyHookFinished = ran;
          });
        }
      }
      yield* runUntilCompleted(createApplication(Root), done);
      expect(ranWhenReadyHookFinished).toBe(0);
      expect(ran).toBe(1);
    }),
  );
  it.effect("drains accepted tasks at shutdown while EventBus still dispatches", () =>
    Effect.gen(function* () {
      const gate = Deferred.makeUnsafe<void, never>();
      const started = Deferred.makeUnsafe<void, never>();
      const handles = Deferred.makeUnsafe<
        {
          trigger: () => Promise<void>;
          schedule: () => Promise<unknown>;
        },
        never
      >();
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
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            ping = module.get(EventBus).dispatchEffect("pinged");
            const adapter = module.get(tasks.token);
            const service = module.get(Tasks);
            for (const orderId of [1, 2, 3]) {
              yield* Effect.promise(() => adapter.trigger("order", { orderId }));
            }
            settle(handles, {
              trigger: () => adapter.trigger("order", { orderId: 4 }),
              schedule: () =>
                service.scheduleTask("order", { id: "late", at: new Date() }, { orderId: 4 }),
            });
            return yield* Effect.never;
          });
        }
      }
      const running = yield* createApplication(Root).pipe(Effect.forkChild());
      const retained = yield* Effect.raceFirst(
        Deferred.await(handles),
        Fiber.join(running).pipe(
          Effect.flatMap(() => Effect.die(new Error("Application exited before accepting tasks"))),
        ),
      );
      yield* Deferred.await(started);
      const shutdown = yield* Fiber.interrupt(running).pipe(Effect.forkChild());
      yield* Effect.gen(function* () {
        yield* Effect.yieldNow;
        yield* Effect.yieldNow;
        yield* Effect.promise(() =>
          expect(retained.trigger()).rejects.toBeInstanceOf(TaskUnavailable),
        );
        yield* Effect.promise(() =>
          expect(retained.schedule()).rejects.toBeInstanceOf(TaskUnavailable),
        );
      }).pipe(Effect.ensuring(Deferred.succeed(gate, undefined)));
      yield* Fiber.join(shutdown);
      const exit = yield* Fiber.await(running);
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
        return yield* Effect.failCause(exit.cause);
      }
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
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          const adapter = module.get(tasks.token);
          yield* Effect.promise(() =>
            expect(adapter.trigger("order", { orderId: 1 })).rejects.toThrow(TaskUnavailable),
          );
          yield* Effect.promise(() =>
            expect(
              module.get(Tasks).scheduleTask("order", { id: "x", at: new Date() }, { orderId: 1 }),
            ).rejects.toThrow(TaskUnavailable),
          );
          yield* Effect.promise(() =>
            expect(module.get(Tasks).unscheduleTask("x")).rejects.toThrow(TaskUnavailable),
          );
        });
      }
    }
    await Effect.runPromise(createApplication(Root, { app: { cli: { enable: true } } }));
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
    function compose(
      handlers: readonly HandlerClass[],
      execute?: (
        module: ModuleContext,
        tasks: TaskService<Schemas>,
      ) => Effect.Effect<void, unknown>,
    ) {
      const adapter = new Recording();
      const Adapter = createToken<TaskAdapter<Schemas>>("adapter");
      const Tasks = createToken<TaskService<Schemas>>("tasks");
      @Module()
      @UseLayer(Adapter, adapter)
      @UseTasks({ adapter: Adapter, token: Tasks, handlers, schemas })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return execute?.(module, module.get(Tasks));
        }
      }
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
        const { Root, adapter } = compose([Morning, HandleOrder], (_module, tasks) =>
          Effect.promise(() =>
            tasks.scheduleTask("order", { id: "daily", repeat: "0 0 8 * * *" }, { orderId: 1 }),
          ),
        );
        yield* createApplication(Root, { app: { timezone: "Asia/Bangkok" } });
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
        const { Root, adapter } = compose(
          [Declared, Carried, Inherited, HandleOrder],
          (_module, tasks) =>
            Effect.promise(() =>
              tasks.scheduleTask(
                "order",
                { id: "daily", repeat: "0 0 8 * * *", timezone: "Europe/Paris" },
                { orderId: 1 },
              ),
            ),
        );
        yield* createApplication(Root, { app: { timezone: "Asia/Bangkok" } });
        expect(adapter.declared).toEqual(["Europe/Paris", "Europe/Paris", "Asia/Bangkok"]);
        expect(adapter.scheduled).toEqual(["Europe/Paris"]);
      }),
    );

    it("rejects a UTC offset as the application zone before any worker starts", async () => {
      const { Root } = compose([HandleOrder]);
      await expect(
        Effect.runPromise(createApplication(Root, { app: { timezone: "+07:00" } })),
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
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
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
          `${messages(Cause.squash(context.cause)).join()}:${context.step}:${context.event.source}`,
        );
      }
    }
    const Adapter = createToken<TaskAdapter<Schemas>>("adapter");
    const Tasks = createToken<TaskService<Schemas>>("tasks");
    let gateStatus: string | undefined;
    let admission: PromiseSettledResult<unknown>[] = [];
    @Module()
    @UseLayer(Adapter, adapter)
    @UseTasks({
      adapter: Adapter,
      token: Tasks,
      handlers: [HandleOrder],
      schemas,
      errorHandlers: [Report],
    })
    class Root {
      onStartupStart(_module: unknown, app: ApplicationContext) {
        tasks = app.get(Tasks);
      }

      async onShutdownStop() {
        gateStatus = adapter.gate.status;
        admission = await Promise.allSettled([
          adapter.trigger(),
          tasks.scheduleTask("order", { id: "x", at: new Date() }, { orderId: 1 }),
        ]);
      }
    }
    let tasks!: TaskService<Schemas>;
    const failure = await Effect.runPromise(createApplication(Root)).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(messages(failure)).toContain("worker exploded");
    expect(gateStatus).toBe("closed");
    expect(admission).toEqual([
      { status: "rejected", reason: expect.objectContaining({ message: "worker exploded" }) },
      { status: "rejected", reason: expect.objectContaining({ message: "worker exploded" }) },
    ]);
    expect(adapter.gate.status).toBe("closed");
    await expect(adapter.trigger()).rejects.toThrow("worker exploded");
    await expect(
      tasks.scheduleTask("order", { id: "x", at: new Date() }, { orderId: 1 }),
    ).rejects.toThrow("worker exploded");
    expect(reports).toEqual(["worker exploded:task.worker:Root"]);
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

  function application(adapter: Acquiring, execute?: () => void) {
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
    class Root {
      onApplicationExecute() {
        execute?.();
      }
    }
    return Root;
  }

  it("is awaited before startup resolves, without awaiting delivery", async () => {
    const adapter = new Acquiring();
    let release = () => {};
    adapter.release = new Promise<void>((resolve) => {
      release = resolve;
    });
    let settled = false;
    let ready = () => {};
    const started = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const controller = new AbortController();
    const pending = Effect.runPromiseExit(
      createApplication(
        application(adapter, () => {
          settled = true;
          ready();
        }),
      ),
      { signal: controller.signal },
    );
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(settled).toBe(false);
      release();
      // Delivery waits for readiness, which follows startup: awaiting it here would deadlock.
      await Promise.race([
        started,
        pending.then((exit) => {
          if (Exit.isFailure(exit)) {
            throw Cause.squash(exit.cause);
          }
          throw new Error("Application exited before startup completed");
        }),
      ]);
      expect(settled).toBe(true);
    } finally {
      release();
      controller.abort();
    }
    const exit = await pending;
    expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
    expect(adapter.released).toBe(true);
  });

  it("fails startup with its error and releases what it acquired", async () => {
    const adapter = new Acquiring();
    adapter.failure = new Error("storage is unreachable");
    await expect(Effect.runPromise(createApplication(application(adapter)))).rejects.toThrow(
      "storage is unreachable",
    );
    expect(adapter.released).toBe(true);
  });
});
