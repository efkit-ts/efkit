import type {
  ApplicationHookContext,
  ConfiguredModule,
  LazyOptions,
  ModuleContext,
  ModuleLifecycle,
  ModuleUse,
  Token,
} from "@efkit/core/contracts";
import type { ModuleClass } from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import {
  ApplicationReadiness,
  BackgroundWork,
  createToken,
  resolveAdapter,
} from "@efkit/core/extension";
import { EventBus, EventModule } from "@efkit/events";
import { Clock, Cause, Deferred, Effect, Exit, Fiber, Scope } from "effect";
import type { TaskPlan } from "./types/task-plan.js";
import type { TaskStartContext, TaskWorker } from "./types/task-worker.js";
import type { TaskAdapter, TaskModuleOptions, TaskSchemas } from "./types/tasks.js";
import { TaskUnavailable } from "./errors/task-unavailable.js";
import { dispatchTask } from "./events/dispatch-task.js";
import { planTasks } from "./events/plan-tasks.js";
import { namedZone } from "./schedules/named-zone.js";
import { TaskRegistration } from "./services/task-registration.js";

type Worker = TaskAdapter<TaskSchemas> & TaskWorker;

interface Binding {
  readonly use: ModuleUse<TaskModuleOptions>;
  readonly plan: TaskPlan;
  /** Owns the worker, its scheduler and its resources; this module closes it before EventBus stops. */
  readonly scope: Token<Scope.Closeable>;
  readonly adapter: Token<Worker>;
  readonly registration: TaskRegistration;
  worker: Worker | undefined;
  /** Why the worker stopped accepting work, when it failed while the application ran. */
  failure: unknown;
}

function isWorker(adapter: unknown): adapter is Worker {
  const worker = adapter as Partial<Worker> | undefined;
  return (
    typeof worker?.trigger === "function" &&
    typeof worker.start === "function" &&
    typeof worker.schedule === "function" &&
    typeof worker.unschedule === "function" &&
    typeof worker.reject === "function" &&
    typeof worker.stop === "function"
  );
}

@Module({ deps: [EventModule] })
export class TaskModule implements ModuleLifecycle<TaskModuleOptions> {
  #bindings: readonly Binding[] = [];
  #started: readonly Binding[] = [];

  static configure(
    options: LazyOptions<TaskModuleOptions>,
  ): ConfiguredModule<typeof TaskModule, TaskModuleOptions> {
    return { module: TaskModule, options };
  }

  onStartupInit(module: ModuleContext<TaskModuleOptions>, app: ApplicationHookContext) {
    // The application zone applies to every schedule that names none; a bad value fails here.
    const timezone = app.config.app?.timezone;
    if (timezone !== undefined) {
      if (typeof timezone !== "string") {
        throw new TypeError("app.timezone must be a named timezone");
      }
      namedZone(timezone, "app.timezone");
    }
    const adapters = new Set<Token>();
    this.#bindings = module.uses
      .filter((use) => use.source === "import")
      .map((use) => {
        const options = use.options;
        if (!options || !options.adapter || !options.token || !Array.isArray(options.handlers)) {
          throw new TypeError("Tasks requires an adapter, a token and handlers");
        }
        if (adapters.has(options.adapter)) {
          throw new Error("Tasks adapter is registered more than once");
        }
        adapters.add(options.adapter);
        const plan = planTasks(options, use.owner, app.metadata, timezone);
        const scope = createToken<Scope.Closeable>(`tasks:scope:${use.owner.name}`);
        module.useLayer(
          {
            token: scope,
            *use() {
              return yield* Effect.scope;
            },
          },
          use,
        );
        const registration = new TaskRegistration(plan);
        module.useLayer({ token: options.token, use: registration }, use);
        return {
          use,
          plan,
          scope,
          adapter: resolveAdapter(module, use) as Token<Worker>,
          registration,
          worker: undefined,
          failure: undefined,
        };
      });
  }

