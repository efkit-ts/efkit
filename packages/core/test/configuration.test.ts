import { Context, Effect, Logger, References } from "effect";
import { describe, expect, it } from "vitest";
import { ApplicationConfig, ConfigService, Module } from "../src/index.js";

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@acme/settings-corp": { readonly enabled?: boolean };
    readonly "@other/settings-corp": { readonly retries?: number };
  }
}

@Module({ namespace: "acme", name: "settings-corp" })
class Corp {}

describe("read-only caller settings", () => {
  it("exposes host settings to every reader and inserts no defaults", async () => {
    const config = await Effect.runPromise(
      ConfigService.make({ app: { name: "worker", environment: "test" } }),
    );
    expect(config.getAppConfig()).toEqual({ app: { name: "worker", environment: "test" } });
    expect(config).not.toHaveProperty("setAppConfig");
    expect(config).not.toHaveProperty("extendAppConfig");
    expect((await Effect.runPromise(ConfigService.make({}))).getAppConfig()).toEqual({});
  });

  it("deeply snapshots plain caller data and keeps the service fixed", async () => {
    const input = { app: { name: "worker", logger: { level: "Debug" as const } } };
    const config = await Effect.runPromise(ConfigService.make(input));
    Reflect.set(input.app, "name", "changed");
    expect(config.app).toEqual({ app: { name: "worker", logger: { level: "Debug" } } });
    expect(Object.isFrozen(config.app.app)).toBe(true);
    expect(Object.isFrozen(config.app.app?.logger)).toBe(true);
    expect(Reflect.set(config, "snapshot", {})).toBe(false);
  });

  it("uses only app.logger.level for the Effect minimum log level", async () => {
    const config = await Effect.runPromise(
      ConfigService.make({ app: { logger: { level: "Debug" } } }),
    );
    expect(Context.get(config.context(), References.MinimumLogLevel)).toBe("Debug");
    const quiet = await Effect.runPromise(ConfigService.make({}));
    expect(Context.getOrUndefined(quiet.context(), References.MinimumLogLevel)).toBeUndefined();
  });

  it("selects Effect's console logger from app.logger.format", async () => {
    const json = await Effect.runPromise(
      ConfigService.make({ app: { logger: { format: "json" } } }),
    );
    const loggers = Context.get(json.context(), References.CurrentLoggers);
    expect([...loggers]).toEqual([Logger.consoleJson]);
    const pretty = await Effect.runPromise(
      ConfigService.make({ app: { logger: { format: "pretty" } } }),
    );
    expect(Context.get(pretty.context(), References.CurrentLoggers).size).toBe(1);
    const unformatted = await Effect.runPromise(ConfigService.make({}));
    expect(
      Context.getOrUndefined(unformatted.context(), References.CurrentLoggers),
    ).toBeUndefined();
    await expect(
      Effect.runPromise(ConfigService.make({ app: { logger: { format: "xml" } } } as never)),
    ).rejects.toThrow('app.logger.format must be "pretty", "json" or "logfmt"');
  });

  it("accepts app.locale as a language subtag or a language-region tag and keeps it as given", async () => {
    for (const locale of ["en", "EN", "eng", "en-US", "en-us", "pt-BR", "es-419"]) {
      const config = await Effect.runPromise(ConfigService.make({ app: { locale } }));
      expect(config.snapshot.app?.locale).toBe(locale);
      expect(Context.get(config.context(), ApplicationConfig)).toEqual({ app: { locale } });
    }
    for (const locale of ["", "e", "enUS", "en_US", "en-US-x-twain", "en-", "123", 1, null]) {
      const rejected = await Effect.runPromise(
        ConfigService.make({ app: { locale } } as never),
      ).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(rejected).toBeInstanceOf(TypeError);
      expect((rejected as Error).message).toBe(
        'app.locale must be a language subtag ("en") or a language-region tag ("en-US")',
      );
    }
    const absent = await Effect.runPromise(ConfigService.make({ app: { name: "worker" } }));
    expect(absent.snapshot.app).toEqual({ name: "worker" });
  });

  it("keeps local registration options separate", async () => {
    const root = await Effect.runPromise(ConfigService.make({ app: { name: "worker" } }));
    expect(root.forModule([{ label: "first" }, { label: "second" }], undefined).module).toEqual([
      { label: "first" },
      { label: "second" },
    ]);
    expect(() => root.forModule(undefined, undefined).module).toThrow("ambiguous");
    expect(root.app).toEqual({ app: { name: "worker" } });
  });

  it("gives a module only its own settings and keeps the complete snapshot at the host", async () => {
    const values = {
      app: { name: "worker" },
      "@acme/settings-corp": { enabled: true },
      "@other/settings-corp": { retries: 3 },
    };
    const root = await Effect.runPromise(ConfigService.make(values));
    const corp = root.forModule([], {
      module: Corp,
      key: "@acme/settings-corp",
      value: values["@acme/settings-corp"],
    });
    expect(corp.getModuleSetting("@acme/settings-corp")).toEqual({ enabled: true });
    expect(corp.hasModuleSetting("@acme/settings-corp")).toBe(true);
    expect(corp.snapshot).toEqual({ app: { name: "worker" } });
    expect(Context.get(corp.context(), ApplicationConfig)).toEqual({ app: { name: "worker" } });
    expect(Context.get(root.context(), ApplicationConfig)).toEqual(values);
    for (const key of ["@other/settings-corp", "app", "settings-efkit"]) {
      expect(() => corp.hasModuleSetting(key as never)).toThrow(
        `Corp cannot read module setting "${key}"`,
      );
      expect(() => corp.getModuleSetting(key as never)).toThrow(TypeError);
    }
    expect(() => root.hasModuleSetting("@acme/settings-corp" as never)).toThrow(
      "not readable outside a module",
    );
    const unidentified = root.forModule([], { module: Corp, key: undefined, value: undefined });
    expect(() => unidentified.hasModuleSetting("@acme/settings-corp" as never)).toThrow(
      "Corp has no module identity",
    );
    const omitted = root.forModule([], {
      module: Corp,
      key: "@acme/settings-corp",
      value: undefined,
    });
    expect(omitted.hasModuleSetting("@acme/settings-corp")).toBe(false);
    expect(() => omitted.getModuleSetting("@acme/settings-corp")).toThrow(
      'Module setting "@acme/settings-corp" is not set for Corp',
    );
    expect(
      root
        .forModule([], { module: Corp, key: "@acme/settings-corp", value: {} })
        .hasModuleSetting("@acme/settings-corp"),
    ).toBe(true);
    const shared = root.forModule(undefined, "ambiguous");
    expect(() => shared.hasModuleSetting("@acme/settings-corp" as never)).toThrow(
      "ambiguous for a shared provider",
    );
  });
});
