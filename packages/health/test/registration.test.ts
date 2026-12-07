import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import type { HealthService } from "../src/index.js";
import {
  HealthController,
  HealthModule,
  HealthProbes,
  HealthRegistry,
  UseHealth,
  UseHealthService,
} from "../src/index.js";
import { ServerTest } from "./server.test-helper.js";

describe("health service registrations", () => {
  it.each(["startup", "body", "shutdown", "dispose"] as const)(
    "preserves a %s failure and disposes the original root",
    async (phase) => {
      const failure = new Error(phase);
      let disposed = 0;
      let executed = false;
      @Module()
      class Root extends ServerTest {
        onStartupStart() {
          if (phase === "startup") {
            return Effect.fail(failure);
          }
        }
        onShutdownStop() {
          if (phase === "shutdown") {
            throw failure;
          }
        }
        onShutdownDispose() {
          disposed++;
          if (phase === "dispose") {
            return Effect.fail(failure);
          }
        }
      }
      await expect(
        ServerTest.withServer(Root, async (_url, module) => {
          executed = true;
          expect(module.module).toBe(Root);
          if (phase === "body") {
            throw failure;
          }
        }),
      ).rejects.toBe(failure);
      expect(executed).toBe(phase !== "startup");
      expect(disposed).toBe(1);
    },
  );

  it("fails when the application exits without executing its test body", async () => {
    @Module()
    class Root {}
    let executed = false;
    await expect(
      ServerTest.withServer(Root, async () => {
        executed = true;
      }),
    ).rejects.toThrow("Application stopped before the test completed");
    expect(executed).toBe(false);
  });

  it("shares named checks across longhand and shorthand routes without duplicating repeated imports", async () => {
    let instances = 0;
    let checks = 0;
    class UserHealthService implements HealthService {
      readonly name = "users";
      constructor() {
        instances++;
      }
      health() {
        checks++;
        return true;
      }
    }
    class JobHealthService implements HealthService {
      readonly name = "background.jobs";
      health() {
        return true;
      }
    }
    @Module()
    @UseHealthService({ service: UserHealthService })
    @UseHealthService({ service: UserHealthService })
    class UserModule {}
    @Module()
    @UseHealthService({ service: JobHealthService })
    class JobModule {}
    @Module()
    @UseModule(UserModule)
    class Nested {}
    @Module()
    @UseModule(UserModule)
    @UseModule(Nested)
    @UseModule(JobModule)
    @UseHttp({ handlers: [HealthController] }, { server: { url: "/manual" } })
    @UseHealth(undefined, { path: "/short" })
    class Root extends ServerTest {}

    await ServerTest.withServer(Root, async (url, module) => {
      expect(module.get(HealthRegistry)).toBe(module.get(HealthProbes));
      expect(instances).toBe(1);
      expect(checks).toBe(0);
      for (const path of ["/manual/", "/short"]) {
        const response = await fetch(`${url}${path}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          status: "healthy",
          services: { users: { status: "healthy" }, "background.jobs": { status: "healthy" } },
        });
      }
      expect(checks).toBe(2);
    });
  });

  it("registers checks without an HTTP server and supports several endpoint mounts on one registry", async () => {
    class Check implements HealthService {
      readonly name = "check";
      health() {
        return true;
      }
    }
    @Module()
    @UseHealthService({ service: Check })
    class Services {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          expect(yield* module.get(HealthRegistry).check()).toEqual({
            status: "healthy",
            services: { check: { status: "healthy" } },
          });
        });
      }
    }
    await Effect.runPromise(createApplication(Services));

    @Module()
    @UseHealth(undefined, { path: "/one", livePath: "/one/live", readyPath: "/one/ready" })
    class First {}
    @Module()
    @UseModule(Services)
    @UseModule(First)
    @UseHealth(undefined, { path: "/two", livePath: "/two/live", readyPath: "/two/ready" })
    class Root extends ServerTest {}
    await ServerTest.withServer(Root, async (url) => {
      for (const path of ["/one", "/two"]) {
        const response = await fetch(`${url}${path}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          status: "healthy",
          services: { check: { status: "healthy" } },
        });
      }
    });
  });

  it.each(["", "   "])(
    "rejects an invalid service name %j at startup without running its check",
    async (name) => {
      let checked = false;
      class Check implements HealthService {
        readonly name = name;
        health() {
          checked = true;
          return true;
        }
      }
      @Module()
      @UseHealthService({ service: Check })
      class Root {}
      await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
        "Health service name must be a nonempty string",
      );
      expect(checked).toBe(false);
    },
  );

  it("rejects duplicate service names rather than overwriting a report entry", async () => {
    class First implements HealthService {
      readonly name = "database";
      health() {
        return true;
      }
    }
    class Second implements HealthService {
      readonly name = "database";
      health() {
        return false;
      }
    }
    @Module()
    @UseHealthService({ service: First })
    @UseHealthService({ service: Second })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Duplicate health service name: database",
    );
  });

  it("rejects the same service class registered under different module owners", async () => {
    class Check implements HealthService {
      readonly name = "check";
      health() {
        return true;
      }
    }
    @Module()
    @UseHealthService({ service: Check })
    class First {}
    @Module()
    @UseHealthService({ service: Check })
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Check is registered as a health service by multiple modules",
    );
  });

  it("serves an empty report with explicit HealthModule and ordinary HTTP registration", async () => {
    @Module()
    @UseModule(HealthModule)
    @UseHttp({ handlers: [HealthController] }, { server: { url: "/health" } })
    class Root extends ServerTest {}
    await ServerTest.withServer(Root, async (url) => {
      const response = await fetch(`${url}/health/`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: "healthy", services: {} });
    });
  });
});
