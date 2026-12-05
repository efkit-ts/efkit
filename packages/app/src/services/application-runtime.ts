import type { ApplicationHostConfig, ApplicationSettings } from "@efkit/core";
import type {
  ApplicationContext,
  MetadataReader,
  ModuleDefinition,
  RuntimeServices,
  ModuleClass,
  Token,
} from "@efkit/core/contracts";
import type { PreparedRuntime, StagedModuleRuntime } from "@efkit/core/runtime";
import { ApplicationConfig, CurrentLifecycle, ProviderModule } from "@efkit/core";
import { ApplicationReadiness, BackgroundWork } from "@efkit/core/extension";
import { invoke } from "@efkit/core/runtime";
import { Cause, Context, Deferred, Duration, Effect, Exit, Scope } from "effect";
import type { Application, ApplicationState } from "../types/application.js";
import { ApplicationBackgroundWork } from "./background-work.js";
import { shutdownBudget } from "./shutdown-budget.js";

/** The settings a module sees: host settings only, never another module's values. */
function hostConfig(settings: ApplicationSettings): ApplicationHostConfig {
  return settings.app === undefined ? {} : { app: settings.app };
}

type Hook = "init" | "start" | "ready" | "execute" | "stop" | "drain";

/**
 * The one deadline that bounds the stop and drain hooks of a shutdown. The clock starts before
 * the first hook runs; a hook that overruns is cut and every later hook is skipped.
 */
class ShutdownDeadline {
  #at: number | undefined;
  #reported = false;
  constructor(readonly budget: number) {}
  /** The milliseconds left for one more hook; not positive once the deadline passed. */
  left(): number {
    this.#at ??= performance.now() + this.budget;
    return this.#at - performance.now();
  }
  /** Whether this call is the first to find the budget exhausted, which is reported once. */
  report(): boolean {
    const first = !this.#reported;
    this.#reported = true;
    return first;
  }
}

const lifecycleHooks: Readonly<Record<Hook, string>> = {
  init: "onStartupInit",
  start: "onStartupStart",
  ready: "onStartupReady",
  execute: "onApplicationExecute",
  stop: "onShutdownStop",
  drain: "onShutdownDrain",
};

