import type { LazyOptions, ModuleLifecycle } from "@efkit/core";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import { ConfigService, Module, serviceKey, UseLayer, UseModule, createToken } from "@efkit/core";
import { ApplicationReadiness } from "@efkit/core/extension";
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it } from "vitest";
import type { HealthService } from "../src/index.js";
import { HealthProbes, UseHealth, UseHealthService } from "../src/index.js";
import { ServerTest } from "./server.test-helper.js";

describe("health routes", () => {
  it("checks explicitly registered services with existing dependencies after module startup", async () => {
    let available = false;
    let instances = 0;
    let checks = 0;
    const Resource = createToken<{ isAvailable(): boolean }>("module-health/resource");

    let started = false;
    class SomeHealthService implements HealthService {
      readonly name = "database";
      constructor(private readonly resource: { isAvailable(): boolean }) {
        instances++;
      }

      health() {
        checks++;
        expect(started).toBe(true);
        return this.resource.isAvailable();
      }
    }
    @Module()
    @UseHealthService({ service: SomeHealthService })
    @UseLayer(Resource, { isAvailable: () => available })
    @UseLayer({
      token: SomeHealthService,
      *use() {
        return new SomeHealthService(yield* serviceKey(Resource));
      },
    })
    class SomeModule implements ModuleLifecycle {
      onStartupInit() {
        started = true;
      }
    }

    @Module()
    @UseModule(SomeModule)
    class Nested {}

    @Module()
    @UseHealth(undefined, { path: "/status" })
    @UseModule(Nested)
    @UseModule(SomeModule)
    class Root extends ServerTest {
      health() {
        throw new Error("Module methods must not be discovered");
      }
    }

    await ServerTest.withServer(Root, async (url) => {
      expect(checks).toBe(0);
      const live = await fetch(`${url}/health/live`);
      expect(live.status).toBe(200);
      await live.text();
      expect(checks).toBe(0);

      const failed = await fetch(`${url}/status`);
      expect(failed.status).toBe(503);
      expect(await failed.json()).toEqual({
        status: "unhealthy",
        services: { database: { status: "unhealthy" } },
      });
      available = true;
      const recovered = await fetch(`${url}/status`);
      expect(recovered.status).toBe(200);
      expect(await recovered.json()).toEqual({
        status: "healthy",
        services: { database: { status: "healthy" } },
      });
      expect(instances).toBe(1);
      expect(checks).toBe(2);
      const ready = await fetch(`${url}/health/ready`);
      expect(ready.status).toBe(200);
      await ready.text();
    });
  });

  it("aggregates Promise and Effect failures without hiding other services", async () => {
    let failing = true;
    class AsyncService implements HealthService {
      readonly name = "async";
      health() {
        return failing ? Promise.reject(new Error("private async error")) : Promise.resolve(true);
      }
    }
    class EffectService implements HealthService {
      readonly name = "effect";
      health() {
        return failing ? Effect.fail("private typed error") : Effect.succeed(true);
      }
    }
    class ThrowingService implements HealthService {
      readonly name = "throwing";
      health() {
        if (failing) {
          throw new Error("private thrown error");
        }
        return true;
      }
    }
    class HealthyService implements HealthService {
      readonly name = "__proto__";
      health() {
        return true;
      }
    }
    @Module()
    @UseHealth()
    @UseHealthService({ service: AsyncService })
    @UseHealthService({ service: EffectService })
    @UseHealthService({ service: ThrowingService })
    @UseHealthService({ service: HealthyService })
    class Root extends ServerTest {}

    await ServerTest.withServer(Root, async (url) => {
      const failed = await fetch(`${url}/health`);
      expect(failed.status).toBe(503);
      expect(await failed.json()).toEqual({
        status: "unhealthy",
        services: {
          async: { status: "unhealthy" },
          effect: { status: "unhealthy" },
          throwing: { status: "unhealthy" },
          ["__proto__"]: { status: "healthy" },
        },
      });
      failing = false;
      const recovered = await fetch(`${url}/health`);
      expect(recovered.status).toBe(200);
      expect(await recovered.json()).toEqual({
        status: "healthy",
        services: {
          async: { status: "healthy" },
          effect: { status: "healthy" },
          throwing: { status: "healthy" },
          ["__proto__"]: { status: "healthy" },
        },
      });
    });
  });

  it("runs Effect checks with module-owned settings and releases their request resources", async () => {
    let releases = 0;
    class SettingsHealthService implements HealthService {
      readonly name = "settings";
      health() {
        return Effect.gen(function* () {
          const config = yield* ConfigService.key;
          expect(config.getModuleConfig()).toEqual([{ label: "owned" }]);
          yield* Effect.acquireRelease(Effect.void, () =>
            Effect.sync(() => {
              releases++;
            }),
          );
          return true;
        });
      }
    }
    @Module()
    @UseHealthService({ service: SettingsHealthService })
    class SettingsModule {
      static configure(options: LazyOptions<{ label: string }>) {
        return { module: SettingsModule, options };
      }
    }
    @Module()
    @UseHealth()
    @UseModule(SettingsModule.configure({ label: "owned" }))
    class Root extends ServerTest {}
    await ServerTest.withServer(Root, async (url) => {
      const response = await fetch(`${url}/health`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        status: "healthy",
        services: { settings: { status: "healthy" } },
      });
      expect(releases).toBe(1);
    });
  });

  it("interrupts an in-flight service check when the client disconnects", async () => {
    const entered = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    class PendingHealthService implements HealthService {
      readonly name = "pending";
      health() {
        return Effect.acquireUseRelease(
          Effect.sync(() => {
            entered.resolve();
          }),
          () => Effect.never,
          () =>
            Effect.sync(() => {
              released.resolve();
            }),
        );
      }
    }
    @Module()
    @UseHealthService({ service: PendingHealthService })
    @UseHealth()
    class Root extends ServerTest {}

    await ServerTest.withServer(Root, async (url) => {
      const controller = new AbortController();
      const request = fetch(`${url}/health`, { signal: controller.signal });
      const rejected = expect(request).rejects.toMatchObject({ name: "AbortError" });
      try {
        await entered.promise;
        controller.abort();
        await rejected;
        await released.promise;
      } finally {
        controller.abort();
      }
    });
  });

  it("serves liveness without probes and reflects probe failures without reacquiring providers", async () => {
    type State = "ready" | "typed" | "rejected" | "thrown";
    let state: State = "typed";
    let acquired = 0;
    let checked = 0;
    const Resource = createToken<{ readonly status: () => State }>("health/test-resource");

    @Module()
    @UseHealth()
    @UseLayer({
      token: Resource,
      *use() {
        acquired++;
        return { status: () => state };
      },
    })
    class Root extends ServerTest {}

    await ServerTest.withServer(Root, async (url, module) => {
      const resource = module.get(Resource);
      module.get(HealthProbes).add(() => {
        checked++;
        switch (resource.status()) {
          case "typed":
            return Effect.fail("private probe details");
          case "rejected":
            return Promise.reject("unexpected probe error");
          case "thrown":
            throw new Error("unexpected synchronous error");
          case "ready":
            return;
        }
      });

      const live = await fetch(`${url}/health/live`);
      expect(live.status).toBe(200);
      expect(await live.text()).toBe("ok");
      expect(checked).toBe(0);

      for (const failure of ["typed", "rejected", "thrown"] as const) {
        state = failure;
        const ready = await fetch(`${url}/health/ready`);
        expect(ready.status).toBe(503);
        expect(await ready.text()).toBe("not ready");
      }
      state = "ready";
      const ready = await fetch(`${url}/health/ready`);
      expect(ready.status).toBe(200);
      expect(await ready.text()).toBe("ok");
      expect(checked).toBe(4);
      expect(acquired).toBe(1);
    });
  });

  it("UseHealth resolves its probes from a generator that reads a provider", async () => {
    let probed = 0;
    const Probe = createToken<() => void>("probe");
    @Module()
    @UseLayer(Probe, () => {
      probed++;
    })
    @UseHealth(function* () {
      return { probes: [yield* serviceKey(Probe)] };
    })
    class Root extends ServerTest {}
    await ServerTest.withServer(Root, async (url) => {
      const response = await fetch(`${url}/health/ready`);
      expect(response.status).toBe(200);
      await response.text();
    });
    expect(probed).toBe(1);
  });

  it("keeps registered probes local to each application and supports custom paths", async () => {
    let configured = 0;
    @Module()
    @UseHealth(
      {
        probes: [
          () => {
            configured++;
          },
        ],
      },
      { readyPath: "/ready" },
    )
    class Root extends ServerTest {}

    await ServerTest.withServer(Root, async (url, module) => {
      module.get(HealthProbes).add(() => Effect.fail("only this application"));
      const response = await fetch(`${url}/ready`);
      expect(response.status).toBe(503);
      await response.text();
    });
    await ServerTest.withServer(Root, async (url) => {
      const response = await fetch(`${url}/ready`);
      expect(response.status).toBe(200);
      await response.text();
    });
    expect(configured).toBe(2);
  });

  it("checks host readiness before probes and still checks probes without the service", async () => {
    let checked = 0;
    @Module()
    @UseHealth({
      probes: [
        () => {
          checked++;
        },
      ],
    })
    class Root {}

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const served =
            yield* Deferred.make<
              Effect.Effect<
                HttpServerResponse.HttpServerResponse,
                unknown,
                HttpServerRequest.HttpServerRequest | Scope.Scope
              >
            >();
          const server = HttpServer.make({
            address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 0),
            serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
          });
          const application = yield* Effect.forkScoped(
            createApplication(Root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
          );
          const serving = yield* Effect.raceFirst(
            Deferred.await(served),
            Fiber.await(application).pipe(
              Effect.flatMap((exit) =>
                Exit.isFailure(exit)
                  ? Effect.failCause(exit.cause)
                  : Effect.die(new Error("Application stopped before serving")),
              ),
            ),
          );
          const request = HttpServerRequest.fromWeb(new Request("http://localhost/health/ready"));
          const ready = serving.pipe(
            Effect.provideService(HttpServerRequest.HttpServerRequest, request),
          );
          const failed = yield* ready.pipe(
            Effect.provideService(ApplicationReadiness, { ready: Effect.fail("not ready") }),
          );
          expect(failed.status).toBe(503);
          expect(checked).toBe(0);
          expect((yield* ready).status).toBe(200);
          expect(checked).toBe(1);
          yield* Fiber.interrupt(application);
          const exit = yield* Fiber.await(application);
          if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
            return yield* Effect.failCause(exit.cause);
          }
        }),
      ),
    );
  });
});
