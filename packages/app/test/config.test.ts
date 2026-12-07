import type {
  ApplicationContext,
  ApplicationHookContext,
  ModuleConfig,
  ModuleContext,
  ModuleLifecycle,
} from "@efkit/core";
import type { LazyOptions } from "@efkit/core/contracts";
import {
  ApplicationConfig,
  ConfigService,
  invoke,
  Module,
  SettingsService,
  UseModule,
  serviceKey,
} from "@efkit/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createApplicationHost } from "../src/host.js";
import { createApplication } from "../src/index.js";
import { serviceFacts } from "./support/service-facts.js";

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@app/settings-feature": { readonly label?: string };
    readonly "@app/settings-sibling": { readonly count?: number };
  }
}

interface Options {
  readonly value: string;
}

const host = { app: { name: "orders", environment: "test" } };
const full = (label?: string) => ({
  ...host,
  "@app/settings-feature": label === undefined ? {} : { label },
  "@app/settings-sibling": { count: 2 },
});

describe("application settings", () => {
  it("snapshots direct settings before execution and keeps registration options separate", async () => {
    const seen: unknown[] = [];
    @Module({ namespace: "app", name: "settings-feature" })
    class Feature implements ModuleLifecycle<Options> {
      static configure(options: LazyOptions<Options>) {
        return { module: Feature, options };
      }
      onStartupStart(module: ModuleContext<Options>, context: ApplicationHookContext) {
        const config = context.get(ConfigService);
        seen.push(
          config.app,
          config.module,
          module.getModuleSetting("@app/settings-feature"),
          module.uses.map(({ options }) => options),
        );
      }
    }
    @Module()
    @UseModule(Feature.configure({ value: "first" }))
    @UseModule(Feature.configure({ value: "second" }))
    class Root {}
    const input = { ...full("before"), app: { ...host.app } };
    const program = createApplication(Root, input);
    input["@app/settings-feature"].label = "after";
    input.app.name = "changed";
    await Effect.runPromise(program);
    expect(seen).toEqual([
      host,
      [{ value: "first" }, { value: "second" }],
      { label: "before" },
      [{ value: "first" }, { value: "second" }],
    ]);
  });

  it("shows a module host settings and its own value, never a sibling's", async () => {
    const seen: unknown[] = [];
    @Module({ namespace: "app", name: "settings-feature" })
    class Feature {
      onStartupStart(_module: unknown, context: ApplicationHookContext) {
        const config = context.get(SettingsService);
        seen.push(
          context.config,
          config.app,
          context.get(ApplicationConfig),
          config.getModuleSetting("@app/settings-feature"),
        );
        expect(() => config.getModuleSetting("@app/settings-sibling" as never)).toThrow(TypeError);
        expect(() => config.hasModuleSetting("@app/settings-sibling" as never)).toThrow(TypeError);
      }
    }
    @Module({ namespace: "app", name: "settings-sibling" })
    class Sibling {
      onStartupStart(module: ModuleContext, context: ApplicationContext) {
        seen.push(
          module.hasModuleSetting("@app/settings-sibling"),
          module.getModuleSetting("@app/settings-sibling"),
        );
        expect(() =>
          context.get(SettingsService).getModuleSetting("@app/settings-feature" as never),
        ).toThrow('Sibling cannot read module setting "@app/settings-feature"');
      }
    }
    @Module()
    class Unidentified {
      onStartupStart(module: ModuleContext) {
        expect(() => module.hasModuleSetting("@app/settings-feature")).toThrow(
          "Unidentified has no module identity",
        );
      }
    }
    @Module()
    @UseModule(Feature)
    @UseModule(Sibling)
    @UseModule(Unidentified)
    class Root {}
    await Effect.runPromise(createApplication(Root, full("mine")));
    expect(seen).toEqual([host, host, host, { label: "mine" }, true, { count: 2 }]);
  });

  it("keeps the complete snapshot for native code at the host boundary", async () => {
    @Module()
    class Root {}
    const app = createApplicationHost(Root, full("host"));
    await app.start();
    try {
      expect(app.get(ApplicationConfig)).toEqual(full("host"));
      expect(
        await Effect.runPromise(
          app.provide(
            Effect.gen(function* () {
              return yield* ApplicationConfig;
            }),
          ),
        ),
      ).toEqual(full("host"));
    } finally {
      await app.shutdown();
    }
  });

  it("loads settings from an Effect inside the application", async () => {
    let seen: unknown;
    @Module({ namespace: "app", name: "settings-feature" })
    class Feature {
      onStartupStart(module: ModuleContext, context: ApplicationContext) {
        seen = [context.config, module.getModuleSetting("@app/settings-feature")];
      }
    }
    @Module()
    @UseModule(Feature)
    class Root {}
    let loads = 0;
    const program = createApplication(
      Root,
      Effect.sync(() => {
        loads++;
        return { app: { name: `run-${loads}` }, "@app/settings-feature": { label: "effect" } };
      }),
    );
    expect(loads).toBe(0);
    await Effect.runPromise(program);
    expect(loads).toBe(1);
    expect(seen).toEqual([{ app: { name: "run-1" } }, { label: "effect" }]);
  });

  it("inherits the ambient snapshot when omitted and replaces it when supplied", async () => {
    const seen: unknown[] = [];
    @Module({ namespace: "app", name: "settings-feature" })
    class Feature {
      onStartupStart(module: ModuleContext, context: ApplicationContext) {
        seen.push(
          context.config,
          module.hasModuleSetting("@app/settings-feature")
            ? module.getModuleSetting("@app/settings-feature")
            : "absent",
        );
      }
    }
    @Module()
    @UseModule(Feature)
    class Root {}
    await Effect.runPromise(
      createApplication(Root).pipe(Effect.provideService(ApplicationConfig, full("ambient"))),
    );
    await Effect.runPromise(
      createApplication(Root, { app: { name: "explicit" } }).pipe(
        Effect.provideService(ApplicationConfig, full("ambient")),
      ),
    );
    expect(seen).toEqual([host, { label: "ambient" }, { app: { name: "explicit" } }, "absent"]);
  });

  it("distinguishes an omitted module setting from an empty object", async () => {
    const seen: unknown[] = [];
    @Module({ namespace: "app", name: "settings-feature" })
    class Feature {
      onStartupStart(module: ModuleContext, context: ApplicationContext) {
        const config = context.get(SettingsService);
        seen.push(
          module.hasModuleSetting("@app/settings-feature"),
          config.hasModuleSetting("@app/settings-feature"),
        );
        if (module.hasModuleSetting("@app/settings-feature")) {
          seen.push(module.getModuleSetting("@app/settings-feature"));
          return;
        }
        expect(() => module.getModuleSetting("@app/settings-feature")).toThrow(
          new TypeError(
            'Module setting "@app/settings-feature" is not set for Feature; supply it in the application options or check hasModuleSetting',
          ),
        );
      }
    }
    @Module()
    @UseModule(Feature)
    class Root {}
    await Effect.runPromise(createApplication(Root, { app: { name: "orders" } }));
    await Effect.runPromise(createApplication(Root, full()));
    await Effect.runPromise(createApplication(Root, full("set")));
    expect(seen).toEqual([false, false, true, true, {}, true, true, { label: "set" }]);
  });

  it("rejects replaced wrapper options and unknown keys", () => {
    @Module()
    class Root {}
    for (const key of ["config", "module", "cli", "configSchema", "validator"]) {
      expect(() => createApplication(Root, { [key]: {} } as never)).toThrow(
        `Unknown application option: ${key}`,
      );
    }
    // @ts-expect-error Imports belong to the module declaration.
    expect(() => createApplication(Root, { modules: [] })).toThrow("@UseModule()");
    // @ts-expect-error Host settings live under `app`.
    void (() => createApplication(Root, { config: {} }));
    // @ts-expect-error Registration options belong to @UseModule.
    void (() => createApplication(Root, { module: {} }));
    // @ts-expect-error The CLI flag is `app.cli.enable`.
    void (() => createApplication(Root, { cli: true }));
    // @ts-expect-error Every settings key is declared by its package.
    void (() => createApplication(Root, { settingsUndeclared: true }));
    // @ts-expect-error Host settings are closed too.
    void (() => createApplication(Root, { app: { settingsUndeclared: true } }));
  });

  it("does not let a class two modules hand down read either owner's setting", async () => {
    class Shared {
      *read() {
        return (yield* serviceKey(SettingsService, this)).hasModuleSetting("@app/settings-feature");
      }
    }
    serviceFacts(Shared, SettingsService);
    @Module()
    class Capabilities implements ModuleLifecycle<{ handler: unknown }> {
      static configure(options: LazyOptions<{ handler: unknown }>) {
        return { module: Capabilities, options };
      }
      onStartupInit(config: ModuleConfig<{ handler: unknown }>, context: ApplicationHookContext) {
        for (const registration of config.registrations) {
          context.useLayer(registration.options?.handler as never, registration);
        }
      }
    }
    @Module({ namespace: "app", name: "settings-feature" })
    @UseModule(Capabilities.configure({ handler: Shared }))
    class First {}
    @Module({ namespace: "app", name: "settings-sibling" })
    @UseModule(Capabilities.configure({ handler: Shared }))
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {
      onApplicationExecute(_module: unknown, context: ApplicationContext) {
        return invoke(() => context.get(Shared).read());
      }
    }
    await expect(Effect.runPromise(createApplication(Root, full("shared")))).rejects.toThrow(
      "Current module configuration is ambiguous for a shared provider",
    );
  });
});
