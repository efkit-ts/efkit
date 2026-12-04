import { createModuleApplication } from "@efkit/app";
import { Module, UseLayer, createToken } from "@efkit/core";
import { LoggerModule, UseLogger } from "@efkit/logger";
import { Cause, Effect, Logger, References } from "effect";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { makePinoLogger, pinoAdapter } from "../src/index.js";

function capture(level = "trace") {
  const entries: Record<string, unknown>[] = [];
  const logger = pino({ level, base: null }, { write: (line) => entries.push(JSON.parse(line)) });
  return { entries, logger };
}

describe("Pino logger adapter", () => {
  it("maps Effect severities to Pino and respects both log filters", async () => {
    const { entries, logger } = capture();
    const program = Effect.gen(function* () {
      yield* Effect.logTrace("trace");
      yield* Effect.logDebug("debug");
      yield* Effect.logInfo("info");
      yield* Effect.logWarning("warn");
      yield* Effect.logError("error");
      yield* Effect.logFatal("fatal");
    });
    await Effect.runPromise(
      program.pipe(
        Effect.provide(Logger.layer([makePinoLogger(logger)])),
        Effect.provideService(References.MinimumLogLevel, "Trace"),
      ),
    );
    expect(entries.map(({ level, msg }) => [level, msg])).toEqual([
      [10, "trace"],
      [20, "debug"],
      [30, "info"],
      [40, "warn"],
      [50, "error"],
      [60, "fatal"],
    ]);

    const filtered = capture("warn");
    await Effect.runPromise(
      program.pipe(
        Effect.provide(Logger.layer([makePinoLogger(filtered.logger)])),
        Effect.provideService(References.MinimumLogLevel, "Info"),
      ),
    );
    expect(filtered.entries.map(({ msg }) => msg)).toEqual(["warn", "error", "fatal"]);

    const effectFiltered = capture();
    await Effect.runPromise(
      program.pipe(
        Effect.provide(Logger.layer([makePinoLogger(effectFiltered.logger)])),
        Effect.provideService(References.MinimumLogLevel, "Warn"),
      ),
    );
    expect(effectFiltered.entries.map(({ msg }) => msg)).toEqual(["warn", "error", "fatal"]);
  });

  it("preserves structured messages, annotations, spans and causes", async () => {
    const { entries, logger } = capture();
    await Effect.runPromise(
      Effect.logError({ event: "failed" }, 42, Cause.fail("failure")).pipe(
        Effect.annotateLogs({ requestId: "123" }),
        Effect.withLogSpan("request"),
        Effect.provide(LoggerModule.layer({ logger: makePinoLogger(logger) })),
      ),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 50,
      message: [{ event: "failed" }, 42],
      annotations: { requestId: "123" },
      spans: { request: expect.any(Number) },
      fiberId: expect.stringMatching(/^#\d+$/),
      effectTimestamp: expect.any(String),
      cause: expect.stringContaining("failure"),
    });
  });

  it("installs a pino adapter definition using an injected logger", async () => {
    const { entries, logger } = capture();
    const Pino = createToken<typeof logger>("pino");
    const adapter = pinoAdapter({
      inject: [Pino],
      useFactory: (instance) => ({ logger: instance }),
    });
    @Module()
    @UseLayer(Pino, logger)
    @UseLogger({ adapter })
    class Root {
      onStartupStart() {
        return Effect.logInfo("ready");
      }
    }
    await Effect.runPromise(Effect.scoped(createModuleApplication(Root)));
    expect(entries.map(({ msg }) => msg)).toEqual(["ready", "Application initialized"]);
  });
});
