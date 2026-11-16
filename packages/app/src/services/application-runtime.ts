import { Cause, Effect, Exit, Scope } from "effect";
import { ApplicationConfig, MetadataRegistry } from "@effex/core";
import type {
  ApplicationContext,
  ModuleDefinition,
  ModuleRuntime,
  RuntimeServices,
  ModuleClass,
  Token,
} from "@effex/core/contracts";
import type { Application, ApplicationOptions, ApplicationState } from "../types/application.js";

type Hook = "init" | "start" | "ready" | "stop" | "drain";

export class ApplicationRuntime implements Application {
  #state: ApplicationState = "created";
  #services: RuntimeServices | undefined;
  #definition: ModuleDefinition | undefined;
  readonly #initialized = new Set<ModuleClass>();
  #config: Readonly<Record<string, unknown>>;
  readonly #metadata: ReturnType<MetadataRegistry["snapshot"]>;
  readonly #scope = Scope.makeUnsafe("sequential");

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
      if (this.#state !== "running" || !this.#services)
        return Effect.die(new Error("Application is not running"));
      const context = this.#services.contextFor?.(this.root);
      return context ? effect.pipe(Effect.provideContext(context)) : effect;
    });
  }

  executeEffect(): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      if (this.#state !== "running" || !this.#services)
        return yield* Effect.fail(new Error("Application is not running"));
      for (const execution of this.#definition?.executions ?? []) {
        const services = this.#services;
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
        yield* context ? effect.pipe(Effect.provideContext(context)) : effect;
      }
    });
  }

  startEffect(): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      if (this.#state !== "created")
        return Effect.fail(new Error("Application cannot be restarted"));
      this.#state = "starting";
      return Effect.uninterruptibleMask((restore) =>
        Effect.gen({ self: this }, function* () {
          const exit = yield* Effect.exit(restore(this.#startup()));
          if (Exit.isSuccess(exit)) {
            this.#state = "running";
            return;
          }
          this.#state = "failed";
          const cleanup = yield* Effect.exit(this.#cleanup("failed"));
          if (Exit.isFailure(cleanup))
            return yield* Effect.fail(
              new AggregateError(
                [Cause.squash(exit.cause), Cause.squash(cleanup.cause)],
                "Application startup and cleanup failed",
              ),
            );
          return yield* Effect.failCause(exit.cause);
        }),
      );
    });
  }

  #hooks(
    hook: Hook,
    context: ApplicationContext,
    failures?: unknown[],
  ): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const modules = this.#definition?.graph.modules ?? [];
      const shuttingDown = hook === "stop" || hook === "drain";
      const ordered = shuttingDown ? [...modules].reverse() : modules;
      for (const module of ordered) {
        if (shuttingDown && !this.#initialized.has(module)) continue;
        const instance = this.#services?.get(module);
        if (!instance || typeof instance !== "object" || !(hook in instance)) {
          this.#markInitialized(hook, module);
          continue;
        }
        const method: unknown = Reflect.get(instance, hook);
        const scopedContext = this.#scopedContext(context, module);
        const invoke = this.#invokeHook(hook, module, method, instance, scopedContext);
        const environment = this.#services?.contextFor?.(module);
        const exit = yield* Effect.exit(
          environment ? invoke.pipe(Effect.provideContext(environment)) : invoke,
        );
        if (Exit.isFailure(exit)) {
          if (!failures) return yield* Effect.failCause(exit.cause);
          failures.push(Cause.squash(exit.cause));
        } else {
          this.#markInitialized(hook, module);
        }
      }
    });
  }

  #markInitialized(hook: Hook, module: ModuleClass): void {
    if (hook === "init") this.#initialized.add(module);
  }

  #scopedContext(context: ApplicationContext, module: ModuleClass): ApplicationContext {
    return {
      ...context,
      get result() {
        return context.result;
      },
      set result(value) {
        context.result = value;
      },
      get: <T>(token: Token<T>): T => {
        if (!this.#services) throw new Error("Application services are not initialized");
        return this.#services.getFor(module, token);
      },
    };
  }

  #invokeHook(
    hook: Hook,
    module: ModuleClass,
    method: unknown,
    instance: object,
    context: ApplicationContext,
  ): Effect.Effect<void, unknown> {
    return Effect.gen(function* () {
      let output: unknown = yield* Effect.try({
        try: () => {
          if (typeof method !== "function")
            throw new Error(`${module.name}.${hook} must be a method`);
          return Reflect.apply(method, instance, [context]);
        },
        catch: (error) => error,
      });
      if (Effect.isEffect(output)) {
        yield* output as Effect.Effect<unknown, unknown>;
      } else if (
        output !== null &&
        (typeof output === "object" || typeof output === "function") &&
        "then" in output
      ) {
        output = yield* Effect.tryPromise({
          try: () => Promise.resolve(output),
          catch: (error) => error,
        });
        if (Effect.isEffect(output)) yield* output as Effect.Effect<unknown, unknown>;
      }
    });
  }

  #context(store: ApplicationContext["store"]): ApplicationContext {
    const config = () => this.#config;
    return {
      store,
      result: undefined,
      get config() {
        return config();
      },
      get: <T>(token: Token<T>): T => {
        if (!this.#services) throw new Error("Application services are not initialized");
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
            name: "init",
            hooks: [
              (context) =>
                Effect.gen({ self: this }, function* () {
                  const definition = this.#definition;
                  if (!definition)
                    return yield* Effect.fail(new Error("Application is not configured"));
                  this.#services = yield* this.runtime.resources.openEffect
                    ? this.runtime.resources.openEffect(definition, this.#scope)
                    : Effect.tryPromise({
                        try: () => this.runtime.resources.open(definition),
                        catch: (error) => error,
                      });
                  this.#config = this.#services.get(ApplicationConfig);
                  yield* this.#hooks("init", context);
                }),
            ],
          },
          { name: "start", hooks: [(context) => this.#hooks("start", context)] },
          { name: "ready", hooks: [(context) => this.#hooks("ready", context)] },
        ],
      })
      .pipe(Effect.asVoid);
  }

  shutdownEffect(): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      if (this.#state === "stopped") return Effect.void;
      if (this.#state === "created" || this.#state === "failed") {
        this.#state = "stopped";
        return Scope.close(this.#scope, Exit.void);
      }
      this.#state = "stopping";
      return Effect.uninterruptible(this.#cleanup("stopped"));
    });
  }

  #cleanup(state: "stopped" | "failed"): Effect.Effect<void, unknown> {
    return Effect.suspend(() => {
      const failures: unknown[] = [];
      return this.runtime.lifecycle
        .runEffect({
          name: "shutdown",
          context: (store) => this.#context(store),
          stages: [
            { name: "stop", hooks: [(context) => this.#hooks("stop", context, failures)] },
            { name: "drain", hooks: [(context) => this.#hooks("drain", context, failures)] },
            {
              name: "dispose",
              hooks: [
                () =>
                  Effect.gen({ self: this }, function* () {
                    const services = this.#services;
                    const close = services
                      ? services.closeEffect
                        ? services.closeEffect()
                        : Effect.tryPromise({
                            try: () => services.close(),
                            catch: (error) => error,
                          })
                      : Scope.close(this.#scope, Exit.void);
                    const exit = yield* Effect.exit(close);
                    if (Exit.isFailure(exit)) failures.push(Cause.squash(exit.cause));
                  }),
              ],
            },
            {
              name: "closed",
              hooks: [
                () => {
                  this.#state = state;
                  if (failures.length === 1) throw failures[0];
                  if (failures.length)
                    throw new AggregateError(failures, "Application shutdown failed");
                },
              ],
            },
          ],
        })
        .pipe(Effect.asVoid);
    });
  }
}
