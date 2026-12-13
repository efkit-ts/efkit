import { createApplication } from "@efkit/app";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { LifecycleStore } from "@efkit/core/contracts";
import { Effect, Logger } from "effect";
import { describe, expect, it } from "vitest";
import { CliModule } from "../src/infrastructure/cli/cli.module.js";
import { Greet } from "../src/modules/greeting/domain/events/greet.events.js";
import { GreetingMiddleware } from "../src/modules/greeting/presentation/middleware/greeting.middleware.js";

describe("example command runner and greeting middleware", () => {
  it("rejects a non-string greeting result as a type error", () => {
    const context = {
      input: new Greet("Ada"),
      result: 42,
      store: new LifecycleStore(),
      event: {
        specversion: "1.0" as const,
        id: "test",
        correlationid: "test",
        source: "cli",
        type: "com.efkit.cli.greet",
        time: "1970-01-01T00:00:00.000Z",
        subject: "greet",
        data: new Greet("Ada"),
      },
      module: undefined,
    };
    expect(() => new GreetingMiddleware().validateResult(context)).toThrow(TypeError);
  });

  it("logs the CLI command count across registrations and executes each command", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    const calls: string[] = [];
    class First {
      execute() {
        calls.push("first");
      }
    }
    class Second {
      execute() {
        calls.push("second");
      }
    }
    @Module({ visibility: "global" })
    @UseLayer(First, new First())
    @UseLayer(Second, new Second())
    @UseModule(CliModule.configure({ commands: [First] }))
    @UseModule(CliModule.configure({ commands: [Second] }))
    class Root {}
    await Effect.runPromise(
      createApplication(Root, { app: { logger: { level: "Debug" } } }).pipe(Effect.provide(logger)),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        level: "DEBUG",
        message: "CLI commands registered",
        annotations: expect.objectContaining({ commands: 2 }),
      }),
    );
    expect(calls).toEqual(["first", "second"]);
  });
});
