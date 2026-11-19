import { bootstrap } from "@effex/app/host";
import { Module, ProviderModule, UseModule } from "@effex/core";
import { Effect, Logger, References } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventBus, EventModule, Middleware, On, OnStage, UseMiddleware } from "../src/index.js";
import type { EventContext } from "../src/index.js";

describe("event hook timing names", () => {
  beforeEach(() => vi.stubEnv("EFFEX_TRACE_TIMING", "1"));
  afterEach(() => vi.unstubAllEnvs());

  it("logs registered method names through bound factory handlers and inherited middleware", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    class Query {
      readonly secret = "private input";
    }
    @Middleware()
    class BaseAudit {
      @OnStage("guard")
      check() {}
    }
    @Middleware()
    class Audit extends BaseAudit {
      @OnStage("response")
      finish(context: EventContext) {
        expect(context.result).toBe("private result");
      }
    }
    @On(Query)
    class Handler {
      handle() {
        return "unused";
      }
    }
    @Module()
    @UseMiddleware(Audit)
    @UseModule(ProviderModule, {
      provide: [{ token: Handler, useValue: { handle: async () => "private result" } }],
    })
    @UseModule(EventModule, {
      handlers: [Handler],
      lifecycle: { before: ["guard"], after: ["response"] },
    })
    class Root {}
    const app = await bootstrap(Root, { config: { logger: { level: "None" } } });
    try {
      await Effect.runPromise(
        app
          .get(EventBus)
          .dispatchEffect(new Query())
          .pipe(Effect.provide(logger), Effect.provideService(References.MinimumLogLevel, "Debug")),
      );
      const hooks = records.filter((record) => record.message === "Lifecycle hook completed");
      expect(hooks.map((record) => record.annotations)).toEqual([
        expect.objectContaining({ stage: "guard", hook: "Audit.check", hookIndex: 1 }),
        expect.objectContaining({ stage: "handle", hook: "Handler.handle", hookIndex: 1 }),
        expect.objectContaining({ stage: "response", hook: "Audit.finish", hookIndex: 1 }),
      ]);
      for (const hook of hooks) {
        expect(hook.annotations.durationMs).toEqual(expect.any(Number));
      }
      expect(JSON.stringify(records)).not.toMatch(/private input|private result/);
    } finally {
      await app.shutdown();
    }
  });
});
