import * as Effect from "effect/Effect";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerError from "effect/http/HttpServerError";
import * as Layer from "effect/Layer";
import * as NetAddress from "effect/net/NetAddress";
import * as Uws from "uWebSockets.js";
import type { ServerOptions } from "../types/server-options.js";
import type { WebSocketConnection } from "./websocket.js";
import { makeHandler } from "./make-handler.js";

type UwsHandler = (
  response: Uws.HttpResponse,
  request: Uws.HttpRequest,
  context?: Uws.us_socket_context_t,
) => void;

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
      let stopped = false;
      const sockets = new Set<Uws.WebSocket<{ connection: WebSocketConnection }>>();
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
      function stop(): void {
        if (stopped) {
          return;
        }
        stopped = true;
        handler = undefined;
        // Open WebSockets are told the server is going away, as Node's and Bun's servers do.
        for (const socket of sockets) {
          socket.end(1001);
        }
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
        open: (socket) => {
          sockets.add(socket);
          socket.getUserData().connection.open(socket);
        },
        message: (socket, message, binary) =>
          socket.getUserData().connection.message(message, binary),
        drain: (socket) => socket.getUserData().connection.drain(),
        close: (socket, code, message) => {
          sockets.delete(socket);
          socket.getUserData().connection.closed(code, message);
        },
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
            const built = yield* makeHandler(effect, middleware, protocol);
            app.any("/*", (response, request) => {
              if (handler) {
                handler(response, request);
              } else {
                response.writeStatus("503 Service Unavailable").end();
              }
            });
            yield* Effect.addFinalizer(() => Effect.sync(stop));
            handler = built;
          }),
      });
    }),
  );
}
