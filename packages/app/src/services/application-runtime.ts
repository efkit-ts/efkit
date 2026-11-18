import { Cause, Context, Deferred, Effect, Exit, Scope } from "effect";
import { ApplicationConfig, CurrentLifecycle, MetadataRegistry } from "@effex/core";
import { ApplicationReadiness, BackgroundWork } from "@effex/core/extension";
import { invoke } from "@effex/core/runtime";
import { ApplicationBackgroundWork } from "./background-work.js";
import type {
  ApplicationHookContext,
  ModuleDefinition,
  ModuleRuntime,
  RuntimeServices,
  ModuleClass,
  Token,
} from "@effex/core/contracts";
import type { Application, ApplicationOptions, ApplicationState } from "../types/application.js";

type Hook = "init" | "start" | "ready" | "stop" | "drain";

const lifecycleHooks: Readonly<Record<Hook, string>> = {
  init: "onStartupInit",
  start: "onStartupStart",
  ready: "onStartupReady",
  stop: "onShutdownStop",
  drain: "onShutdownDrain",
};

export class ApplicationRuntime implements Application {
  #state: ApplicationState = "created";
  #services: RuntimeServices | undefined;
  #definition: ModuleDefinition | undefined;
  #startupFailureModule: { readonly module: string; readonly hook: string } | undefined;
  readonly #initialized = new Set<ModuleClass>();
  #config: Readonly<Record<string, unknown>>;
  readonly #metadata: ReturnType<MetadataRegistry["snapshot"]>;
  readonly #scope = Scope.makeUnsafe("sequential");
  readonly #background = new ApplicationBackgroundWork();
  readonly #ready = Deferred.makeUnsafe<void, unknown>();

