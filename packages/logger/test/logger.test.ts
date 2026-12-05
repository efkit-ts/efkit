import type { ApplicationContext } from "@efkit/core";
import { createProgram as createApplication, createModuleApplication } from "@efkit/app";
import {
  ApplicationConfig,
  Module,
  ConfigService,
  LoggingService,
  serviceKey,
  UseLayer,
  UseModule,
  createToken,
  moduleLayer,
} from "@efkit/core";
import { Effect, Layer, Logger } from "effect";
import { describe, expect, it } from "vitest";
import type { LoggerAdapter } from "../src/index.js";
import { LoggerModule, UseLogger } from "../src/index.js";

describe("generic Effect logger modules", () => {
  it("replaces the caller's console sink and keeps an owned logger alive through cleanup", async () => {
    const messages: unknown[] = [];
    const prior: unknown[] = [];
    const calls: string[] = [];
    const logger = Effect.acquireRelease(
      Effect.sync(() => {
        calls.push("open");
        return Logger.make(({ message }) => messages.push(message));
      }),
      () => Effect.sync(() => calls.push("flush")),
    );
    const resources = moduleLayer(
      Layer.effectDiscard(Effect.acquireRelease(Effect.void, () => Effect.logInfo("release"))),
      { name: "resource" },
    );
    await Effect.runPromise(
      createApplication(Effect.logInfo("work"), resources).pipe(
        Effect.provide(
          LoggerModule.layer({ logger }).pipe(
            Layer.provide(Logger.layer([Logger.make(({ message }) => prior.push(message))])),
          ),
        ),
      ),
    );
    expect(messages).toEqual([["work"], ["release"]]);
    expect(prior).toEqual([]);
    expect(calls).toEqual(["open", "flush"]);
  });

  it("installs a decorator module before unrelated acquisitions, hooks and finalizers", async () => {
    const messages: unknown[] = [];
    const logger = Logger.make(({ message }) => messages.push(message));
    const Resource = createToken<string>("resource");
    @Module()
    @UseLogger(logger)
    @UseLayer({
      token: Resource,
      *use() {
        return yield* Effect.acquireRelease(Effect.as(Effect.logInfo("acquire"), "resource"), () =>
          Effect.logInfo("release"),
        );
      },
    })
    class Root {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        expect(context.get(Resource)).toBe("resource");
        return Effect.logInfo("init");
      }
      onShutdownStop() {
        return Effect.logInfo("stop");
      }
      onShutdownDrain() {
        return Effect.logInfo("drain");
      }
      onShutdownDispose() {
        return Effect.logInfo("dispose");
      }
    }
    await Effect.runPromise(Effect.scoped(createModuleApplication(Root)));
    expect(messages).toEqual([
      ["acquire"],
      ["init"],
      ["Application initialized"],
      ["stop"],
      ["drain"],
      ["dispose"],
      ["release"],
    ]);
  });

  it("applies the app's logger level to the installed sink", async () => {
    const messages: unknown[] = [];
    @Module()
    @UseLogger({ logger: Logger.make(({ message }) => messages.push(message)) })
    class Root {
      onStartupStart() {
        return Effect.gen(function* () {
          yield* Effect.logDebug("debug");
          yield* Effect.logInfo("info");
          yield* Effect.logError("error");
        });
      }
    }
    await Effect.runPromise(
      Effect.scoped(createModuleApplication(Root, { app: { logger: { level: "Error" } } })),
    );
    expect(messages).toEqual([["error"]]);
  });

  it("reports installed logging and provider bindings at debug level", async () => {
    const messages: unknown[] = [];
    const Resource = createToken<string>("resource");
    @Module()
    @UseLogger(Logger.make(({ message }) => messages.push(message)))
    @UseLayer(Resource, "ready")
    class Root {}
    await Effect.runPromise(
      Effect.scoped(createModuleApplication(Root, { app: { logger: { level: "Debug" } } })),
    );
    expect(messages).toContainEqual(["Logger provider installed"]);
    expect(messages).toContainEqual(["Provider bindings initialized"]);
  });

  it("resolves an injected logger factory in the root's scope and keeps the logger root-only", async () => {
    const messages: string[] = [];
    const Sink = createToken<{ write(message: string): void }>("sink");
    const factory = function* () {
      const sink = yield* serviceKey(Sink);
      const config = yield* serviceKey(ConfigService);
      return {
        logger: Effect.sync(() => {
          // The root registers the logger and has no registration options of its own.
          expect(config.getModuleConfig()).toEqual([]);
          const app = config.getAppConfig();
          return Logger.make(({ message }) => sink.write(`${app.app?.name}:${String(message)}`));
        }),
      };
    };
    @Module()
    @UseLayer(Sink, { write: (message: string) => messages.push(message) })
    @UseLogger(factory)
    class Root {
      onStartupStart() {
        return Effect.logInfo("ready");
      }
    }
    await Effect.runPromise(
      Effect.scoped(createModuleApplication(Root, { app: { name: "host" } })),
    );
    expect(messages).toEqual(["host:ready", "host:Application initialized"]);

    // A module below the root cannot install a logger, in either form.
    @Module()
    @UseLayer(Sink, { write: (message: string) => messages.push(message) })
    @UseLogger(factory)
    class Feature {}
    @Module()
    @UseModule(Feature)
    class AppModule {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(AppModule))),
    ).rejects.toThrow(
      "LoggerModule is root-only: import it from the application root, not from Feature",
    );
    @Module()
    @UseModule(LoggerModule.configure({ logger: Logger.make(() => {}) }))
    class Explicit {}
    @Module()
    @UseModule(Explicit)
    class ExplicitRoot {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(ExplicitRoot))),
    ).rejects.toThrow(
      "LoggerModule is root-only: import it from the application root, not from Explicit",
    );
  });

  it("accepts native logger Layers and explicitly merges only when requested", async () => {
    const messages: unknown[] = [];
    const prior: unknown[] = [];
    const logger = Logger.make(({ message }) => messages.push(message));
    await Effect.runPromise(
      createApplication(Effect.logInfo("layer")).pipe(
        Effect.provide(LoggerModule.layer({ layer: Logger.layer([logger]) })),
      ),
    );
    await Effect.runPromise(
      createApplication(Effect.logInfo("merged")).pipe(
        Effect.provide(
          LoggerModule.layer({ logger, mergeWithExisting: true }).pipe(
            Layer.provide(Logger.layer([Logger.make(({ message }) => prior.push(message))])),
          ),
        ),
      ),
    );
    expect(messages).toEqual([["layer"], ["merged"]]);
    expect(prior).toEqual([["merged"]]);
  });

  it("keeps caller settings isolated through a shared outer logger Layer", async () => {
    const logger = LoggerModule.layer({ logger: Logger.make(() => {}) });
    @Module()
    class Root {}
    const run = (name: string) =>
      Effect.scoped(
        Effect.map(
          createModuleApplication(Root, { app: { name } }),
          (app) => app.get(ApplicationConfig).app?.name,
        ),
      );
    const results = await Effect.runPromise(
      Effect.all([run("first"), run("second")], {
        concurrency: "unbounded",
      }).pipe(Effect.provide(logger)),
    );
    expect(results).toEqual(["first", "second"]);
  });

  it("checks configuration generator dependencies before acquiring unrelated resources", async () => {
    let acquired = false;
    const Resource = createToken<string>("unrelated");
    const Missing = createToken<string>("missing");
    @Module()
    @UseLayer({
      token: Resource,
      *use() {
        acquired = true;
        return "resource";
      },
    })
    @UseLogger(function* () {
      yield* serviceKey(Missing);
      return { logger: Logger.make(() => {}) };
    })
    class MissingRoot {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(MissingRoot))),
    ).rejects.toThrow("requires pre-init provider");
    expect(acquired).toBe(false);
  });

  it("installs an owner-provided adapter before other resources and releases it last", async () => {
    const calls: string[] = [];
    const prior: unknown[] = [];
    const Adapter = createToken<LoggerAdapter>("logger-adapter");
    const Resource = createToken<string>("resource");
    @Module()
    @UseLayer({
      token: Adapter,
      *use() {
        return yield* Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("open");
            return Logger.make(({ message }) => calls.push(String(message)));
          }),
          () =>
            Effect.gen(function* () {
              yield* Effect.logInfo("adapter release");
              calls.push("close");
            }),
        );
      },
    })
    @UseLogger({ adapter: Adapter })
    @UseLayer({
      token: Resource,
      *use() {
        return yield* Effect.acquireRelease(Effect.as(Effect.logInfo("acquire"), "resource"), () =>
          Effect.logInfo("release"),
        );
      },
    })
    class Root {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        expect(Logger.isLogger(context.get(Adapter))).toBe(true);
        return Effect.logInfo("start");
      }
    }
    await Effect.runPromise(
      Effect.scoped(createModuleApplication(Root)).pipe(
        Effect.provide(Logger.layer([Logger.make(({ message }) => prior.push(message))])),
      ),
    );
    expect(calls).toEqual([
      "open",
      "acquire",
      "start",
      "Application initialized",
      "release",
      "close",
    ]);
    expect(prior).toEqual([["adapter release"]]);
  });

  it("registers adapter definitions with injected dependencies and supports merging", async () => {
    const messages: unknown[] = [];
    const prior: unknown[] = [];
    const Sink = createToken<unknown[]>("sink");
    const Adapter = createToken<LoggerAdapter>("logger-adapter");
    @Module()
    @UseLayer(Sink, messages)
    @UseLogger({
      adapter: {
        token: Adapter,
        provider: {
          token: Adapter,
          *use() {
            const sink = yield* serviceKey(Sink);
            return Logger.make(({ message }) => sink.push(message));
          },
        },
      },
      mergeWithExisting: true,
    })
    class Root {
      onStartupStart() {
        return Effect.logInfo("start");
      }
    }
    await Effect.runPromise(
      Effect.scoped(createModuleApplication(Root)).pipe(
        Effect.provide(Logger.layer([Logger.make(({ message }) => prior.push(message))])),
      ),
    );
    expect(messages).toEqual([["start"], ["Application initialized"]]);
    expect(prior).toEqual(messages);
  });

  it("rejects a missing adapter before acquiring unrelated resources", async () => {
    let acquired = false;
    const Adapter = createToken<LoggerAdapter>("missing-adapter");
    const Resource = createToken<string>("resource");
    @Module()
    @UseLogger({ adapter: Adapter })
    @UseLayer({
      token: Resource,
      *use() {
        acquired = true;
        return "resource";
      },
    })
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "Missing provider",
    );
    expect(acquired).toBe(false);
  });

  it("rejects an adapter provider that does not supply a logger", async () => {
    const Bad = createToken<string>("bad-adapter");
    @Module()
    @UseLayer(Bad, "not a logger")
    @Reflect.apply(UseLogger, undefined, [{ adapter: Bad }])
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "LoggerModule requires an Effect Logger adapter",
    );
  });

  it("rejects configurations that select both an adapter and a logger", async () => {
    const Adapter = createToken<LoggerAdapter>("logger-adapter");
    const options = { adapter: Adapter, logger: Logger.make(() => {}) };
    @Module()
    @UseLogger(options)
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "requires exactly one logger, layer or adapter",
    );
  });

  it("rejects multiple logger registrations on the root", async () => {
    let acquired = 0;
    const options = function* () {
      acquired++;
      return { logger: Logger.make(() => {}) };
    };
    @Module()
    @UseLogger(options)
    @UseModule(LoggerModule.configure(options))
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "LoggerModule requires exactly one registration per application",
    );
    expect(acquired).toBe(2);
  });

  it("rejects repeated logger registrations in the same module", async () => {
    const logger = Logger.make(() => {});
    @Module()
    @UseLogger(logger)
    @UseLogger(logger)
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow(
      "LoggerModule requires exactly one registration per application",
    );
  });

  it("routes logs from all modules to the one configured logger", async () => {
    const messages: unknown[] = [];
    const instances: LoggingService[] = [];
    @Module()
    class Feature {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        const logger = context.get(LoggingService);
        instances.push(logger);
        logger.info("feature");
      }
    }
    @Module()
    @UseModule(Feature)
    @UseLogger(Logger.make(({ message }) => messages.push(message)))
    class Root {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        const logger = context.get(LoggingService);
        instances.push(logger);
        logger.info("root");
      }
    }
    await Effect.runPromise(Effect.scoped(createModuleApplication(Root)));
    expect(instances).toHaveLength(2);
    expect(instances[0]).toBe(instances[1]);
    expect(messages).toEqual([["feature"], ["root"], ["Application initialized"]]);
  });

  it("keeps each application's single logger independent", async () => {
    const messages: string[] = [];
    let created = 0;
    @Module()
    @UseLogger(function* () {
      const config = yield* serviceKey(ConfigService);
      created++;
      const name = config.getAppConfig().app?.name;
      return { logger: Logger.make(({ message }) => messages.push(`${name}:${String(message)}`)) };
    })
    class Root {
      onStartupStart() {
        return Effect.logInfo("ready");
      }
    }
    await Effect.runPromise(
      Effect.all(
        ["first", "second"].map((name) =>
          Effect.scoped(createModuleApplication(Root, { app: { name } })),
        ),
        { concurrency: "unbounded" },
      ),
    );
    expect(created).toBe(2);
    expect(messages.sort()).toEqual([
      "first:Application initialized",
      "first:ready",
      "second:Application initialized",
      "second:ready",
    ]);
  });
});
