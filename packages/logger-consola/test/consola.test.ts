import type { LogObject } from "consola";
import { createModuleApplication } from "@effex/app";
import { Module } from "@effex/core";
import { LoggerModule, UseLogger } from "@effex/logger";
import { consola } from "consola";
import { Cause, Effect, Logger, References } from "effect";
import { describe, expect, it } from "vitest";
import { consolaAdapter, makeConsolaLogger } from "../src/index.js";

function capture(level = 5) {
  const entries: LogObject[] = [];
  const logger = consola.create({ level, reporters: [{ log: (entry) => entries.push(entry) }] });
  return { entries, logger };
}

describe("Consola logger adapter", () => {
  it("maps severities and respects Effect and Consola filters", async () => {
    const program = Effect.gen(function* () {
      yield* Effect.logTrace("trace");
      yield* Effect.logDebug("debug");
      yield* Effect.logInfo("info");
      yield* Effect.logWarning("warn");
      yield* Effect.logError("error");
      yield* Effect.logFatal("fatal");
    });
    const all = capture();
    await Effect.runPromise(
      program.pipe(
        Effect.provide(Logger.layer([makeConsolaLogger(all.logger)])),
        Effect.provideService(References.MinimumLogLevel, "Trace"),
      ),
    );
    expect(all.entries.map(({ type, args }) => [type, args])).toEqual([
      ["trace", ["trace"]],
      ["debug", ["debug"]],
      ["info", ["info"]],
      ["warn", ["warn"]],
      ["error", ["error"]],
      ["fatal", ["fatal"]],
    ]);

    const filtered = capture(1);
    await Effect.runPromise(
      program.pipe(
        Effect.provide(Logger.layer([makeConsolaLogger(filtered.logger)])),
        Effect.provideService(References.MinimumLogLevel, "Info"),
      ),
    );
    expect(filtered.entries.map(({ type }) => type)).toEqual(["warn", "error", "fatal"]);
    const effectFiltered = capture();
    await Effect.runPromise(
      program.pipe(
        Effect.provide(Logger.layer([makeConsolaLogger(effectFiltered.logger)])),
        Effect.provideService(References.MinimumLogLevel, "Warn"),
      ),
    );
    expect(effectFiltered.entries.map(({ type }) => type)).toEqual(["warn", "error", "fatal"]);
  });

  it("preserves structured details through LoggerModule", async () => {
    const { entries, logger } = capture();
    await Effect.runPromise(
      Effect.logError({ event: "failed" }, Cause.fail("failure")).pipe(
        Effect.annotateLogs({ requestId: "123" }),
        Effect.withLogSpan("request"),
        Effect.provide(LoggerModule.layer({ logger: makeConsolaLogger(logger) })),
      ),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.args).toEqual([
      { event: "failed" },
      {
        annotations: { requestId: "123" },
        spans: { request: expect.any(Number) },
        cause: expect.stringContaining("failure"),
      },
    ]);
  });

  it("installs a consola adapter definition", async () => {
    const { entries, logger } = capture();
    @Module()
    @UseLogger({ adapter: consolaAdapter({ logger }) })
    class Root {
      onStartupStart() {
        return Effect.logInfo("ready");
      }
    }
    await Effect.runPromise(Effect.scoped(createModuleApplication(Root)));
    expect(entries.map(({ args }) => args[0])).toEqual(["ready", "Application initialized"]);
    expect(entries[0]?.args[1]).toMatchObject({
      annotations: { lifecycle: "startup", stage: "moduleStart" },
    });
  });
});
