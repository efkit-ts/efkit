import type { ApplicationContext, ModuleContext } from "@efkit/core";
import {
  ApplicationConfig,
  ConfigAdapter,
  Module,
  LoadedConfig,
  SettingsService,
  UseConfig,
  UseLayer,
  UseModule,
  createToken,
  serviceKey,
} from "@efkit/core";
import { Effect, FileSystem, Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApplication } from "../src/index.js";

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@app/use-config": { readonly region?: string; readonly retries?: number };
  }
}

type Env = Record<string, string | undefined>;

const files = (contents: Record<string, string>) =>
  // @effect-diagnostics-next-line unstableApiUsage:off
  FileSystem.makeNoop({
    exists: (path) => Effect.succeed(path in contents),
    readFileString: (path) => Effect.succeed(contents[path] ?? ""),
  });

const adapterOf = (values: Record<string, unknown>) =>
  class extends ConfigAdapter {
    load() {
      return Effect.succeed(values);
    }
  };

/** Records the host settings and the settings of its own key at start. */
function reader() {
  const seen: { host?: unknown; own?: unknown } = {};
  @Module({ namespace: "app", name: "use-config" })
  class Reader {
    onStartupStart(module: ModuleContext, context: ApplicationContext) {
      seen.host = context.get(SettingsService).app;
      seen.own = module.hasModuleSetting("@app/use-config")
        ? module.getModuleSetting("@app/use-config")
        : undefined;
    }
  }
  return { Reader, seen };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("@UseConfig", () => {
  it("merges the builtin adapter's values over the options, the environment over the files", async () => {
    vi.stubEnv("APP_ENV", "from-process");
    const { Reader, seen } = reader();
    const defaults: unknown[] = [];
    @Module()
    @UseConfig({
      *use() {
        const config = yield* serviceKey(LoadedConfig);
        const app = yield* serviceKey(ApplicationConfig);
        defaults.push(app);
        return config.merge(app, (env: Env) => ({
          app: { environment: env.APP_ENV, locale: env.APP_LOCALE },
        }));
      },
    })
    @UseModule(Reader)
    class Root {}
    await Effect.runPromise(
      Effect.provideService(
        createApplication(Root, { app: { name: "orders", environment: "options" } }),
        FileSystem.FileSystem,
        files({ ".env": "APP_ENV=from-file\nAPP_LOCALE=fr-FR\n" }),
      ),
    );
    expect(defaults).toEqual([{ app: { name: "orders", environment: "options" } }]);
    expect(seen.host).toEqual({
      app: { name: "orders", environment: "from-process", locale: "fr-FR" },
    });
  });

  it("reads the process environment when the host provides no file system", async () => {
    vi.stubEnv("APP_ENV", "only-process");
    const { Reader, seen } = reader();
    @Module()
    @UseConfig({
      *use() {
        const config = yield* serviceKey(LoadedConfig);
        return config.merge(yield* serviceKey(ApplicationConfig), (env: Env) => ({
          app: { environment: env.APP_ENV },
        }));
      },
    })
    @UseModule(Reader)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(seen.host).toEqual({ app: { environment: "only-process" } });
  });

  it("registers a custom adapter class", async () => {
    const { Reader, seen } = reader();
    @Module()
    @UseConfig({
      adapter: adapterOf({ ENV: "staging", TZ: "Asia/Bangkok" }),
      *use() {
        const config = yield* serviceKey(LoadedConfig);
        return config.merge(yield* serviceKey(ApplicationConfig), (env: Env) => ({
          app: { environment: env.ENV, timezone: env.TZ },
        }));
      },
    })
    @UseModule(Reader)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(seen.host).toEqual({ app: { environment: "staging", timezone: "Asia/Bangkok" } });
  });

  it("selects an adapter definition and lets use read other pre-init providers", async () => {
    const Adapter = createToken<ConfigAdapter>("config-adapter");
    const Region = createToken<string>("region");
    const { Reader, seen } = reader();
    const Loaded = adapterOf({ ENV: "staging" });
    @Module()
    @UseLayer(Region, "eu")
    @UseConfig({
      adapter: { token: Adapter, provider: { token: Adapter, use: new Loaded() } },
      *use() {
        const region = yield* serviceKey(Region);
        const config = yield* serviceKey(LoadedConfig);
        return config.merge(yield* serviceKey(ApplicationConfig), (env: Env) => ({
          app: { environment: `${env.ENV}-${region}` },
        }));
      },
    })
    @UseModule(Reader)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(seen.host).toEqual({ app: { environment: "staging-eu" } });
  });

  it("hands use the schema-decoded values", async () => {
    let values: unknown;
    @Module()
    @UseConfig({
      adapter: adapterOf({ PORT: "8080" }),
      schema: Schema.Struct({ PORT: Schema.NumberFromString }),
      *use() {
        values = (yield* serviceKey(LoadedConfig)).values;
        return {};
      },
    })
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(values).toEqual({ PORT: 8080 });
  });

  it("fails startup before use runs when the schema rejects the values", async () => {
    let used = false;
    const { Reader, seen } = reader();
    @Module()
    @UseConfig({
      adapter: adapterOf({ TZ: "Asia/Bangkok" }),
      schema: Schema.Struct({ ENV: Schema.String }),
      *use() {
        used = true;
        return {};
      },
    })
    @UseModule(Reader)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow();
    expect(used).toBe(false);
    expect(seen.host).toBeUndefined();
  });

  it("fails startup with the adapter's own error", async () => {
    class Failing extends ConfigAdapter {
      load() {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return Effect.fail(new Error("vault unreachable"));
      }
    }
    const { Reader, seen } = reader();
    @Module()
    @UseConfig({
      adapter: Failing,
      *use() {
        return {};
      },
    })
    @UseModule(Reader)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("vault unreachable");
    expect(seen.host).toBeUndefined();
  });

  it("validates the merged settings like any application settings", async () => {
    @Module()
    @UseConfig({
      adapter: adapterOf({ LOCALE: "not a locale" }),
      *use() {
        const config = yield* serviceKey(LoadedConfig);
        return config.merge(yield* serviceKey(ApplicationConfig), (env: Env) => ({
          app: { locale: env.LOCALE },
        }));
      },
    })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("app.locale");
  });

  it("keeps option defaults the mapped values leave out and replaces the ones they set", async () => {
    const { Reader, seen } = reader();
    @Module()
    @UseConfig({
      adapter: adapterOf({ REGION: "eu", RETRIES: undefined }),
      *use() {
        const config = yield* serviceKey(LoadedConfig);
        return config.merge(yield* serviceKey(ApplicationConfig), (env: Env) => ({
          "@app/use-config": { region: env.REGION },
          app: { logger: { format: "json" } },
        }));
      },
    })
    @UseModule(Reader)
    class Root {}
    await Effect.runPromise(
      createApplication(Root, {
        app: { name: "orders", logger: { level: "Debug", format: "pretty" } },
        "@app/use-config": { region: "us", retries: 3 },
      }),
    );
    expect(seen.host).toEqual({
      app: { name: "orders", logger: { level: "Debug", format: "json" } },
    });
    expect(seen.own).toEqual({ region: "eu", retries: 3 });
  });

  it("rejects a second declaration on one root and any non-root importer", async () => {
    const declaration = () => ({
      adapter: adapterOf({}),
      *use() {
        return {};
      },
    });
    @Module()
    @UseConfig(declaration())
    @UseConfig(declaration())
    class Twice {}
    await expect(Effect.runPromise(createApplication(Twice))).rejects.toThrow(
      "ConfigModule is unique: Twice uses it more than once",
    );
    @Module()
    @UseConfig(declaration())
    class Child {}
    @Module()
    @UseModule(Child)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "ConfigModule is root-only",
    );
  });
});
