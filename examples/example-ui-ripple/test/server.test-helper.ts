import type { ModuleClass } from "@efkit/core/contracts";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import { Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { HttpEffect, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

interface Served {
  readonly status: number;
  readonly body: string;
}

export interface Serving {
  get(path: string, headers?: Record<string, string>): Promise<Served>;
  /** Stops the application and releases its providers. */
  close(): Promise<void>;
}

/**
 * Serves one application in process, starting it at the first request, with the host's layers
 * beside the HTTP server. `toHandled` answers a failed request with 500 and a miss with 404, as
 * the server does, so no test binds a socket.
 */
export function serve(root: ModuleClass, layer: Layer.Layer<never, unknown, never>): Serving {
  const served = Deferred.makeUnsafe<HttpApp, unknown>();
  const server = HttpServer.make({
    address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
    serve: (app) => Deferred.succeed(served, app),
  });
  const host = Layer.mergeAll(Layer.succeed(HttpServer.HttpServer, server), layer);
  let fiber: Fiber.Fiber<void, unknown> | undefined;
  const start = async (): Promise<void> => {
    fiber ??= Effect.runFork(
      createApplication(root).pipe(
        Effect.provide(host),
        Effect.onExit((exit) =>
          Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
        ),
      ),
    );
    await Effect.runPromise(Effect.asVoid(Deferred.await(served)));
  };
  const send = (path: string, headers: Record<string, string> = {}) =>
    Effect.flatMap(Deferred.await(served), (app) =>
      Effect.scoped(
        Effect.gen(function* () {
          const response = yield* Deferred.make<HttpServerResponse.HttpServerResponse>();
          yield* Effect.exit(
            HttpEffect.toHandled(app, (_, result) => Deferred.succeed(response, result)).pipe(
              Effect.provideService(
                HttpServerRequest.HttpServerRequest,
                HttpServerRequest.fromWeb(new Request(`http://localhost${path}`, { headers })),
              ),
              Effect.provide(host),
            ),
          );
          const web = HttpServerResponse.toWeb(yield* Deferred.await(response));
          return { status: web.status, body: yield* Effect.promise(() => web.text()) };
        }),
      ),
    );
  return {
    get: async (path, headers) => {
      await start();
      return Effect.runPromise(send(path, headers));
    },
    close: async () => {
      if (fiber) {
        await Effect.runPromise(Fiber.interrupt(fiber));
      }
    },
  };
}
