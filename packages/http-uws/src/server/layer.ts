import type { HttpServerRequest } from "effect/http";
import { Context, Effect, Layer, Option } from "effect";
import { HttpServer, HttpServerError } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import * as Uws from "uWebSockets.js";
import type { ServerOptions } from "../types/server-options.js";
import type { NativeRunner } from "./native-runner.js";
import type { WebSocketConnection } from "./websocket.js";
import { Exchange } from "./exchange.js";
import { makeHandler } from "./make-handler.js";

type UwsHandler = (
  response: Uws.HttpResponse,
  request: Uws.HttpRequest,
  context?: Uws.us_socket_context_t,
) => void;

interface Installed {
  readonly handle: UwsHandler;
  readonly native: NativeRunner;
}

interface NativeRoute {
  readonly method: string;
  readonly path: string;
  readonly paramNames: readonly string[];
  readonly run: (
    request: HttpServerRequest.HttpServerRequest,
    params: Readonly<Record<string, string | undefined>>,
    searchParams: Readonly<Record<string, string | string[]>>,
  ) => Parameters<NativeRunner>[0];
}

// Context service keys share their string identity across independent packages.
const NativeHttpRoutes = Context.Service<readonly NativeRoute[]>("effex/http/NativeHttpRoutes");

function decodeParam(raw: string): string {
  if (!raw.includes("%")) {
    return raw;
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function searchRecord(query: string): Readonly<Record<string, string | string[]>> {
  if (!query) {
    return {};
  }
  const parsed = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  const record: Record<string, string | string[]> = {};
  for (const key of new Set(parsed.keys())) {
    const values = parsed.getAll(key);
    record[key] = values.length === 1 ? values[0]! : values;
  }
  return record;
}

export function layer(
  options: ServerOptions,
): Layer.Layer<HttpServer.HttpServer, HttpServerError.ServeError> {
  return Layer.effect(HttpServer.HttpServer)(
    Effect.gen(function* () {
      const host = options.host ?? "127.0.0.1";
      const tls = options.tls;
      const protocol = tls === undefined ? "http" : "https";
      const address = yield* Effect.try({
        try: () => NetAddress.inetAddressFromIpStringUnsafe(host, options.port),
        catch: (cause) => new HttpServerError.ServeError({ cause }),
      });
      let handler: UwsHandler | undefined;
      let installed: Installed | undefined;
      let stopped = false;
      const app = yield* Effect.acquireRelease(
        Effect.try({
          try: () => {
            if (tls === undefined) {
              return Uws.App();
            }
            if (
              typeof tls.keyFile !== "string" ||
              !tls.keyFile ||
              typeof tls.certFile !== "string" ||
              !tls.certFile
            ) {
              throw new TypeError("TLS requires keyFile and certFile paths");
            }
            return Uws.SSLApp({
              key_file_name: tls.keyFile,
              cert_file_name: tls.certFile,
            });
          },
          catch: (cause) => new HttpServerError.ServeError({ cause }),
        }),
        () => Effect.sync(stop),
      );
      function registerNative(route: NativeRoute, built: Installed): void {
        const register = (
          app as unknown as Record<string, (pattern: string, callback: unknown) => void>
        )[route.method.toLowerCase()];
        if (register === undefined) {
          return;
        }
        register.call(
          app,
          route.path,
          (
            response: Uws.HttpResponse,
            request: Uws.HttpRequest,
            socketContext?: Uws.us_socket_context_t,
          ) => {
            if (!installed || stopped) {
              response.writeStatus("503 Service Unavailable").end();
              return;
            }
            // WebSocket upgrades keep the app.ws flow: only its callback
            // receives the socket context the handshake needs, and the composed
            // app owns the upgrade endpoints.
            if (request.getHeader("upgrade") !== undefined && handler) {
              handler(response, request, socketContext);
              return;
            }
            const exchange = new Exchange(response, request, protocol);
            // Borrowed uWS request data must be snapshotted before returning.
            const params: Record<string, string | undefined> = {};
            route.paramNames.forEach((name, index) => {
              const raw = request.getParameter(index);
              params[name] = raw === undefined ? undefined : decodeParam(raw);
            });
            built.native(
              route.run(exchange.request, params, searchRecord(request.getQuery())),
              exchange,
            );
          },
        );
      }

      function stop(): void {
        if (stopped) {
          return;
        }
        stopped = true;
        handler = undefined;
        app.close();
      }
      app.ws<{ connection: WebSocketConnection }>("/*", {
        upgrade: (response, request, context) => {
          if (handler) {
            handler(response, request, context);
          } else {
            response.writeStatus("503 Service Unavailable").end();
          }
        },
        open: (socket) => socket.getUserData().connection.open(socket),
        message: (socket, message, binary) =>
          socket.getUserData().connection.message(message, binary),
        drain: (socket) => socket.getUserData().connection.drain(),
        close: (socket, code, message) => socket.getUserData().connection.closed(code, message),
      });

      const socket = yield* Effect.callback<Uws.us_listen_socket, HttpServerError.ServeError>(
        (resume) => {
          app.listen(host, options.port, (socket) =>
            resume(
              socket
                ? Effect.succeed(socket)
                : Effect.fail(
                    new HttpServerError.ServeError({
                      cause: new Error(`Unable to listen on ${host}:${options.port}`),
                    }),
                  ),
            ),
          );
        },
      );
      return HttpServer.make({
        address: NetAddress.inetAddressUnsafe(address.address, Uws.us_socket_local_port(socket)),
        serve: (effect, middleware) =>
          Effect.gen(function* () {
            if (handler || stopped) {
              return yield* Effect.die(new Error("HTTP server can only serve once"));
            }
            const built: Installed = yield* makeHandler(effect, middleware, protocol);
            const table = yield* Effect.serviceOption(NativeHttpRoutes);
            if (Option.isSome(table)) {
              // Effex composition: declared routes and endpoints bind straight
              // to the uWS app and run their prebound lifecycles without the
              // composed router. Everything unregistered — wildcard-only
              // declarations, manual Effect-router routes, static files —
              // has no entry here, so the catch-all is a bare 404.
              for (const route of table.value) {
                registerNative(route, built);
              }
              app.any("/*", (response) => {
                response.writeStatus("404 Not Found").end();
              });
            } else {
              // Plain Effect application: the served effect is the whole app.
              app.any("/*", (response, request) => {
                if (handler) {
                  handler(response, request);
                } else {
                  response.writeStatus("503 Service Unavailable").end();
                }
              });
            }
            yield* Effect.addFinalizer(() => Effect.sync(stop));
            installed = built;
            handler = built.handle;
          }),
      });
    }),
  );
}
