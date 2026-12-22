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

interface OpenInit {
  readonly headers?: Record<string, string>;
  /** Aborts the request, as a browser that went away does. */
  readonly signal?: AbortSignal;
}

interface Opened {
  readonly status: number;
  readonly headers: Headers;
  /** The next chunk of the body, or `undefined` once it ended. */
  read(): Promise<string | undefined>;
  /** Stops reading and releases the request. */
  close(): Promise<void>;
}

export interface Serving {
  get(path: string, headers?: Record<string, string>): Promise<Served>;
  post(path: string, body: string, headers?: Record<string, string>): Promise<Served>;
  /** Posts a request and answers once its headers are known, leaving the body to read: a body that never ends. */
  open(path: string, body: string, init?: OpenInit): Promise<Opened>;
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
  /** The response once its headers are known; the scope of the request stays open for the caller. */
  const respond = (request: Request) =>
    Effect.flatMap(Deferred.await(served), (app) =>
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
        return HttpServerResponse.toWeb(yield* Deferred.await(response));
      }),
    );
  const send = (request: Request) =>
    Effect.scoped(
      Effect.gen(function* () {
        const web = yield* respond(request);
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
    );
  const open = (request: Request): Promise<Opened> => {
    const released = Deferred.makeUnsafe<void>();
    const opened = Deferred.makeUnsafe<Opened, unknown>();
    const running = Effect.runFork(
      Effect.scoped(
        Effect.gen(function* () {
          const web = yield* respond(request);
          const reader = web.body?.getReader();
          const decoder = new TextDecoder();
          yield* Deferred.succeed(opened, {
            status: web.status,
            headers: web.headers,
            read: async () => {
              const next = await reader?.read();
              return next && !next.done ? decoder.decode(next.value, { stream: true }) : undefined;
            },
            close: async () => {
              await reader?.cancel().catch(() => undefined);
              await Effect.runPromise(Deferred.succeed(released, undefined));
              await Effect.runPromise(Fiber.await(running));
            },
          });
          yield* Deferred.await(released);
        }),
      ).pipe(Effect.onError((cause) => Deferred.failCause(opened, cause))),
    );
    return Effect.runPromise(Deferred.await(opened));
  };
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
    open: async (path, body, init = {}) => {
      await start();
      return open(
        new Request(`http://localhost${path}`, {
          method: "POST",
          body,
          headers: init.headers ?? {},
          ...(init.signal ? { signal: init.signal } : {}),
        }),
      );
    },
    close,
  };
}
