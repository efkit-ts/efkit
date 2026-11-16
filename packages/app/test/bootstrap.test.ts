import { ConfigService, Module, UseModule, UseProvider } from "@effex/core";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";

describe("complete decorated application programs", () => {
  it("runs plain capability handlers after readiness and owns cleanup without an outer scope", async () => {
    const calls: string[] = [];
    class Handler {
      handle() {
        calls.push("handler");
      }
    }
    @Module()
    @UseProvider(Handler)
    class Capability {
      static configure() {
        return {
          executions: [{ inject: [Handler], execute: (handler: Handler) => handler.handle() }],
        };
      }
      init() {
        calls.push("init");
      }
      start() {
        calls.push("start");
      }
      ready() {
        calls.push("ready");
      }
      stop() {
        calls.push("stop");
      }
      drain() {
        calls.push("drain");
      }
      dispose() {
        calls.push("dispose");
      }
    }
    @Module()
    @UseModule(Capability)
    class AppModule {
      run() {
        throw new Error("Modules are not executable applications");
      }
    }
    const program = createApplication(AppModule, { config: { application: "caller" } });
    expect(Effect.isEffect(program)).toBe(true);
    expect(calls).toEqual([]);
    await Effect.runPromise(program);
    expect(calls).toEqual(["init", "start", "ready", "handler", "stop", "drain", "dispose"]);
  });

  it("loads optional Effect configuration inside the program and runs each execution with fresh state", async () => {
    let loads = 0,
      executions = 0;
    @Module()
    class AppModule {
      static configure() {
        return {
          executions: [
            {
              inject: [ConfigService],
              execute: (config: ConfigService) => {
                expect(config.app).toEqual({ run: loads });
                executions++;
              },
            },
          ],
        };
      }
    }
    const program = createApplication(
      AppModule,
      Effect.sync(() => ({ config: { run: ++loads } })),
    );
    expect(loads).toBe(0);
    await Effect.runPromise(program);
    await Effect.runPromise(program);
    expect(loads).toBe(2);
    expect(executions).toBe(2);
  });

  it("preserves handler failures and disposes resources after rejected Promise work", async () => {
    const failure = new Error("command failed");
    const calls: string[] = [];
    @Module()
    class AppModule {
      static configure() {
        return { executions: [{ execute: () => Promise.reject(failure) }] };
      }
      stop() {
        calls.push("stop");
      }
      dispose() {
        calls.push("dispose");
      }
    }
    await expect(Effect.runPromise(createApplication(AppModule))).rejects.toBe(failure);
    expect(calls).toEqual(["stop", "dispose"]);
  });

  it("holds capability resources until execution completes and cleans up on interruption", async () => {
    let started!: () => void;
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    let disposed = false;
    @Module()
    class AppModule {
      static configure() {
        return {
          executions: [
            {
              execute: () => {
                started();
                return new Promise<void>(() => {});
              },
            },
          ],
        };
      }
      dispose() {
        disposed = true;
      }
    }
    const controller = new AbortController();
    const running = Effect.runPromise(createApplication(AppModule), { signal: controller.signal });
    const outcome = running.catch((error: unknown) => error);
    await entered;
    expect(disposed).toBe(false);
    controller.abort();
    await outcome;
    expect(disposed).toBe(true);
  });
});