  constructor(
    private readonly root: ModuleClass,
    private readonly options: ApplicationOptions<unknown>,
    private readonly registry: MetadataRegistry,
    private readonly runtime: ModuleRuntime,
  ) {
    this.#config = options.config ?? {};
    this.#metadata = registry.snapshot();
  }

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
      if (this.#state !== "running" || !this.#services) {
        return Effect.die(new Error("Application is not running"));
      }
      const context = this.#services.contextFor?.(this.root);
      return context ? effect.pipe(Effect.provideContext(context)) : effect;
    });
  }

  executeEffect(): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      if (this.#state !== "running" || !this.#services) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error("Application is not running"));
      }
      const run = Effect.gen({ self: this }, function* () {
        for (const execution of this.#definition?.executions ?? []) {
          const services = this.#services;
          if (!services) {
            // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            return yield* Effect.fail(new Error("Application is not running"));
          }
          const effect = this.runtime.lifecycle.runEffect({
            name: "application",
            context: (store) => this.#context(store),
            stages: [
              {
                name: "execute",
                hooks: [
                  () =>
                    Reflect.apply(
                      execution.execute,
                      undefined,
                      (execution.inject ?? []).map((token) =>
                        services.getFor(execution.owner, token),
                      ),
                    ),
                ],
              },
            ],
          });
          const context = services.contextFor?.(execution.owner);
          yield* (context ? effect.pipe(Effect.provideContext(context)) : effect).pipe(
            Effect.provideService(BackgroundWork, this.#background),
          );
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
            const environment = this.#services?.contextFor?.(this.root);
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
    context: ApplicationHookContext,
    failures?: unknown[],
  ): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const modules = this.#definition?.graph.modules ?? [];
      const shuttingDown = hook === "stop" || hook === "drain";
      const ordered = shuttingDown ? [...modules].reverse() : modules;
      for (const module of ordered) {
        if (shuttingDown && !this.#initialized.has(module)) {
          continue;
        }
        yield* this.#runModuleHook(module, hook, context, failures);
      }
    });
  }

  #runModuleHook(
    module: ModuleClass,
    hook: Hook,
    context: ApplicationHookContext,
    failures?: unknown[],
  ): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const instance = this.#services?.get(module);
      const namedHook = lifecycleHooks[hook];
      if (
        !instance ||
        typeof instance !== "object" ||
        (!(namedHook in instance) && !(hook in instance))
      ) {
        this.#markInitialized(hook, module);
        return;
      }
      const methodName = namedHook in instance ? namedHook : hook;
      const method: unknown = Reflect.get(instance, methodName);
      const scopedContext = this.#scopedContext(context, module);
      const invoke = this.#invokeHook(methodName, module, method, instance, scopedContext);
      const environment = this.#services?.contextFor?.(module);
      const exit = yield* Effect.exit(
        (environment ? invoke.pipe(Effect.provideContext(environment)) : invoke).pipe(
          Effect.provideService(BackgroundWork, this.#background),
          Effect.provideService(ApplicationReadiness, { ready: Deferred.await(this.#ready) }),
        ),
      );
      if (Exit.isSuccess(exit)) {
        this.#markInitialized(hook, module);
        return;
      }
      if (failures) {
        failures.push(Cause.squash(exit.cause));
        return;
      }
      if (!Cause.hasInterruptsOnly(exit.cause)) {
        this.#startupFailureModule = { module: module.name, hook: methodName };
      }
      return yield* Effect.failCause(exit.cause);
    });
  }

  #markInitialized(hook: Hook, module: ModuleClass): void {
    if (hook === "init") {
      this.#initialized.add(module);
    }
  }

  #scopedContext(context: ApplicationHookContext, module: ModuleClass): ApplicationHookContext {
    return {
      ...context,
      get result() {
        return context.result;
      },
      set result(value) {
        context.result = value;
      },
      get: <T>(token: Token<T>): T => {
        if (!this.#services) {
          throw new Error("Application services are not initialized");
        }
        return this.#services.getFor(module, token);
      },
    };
  }

  #invokeHook(
    hook: string,
    module: ModuleClass,
    method: unknown,
    instance: object,
    context: ApplicationHookContext,
  ): Effect.Effect<void, unknown> {
    return Effect.asVoid(
      invoke((): unknown => {
        if (typeof method !== "function") {
          throw new TypeError(`${module.name}.${hook} must be a method`);
        }
        return Reflect.apply(method, instance, [context]);
      }),
    );
  }

  #context(store: ApplicationHookContext["store"]): ApplicationHookContext {
    const config = () => this.#config;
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
              () => {
                this.#definition = this.runtime.composer.compose(
                  this.root,
                  this.#metadata,
                  Object.hasOwn(this.options, "module") ? [this.options.module] : [],
                  [{ token: MetadataRegistry, useValue: this.registry }],
                );
                this.#definition = {
                  ...this.#definition,
                  ...(this.options.config ? { applicationConfig: this.options.config } : {}),
                };
              },
            ],
          },
          {
            name: "moduleInit",
            hooks: [
              (context) =>
                Effect.gen({ self: this }, function* () {
                  const definition = this.#definition;
                  if (!definition) {
                    // @effect-diagnostics-next-line globalErrorInEffectFailure:off
                    return yield* Effect.fail(new Error("Application is not configured"));
                  }
                  this.#services = yield* this.runtime.resources.openEffect
                    ? this.runtime.resources.openEffect(definition, this.#scope)
                    : // @effect-diagnostics-next-line unknownInEffectCatch:off
                      Effect.tryPromise({
                        try: () => this.runtime.resources.open(definition),
                        catch: (error) => error,
                      });
                  this.#config = this.#services.get(ApplicationConfig);
                  yield* this.#hooks("init", context);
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
                (context) => this.#hooks("stop", context, failures),
              ],
            },
            { name: "moduleDrain", hooks: [(context) => this.#hooks("drain", context, failures)] },
            {
              name: "moduleDispose",
              hooks: [
                () =>
                  Effect.gen({ self: this }, function* () {
                    const services = this.#services;
                    let close: Effect.Effect<void, unknown>;
                    if (!services) {
                      close = Scope.close(this.#scope, Exit.void);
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
