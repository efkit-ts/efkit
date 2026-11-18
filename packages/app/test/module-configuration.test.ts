import {
  ApplicationConfig,
  ConfigService,
  DIContainer,
  LoggingService,
  MetadataRegistry,
  Module,
  ModuleContext,
  UseModule,
  UseLayer,
} from "@effex/core";
import { LifecycleRunner } from "@effex/core/contracts";
import { Effect, Logger, References } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";
import type { ApplicationContext } from "@effex/core";

describe("module registration and fixed app services", () => {
  it("requires explicit module identity for roots and imports", async () => {
    class Unmarked {}
    @Module()
    class Root {}
    expect(() => UseModule(Unmarked)(Root)).toThrow("@Module()");
    await expect(Effect.runPromise(createApplication(Unmarked))).rejects.toThrow("@Module()");
  });

  it("exposes repeated registrations per importer and across the application during init", async () => {
    let initialized = 0;
    @Module()
    class Reusable {
      static configure(_options: readonly { label: string }[]) {
        return {};
      }
      init(context: ApplicationContext) {
        initialized++;
        const module = context.get(ModuleContext);
        expect(module.module).toBe(Reusable);
        expect(module.getRegistrations()).toHaveLength(3);
        expect(
          [...module.getRegistrationScopes().values()]
            .map((uses) => uses.length)
            .sort((left, right) => left - right),
        ).toEqual([1, 2]);
      }
    }
    @Module()
    @UseModule(Reusable, { label: "one" })
    @UseModule(Reusable, { label: "two" })
    class First {}
    @Module()
    @UseModule(Reusable, { label: "three" })
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    expect(initialized).toBe(1);
  });

  it("lets a module explicitly reject duplicate registrations in an importing scope", async () => {
    @Module()
    class Single {
      init(context: ApplicationContext) {
        for (const uses of context.get(ModuleContext).getRegistrationScopes().values()) {
          if (uses.length > 1) {
            throw new Error("Single is registered more than once in an importing scope");
          }
        }
      }
    }
    @Module()
    @UseModule(Single)
    @UseModule(Single)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("more than once");
  });

  it("lets a module independently reject repeated registration across different importers", async () => {
    @Module()
    class ApplicationSingleton {
      init(context: ApplicationContext) {
        const module = context.get(ModuleContext);
        for (const uses of module.getRegistrationScopes().values()) {
          expect(uses).toHaveLength(1);
        }
        if (module.getRegistrations().length > 1) {
          throw new Error("Only one registration is supported in this application");
        }
      }
    }
    @Module()
    @UseModule(ApplicationSingleton)
    class First {}
    @Module()
    @UseModule(ApplicationSingleton)
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Only one registration",
    );
  });

  it("keeps global module config equal to the caller settings without promoting options", async () => {
    const seen: unknown[] = [];
    @Module({ visibility: "global" })
    class Global {
      static configure(_options: readonly { own: string }[]) {
        return {};
      }
      init(context: ApplicationContext) {
        seen.push(context.get(ConfigService).module, context.get(ApplicationConfig));
      }
    }
    @Module()
    @UseModule(Global, { own: "not-an-app-setting" })
    class Root {}
    await Effect.runPromise(createApplication(Root, { config: { caller: true } }));
    expect(seen).toEqual([[{ caller: true }], { caller: true }]);
  });

  it.each([
    DIContainer,
    ConfigService,
    ConfigService.key,
    LoggingService,
    LoggingService.key,
    LifecycleRunner,
    MetadataRegistry,
    ModuleContext,
    References.CurrentLoggers,
  ])("rejects static and dynamic replacement of fixed app service %s", async (token) => {
    @Module()
    @UseLayer({ token, useValue: undefined })
    class StaticRoot {}
    await expect(Effect.runPromise(createApplication(StaticRoot))).rejects.toThrow("read-only");
    @Module()
    class DynamicRoot {
      init(context: ApplicationContext) {
        return context.get(DIContainer).register({ token, useValue: undefined, replace: true });
      }
    }
    await expect(Effect.runPromise(createApplication(DynamicRoot))).rejects.toThrow("read-only");
  });

  it("swaps logging providers without replacing the service or changing caller config", async () => {
    const first: unknown[] = [],
      second: unknown[] = [];
    @Module()
    class Root {
      init(context: ApplicationContext) {
        const logging = context.get(LoggingService);
        logging.swapProvider(Logger.make(({ message }) => first.push(message)));
        logging.info("first");
        logging.swapProvider(Logger.make(({ message }) => second.push(message)));
        logging.info("second");
        expect(context.get(LoggingService)).toBe(logging);
        expect(context.get(ApplicationConfig)).toEqual({ name: "caller" });
      }
    }
    await Effect.runPromise(createApplication(Root, { config: { name: "caller" } }));
    expect(first).toEqual([["first"]]);
    expect(second).toEqual([["second"], ["Application initialized"]]);
  });
});
