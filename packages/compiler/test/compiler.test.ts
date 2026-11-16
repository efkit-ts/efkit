import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { rolldown } from "rolldown";
import { describe, expect, it } from "vitest";
import { effexCompiler } from "../src/index.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const require = createRequire(new URL("../../core/package.json", import.meta.url));
const effect = require.resolve("effect");
const workspaceFiles: Record<string, string> = {
  "@effex/core": "packages/core/src/index.ts",
  "@effex/core/extension": "packages/core/src/extension.ts",
  "@effex/core/contracts": "packages/core/src/contracts.ts",
  "@effex/core/runtime": "packages/core/src/runtime.ts",
  "@effex/app": "packages/app/src/index.ts",
  "@effex/app/effect": "packages/app/src/effect.ts",
  "@effex/app/host": "packages/app/src/host.ts",
  "@effex/utils": "packages/utils/src/index.ts",
  "@effex/events": "packages/events/src/index.ts",
  "@effex/logger": "packages/logger/src/index.ts",
};

async function build(
  source: string,
  assertions: (exports: Record<string, unknown>) => Promise<void>,
  tokens = "export abstract class Repository { abstract read(): string; }\n",
) {
  const directory = await mkdtemp(join(tmpdir(), "effex-compiler-"));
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
          },
        },
        include: ["./app.ts", "./tokens.ts"],
      }),
    );
    const bundle = await rolldown({
      input: join(directory, "app.ts"),
      plugins: [
        ...effexCompiler({ tsconfig: config }),
        {
          name: "test:workspace",
          resolveId(id) {
            if (workspaceFiles[id]) return join(root, workspaceFiles[id]);
            if (id === "effect") return { id: effect, external: true };
          },
        },
      ],
    });
    try {
      const output = join(directory, "app.mjs");
      await bundle.write({ file: output, format: "esm", sourcemap: true });
      await assertions(await import(pathToFileURL(output).href));
    } finally {
      await bundle.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("Effex compiler", () => {
  it.each([false, true])(
    "wires async=%s generator class methods with direct createApplication bootstrap",
    async (asynchronous) => {
      await build(
        `
      import { Module, SettingsService, UseLayer } from "@effex/core";
      import { createApplication } from "@effex/app";
      import { Effect } from "effect";
      import { Repository } from "./tokens.js";
      const calls: string[] = [];
      class Store extends Repository {
        constructor() { super(); }
        read() { return "generator"; }
      }
      class Command {
        constructor(readonly config: SettingsService, readonly repository: Repository) {}
        ${asynchronous ? "async " : ""}*execute() {
          ${asynchronous ? "await Promise.resolve();" : ""}
          const settings = yield* SettingsService.key;
          const value = this.repository.read();
          yield* Effect.sync(() => calls.push(value + ":" + settings.app.name + ":" + this.config.app.name));
          return value;
        }
      }
      @Module()
      @UseLayer(Command)
      @UseLayer({ token: Repository, useClass: Store })
      class Root {
        static configure() {
          return { executions: [{ inject: [Command], execute: (command: Command) => command.execute() }] };
        }
      }
      export async function run() {
        const program = createApplication(Root, { config: { name: "class-first" } });
        await Effect.runPromise(program);
        return calls;
      }
      `,
        async (exports) => {
          if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
          expect(await exports.run()).toEqual(["generator:class-first:class-first"]);
        },
      );
    },
  );

  it("infers UseLayer classes and bridges native Layer services without changing legacy wiring", async () => {
    await build(
      `
      import { Module, UseLayer } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { Context, Layer } from "effect";
      import { Repository } from "./tokens.js";
      class Native extends Context.Service<Native, string>()("test/compiled-native-layer") {}
      class Store extends Repository {
        constructor(readonly value: string) { super(); }
        read() { return this.value; }
      }
      class Consumer {
        constructor(readonly repository: Repository) {}
      }
      const live = Layer.succeed(Native)("native layer");
      @Module()
      @UseLayer(Consumer)
      @UseLayer({
        token: Repository,
        inject: [Native],
        useFactory: (value: string) => new Store(value)
      })
      @UseLayer(live)
      class Root {}
      export async function run() {
        const app = await bootstrap(Root);
        try { return app.get(Consumer).repository.read(); }
        finally { await app.shutdown(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toBe("native layer");
      },
    );
  });

  it("wires a class-root application and plain command without bootstrap Effect plumbing", async () => {
    await build(
      `
      import { Module, UseProvider, ConfigService, LoggingService } from "@effex/core";
      import { UseLogger } from "@effex/logger";
      import { createApplication } from "@effex/app";
      import { Effect, Logger } from "effect";
      const messages: unknown[] = [];
      class Command {
        constructor(readonly config: ConfigService, readonly logging: LoggingService) {}
        execute() { this.logging.info(this.config.app.message); }
      }
      @Module()
      @UseProvider(Command)
      @UseLogger(Logger.make(({ message }) => messages.push(message)))
      class AppModule {
        static configure() {
          return { executions: [{ inject: [Command], execute: (command: Command) => command.execute() }] };
        }
      }
      export async function run() {
        const program = createApplication(AppModule, { config: { message: "plain command" } });
        await Effect.runPromise(program);
        return messages;
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toEqual([["plain command"]]);
      },
    );
  });

  it("compiles UseLogger composition and ConfigService constructor injection", async () => {
    await build(
      `
      import { Module, ConfigService } from "@effex/core";
      import { UseLogger } from "@effex/logger";
      import { createModuleApplication } from "@effex/app";
      import { Effect, Logger } from "effect";
      const messages: unknown[] = [];
      @Module()
@UseLogger({ logger: Logger.make(({ message }) => messages.push(message)) })
      class Root {
        constructor(readonly config: ConfigService) {}
        init() { return Effect.logInfo("ready"); }
      }
      export async function run() {
        return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
          const app = yield* createModuleApplication(Root, { config: { name: "compiled" } });
          return [app.get(Root).config.getAppConfig(), messages];
        })));
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toEqual([{ name: "compiled" }, [["ready"]]]);
      },
    );
  });
  it("infers module injection with declared shared module requirements", async () => {
    await build(
      `
      import { Module, UseModule, UseProvider } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { Repository } from "./tokens.js";
      class Store extends Repository {
        constructor() { super(); }
        read() { return "shared"; }
      }
      @Module()
@UseProvider({ token: Repository, useClass: Store })
      class Database {}
      @Module({ deps: [Database] })
      class Feature {
        constructor(readonly repository: Repository) {}
      }
      @Module()
@UseModule(Feature)
      @UseModule(Database, { shared: true })
      class Root {}
      export async function run() {
        const app = await bootstrap(Root);
        try { return app.get(Feature).repository.read(); }
        finally { await app.shutdown(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toBe("shared");
      },
    );
  });

  it("does not infer constructor tokens for value-bound middleware", async () => {
    await build(
      `import { Middleware } from "@effex/events";

      import { Module, UseModule, UseProvider } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { EventBus, EventModule, On, OnStage, UseMiddleware } from "@effex/events";
      interface Settings { value: string }
      const calls: string[] = [];
      @Middleware()
class Audit {
        constructor(readonly settings: Settings) {}
        @OnStage("guard") log() { calls.push(this.settings.value); }
      }
      class Query {}
      @On(Query)
      class Handler { handle() { return "handled"; } }
      @UseProvider(Audit, new Audit({ value: "value" }))
      @UseMiddleware(Audit)
      @UseModule(EventModule, {
        lifecycle: { before: ["guard"], after: [] },
        handlers: [Handler],
      })
      @Module()
class Root {}
      export async function run() {
        const app = await bootstrap(Root);
        try {
          return [await app.get(EventBus).dispatch(new Query()), ...calls];
        } finally { await app.shutdown(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toEqual(["handled", "value"]);
      },
    );
  });

  it("infers a plain module passed to the core composer", async () => {
    await build(
      `
      import { Module, createModuleRuntime } from "@effex/core";
      import { metadata } from "@effex/core/extension";
      class Service {}
      @Module()
class Root {
        static configure() { return { provide: [{ token: Service, useClass: Service }] }; }
        constructor(readonly service: Service) {}
      }
      export async function run() {
        const runtime = createModuleRuntime();
        const definition = runtime.composer.compose(Root, metadata.snapshot());
        const services = await runtime.resources.open(definition);
        try { return services.get(Root).service instanceof Service; }
        finally { await services.close(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toBe(true);
      },
    );
  });

  it("infers plain imported modules and middleware with inherited stages", async () => {
    await build(
      `import { Middleware } from "@effex/events";

      import { Module, UseModule, UseProvider } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { EventBus, EventModule, On, OnStage, UseMiddleware } from "@effex/events";
      import { Child, Repository } from "./tokens.js";
      class Store extends Repository {
        constructor() { super(); }
        read() { return "injected"; }
      }
      @Module()
@UseProvider({ token: Repository, useClass: Store })
      class Database {}
      @Middleware()
class Base {
        @OnStage("guard") check() { calls.push("guard"); }
      }
      @Middleware()
class Audit extends Base {
        constructor(readonly repository: Repository) { super(); }
        @OnStage("guard") log() { calls.push(this.repository.read()); }
      }
      const middleware = [Audit] as const;
      const calls: string[] = [];
      class Query {}
      @On(Query)
      class Handler {
        handle() { return "handled"; }
      }
      @UseModule(Child)
      @UseModule(Database, { shared: true })
      @UseMiddleware(...middleware)
      @UseModule(EventModule, {
        lifecycle: { before: ["guard"], after: [] },
        handlers: [Handler],
      })
      @Module()
class Root {
        constructor(readonly child: Child) {}
      }
      export async function run() {
        const app = await bootstrap(Root);
        try {
          const result = await app.get(EventBus).dispatch(new Query());
          return [app.get(Root).child.repository.read(), result, ...calls];
        } finally { await app.shutdown(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toEqual(["injected", "handled", "injected", "guard"]);
      },
      `
      import { Module } from "@effex/core";
      export abstract class Repository { abstract read(): string; }
      @Module()
      export class Child {
        constructor(readonly repository: Repository) {}
      }
      `,
    );
  });

  it("infers constructor injection for the container and metadata registry", async () => {
    await build(
      `
      import { Module, DIContainer, MetadataRegistry, ProviderModule, UseModule, createToken } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { Effect } from "effect";
      const Value = createToken<string>("value");
      const Label = createToken<string>("label");
      @Module()
@UseModule(ProviderModule)
      class Root {
        constructor(readonly container: DIContainer, readonly registry: MetadataRegistry) {}
        init() {
          this.registry.set(Label, Root, "metadata");
          return this.container.register({ token: Value, useValue: "dynamic" });
        }
      }
      export async function run() {
        const app = await bootstrap(Root);
        try {
          const root = app.get(Root);
          return [await Effect.runPromise(root.container.resolve(Value)), root.registry.get(Label, Root)];
        } finally { await app.shutdown(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toEqual(["dynamic", "metadata"]);
      },
    );
  });

  it("infers constructor injection for useClass and shorthand class providers", async () => {
    await build(
      `
      import { Module, UseProvider } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { Repository as Store } from "./tokens.js";
      class SqlRepository { read() { return "repository"; } }
      class Service {
        constructor(readonly repository: Store) {}
      }
      @Module()
@UseProvider({ token: Store, useClass: SqlRepository })
      @UseProvider(Service)
      class Root {}
      export async function run() {
        const app = await bootstrap(Root);
        try { return app.get(Service).repository.read(); }
        finally { await app.shutdown(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toBe("repository");
      },
    );
  });

  it("infers class providers and skips inference for value-bound handlers using UseProvider", async () => {
    await build(
      `import { Middleware } from "@effex/events";

      import { Module, UseModule, UseProvider } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { EventModule, EventBus, On, OnStage, UseMiddleware } from "@effex/events";
      import { Repository as Store } from "./tokens.js";
      interface Config { value: string }
      class SqlRepository { read() { return "repository"; } }
      class Service {
        constructor(readonly repository: Store) {}
      }
      const calls: string[] = [];
      @Middleware()
class Log {
        constructor(readonly service: Service) {}
        @OnStage("guard")
        log() { calls.push(this.service.repository.read()); }
      }
      class Query {}
      @On(Query)
      class Handler {
        constructor(readonly config: Config) {}
        handle() { return this.config.value; }
      }
      @UseMiddleware(Log)
      @UseProvider(Store, new SqlRepository())
      @UseProvider({ token: Service, service: Service })
      @UseProvider(Handler, new Handler({ value: "handler" }))
      @UseModule(EventModule, {
        lifecycle: { before: ["guard"], after: [] },
        handlers: [Handler],
      })
      @Module()
class Root {}
      export async function run() {
        const app = await bootstrap(Root);
        try {
          const result = await app.get(EventBus).dispatch(new Query());
          return [app.get(Service).repository.read(), result, ...calls];
        }
        finally { await app.shutdown(); }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toEqual(["repository", "handler", "repository"]);
      },
    );
  });

  it.each(["createModuleApplication"])(
    "generates root configuration and constructor wiring through %s",
    async (create) => {
      await build(
        `
      import { ${create} } from "@effex/app";
      import { Module } from "@effex/core";
      import { Effect } from "effect";
      import type { ModuleContribution } from "@effex/core/contracts";
      import { Repository as Store } from "./tokens.js";
      class SqlRepository {
        constructor(readonly prefix: string) {}
        read() { return this.prefix; }
      }
      class Service {
        constructor(readonly repository: Store) {}
      }
      @Module()
      class Root {
        static configure(options: readonly { prefix: string }[]): ModuleContribution {
          const settings = options[0];
          if (!settings) throw new Error("Missing root configuration");
          return { provide: [
            { token: Store, useFactory: () => new SqlRepository(settings.prefix) },
            { token: Service, service: Service },
          ] };
        }
        constructor(readonly service: Service) {}
        init() {
          if (this.service.repository.read() !== "root") throw new Error("Missing module injection");
        }
      }
      export async function run() {
        return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
          const app = yield* ${create}(Root, {
            module: { prefix: "root" },
          });
          return app.get(Service).repository.read();
        })));
      }
      `,
        async (exports) => {
          if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
          expect(await exports.run()).toBe("root");
        },
      );
    },
  );

  it("does not treat native Effect service keys as class-root modules", async () => {
    await build(
      `
      import { createProgram } from "@effex/app";
      import { Context, Effect, Layer } from "effect";
class Service extends Context.Service<Service, string>()("test/compiler-native-service") {}
      export async function run() {
        return Effect.runPromise(createProgram(Service, Layer.succeed(Service, "native")));
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toBe("native");
      },
    );
  });

  it("infers constructors for roots supplied through an application layer", async () => {
    await build(
      `import { Module } from "@effex/core";

      import { Application, applicationLayer } from "@effex/app";
      import { Effect } from "effect";
      import { Repository } from "./tokens.js";
      class Store extends Repository {
        constructor() { super(); }
        read() { return "platform"; }
      }
      @Module()
class Root {
        static configure() {
          return { provide: [{ token: Repository, useClass: Store }] };
        }
        constructor(readonly repository: Repository) {}
      }
      export async function run() {
        return Effect.runPromise(
          Effect.map(Application, app => app.get(Root).repository.read()).pipe(
            Effect.provide(applicationLayer(Root)),
          ),
        );
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toBe("platform");
      },
    );
  });

  it("builds and executes module DI, event handlers and middleware without reflection", async () => {
    await build(
      `import { Middleware } from "@effex/events";

      import { Module, UseModule as Use, ProviderModule } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { EventModule, EventBus, On, OnStage, UseMiddleware } from "@effex/events";
      import { Repository as Store } from "./tokens.js";
      import type { EventContext } from "@effex/events";

      class SqlRepository {
        read() { return "user"; }
      }
      class GetUser {
        constructor(readonly id: string) {}
      }
      @Middleware()
class Log {
        constructor(readonly repository: Store) {}
        @OnStage("request")
        handle(context: EventContext) {
          context.result = this.repository.read();
        }
      }
      @On(GetUser)
      @UseMiddleware(Log)
      class Handler {
        constructor(readonly repository: Store) {}
        handle(context: EventContext<GetUser>) {
          return context.result + ":" + this.repository.read() + ":" + context.event.id;
        }
      }
      @Use(ProviderModule, { provide: [{ token: Store, useClass: SqlRepository }] })
      @Use(EventModule, {
        lifecycle: { before: ["request"], after: [] },
        handlers: [Handler],
      })
      @Module()
class Root {}
      export async function run() {
        const app = await bootstrap(Root);
        try {
          return await app.get(EventBus).dispatch(new GetUser("42"));
        } finally {
          await app.shutdown();
        }
      }
      `,
      async (exports) => {
        if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
        expect(await exports.run()).toBe("user:user:42");
      },
    );
  });

  it.each([
    ["interface Contract {}", "Contract", "class or abstract class token"],
    ['import type { Repository } from "./tokens.js";', "Repository", "value import"],
    ["", "string", "Cannot infer a runtime token"],
  ])(
    "rejects erased injection tokens with actionable diagnostics",
    async (declaration, type, message) => {
      await expect(
        build(
          `
        import { UseModule, ProviderModule } from "@effex/core";
        ${declaration}
        class Service { constructor(readonly dependency: ${type}) {} }
        @UseModule(ProviderModule, { provide: [{ token: Service, service: Service }] })
        export class Root {}
        `,
          async () => {},
        ),
      ).rejects.toThrow(message);
    },
  );

  it.each(["useFactory", "useEffect"])(
    "allows %s to construct handlers with erased dependencies",
    async (kind) => {
      await build(
        `
      import { Module, UseModule, ProviderModule } from "@effex/core";
      import { bootstrap } from "@effex/app/host";
      import { EventModule, EventBus, On } from "@effex/events";
      import { Effect } from "effect";
      interface Config { value: string }
      class Query {}
      @On(Query)
      class Handler {
        constructor(readonly config: Config) {}
        handle() { return this.config.value; }
      }
      @UseModule(ProviderModule, {
        provide: [{ token: Handler, ${kind}: () => ${kind === "useEffect" ? 'Effect.succeed(new Handler({ value: "factory" }))' : 'new Handler({ value: "factory" })'} }],
      })
      @Module()
@UseModule(EventModule, { handlers: [Handler] })
      class Root {}
      export async function run() {
        const app = await bootstrap(Root);
        try { return await app.get(EventBus).dispatch(new Query()); }
        finally { await app.shutdown(); }
      }
      `,
        async (exports) => {
          if (typeof exports.run !== "function") throw new Error("Missing compiled entry");
          expect(await exports.run()).toBe("factory");
        },
      );
    },
  );
});
