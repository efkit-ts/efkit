import { Context, Effect, References } from "effect";
import { describe, expect, it } from "vitest";
import { ConfigService } from "../src/index.js";

describe("read-only caller configuration", () => {
  it("preserves arbitrary caller properties without validation or inserted defaults", async () => {
    const config = await Effect.runPromise(ConfigService.make({ custom: "value", count: -1 }));
    expect(config.getAppConfig()).toEqual({ custom: "value", count: -1 });
    expect(config).not.toHaveProperty("setAppConfig");
    expect(config).not.toHaveProperty("extendAppConfig");
  });
  it("deeply snapshots plain caller data and keeps the service fixed", async () => {
    const input = { name: "worker", nested: { enabled: true } };
    const config = await Effect.runPromise(ConfigService.make(input));
    input.nested.enabled = false;
    expect(config.app.nested).toEqual({ enabled: true });
    expect(Object.isFrozen(config.app.nested)).toBe(true);
    expect(Reflect.set(config, "snapshot", {})).toBe(false);
  });
  it("uses only logger.level for the Effect minimum log level", async () => {
    const input = { logger: { level: "Debug" as const, includeTimestamp: true }, logLevel: "None" };
    const config = await Effect.runPromise(ConfigService.make(input));
    input.logger.includeTimestamp = false;
    expect(config.app.logger).toEqual({ level: "Debug", includeTimestamp: true });
    expect(Object.isFrozen(config.app.logger)).toBe(true);
    expect(Context.get(config.context(), References.MinimumLogLevel)).toBe("Debug");

    const legacy = await Effect.runPromise(ConfigService.make({ logLevel: "None" }));
    expect(Context.getOrUndefined(legacy.context(), References.MinimumLogLevel)).toBeUndefined();
  });
  it("keeps local registration options separate and globals read the same app snapshot", async () => {
    const root = await Effect.runPromise(ConfigService.make({ name: "worker" }));
    expect(root.forModule([{ label: "first" }, { label: "second" }]).module).toEqual([
      { label: "first" },
      { label: "second" },
    ]);
    expect(root.forModule([], true).module).toEqual([{ name: "worker" }]);
    expect(() => root.forModule(undefined).module).toThrow("ambiguous");
    expect(root.app).toEqual({ name: "worker" });
  });
});
