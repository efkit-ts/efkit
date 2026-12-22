import type { ModuleContext } from "@efkit/core";
import type { ModuleClass } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { HttpServer } from "effect/http";
import { httpHost } from "./http-host.js";
import { platformServices } from "./platform-services.js";
import { currentPlatform, type TestPlatform } from "./platform.js";

export interface ServeOptions {
  readonly platform?: TestPlatform;
}

/**
 * Starts `root` on the platform's services and HTTP host, runs `body` with the server's origin once
 * the application executes, then stops the application and fails with any non-interrupt cause.
 */
export function serveApplication(
  root: ModuleClass,
  body: (origin: string, module: ModuleContext) => Promise<void>,
  { platform = currentPlatform }: ServeOptions = {},
): Promise<void> {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Layer.build(
          Layer.merge(httpHost(platform), platformServices(platform)),
        );
        const origin = HttpServer.formatAddress(
          Context.get(services, HttpServer.HttpServer).address,
        );
        const done = yield* Deferred.make<void>();
        @Module()
        @UseModule(root)
        class TestRoot {
          onApplicationExecute(module: ModuleContext) {
            return Effect.promise(() => body(origin, module)).pipe(Deferred.into(done));
          }
        }
        const fiber = yield* Effect.forkScoped(
          createApplication(TestRoot).pipe(Effect.provideContext(services)),
        );
        yield* Effect.raceFirst(Deferred.await(done), Fiber.await(fiber));
        yield* Fiber.interrupt(fiber);
        const exit = yield* Fiber.await(fiber);
        if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
          return yield* Effect.failCause(exit.cause);
        }
        if (!(yield* Deferred.isDone(done))) {
          return yield* Effect.die(new Error("Application exited before the test body completed"));
        }
      }),
    ),
  );
}
