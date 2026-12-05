import type { ApplicationContext } from "@efkit/core";
import type { LazyOptions } from "@efkit/core/contracts";
import { ConfigService, Module, UseModule } from "@efkit/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";

describe("bootstrap-only app settings", () => {
  it("does not insert application values when bootstrap omits config", async () => {
    let settings: unknown;
    @Module()
    class Root {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        settings = context.get(ConfigService).app;
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(settings).toEqual({});
  });

  it("snapshots caller config before execution and does not merge module options into it", async () => {
    const seen: unknown[] = [];
    @Module()
    class Child {
      static configure(options: LazyOptions<{ label: string }>) {
        return { module: Child, options };
      }
      onStartupStart(_config: unknown, context: ApplicationContext) {
        const config = context.get(ConfigService);
        seen.push(config.app, config.module);
      }
    }
    @Module()
    @UseModule(Child.configure({ label: "module" }))
    class Root {}
    const input = { feature: { enabled: true } };
    const program = createApplication(Root, { config: input });
    input.feature.enabled = false;
    await Effect.runPromise(program);
    expect(seen).toEqual([{ feature: { enabled: true } }, [{ label: "module" }]]);
  });

  it("snapshots root module options before execution without cloning nested values", async () => {
    const nested = { live: true };
    const options = { label: "before", nested };
    let seen: unknown;
    @Module()
    class Root {
      static configure(input: LazyOptions<typeof options>) {
        return { module: Root, options: input };
      }
      onStartupInit(config: import("@efkit/core").ModuleConfig<typeof options>) {
        seen = config.registrations[0]?.options;
      }
    }
    const program = createApplication(Root, { module: options });
    options.label = "after";
    await Effect.runPromise(program);
    expect(seen).toEqual({ label: "before", nested });
    expect((seen as typeof options).nested).toBe(nested);
  });

  it("rejects removed config-schema/validator options instead of silently accepting them", () => {
    @Module()
    class Root {}
    // @ts-expect-error Schema machinery has been removed.
    expect(() => createApplication(Root, { configSchema: {} })).toThrow(
      "Unknown application option",
    );
    // @ts-expect-error Validator machinery has been removed.
    expect(() => createApplication(Root, { validator: {} })).toThrow("Unknown application option");
  });
});
