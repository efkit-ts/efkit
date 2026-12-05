import type { ApplicationHookContext, ModuleConfig, ModuleContext } from "@efkit/core";
import type { LazyOptions } from "@efkit/core/contracts";
import {
  ConfigService,
  DIContainer,
  Module,
  serviceKey,
  SettingsService,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { LifecycleStore } from "@efkit/core/contracts";
import { BackgroundWork } from "@efkit/core/extension";
import { Context, Deferred, Effect, Exit, Fiber, Logger } from "effect";
import { describe, expect, it, vi } from "vitest";
import { CliModule } from "../../../apps/example-cli/src/infrastructure/cli/cli.module.js";
import { Greet } from "../../../apps/example-cli/src/modules/greeting/domain/events/greet.events.js";
import { GreetingMiddleware } from "../../../apps/example-cli/src/modules/greeting/presentation/middleware/greeting.middleware.js";
import { bootstrap } from "../src/host.js";
import { createApplication } from "../src/index.js";

describe("complete decorated application programs", () => {
  it("writes module logs in the configured console format until an adapter replaces it", async () => {
    const lines: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((line: string) => {
      lines.push(String(line));
    });
    try {
      @Module()
      class Root {
        onStartupStart(module: ModuleContext) {
          module.logger.info("hello");
        }
      }
      await Effect.runPromise(createApplication(Root, { app: { logger: { format: "json" } } }));
      const entries = lines.map((line) => JSON.parse(line) as { message: unknown });
      expect(entries.filter((entry) => JSON.stringify(entry).includes("hello"))).toHaveLength(1);
    } finally {
      log.mockRestore();
    }
  });

  it("rejects a non-string greeting result as a type error", () => {
    const context = {
      input: new Greet("Ada"),
      result: 42,
      store: new LifecycleStore(),
      metadata: {
        invocationId: "test",
        timestamp: 0,
        source: undefined,
        eventName: "greet",
        module: undefined,
      },
    };
    expect(() => new GreetingMiddleware().validateResult(context)).toThrow(TypeError);
  });

  it("logs the CLI command count across registrations and executes each command", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    const calls: string[] = [];
    class First {
      execute() {
        calls.push("first");
      }
    }
    class Second {
      execute() {
        calls.push("second");
      }
    }
    @Module({ visibility: "global" })
    @UseLayer(First, new First())
    @UseLayer(Second, new Second())
    @UseModule(CliModule.configure({ commands: [First] }))
    @UseModule(CliModule.configure({ commands: [Second] }))
    class Root {}
    await Effect.runPromise(
      createApplication(Root, { app: { logger: { level: "Debug" } } }).pipe(Effect.provide(logger)),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        level: "DEBUG",
        message: "CLI commands registered",
        annotations: expect.objectContaining({ commands: 2 }),
      }),
    );
    expect(calls).toEqual(["first", "second"]);
  });

  it("reports initialization and identifies failed module hooks without logging errors or settings", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    @Module()
    class Ready {}
    await Effect.runPromise(createApplication(Ready).pipe(Effect.provide(logger)));
    expect(records).toContainEqual(
      expect.objectContaining({
        level: "INFO",
        message: "Application initialized",
        annotations: expect.objectContaining({ application: "Ready" }),
      }),
    );

    records.length = 0;
    const failure = new Error("private diagnostic");
    @Module()
    class Broken {
      onStartupStart() {
        return Effect.fail(failure);
      }
    }
    await expect(
      Effect.runPromise(
        createApplication(Broken, { app: { environment: "private setting" } }).pipe(
          Effect.provide(logger),
        ),
      ),
    ).rejects.toBe(failure);
    expect(records).toContainEqual(
      expect.objectContaining({
        level: "ERROR",
        message: "Application startup failed",
        annotations: expect.objectContaining({
          application: "Broken",
          stage: "moduleStart",
          module: "Broken",
          hook: "onStartupStart",
        }),
      }),
    );
    expect(JSON.stringify(records)).not.toContain("private");
  });

  it("reports configuration failures before a module logger can be installed", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    const failure = new Error("invalid registration");
    @Module()
    class Configured {
      static configure(options: LazyOptions<object>) {
        return { module: Configured, options };
      }
    }
    @Module()
    @UseModule(
      Configured.configure(function* () {
        throw failure;
      }),
    )
    class Broken {}
    await expect(
      Effect.runPromise(createApplication(Broken).pipe(Effect.provide(logger))),
    ).rejects.toMatchObject({ cause: failure });
    expect(records).toContainEqual(
      expect.objectContaining({
        level: "ERROR",
        message: "Application startup failed",
        annotations: expect.objectContaining({ application: "Broken", stage: "configure" }),
      }),
    );
  });

  it("cleans up and preserves the startup error if error reporting fails", async () => {
    const startup = new Error("startup");
    const logging = new Error("logging");
    let disposed = false;
    const logger = Logger.layer([
      Logger.make(({ logLevel }) => {
        if (logLevel === "Error") {
          throw logging;
        }
      }),
    ]);
    @Module()
    class Broken {
      onStartupStart() {
        return Effect.fail(startup);
      }
      onShutdownDispose() {
        disposed = true;
      }
    }
    const error: unknown = await Effect.runPromise(
      createApplication(Broken).pipe(Effect.provide(logger)),
    ).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toEqual([startup, logging]);
    expect(disposed).toBe(true);
  });

  it("does not report an interrupted startup as an error", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    const entered = Deferred.makeUnsafe<void>();
    @Module()
    class Waiting {
      onStartupStart() {
        return Effect.andThen(Deferred.succeed(entered, undefined), Effect.never);
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const fiber = yield* createApplication(Waiting).pipe(
            Effect.provide(logger),
            Effect.forkScoped,
          );
          yield* Deferred.await(entered);
          yield* Fiber.interrupt(fiber);
        }),
      ),
    );
    expect(records.some(({ message }) => message === "Application startup failed")).toBe(false);
    expect(records.some(({ message }) => message === "Application initialized")).toBe(false);
  });

  it("runs each module's execute hook once, after readiness and in module order, and never from a startup-only host", async () => {
    const calls: string[] = [];
    @Module()
    class Feature {
      static configure(options: LazyOptions<{ readonly name: string }>) {
        return { module: Feature, options };
      }
      onStartupReady() {
        calls.push("ready:feature");
      }
      onApplicationExecute(config: ModuleConfig<{ readonly name: string }>) {
        calls.push(`execute:feature:${config.registrations.length}`);
      }
    }
    @Module()
    @UseModule(Feature.configure({ name: "a" }))
    class First {}
    @Module()
    @UseModule(Feature.configure({ name: "b" }))
    class Second {
      onApplicationExecute() {
        calls.push("execute:second");
      }
      onShutdownStop() {
        calls.push("stop");
      }
    }
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {
      onStartupReady() {
        calls.push("ready:root");
      }
      onApplicationExecute() {
        calls.push("execute:root");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual([
      "ready:feature",
      "ready:root",
      "execute:feature:2",
      "execute:second",
      "execute:root",
      "stop",
    ]);

    calls.length = 0;
    const host = await bootstrap(Root);
    await host.shutdown();
    expect(calls).toEqual(["ready:feature", "ready:root", "stop"]);
  });

  it("stops later execute hooks when one fails and reports the original error", async () => {
    const failure = new Error("execute failed");
    const calls: string[] = [];
    @Module()
    class First {
      onApplicationExecute() {
        calls.push("first");
        throw failure;
      }
    }
    @Module()
    class Second {
      onApplicationExecute() {
        calls.push("second");
      }
      onShutdownStop() {
        calls.push("stop");
      }
    }
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(calls).toEqual(["first", "stop"]);
  });

  it("keeps fully synchronous generator applications runnable synchronously", () => {
    const calls: string[] = [];
    @Module()
    class Root {
      *onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        yield* Effect.sync(() => {
          calls.push("execute");
        });
      }
      *onStartupReady() {
        yield* Effect.sync(() => {
          calls.push("ready");
        });
      }
      *onShutdownDispose() {
        yield* Effect.sync(() => {
          calls.push("dispose");
        });
      }
    }
    const program = createApplication(Root);
    Effect.runSync(program);
    expect(calls).toEqual(["ready", "execute", "dispose"]);
  });

  it("runs generator class hooks and injected handlers without changing bootstrap", async () => {
    const calls: string[] = [];
    class Late extends Context.Service<Late, string>()("test/generator/late") {}
    class Handler {
      constructor(private readonly container: DIContainer) {}
      *handle() {
        const value = yield* this.container.resolve(Late);
        const config = yield* SettingsService.key;
        calls.push(`${config.app.app?.name}:${value}`);
        return value;
      }
    }
    @Module()
    @UseLayer({
      token: Handler,
      *use() {
        return new Handler(yield* serviceKey(DIContainer));
      },
    })
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const handler = context.get(Handler);
        return handler.handle();
      }
      *onStartupStart(_config: unknown, context: ApplicationHookContext) {
        yield* context.get(DIContainer).register({ token: Late, use: "registered" });
        calls.push("init");
      }
      async *onStartupReady() {
        const value = yield* Late;
        calls.push(`ready:${value}`);
      }
      *onShutdownStop() {
        yield* Effect.sync(() => {
          calls.push("stop");
        });
      }
      async *onShutdownDispose() {
        yield* Effect.sync(() => {
          calls.push("dispose");
        });
      }
    }
    const program = createApplication(Root, { app: { name: "class-first" } });
    expect(calls).toEqual([]);
    await Effect.runPromise(program);
    expect(calls).toEqual([
      "init",
      "ready:registered",
      "class-first:registered",
      "stop",
      "dispose",
    ]);
  });

  it("runs plain capability handlers after readiness and owns cleanup without an outer scope", async () => {
    const calls: string[] = [];
    class Handler {
      handle() {
        calls.push("handler");
      }
    }
    @Module()
    @UseLayer(Handler)
    class Capability {
      onStartupInit() {
        calls.push("init");
      }
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const handler = context.get(Handler);
        return handler.handle();
      }
      onStartupStart() {
        calls.push("start");
      }
      onStartupReady() {
        calls.push("ready");
      }
      onShutdownStop() {
        calls.push("stop");
      }
      onShutdownDrain() {
        calls.push("drain");
      }
      onShutdownDispose() {
        calls.push("dispose");
      }
    }
    @Module()
    @UseModule(Capability)
    class AppModule {
      run() {
        throw new Error("Modules are not executable applications");
      }
    }
    const program = createApplication(AppModule, { app: { name: "caller" } });
    expect(Effect.isEffect(program)).toBe(true);
    expect(calls).toEqual([]);
    await Effect.runPromise(program);
    expect(calls).toEqual(["init", "start", "ready", "handler", "stop", "drain", "dispose"]);
  });

  it("loads optional Effect configuration inside the program and runs each execution with fresh state", async () => {
    let loads = 0,
      executions = 0;
    @Module()
    class AppModule {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const config = context.get(ConfigService);
        expect(config.app).toEqual({ app: { name: `run-${loads}` } });
        executions++;
      }
    }
    const program = createApplication(
      AppModule,
      Effect.sync(() => ({ app: { name: `run-${++loads}` } })),
    );
    expect(loads).toBe(0);
    await Effect.runPromise(program);
    await Effect.runPromise(program);
    expect(loads).toBe(2);
    expect(executions).toBe(2);
  });

  it("preserves handler failures and disposes resources after rejected Promise work", async () => {
    const failure = new Error("command failed");
    const calls: string[] = [];
    @Module()
    class AppModule {
      onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        return Promise.reject(failure);
      }
      onShutdownStop() {
        calls.push("stop");
      }
      onShutdownDispose() {
        calls.push("dispose");
      }
    }
    await expect(Effect.runPromise(createApplication(AppModule))).rejects.toBe(failure);
    expect(calls).toEqual(["stop", "dispose"]);
  });

  it("configures modules but starts no serving work when the application is a cli", async () => {
    const calls: string[] = [];
    const served = Deferred.makeUnsafe<void>();
    @Module()
    class Server {
      onStartupInit() {
        calls.push("init");
      }
      onStartupStart() {
        return Effect.gen(function* () {
          const background = yield* BackgroundWork;
          yield* background.start(
            Effect.gen(function* () {
              calls.push("serving");
              yield* Deferred.succeed(served, undefined);
              return Effect.never;
            }),
          );
        });
      }
    }
    @Module()
    @UseModule(Server)
    class Root {
      onApplicationExecute() {
        calls.push("command");
      }
    }
    await Effect.runPromise(createApplication(Root, { app: { cli: { enable: true } } }));
    expect(calls).toEqual(["init", "command"]);
    const controller = new AbortController();
    const running = Effect.runPromise(createApplication(Root), { signal: controller.signal });
    const outcome = running.catch((error: unknown) => error);
    await Effect.runPromise(Deferred.await(served));
    expect(calls).toContain("serving");
    controller.abort();
    await outcome;
  });

  it("starts supervised resources without blocking later executions and closes them on shutdown", async () => {
    const first = Deferred.makeUnsafe<void>();
    const second = Deferred.makeUnsafe<void>();
    const calls: string[] = [];
    const server = (name: string, ready: typeof first) =>
      Effect.gen(function* () {
        const background = yield* BackgroundWork;
        yield* background.start(
          Effect.gen(function* () {
            yield* Effect.acquireRelease(
              Effect.sync(() => calls.push(name)),
              () => Effect.sync(() => calls.push(`${name}:closed`)),
            );
            yield* Deferred.succeed(ready, undefined);
            return Effect.never;
          }),
        );
      });
    @Module()
    class Root {
      *onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        yield* server("http", first);
        calls.push("command:1");
        yield* server("messaging", second);
        calls.push("command:2");
      }
      onShutdownStop() {
        calls.push("stop");
      }
      onShutdownDispose() {
        calls.push("dispose");
      }
    }
    const controller = new AbortController();
    const running = Effect.runPromise(createApplication(Root), { signal: controller.signal });
    const outcome = running.catch((error: unknown) => error);
    await Effect.runPromise(Effect.all([Deferred.await(first), Deferred.await(second)]));
    expect(calls.slice(0, 4)).toEqual(["http", "command:1", "messaging", "command:2"]);
    controller.abort();
    await outcome;
    expect(calls).toContain("http:closed");
    expect(calls).toContain("messaging:closed");
    expect(calls.indexOf("http:closed")).toBeLessThan(calls.indexOf("stop"));
    expect(calls.indexOf("messaging:closed")).toBeLessThan(calls.indexOf("stop"));
  });

  it("releases a failed background acquisition and skips later executions", async () => {
    const calls: string[] = [];
    const failure = new Error("server startup failed");
    @Module()
    class First {
      onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        return Effect.gen(function* () {
          const background = yield* BackgroundWork;
          yield* background.start(
            Effect.gen(function* () {
              yield* Effect.acquireRelease(Effect.void, () =>
                Effect.sync(() => calls.push("released")),
              );
              return yield* Effect.fail(failure);
            }),
          );
        });
      }
    }
    @Module()
    class Second {
      onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        calls.push("unexpected");
      }
    }
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(calls).toEqual(["released"]);
  });

  it("propagates background failures while a later execution is pending", async () => {
    const ready = Deferred.makeUnsafe<void>();
    const failure = new Error("consumer failed");
    let closed = false;
    @Module()
    class First {
      onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        return Effect.gen(function* () {
          const background = yield* BackgroundWork;
          yield* background.start(
            Effect.succeed(
              Effect.andThen(Deferred.await(ready), Effect.fail(failure)).pipe(
                Effect.ensuring(
                  Effect.sync(() => {
                    closed = true;
                  }),
                ),
              ),
            ),
          );
        });
      }
    }
    @Module()
    class Second {
      onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        return Effect.andThen(Deferred.succeed(ready, undefined), Effect.never);
      }
    }
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(closed).toBe(true);
  });

  it("propagates background failures while module readiness is pending", async () => {
    const fail = Deferred.makeUnsafe<void>();
    const failure = new Error("background failed during startup");
    const calls: string[] = [];
    @Module()
    class Root {
      *onStartupStart() {
        const background = yield* BackgroundWork;
        yield* background.start(
          Effect.acquireRelease(Effect.void, () => Effect.sync(() => calls.push("closed"))).pipe(
            Effect.as(Effect.andThen(Deferred.await(fail), Effect.fail(failure))),
          ),
        );
      }
      onStartupReady() {
        return Effect.andThen(Deferred.succeed(fail, undefined), Effect.never);
      }
      onShutdownStop() {
        calls.push("stop");
      }
    }
    await expect(Effect.runPromise(createApplication(Root))).rejects.toBe(failure);
    expect(calls).toEqual(["closed", "stop"]);
  });

  it("propagates a background failure after all executions finish and closes other resources", async () => {
    const fail = Deferred.makeUnsafe<void>();
    const ready = Deferred.makeUnsafe<void>();
    const failure = new Error("background failed");
    let closed = false;
    @Module()
    class Root {
      onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        return Effect.gen(function* () {
          const background = yield* BackgroundWork;
          yield* background.start(
            Effect.acquireRelease(Effect.void, () =>
              Effect.sync(() => {
                closed = true;
              }),
            ).pipe(Effect.as(Effect.never)),
          );
          yield* background.start(
            Effect.succeed(Effect.andThen(Deferred.await(fail), Effect.fail(failure))),
          );
          yield* Deferred.succeed(ready, undefined);
        });
      }
    }
    const running = Effect.runPromise(createApplication(Root));
    const outcome = running.catch((error: unknown) => error);
    await Effect.runPromise(Deferred.await(ready));
    await Effect.runPromise(Deferred.succeed(fail, undefined));
    expect(await outcome).toBe(failure);
    expect(closed).toBe(true);
  });

  it("reports background cleanup defects on interruption", async () => {
    const ready = Deferred.makeUnsafe<void>();
    const failure = new Error("background cleanup failed");
    @Module()
    class Root {
      onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        return Effect.gen(function* () {
          const background = yield* BackgroundWork;
          yield* background.start(
            Effect.acquireRelease(Effect.void, () => Effect.die(failure)).pipe(
              Effect.as(Effect.never),
            ),
          );
          yield* Deferred.succeed(ready, undefined);
        });
      }
    }
    const controller = new AbortController();
    const running = Effect.runPromiseExit(createApplication(Root), { signal: controller.signal });
    await Effect.runPromise(Deferred.await(ready));
    controller.abort();
    const exit = await running;
    expect(Exit.isFailure(exit)).toBe(true);
    if (Exit.isFailure(exit)) {
      expect(
        exit.cause.reasons.some((reason) => reason._tag === "Die" && reason.defect === failure),
      ).toBe(true);
    }
  });

  it("holds capability resources until execution completes and cleans up on interruption", async () => {
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    let disposed = false;
    @Module()
    class AppModule {
      onApplicationExecute(_config: unknown, _context: ApplicationHookContext) {
        started();
        return new Promise<void>(() => {});
      }
      onShutdownDispose() {
        disposed = true;
      }
    }
    const controller = new AbortController();
    const running = Effect.runPromise(createApplication(AppModule), { signal: controller.signal });
    const outcome = running.catch((error: unknown) => error);
    await entered;
    expect(disposed).toBe(false);
    controller.abort();
    await outcome;
    expect(disposed).toBe(true);
  });
});
