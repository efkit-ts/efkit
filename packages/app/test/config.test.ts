import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { ConfigService, Module, UseModule } from "@effex/core";
import { createApplication } from "../src/index.js";
import type { ApplicationContext } from "@effex/core";

describe("bootstrap-only app settings", () => {
  it("does not insert application values when bootstrap omits config", async () => {
    let settings: unknown;
    @Module()
    class Root {
      init(context: ApplicationContext) {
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
      static configure(_options: readonly { label: string }[]) {
        return {};
      }
      init(context: ApplicationContext) {
        const config = context.get(ConfigService);
        seen.push(config.app, config.module);
      }
    }
    @Module()
    @UseModule(Child, { label: "module" })
    class Root {}
    const input = { feature: { enabled: true } };
    const program = createApplication(Root, { config: input });
    input.feature.enabled = false;
    await Effect.runPromise(program);
    expect(seen).toEqual([{ feature: { enabled: true } }, [{ label: "module" }]]);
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