export class ApplicationRuntime implements Application {
  #state: ApplicationState = "created";
  #services: RuntimeServices | undefined;
  #definition: ModuleDefinition | undefined;
  #prepared: PreparedRuntime | undefined;
  #startupFailureModule: { readonly module: string; readonly hook: string } | undefined;
  readonly #initialized = new Set<ModuleClass>();
  /** The complete settings; `#host` is what module-facing contexts expose. */
  #config: ApplicationSettings | undefined;
  #host: ApplicationHostConfig = {};
  /** From the effective settings; absent when nothing bounds shutdown. */
  #shutdownBudget: number | undefined;
  readonly #scope = Scope.makeUnsafe("sequential");
  readonly #background = new ApplicationBackgroundWork(
    () => this.#config?.app?.cli?.enable === true,
  );
  readonly #ready = Deferred.makeUnsafe<void, unknown>();

  constructor(
    private readonly root: ModuleClass,
    /** Supplied settings, snapshotted; omitted settings inherit the ambient `ApplicationConfig`. */
    private readonly settings: ApplicationSettings | undefined,
    private readonly declarations: MetadataReader,
    private readonly runtime: StagedModuleRuntime,
  ) {}

  get state(): ApplicationState {
    return this.#state;
  }

  get<T>(token: Token<T>): T {
    if (this.#state !== "running" || !this.#services) {
      throw new Error(
        this.#state === "stopping" || this.#state === "stopped"
          ? "Application is shut down"
          : "Application is not running",
      );
    }

    return this.#services.get(token);
  }

  provide<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
    return Effect.suspend(() => {
      if (this.#state !== "running" || !this.#services || !this.#config) {
        return Effect.die(new Error("Application is not running"));
      }
      const context = this.#services.contextFor?.(this.root);
      // The host boundary keeps the complete settings, which a module's context projects.
      return context
        ? effect.pipe(
            Effect.provideService(ApplicationConfig, this.#config),
            Effect.provideContext(context),
          )
        : effect;
    });
  }

  executeEffect(): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      if (this.#state !== "running" || !this.#services) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error("Application is not running"));
      }
      const run = Effect.gen({ self: this }, function* () {
        for (const module of this.#definition?.graph.modules ?? []) {
          if (!this.#hasHook(module, "execute")) {
            continue;
          }
          yield* this.runtime.lifecycle.runEffect({
            name: "application",
            context: (store) => this.#context(store),
            stages: [
              {
                name: "execute",
                hooks: [(context) => this.#runModuleHook(module, "execute", context)],
              },
            ],
          });
        }
      });
      yield* this.#background.supervise(run);
    });
  }

  startEffect(): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      if (this.#state !== "created") {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return Effect.fail(new Error("Application cannot be restarted"));
      }
      this.#state = "starting";
      return Effect.uninterruptibleMask((restore) =>
        Effect.gen({ self: this }, function* () {
          const exit = yield* Effect.exit(restore(this.#background.watch(this.#startup())));
          if (Exit.isSuccess(exit)) {
            this.#state = "running";
            yield* Deferred.succeed(this.#ready, undefined);
            return;
          }
          this.#state = "failed";
          yield* Deferred.failCause(this.#ready, exit.cause);
          let report = Exit.void;
          if (!Cause.hasInterruptsOnly(exit.cause)) {
            const annotations = Cause.annotations(exit.cause);
            const stage = Context.getOrUndefined(annotations, CurrentLifecycle);
            const environment =
              this.#services?.contextFor?.(this.root) ?? this.#prepared?.contextFor(this.root);
            const log = Effect.logError("Application startup failed").pipe(
              Effect.annotateLogs({
                application: this.root.name,
                stage: stage?.stage ?? "startup",
                ...this.#startupFailureModule,
              }),
            );
            report = yield* Effect.exit(
              environment ? log.pipe(Effect.provideContext(environment)) : log,
            );
          }
          const cleanup = yield* Effect.exit(this.#cleanup("failed", exit.cause));
          if (Exit.isFailure(report) || Exit.isFailure(cleanup)) {
            return yield* Effect.fail(
              new AggregateError(
                [
                  Cause.squash(exit.cause),
                  ...(Exit.isFailure(report) ? [Cause.squash(report.cause)] : []),
                  ...(Exit.isFailure(cleanup) ? [Cause.squash(cleanup.cause)] : []),
                ],
                Exit.isFailure(report)
                  ? "Application startup and reporting or cleanup failed"
                  : "Application startup and cleanup failed",
              ),
            );
          }
          return yield* Effect.failCause(exit.cause);
        }),
      );
    });
  }

  #hooks(
    hook: Hook,
    context: ApplicationContext,
    failures?: unknown[],
    deadline?: ShutdownDeadline,
  ): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const modules = (hook === "init" ? this.#prepared : this.#definition)?.graph.modules ?? [];
      const shuttingDown = hook === "stop" || hook === "drain";
      const ordered = shuttingDown ? [...modules].reverse() : modules;
      for (const module of ordered) {
        if (shuttingDown && !this.#initialized.has(module)) {
          continue;
        }
        yield* this.#runModuleHook(module, hook, context, failures, deadline);
      }
    });
  }

  /** Gives one stop or drain hook the remaining budget: a spent budget skips it, an overrun cuts it. */
  #bounded(
    invoke: Effect.Effect<void, unknown>,
    module: ModuleClass,
    hook: string,
    deadline: ShutdownDeadline,
  ): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      const left = deadline.left();
      const exhausted = (): Effect.Effect<void> => {
        if (!deadline.report()) {
          return Effect.void;
        }
        const warning = Effect.logWarning(
          "Shutdown timeout reached; skipping the remaining stop and drain hooks",
        ).pipe(Effect.annotateLogs({ application: this.root.name, module: module.name, hook }));
        const environment = this.#services?.contextFor?.(this.root);
        return environment ? warning.pipe(Effect.provideContext(environment)) : warning;
      };
      // A synchronous hook cannot be cut; the check before the next hook is what stops it.
      return left <= 0
        ? exhausted()
        : Effect.interruptible(
            invoke.pipe(
              Effect.timeoutOrElse({
                duration: Duration.millis(left),
                orElse: exhausted,
              }),
            ),
          );
    });
  }

  #hasHook(module: ModuleClass, hook: Hook): boolean {
    const instance = this.#services?.getFor(module, module);
    return Boolean(instance) && typeof instance === "object" && lifecycleHooks[hook] in instance!;
  }

  #runModuleHook(
    module: ModuleClass,
    hook: Hook,
    context: ApplicationContext,
    failures?: unknown[],
    deadline?: ShutdownDeadline,
  ): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const initializing = hook === "init";
      const prepared = this.#prepared;
      const services = this.#services;
      if (initializing && prepared?.initHooks.has(module) !== true) {
        return;
      }
      const instance = (initializing ? prepared : services)?.getFor(module, module);
      const namedHook = lifecycleHooks[hook];
      if (
        !initializing &&
        !(typeof instance === "object" && instance !== null && namedHook in instance)
      ) {
        return;
      }
      if (!prepared) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error("Application is not prepared"));
      }
      if (!instance || typeof instance !== "object") {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new TypeError(`${module.name} must construct a module instance`));
      }
      if (!prepared.configs.has(module)) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error(`Missing module configuration: ${module.name}`));
      }
      const method: unknown = initializing
        ? prepared.initHooks.get(module)
        : Reflect.get(instance, namedHook);
      const lease = prepared.hookContext(module, context, initializing);
      const invoke = this.#invokeHook(namedHook, module, method, instance, [
        lease.module,
        lease.context,
      ]);
      const environment = services?.contextFor?.(module);
      const projectContext = initializing
        ? (context: Context.Context<never>) => prepared.projectContext(module, context)
        : services?.projectContext?.bind(services, module);
      const bounded = deadline ? this.#bounded(invoke, module, namedHook, deadline) : invoke;
      const exit = yield* Effect.exit(
        (projectContext
          ? bounded.pipe(Effect.updateContext(projectContext))
          : environment
            ? bounded.pipe(Effect.provideContext(environment))
            : bounded
        ).pipe(
          Effect.ensuring(Effect.sync(() => lease.release())),
          Effect.provideService(BackgroundWork, this.#background),
          Effect.provideService(ApplicationReadiness, { ready: Deferred.await(this.#ready) }),
        ),
      );
      if (Exit.isSuccess(exit)) {
        return;
      }
      if (failures) {
        failures.push(Cause.squash(exit.cause));
        return;
      }
      if (hook !== "execute" && !Cause.hasInterruptsOnly(exit.cause)) {
        this.#startupFailureModule = { module: module.name, hook: namedHook };
      }
      return yield* Effect.failCause(exit.cause);
    });
  }

  #invokeHook(
    hook: string,
    module: ModuleClass,
    method: unknown,
    instance: object,
    args: readonly unknown[],
  ): Effect.Effect<void, unknown> {
    return Effect.asVoid(
      invoke((): unknown => {
        if (typeof method !== "function") {
          throw new TypeError(`${module.name}.${hook} must be a method`);
        }
        return Reflect.apply(method, instance, args);
      }),
    );
  }

  #context(store: ApplicationContext["store"]): ApplicationContext {
    const config = () => this.#host;
    return {
      store,
      result: undefined,
      get config() {
        return config();
      },
      get: <T>(token: Token<T>): T => {
        if (!this.#services) {
          throw new Error("Application services are not initialized");
        }
        return this.#services.get(token);
      },
    };
  }

  #startup(): Effect.Effect<void, unknown> {
    return this.runtime.lifecycle
      .runEffect({
        name: "startup",
        context: (store) => this.#context(store),
        stages: [
          {
            name: "configure",
            hooks: [
              () =>
                Effect.gen({ self: this }, function* () {
                  const startup = this.runtime.composer.prepare(this.root, this.declarations);
                  this.#prepared = yield* this.runtime.resources.prepareEffect(
                    {
                      ...startup,
                      ...(this.settings ? { applicationConfig: this.settings } : {}),
                    },
                    this.#scope,
                  );
                  this.#config = this.#prepared.applicationConfig;
                  this.#host = hostConfig(this.#config);
                  this.#shutdownBudget = shutdownBudget(this.#config);
                }),
            ],
          },
          {
            name: "moduleInit",
            hooks: [
              (context) =>
                Effect.gen({ self: this }, function* () {
                  const prepared = this.#prepared;
                  if (!prepared) {
                    // @effect-diagnostics-next-line globalErrorInEffectFailure:off
                    return yield* Effect.fail(new Error("Application is not prepared"));
                  }
                  yield* this.#hooks("init", context);
                  const committed = yield* prepared.commitEffect();
                  this.#definition = committed.definition;
                  this.#services = committed.services;
                  for (const module of committed.definition.graph.modules) {
                    this.#initialized.add(module);
                  }
                  if (
                    prepared.hasProviderDeclarations ||
                    prepared.graph.modules.includes(ProviderModule)
                  ) {
                    yield* Effect.logDebug("Provider bindings initialized").pipe(
                      Effect.provideContext(prepared.contextFor(this.root)),
                    );
                  }
                }),
            ],
          },
          { name: "moduleStart", hooks: [(context) => this.#hooks("start", context)] },
          {
            name: "moduleReady",
            hooks: [
              (context) => this.#hooks("ready", context),
              () => {
                const environment = this.#services?.contextFor?.(this.root);
                const log = Effect.logInfo("Application initialized").pipe(
                  Effect.annotateLogs({ application: this.root.name }),
                );
                return environment ? log.pipe(Effect.provideContext(environment)) : log;
              },
            ],
          },
        ],
      })
      .pipe(Effect.asVoid);
  }

  shutdownEffect(): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      if (this.#state === "stopped") {
        return Effect.void;
      }
      if (this.#state === "created" || this.#state === "failed") {
        this.#state = "stopped";
        return Scope.close(this.#scope, Exit.void);
      }
      this.#state = "stopping";
      return Effect.uninterruptible(this.#cleanup("stopped"));
    });
  }

  #cleanup(
    state: "stopped" | "failed",
    reported?: Cause.Cause<unknown>,
  ): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      const failures: unknown[] = [];
      // One window for stop and drain; background close and dispose stay outside it.
      const budget = this.#shutdownBudget;
      const deadline = budget === undefined ? undefined : new ShutdownDeadline(budget);
      return this.runtime.lifecycle
        .runEffect({
          name: "shutdown",
          context: (store) => this.#context(store),
          stages: [
            {
              name: "moduleStop",
              hooks: [
                () =>
                  Effect.flatMap(Effect.exit(this.#background.close(reported)), (exit) =>
                    Effect.sync(() => {
                      if (Exit.isFailure(exit)) {
                        failures.push(Cause.squash(exit.cause));
                      }
                    }),
                  ),
                (context) => this.#hooks("stop", context, failures, deadline),
              ],
            },
            {
              name: "moduleDrain",
              hooks: [(context) => this.#hooks("drain", context, failures, deadline)],
            },
            {
              name: "moduleDispose",
              hooks: [
                () =>
                  Effect.gen({ self: this }, function* () {
                    const services = this.#services;
                    let close: Effect.Effect<void, unknown>;
                    if (!services) {
                      close = this.#prepared
                        ? this.#prepared.closeEffect()
                        : Scope.close(this.#scope, Exit.void);
                    } else if (services.closeEffect) {
                      close = services.closeEffect();
                    } else {
                      // @effect-diagnostics-next-line unknownInEffectCatch:off
                      close = Effect.tryPromise({
                        try: () => services.close(),
                        catch: (error) => error,
                      });
                    }
                    const exit = yield* Effect.exit(close);
                    if (Exit.isFailure(exit)) {
                      failures.push(Cause.squash(exit.cause));
                    }
                  }),
              ],
            },
            {
              name: "closed",
              hooks: [
                () => {
                  this.#state = state;
                  if (failures.length === 1) {
                    throw failures[0];
                  }
                  if (failures.length) {
                    throw new AggregateError(failures, "Application shutdown failed");
                  }
                },
              ],
            },
          ],
        })
        .pipe(Effect.asVoid);
    });
  }
}
