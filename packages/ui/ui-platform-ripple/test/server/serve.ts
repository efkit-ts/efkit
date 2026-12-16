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
  /** The body as the chunks it arrived in. */
  readonly chunks: readonly string[];
  readonly headers: Headers;
}

export interface Serving {
  get(path: string, headers?: Record<string, string>): Promise<Served>;
  post(path: string, body: string, headers?: Record<string, string>): Promise<Served>;
  /** Sends a request and abandons it after `ms`; returns once its scope closed. */
  abandon(path: string, ms: number): Promise<void>;
  /** Stops the application and releases its providers. */
  close(): Promise<void>;
}

/**
 * Serves one application in process, starting it at the first request, and sends it requests.
 * `toHandled` answers a failed request with 500 and a miss with 404, as the server does, so no
 * test binds a socket.
 */
export function serve(root: ModuleClass, layer?: Layer.Layer<never, unknown, never>): Serving {
  const served = Deferred.makeUnsafe<HttpApp, unknown>();
  const server = HttpServer.make({
    address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
    serve: (app) => Deferred.succeed(served, app),
  });
  // The host runs the application and its served app inside its own layers; so does the harness.
  const http = Layer.succeed(HttpServer.HttpServer, server);
  const host = layer === undefined ? http : Layer.mergeAll(http, layer);
  let fiber: Fiber.Fiber<void, unknown> | undefined;
  const close = async () => {
    if (fiber) {
      await Effect.runPromise(Fiber.interrupt(fiber));
    }
  };
  /** Starts the application and resolves once its HTTP app is served. */
  const start = async (): Promise<void> => {
    fiber ??= Effect.runFork(
      createApplication(root).pipe(
        Effect.provide(host),
        Effect.onExit((exit) =>
          Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
        ),
      ),
    );
    try {
      await Effect.runPromise(Effect.asVoid(Deferred.await(served)));
    } catch (error) {
      await close();
      throw error;
    }
  };
  const send = (request: Request) =>
    Effect.flatMap(Deferred.await(served), (app) =>
      Effect.scoped(
        Effect.gen(function* () {
          const response = yield* Deferred.make<HttpServerResponse.HttpServerResponse>();
          yield* Effect.exit(
            HttpEffect.toHandled(app, (_, result) => Deferred.succeed(response, result)).pipe(
              Effect.provideService(
                HttpServerRequest.HttpServerRequest,
                HttpServerRequest.fromWeb(request),
              ),
              Effect.provide(host),
            ),
          );
          const result = yield* Deferred.await(response);
          const web = HttpServerResponse.toWeb(result);
          const chunks = yield* Effect.promise(async () => {
            const read: string[] = [];
            const decoder = new TextDecoder();
            for await (const chunk of web.body ?? []) {
              read.push(decoder.decode(chunk, { stream: true }));
            }
            return read;
          });
          return {
            status: web.status,
            headers: web.headers,
            body: chunks.join(""),
            chunks,
          } satisfies Served;
        }),
      ),
    );
  return {
    abandon: async (path, ms) => {
      await start();
      const fiber = Effect.runFork(send(new Request(`http://localhost${path}`)));
      await Effect.runPromise(Effect.sleep(ms));
      await Effect.runPromise(Fiber.interrupt(fiber));
    },
    get: (path, headers = {}) =>
      start().then(() =>
        Effect.runPromise(send(new Request(`http://localhost${path}`, { headers }))),
      ),
    post: (path, body, headers = {}) =>
      start().then(() =>
        Effect.runPromise(
          send(new Request(`http://localhost${path}`, { method: "POST", body, headers })),
        ),
      ),
    close,
  };
}
