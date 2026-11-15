import { Cause, Effect, Exit } from "effect";
import { MetadataRegistry } from "@effex/core";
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
  #starting: Promise<void> | undefined;
  #stopping: Promise<void> | undefined;
  #services: RuntimeServices | undefined;
  #definition: ModuleDefinition | undefined;
  readonly #initialized = new Set<ModuleClass>();
  readonly #config: Readonly<Record<string, unknown>>;
  readonly #metadata: ReturnType<MetadataRegistry["snapshot"]>;

  constructor(
    private readonly root: ModuleClass,
    private readonly options: ApplicationOptions<unknown>,
    private readonly registry: MetadataRegistry,
    private readonly runtime: ModuleRuntime,
  ) {
    this.#config = Object.freeze({ ...options.config });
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

  start(): Promise<void> {
    if (this.#state === "stopping" || this.#state === "stopped") {
      return Promise.reject(new Error("Application cannot be restarted"));
    }
    if (this.#starting) return this.#starting;
    if (this.#state !== "created")
      return Promise.reject(new Error("Application cannot be restarted"));
    this.#state = "starting";
    this.#starting = this.#start();
    return this.#starting;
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
        const exit = yield* Effect.exit(
          this.#invokeHook(hook, module, method, instance, scopedContext),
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
    return {
      store,
      result: undefined,
      config: this.#config,
      get: <T>(token: Token<T>): T => {
        if (!this.#services) throw new Error("Application services are not initialized");
        return this.#services.get(token);
      },
    };
  }

  async #start(): Promise<void> {
    try {
      await this.runtime.lifecycle.run({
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
                    ? this.runtime.resources.openEffect(definition)
                    : Effect.tryPromise({
                        try: () => this.runtime.resources.open(definition),
                        catch: (error) => error,
                      });
                  yield* this.#hooks("init", context);
                }),
            ],
          },
          { name: "start", hooks: [(context) => this.#hooks("start", context)] },
          { name: "ready", hooks: [(context) => this.#hooks("ready", context)] },
        ],
      });
      this.#state = "running";
    } catch (error) {
      this.#state = "failed";
      if (this.#services) {
        try {
          await this.#cleanup("failed");
        } catch (error_) {
          throw new AggregateError([error, error_], "Application startup and cleanup failed");
        }
      }
      throw error;
    }
  }

  shutdown(): Promise<void> {
    this.#stopping ??= this.#shutdown();
    return this.#stopping;
  }

  async #shutdown(): Promise<void> {
    if (this.#state === "starting") await this.#starting;
    if (this.#state === "created" || this.#state === "failed") {
      this.#state = "stopped";
      return;
    }
    this.#state = "stopping";
    await this.#cleanup("stopped");
  }

  async #cleanup(state: "stopped" | "failed"): Promise<void> {
    const failures: unknown[] = [];
    await this.runtime.lifecycle.run({
      name: "shutdown",
      context: (store) => this.#context(store),
      stages: [
        { name: "stop", hooks: [(context) => this.#hooks("stop", context, failures)] },
        { name: "drain", hooks: [(context) => this.#hooks("drain", context, failures)] },
        {
          name: "dispose",
          hooks: [
            async () => {
              try {
                await this.#services?.close();
              } catch (error) {
                failures.push(error);
              }
            },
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
    });
  }
}