  onStartupStart(module: ModuleContext<TaskModuleOptions>, app: ApplicationHookContext) {
    const bus = module.get(EventBus);
    const instances = new Set<object>();
    const bindings = this.#bindings.map((binding) => {
      const adapter = module.get(binding.adapter);
      if (!isWorker(adapter)) {
        throw new TypeError(
          "Tasks adapter must provide trigger, start, schedule, unschedule, reject and stop",
        );
      }
      if (instances.has(adapter)) {
        throw new Error("The same tasks adapter instance is registered more than once");
      }
      instances.add(adapter);
      for (const handler of binding.plan.handlers) {
        if (
          bus.ownerOf(handler) !== binding.use.owner ||
          !EventModule.getEvent(handler, app.metadata)
        ) {
          throw new Error(
            `${handler.name} must be a task handler owned by ${binding.use.owner.name}`,
          );
        }
      }
      return { ...binding, worker: adapter };
    });
    return Effect.gen({ self: this }, function* () {
      const background = yield* BackgroundWork;
      const readiness = yield* ApplicationReadiness;
      const clock = yield* Clock.Clock;
      for (const binding of bindings) {
        const { owner } = binding.use;
        const worker = binding.worker!;
        const scope = module.get(binding.scope);
        const context: TaskStartContext = {
          plan: binding.plan,
          dispatch: dispatchTask(bus, owner, binding.plan),
          reportFailure: (cause, step) =>
            bus.reportError(cause, { source: "tasks", module: owner, step }),
          ready: readiness.ready,
        };
        let acquired = false;
        yield* background.start(
          Effect.gen({ self: this }, function* () {
            acquired = true;
            const opened = Deferred.makeUnsafe<Exit.Exit<unknown, unknown>, never>();
            // The worker belongs to the task scope, which also provides the Scope its resources
            // attach to: the hook's own lifecycle scope is closed once the hook returns.
            // The background work only observes the worker.
            const fiber = yield* Effect.forkIn(
              Effect.provideService(
                Effect.flatMap(
                  Effect.onExit(worker.start(context), (exit) =>
                    Effect.sync(() => Deferred.doneUnsafe(opened, Effect.succeed(exit))),
                  ),
                  (deliver) => deliver,
                ),
                Scope.Scope,
                scope,
              ),
              scope,
            );
            // Startup awaits what the worker acquires, never readiness: that follows every start hook.
            const exit = yield* Deferred.await(opened);
            if (Exit.isFailure(exit)) {
              return yield* Effect.failCause(exit.cause);
            }
            return this.#observe(binding, fiber, bus, owner);
          }),
        );
        binding.registration.attach(worker, () => clock.currentTimeMillisUnsafe());
        if (acquired) {
          this.#started = [...this.#started, binding];
        } else {
          worker.reject(
            new TaskUnavailable({ message: "This process runs commands only: tasks do not start" }),
          );
        }
      }
      yield* Effect.logInfo("Task workers started").pipe(
        Effect.annotateLogs({ workers: bindings.length }),
      );
    });
  }

  /** Before EventBus stops: close admission, drain accepted work, then release the task scope. */
  onShutdownStop(module: ModuleContext<TaskModuleOptions>) {
    const bindings = this.#started;
    this.#started = [];
    return Effect.gen({ self: this }, function* () {
      const failures: unknown[] = [];
      for (const binding of [...bindings].reverse()) {
        const worker = binding.worker!;
        worker.reject(
          binding.failure ?? new TaskUnavailable({ message: "The application is shutting down" }),
        );
        // A worker that failed while the application ran is reported again with the shutdown errors.
        if (binding.failure !== undefined) {
          failures.push(binding.failure);
        }
        const stopped = yield* Effect.exit(
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.tryPromise({ try: () => worker.stop(), catch: (error) => error }),
        );
        const closed = yield* Effect.exit(Scope.close(module.get(binding.scope), Exit.void));
        for (const exit of [stopped, closed]) {
          if (Exit.isFailure(exit)) {
            failures.push(Cause.squash(exit.cause));
          }
        }
      }
      if (failures.length === 1) {
        return yield* Effect.fail(failures[0]);
      }
      if (failures.length > 0) {
        return yield* Effect.fail(new AggregateError(failures, "Stopping tasks failed"));
      }
    });
  }

  /** Reports a failed worker once, rejects later submissions with its cause, then fails with that cause. */
  #observe(
    binding: Binding,
    worker: Fiber.Fiber<void, unknown>,
    bus: EventBus,
    owner: ModuleClass,
  ): Effect.Effect<void, unknown> {
    return Effect.gen(function* () {
      const exit = yield* Fiber.await(worker);
      binding.worker!.reject(
        Exit.isSuccess(exit)
          ? new TaskUnavailable({ message: "The task adapter stopped" })
          : Cause.squash(exit.cause),
      );
      if (Exit.isSuccess(exit) || Cause.hasInterruptsOnly(exit.cause)) {
        return;
      }
      binding.failure = Cause.squash(exit.cause);
      const handled = yield* Effect.exit(
        bus.dispatchError(exit.cause, { source: "tasks", module: owner, step: "task.worker" }),
      );
      yield* Effect.logError("Task worker failed").pipe(
        Effect.annotateLogs({ module: owner.name }),
      );
      return yield* Effect.failCause(Exit.isFailure(handled) ? handled.cause : exit.cause);
    });
  }
}
