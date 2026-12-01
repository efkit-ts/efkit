import type { ApplicationContext } from "@effex/core";
import { createProgram as createApplication, createModuleApplication } from "@effex/app";
import {
  ApplicationConfig,
  Module,
  ConfigService,
  UseLayer,
  createToken,
  moduleLayer,
} from "@effex/core";
import { Effect, Layer, Logger } from "effect";
import { describe, expect, it } from "vitest";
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
      useEffect: () =>
        Effect.acquireRelease(Effect.as(Effect.logInfo("acquire"), "resource"), () =>
          Effect.logInfo("release"),
        ),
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
    @UseLogger({ useFactory: () => Logger.make(({ message }) => messages.push(message)) })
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
      Effect.scoped(createModuleApplication(Root, { config: { logger: { level: "Error" } } })),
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
      Effect.scoped(createModuleApplication(Root, { config: { logger: { level: "Debug" } } })),
    );
    expect(messages).toContainEqual(["Logger provider installed"]);
    expect(messages).toContainEqual(["Provider bindings initialized"]);
  });

  it("resolves injected logger factories using the importing module's configuration", async () => {
    const messages: string[] = [];
    const Sink = createToken<{ write(message: string): void }>("sink");
    @Module()
    @UseLayer(Sink, { write: (message: string) => messages.push(message) })
    @UseLogger({
      inject: [Sink, ConfigService],
      useFactory: (sink: { write(message: string): void }, config: ConfigService) =>
        Effect.sync(() => {
          expect(config.getModuleConfig()).toEqual([{ label: "root" }]);
          const app = config.getAppConfig();
          return Logger.make(({ message }) => sink.write(`${app.name}:${String(message)}`));
        }),
    })
    class Root {
      static configure(factory: () => { label: string }) {
        return { module: Root, factory };
      }
      onStartupStart() {
        return Effect.logInfo("ready");
      }
    }
    await Effect.runPromise(
      Effect.scoped(
        createModuleApplication(Root, {
          module: { label: "root" },
          config: { name: "host" },
        }),
      ),
    );
    expect(messages).toEqual(["host:ready", "host:Application initialized"]);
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
          createModuleApplication(Root, { config: { name } }),
          (app) => app.get(ApplicationConfig).name,
        ),
      );
    const results = await Effect.runPromise(
      Effect.all([run("first"), run("second")], {
        concurrency: "unbounded",
      }).pipe(Effect.provide(logger)),
    );
    expect(results).toEqual(["first", "second"]);
  });

  it("checks factory dependencies before acquiring unrelated resources", async () => {
    let acquired = false;
    const Resource = createToken<string>("unrelated");
    const Missing = createToken<string>("missing");
    @Module()
    @UseLayer({
      token: Resource,
      useFactory: () => {
        acquired = true;
        return "resource";
      },
    })
    @UseLogger({ inject: [Missing], useFactory: () => Logger.make(() => {}) })
    class MissingRoot {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(MissingRoot))),
    ).rejects.toThrow("Missing provider");
    expect(acquired).toBe(false);
  });
});
