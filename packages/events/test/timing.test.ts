import { bootstrap } from "@effex/app/host";
import { Module, ProviderModule, UseModule } from "@effex/core";
import { Effect, Logger, References } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EventBus,
  EventModule,
  Middleware,
  On,
  OnError,
  OnStage,
  UseMiddleware,
} from "../src/index.js";
import type { EventContext, EventLifecycle } from "../src/index.js";

describe("event hook timing names", () => {
  beforeEach(() => vi.stubEnv("EFFEX_TRACE_TIMING", "1"));
  afterEach(() => vi.unstubAllEnvs());

  it("times prepared dispatches and error events with parent correlation and cleanup outcomes", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    const failure = new Error("private failure");
    @On("fail")
    class Handler {
      handle() {
        return Effect.fail(failure);
      }
    }
    @OnError()
    class Report {
      handle() {}
    }
    @Module()
    @UseModule(EventModule, { handlers: [Handler, Report] })
    class Root {}
    const app = await bootstrap(Root);
    const logged = <A, E>(effect: Effect.Effect<A, E>) =>
      Effect.runPromiseExit(
        effect.pipe(
          Effect.provide(logger),
          Effect.provideService(References.MinimumLogLevel, "Debug"),
        ),
      );
    try {
      await logged(app.get(EventBus).dispatchEffect("fail"));
      const totals = records.filter(
        (record) =>
          record.message === "Event total completed" || record.message === "Event total failed",
      );
      expect(totals.map(({ annotations }) => annotations.eventKind)).toEqual(["error", "event"]);
      expect(totals[0]?.annotations.parentEventId).toBe(totals[1]?.annotations.eventId);
      for (const total of totals) {
        expect(total.annotations.durationMs).toEqual(expect.any(Number));
        expect(
          records.some(
            (record) =>
              record.annotations.eventId === total.annotations.eventId &&
              record.annotations.step === "event.cleanup",
          ),
        ).toBe(true);
      }
      records.length = 0;
      const dispatch = app.get(EventBus).prepareMessageDispatch([Handler], { source: "custom" });
      await logged(dispatch("fail", (store) => ({ input: "fail", store, result: undefined })));
      expect(
        records.some(
          (record) =>
            record.message === "Event total failed" && record.annotations.source === "custom",
        ),
      ).toBe(true);
      expect(
        records.some(
          (record) =>
            record.annotations.step === "event.filter" &&
            typeof record.annotations.durationMs === "number",
        ),
      ).toBe(true);
      expect(JSON.stringify(records)).not.toContain("private failure");
    } finally {
      await app.shutdown();
    }
  });

  it("logs registered method names through bound factory handlers and inherited middleware", async () => {
    const Lifecycle = { before: ["guard"], after: ["response"] } as const satisfies EventLifecycle;
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    class Query {
      readonly secret = "private input";
    }
    @Middleware()
    class BaseAudit {
      @OnStage(Lifecycle, "guard")
      check() {}
    }
    @Middleware()
    class Audit extends BaseAudit {
      @OnStage(Lifecycle, "response")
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
      lifecycle: Lifecycle,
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
