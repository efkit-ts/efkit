import type { ModuleClass } from "@efkit/core/contracts";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";
import { HttpServer, HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

/** One request's answer: its status, headers and text body. */
interface Sent {
  readonly status: number;
  readonly headers: Headers;
  readonly body: string;
}

/** Sends one request to the served application; `method` defaults to `POST`. */
export type Send = (
  path: string,
  init?: { readonly method?: string; readonly body?: string; readonly signal?: AbortSignal },
) => Promise<Sent>;

const runUntil = Effect.fnUntraced(function* (
  application: Effect.Effect<void, unknown>,
  done: Effect.Effect<void, unknown, Scope.Scope>,
) {
  const fiber = yield* Effect.forkScoped(application);
  const result = yield* Effect.exit(Effect.raceFirst(done, Fiber.await(fiber)));
  yield* Fiber.interrupt(fiber);
  const exit = yield* Fiber.await(fiber);
  if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
    return yield* Effect.failCause(exit.cause);
  }
  return yield* result;
}, Effect.scoped);

/** Sends one request to the served app and reads the response inside the request's scope. */
const sendTo =
  (app: HttpApp): Send =>
  (path, init = {}) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            app.pipe(
              Effect.provideService(
                HttpServerRequest.HttpServerRequest,
                HttpServerRequest.fromWeb(
                  new Request(`http://localhost${path}`, { method: "POST", ...init }),
                ),
              ),
            ),
          );
          if (Exit.isFailure(exit)) {
            const error = Cause.squash(exit.cause);
            // The HTTP server answers a router miss with 404.
            if (HttpServerError.isHttpServerError(error) && error.reason._tag === "RouteNotFound") {
              return { status: 404, headers: new Headers(), body: "" };
            }
            return yield* Effect.failCause(exit.cause);
          }
          const web = HttpServerResponse.toWeb(exit.value);
          return {
            status: web.status,
            headers: web.headers,
            body: yield* Effect.promise(() => web.text()),
          };
        }),
      ),
    );

/**
 * Serves `root` on an in-memory HTTP server, so no socket is bound, and hands `test` its request
 * function once startup completed. A startup failure, in a module or in the adapter, fails the promise.
 */
export function withJsonRpc(root: ModuleClass, test: (send: Send) => Promise<void>): Promise<void> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const served = yield* Deferred.make<HttpApp, unknown>();
      const done = yield* Deferred.make<void>();
      const server = HttpServer.make({
        address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
        serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
      });
      @Module()
      @UseModule(root)
      class TestRoot {
        onApplicationExecute() {
          return Deferred.await(served).pipe(
            Effect.flatMap((app) => Effect.promise(() => test(sendTo(app)))),
            Effect.tap(() => Deferred.succeed(done, undefined)),
          );
        }
      }
      const application = createApplication(TestRoot, {
        app: { logger: { level: "None" } },
      }).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
        Effect.onExit((exit) =>
          Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
        ),
      );
      yield* runUntil(application, Deferred.await(done));
    }).pipe(Effect.scoped),
  );
}
