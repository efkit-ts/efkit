import type { ModuleClass } from "@efkit/core/contracts";
import type { Layer, Scope } from "effect";
import { createApplication } from "@efkit/app";
import { Cause, Deferred, Effect, Exit, Fiber, References } from "effect";
import { HttpServer } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import type { HttpApp } from "./http-app.js";

type Test = (app: HttpApp) => Effect.Effect<void, unknown, Scope.Scope>;

/** Captures the HTTP application of `root` without binding a socket and hands it to `test`. */
export function withHttp(root: ModuleClass, test: Test, host?: Layer.Layer<never, unknown, never>) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const served = yield* Deferred.make<HttpApp, unknown>();
      const server = HttpServer.make({
        address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
        serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
      });
      const application = createApplication(root).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
        Effect.onExit((exit) =>
          Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
        ),
      );
      const fiber = yield* Effect.forkScoped(application);
      const servedTo = (app: HttpApp): HttpApp =>
        host === undefined ? app : app.pipe(Effect.provide(host));
      const result = yield* Effect.exit(
        Effect.raceFirst(
          Deferred.await(served).pipe(Effect.flatMap((app) => test(servedTo(app)))),
          Fiber.await(fiber),
        ),
      );
      yield* Fiber.interrupt(fiber);
      const exit = yield* Fiber.await(fiber);
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
        return yield* Effect.failCause(exit.cause);
      }
      yield* result;
    }).pipe(Effect.scoped, Effect.provideService(References.MinimumLogLevel, "None")),
  );
}
