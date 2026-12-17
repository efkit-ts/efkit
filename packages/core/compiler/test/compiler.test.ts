import { realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { rolldown, type Plugin } from "rolldown";
import { build as buildWithTsdown } from "tsdown";
import { describe, expect, it } from "vitest";
import { efkitCompiler } from "../src/index.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const require = createRequire(new URL("../../core/package.json", import.meta.url));
const effect = require.resolve("effect");
const example = fileURLToPath(new URL("../../../../examples/example-uws/src/", import.meta.url));
const workspaceFiles: Record<string, string> = {
  "@efkit/core": "packages/core/core/src/index.ts",
  "@efkit/core/extension": "packages/core/core/src/extension.ts",
  "@efkit/core/contracts": "packages/core/core/src/contracts.ts",
  "@efkit/core/runtime": "packages/core/core/src/runtime.ts",
  "@efkit/app": "packages/core/app/src/index.ts",
  "@efkit/utils": "packages/core/utils/src/index.ts",
  "@efkit/events": "packages/core/events/src/index.ts",
  "@efkit/feature": "packages/extensions/feature/src/index.ts",
  "@efkit/http": "packages/http/http/src/index.ts",
  "@efkit/logger": "packages/observability/logger/src/index.ts",
  "@efkit/schema": "packages/schemas/schema/src/index.ts",
  "@efkit/schema/http": "packages/schemas/schema/src/events/http/index.ts",
  "@efkit/schema/tasks": "packages/schemas/schema/src/events/tasks/index.ts",
  "@efkit/tasks": "packages/tasks/tasks/src/index.ts",
};

/**
 * The Efkit compiler for a fixture in `directory` and for the example application. Packages ship
 * without generated facts: the workspace build runs no injection plugin, so only application
 * sources are compiled, exactly as a consumer build would.
 */
function fixtureCompiler(config: string, directory: string): Plugin[] {
  const compiler = efkitCompiler({ tsconfig: config });
  const injection = compiler[0];
  const transform = injection?.transform;
  if (!injection || !transform || typeof transform === "function") {
    throw new Error("Missing injection transform");
  }
  const { handler, ...hook } = transform;
  const applications = [directory, example].map((path) => `${realpathSync(path)}/`);
  return [
    {
      ...injection,
      transform: {
        ...hook,
        handler(code: string, id: string, meta: Parameters<typeof handler>[2]) {
          const file = realpathSync(id);
          return applications.some((path) => file.startsWith(path))
            ? handler.call(this, code, id, meta)
            : null;
        },
      },
    },
    ...compiler.slice(1),
  ];
}

async function build(
  source: string,
  assertions: (exports: Record<string, unknown>) => Promise<void>,
  tokens = "export abstract class Repository { abstract read(): string; }\n",
  bundler: "rolldown" | "tsdown" = "rolldown",
  /** Receives `app.ts` after the Efkit compiler and decorator lowering have transformed it. */
  capture?: (code: string) => void,
) {
  const directory = await mkdtemp(join(tmpdir(), "efkit-compiler-"));
  try {
    await writeFile(join(directory, "app.ts"), source);
    await writeFile(join(directory, "tokens.ts"), tokens);
    const config = join(directory, "tsconfig.json");
    await writeFile(
      config,
      JSON.stringify({
        extends: join(root, "tsconfig.json"),
        compilerOptions: {
          paths: {
            ...Object.fromEntries(
              Object.entries(workspaceFiles).map(([name, file]) => [name, [join(root, file)]]),
            ),
            effect: [effect.replace(/\.js$/, ".d.ts")],
            "effect/*": [join(dirname(effect), "*")],
          },
        },
        include: ["./app.ts", "./tokens.ts"],
      }),
    );
    const plugins = [
      ...fixtureCompiler(config, directory),
      {
        name: "test:workspace",
        resolveId(id: string) {
          if (workspaceFiles[id]) {
            return join(root, workspaceFiles[id]);
          }
          // Every Effect subpath stays external like bare `effect`: a bundled copy would be a second Effect.
          if (id === "effect" || id.startsWith("effect/")) {
            return { id: require.resolve(id), external: true };
          }
        },
      },
      {
        name: "test:capture",
        enforce: "post",
        transform: {
          filter: { id: { include: /[/\\]app\.ts$/ } },
          handler(code: string) {
            capture?.(code);
            return null;
          },
        },
      },
    ];
    const output = join(directory, "app.mjs");
    if (bundler === "tsdown") {
      await buildWithTsdown({
        config: false,
        entry: { app: join(directory, "app.ts") },
        outDir: directory,
        clean: false,
        plugins,
        sourcemap: true,
        dts: false,
        logLevel: "silent",
      });
      await assertions(await import(pathToFileURL(output).href));
      return;
    }
    const bundle = await rolldown({ input: join(directory, "app.ts"), plugins });
    try {
      await bundle.write({ file: output, format: "esm", sourcemap: true });
      await assertions(await import(pathToFileURL(output).href));
    } finally {
      await bundle.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("Efkit compiler", () => {
  it("compiles ordinary classes without running DI validation or importing a runtime helper", async () => {
    let transformed = "";
    await build(
      `
      interface Payload { name: string }
      function Frozen(target: Function) { Object.freeze(target); }
      @Frozen
      class Message {
        constructor(readonly payload: Payload, readonly attempts: number) {}
      }
      class Inherited extends Message {}
      export function run() {
        return new Inherited({ name: "Ada" }, 2).payload.name;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(exports.run()).toBe("Ada");
        expect(transformed).not.toContain("efkit:constructor");
        expect(transformed).not.toContain("efkit:service-dependencies");
      },
      undefined,
      undefined,
      (code) => {
        transformed = code;
      },
    );
  });

  it("emits nothing for a `declare static` member of a decorated class", async () => {
    let transformed = "";
    await build(
      `
      function Named(name: string) {
        return (target: object) => {
          if (Object.hasOwn(target, "slot")) throw new Error("slot is already declared");
          Object.defineProperty(target, "slot", { value: () => name });
        };
      }
      @Named("details")
      class Detail {
        declare static slot: () => string;
      }
      export function run() {
        return Detail.slot();
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(exports.run()).toBe("details");
        expect(transformed).not.toMatch(/static\s+slot|slot\s*=|slot;/);
      },
      undefined,
      undefined,
      (code) => {
        transformed = code;
      },
    );
  });

  it.each(["rolldown", "tsdown"] as const)(
    "constructs runtime-selected services with %s and a custom capability",
    async (bundler) => {
      await build(
        `
      import { Module, UseLayer, UseModule, invoke, serviceKey } from "@efkit/core";
      import type { LazyOptions, ModuleContext } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { Feature } from "./tokens.js";
      class Users { name() { return "Ada"; } }
      class First {
        *read() { return (yield* serviceKey(Users)).name(); }
      }
      class Second {
        *read() { return (yield* serviceKey(Users)).name() + "!"; }
      }
      @Feature()
      @UseLayer(Users)
      class CustomModule {
        static configure(options: LazyOptions<{ alternate: boolean }>) {
          return { module: CustomModule, options };
        }
        onStartupInit(module: ModuleContext<{ alternate: boolean }>) {
          const implementation = module.uses[0]?.options?.alternate ? Second : First;
          module.useLayer({ token: First, use: implementation });
        }
      }
      let result: string;
      @Module()
      @UseModule(CustomModule.configure({ alternate: true }))
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return invoke(() => module.get(First).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
        async (exports) => {
          if (typeof exports.run !== "function") {
            throw new Error("Missing compiled entry");
          }
          expect(await exports.run()).toBe("Ada!");
        },
        `
      import { Module } from "@efkit/core";
      export function Feature() {
        const decorate = Module();
        return (target: Parameters<typeof decorate>[0]) => decorate(target);
      }
      `,
        bundler,
      );
    },
  );

  it("lets a replacement class retain its own service facts", async () => {
    await build(
      `
      import { Module, UseLayer, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import type { ModuleContext } from "@efkit/core";
      import { Effect } from "effect";
      class Users { name() { return "Ada"; } }
      function Replace() {
        class Replacement {
          *read() { return (yield* serviceKey(Users)).name(); }
        }
        return () => Replacement;
      }
      @Replace()
      class Service { *read(): Generator<any, string, any> { return ""; } }
      let result: string;
      @Module()
      @UseLayer(Users)
      @UseLayer(Service)
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return invoke(() => module.get(Service).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("Ada");
      },
    );
  });

  it("preserves service access through transparent class replacements", async () => {
    await build(
      `
      import { Module, UseLayer, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import type { ModuleContext } from "@efkit/core";
      import type { ServiceClass } from "@efkit/core/contracts";
      import { Effect } from "effect";
      class Users { name() { return "Ada"; } }
      function Wrap<T extends ServiceClass>(target: T) {
        return class extends target {};
      }
      @Wrap
      class Service {
        *read() { return (yield* serviceKey(Users)).name(); }
      }
      let result: string;
      @Module()
      @UseLayer(Users)
      @UseLayer(Service)
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return invoke(() => module.get(Service).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("Ada");
      },
    );
  });

  it("rejects required-argument class bindings before construction or readiness and permits a factory", async () => {
    await build(
      `
      import { Module, UseLayer } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      const calls: string[] = [];
      class Service {
        constructor(readonly value: string) { calls.push("construct"); }
      }
      @Module()
      @UseLayer(Service)
      class Invalid {
        onStartupStart() { calls.push("ready"); }
      }
      @Module()
      @UseLayer({
        token: Service,
        *use() { return new Service("explicit"); }
      })
      class Valid {
        onStartupStart() { calls.push("factory-ready"); }
        onApplicationExecute(module: import("@efkit/core").ModuleContext) { value = module.get(Service).value; }
      }
      let value: string;
      export async function run() {
        let error: unknown;
        try {
          await Effect.runPromise(createApplication(Invalid));
        } catch (caught) { error = caught; }
        const beforeFactory = [...calls];
        await Effect.runPromise(createApplication(Valid));
        return [error instanceof TypeError, String(error), beforeFactory, value, calls];
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual([
          true,
          expect.stringContaining(
            "Service is a class provider and must be constructible without arguments",
          ),
          [],
          "explicit",
          ["construct", "factory-ready"],
        ]);
      },
    );
  });

  it("supports custom decorators and wrappers without compiler contracts", async () => {
    await build(
      `
      import { Module, UseLayer, UseModule, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { EventBus, EventModule } from "@efkit/events";
      import { Direct, Forward } from "./tokens.js";
      class Users { name() { return "Ada"; } }
      @Direct
      class First {
        *handle() { return (yield* serviceKey(Users)).name(); }
      }
      @Forward()
      class Second {
        *handle() { return (yield* serviceKey(Users)).name(); }
      }
      let result: unknown;
      @Module()
      @UseLayer(Users)
      @UseModule(EventModule.configure({ handlers: [First, Second] }))
      class Root {
        async onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          const bus = module.get(EventBus);
          result = [await bus.dispatch("DirectEvent"), await bus.dispatch("ForwardEvent")];
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual(["Ada", "Ada"]);
      },
      `
      import { On } from "@efkit/events";
      import type { ServiceClass } from "@efkit/core/contracts";
      import type { EventHandler } from "@efkit/events";
      function Listen(event: string): (target: ServiceClass<EventHandler>) => void {
        return (target) => On(event)(target);
      }
      export const Direct = Listen("DirectEvent");
      export function Forward() { return Listen("ForwardEvent"); }
      `,
    );
  });

  it("binds service access for HTTP On and all method decorators, including aliases", async () => {
    const decorators = [
      'Read("/user/:id")',
      'Read("/get")',
      'Http.Post("/post")',
      'Http.Put("/put")',
      'Http.Patch("/patch")',
      'Http.Delete("/delete")',
      'Http.Head("/head")',
      'Http.Options("/options")',
      'Http.Trace("/trace")',
      'Http.Query("/query")',
    ];
    const handlers = decorators.map((_, index) => `Handler${index}`);
    await build(
      `
      import { Module, UseLayer, UseModule, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { EventModule } from "@efkit/events";
      import { Get as Read } from "@efkit/http";
      import * as Http from "@efkit/http";
      class Users { name() { return "Ada"; } }
      ${decorators
        .map(
          (decorator, index) => `
          @${decorator}
          class Handler${index} {
            *handle() { return (yield* serviceKey(Users)).name(); }
          }`,
        )
        .join("\n")}
      let result: unknown;
      @Module()
      @UseLayer(Users)
      @UseModule(EventModule.configure({ handlers: [${handlers.join(", ")}] }))
      class Root {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return Effect.all([${handlers.map((handler) => `invoke(() => module.get(${handler}).handle())`).join(", ")}], { concurrency: "unbounded" })
            .pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual(decorators.map(() => "Ada"));
      },
    );
  });

  it.each([false, true])(
    "wires async=%s generator class methods with direct createApplication bootstrap",
    async (asynchronous) => {
      await build(
        `
      import { Module, SettingsService, UseLayer, serviceKey } from "@efkit/core";
      import type { ModuleContext } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { Repository } from "./tokens.js";
      const calls: string[] = [];
      class Store extends Repository {
        read() { return "generator"; }
      }
      class Command {
        ${asynchronous ? "async " : ""}*execute() {
          ${asynchronous ? "await Promise.resolve();" : ""}
          const settings = yield* SettingsService.key;
          const repository = yield* serviceKey(Repository);
          const config = yield* serviceKey(SettingsService);
          const value = repository.read();
          yield* Effect.sync(() => calls.push(value + ":" + settings.app.app?.name + ":" + config.app.app?.name));
          return value;
        }
      }
      @Module()
      @UseLayer(Command)
      @UseLayer({ token: Repository, use: Store })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          const command = module.get(Command);
          return command.execute();
        }
      }
      export async function run() {
        const program = createApplication(Root, { app: { name: "class-first" } });
        await Effect.runPromise(program);
        return calls;
      }
      `,
        async (exports) => {
          if (typeof exports.run !== "function") {
            throw new Error("Missing compiled entry");
          }
          expect(await exports.run()).toEqual(["generator:class-first:class-first"]);
        },
      );
    },
  );

  it("binds UseLayer classes and bridges native Layer services", async () => {
    await build(
      `
      import { Module, UseLayer, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Context, Effect, Layer } from "effect";
      import { Repository } from "./tokens.js";
      class Native extends Context.Service<Native, string>()("test/compiled-native-layer") {}
      class Store extends Repository {
        constructor(readonly value: string) { super(); }
        read() { return this.value; }
      }
      class Consumer {
        *read() { return (yield* serviceKey(Repository)).read(); }
      }
      const live = Layer.succeed(Native)("native layer");
      let result: string;
      @Module()
      @UseLayer(Consumer)
      @UseLayer({
        token: Repository,
        *use() { return new Store(yield* serviceKey(Native)); }
      })
      @UseLayer(live)
      class Root {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return invoke(() => module.get(Consumer).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("native layer");
      },
    );
  });

  it("wires a class-root application and plain command without bootstrap Effect plumbing", async () => {
    await build(
      `
      import { Module, UseLayer, ConfigService, LoggingService, serviceKey } from "@efkit/core";
      import type { ModuleContext } from "@efkit/core";
      import { UseLogger } from "@efkit/logger";
      import { createApplication } from "@efkit/app";
      import { Effect, Logger } from "effect";
      const messages: unknown[] = [];
      class Command {
        constructor(readonly config: ConfigService, readonly logging: LoggingService) {}
        execute() { this.logging.info(this.config.getModuleSetting("@app/commands").message); }
      }
      @Module({ namespace: "app", name: "commands" })
      @UseLayer({
        token: Command,
        *use() { return new Command(yield* serviceKey(ConfigService), yield* serviceKey(LoggingService)); }
      })
      @UseLogger(Logger.make(({ message }) => messages.push(message)))
      class AppModule {
        onApplicationExecute(module: ModuleContext) {
          const command = module.get(Command);
          return command.execute();
        }
      }
      export async function run() {
        const program = createApplication(AppModule, { "@app/commands": { message: "plain command" } });
        await Effect.runPromise(program);
        return messages;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual([["Application initialized"], ["plain command"]]);
      },
    );
  });

  it("compiles UseLogger composition and ConfigService access", async () => {
    await build(
      `
      import { Module, ConfigService, invoke, serviceKey } from "@efkit/core";
      import { UseLogger } from "@efkit/logger";
      import { createApplication } from "@efkit/app";
      import { Effect, Logger } from "effect";
      const messages: unknown[] = [];
      let config: unknown;
      @Module()
@UseLogger({ logger: Logger.make(({ message }) => messages.push(message)) })
      class Root {
        *config() { return (yield* serviceKey(ConfigService)).getAppConfig(); }
        onStartupStart() { return Effect.logInfo("ready"); }
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return invoke(() => module.get(Root).config()).pipe(Effect.tap(value => Effect.sync(() => { config = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root, { app: { name: "compiled" } }));
        return [config, messages];
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual([
          { app: { name: "compiled" } },
          [["ready"], ["Application initialized"]],
        ]);
      },
    );
  });
  it("binds module access with declared shared module requirements", async () => {
    await build(
      `
      import { Module, UseModule, UseLayer, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { Repository } from "./tokens.js";
      class Store extends Repository {
        read() { return "shared"; }
      }
      @Module()
@UseLayer({ token: Repository, use: Store })
      class Database {}
      @Module({ deps: [Database] })
      class Feature {
        *read() { return (yield* serviceKey(Repository)).read(); }
      }
      let result: string;
      @Module()
@UseModule(Feature)
      @UseModule(Database, { shared: true })
      class Root {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return invoke(() => module.get(Feature).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("shared");
      },
    );
  });

  it("does not infer constructor tokens for value-bound middleware", async () => {
    await build(
      `import { Middleware } from "@efkit/events";

      import { Module, UseModule, UseLayer } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { EventBus, EventModule, On, OnStage, UseMiddleware } from "@efkit/events";
      import type { EventLifecycle } from "@efkit/events";
      const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
      interface Settings { value: string }
      const calls: string[] = [];
      let result: unknown;
      @Middleware()
class Audit {
        constructor(readonly settings: Settings) {}
        @OnStage(Lifecycle, "guard") log() { calls.push(this.settings.value); }
      }
      class Query {}
      @On("Query")
      class Handler { handle() { return "handled"; } }
      @UseLayer(Audit, new Audit({ value: "value" }))
      @UseModule(EventModule.configure({
      lifecycle: Lifecycle,
      handlers: [Handler],
      middleware: [Audit],
    }))
      @Module()
      class Root {
              async onApplicationExecute(module: import("@efkit/core").ModuleContext) {
                result = [await module.get(EventBus).dispatch("Query"), ...calls];
              }
            }
            export async function run() {
              await Effect.runPromise(createApplication(Root));
              return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual(["handled", "value"]);
      },
    );
  });

  it("binds a plain module passed to the core composer", async () => {
    await build(
      `
      import { Module, UseLayer, createModuleRuntime, invoke, serviceKey } from "@efkit/core";
      import { metadata } from "@efkit/core/extension";
      import { Effect } from "effect";
      class Service {}
      @Module()
      @UseLayer(Service)
class Root {
        *service() { return yield* serviceKey(Service); }
      }
      export async function run() {
        const runtime = createModuleRuntime();
        const definition = runtime.composer.compose(Root, metadata.snapshot());
        const services = await runtime.resources.open(definition);
        try { return (await Effect.runPromise(invoke(() => services.get(Root).service()))) instanceof Service; }
        finally { await services.close(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe(true);
      },
    );
  });

  it("binds plain imported modules and middleware with inherited stages", async () => {
    await build(
      `import { Middleware } from "@efkit/events";

      import { Module, UseModule, UseLayer, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { EventBus, EventModule, On, OnStage, UseMiddleware } from "@efkit/events";
      import type { EventLifecycle } from "@efkit/events";
      import { Child } from "./tokens.js";
      export abstract class Repository { abstract read(): string; }
      const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
      class Store extends Repository {
        read() { return "injected"; }
      }
      @Module()
@UseLayer({ token: Repository, use: Store })
      class Database {}
      @Middleware()
class Base {
        @OnStage(Lifecycle, "guard") check() { calls.push("guard"); }
      }
      @Middleware()
class Audit extends Base {
        constructor(readonly repository: Repository) { super(); }
        @OnStage(Lifecycle, "guard") log() { calls.push(this.repository.read()); }
      }
      const middleware = [Audit] as const;
      const calls: string[] = [];
      let result: unknown;
      class Query {}
      @On("Query")
      class Handler {
        handle() { return "handled"; }
      }
      @UseModule(Child)
      @UseModule(Database, { shared: true })
      @UseLayer({
        token: Audit,
        *use() { return new Audit(yield* serviceKey(Repository)); }
      })
      @UseModule(EventModule.configure({
      lifecycle: Lifecycle,
      handlers: [Handler],
      middleware: [...middleware],
    }))
      @Module()
class Root {
        *read() { return yield* (yield* serviceKey(Child)).fetch(); }
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return Effect.gen(function* () {
            const dispatched = yield* Effect.tryPromise({ try: () => module.get(EventBus).dispatch("Query"), catch: error => error });
            result = [yield* invoke(() => module.get(Root).read()), dispatched, ...calls];
          });
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual(["injected", "handled", "injected", "guard"]);
      },
      `
      import { Module, serviceKey } from "@efkit/core";
      import * as Tokens from "./app.js";
      @Module()
      export class Child {
        *fetch() { return (yield* serviceKey(Tokens.Repository)).read(); }
      }
      `,
    );
  });

  it("binds service access for the container", async () => {
    await build(
      `
      import { Module, DIContainer, createToken, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      const Value = createToken<string>("value");
      let result: string;
      @Module()
      class Root {
        *onStartupStart() {
          const container = yield* serviceKey(DIContainer);
          yield* container.register({ token: Value, use: "dynamic" });
        }
        *resolve() { return yield* (yield* serviceKey(DIContainer)).resolve(Value); }
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return invoke(() => module.get(Root).resolve()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("dynamic");
      },
    );
  });

  it("binds service access for class and shorthand class providers", async () => {
    await build(
      `
      import { Module, UseLayer, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { Repository as Store } from "./tokens.js";
      class SqlRepository { read() { return "repository"; } }
      class Service {
        *read() { return (yield* serviceKey(Store)).read(); }
      }
      let result: string;
      @Module()
@UseLayer({ token: Store, use: SqlRepository })
      @UseLayer(Service)
      class Root {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return invoke(() => module.get(Service).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("repository");
      },
    );
  });

  it("binds a module-level typed token that a factory created", async () => {
    await build(
      `
      import { Module, UseLayer, createToken, invoke, serviceKey } from "@efkit/core";
      import type { TypedToken } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { Repository } from "./tokens.js";
      function key<T>(name: string): TypedToken<T> {
        return createToken<T>(\`efkit/test/\${name}\`);
      }
      const Store = key<Repository>("store");
      class SqlRepository implements Repository { read() { return "factory token"; } }
      class Service {
        *read() { return (yield* serviceKey(Store)).read(); }
      }
      let result: string;
      @Module()
      @UseLayer({ token: Store, use: new SqlRepository() })
      @UseLayer(Service)
      class Root {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return invoke(() => module.get(Service).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("factory token");
      },
    );
  });

  it("binds class providers and preserves value-bound handlers using UseLayer", async () => {
    await build(
      `import { Middleware } from "@efkit/events";

      import { Module, UseModule, UseLayer, invoke, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { EventModule, EventBus, On, OnStage, UseMiddleware } from "@efkit/events";
      import type { EventLifecycle } from "@efkit/events";
      import { Repository as Store } from "./tokens.js";
      const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
      interface Config { value: string }
      class SqlRepository { read() { return "repository"; } }
      class Service {
        *read() { return (yield* serviceKey(Store)).read(); }
      }
      const calls: string[] = [];
      let result: unknown;
      @Middleware()
class Log {
        @OnStage(Lifecycle, "guard")
        *log() { calls.push(yield* (yield* serviceKey(Service)).read()); }
      }
      class Query {}
      @On("Query")
      class Handler {
        constructor(readonly config: Config) {}
        handle() { return this.config.value; }
      }
      @UseLayer(Store, new SqlRepository())
      @UseLayer({ token: Service, use: Service })
      @UseLayer(Handler, new Handler({ value: "handler" }))
      @UseModule(EventModule.configure({
      lifecycle: Lifecycle,
      handlers: [Handler],
      middleware: [Log],
    }))
      @Module()
      class Root {
              onApplicationExecute(module: import("@efkit/core").ModuleContext) {
                return Effect.gen(function* () {
                  const dispatched = yield* Effect.tryPromise({ try: () => module.get(EventBus).dispatch("Query"), catch: error => error });
                  result = [yield* invoke(() => module.get(Service).read()), dispatched, ...calls];
                });
              }
            }
            export async function run() {
              await Effect.runPromise(createApplication(Root));
              return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual(["repository", "handler", "repository"]);
      },
    );
  });

  it("generates module configuration and service wiring", async () => {
    await build(
      `
      import { createApplication } from "@efkit/app";
      import { ConfigService, Module, UseLayer, UseModule, invoke, serviceKey } from "@efkit/core";
      import type { LazyOptions } from "@efkit/core/contracts";
      import { Effect } from "effect";
      import { Repository as Store } from "./tokens.js";
      class SqlRepository {
        constructor(readonly prefix: string) {}
        read() { return this.prefix; }
      }
      class Service {
        *read() { return (yield* serviceKey(Store)).read(); }
      }
      @Module()
      @UseLayer(Service)
      @UseLayer({
        token: Store,
        *use() {
          const config = yield* serviceKey(ConfigService);
          return new SqlRepository((config.getModuleConfig()[0] as { prefix: string }).prefix);
        },
      })
      class Root {
        static configure(options: LazyOptions<{ prefix: string }>) {
          return { module: Root, options };
        }
        *onStartupStart() {
          if ((yield* (yield* serviceKey(Service)).read()) !== "root") throw new Error("Missing module injection");
        }
      }
      let result: string;
      @Module()
      @UseModule(Root.configure({ prefix: "root" }))
      class AppModule {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return invoke(() => module.get(Service).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(AppModule));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("root");
      },
    );
  });

  it("does not treat native Effect service keys as class-root modules", async () => {
    await build(
      `
      import { Context, Effect, Layer } from "effect";
class Service extends Context.Service<Service, string>()("test/compiler-native-service") {}
      export async function run() {
        return Effect.runPromise(Effect.provide(Service, Layer.succeed(Service, "native")));
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("native");
      },
    );
  });

  it("binds service access for root module methods", async () => {
    await build(
      `import { Module, UseLayer, invoke, serviceKey } from "@efkit/core";

      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { Repository } from "./tokens.js";
      class Store extends Repository {
        read() { return "platform"; }
      }
      let result: string;
      @Module()
      @UseLayer({ token: Repository, use: Store })
class Root {
        *read() { return (yield* serviceKey(Repository)).read(); }
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return invoke(() => module.get(Root).read()).pipe(Effect.tap(value => Effect.sync(() => { result = value; })));
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("platform");
      },
    );
  });

  it("builds and executes module DI, event handlers and middleware without reflection", async () => {
    await build(
      `import { Middleware } from "@efkit/events";

      import { Module, UseModule as Use, UseLayer, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { EventModule, EventBus, On, OnStage, UseMiddleware } from "@efkit/events";
      import { Repository as Store } from "./tokens.js";
      import type { EventContext, EventLifecycle } from "@efkit/events";

      const Lifecycle = { before: ["request"], after: [] } as const satisfies EventLifecycle;
      class SqlRepository {
        read() { return "user"; }
      }
      class GetUser {
        constructor(readonly id: string) {}
      }
      @Middleware()
class Log {
        @OnStage(Lifecycle, "request")
        *handle(context: EventContext) {
          context.result = (yield* serviceKey(Store)).read();
        }
      }
      @On("GetUser.{id}")
      @UseMiddleware(Log)
      class Handler {
        *handle(context: EventContext<GetUser>) {
          return context.result + ":" + (yield* serviceKey(Store)).read() + ":" + context.params?.id ?? "";
        }
      }
      let result: unknown;
      @UseLayer({ token: Store, use: SqlRepository })
      @Use(EventModule.configure({
      lifecycle: Lifecycle,
      handlers: [Handler],
    }))
      @Module()
class Root {
        async onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          result = await module.get(EventBus).dispatch("GetUser.42");
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("user:user:42");
      },
    );
  });

  it.each(["factory", "Effect"])(
    "allows a use %s to construct handlers with erased dependencies",
    async (kind) => {
      const acquire = kind === "Effect" ? "return yield* Effect.succeed" : "return";
      await build(
        `
      import { Module, UseModule, UseLayer } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { EventModule, EventBus, On } from "@efkit/events";
      import { Effect } from "effect";
      interface Config { value: string }
      class Query {}
      @On("Query")
      class Handler {
        constructor(readonly config: Config) {}
        handle() { return this.config.value; }
      }
      let result: unknown;
      @UseLayer({ token: Handler, *use() { ${acquire}(new Handler({ value: "factory" })); } })
      @Module()
@UseModule(EventModule.configure({ handlers: [Handler] }))
      class Root {
        async onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          result = await module.get(EventBus).dispatch("Query");
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
        async (exports) => {
          if (typeof exports.run !== "function") {
            throw new Error("Missing compiled entry");
          }
          expect(await exports.run()).toBe("factory");
        },
      );
    },
  );
});

describe("class service access", () => {
  const paymentChain = `
      import { Module, UseLayer, UseModule, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { EventModule, EventBus, On } from "@efkit/events";
      import type { ModuleContext } from "@efkit/core";
      import { Effect } from "effect";

      let gatewayInstance: GatewayService;
      let paymentInstance: PaymentService;
      let result: unknown;
      class GatewayService {
        send(id: string) { return \`sent \${id}\`; }
      }
      class PaymentService {
        *charge(id: string) {
          const gateway = yield* serviceKey(GatewayService);
          return gateway.send(id);
        }
        *gateway() { return yield* serviceKey(GatewayService); }
      }
      class OrderService {
        *payment() { return yield* serviceKey(PaymentService); }
        *place(id: string) {
          const payment = yield* serviceKey(PaymentService);
          return yield* payment.charge(id);
        }
      }
      @On("order.place")
      class PlaceOrderHandler {
        *handle() {
          const orders = yield* serviceKey(OrderService);
          const payment = yield* orders.payment();
          const gateway = yield* payment.gateway();
          return [yield* orders.place("42"), payment, gateway];
        }
      }
      @Module()
      @UseLayer(GatewayService)
      class GatewayModule {
        onApplicationExecute(module: ModuleContext) { gatewayInstance = module.get(GatewayService); }
      }
      @Module()
      @UseModule(GatewayModule)
      @UseLayer(PaymentService)
      class PaymentModule {
        onApplicationExecute(module: ModuleContext) { paymentInstance = module.get(PaymentService); }
      }
      `;

  it("binds a compiled three-level chain through a handler to the module instances", async () => {
    await build(
      `${paymentChain}
      @Module()
      @UseModule(PaymentModule)
      @UseLayer(OrderService)
      @UseModule(EventModule.configure({ handlers: [PlaceOrderHandler] }))
      class OrderModule {
        async onApplicationExecute(module: ModuleContext) {
          const [sent, payment, gateway] = await module.get(EventBus).dispatch("order.place");
          result = [
            sent,
            payment === paymentInstance,
            gateway === gatewayInstance,
            payment instanceof PaymentService,
          ];
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(OrderModule));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual(["sent 42", true, true, true]);
      },
    );
  });

  it("resolves one PaymentService and GatewayService on the shared order and accounting branches", async () => {
    await build(
      `${paymentChain}
      @Module()
      @UseModule(PaymentModule)
      @UseLayer(OrderService)
      @UseModule(EventModule.configure({ handlers: [PlaceOrderHandler] }))
      class OrderModule {}
      class RefundService {
        *payment() { return yield* serviceKey(PaymentService); }
        *refund(id: string) {
          const payment = yield* serviceKey(PaymentService);
          return yield* payment.charge(\`refund \${id}\`);
        }
      }
      @On("order.refund")
      class RefundOrderHandler {
        *handle() {
          const refunds = yield* serviceKey(RefundService);
          const payment = yield* refunds.payment();
          return [yield* refunds.refund("7"), payment];
        }
      }
      @Module()
      @UseModule(PaymentModule)
      @UseLayer(RefundService)
      class RefundModule {}
      @Module()
      @UseModule(RefundModule)
      @UseModule(EventModule.configure({ handlers: [RefundOrderHandler] }))
      class AccountingModule {
        async onApplicationExecute(module: ModuleContext) {
          const bus = module.get(EventBus);
          const [order, orderPayment] = await bus.dispatch("order.place");
          const [refund, refundPayment] = await bus.dispatch("order.refund");
          result = [
            order,
            refund,
            orderPayment === refundPayment,
            orderPayment === paymentInstance,
          ];
        }
      }
      @Module()
      @UseModule(OrderModule)
      @UseModule(AccountingModule)
      class Root {}
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual(["sent 42", "sent refund 7", true, true]);
      },
    );
  });

  it.each([
    ["missing", "", "", "Missing provider: GatewayService"],
    [
      "sibling-private",
      "@Module() @UseLayer(GatewayService) class GatewayModule {}",
      "@UseModule(GatewayModule)",
      "PaymentModule cannot access provider: GatewayService",
    ],
  ])(
    "rejects a compiled root with a %s dependency before any handler call",
    async (_name, extra, imports, message) => {
      await build(
        `
        import { Module, UseLayer, UseModule, serviceKey } from "@efkit/core";
        import { createApplication } from "@efkit/app";
        import { Effect } from "effect";
        import { EventModule, On } from "@efkit/events";
        const calls: string[] = [];
        class GatewayService { send(id: string) { return id; } }
        class PaymentService {
          *charge(id: string) {
            const gateway = yield* serviceKey(GatewayService);
            return gateway.send(id);
          }
        }
        @On("order.place")
        class PlaceOrderHandler {
          *handle() {
            calls.push("handler");
            const payment = yield* serviceKey(PaymentService);
            return yield* payment.charge("42");
          }
        }
        @Module()
        @UseLayer(PaymentService)
        class PaymentModule {}
        ${extra}
        @Module()
        @UseModule(PaymentModule)
        ${imports}
        @UseModule(EventModule.configure({ handlers: [PlaceOrderHandler] }))
        class Root {}
        export async function run() {
          try {
            await Effect.runPromise(createApplication(Root));
            return calls;
          } catch (error) {
            return [String(error), ...calls];
          }
        }
        `,
        async (exports) => {
          if (typeof exports.run !== "function") {
            throw new Error("Missing compiled entry");
          }
          expect(await exports.run()).toEqual([expect.stringContaining(message)]);
        },
      );
    },
  );

  it("binds an aliased import, an inherited method, a decorated method and an Effect.gen callback", async () => {
    await build(
      `
      import { invoke, Module, UseLayer, serviceKey as resolve } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      class Counter { value = 7; }
      const seen: string[] = [];
      function wrapped() {
        return (method: () => Generator<never, string, never>, context: ClassMethodDecoratorContext) =>
          function (this: unknown) {
            seen.push(String(context.name));
            return method.call(this);
          };
      }
      class Base {
        *read() {
          const counter = yield* resolve(Counter);
          return \`base \${counter.value}\`;
        }
      }
      class Child extends Base {
        @wrapped()
        *decorated() {
          const counter = yield* resolve(Counter);
          return \`decorated \${counter.value}\`;
        }
        effect() {
          const label = "effect";
          return Effect.gen(function* () {
            const counter = yield* resolve(Counter);
            yield* Effect.sync(() => {});
            return \`\${label} \${counter.value}\`;
          });
        }
      }
      /** Not registered as a provider: its facts never reach provider planning. */
      class Unused {
        *read() {
          class Local {}
          return yield* resolve(Local);
        }
      }
      let result: unknown;
      @Module()
      @UseLayer(Counter)
      @UseLayer(Child)
      class Root {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          const child = module.get(Child);
          return Effect.gen(function* () {
            result = [
              yield* invoke(() => child.read()),
              yield* invoke(() => child.decorated()),
              yield* child.effect(),
              seen,
            ];
          });
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual(["base 7", "decorated 7", "effect 7", ["decorated"]]);
      },
    );
  });

  it("binds a class service that reads its dependency through a re-exported alias of serviceKey", async () => {
    let fact: string[] = [];
    await build(
      `
      import { invoke, Module, UseLayer } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      // \`featureKey\` is \`serviceKey\` under another name, exported by another package.
      import { featureKey } from "@efkit/feature";
      import { Effect } from "effect";
      class Counter { value = 7; }
      class Reader {
        *read() {
          const counter = yield* featureKey(Counter);
          return \`read \${counter.value}\`;
        }
      }
      let result: unknown;
      @Module()
      @UseLayer(Counter)
      @UseLayer(Reader)
      class Root {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          const reader = module.get(Reader);
          return Effect.gen(function* () {
            result = yield* invoke(() => reader.read());
          });
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toBe("read 7");
      },
      "export abstract class Repository { abstract read(): string; }\n",
      "rolldown",
      (code) => {
        fact = [
          ...code.matchAll(/featureKey\(Counter, __efkitReceiver\)|featureKey\(Counter, this\)/g),
        ].map((match) => match[0]);
      },
    );
    expect(fact).toEqual(["featureKey(Counter, this)"]);
  });

  it("fails planning with the deferred diagnostic for a method-local class token", async () => {
    await build(
      `
      import { Module, UseModule, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      import { EventModule, On } from "@efkit/events";
      @On("order.place")
      class Broken {
        *handle() {
          class Local {}
          return yield* serviceKey(Local);
        }
      }
      @Module()
      @UseModule(EventModule.configure({ handlers: [Broken] }))
      class Root {}
      export async function run() {
        return Effect.runPromise(createApplication(Root));
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        await expect(exports.run()).rejects.toThrow(
          "serviceKey token Local must be a module-level class or symbol token, or an import; read it in a use generator",
        );
      },
    );
  });

  it("serves the example greeting handler compiled with serviceKey", async () => {
    await build(
      `
      import { Module, UseModule } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Deferred, Effect, Exit, References } from "effect";
      import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
      import * as NetAddress from "effect/net/NetAddress";
      import { GreetingModule } from "${example}modules/greeting/greeting.module.ts";

      @Module()
      @UseModule(GreetingModule)
      class Root {}

      export async function run() {
        const test = Effect.gen(function* () {
          const served = yield* Deferred.make();
          const server = HttpServer.make({
            address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
            serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
          });
          const application = createApplication(Root).pipe(
            Effect.provideService(HttpServer.HttpServer, server),
            Effect.onExit((exit) =>
              Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
            ),
          );
          yield* Effect.forkScoped(application);
          const app = yield* Deferred.await(served);
          const request = HttpServerRequest.fromWeb(
            new Request("http://localhost/greeting/?name=Ada"),
          );
          const response = yield* app.pipe(
            Effect.provideService(HttpServerRequest.HttpServerRequest, request),
          );
          const body = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
          const postRequest = HttpServerRequest.fromWeb(
            new Request("http://localhost/greeting/", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name: "Ada" }),
            }),
          );
          const postResponse = yield* app.pipe(
            Effect.provideService(HttpServerRequest.HttpServerRequest, postRequest),
          );
          const postBody = yield* Effect.promise(() => HttpServerResponse.toWeb(postResponse).json());
          return [response.status, body, postResponse.status, postBody];
        });
        return Effect.runPromise(
          Effect.scoped(test).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
        );
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual([
          200,
          { message: "Hello, Ada!" },
          200,
          { message: "Hello, Ada!" },
        ]);
      },
    );
  });

  it.each(["rolldown", "tsdown"] as const)(
    "rewrites receivers and hoists without new imports (%s)",
    async (bundler) => {
      let transformed = "";
      await build(
        `
        import { invoke, Module, UseLayer, serviceKey } from "@efkit/core";
        import { createApplication } from "@efkit/app";
        import { Effect } from "effect";
        class Counter { value = 7; }
        class Reader {
          *read() {
            const direct = function* () { return yield* serviceKey(Counter); };
            const arrow = () => serviceKey(Counter);
            const program = Effect.gen(function* () { return (yield* serviceKey(Counter)).value; });
            return [yield* direct(), yield* arrow(), yield* program];
          }
        }
        let result: unknown;
        @Module()
        @UseLayer(Counter)
        @UseLayer(Reader)
        class Root {
          onApplicationExecute(module: import("@efkit/core").ModuleContext) {
            return Effect.gen(function* () {
              const [direct, arrow, value] = yield* invoke(() => module.get(Reader).read());
              result = [direct === module.get(Counter), arrow === module.get(Counter), value];
            });
          }
        }
        export async function run() {
          await Effect.runPromise(createApplication(Root));
          return result;
        }
        `,
        async (exports) => {
          if (typeof exports.run !== "function") {
            throw new Error("Missing compiled entry");
          }
          expect(await exports.run()).toEqual([true, true, 7]);
          expect(transformed).toContain('globalThis.Symbol.for("efkit:service-dependencies")');
          expect(transformed).not.toContain("efkit:constructor");
          expect(transformed).not.toMatch(/construct:\s*\([^)]*\)\s*=>\s*new\s+/);
          // The arrow reads `this`; the nested generator and the `Effect.gen` callback read the hoist.
          expect(transformed.match(/serviceKey\(Counter, this\)/g)).toHaveLength(1);
          expect(transformed.match(/serviceKey\(Counter, __efkitReceiver\)/g)).toHaveLength(2);
          expect(transformed).toContain("const __efkitReceiver = this;");
          expect(transformed.match(/^import .* from "[^"]+";$/gm) ?? []).toEqual([
            'import { invoke, Module, UseLayer, serviceKey } from "@efkit/core";',
            'import { createApplication } from "@efkit/app";',
            'import { Effect } from "effect";',
          ]);
        },
        undefined,
        bundler,
        (code) => {
          transformed = code;
        },
      );
    },
  );
});

describe("task handlers compiled with serviceKey", () => {
  const taskSource = `
      import { createToken, Module, UseLayer, UseModule, serviceKey } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Payload } from "@efkit/schema/tasks";
      import { inProcessTasks, OnTask, UseTasks } from "@efkit/tasks";
      import { Cause, Deferred, Effect, Exit, Fiber, Schema } from "effect";

      const Order = Schema.Struct({ orderId: Schema.Number });
      const schemas = { order: Order } as const;
      const calls: string[] = [];
      `;

  it.each(["success", "startup failure", "shutdown failure"] as const)(
    "binds an owner-visible dependency of a task handler and runs it through trigger: %s",
    async (scenario) => {
      await build(
        `${taskSource}
      class OrdersService {
        name() { return "orders"; }
      }
      @OnTask("order")
      @Payload(Order)
      class PlaceOrder {
        *handle(context) {
          const orders = yield* serviceKey(OrdersService);
          calls.push(\`\${orders.name()}:\${context.payload.orderId}\`);
        }
      }
      const tasks = inProcessTasks<typeof schemas>();
      const done = Effect.runSync(Deferred.make<void>());
      export const failure = new Error("fixture ${scenario}");
      let disposed = false;
      @Module()
      @UseLayer(OrdersService)
      @UseTasks({ adapter: tasks, token: createToken("tasks"), handlers: [PlaceOrder], schemas })
      class Root {
        onStartupInit() {
          if (${scenario === "startup failure"}) throw failure;
        }
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return Effect.gen(function* () {
            yield* Effect.tryPromise({ try: () => module.get(tasks.token).trigger("order", { orderId: 42 }), catch: error => error });
            yield* Effect.promise(async () => {
              for (let attempt = 0; calls.length === 0 && attempt < 200; attempt++) {
                await new Promise((resolve) => setTimeout(resolve, 5));
              }
            });
            yield* Deferred.succeed(done, undefined);
          });
        }
        onShutdownStop() {
          if (${scenario === "shutdown failure"}) throw failure;
        }
        onShutdownDispose() { disposed = true; }
      }
      export function wasDisposed() { return disposed; }
      export async function run() {
        await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
          const fiber = yield* Effect.forkScoped(createApplication(Root));
          yield* Effect.raceFirst(Deferred.await(done), Fiber.await(fiber));
          yield* Fiber.interrupt(fiber);
          const exit = yield* Fiber.await(fiber);
          if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
            return yield* Effect.failCause(exit.cause);
          }
        })));
        return calls;
      }
      `,
        async (exports) => {
          if (typeof exports.run !== "function") {
            throw new Error("Missing compiled entry");
          }
          if (typeof exports.wasDisposed !== "function") {
            throw new Error("Missing disposal check");
          }
          if (scenario === "success") {
            expect(await exports.run()).toEqual(["orders:42"]);
          } else {
            await expect(exports.run()).rejects.toBe(exports.failure);
          }
          expect(exports.wasDisposed()).toBe(true);
        },
      );
    },
  );

  it("rejects a task handler that reads a sibling-private dependency before any handler call", async () => {
    await build(
      `${taskSource}
      class SecretService {
        name() { return "secret"; }
      }
      @OnTask("order")
      @Payload(Order)
      class PlaceOrder {
        *handle() {
          calls.push("handler");
          const secret = yield* serviceKey(SecretService);
          return secret.name();
        }
      }
      const tasks = inProcessTasks<typeof schemas>();
      // The declaring module does not import the module that provides the dependency.
      @Module()
      @UseTasks({ adapter: tasks, token: createToken("tasks"), handlers: [PlaceOrder], schemas })
      class OrdersModule {}
      @Module()
      @UseLayer(SecretService)
      class SecretModule {}
      @Module()
      @UseModule(OrdersModule)
      @UseModule(SecretModule)
      class Root {}
      export async function run() {
        try {
          await Effect.runPromise(createApplication(Root));
          return calls;
        } catch (error) {
          return [String(error), ...calls];
        }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual([
          expect.stringContaining("cannot access provider: SecretService"),
        ]);
      },
    );
  });

  it("keeps a factory's reads out of the class facts and leaves the factory unbound", async () => {
    let compiled = "";
    await build(
      `
      import { Module, UseLayer, UseModule, createToken, invoke, serviceKey } from "@efkit/core";
      import type { LazyGenerator } from "@efkit/core";
      import { createApplication } from "@efkit/app";
      import { Effect } from "effect";
      class Settings { url = "memory:"; }
      class Counter { value = 7; }
      class Sender {
        constructor(readonly url: string) {}
        send() { return \`sent:\${this.url}\`; }
      }
      const sender = createToken<Sender>("sender");
      const other = createToken<Settings>("other");
      const third = createToken<Sender>("third");
      const ticket = createToken<{ readonly n: number }>("ticket");
      let tickets = 0;
      const take = <T>(factory: LazyGenerator<T>) => factory;
      @Module()
      @UseLayer(Settings)
      @UseLayer(Counter)
      @UseLayer({ token: ticket, lifetime: "transient", *use() { return { n: ++tickets }; } })
      class Foundation {}
      @Module()
      @UseModule(Foundation)
      class Wiring {
        onStartupInit(module: import("@efkit/core").ModuleContext) {
          module.useLayer({
            token: sender,
            *use() { return new Sender((yield* serviceKey(Settings)).url); },
          });
          module.useLayer({
            token: other,
            use: function* () { return yield* serviceKey(Settings); },
          });
          module.useLayer({
            token: third,
            use: take(function* () { return new Sender((yield* serviceKey(Settings)).url); }),
          });
        }
      }
      class Reader {
        *read() {
          const counter = yield* serviceKey(Counter);
          return \`counter \${counter.value}\`;
        }
        effect() {
          return Effect.gen(function* () {
            const counter = yield* serviceKey(Counter);
            return \`effect \${counter.value}\`;
          });
        }
        *tickets() {
          const first = yield* serviceKey(ticket);
          const second = yield* serviceKey(ticket);
          return first === second ? "shared" : "distinct";
        }
      }
      let result: unknown;
      @Module()
      @UseModule(Foundation)
      @UseModule(Wiring)
      @UseLayer(Reader)
      class Root {
        onApplicationExecute(module: import("@efkit/core").ModuleContext) {
          return Effect.gen(function* () {
            result = [
              yield* invoke(() => module.get(Reader).read()),
              yield* invoke(() => module.get(Reader).effect()),
              yield* invoke(() => module.get(Reader).tickets()),
              module.get(other).url,
              module.get(third).send(),
            ];
          });
        }
      }
      export async function run() {
        await Effect.runPromise(createApplication(Root));
        return result;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") {
          throw new Error("Missing compiled entry");
        }
        expect(await exports.run()).toEqual([
          "counter 7",
          "effect 7",
          "distinct",
          "memory:",
          "sent:memory:",
        ]);
        expect(compiled).toContain("dependencies: () => [Counter, ticket]");
        expect(compiled).toContain("serviceKey(Counter, this)");
        expect(compiled).toContain("serviceKey(ticket, this)");
        expect(compiled).not.toContain("serviceKey(Settings, this)");
        expect(compiled).not.toContain("dependencies: () => [Settings]");
      },
      "export abstract class Repository { abstract read(): string; }\n",
      "rolldown",
      (code) => (compiled = code),
    );
  });
});
